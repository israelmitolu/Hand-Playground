import type { Point3 } from "./types.ts";

/**
 * A kinematic toy hand: palm geometry is fixed, fingers bend at three joints and
 * the thumb blends between hand-placed keyframes. It makes the synthetic clips
 * (scripts/make-replay.mjs), the hand the mouse plays on the homepage, and the
 * small hands that show each gesture. Not tracking output.
 *
 * In palm units (wrist to middle knuckle = 1): u toward the thumb, v along the
 * fingers, w toward the camera.
 */
type Vec3 = [number, number, number];

export interface Pose {
  /** Index to pinky, 0 straight to 1 curled. */
  curl: [number, number, number, number];
  spread: number;
  thumb: { open: number; fist: number; pinch: number };
}

const FINGERS = [
  { mcp: [0.33, 0.92], splay: 0.1, len: [0.45, 0.26, 0.22] }, // index
  { mcp: [0.0, 1.0], splay: 0.0, len: [0.5, 0.3, 0.23] }, // middle
  { mcp: [-0.27, 0.94], splay: -0.08, len: [0.46, 0.28, 0.22] }, // ring
  { mcp: [-0.5, 0.8], splay: -0.2, len: [0.36, 0.21, 0.19] }, // pinky
] as const;
const JOINT_MAX = [75, 100, 70].map((d) => (d * Math.PI) / 180);
const CMC: Vec3 = [0.22, 0.2, 0.02];
const THUMB_OPEN: Vec3[] = [[0.56, 0.37, 0.05], [0.81, 0.53, 0.05], [1.01, 0.69, 0.05]];
const THUMB_FIST: Vec3[] = [[0.42, 0.4, 0.12], [0.3, 0.62, 0.3], [0.08, 0.66, 0.4]];

export const POSES = {
  open: { curl: [0.05, 0.05, 0.05, 0.08], spread: 1, thumb: { open: 1, fist: 0, pinch: 0 } },
  relaxed: { curl: [0.45, 0.45, 0.45, 0.45], spread: 0.4, thumb: { open: 0.65, fist: 0.35, pinch: 0 } },
  pinch: { curl: [0.6, 0.35, 0.38, 0.4], spread: 0.5, thumb: { open: 0, fist: 0, pinch: 1 } },
  fist: { curl: [1, 1, 1, 1], spread: 0, thumb: { open: 0, fist: 1, pinch: 0 } },
  // Two fingers up, as if holding a wand along them.
  point: { curl: [0.03, 0.05, 1, 1], spread: 0, thumb: { open: 0, fist: 1, pinch: 0 } },
} satisfies Record<string, Pose>;

const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
const map3 = (f: (i: number) => number): Vec3 => [f(0), f(1), f(2)];
const add3 = (a: Vec3, b: Vec3) => map3((i) => a[i]! + b[i]!);

export function blendPose(a: Pose, b: Pose, k: number): Pose {
  return {
    curl: a.curl.map((c, i) => lerp(c, b.curl[i]!, k)) as Pose["curl"],
    spread: lerp(a.spread, b.spread, k),
    thumb: {
      open: lerp(a.thumb.open, b.thumb.open, k),
      fist: lerp(a.thumb.fist, b.thumb.fist, k),
      pinch: lerp(a.thumb.pinch, b.thumb.pinch, k),
    },
  };
}

/** 21 points in palm units for a pose. */
export function handPoints(pose: Pose): Vec3[] {
  const pts: Vec3[] = new Array(21);
  pts[0] = [0, 0, 0];
  FINGERS.forEach((f, fi) => {
    const splay = f.splay * pose.spread;
    const dir = [Math.sin(splay), Math.cos(splay)] as const;
    let p: Vec3 = [f.mcp[0], f.mcp[1], 0];
    pts[5 + fi * 4] = p;
    let theta = 0;
    for (let j = 0; j < 3; j++) {
      theta += pose.curl[fi]! * JOINT_MAX[j]!;
      const L = f.len[j]!;
      p = add3(p, [L * Math.cos(theta) * dir[0], L * Math.cos(theta) * dir[1], L * Math.sin(theta)]);
      pts[6 + fi * 4 + j] = p;
    }
  });
  const pinchTip = add3(pts[8]!, [0.04, -0.02, 0]);
  const pinchMcp: Vec3 = [0.48, 0.55, 0.15];
  const pinchIp = add3(map3((i) => lerp(pinchMcp[i]!, pinchTip[i]!, 0.5)), [0.1, 0, 0]);
  const pinchThumb = [pinchMcp, pinchIp, pinchTip];
  const { open, fist, pinch } = pose.thumb;
  const sum = open + fist + pinch || 1;
  pts[1] = CMC;
  for (let j = 0; j < 3; j++) {
    pts[2 + j] = map3((i) => (THUMB_OPEN[j]![i]! * open + THUMB_FIST[j]![i]! * fist + pinchThumb[j]![i]! * pinch) / sum);
  }
  return pts;
}

export interface Placement {
  /** Middle of the palm, px. */
  x: number;
  y: number;
  /** Palm length, px. */
  palm: number;
  /** In-plane lean, radians: 0 has the fingers up, positive leans right. */
  tilt?: number;
  /** 0 with the palm to the camera, 1 edge-on, as if holding something on it. */
  turn?: number;
  /** Which way the thumb points on screen: 1 right (default), -1 left. */
  side?: 1 | -1;
}

/** The pose's 21 points on screen, in px (z in the same scale, smaller is nearer). */
export function placeHand(pose: Pose, { x, y, palm, tilt = 0, turn = 0, side = 1 }: Placement): Point3[] {
  // A turned hand also leans its fingers away from the thumb's side.
  const a = tilt - side * 1.15 * turn;
  // Roll about the palm's long axis: across-the-palm turns into depth.
  const roll = 1.35 * turn;
  const vDir = [Math.sin(a), -Math.cos(a)] as const;
  const uDir = [side * Math.cos(a), side * Math.sin(a)] as const;
  const wx = x - palm * 0.5 * vDir[0];
  const wy = y - palm * 0.5 * vDir[1];
  return handPoints(pose).map(([u0, v, w0]) => {
    const u = u0 * Math.cos(roll) - w0 * Math.sin(roll);
    const w = u0 * Math.sin(roll) + w0 * Math.cos(roll);
    return { x: wx + palm * (u * uDir[0] + v * vDir[0]), y: wy + palm * (u * uDir[1] + v * vDir[1]), z: -palm * w };
  });
}
