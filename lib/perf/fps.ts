/** Rolling events-per-second over a fixed time window. Allocation-free after construction. */
export class RateMeter {
  private readonly times: Float64Array;
  private head = 0;
  private count = 0;

  constructor(
    private readonly windowMs = 1000,
    capacity = 256,
  ) {
    this.times = new Float64Array(capacity);
  }

  tick(now: number): void {
    this.times[this.head] = now;
    this.head = (this.head + 1) % this.times.length;
    if (this.count < this.times.length) this.count++;
  }

  rate(now: number): number {
    let n = 0;
    let oldest = now;
    for (let i = 0; i < this.count; i++) {
      const t = this.times[i] ?? 0;
      if (now - t <= this.windowMs) {
        n++;
        if (t < oldest) oldest = t;
      }
    }
    if (n < 2) return 0;
    const span = now - oldest;
    return span > 0 ? ((n - 1) * 1000) / span : 0;
  }
}
