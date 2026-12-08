/**
 * One Euro filter (Casiez, Roussel, Vogel, CHI 2012): a low-pass filter whose
 * cutoff rises with speed. Slow movement gets heavy smoothing (no jitter), fast
 * movement gets little (no lag). Timestamps drive it, so an uneven tracker
 * frame rate is handled correctly.
 */
export interface OneEuroParams {
  /** Hz. Cutoff at rest: lower = smoother but laggier when slow. */
  minCutoff: number;
  /** How fast the cutoff rises with speed (per unit/s). Higher = less lag when fast. */
  beta: number;
  /** Hz. Cutoff for the derivative estimate. */
  dCutoff: number;
}

/**
 * Tuned for normalized image coordinates (0..1 across the frame), so speeds
 * are in frame-widths per second. See docs/CASE_STUDY.md slice 2.
 */
export const DEFAULT_ONE_EURO: OneEuroParams = { minCutoff: 1.0, beta: 6.0, dCutoff: 1.0 };

const alpha = (cutoff: number, dt: number) => {
  const tau = 1 / (2 * Math.PI * cutoff);
  return 1 / (1 + tau / dt);
};

export class OneEuroFilter {
  private x = 0;
  private dx = 0;
  private lastT = -1;

  constructor(private readonly p: OneEuroParams = DEFAULT_ONE_EURO) {}

  /** `t` in ms. Returns the filtered value. */
  filter(value: number, t: number): number {
    if (this.lastT < 0) {
      this.x = value;
      this.dx = 0;
      this.lastT = t;
      return value;
    }
    const dt = (t - this.lastT) / 1000;
    if (dt <= 0) return this.x;
    this.lastT = t;
    const rawDx = (value - this.x) / dt;
    this.dx += alpha(this.p.dCutoff, dt) * (rawDx - this.dx);
    const cutoff = this.p.minCutoff + this.p.beta * Math.abs(this.dx);
    this.x += alpha(cutoff, dt) * (value - this.x);
    return this.x;
  }

  reset(): void {
    this.lastT = -1;
  }
}

/** One filter per coordinate of the 21 landmarks of one hand. */
export class LandmarkSmoother {
  private readonly filters: OneEuroFilter[];

  constructor(params: OneEuroParams = DEFAULT_ONE_EURO, count = 21 * 3) {
    this.filters = Array.from({ length: count }, () => new OneEuroFilter(params));
  }

  smooth(points: ReadonlyArray<{ x: number; y: number; z: number }>, t: number) {
    return points.map((p, i) => ({
      x: this.filters[i * 3]!.filter(p.x, t),
      y: this.filters[i * 3 + 1]!.filter(p.y, t),
      z: this.filters[i * 3 + 2]!.filter(p.z, t),
    }));
  }

  reset(): void {
    for (const f of this.filters) f.reset();
  }
}
