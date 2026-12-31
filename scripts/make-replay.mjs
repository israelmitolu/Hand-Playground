// Generates two SYNTHETIC clips: public/replays/demo.json (two hands, for
// developing and testing without a camera) and public/replays/spells.json (one
// hand with a wand, for the Spells effect). The hand is a kinematic toy
// (lib/hands/poses.ts), and Gaussian jitter imitates tracker noise. Depth (z)
// is only roughly consistent. The file says "source": "synthetic" and carries
// annotations of the gesture each span is meant to show.
//   node scripts/make-replay.mjs
import { writeFileSync } from "node:fs";
import { blendPose, placeHand, POSES } from "../lib/hands/poses.ts";

const lerp = (a, b, k) => a + (b - a) * k;

const FPS = 30;

// Deterministic PRNG so the file is reproducible.
let seed = 0x5eed1234;
const rand = () => {
  seed |= 0;
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const gauss = () => Math.sqrt(-2 * Math.log(rand() || 1e-9)) * Math.cos(2 * Math.PI * rand());

/** Keyframes [time s, pose name]; null pose = hand out of view. */
function poseAt(keys, t) {
  for (let i = 0; i < keys.length - 1; i++) {
    const [t0, a] = keys[i];
    const [t1, b] = keys[i + 1];
    if (t >= t0 && t < t1) {
      if (!a || !b) return a && t < t1 ? POSES[a] : null;
      return blendPose(POSES[a], POSES[b], (t - t0) / (t1 - t0));
    }
  }
  const last = keys.at(-1)[1];
  return last ? POSES[last] : null;
}

const DEMO_HANDS = [
  {
    h: "R",
    side: 1, // thumb toward +x in the (unmirrored) image
    keys: [[0, "relaxed"], [0.6, "open"], [2.2, "open"], [2.6, "pinch"], [4.6, "pinch"], [5.0, "open"], [6.0, "open"],
      [6.4, "fist"], [8.4, "fist"], [8.6, "open"], [10.2, "open"], [10.6, "relaxed"], [11.0, null], [12, null]],
    center: (t) => {
      const pinchPhase = t > 2.6 && t < 4.6 ? (t - 2.6) / 2 : 0;
      return [
        0.34 + 0.04 * Math.sin(t * 0.9) + 0.08 * Math.sin(pinchPhase * Math.PI * 2),
        0.6 + 0.03 * Math.sin(t * 1.3) - 0.08 * (1 - Math.cos(pinchPhase * Math.PI * 2)) / 2,
      ];
    },
  },
  {
    h: "L",
    side: -1,
    keys: [[0, "open"], [5.5, "open"], [5.8, null], [7.2, "relaxed"], [8.6, "relaxed"], [9.0, "pinch"], [10.6, "pinch"],
      [11.0, "open"], [12, "open"]],
    center: (t) => [0.68 + 0.05 * Math.sin(t * 0.6 + 1), 0.58 + 0.04 * Math.sin(t * 1.1)],
    // 2.2–5.0 s: the open hand turns edge-on (palm up, fingers pointing inward), as if holding something.
    turn: (t) => ramp(t, 2.2, 2.8) * (1 - ramp(t, 4.6, 5.2)),
  },
];

const DEMO_ANNOTATIONS = [
  { hand: "Right", from: 800, to: 2200, gesture: "open" },
  { hand: "Right", from: 2800, to: 4600, gesture: "pinch" },
  { hand: "Right", from: 5200, to: 6000, gesture: "open" },
  { hand: "Right", from: 6600, to: 8400, gesture: "fist" },
  { hand: "Right", from: 8800, to: 10200, gesture: "open" },
  { hand: "Left", from: 200, to: 5500, gesture: "open" },
  { hand: "Left", from: 7400, to: 8600, gesture: "none" },
  { hand: "Left", from: 9200, to: 10600, gesture: "pinch" },
  { hand: "Left", from: 11200, to: 12000, gesture: "open" },
];

/** 0 before t0, 1 after t1, eased between. */
function ramp(t, t0, t1) {
  const k = Math.min(1, Math.max(0, (t - t0) / (t1 - t0)));
  return k * k * (3 - 2 * k);
}

const r4 = (n) => Math.round(n * 1e4) / 1e4;

/** Writes one clip. `jitter`: tracker-like noise, as a fraction of the frame width. */
function writeClip({ file, W, H, duration, jitter, hands, annotations }) {
  const frames = [];
  for (let i = 0; i < FPS * duration; i++) {
    const t = i / FPS;
    const tracked = [];
    for (const hand of hands) {
      const pose = poseAt(hand.keys, t);
      if (!pose) continue;
      const [cx, cy] = hand.center(t);
      const P = hand.palm(t) * H; // palm length in px
      const placed = placeHand(pose, { x: cx * W, y: cy * H, palm: P, tilt: hand.tilt(t), turn: hand.turn?.(t) ?? 0, side: hand.side });
      const lm = placed.flatMap(({ x: px, y: py, z }) => {
        return [
          r4(px / W + gauss() * jitter),
          r4(py / H + gauss() * jitter * (W / H)),
          r4(z / W + gauss() * jitter * (5 / 3)),
        ];
      });
      tracked.push({ h: hand.h, s: 0.97, lm });
    }
    frames.push({ t: Math.round((i * 1000) / FPS * 10) / 10, hands: tracked });
  }

  const json = JSON.stringify({
    format: "hand-playground/replay",
    version: 1,
    source: "synthetic",
    createdAt: "2026-12-08T00:00:00.000Z",
    width: W,
    height: H,
    annotations,
    frames,
  });
  const out = new URL(`../public/replays/${file}`, import.meta.url);
  writeFileSync(out, json);
  console.log(`wrote ${out.pathname}: ${frames.length} frames, ${(json.length / 1024).toFixed(0)} KiB`);
}

// Size changes over the clip, to test scale invariance.
const demoPalm = (t) => 0.17 * (1 + 0.1 * Math.sin(t * 0.5));
writeClip({
  file: "demo.json",
  W: 1280,
  H: 720,
  duration: 12,
  jitter: 0.0012,
  hands: DEMO_HANDS.map((h) => ({ ...h, palm: demoPalm, tilt: (t) => 0.15 * Math.sin(t * 0.7 + (h.side > 0 ? 0 : 2)) })),
  annotations: DEMO_ANNOTATIONS,
});

// Spells: draws a circle (a shield), steps aside and flicks a bolt at it, flicks
// one the other way, then charges a fist and opens it. Starts and ends alike.
const between = (t, keys) => {
  for (let i = 0; i + 1 < keys.length; i++) {
    const [t0, a] = keys[i];
    const [t1, b] = keys[i + 1];
    if (t <= t1) return a.map((v, k) => lerp(v, b[k], ramp(t, t0, t1)));
  }
  return keys.at(-1)[1];
};
const CIRCLE = [0.7, 2.2];
const R = 0.09;
writeClip({
  file: "spells.json",
  W: 900,
  H: 900,
  duration: 11,
  jitter: 0.0006,
  hands: [
    {
      h: "R",
      side: 1,
      keys: [[0, "point"], [6.6, "point"], [6.9, "fist"], [8.3, "fist"], [8.45, "open"], [9.6, "open"], [10.1, "point"], [11, "point"]],
      palm: () => 0.13,
      // [x, y, tilt]
      ...(() => {
        const at = (t) => {
          const [x, y, tilt] = between(t, [
            [0, [0.3, 0.68, 0]], [2.3, [0.3, 0.68, 0]], [3.0, [0.8, 0.62, 0.05]], [3.5, [0.8, 0.6, 0.35]],
            [3.64, [0.8, 0.58, -1.0]], [4.4, [0.8, 0.59, -0.95]], [5.0, [0.6, 0.66, -0.5]], [5.3, [0.6, 0.66, -0.55]],
            [5.44, [0.62, 0.64, 0.8]], [6.2, [0.62, 0.65, 0.75]], [6.9, [0.5, 0.56, 0.05]], [9.4, [0.5, 0.56, 0]], [10.6, [0.3, 0.68, 0]],
          ]);
          const k = Math.min(1, Math.max(0, (t - CIRCLE[0]) / (CIRCLE[1] - CIRCLE[0])));
          const a = k * Math.PI * 2.15;
          return [x + R * Math.sin(a), y + R * (1 - Math.cos(a)), tilt];
        };
        // The hand comes back from the circle's last few degrees as it moves off.
        const settle = (t) => 1 - ramp(t, 2.2, 2.6);
        const home = (t) => (t > CIRCLE[1] ? [R * Math.sin(Math.PI * 0.15), R * (1 - Math.cos(Math.PI * 0.15))] : [0, 0]);
        return {
          center: (t) => [at(t)[0] - home(t)[0] * (1 - settle(t)), at(t)[1] - home(t)[1] * (1 - settle(t))],
          tilt: (t) => at(t)[2],
        };
      })(),
    },
  ],
  annotations: [
    { hand: "Right", from: 200, to: 6500, gesture: "point" },
    { hand: "Right", from: 7000, to: 8250, gesture: "fist" },
    { hand: "Right", from: 8550, to: 9500, gesture: "open" },
    { hand: "Right", from: 10200, to: 11000, gesture: "point" },
  ],
});
