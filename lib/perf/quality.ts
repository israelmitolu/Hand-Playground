/**
 * Quality tiers chosen by measured frame time. Framework-free: the scene feeds
 * it frame deltas and applies whatever tier it settles on.
 */

export type Tier = "low" | "medium" | "high";
export const TIER_ORDER: readonly Tier[] = ["low", "medium", "high"];

export interface TierSettings {
  /** Particles per side of the simulation texture (side² particles). */
  side: number;
  /** Device pixel ratio cap for the canvas. */
  dpr: number;
  bloom: boolean;
  /** Ink: velocity grid and dye cells on the shorter screen side. */
  fluidRes: number;
  dyeRes: number;
}

export const TIERS: Record<Tier, TierSettings> = {
  high: { side: 256, dpr: 2, bloom: true, fluidRes: 128, dyeRes: 512 },
  medium: { side: 192, dpr: 1.5, bloom: true, fluidRes: 96, dyeRes: 384 },
  low: { side: 128, dpr: 1, bloom: false, fluidRes: 64, dyeRes: 256 },
};

export const QUALITY_TUNING = {
  /** Ignore frames this long after start or a tier change (shader compile, remount). */
  warmupMs: 1500,
  /** Step down when the mean frame time over `downWindowMs` exceeds this (≈ 45 fps). */
  downFrameMs: 1000 / 45,
  downWindowMs: 2000,
  /** Step up when the mean frame time over `upWindowMs` is under this (≈ 57 fps). */
  upFrameMs: 1000 / 57,
  upWindowMs: 8000,
  /** After falling from a tier, wait this long before trying it again; doubles each time. */
  retryMs: 20000,
  /** Deltas longer than this are stalls (hidden tab, GC, debugger), not load: skipped. */
  stallMs: 250,
} as const;

/**
 * Steps down fast (2 s of slow frames) and up slowly (8 s of fast ones), with
 * a back-off before retrying a tier it fell from, so it doesn't oscillate
 * between two tiers on a borderline device.
 */
export class QualityGovernor {
  tier: Tier;
  /** Tier changes so far, for the debug readout. */
  changes = 0;
  private sinceChange = 0;
  private samples: Array<{ at: number; ms: number }> = [];
  private clock = 0;
  private readonly blockedUntil: Record<Tier, number> = { low: 0, medium: 0, high: 0 };
  private readonly backoff: Record<Tier, number> = { low: 0, medium: 0, high: 0 };

  constructor(
    initial: Tier = "high",
    private readonly tuning: typeof QUALITY_TUNING = QUALITY_TUNING,
  ) {
    this.tier = initial;
  }

  /** Feed one frame's delta in ms. Returns the new tier if it changed, else null. */
  frame(deltaMs: number): Tier | null {
    const T = this.tuning;
    if (!(deltaMs > 0) || deltaMs > T.stallMs) return null;
    this.clock += deltaMs;
    this.sinceChange += deltaMs;
    if (this.sinceChange < T.warmupMs) return null;

    this.samples.push({ at: this.clock, ms: deltaMs });
    const oldest = this.clock - Math.max(T.downWindowMs, T.upWindowMs);
    while (this.samples.length && this.samples[0]!.at < oldest) this.samples.shift();
    const measured = this.sinceChange - T.warmupMs;

    const i = TIER_ORDER.indexOf(this.tier);
    if (i > 0 && measured >= T.downWindowMs && this.mean(T.downWindowMs) > T.downFrameMs) {
      const from = this.tier;
      const wait = (this.backoff[from] = this.backoff[from] ? this.backoff[from] * 2 : T.retryMs);
      this.blockedUntil[from] = this.clock + wait;
      return this.set(TIER_ORDER[i - 1]!);
    }
    const up = TIER_ORDER[i + 1];
    if (up && measured >= T.upWindowMs && this.clock >= this.blockedUntil[up] && this.mean(T.upWindowMs) < T.upFrameMs) {
      return this.set(up);
    }
    return null;
  }

  private mean(windowMs: number): number {
    const from = this.clock - windowMs;
    let sum = 0;
    let n = 0;
    for (let k = this.samples.length - 1; k >= 0 && this.samples[k]!.at >= from; k--) {
      sum += this.samples[k]!.ms;
      n++;
    }
    return n ? sum / n : 0;
  }

  private set(tier: Tier): Tier {
    this.tier = tier;
    this.changes++;
    this.sinceChange = 0;
    this.samples = [];
    return tier;
  }
}
