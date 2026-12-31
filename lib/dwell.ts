/**
 * Picking something by holding a fingertip on it, for a visitor standing too
 * far from the laptop to press anything. Framework-free. Times in seconds.
 */
export const DWELL_TIME = 0.75;

export class Dwell<T> {
  target: T | null = null;
  /** 0..1 toward being picked. */
  progress = 0;
  /** After a pick the finger must leave everything first: the picked button grows and pushes others under it. */
  private spent = false;

  constructor(private readonly time = DWELL_TIME) {}

  /** What the fingertip is on now, if anything. Returns what was picked on this frame. */
  update(on: T | null, dt: number): T | null {
    if (on === null) this.spent = false;
    if (on !== this.target) {
      this.target = on;
      this.progress = 0;
      return null;
    }
    if (on === null || this.spent) {
      this.progress = 0;
      return null;
    }
    this.progress += dt / this.time;
    if (this.progress < 1) return null;
    this.progress = 0;
    this.spent = true;
    return on;
  }
}
