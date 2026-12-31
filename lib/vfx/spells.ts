import { MAX_HANDS, type HandForces } from "../particles/handForces";

/**
 * The wand: two raised fingers (or one) hold it, its tip leaves a line of
 * light, a flick of it fires a bolt and a circle drawn with it raises a shield.
 * Framework-free and per frame. Times in seconds, positions in world units,
 * and every distance threshold in hand sizes, so it works near and far.
 */

export const WAND_TUNING = {
  /** From the fingertips to the wand's tip, in hand sizes. */
  length: 1.7,
  /** Time constant for the wand following the fingers: it magnifies their jitter. */
  follow: 0.03,
  /** How long the line of light lasts. */
  trailLife: 1.1,
  /** A flick: the tip covers this much, nearly straight, within the window. */
  flickReach: 3,
  flickWindow: 0.16,
  flickStraight: 0.92,
  /** The bolt leaves once the window holds only this share of the flick at its fastest, or after this long. */
  flickSlow: 0.55,
  flickWait: 0.14,
  /** A circle: at least this radius, this round (spread of the radius), and closed within `circleTime`. */
  circleRadius: 0.45,
  circleRound: 0.28,
  circleTurn: 5.2,
  circleTime: 2.6,
  /** No second spell for this long. */
  rest: 0.5,
  boltSpeed: 8,
  boltLife: 0.75,
  /** How far a bolt flies: well past the edge of the screen. */
  boltReach: 5,
  shieldLife: 4,
  shieldHit: 0.5,
} as const;

export interface TrailPoint {
  x: number;
  y: number;
  /** Seconds since it was drawn. */
  age: number;
}

export interface Bolt {
  /** Its path: straight, or bent where shields turned it away. */
  path: Array<{ x: number; y: number }>;
  age: number;
  size: number;
}

export interface Shield {
  x: number;
  y: number;
  r: number;
  age: number;
  /** Where a bolt last hit it, from the centre, and how long ago. */
  hitX: number;
  hitY: number;
  sinceHit: number;
}

/** The first point where a ray (unit direction) enters a circle, as a distance along it, or null. */
export function rayCircle(x: number, y: number, dx: number, dy: number, c: { x: number; y: number; r: number }): number | null {
  const ox = x - c.x;
  const oy = y - c.y;
  // From inside, a spell goes out: a shield only stops what comes at it.
  if (ox * ox + oy * oy <= c.r * c.r) return null;
  const b = ox * dx + oy * dy;
  const d = b * b - (ox * ox + oy * oy - c.r * c.r);
  if (d < 0 || b >= 0) return null;
  return -b - Math.sqrt(d);
}

/** The newest part of a stroke that closes a circle, or null. `size`: the hand's. */
export function findCircle(pts: readonly TrailPoint[], size: number): { x: number; y: number; r: number } | null {
  const T = WAND_TUNING;
  const n = pts.length - 1;
  const end = pts[n];
  if (!end) return null;
  for (let i = n - 8; i >= 0; i--) {
    const start = pts[i]!;
    if (start.age > T.circleTime) break;
    if (Math.hypot(end.x - start.x, end.y - start.y) > size * 0.8) continue;
    const count = n - i + 1;
    let cx = 0;
    let cy = 0;
    for (let k = i; k <= n; k++) {
      cx += pts[k]!.x / count;
      cy += pts[k]!.y / count;
    }
    let mean = 0;
    let square = 0;
    let turn = 0;
    for (let k = i; k <= n; k++) {
      const ax = pts[k]!.x - cx;
      const ay = pts[k]!.y - cy;
      const r = Math.hypot(ax, ay);
      mean += r / count;
      square += (r * r) / count;
      if (k === n) continue;
      const bx = pts[k + 1]!.x - cx;
      const by = pts[k + 1]!.y - cy;
      turn += Math.atan2(ax * by - ay * bx, ax * bx + ay * by);
    }
    const spread = Math.sqrt(Math.max(0, square - mean * mean)) / (mean || 1);
    if (mean > size * T.circleRadius && spread < T.circleRound && Math.abs(turn) > T.circleTurn) return { x: cx, y: cy, r: mean };
  }
  return null;
}

export class WandController {
  /** The wand's tip and the direction it points in, per hand. */
  readonly tip = new Float32Array(MAX_HANDS * 2);
  readonly aim = new Float32Array(MAX_HANDS * 2);
  /** Its visible length: shorter as the fingers point at the camera. */
  readonly length = new Float32Array(MAX_HANDS);
  readonly trails: TrailPoint[][] = Array.from({ length: MAX_HANDS }, () => []);
  readonly bolts: Bolt[] = [];
  readonly shields: Shield[] = [];
  /** Spells cast so far. */
  boltCount = 0;
  shieldCount = 0;

  private readonly held: boolean[] = Array(MAX_HANDS).fill(false);
  private readonly rest = new Float32Array(MAX_HANDS);
  /** A flick under way: its direction, furthest reach and age. */
  private readonly flicks: Array<{ dx: number; dy: number; top: number; age: number } | null> = Array(MAX_HANDS).fill(null);

  /** Returns what was cast on this frame. */
  update(f: HandForces, dt: number): { bolt: boolean; shield: boolean } {
    const T = WAND_TUNING;
    const cast = { bolt: false, shield: false };
    for (const s of this.shields) {
      s.age += dt;
      s.sinceHit += dt;
    }
    while (this.shields.length && this.shields[0]!.age > T.shieldLife) this.shields.shift();
    for (const b of this.bolts) b.age += dt;
    while (this.bolts.length && this.bolts[0]!.age > T.boltLife) this.bolts.shift();

    for (let h = 0; h < MAX_HANDS; h++) {
      const trail = this.trails[h]!;
      for (const p of trail) p.age += dt;
      while (trail.length && trail[0]!.age > T.circleTime) trail.shift();
      this.rest[h] = Math.max(0, this.rest[h]! - dt);

      const holding = f.seen[h] === 1 && f.pointing[h] === 1;
      if (!holding) {
        this.held[h] = false;
        this.flicks[h] = null;
        continue;
      }
      const S = f.size[h]!;
      const [bx, by, fx, fy] = f.finger.subarray(h * 4, h * 4 + 4) as unknown as [number, number, number, number];
      const reach = Math.hypot(fx - bx, fy - by);
      // Pointing straight at the camera, a finger has no direction on screen: keep the last one.
      const steady = reach > S * 0.12 || !this.held[h];
      const dx = steady ? (fx - bx) / (reach || 1) : this.aim[h * 2]!;
      const dy = steady ? (fy - by) / (reach || 1) : this.aim[h * 2 + 1]!;
      const length = S * T.length * Math.min(1, reach / (S * 0.75));
      const k = this.held[h] ? 1 - Math.exp(-dt / T.follow) : 1;
      const ax = this.aim[h * 2]! + (dx - this.aim[h * 2]!) * k;
      const ay = this.aim[h * 2 + 1]! + (dy - this.aim[h * 2 + 1]!) * k;
      const a = Math.hypot(ax, ay) || 1;
      this.aim[h * 2] = ax / a;
      this.aim[h * 2 + 1] = ay / a;
      this.length[h] = this.length[h]! + (length - this.length[h]!) * k;
      const x = fx + this.aim[h * 2]! * this.length[h]!;
      const y = fy + this.aim[h * 2 + 1]! * this.length[h]!;
      if (!this.held[h]) trail.length = 0;
      this.held[h] = true;
      this.tip[h * 2] = x;
      this.tip[h * 2 + 1] = y;
      const last = trail.at(-1);
      // The tracker is slower than the screen, so the tip often hasn't moved.
      // Resting, the newest point stays new: a flick is measured from there.
      const moved = !last || Math.hypot(x - last.x, y - last.y) >= S * 0.03;
      if (moved) trail.push({ x, y, age: 0 });
      else last.age = 0;

      if (this.rest[h]! > 0) continue;
      if (this.flick(h, S, dt)) cast.bolt = true;
      else if (moved && !this.flicks[h] && this.circle(h, S)) cast.shield = true;
    }
    return cast;
  }

  private flick(h: number, S: number, dt: number): boolean {
    const T = WAND_TUNING;
    const trail = this.trails[h]!;
    const end = trail.at(-1)!;
    let path = 0;
    let i = trail.length - 1;
    while (i > 0 && trail[i - 1]!.age <= T.flickWindow) {
      path += Math.hypot(trail[i]!.x - trail[i - 1]!.x, trail[i]!.y - trail[i - 1]!.y);
      i--;
    }
    const start = trail[i]!;
    const dx = end.x - start.x;
    const dy = end.y - start.y;
    const reach = Math.hypot(dx, dy);
    const flick = this.flicks[h];
    if (!flick) {
      if (reach > S * T.flickReach && reach > path * T.flickStraight) this.flicks[h] = { dx: dx / reach, dy: dy / reach, top: reach, age: 0 };
      return false;
    }
    flick.age += dt;
    flick.top = Math.max(flick.top, reach);
    if (reach > flick.top * T.flickSlow && flick.age < T.flickWait) return false;
    this.flicks[h] = null;
    this.rest[h] = T.rest;
    this.fire(end.x, end.y, flick.dx, flick.dy, S);
    return true;
  }

  /** Sends a bolt off, bouncing it off any shield in its way (once per shield). */
  fire(x: number, y: number, dx: number, dy: number, size: number): void {
    const path = [{ x, y }];
    let left: number = WAND_TUNING.boltReach;
    const standing = this.shields.filter((s) => s.age < WAND_TUNING.shieldLife - 0.3);
    while (left > 0) {
      let hit: Shield | null = null;
      let at = left;
      for (const s of standing) {
        const d = rayCircle(x, y, dx, dy, s);
        if (d !== null && d < at) [hit, at] = [s, d];
      }
      x += dx * at;
      y += dy * at;
      left -= at;
      path.push({ x, y });
      if (!hit) break;
      standing.splice(standing.indexOf(hit), 1);
      const nx = (x - hit.x) / hit.r;
      const ny = (y - hit.y) / hit.r;
      // Struck now, though the bolt gets there a moment later.
      hit.hitX = nx;
      hit.hitY = ny;
      hit.sinceHit = -(WAND_TUNING.boltReach - left) / WAND_TUNING.boltSpeed;
      const d = 2 * (dx * nx + dy * ny);
      dx -= d * nx;
      dy -= d * ny;
    }
    this.bolts.push({ path, age: 0, size });
    this.boltCount++;
  }

  private circle(h: number, S: number): boolean {
    const c = findCircle(this.trails[h]!, S);
    if (!c) return false;
    this.shields.push({ x: c.x, y: c.y, r: Math.max(c.r * 1.15, S), age: 0, hitX: 0, hitY: 0, sinceHit: Infinity });
    if (this.shields.length > MAX_SHIELDS) this.shields.shift();
    this.shieldCount++;
    this.rest[h] = WAND_TUNING.rest;
    this.trails[h]!.length = 0;
    return true;
  }
}

export const MAX_SHIELDS = 3;

/** The lit stretch of a bolt's path at its age: the points from its tail to its head. */
export function boltStretch(b: Bolt, tail: number): Array<{ x: number; y: number }> {
  const head = b.age * WAND_TUNING.boltSpeed;
  const from = Math.max(0, head - tail);
  const out: Array<{ x: number; y: number }> = [];
  let at = 0;
  for (let i = 0; i + 1 < b.path.length; i++) {
    const p = b.path[i]!;
    const q = b.path[i + 1]!;
    const len = Math.hypot(q.x - p.x, q.y - p.y) || 1e-6;
    const on = (d: number) => ({ x: p.x + ((q.x - p.x) * d) / len, y: p.y + ((q.y - p.y) * d) / len });
    const a = Math.max(0, from - at);
    const z = Math.min(len, head - at);
    if (a < len && z > 0 && z > a) {
      if (!out.length) out.push(on(a));
      out.push(on(z));
    }
    at += len;
  }
  return out;
}
