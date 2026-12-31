/**
 * Lightning as geometry: jagged, branching paths made of short straight
 * segments, written into flat arrays the scene uploads as instances.
 * Framework-free. Positions are in world units.
 */

export interface BoltStyle {
  /** Core half-width at the root. */
  width: number;
  /** Radius of the light around it. */
  glow: number;
  /** 0..1. */
  bright: number;
  /** How far it strays from straight, as a share of its length. */
  rough: number;
  /** Side branches off each path. */
  branches: number;
  /** Generations of branches: 0 is a bare bolt. */
  depth: number;
  /** Width at the tip, as a share of the root (1 for an arc between two points). */
  taper: number;
}

export class BoltBatch {
  /** Per segment: ax, ay, bx, by. */
  readonly seg: Float32Array;
  /** Per segment: core half-width at a and at b, glow radius, brightness. */
  readonly info: Float32Array;
  count = 0;

  constructor(
    readonly capacity: number,
    private readonly random: () => number = Math.random,
  ) {
    this.seg = new Float32Array(capacity * 4);
    this.info = new Float32Array(capacity * 4);
  }

  clear(): void {
    this.count = 0;
  }

  /** A bolt from a to b. Both ends stay put; everything between wanders, and branches split off it. */
  strike(ax: number, ay: number, bx: number, by: number, s: BoltStyle): void {
    const R = this.random;
    const len = Math.hypot(bx - ax, by - ay);
    if (len < 1e-4) return;
    // Midpoint displacement: halve, push sideways, halve the push, repeat. It
    // gives big bends with smaller and smaller kinks on them, like the real thing.
    const levels = s.depth >= 2 ? 5 : s.depth === 1 ? 4 : 3;
    const n = 1 << levels;
    const xs = new Float64Array(n + 1);
    const ys = new Float64Array(n + 1);
    xs[0] = ax;
    ys[0] = ay;
    xs[n] = bx;
    ys[n] = by;
    const nx = -(by - ay) / len;
    const ny = (bx - ax) / len;
    let push = len * s.rough;
    for (let step = n; step > 1; step >>= 1) {
      for (let i = step >> 1; i < n; i += step) {
        const j = (R() * 2 - 1) * push;
        xs[i] = (xs[i - (step >> 1)]! + xs[i + (step >> 1)]!) / 2 + nx * j;
        ys[i] = (ys[i - (step >> 1)]! + ys[i + (step >> 1)]!) / 2 + ny * j;
      }
      push *= 0.56;
    }
    const w = (u: number) => s.width * (1 + (s.taper - 1) * u);
    for (let i = 0; i < n; i++) {
      this.piece(xs[i]!, ys[i]!, xs[i + 1]!, ys[i + 1]!, w(i / n), w((i + 1) / n), s.glow, s.bright);
    }
    if (s.depth <= 0) return;
    const heading = Math.atan2(by - ay, bx - ax);
    for (let k = 0; k < s.branches; k++) {
      const u = 0.15 + 0.7 * ((k + R()) / s.branches);
      const i = Math.min(n - 1, Math.round(u * n));
      const a = heading + (R() < 0.5 ? -1 : 1) * (0.35 + 0.65 * R());
      const l = len * (1 - u * 0.6) * (0.28 + 0.32 * R());
      this.strike(xs[i]!, ys[i]!, xs[i]! + Math.cos(a) * l, ys[i]! + Math.sin(a) * l, {
        width: w(u) * 0.55,
        glow: s.glow * 0.6,
        bright: s.bright * 0.85,
        rough: s.rough * 1.1,
        branches: Math.max(1, s.branches - 1),
        depth: s.depth - 1,
        taper: 0.25,
      });
    }
  }

  /** One straight piece. */
  piece(ax: number, ay: number, bx: number, by: number, wa: number, wb: number, glow: number, bright: number) {
    if (this.count >= this.capacity) return;
    const o = this.count++ * 4;
    this.seg.set([ax, ay, bx, by], o);
    this.info.set([wa, wb, glow, bright], o);
  }
}

/**
 * The bolts standing out of a ball of lightning. Each keeps its direction for a
 * few drawings while its path re-forms, then strikes somewhere else, so the
 * ball crackles instead of fizzing like static.
 */
export class Crown {
  private readonly spokes: Array<{ angle: number; reach: number; life: number }>;

  constructor(
    readonly size: number,
    private readonly random: () => number = Math.random,
  ) {
    this.spokes = Array.from({ length: size }, () => ({ angle: 0, reach: 1, life: 0 }));
  }

  /** One drawing: `share` 0..1 of the spokes, out to `reach` world units from (x, y). */
  draw(batch: BoltBatch, x: number, y: number, reach: number, share: number, style: BoltStyle): void {
    const R = this.random;
    this.spokes.forEach((s, i) => {
      if (--s.life < 0) {
        // Spread round the circle, with one long one for every two short.
        s.angle = ((i + R() * 1.4) / this.size) * Math.PI * 2;
        s.reach = i % 3 === 0 ? 0.8 + 0.35 * R() : 0.35 + 0.35 * R();
        s.life = 1 + Math.floor(R() * 5);
      }
      if ((i * 7) % this.size >= share * this.size) return;
      const a = s.angle + (R() - 0.5) * 0.12;
      const l = reach * s.reach;
      const flicker = 0.7 + 0.3 * R();
      batch.strike(x, y, x + Math.cos(a) * l, y + Math.sin(a) * l, {
        ...style,
        width: style.width * (0.6 + 0.5 * s.reach),
        bright: style.bright * flicker,
      });
    });
  }
}
