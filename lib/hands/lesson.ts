import type { Feat } from "../effects";
import { LM } from "./skeleton";
import { blendPose, placeHand, POSES, type Pose } from "./poses";
import type { Point3 } from "./types";

/** The small looping hands that show each move. */
export const LESSON_LOOP = 2.6;

const ramp = (t: number, a: number, b: number) => {
  const k = Math.min(1, Math.max(0, (t - a) / (b - a)));
  return k * k * (3 - 2 * k);
};
/** Up at `a`, down again at `b`. */
const span = (t: number, a: number, b: number, ease = 0.3) => ramp(t, a, a + ease) * (1 - ramp(t, b, b + ease));

interface Beat {
  pose: Pose;
  tilt?: number;
  turn?: number;
  dx?: number;
  dy?: number;
}

/** Seconds into the loop; dx, dy in palm lengths. */
const LESSONS: Record<Feat, (t: number) => Beat> = {
  open: (t) => ({ pose: blendPose(POSES.fist, POSES.open, span(t, 0.3, 2.2)) }),
  side: (t) => ({ pose: POSES.open, turn: span(t, 0.4, 2.1, 0.4), dx: -0.35 * span(t, 0.4, 2.1, 0.4), dy: 0.1 * span(t, 0.4, 2.1, 0.4) }),
  pinch: (t) => ({ pose: blendPose(POSES.open, POSES.pinch, span(t, 0.5, 2)) }),
  release: (t) => {
    const fist = ramp(t, 0.35, 0.6) * (1 - ramp(t, 1.75, 1.87));
    return { pose: blendPose(POSES.open, POSES.fist, fist), dx: 0.03 * ramp(t, 0.8, 1.7) * fist * Math.sin(t * 55) };
  },
  point: (t) => ({ pose: blendPose(POSES.fist, POSES.point, span(t, 0.4, 2.2)) }),
  flick: (t) => ({ pose: POSES.point, tilt: 0.5 * ramp(t, 0.3, 0.8) - 1.15 * ramp(t, 1.1, 1.24) + 0.65 * ramp(t, 2, 2.5) }),
  circle: (t) => {
    const a = Math.PI * 2 * ramp(t, 0.3, 1.8);
    return { pose: POSES.point, dx: 0.5 * Math.sin(a), dy: 0.5 * (1 - Math.cos(a)) - 0.2 };
  },
};
/** The moment that says it all, for reduced motion. */
const STILL: Record<Feat, number> = { open: 1.4, side: 1.4, pinch: 1.4, release: 1.2, point: 1.4, flick: 1.5, circle: 1.8 };

/** A move's hand at time `t`, in a square of `size` px, and the line its fingertips draw, if that is the point of it. */
export function lessonHand(feat: Feat, t: number | null, size: number): { hand: Point3[]; line: Point3[] } {
  const at = t === null ? STILL[feat] : t % LESSON_LOOP;
  const place = (time: number) => {
    const { pose, tilt = 0, turn = 0, dx = 0, dy = 0 } = LESSONS[feat](time);
    const palm = size * 0.36;
    // As the visitor sees their own right hand in a mirror: thumb to the left.
    return placeHand(pose, { x: size * 0.5 + dx * palm, y: size * 0.64 + dy * palm, palm, tilt, turn, side: -1 });
  };
  const line: Point3[] = [];
  if (feat === "circle" || feat === "flick") {
    const from = feat === "circle" ? 0.3 : 1.1;
    for (let s = Math.max(from, at - 1.6); s < Math.min(at, feat === "circle" ? 1.8 : 1.24); s += 0.02) line.push(place(s)[LM.MIDDLE_TIP]!);
  }
  return { hand: place(at), line };
}
