import { LM } from "./skeleton";
import type { Gesture, GestureFeatures, Point3 } from "./types";

/**
 * Thresholds on scale-free features. Each latch has separate enter and exit
 * values (hysteresis) so a feature hovering near one threshold cannot flicker.
 * Values were set on the synthetic replay and need checking against real
 * footage. See docs/CASE_STUDY.md.
 */
export const GESTURE_THRESHOLDS = {
  /** pinch ratio: enter below, exit above. */
  pinch: { enter: 0.3, exit: 0.45 },
  /** Index must not be curled for a pinch (extension above this). */
  pinchIndexMin: 0.8,
  /** Mean finger extension: enter below, exit above. */
  fist: { enter: 0.9, exit: 1.02 },
  /** Least-extended finger: enter above, exit below. */
  open: { enter: 1.2, exit: 1.1 },
  /** Thumb spread for open palm: enter above, exit below. */
  thumbOpen: { enter: 0.6, exit: 0.52 },
  /** Pointing: the index finger straight (enter above, exit below)... */
  pointIndex: { enter: 1.15, exit: 1.05 },
  /** ...while the straighter of ring and pinky stays curled (enter below, exit above). */
  pointRest: { enter: 0.98, exit: 1.1 },
  /** A new gesture must hold this long (ms) before it is confirmed. */
  dwellMs: 90,
} as const;

/** Distances are taken in pixel space (x by width, y by height) so non-square video doesn't skew them. */
export function computeFeatures(lm: ReadonlyArray<Point3>, width: number, height: number): GestureFeatures {
  const sx = width || 1;
  const sy = height || 1;
  const d = (a: number, b: number) => {
    const p = lm[a];
    const q = lm[b];
    if (!p || !q) return 0;
    const dx = (p.x - q.x) * sx;
    const dy = (p.y - q.y) * sy;
    const dz = (p.z - q.z) * sx; // MediaPipe z uses roughly the x scale
    return Math.hypot(dx, dy, dz);
  };
  const palm = d(LM.WRIST, LM.MIDDLE_MCP) || 1;
  const ext = (tip: number, pip: number) => d(LM.WRIST, tip) / (d(LM.WRIST, pip) || 1);
  return {
    pinch: d(LM.THUMB_TIP, LM.INDEX_TIP) / palm,
    extension: [
      ext(LM.INDEX_TIP, LM.INDEX_PIP),
      ext(LM.MIDDLE_TIP, LM.MIDDLE_PIP),
      ext(LM.RING_TIP, LM.RING_PIP),
      ext(LM.PINKY_TIP, LM.PINKY_PIP),
    ],
    thumbSpread: d(LM.THUMB_TIP, LM.INDEX_MCP) / palm,
  };
}

/** A boolean with hysteresis. `below`: the latch turns on when value drops under `enter`. */
class Latch {
  on = false;
  constructor(
    private readonly enter: number,
    private readonly exit: number,
    private readonly below: boolean,
  ) {}
  update(v: number): boolean {
    if (this.below) this.on = this.on ? v < this.exit : v < this.enter;
    else this.on = this.on ? v > this.exit : v > this.enter;
    return this.on;
  }
}

/** Per-hand gesture state machine: latches → priority → dwell debounce. */
export class GestureClassifier {
  private readonly T = GESTURE_THRESHOLDS;
  private readonly pinchL = new Latch(this.T.pinch.enter, this.T.pinch.exit, true);
  private readonly fistL = new Latch(this.T.fist.enter, this.T.fist.exit, true);
  private readonly openL = new Latch(this.T.open.enter, this.T.open.exit, false);
  private readonly thumbL = new Latch(this.T.thumbOpen.enter, this.T.thumbOpen.exit, false);

  private readonly indexL = new Latch(this.T.pointIndex.enter, this.T.pointIndex.exit, false);
  private readonly restL = new Latch(this.T.pointRest.enter, this.T.pointRest.exit, true);

  gesture: Gesture = "none";
  since = 0;
  private pending: Gesture = "none";
  private pendingSince = 0;

  update(f: GestureFeatures, t: number): Gesture {
    const mean = (f.extension[0] + f.extension[1] + f.extension[2] + f.extension[3]) / 4;
    const least = Math.min(...f.extension);

    const fist = this.fistL.update(mean);
    const pinch = this.pinchL.update(f.pinch) && f.extension[0] > this.T.pinchIndexMin;
    const fingersOpen = this.openL.update(least);
    const thumbOpen = this.thumbL.update(f.thumbSpread);

    // Both latches run every frame, so neither falls behind.
    const indexOut = this.indexL.update(f.extension[0]);
    const restIn = this.restL.update(Math.max(f.extension[2], f.extension[3]));
    const point = indexOut && restIn && !pinch;

    // Priority: point > fist > pinch > open. One straight finger over three
    // curled ones averages out to a fist, so pointing goes first. A curled fist
    // can put thumb near index; an open palm can never also be a pinch.
    const candidate: Gesture = point ? "point" : fist ? "fist" : pinch ? "pinch" : fingersOpen && thumbOpen ? "open" : "none";

    if (candidate !== this.pending) {
      this.pending = candidate;
      this.pendingSince = t;
    }
    if (candidate !== this.gesture && t - this.pendingSince >= this.T.dwellMs) {
      this.gesture = candidate;
      this.since = t;
    }
    return this.gesture;
  }

  reset(t = 0): void {
    this.gesture = "none";
    this.pending = "none";
    this.since = t;
    this.pendingSince = t;
    this.pinchL.on = this.fistL.on = this.openL.on = this.thumbL.on = this.indexL.on = this.restL.on = false;
  }
}
