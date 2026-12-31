import { stageFit, toBox } from "../hands/mapping";
import { FINGERTIPS, LM } from "../hands/skeleton";
import type { Point3, ProcessedFrame, ProcessedHand } from "../hands/types";

export const MAX_HANDS = 2;

/** Tunables for how gestures drive the particle field. Times in seconds. */
export const FORCE_TUNING = {
  /** Time constant for pinch/fist strength to ease in and out. */
  gestureEase: 0.08,
  /** Time constant for fingertip speed: frames arrive slower than they are drawn, so raw speed stutters. */
  speedEase: 0.05,
  /** Time constant for a hand's influence to fade when it appears or leaves. */
  presenceEase: 0.25,
  /** Outward speed given to a hand's particles on an open-palm burst (world units/s). */
  burstSpeed: 4,
  /** After a burst the spring pulling particles home drops to (1 - burstSlack) and recovers with this time constant. */
  burstSlack: 0.9,
  burstRecover: 0.4,
  /** Time constant for the sideways-palm strength: slower than gestures, so a held flame doesn't flicker. */
  sideEase: 0.15,
} as const;

const PALM = [LM.WRIST, LM.INDEX_MCP, LM.MIDDLE_MCP, LM.RING_MCP, LM.PINKY_MCP] as const;

const smoothstep = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/**
 * How far the palm is turned edge-on to the camera: 0 facing it, 1 sideways
 * (as if holding something on an upturned palm). Two estimates, and the more
 * sideways one wins:
 * - 3D: how much the palm's normal (knuckle line × palm axis, with MediaPipe's
 *   relative z) points at the camera.
 * - 2D: the knuckle span on screen against the palm's length on screen, which
 *   is about 0.8 facing the camera and shrinks as the hand turns. This one
 *   doesn't rely on z, which is the noisiest coordinate.
 */
export function palmSideways(lm: ReadonlyArray<Point3>, width: number, height: number): number {
  const w = lm[LM.WRIST];
  const im = lm[LM.INDEX_MCP];
  const mm = lm[LM.MIDDLE_MCP];
  const pm = lm[LM.PINKY_MCP];
  if (!w || !im || !mm || !pm) return 0;
  const sx = width || 1;
  const sy = height || 1;
  const a = [(im.x - pm.x) * sx, (im.y - pm.y) * sy, (im.z - pm.z) * sx] as const;
  const b = [(mm.x - w.x) * sx, (mm.y - w.y) * sy, (mm.z - w.z) * sx] as const;
  const n = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]] as const;
  const facing3 = Math.abs(n[2]) / (Math.hypot(n[0], n[1], n[2]) || 1);
  const facing2 = Math.hypot(a[0], a[1]) / (Math.hypot(b[0], b[1]) || 1) / 0.8;
  return 1 - smoothstep(0.35, 0.65, Math.min(facing3, facing2));
}

/**
 * World space for the particle scene: the origin is the screen centre and one
 * unit is half the shorter screen side, so forces feel the same on a phone and
 * a desktop.
 */
export interface Viewport {
  width: number;
  height: number;
}

export function worldUnit(v: Viewport): number {
  return Math.max(1, Math.min(v.width, v.height) / 2);
}

/**
 * Turns smoothed, classified hands into the uniforms the particle shader
 * reads: fingertip, pinch and palm points in world space, eased gesture
 * strengths, and a one-frame burst impulse on the rising edge of open palm.
 * Framework-free: the R3F component copies these arrays into uniforms.
 */
export class HandForces {
  /** 2 hands × 5 fingertips, xy in world units. */
  readonly tips = new Float32Array(MAX_HANDS * 5 * 2);
  /** The same points' speed, eased, world units per second. 0 when the hand is away. */
  readonly tipVel = new Float32Array(MAX_HANDS * 5 * 2);
  readonly pinchPoint = new Float32Array(MAX_HANDS * 2);
  readonly palm = new Float32Array(MAX_HANDS * 2);
  /** Per hand: presence 0..1, pinch 0..1, fist 0..1, spring scale 0..1. */
  readonly state = new Float32Array(MAX_HANDS * 4);
  /** Per hand: outward speed to add this frame (non-zero only on the burst frame). */
  readonly burst = new Float32Array(MAX_HANDS);
  /** Per hand: 1 if the subject's left hand, else 0 (for colour). */
  readonly isLeft = new Float32Array(MAX_HANDS);
  /** Per hand: open-palm strength 0..1, eased like pinch and fist. */
  readonly open = new Float32Array(MAX_HANDS);
  /** Per hand: wrist to middle-finger knuckle, in world units (how big the hand looks). */
  readonly size = new Float32Array(MAX_HANDS).fill(0.3);
  /** Per hand: 1 if the tracker reports it this frame (presence, in state, eases). */
  readonly seen = new Uint8Array(MAX_HANDS);
  /** Per hand: 0 with the palm facing the camera, 1 with it turned edge-on (held sideways), eased. */
  readonly side = new Float32Array(MAX_HANDS);
  /** Per hand: the top edge of the palm, where something held in it would rest. */
  readonly top = new Float32Array(MAX_HANDS * 2);

  /** Per hand: 1 while the hand points, and the same eased, 0..1. */
  readonly pointing = new Uint8Array(MAX_HANDS);
  readonly point = new Float32Array(MAX_HANDS);
  /** Per hand: from the knuckle to the tip of the pointing finger, or of the pair if there are two (x, y, x, y). */
  readonly finger = new Float32Array(MAX_HANDS * 4);

  private readonly lastOpenSince: number[] = Array(MAX_HANDS).fill(Number.NaN);
  private readonly sinceBurst: number[] = Array(MAX_HANDS).fill(Infinity);
  /** Total bursts fired, for tests and the debug readout. */
  bursts = 0;

  constructor(private readonly tuning: typeof FORCE_TUNING = FORCE_TUNING) {}

  update(
    frame: ProcessedFrame,
    dt: number,
    view: Viewport,
    opts: { burst?: boolean; mirrored?: boolean; backdrop?: boolean } = {},
  ): void {
    const T = this.tuning;
    const U = worldUnit(view);
    const fit = stageFit(frame.width, frame.height, view.width, view.height, opts.mirrored, opts.backdrop);
    const toWorld = (x: number, y: number): [number, number] => {
      const p = toBox(x, y, fit);
      return [(p.x - view.width / 2) / U, (view.height / 2 - p.y) / U];
    };
    const ease = (tau: number) => 1 - Math.exp(-dt / tau);

    const bySlot: Array<ProcessedHand | undefined> = Array(MAX_HANDS).fill(undefined);
    for (const h of frame.hands) if (h.slot < MAX_HANDS) bySlot[h.slot] = h;

    this.burst.fill(0);
    for (let s = 0; s < MAX_HANDS; s++) {
      const hand = bySlot[s];
      const o = s * 4;
      const present = hand ? 1 : 0;
      this.state[o] = this.state[o]! + (present - this.state[o]!) * ease(T.presenceEase);
      this.sinceBurst[s] = this.sinceBurst[s]! + dt;

      const wasSeen = this.seen[s] === 1;
      this.seen[s] = 0;
      if (!hand) this.tipVel.fill(0, s * 10, s * 10 + 10);

      if (hand) {
        // Positions are only updated while the hand is seen; when it leaves,
        // particles keep heading for the last known points as influence fades.
        FINGERTIPS.forEach((idx, f) => {
          const lm = hand.landmarks[idx];
          if (!lm) return;
          const [x, y] = toWorld(lm.x, lm.y);
          const i = (s * 5 + f) * 2;
          if (wasSeen && dt > 0) {
            const k = ease(T.speedEase);
            this.tipVel[i] = this.tipVel[i]! + ((x - this.tips[i]!) / dt - this.tipVel[i]!) * k;
            this.tipVel[i + 1] = this.tipVel[i + 1]! + ((y - this.tips[i + 1]!) / dt - this.tipVel[i + 1]!) * k;
          }
          this.tips[i] = x;
          this.tips[i + 1] = y;
        });
        const thumb = hand.landmarks[LM.THUMB_TIP];
        const index = hand.landmarks[LM.INDEX_TIP];
        if (thumb && index) {
          const [x, y] = toWorld((thumb.x + index.x) / 2, (thumb.y + index.y) / 2);
          this.pinchPoint[s * 2] = x;
          this.pinchPoint[s * 2 + 1] = y;
        }
        const w = hand.landmarks[LM.WRIST];
        const im = hand.landmarks[LM.INDEX_MCP];
        const pm = hand.landmarks[LM.PINKY_MCP];
        if (w && im && pm) {
          const [x, y] = toWorld((w.x + im.x + pm.x) / 3, (w.y + im.y + pm.y) / 3);
          this.palm[s * 2] = x;
          this.palm[s * 2 + 1] = y;
        }
        this.seen[s] = 1;
        const mid = hand.landmarks[LM.MIDDLE_TIP];
        const midBase = hand.landmarks[LM.MIDDLE_MCP];
        if (im && index && mid && midBase) {
          // Slides from the index finger to the middle of the two as the second straightens.
          const pair = 0.5 * smoothstep(1.0, 1.2, hand.features.extension[1]);
          const between = (a: Point3, b: Point3) => toWorld(a.x + (b.x - a.x) * pair, a.y + (b.y - a.y) * pair);
          this.finger.set([...between(im, midBase), ...between(index, mid)], s * 4);
        }
        this.isLeft[s] = hand.handedness === "Left" ? 1 : 0;
        let topY = -Infinity;
        for (const idx of PALM) {
          const lm = hand.landmarks[idx];
          if (lm) topY = Math.max(topY, toWorld(lm.x, lm.y)[1]);
        }
        if (topY > -Infinity) {
          this.top[s * 2] = this.palm[s * 2]!;
          this.top[s * 2 + 1] = topY;
        }
        const mm = hand.landmarks[LM.MIDDLE_MCP];
        if (w && mm) {
          const [ax, ay] = toWorld(w.x, w.y);
          const [bx, by] = toWorld(mm.x, mm.y);
          this.size[s] = Math.hypot(bx - ax, by - ay);
        }

        // Rising edge of open palm: a new gestureSince we have not burst for yet.
        if (hand.gesture === "open" && hand.gestureSince !== this.lastOpenSince[s]) {
          this.lastOpenSince[s] = hand.gestureSince;
          if (opts.burst !== false) {
            this.burst[s] = T.burstSpeed;
            this.sinceBurst[s] = 0;
            this.bursts++;
          }
        }
      }

      const k = ease(T.gestureEase);
      const pinch = hand?.gesture === "pinch" ? 1 : 0;
      const fist = hand?.gesture === "fist" ? 1 : 0;
      const open = hand?.gesture === "open" ? 1 : 0;
      this.pointing[s] = hand?.gesture === "point" ? 1 : 0;
      this.point[s] = this.point[s]! + (this.pointing[s]! - this.point[s]!) * k;
      this.open[s] = this.open[s]! + (open - this.open[s]!) * k;
      const side = hand ? palmSideways(hand.landmarks, frame.width, frame.height) : 0;
      this.side[s] = this.side[s]! + (side - this.side[s]!) * ease(T.sideEase);
      this.state[o + 1] = this.state[o + 1]! + (pinch - this.state[o + 1]!) * k;
      this.state[o + 2] = this.state[o + 2]! + (fist - this.state[o + 2]!) * k;
      this.state[o + 3] = 1 - T.burstSlack * Math.exp(-this.sinceBurst[s]! / T.burstRecover);
    }
  }
}
