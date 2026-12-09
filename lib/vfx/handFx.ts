import { MAX_HANDS, type HandForces } from "../particles/handForces";

/**
 * Gesture logic for the cel-shaded effects: what is charging, where, and when
 * something is released. Framework-free and per frame; the scene reads these
 * fields into shader uniforms. Times in seconds, positions in world units.
 */

export const ORB_TUNING = {
  /** Open palm (or pinch) held this long charges the orb fully. */
  chargeTime: 0.7,
  /** After letting go, the orb holds its charge this long before fading... */
  holdGrace: 0.8,
  /** ...and then fades over this long. */
  decayTime: 1.2,
  /** A fist releases the orb only if it is at least this charged. */
  releaseMin: 0.25,
  /** How long a shockwave lasts. */
  shockLife: 0.7,
  /** Time constant for the orb following the hand. */
  follow: 0.05,
} as const;

export interface Shock {
  x: number;
  y: number;
  age: number;
  /** Charge at release, 0..1. */
  strength: number;
  /** Hand size at release: the shockwave scales with it. */
  size: number;
}

const present = (f: HandForces, h: number) => f.state[h * 4]! > 0.5;

export class OrbController {
  readonly charge = new Float32Array(MAX_HANDS);
  readonly x = new Float32Array(MAX_HANDS);
  readonly y = new Float32Array(MAX_HANDS);
  /** Orb radius in world units (0 when uncharged). */
  readonly radius = new Float32Array(MAX_HANDS);
  readonly shocks: Shock[] = [];
  releases = 0;
  private readonly idleFor: number[] = Array(MAX_HANDS).fill(0);
  private readonly wasFist: boolean[] = Array(MAX_HANDS).fill(false);

  constructor(private readonly tuning: typeof ORB_TUNING = ORB_TUNING) {}

  /** Returns true on a frame where an orb was released. */
  update(f: HandForces, dt: number): boolean {
    const T = this.tuning;
    let released = false;
    for (let h = 0; h < MAX_HANDS; h++) {
      const here = present(f, h);
      const pinch = f.state[h * 4 + 1]!;
      const fist = f.state[h * 4 + 2]!;
      const holding = here && (f.open[h]! > 0.5 || pinch > 0.5);
      let c = this.charge[h]!;
      if (holding) {
        c += dt / T.chargeTime;
        this.idleFor[h] = 0;
      } else {
        this.idleFor[h] = this.idleFor[h]! + dt;
        if (this.idleFor[h]! > T.holdGrace || !here) c -= dt / T.decayTime;
      }
      c = Math.min(1, Math.max(0, c));

      // Sits on the palm, moves to the fingertips while pinching.
      const tx = f.palm[h * 2]! + (f.pinchPoint[h * 2]! - f.palm[h * 2]!) * pinch;
      const ty = f.palm[h * 2 + 1]! + (f.pinchPoint[h * 2 + 1]! - f.palm[h * 2 + 1]!) * pinch;
      if (this.charge[h] === 0) {
        this.x[h] = tx;
        this.y[h] = ty;
      } else {
        const k = 1 - Math.exp(-dt / T.follow);
        this.x[h] = this.x[h]! + (tx - this.x[h]!) * k;
        this.y[h] = this.y[h]! + (ty - this.y[h]!) * k;
      }

      const isFist = here && fist > 0.5;
      if (isFist && !this.wasFist[h] && c >= T.releaseMin) {
        this.shocks.push({ x: this.x[h]!, y: this.y[h]!, age: 0, strength: c, size: f.size[h]! });
        this.releases++;
        released = true;
        c = 0;
      }
      this.wasFist[h] = isFist;
      this.charge[h] = c;
      // Grows fast at first: a small orb appears at once, then swells.
      const grow = 1 - (1 - c) * (1 - c);
      this.radius[h] = c > 0 ? f.size[h]! * 0.6 * (1 - 0.45 * pinch) * (0.3 + 0.7 * grow) : 0;
    }
    for (const s of this.shocks) s.age += dt;
    while (this.shocks.length && this.shocks[0]!.age > T.shockLife) this.shocks.shift();
    return released;
  }
}

export const CHARGE_TUNING = {
  /** A fist held this long charges fully. */
  chargeTime: 1.0,
  /** Opening the fist releases only if it is at least this charged. */
  releaseMin: 0.25,
  /** If the hand leaves (or tracking drops) mid-charge, the charge drains over this long. */
  decayTime: 0.6,
  /** How long an explosion lasts. */
  blastLife: 1.1,
} as const;

export interface Blast {
  x: number;
  y: number;
  age: number;
  /** Charge at release, 0..1. */
  strength: number;
  /** Hand size at release: the explosion scales with it. */
  size: number;
}

/**
 * Hold a fist to charge; open it to explode. Used by Fire, Blue fire and
 * Lightning. A release needs the hand to be seen opening: if tracking loses a
 * clenched hand, the charge drains instead of going off.
 */
export class FistCharge {
  readonly charge = new Float32Array(MAX_HANDS);
  readonly blasts: Blast[] = [];
  releases = 0;
  private readonly wasFist: boolean[] = Array(MAX_HANDS).fill(false);

  constructor(private readonly tuning: typeof CHARGE_TUNING = CHARGE_TUNING) {}

  /** Returns true on a frame where a charge was released. */
  update(f: HandForces, dt: number): boolean {
    const T = this.tuning;
    let released = false;
    for (let h = 0; h < MAX_HANDS; h++) {
      const seen = f.seen[h] === 1;
      const isFist = seen && f.state[h * 4 + 2]! > 0.5;
      let c = this.charge[h]!;
      if (isFist) {
        c += dt / T.chargeTime;
      } else if (seen && this.wasFist[h] && c >= T.releaseMin) {
        this.blasts.push({ x: f.palm[h * 2]!, y: f.palm[h * 2 + 1]!, age: 0, strength: Math.min(1, c), size: f.size[h]! });
        this.releases++;
        released = true;
        c = 0;
      } else {
        c -= dt / T.decayTime;
      }
      this.charge[h] = Math.min(1, Math.max(0, c));
      this.wasFist[h] = isFist;
    }
    for (const b of this.blasts) b.age += dt;
    while (this.blasts.length && this.blasts[0]!.age > T.blastLife) this.blasts.shift();
    return released;
  }
}
