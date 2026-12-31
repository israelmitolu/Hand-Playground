import { blendPose, placeHand, POSES, type Pose } from "./poses";
import type { HandSource } from "./source";
import type { HandFrame } from "./types";

/**
 * The mouse (or a finger on the screen) as a hand: moving it moves an open
 * hand, pressing clenches it, letting go opens it. Everything downstream takes
 * it for a tracked hand, so each effect charges, fires and casts as it does on
 * camera. Left alone, the hand plays by itself.
 */

export const POINTER_TUNING = {
  /** Time constants for reaching the pointer, and for wandering when nobody steers. */
  follow: 0.035,
  wander: 0.45,
  /** Time to clench or open. */
  grip: 0.09,
  /** A quick click still charges a little: the fist is held at least this long. */
  minPress: 0.5,
  /** Seconds without the pointer moving before the hand plays by itself again. */
  patience: 5,
  /** Its own routine: seconds per round, and when in it the fist is held. */
  round: 7,
  fist: [3.6, 5] as const,
} as const;

/** Whether a visitor is steering the homepage's hand right now. */
export const pointerState = { driving: false };

export interface PointerArea {
  /** Whole stage, px. */
  width: number;
  height: number;
  /** The hand stays above this line, clear of the buttons. */
  floor: number;
}

export interface PointerOptions {
  area: () => PointerArea;
  mirrored: () => boolean;
  /** The effect is a wand: the hand points, and its tip follows the pointer. */
  wand: () => boolean;
  /** Reduced motion: hold still unless steered. */
  still: boolean;
  /** Listens here; presses on anything in `ignore` are left alone. */
  target: HTMLElement;
  ignore: string;
}

/** Palm length in px for a stage of this size. */
export function pointerPalm(width: number, height: number, wand: boolean): number {
  const size = Math.min(230, Math.max(88, Math.min(width, height) * 0.21));
  return wand ? size * 0.62 : size;
}

/** The leaning wand's tip, from the middle of the palm, in palm lengths. */
const WAND_TILT = -0.45;
const WAND_REACH = 3.17;

/** The wand's own round: a circle for a shield, then a flick at it from the side. */
function wandRound(t: number, a: PointerArea): { x: number; y: number; tilt: number } {
  const r = Math.min(a.width, a.floor) * 0.15;
  const cx = a.width * 0.36;
  const cy = a.floor * 0.45;
  const turn = Math.min(1, Math.max(0, (t - 0.6) / 1.5)) * Math.PI * 2.15;
  if (t < 2.3) return { x: cx + r * Math.sin(turn), y: cy - r * Math.cos(turn), tilt: WAND_TILT };
  // Steps aside, winds back, whips the wand over, then drifts back to where it began.
  const smooth = (from: number, to: number) => {
    const k = Math.min(1, Math.max(0, (t - from) / (to - from)));
    return k * k * (3 - 2 * k);
  };
  const out = smooth(2.3, 3.1);
  const back = smooth(4.5, 6.6);
  const aside = { x: cx + a.width * 0.4, y: cy + r * 0.3 };
  const start = { x: cx, y: cy - r };
  const end = { x: cx + r * Math.sin(turn), y: cy - r * Math.cos(turn) };
  const mix = (p: number, q: number, k: number) => p + (q - p) * k;
  return {
    x: mix(mix(end.x, aside.x, out), start.x, back),
    y: mix(mix(end.y, aside.y, out), start.y, back),
    tilt: WAND_TILT + 0.75 * out - 1.7 * Math.min(1, Math.max(0, (t - 3.3) / 0.13)) + 0.95 * back,
  };
}

export class PointerSource implements HandSource {
  readonly kind = "pointer";
  private raf = 0;
  private readonly off = new AbortController();
  private x = 0;
  private y = 0;
  private px = 0;
  private py = 0;
  private grip = 0;
  private pressed = false;
  private pressedAt = -Infinity;
  private movedAt = -Infinity;
  private last = 0;
  private roundStart = 0;

  constructor(private readonly o: PointerOptions) {}

  async start(emit: (frame: HandFrame) => void): Promise<void> {
    const { signal } = this.off;
    const { target, ignore } = this.o;
    const now = () => performance.now() / 1000;
    const move = (e: PointerEvent) => {
      const box = target.getBoundingClientRect();
      this.px = e.clientX - box.left;
      this.py = e.clientY - box.top;
      this.movedAt = now();
    };
    target.addEventListener("pointermove", move, { signal });
    target.addEventListener(
      "pointerdown",
      (e) => {
        if (e.button !== 0 || (e.target instanceof Element && e.target.closest(ignore))) return;
        move(e);
        this.pressed = true;
        this.pressedAt = now();
      },
      { signal },
    );
    const up = () => (this.pressed = false);
    window.addEventListener("pointerup", up, { signal });
    window.addEventListener("pointercancel", up, { signal });
    // The mouse has left the page: nothing to follow.
    document.documentElement.addEventListener("pointerleave", () => !this.pressed && (this.movedAt = -Infinity), { signal });

    this.last = this.roundStart = now();
    const tick = () => {
      this.raf = requestAnimationFrame(tick);
      emit(this.step(now()));
    };
    this.raf = requestAnimationFrame(tick);
  }

  /** The hand at a time (seconds, any steady clock). Public for tests. */
  step(t: number): HandFrame {
    const T = POINTER_TUNING;
    const { area, mirrored, wand, still } = this.o;
    const a = area();
    const isWand = wand();
    const dt = Math.min(0.1, Math.max(0, t - this.last));
    const first = this.x === 0 && this.y === 0;
    this.last = t;
    const driving = this.pressed || t - this.movedAt < T.patience;
    if (!driving && pointerState.driving) this.roundStart = t;
    pointerState.driving = driving;

    const palm = pointerPalm(a.width, a.height, isWand);
    let tilt = isWand ? WAND_TILT : 0.08;
    let fist = false;
    let goal: { x: number; y: number };
    if (driving) {
      goal = { x: this.px, y: Math.min(this.py, a.floor - (isWand ? 0 : palm * 0.4)) };
      fist = this.pressed || t - this.pressedAt < T.minPress;
    } else if (still) {
      goal = { x: a.width / 2, y: a.floor * 0.5 };
    } else {
      const at = (t - this.roundStart) % T.round;
      if (isWand) {
        const w = wandRound(at, a);
        goal = w;
        tilt = w.tilt;
      } else {
        const k = t * 0.55;
        goal = { x: a.width * (0.5 + 0.3 * Math.sin(k)), y: a.floor * (0.5 + 0.16 * Math.sin(k * 1.7 + 0.6)) };
        fist = at > T.fist[0] && at < T.fist[1];
      }
    }
    const ease = (tau: number) => (first || (still && !driving) ? 1 : 1 - Math.exp(-dt / tau));
    const k = ease(driving ? T.follow : isWand ? 0.05 : T.wander);
    this.x += (goal.x - this.x) * k;
    this.y += (goal.y - this.y) * k;
    this.grip += ((fist ? 1 : 0) - this.grip) * (1 - Math.exp(-dt / T.grip));

    const open: Pose = isWand && !fist && this.grip < 0.5 ? POSES.point : POSES.open;
    const pose = blendPose(open, POSES.fist, this.grip);
    // The pointer is where the light is: the palm, or the tip of the wand (while it is out).
    const reach = isWand ? WAND_REACH * palm * (1 - this.grip) : 0;
    const lean = driving || still ? tilt : WAND_TILT;
    const placed = placeHand(pose, {
      x: this.x - Math.sin(lean) * reach,
      y: this.y + Math.cos(lean) * reach,
      palm,
      tilt,
    });
    const flip = mirrored();
    return {
      t: t * 1000,
      width: a.width,
      height: a.height,
      hands: [
        {
          handedness: "Right",
          score: 1,
          landmarks: placed.map((p) => ({ x: flip ? 1 - p.x / a.width : p.x / a.width, y: p.y / a.height, z: p.z / a.width })),
        },
      ],
    };
  }

  /** Stands in for the events in tests: where the pointer is, and whether it is pressed. */
  steer(x: number, y: number, pressed: boolean, t: number): void {
    this.px = x;
    this.py = y;
    this.movedAt = t;
    if (pressed && !this.pressed) this.pressedAt = t;
    this.pressed = pressed;
  }

  stop(): void {
    this.off.abort();
    cancelAnimationFrame(this.raf);
    pointerState.driving = false;
  }
}
