import { fitTransform, toBox } from "../hands/mapping";
import { FINGERTIPS, LM } from "../hands/skeleton";
import type { ProcessedFrame, ProcessedHand } from "../hands/types";

export const MAX_HANDS = 2;

/** Tunables for how gestures drive the particle field. Times in seconds. */
export const FORCE_TUNING = {
  /** Time constant for pinch/fist strength to ease in and out. */
  gestureEase: 0.08,
  /** Time constant for a hand's influence to fade when it appears or leaves. */
  presenceEase: 0.25,
  /** Outward speed given to a hand's particles on an open-palm burst (world units/s). */
  burstSpeed: 4,
  /** After a burst the spring pulling particles home drops to (1 - burstSlack) and recovers with this time constant. */
  burstSlack: 0.9,
  burstRecover: 0.4,
} as const;

/**
 * World space for the particle scene: the origin is the screen centre and one
 * unit is half the shorter screen side, so forces feel the same on a phone and
 * a desktop.
 */
export interface Viewport {
  width: number;
  height: number;
}

export function worldUnit(v: Viewport): number {
  return Math.max(1, Math.min(v.width, v.height) / 2);
}

/**
 * Turns smoothed, classified hands into the uniforms the particle shader
 * reads: fingertip, pinch and palm points in world space, eased gesture
 * strengths, and a one-frame burst impulse on the rising edge of open palm.
 * Framework-free: the R3F component copies these arrays into uniforms.
 */
export class HandForces {
  /** 2 hands × 5 fingertips, xy in world units. */
  readonly tips = new Float32Array(MAX_HANDS * 5 * 2);
  readonly pinchPoint = new Float32Array(MAX_HANDS * 2);
  readonly palm = new Float32Array(MAX_HANDS * 2);
  /** Per hand: presence 0..1, pinch 0..1, fist 0..1, spring scale 0..1. */
  readonly state = new Float32Array(MAX_HANDS * 4);
  /** Per hand: outward speed to add this frame (non-zero only on the burst frame). */
  readonly burst = new Float32Array(MAX_HANDS);
  /** Per hand: 1 if the subject's left hand, else 0 (for colour). */
  readonly isLeft = new Float32Array(MAX_HANDS);
  /** Per hand: open-palm strength 0..1, eased like pinch and fist. */
  readonly open = new Float32Array(MAX_HANDS);
  /** Per hand: wrist to middle-finger knuckle, in world units (how big the hand looks). */
  readonly size = new Float32Array(MAX_HANDS).fill(0.3);

  private readonly lastOpenSince: number[] = Array(MAX_HANDS).fill(Number.NaN);
  private readonly sinceBurst: number[] = Array(MAX_HANDS).fill(Infinity);
  /** Total bursts fired, for tests and the debug readout. */
  bursts = 0;

  constructor(private readonly tuning: typeof FORCE_TUNING = FORCE_TUNING) {}

  update(
    frame: ProcessedFrame,
    dt: number,
    view: Viewport,
    opts: { burst?: boolean; mirrored?: boolean } = {},
  ): void {
    const T = this.tuning;
    const U = worldUnit(view);
    const fit = fitTransform(frame.width, frame.height, view.width, view.height, opts.mirrored);
    const toWorld = (x: number, y: number): [number, number] => {
      const p = toBox(x, y, fit);
      return [(p.x - view.width / 2) / U, (view.height / 2 - p.y) / U];
    };
    const ease = (tau: number) => 1 - Math.exp(-dt / tau);

    const bySlot: Array<ProcessedHand | undefined> = Array(MAX_HANDS).fill(undefined);
    for (const h of frame.hands) if (h.slot < MAX_HANDS) bySlot[h.slot] = h;

    this.burst.fill(0);
    for (let s = 0; s < MAX_HANDS; s++) {
      const hand = bySlot[s];
      const o = s * 4;
      const present = hand ? 1 : 0;
      this.state[o] = this.state[o]! + (present - this.state[o]!) * ease(T.presenceEase);
      this.sinceBurst[s] = this.sinceBurst[s]! + dt;

      if (hand) {
        // Positions are only updated while the hand is seen; when it leaves,
        // particles keep heading for the last known points as influence fades.
        FINGERTIPS.forEach((idx, f) => {
          const lm = hand.landmarks[idx];
          if (!lm) return;
          const [x, y] = toWorld(lm.x, lm.y);
          this.tips[(s * 5 + f) * 2] = x;
          this.tips[(s * 5 + f) * 2 + 1] = y;
        });
        const thumb = hand.landmarks[LM.THUMB_TIP];
        const index = hand.landmarks[LM.INDEX_TIP];
        if (thumb && index) {
          const [x, y] = toWorld((thumb.x + index.x) / 2, (thumb.y + index.y) / 2);
          this.pinchPoint[s * 2] = x;
          this.pinchPoint[s * 2 + 1] = y;
        }
        const w = hand.landmarks[LM.WRIST];
        const im = hand.landmarks[LM.INDEX_MCP];
        const pm = hand.landmarks[LM.PINKY_MCP];
        if (w && im && pm) {
          const [x, y] = toWorld((w.x + im.x + pm.x) / 3, (w.y + im.y + pm.y) / 3);
          this.palm[s * 2] = x;
          this.palm[s * 2 + 1] = y;
        }
        this.isLeft[s] = hand.handedness === "Left" ? 1 : 0;
        const mm = hand.landmarks[LM.MIDDLE_MCP];
        if (w && mm) {
          const [ax, ay] = toWorld(w.x, w.y);
          const [bx, by] = toWorld(mm.x, mm.y);
          this.size[s] = Math.hypot(bx - ax, by - ay);
        }

        // Rising edge of open palm: a new gestureSince we have not burst for yet.
        if (hand.gesture === "open" && hand.gestureSince !== this.lastOpenSince[s]) {
          this.lastOpenSince[s] = hand.gestureSince;
          if (opts.burst !== false) {
            this.burst[s] = T.burstSpeed;
            this.sinceBurst[s] = 0;
            this.bursts++;
          }
        }
      }

      const k = ease(T.gestureEase);
      const pinch = hand?.gesture === "pinch" ? 1 : 0;
      const fist = hand?.gesture === "fist" ? 1 : 0;
      const open = hand?.gesture === "open" ? 1 : 0;
      this.open[s] = this.open[s]! + (open - this.open[s]!) * k;
      this.state[o + 1] = this.state[o + 1]! + (pinch - this.state[o + 1]!) * k;
      this.state[o + 2] = this.state[o + 2]! + (fist - this.state[o + 2]!) * k;
      this.state[o + 3] = 1 - T.burstSlack * Math.exp(-this.sinceBurst[s]! / T.burstRecover);
    }
  }
}
