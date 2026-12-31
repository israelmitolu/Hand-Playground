import { MAX_HANDS } from "../particles/handForces";
import type { acting } from "./acting";
import type { Blast } from "./handFx";
import { WAND_TUNING, type Bolt } from "./spells";

/**
 * The title's letters as loose things: they lean away from the light, strain
 * toward a charging fist, and are thrown by an explosion or knocked by a bolt
 * before springing back. Lengths in letter heights, times in seconds.
 */
export const LETTER_TUNING = {
  /** The spring home: how fast it swings, and how soon it settles (1 is no overshoot). */
  swing: 6.5,
  settle: 0.42,
  /** Speed an explosion gives the nearest letter, and the distance at which that halves. */
  blast: 17,
  blastReach: 1.7,
  /** How far letters lean from the light. */
  lean: 0.14,
  leanReach: 1.1,
  /** How far they are drawn in by a full charge, and how much they shake. */
  pull: 0.3,
  shake: 0.02,
  /** A bolt knocks the letters it passes this close to, this hard. */
  boltNear: 0.6,
  boltKick: 12,
} as const;

export interface Letter {
  /** Its place, px from the stage's top left, and how far it is from there now. */
  hx: number;
  hy: number;
  x: number;
  y: number;
  /** Radians. */
  turn: number;
  vx: number;
  vy: number;
  vturn: number;
}

export const makeLetter = (hx: number, hy: number): Letter => ({ hx, hy, x: 0, y: 0, turn: 0, vx: 0, vy: 0, vturn: 0 });

interface Knock {
  letter: Letter;
  /** Seconds until the bolt gets there. */
  wait: number;
  dx: number;
  dy: number;
}

export class LetterField {
  letters: Letter[] = [];
  /** Letter height, px. */
  size = 100;
  private time = 0;
  private seenBlasts = new WeakSet<Blast>();
  private seenBolts = new WeakSet<Bolt>();
  private knocks: Knock[] = [];

  /** `unit`: px per world unit; `cx`, `cy`: the stage's centre, px. */
  update(now: typeof acting, dt: number, unit: number, cx: number, cy: number): void {
    const T = LETTER_TUNING;
    const L = this.size;
    this.time += dt;
    const px = (x: number) => cx + x * unit;
    const py = (y: number) => cy - y * unit;

    for (const b of now.charge?.blasts ?? []) {
      if (this.seenBlasts.has(b)) continue;
      this.seenBlasts.add(b);
      this.throwFrom(px(b.x), py(b.y), b.strength);
    }
    for (const b of now.wand?.bolts ?? []) {
      if (this.seenBolts.has(b)) continue;
      this.seenBolts.add(b);
      this.aim(b, px, py, unit);
    }
    this.knocks = this.knocks.filter((k) => {
      k.wait -= dt;
      if (k.wait > 0) return true;
      k.letter.vx += k.dx * T.boltKick * L;
      k.letter.vy += k.dy * T.boltKick * L;
      k.letter.vturn += (k.dx - k.dy) * 6;
      return false;
    });

    const w = T.swing;
    // Small steps keep the spring stable if a frame is late.
    const steps = Math.max(1, Math.ceil(dt / 0.02));
    const h = dt / steps;
    this.letters.forEach((l, i) => {
      let gx = 0;
      let gy = 0;
      const f = now.forces;
      for (let s = 0; f && s < MAX_HANDS; s++) {
        const here = f.state[s * 4]!;
        if (here < 0.02) continue;
        const dx = l.hx - px(f.palm[s * 2]!);
        const dy = l.hy - py(f.palm[s * 2 + 1]!);
        const d = Math.hypot(dx, dy) || 1;
        const charge = now.charge?.charge[s] ?? 0;
        const lean = T.lean * Math.exp(-((d / L / T.leanReach) ** 2)) * here * (1 - charge);
        const pull = T.pull * charge * Math.min(1, d / L) / (1 + d / L / 3);
        gx += (dx / d) * (lean - pull) * L;
        gy += (dy / d) * (lean - pull) * L;
        const shake = T.shake * charge * charge * L;
        gx += Math.sin(this.time * 71 + i * 2.4) * shake;
        gy += Math.cos(this.time * 83 + i * 1.7) * shake;
      }
      for (let n = 0; n < steps; n++) {
        l.vx += (w * w * (gx - l.x) - 2 * T.settle * w * l.vx) * h;
        l.vy += (w * w * (gy - l.y) - 2 * T.settle * w * l.vy) * h;
        l.vturn += (-w * w * l.turn - 2 * T.settle * w * l.vturn) * h;
        l.x += l.vx * h;
        l.y += l.vy * h;
        l.turn += l.vturn * h;
      }
    });
  }

  private throwFrom(x: number, y: number, strength: number) {
    const T = LETTER_TUNING;
    const L = this.size;
    this.letters.forEach((l, i) => {
      const dx = l.hx + l.x - x;
      const dy = l.hy + l.y - y;
      const d = Math.hypot(dx, dy) || 1;
      const v = (T.blast * (0.35 + 0.65 * strength) * L) / (1 + (d / L / T.blastReach) ** 2);
      l.vx += (dx / d) * v;
      l.vy += (dy / d) * v;
      // Alternate letters spin opposite ways, more the harder they are thrown.
      l.vturn += (v / L) * (i % 2 ? 0.55 : -0.55) * (0.6 + 0.4 * Math.sin(i * 5.1));
    });
  }

  private aim(b: Bolt, px: (x: number) => number, py: (y: number) => number, unit: number) {
    const near = LETTER_TUNING.boltNear * this.size;
    for (const l of this.letters) {
      let before = 0;
      for (let i = 0; i + 1 < b.path.length; i++) {
        const [ax, ay] = [px(b.path[i]!.x), py(b.path[i]!.y)];
        const [bx, by] = [px(b.path[i + 1]!.x), py(b.path[i + 1]!.y)];
        const len = Math.hypot(bx - ax, by - ay) || 1;
        const [dx, dy] = [(bx - ax) / len, (by - ay) / len];
        const along = Math.min(len, Math.max(0, (l.hx - ax) * dx + (l.hy - ay) * dy));
        if (Math.hypot(ax + dx * along - l.hx, ay + dy * along - l.hy) < near) {
          this.knocks.push({ letter: l, wait: (before + along) / unit / WAND_TUNING.boltSpeed, dx, dy });
          break;
        }
        before += len;
      }
    }
  }

  /** Whether every letter is home and still, so there is nothing to redraw. */
  get resting(): boolean {
    return this.letters.every((l) => Math.abs(l.x) + Math.abs(l.y) < 0.05 && Math.abs(l.vx) + Math.abs(l.vy) < 0.5 && Math.abs(l.turn) < 1e-3);
  }
}
