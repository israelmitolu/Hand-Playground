import { MAX_HANDS, type HandForces } from "../particles/handForces";

/**
 * Gesture logic for the cel-shaded effects: what is charging, where, and when
 * something is released. Framework-free and per frame; the scene reads these
 * fields into shader uniforms. Times in seconds, positions in world units.
 */

/** How long a shockwave lasts. */
export const SHOCK_LIFE = 0.7;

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
 * Hold a fist to charge; open it to explode. Used by every
 * cel-shaded effect. A release needs the hand to be seen opening: if tracking loses a
 * clenched hand, the charge drains instead of going off.
 */
export class FistCharge {
  readonly charge = new Float32Array(MAX_HANDS);
  readonly blasts: Blast[] = [];
  releases = 0;
  /** 1 for a hand that released on the last update. */
  readonly released = new Uint8Array(MAX_HANDS);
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
      this.released[h] = 0;
      if (isFist) {
        c += dt / T.chargeTime;
      } else if (seen && this.wasFist[h] && c >= T.releaseMin) {
        this.blasts.push({ x: f.palm[h * 2]!, y: f.palm[h * 2 + 1]!, age: 0, strength: Math.min(1, c), size: f.size[h]! });
        this.releases++;
        this.released[h] = 1;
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

export const ORB_TUNING = {
  /** An orb forms in an open palm (or round a fist or pinch) over this long. */
  formTime: 0.5,
  /** With the hand relaxed or gone, it fades over this long. */
  fadeTime: 0.6,
  /** After exploding, the palm stays empty this long, so the blast reads on its own. */
  reformDelay: 0.8,
  /** Time constant for the orb following the hand. */
  follow: 0.05,
} as const;

/**
 * The Rasengan: an open palm holds one, a pinch shrinks it to the fingertips,
 * and a fist squeezes it, then swells it with charge until the hand opens and
 * it explodes (see FistCharge).
 */
export class OrbController {
  readonly fist = new FistCharge();
  /** How far each hand's orb has formed, 0..1. */
  readonly form = new Float32Array(MAX_HANDS);
  readonly x = new Float32Array(MAX_HANDS);
  readonly y = new Float32Array(MAX_HANDS);
  /** Orb radius in world units (0 when there is none). */
  readonly radius = new Float32Array(MAX_HANDS);
  private readonly wait = new Float32Array(MAX_HANDS);

  constructor(private readonly tuning: typeof ORB_TUNING = ORB_TUNING) {}

  /** Returns true on a frame where an orb exploded. */
  update(f: HandForces, dt: number): boolean {
    const T = this.tuning;
    const exploded = this.fist.update(f, dt);
    const k = 1 - Math.exp(-dt / T.follow);
    for (let h = 0; h < MAX_HANDS; h++) {
      const pinch = f.state[h * 4 + 1]!;
      const fist = f.state[h * 4 + 2]!;
      // Sits on the palm, moves to the fingertips while pinching.
      const tx = f.palm[h * 2]! + (f.pinchPoint[h * 2]! - f.palm[h * 2]!) * pinch;
      const ty = f.palm[h * 2 + 1]! + (f.pinchPoint[h * 2 + 1]! - f.palm[h * 2 + 1]!) * pinch;
      const follow = this.form[h] === 0 ? 1 : k;
      this.x[h] = this.x[h]! + (tx - this.x[h]!) * follow;
      this.y[h] = this.y[h]! + (ty - this.y[h]!) * follow;

      let form = this.form[h]!;
      if (this.fist.released[h]) {
        form = 0;
        this.wait[h] = T.reformDelay;
      } else if (this.wait[h]! > 0) {
        this.wait[h] = this.wait[h]! - dt;
      } else {
        const holding = f.seen[h] === 1 && Math.max(f.open[h]!, pinch, fist) > 0.5;
        form += holding ? dt / T.formTime : -dt / T.fadeTime;
      }
      form = Math.min(1, Math.max(0, form));
      this.form[h] = form;
      // Grows fast at first: a small orb appears at once, then swells.
      const grow = 1 - (1 - form) * (1 - form);
      const squeeze = 1 + fist * (1.1 * this.fist.charge[h]! - 0.3);
      this.radius[h] = f.size[h]! * 0.6 * grow * (1 - 0.45 * pinch) * squeeze;
    }
    return exploded;
  }
}
