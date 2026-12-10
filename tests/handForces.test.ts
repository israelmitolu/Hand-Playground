import { describe, expect, it } from "vitest";
import { HandPipeline } from "@/lib/hands/pipeline";
import { decodeFrame, parseRecording } from "@/lib/hands/recording";
import { HandForces, palmSideways, worldUnit } from "@/lib/particles/handForces";
import type { ProcessedFrame } from "@/lib/hands/types";
import demo from "@/public/replays/demo.json";

const rec = parseRecording(demo);
const view = { width: 1440, height: 900 };

function play(view: { width: number; height: number }) {
  const pipeline = new HandPipeline();
  const forces = new HandForces();
  const log: Array<{ t: number; burst: number[]; state: number[]; side: number[]; left: number[] }> = [];
  let last = 0;
  for (const f of rec.frames) {
    const frame = pipeline.process(decodeFrame(f, rec.width, rec.height));
    forces.update(frame, (f.t - last) / 1000 || 1 / 30, view);
    last = f.t;
    log.push({ t: f.t, burst: [...forces.burst], state: [...forces.state], side: [...forces.side], left: [...forces.isLeft] });
  }
  return { forces, log };
}

describe("HandForces", () => {
  it("fires one burst per open-palm onset, not every frame it is held", () => {
    const { forces, log } = play(view);
    const burstFrames = log.filter((l) => l.burst.some((b) => b > 0));
    // Synthetic clip: right hand opens 3 times (0.6 s, 5.0 s, 8.6 s), left at 0 s and 11 s.
    console.log(`[measured] bursts over 12 s: ${forces.bursts} at ${burstFrames.map((b) => b.t).join(", ")} ms`);
    expect(forces.bursts).toBe(burstFrames.length);
    expect(forces.bursts).toBeGreaterThanOrEqual(4);
    expect(forces.bursts).toBeLessThanOrEqual(6);
  });

  it("eases pinch strength toward 1 while pinching and back to 0 after", () => {
    const { log } = play(view);
    const at = (ms: number) => log.find((l) => l.t >= ms)!;
    // Find the right hand's slot from the pinch window.
    const s = at(4000).state[1]! > at(4000).state[5]! ? 0 : 1;
    expect(at(4000).state[s * 4 + 1]).toBeGreaterThan(0.95);
    expect(at(5800).state[s * 4 + 1]).toBeLessThan(0.05);
    expect(at(7800).state[s * 4 + 2]).toBeGreaterThan(0.95); // fist
  });

  it("drops and recovers the spring after a burst", () => {
    const { log } = play(view);
    const i = log.findIndex((l) => l.t > 8000 && l.burst.some((b) => b > 0));
    const s = log[i]!.burst[0]! > 0 ? 0 : 1;
    expect(log[i]!.state[s * 4 + 3]).toBeLessThan(0.2);
    expect(log[i + 30]!.state[s * 4 + 3]).toBeGreaterThan(0.9);
  });

  it("maps into world units of half the shorter side", () => {
    expect(worldUnit(view)).toBe(450);
    const { forces } = play({ width: 390, height: 844 });
    for (let k = 0; k < forces.tips.length; k += 2) {
      expect(Math.abs(forces.tips[k]!)).toBeLessThan(390 / 2 / worldUnit({ width: 390, height: 844 }) + 0.5);
    }
  });
});

describe("palmSideways", () => {
  it("sees the synthetic clip's left hand turn sideways (2.8–4.6 s) and nothing else", () => {
    const { log } = play(view);
    const sideways = (l: (typeof log)[number], left: boolean) =>
      Math.max(...l.side.map((v, s) => (l.left[s] === (left ? 1 : 0) ? v : 0)));
    const during = log.filter((l) => l.t > 3000 && l.t < 4500);
    const outside = log.filter((l) => l.t < 2000 || l.t > 5800);
    console.log(`[measured] left-hand sideways 3.0–4.5 s: min ${Math.min(...during.map((l) => sideways(l, true))).toFixed(2)}; any hand outside 2–5.8 s: max ${Math.max(...outside.map((l) => Math.max(sideways(l, true), sideways(l, false)))).toFixed(2)}`);
    for (const l of during) expect(sideways(l, true)).toBeGreaterThan(0.9);
    for (const l of outside) expect(Math.max(sideways(l, true), sideways(l, false))).toBeLessThan(0.1);
  });

  // A flat palm in pixel units, facing the camera: wrist, then index, middle, pinky knuckles.
  const palm = (roll: number) => {
    const pts: Record<number, [number, number, number]> = {
      0: [0, 0, 0],
      5: [35, -95, 0],
      9: [0, -100, 0],
      13: [-27, -94, 0],
      17: [-50, -80, 0],
    };
    // Roll about the palm's long axis (y): x turns into depth.
    const lm = Array.from({ length: 21 }, (_, i) => {
      const [x, y, z] = pts[i] ?? [0, 0, 0];
      const c = Math.cos(roll);
      const s = Math.sin(roll);
      return { x: (500 + x * c - z * s) / 1000, y: (500 + y) / 1000, z: (x * s + z * c) / 1000 };
    });
    return lm;
  };
  const deg = Math.PI / 180;

  it("is 0 facing the camera and 1 edge-on, whatever the in-plane angle", () => {
    expect(palmSideways(palm(0), 1000, 1000)).toBe(0);
    expect(palmSideways(palm(30 * deg), 1000, 1000)).toBe(0);
    expect(palmSideways(palm(80 * deg), 1000, 1000)).toBe(1);
    expect(palmSideways(palm(-80 * deg), 1000, 1000)).toBe(1);
  });

  it("still sees a sideways palm when depth is flattened (z unreliable)", () => {
    const flat = palm(80 * deg).map((p) => ({ ...p, z: p.z * 0.2 }));
    expect(palmSideways(flat, 1000, 1000)).toBeGreaterThan(0.9);
  });

  it("is in between part-way round", () => {
    const v = palmSideways(palm(60 * deg), 1000, 1000);
    expect(v).toBeGreaterThan(0.1);
    expect(v).toBeLessThan(0.9);
  });
});

describe("fingertip speed", () => {
  const pipeline = new HandPipeline();
  const base = rec.frames.slice(0, 10).map((f) => pipeline.process(decodeFrame(f, rec.width, rec.height))).at(-1)!;
  const frameAt = (dx: number, hands = true): ProcessedFrame => ({
    ...base,
    hands: hands ? base.hands.map((h) => ({ ...h, landmarks: h.landmarks.map((p) => ({ ...p, x: p.x + dx })) })) : [],
  });
  it("follows a steady movement, and is zero when the hand first appears or is gone", () => {
    const forces = new HandForces();
    const view = { width: 1000, height: 1000 };
    forces.update(frameAt(0), 1 / 60, view);
    expect(forces.tipVel.every((v) => v === 0)).toBe(true);
    let before = 0;
    for (let i = 1; i <= 60; i++) {
      before = forces.tips[0]!;
      forces.update(frameAt(i * 0.001), 1 / 60, view);
    }
    expect(forces.tipVel[0]).toBeCloseTo((forces.tips[0]! - before) * 60, 2);
    forces.update(frameAt(0, false), 1 / 60, view);
    expect(forces.tipVel.every((v) => v === 0)).toBe(true);
  });
});
