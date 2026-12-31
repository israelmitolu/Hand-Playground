import { describe, expect, it } from "vitest";
import { computeFeatures, GestureClassifier, GESTURE_THRESHOLDS } from "@/lib/hands/gestures";
import { HandPipeline } from "@/lib/hands/pipeline";
import { decodeFrame, parseRecording } from "@/lib/hands/recording";
import type { GestureFeatures } from "@/lib/hands/types";
import { HandForces } from "@/lib/particles/handForces";
import { boltStretch, findCircle, rayCircle, WandController, type TrailPoint } from "@/lib/vfx/spells";
import demo from "@/public/replays/demo.json";
import intro from "@/public/replays/intro.json";
import spells from "@/public/replays/spells.json";

const VIEW = { width: 1440, height: 900 };

/** Plays a clip through the whole chain, drawing at 60 fps with a tracker that delivers `trackerFps`. */
function play(clip: unknown, trackerFps = 30) {
  const rec = parseRecording(clip);
  const pipeline = new HandPipeline();
  const forces = new HandForces();
  const wand = new WandController();
  const casts: Array<{ t: number; kind: string }> = [];
  let frame = pipeline.process(decodeFrame(rec.frames[0]!, rec.width, rec.height));
  let next = 0;
  const end = rec.frames.at(-1)!.t;
  for (let t = 0; t <= end; t += 1000 / 60) {
    if (t >= next) {
      const f = rec.frames.findLast((x) => x.t <= t)!;
      frame = pipeline.process(decodeFrame(f, rec.width, rec.height));
      next += 1000 / trackerFps;
    }
    forces.update(frame, 1 / 60, VIEW);
    const c = wand.update(forces, 1 / 60);
    if (c.bolt) casts.push({ t, kind: "bolt" });
    if (c.shield) casts.push({ t, kind: "shield" });
  }
  return { casts, wand };
}

describe("the pointing gesture", () => {
  const settle = (extension: GestureFeatures["extension"], pinch = 1) => {
    const c = new GestureClassifier();
    for (let t = 0; t < 400; t += 33) c.update({ pinch, extension, thumbSpread: 0.4 }, t);
    return c.gesture;
  };
  it("is one or two straight fingers over curled ones, not a fist", () => {
    expect(settle([1.3, 1.3, 0.75, 0.75])).toBe("point");
    expect(settle([1.3, 0.75, 0.72, 0.72])).toBe("point"); // averages 0.87: under the fist threshold
  });
  it("leaves the other gestures as they were", () => {
    expect(settle([0.8, 0.75, 0.75, 0.75])).toBe("fist");
    expect(settle([1.2, 0.9, 0.9, 0.9], 0.2)).toBe("pinch");
    expect(settle([1.3, 1.3, 1.3, 1.1])).toBe("none");
  });
  it("reads right all through the synthetic wand clip", () => {
    const rec = parseRecording(spells);
    const p = new HandPipeline();
    const out = rec.frames.map((f) => p.process(decodeFrame(f, rec.width, rec.height)));
    for (const a of rec.annotations ?? []) {
      const span = out.filter((f) => f.t >= a.from + GESTURE_THRESHOLDS.dwellMs + 60 && f.t <= a.to);
      expect(span.length).toBeGreaterThan(10);
      expect(new Set(span.map((f) => f.hands[0]?.gesture))).toEqual(new Set([a.gesture]));
    }
  });
  it("never turns up in the clips that don't point", () => {
    for (const clip of [demo, intro]) {
      const rec = parseRecording(clip);
      const p = new HandPipeline();
      const seen = rec.frames.flatMap((f) => p.process(decodeFrame(f, rec.width, rec.height)).hands.map((h) => h.gesture));
      expect(seen).not.toContain("point");
    }
    expect(computeFeatures([], 1, 1).pinch).toBe(0);
  });
});

describe("casting", () => {
  // 60 is a fast laptop, 30 a phone, 15 a slow device.
  it.each([60, 30, 15])("the wand clip casts a shield and two bolts, at %i detections a second", (fps) => {
    const { casts, wand } = play(spells, fps);
    expect(casts.map((c) => c.kind)).toEqual(["shield", "bolt", "bolt"]);
    expect(casts[0]!.t).toBeGreaterThan(1500);
    expect(casts[0]!.t).toBeLessThan(2500);
    console.log(`[measured] ${fps}/s: ${casts.map((c) => `${c.kind} ${Math.round(c.t)} ms`).join(", ")}`);
    expect(wand.boltCount).toBe(2);
  });
  it("casts nothing from other gestures", () => {
    expect(play(demo).casts).toEqual([]);
    expect(play(intro).casts).toEqual([]);
  });
});

describe("findCircle", () => {
  const draw = (turns: number, rx: number, ry: number, n = 40): TrailPoint[] =>
    Array.from({ length: n }, (_, i) => {
      const a = (i / (n - 1)) * Math.PI * 2 * turns;
      return { x: 2 + rx * Math.cos(a), y: 1 + ry * Math.sin(a), age: (n - 1 - i) * 0.03 };
    });
  it("finds a closed circle, wobbly ones included, either way round", () => {
    const c = findCircle(draw(1, 0.5, 0.4), 0.3)!;
    expect(c.x).toBeCloseTo(2, 1);
    expect(c.y).toBeCloseTo(1, 1);
    expect(c.r).toBeCloseTo(0.45, 1);
    expect(findCircle(draw(-1, 0.5, 0.5), 0.3)).not.toBeNull();
  });
  it("ignores half a circle, a scribble back and forth, and tiny loops", () => {
    expect(findCircle(draw(0.5, 0.5, 0.5), 0.3)).toBeNull();
    expect(findCircle(draw(1, 0.5, 0.05), 0.3)).toBeNull();
    expect(findCircle(draw(1, 0.05, 0.05), 0.3)).toBeNull();
  });
});

describe("bolts and shields", () => {
  it("turns a bolt back at a shield it meets head-on", () => {
    const w = new WandController();
    w.shields.push({ x: 0, y: 0, r: 0.5, age: 1, hitX: 0, hitY: 0, sinceHit: Infinity });
    w.fire(-2, 0, 1, 0, 0.3);
    const [from, hit, end] = w.bolts[0]!.path;
    expect(from).toEqual({ x: -2, y: 0 });
    expect(hit!.x).toBeCloseTo(-0.5);
    expect(end!.x).toBeLessThan(-3);
    // The shield rings when the bolt gets there, not when it is fired.
    expect(w.shields[0]!.sinceHit).toBeLessThan(0);
  });
  it("lets a bolt out of the shield it is fired from", () => {
    expect(rayCircle(0, 0, 1, 0, { x: 0, y: 0, r: 1 })).toBeNull();
    expect(rayCircle(-2, 0, -1, 0, { x: 0, y: 0, r: 1 })).toBeNull();
  });
  it("lights only the stretch between a bolt's tail and head, round corners too", () => {
    const b = { path: [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 9 }], age: 0.25, size: 1 }; // 2 units along
    const s = boltStretch(b, 1.5);
    expect(s).toHaveLength(3);
    expect(s[0]!.x).toBeCloseTo(0.5);
    expect(s[2]!.y).toBeCloseTo(1);
  });
});
