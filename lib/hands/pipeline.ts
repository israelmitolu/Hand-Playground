import { computeFeatures, GestureClassifier } from "./gestures";
import { LandmarkSmoother, type OneEuroParams, DEFAULT_ONE_EURO } from "./smoothing";
import type { HandFrame, ProcessedFrame, ProcessedHand, TrackedHand } from "./types";

/**
 * A hand counts as gone only when frames keep arriving without it: missed in at
 * least one frame and unseen for 250 ms, or missed in 3 frames in a row. A pure
 * time-out would also fire when the page or tracker stalls (slow devices),
 * resetting hands that never left and re-firing their gestures.
 */
const SLOT_TIMEOUT_MS = 250;
const SLOT_MAX_MISSED = 3;

interface Slot {
  smoother: LandmarkSmoother;
  gestures: GestureClassifier;
  handedness: TrackedHand["handedness"] | null;
  lastSeen: number;
  /** Consecutive frames that arrived without this hand. */
  missed: number;
  wrist: { x: number; y: number } | null;
}

/**
 * Raw tracker frames in, smoothed and classified frames out. Pure logic: it
 * neither knows where frames come from (camera or replay) nor where they go.
 */
export class HandPipeline {
  private readonly slots: Slot[];

  constructor(params: OneEuroParams = DEFAULT_ONE_EURO, maxHands = 2) {
    this.slots = Array.from({ length: maxHands }, () => ({
      smoother: new LandmarkSmoother(params),
      gestures: new GestureClassifier(),
      handedness: null,
      lastSeen: -Infinity,
      missed: 0,
      wrist: null,
    }));
  }

  process(raw: HandFrame): ProcessedFrame {
    const t = raw.t;
    for (const s of this.slots) {
      if (s.handedness && s.missed >= 1 && t - s.lastSeen > SLOT_TIMEOUT_MS) this.clear(s, t);
    }
    const taken = new Set<number>();
    const hands: ProcessedHand[] = [];
    for (const hand of raw.hands) {
      const i = this.assign(hand, taken);
      if (i < 0) continue;
      taken.add(i);
      const s = this.slots[i]!;
      if (!s.handedness) s.gestures.reset(t);
      s.handedness = hand.handedness;
      s.lastSeen = t;
      s.missed = 0;
      const landmarks = s.smoother.smooth(hand.landmarks, t);
      s.wrist = landmarks[0] ? { x: landmarks[0].x, y: landmarks[0].y } : null;
      const features = computeFeatures(landmarks, raw.width, raw.height);
      const gesture = s.gestures.update(features, t);
      hands.push({ ...hand, landmarks, slot: i, gesture, gestureSince: s.gestures.since, features });
    }
    this.slots.forEach((s, i) => {
      if (taken.has(i) || !s.handedness) return;
      s.missed++;
      if (s.missed >= SLOT_MAX_MISSED) this.clear(s, t);
    });
    return { t, width: raw.width, height: raw.height, hands };
  }

  /** Drops all filter and gesture state, e.g. when a replay loops back to its start. */
  reset(): void {
    for (const s of this.slots) this.clear(s, 0);
  }

  private clear(s: Slot, t: number) {
    s.smoother.reset();
    s.gestures.reset(t);
    s.handedness = null;
    s.wrist = null;
    s.lastSeen = -Infinity;
    s.missed = 0;
  }

  /**
   * Keeps a hand in the same slot across frames: nearest previous wrist wins,
   * a matching handedness label breaks ties. MediaPipe occasionally swaps the
   * label for a frame, so position matters more than the label.
   */
  private assign(hand: TrackedHand, taken: Set<number>): number {
    const w = hand.landmarks[0];
    let best = -1;
    let bestScore = Infinity;
    this.slots.forEach((s, i) => {
      if (taken.has(i)) return;
      let score: number;
      if (s.wrist && w) score = Math.hypot(s.wrist.x - w.x, s.wrist.y - w.y);
      else score = s.handedness ? 10 : 5; // prefer an empty slot over a live one with no position
      if (s.handedness && s.handedness !== hand.handedness) score += 0.1;
      if (score < bestScore) {
        bestScore = score;
        best = i;
      }
    });
    return best;
  }
}
