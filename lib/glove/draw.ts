import { LM } from "../hands/skeleton";

/**
 * A cel-shaded cartoon glove drawn from 21 hand landmarks: what stands in for
 * the visitor's hand when there is no camera picture. Framework-free; the
 * caller supplies points in canvas pixels (z in the same scale, smaller is
 * nearer, as MediaPipe has it).
 */

export interface GlovePoint {
  x: number;
  y: number;
  z: number;
}

export interface GloveColors {
  line: string;
  shade: string;
  light: string;
  cuff: string;
  cuffShade: string;
}

type Circle = { x: number; y: number; r: number };

/** Finger chains, knuckle to tip, with radii in palm lengths. */
const FINGER_R = [0.175, 0.175, 0.165, 0.15];
const THUMB_R = [0.2, 0.195, 0.18, 0.16];
const FINGERS = [LM.PINKY_MCP, LM.RING_MCP, LM.MIDDLE_MCP, LM.INDEX_MCP];
const OUTLINE = 0.045;

const at = (p: GlovePoint, r: number): Circle => ({ x: p.x, y: p.y, r });
const mix = (a: GlovePoint, b: GlovePoint, k: number): GlovePoint => ({
  x: a.x + (b.x - a.x) * k,
  y: a.y + (b.y - a.y) * k,
  z: a.z + (b.z - a.z) * k,
});

/** Fills a chain of circles joined by their outer tangents: a tapered, jointed limb. */
function limb(ctx: CanvasRenderingContext2D, cs: Circle[], grow = 0, dx = 0, dy = 0, scale = 1) {
  cs.forEach((c, i) => {
    const r = c.r * scale + grow;
    ctx.beginPath();
    ctx.arc(c.x + dx, c.y + dy, r, 0, Math.PI * 2);
    ctx.fill();
    const n = cs[i + 1];
    if (!n) return;
    const d = Math.hypot(n.x - c.x, n.y - c.y);
    if (d < 1e-3) return;
    const r2 = n.r * scale + grow;
    const a = Math.atan2(n.y - c.y, n.x - c.x);
    const b = Math.acos(Math.max(-1, Math.min(1, (r - r2) / d)));
    ctx.beginPath();
    ctx.moveTo(c.x + dx + r * Math.cos(a + b), c.y + dy + r * Math.sin(a + b));
    ctx.lineTo(n.x + dx + r2 * Math.cos(a + b), n.y + dy + r2 * Math.sin(a + b));
    ctx.lineTo(n.x + dx + r2 * Math.cos(a - b), n.y + dy + r2 * Math.sin(a - b));
    ctx.lineTo(c.x + dx + r * Math.cos(a - b), c.y + dy + r * Math.sin(a - b));
    ctx.fill();
  });
}

/** Fills the convex hull of some circles: the palm. */
function hull(ctx: CanvasRenderingContext2D, cs: Circle[], grow = 0) {
  const pts: Array<[number, number]> = [];
  for (const c of cs) {
    for (let i = 0; i < 20; i++) {
      const a = (i / 20) * Math.PI * 2;
      pts.push([c.x + (c.r + grow) * Math.cos(a), c.y + (c.r + grow) * Math.sin(a)]);
    }
  }
  pts.sort((p, q) => p[0] - q[0] || p[1] - q[1]);
  const half = (list: Array<[number, number]>) => {
    const out: Array<[number, number]> = [];
    for (const p of list) {
      while (out.length > 1) {
        const a = out[out.length - 2]!;
        const b = out[out.length - 1]!;
        if ((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]) > 0) break;
        out.pop();
      }
      out.push(p);
    }
    return out.slice(0, -1);
  };
  ctx.beginPath();
  [...half(pts), ...half(pts.slice().reverse())].forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.fill();
}

export function drawGlove(ctx: CanvasRenderingContext2D, lm: readonly GlovePoint[], colors: GloveColors) {
  if (lm.length < 21) return;
  const p = (i: number) => lm[i]!;
  const wrist = p(LM.WRIST);
  const mid = p(LM.MIDDLE_MCP);
  // Palm length; in 3D, so a hand tilted toward the camera keeps its thickness.
  const S = Math.hypot(mid.x - wrist.x, mid.y - wrist.y, (mid.z - wrist.z) * 0.7);
  if (S < 4) return;
  const o = OUTLINE * S;
  // Light from the upper left of the picture.
  const lx = -0.035 * S;
  const ly = -0.05 * S;

  const paint = (fill: string, fn: () => void) => {
    ctx.fillStyle = fill;
    fn();
  };
  const shadedLimb = (cs: Circle[], root: Circle[] = []) => {
    paint(colors.line, () => limb(ctx, cs, o));
    paint(colors.shade, () => limb(ctx, [...root, ...cs]));
    paint(colors.light, () => limb(ctx, [...root, ...cs], 0, lx, ly, 0.74));
  };

  // Cuff: a flared sleeve below the wrist, with a rolled band at its end.
  const down = Math.atan2(wrist.y - mid.y, wrist.x - mid.x);
  const ux = Math.cos(down);
  const uy = Math.sin(down);
  // Edge-on, the wrist is narrower.
  const across = Math.hypot(p(LM.INDEX_MCP).x - p(LM.PINKY_MCP).x, p(LM.INDEX_MCP).y - p(LM.PINKY_MCP).y) / S;
  const wide = 0.2 + 0.2 * Math.min(1, across / 0.8);
  const bar = (along: number, half: number, r: number): Circle[] => [
    { x: wrist.x + ux * along * S - uy * half * S, y: wrist.y + uy * along * S + ux * half * S, r: r * S },
    { x: wrist.x + ux * along * S + uy * half * S, y: wrist.y + uy * along * S - ux * half * S, r: r * S },
  ];
  const sleeve = [...bar(0.0, wide * 0.55, 0.12), ...bar(0.34, wide * 0.8, 0.1)];
  const band = bar(0.42, wide, 0.12);
  paint(colors.line, () => hull(ctx, sleeve, o));
  paint(colors.shade, () => hull(ctx, sleeve));

  const palm = [
    ...bar(-0.08, wide * 0.45, 0.16),
    at(mix(wrist, p(LM.THUMB_CMC), 0.8), 0.17 * S),
    at(p(LM.INDEX_MCP), 0.165 * S),
    at(p(LM.MIDDLE_MCP), 0.165 * S),
    at(p(LM.RING_MCP), 0.165 * S),
    at(p(LM.PINKY_MCP), 0.165 * S),
  ];
  const c = mix(wrist, mid, 0.55);
  const drawPalm = () => {
    paint(colors.line, () => hull(ctx, palm, o));
    paint(colors.shade, () => hull(ctx, palm));
    paint(colors.light, () => hull(ctx, palm.map((q) => ({ x: c.x + (q.x - c.x) * 0.88 + lx, y: c.y + (q.y - c.y) * 0.88 + ly, r: q.r * 0.8 }))));
  };

  // Fingers, farthest first. A finger's fill starts inside the palm, so no
  // outline crosses the knuckle where the two join.
  const chains = [
    ...FINGERS.map((m) => ({
      joints: [p(m), p(m + 1), p(m + 2), p(m + 3)],
      radii: FINGER_R,
      root: mix(p(m), wrist, 0.25),
    })),
    { joints: [p(1), p(2), p(3), p(4)], radii: THUMB_R, root: mix(p(1), p(LM.RING_MCP), 0.25) },
  ].sort((a, b) => b.joints[3]!.z + b.joints[2]!.z - (a.joints[3]!.z + a.joints[2]!.z));

  drawPalm();
  for (const f of chains) {
    shadedLimb(f.joints.map((j, i) => at(j, f.radii[i]! * S)), [at(f.root, f.radii[0]! * 0.9 * S)]);
  }

  paint(colors.line, () => limb(ctx, band, o));
  paint(colors.cuffShade, () => limb(ctx, band));
  paint(colors.cuff, () => limb(ctx, band, 0, lx * 0.6, ly * 0.6, 0.7));
}
