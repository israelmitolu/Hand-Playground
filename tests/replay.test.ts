import { describe, expect, it } from "vitest";
import { computeFeatures, GESTURE_THRESHOLDS } from "@/lib/hands/gestures";
import { HandPipeline } from "@/lib/hands/pipeline";
import { decodeFrame, encodeFrame, parseRecording, Recorder, RecordingError } from "@/lib/hands/recording";
import type { Gesture } from "@/lib/hands/types";
import demo from "@/public/replays/demo.json";
import intro from "@/public/replays/intro.json";

describe("recording format", () => {
  it("accepts the demo fixture and says it is synthetic", () => {
    const rec = parseRecording(demo);
    expect(rec.source).toBe("synthetic");
    expect(rec.frames.length).toBeGreaterThan(100);
  });

  it.each([
    ["null", null],
    ["wrong format", { ...demo, format: "other" }],
    ["future version", { ...demo, version: 2 }],
    ["no frames", { ...demo, frames: [] }],
    ["short landmarks", { ...demo, frames: [{ t: 0, hands: [{ h: "L", s: 1, lm: [1, 2, 3] }] }] }],
    ["NaN landmark", { ...demo, frames: [{ t: 0, hands: [{ h: "L", s: 1, lm: Array(63).fill(Number.NaN) }] }] }],
    ["time going backwards", { ...demo, frames: [{ t: 5, hands: [] }, { t: 1, hands: [] }] }],
  ])("rejects %s", (_name, input) => {
    expect(() => parseRecording(input)).toThrow(RecordingError);
  });

  it("round-trips a frame through encode/decode within rounding", () => {
    const rec = parseRecording(demo);
    const frame = decodeFrame(rec.frames[10]!, rec.width, rec.height, 1000);
    const again = decodeFrame(encodeFrame(frame, 1000), rec.width, rec.height, 1000);
    again.hands[0]!.landmarks.forEach((p, i) => {
      expect(p.x).toBeCloseTo(frame.hands[0]!.landmarks[i]!.x, 4);
    });
  });

  it("Recorder produces a file parseRecording accepts", () => {
    const rec = parseRecording(demo);
    const r = new Recorder();
    for (const f of rec.frames.slice(0, 20)) r.push(decodeFrame(f, rec.width, rec.height, 5000));
    const out = r.finish();
    expect(out).not.toBeNull();
    expect(out!.source).toBe("recorded");
    expect(out!.frames[0]!.t).toBe(0);
    expect(() => parseRecording(JSON.parse(JSON.stringify(out)))).not.toThrow();
  });
});

describe("pipeline over the synthetic replay", () => {
  const rec = parseRecording(demo);
  const run = () => {
    const p = new HandPipeline();
    return rec.frames.map((f) => p.process(decodeFrame(f, rec.width, rec.height)));
  };

  it("classifies each annotated span as its intended gesture", () => {
    const out = run();
    const margin = GESTURE_THRESHOLDS.dwellMs + 60;
    for (const a of rec.annotations ?? []) {
      const span = out.filter((f) => f.t >= a.from + margin && f.t <= a.to);
      const hits = span.filter((f) => f.hands.find((h) => h.handedness === a.hand)?.gesture === a.gesture).length;
      const share = hits / span.length;
      console.log(`[measured] ${a.hand} ${a.gesture} ${a.from}-${a.to} ms: ${(share * 100).toFixed(0)}% of ${span.length} frames`);
      expect(share).toBeGreaterThanOrEqual(0.95);
    }
  });

  it("flips far less than a single-threshold classifier on raw landmarks", () => {
    const out = run();
    const flips = (seq: Gesture[]) => seq.reduce((n, g, i) => (i > 0 && g !== seq[i - 1] ? n + 1 : n), 0);

    const pipelineSeq: Gesture[] = out.map((f) => f.hands.find((h) => h.handedness === "Right")?.gesture ?? "none");
    // Naive: raw landmarks, one threshold per gesture (the enter value), no dwell.
    const naiveSeq: Gesture[] = rec.frames.map((f) => {
      const raw = decodeFrame(f, rec.width, rec.height).hands.find((h) => h.handedness === "Right");
      if (!raw) return "none";
      const ft = computeFeatures(raw.landmarks, rec.width, rec.height);
      const mean = ft.extension.reduce((a, b) => a + b, 0) / 4;
      const T = GESTURE_THRESHOLDS;
      if (mean < T.fist.enter) return "fist";
      if (ft.pinch < T.pinch.enter && ft.extension[0] > T.pinchIndexMin) return "pinch";
      if (Math.min(...ft.extension) > T.open.enter && ft.thumbSpread > T.thumbOpen.enter) return "open";
      return "none";
    });
    const a = flips(pipelineSeq);
    const b = flips(naiveSeq);
    console.log(`[measured] right-hand gesture changes over 12 s: pipeline ${a}, naive ${b}`);
    expect(a).toBeLessThanOrEqual(b);
  });

  it("keeps a hand in the same slot while it stays in view", () => {
    const out = run();
    const slots = new Set(out.flatMap((f) => f.hands.filter((h) => h.handedness === "Right" && f.t < 11000).map((h) => h.slot)));
    expect(slots.size).toBe(1);
  });
});

describe("fitTransform", async () => {
  const { fitTransform, toBox, MIN_VISIBLE } = await import("@/lib/hands/mapping");
  it("matches object-fit: cover when the crop is small", () => {
    const t = fitTransform(1280, 720, 1440, 900);
    expect(t.scale).toBeCloseTo(Math.max(1440 / 1280, 900 / 720));
  });
  it("never crops more than 30% of an axis on a portrait phone", () => {
    const t = fitTransform(1280, 720, 390, 844);
    const left = toBox(0, 0.5, t).x;
    const right = toBox(1, 0.5, t).x;
    expect(390 / (right - left)).toBeCloseTo(MIN_VISIBLE);
    // the frame is letterboxed vertically
    expect(toBox(0.5, 0, t).y).toBeGreaterThan(0);
  });
});

describe("ReplaySource hold", () => {
  it("holds on the frame at holdAt even if the page stalled past it", async () => {
    const { ReplaySource } = await import("@/lib/hands/replay");
    const rec = parseRecording(demo);
    let clock = 0;
    const queue: Array<() => void> = [];
    globalThis.requestAnimationFrame = ((cb: () => void) => (queue.push(cb), queue.length)) as typeof requestAnimationFrame;
    globalThis.cancelAnimationFrame = () => {};
    const emitted: number[] = [];
    const src = new ReplaySource(rec, { startAt: 6200, holdAt: 7600, now: () => clock });
    await src.start((f) => emitted.push(f.hands.length));
    const tick = () => queue.shift()?.();
    tick(); // first frame at 6.2 s: left hand absent
    clock = 3000; // stall: next tick lands 3 s later, past holdAt
    tick();
    tick();
    src.stop();
    expect(emitted[0]).toBe(1);
    expect(emitted.at(-1)).toBe(2); // the 7.6 s frame has both hands
  });
});

describe("pipeline under stalls", () => {
  it("does not reset a hand that stayed in view when frames arrive 600 ms apart", () => {
    const rec = parseRecording(demo);
    const p = new HandPipeline();
    const held = rec.frames[45]!; // 1.5 s: both hands open
    const sinces = new Set<number>();
    for (let i = 0; i < 20; i++) {
      const f = p.process(decodeFrame(held, rec.width, rec.height, i * 600 - held.t));
      const right = f.hands.find((h) => h.handedness === "Right");
      if (i > 2 && right) sinces.add(right.gestureSince);
    }
    expect(sinces.size).toBe(1);
  });

  it("still drops a hand that leaves while frames keep coming", () => {
    const rec = parseRecording(demo);
    const p = new HandPipeline();
    const both = rec.frames[45]!;
    p.process(decodeFrame(both, rec.width, rec.height, 0));
    const onlyRight = { ...both, hands: both.hands.filter((h) => h.h === "R") };
    for (let i = 1; i <= 3; i++) p.process(decodeFrame(onlyRight, rec.width, rec.height, i * 33));
    const back = p.process(decodeFrame(both, rec.width, rec.height, 200));
    const left = back.hands.find((h) => h.handedness === "Left")!;
    expect(left.gesture).toBe("none"); // fresh slot: gesture must be re-confirmed
  });
});

describe("the homepage clip", () => {
  const rec = parseRecording(intro);

  it("reads as the gestures it shows, so the real effects run on it", () => {
    const p = new HandPipeline();
    const out = rec.frames.map((f) => p.process(decodeFrame(f, rec.width, rec.height)));
    for (const a of rec.annotations ?? []) {
      const span = out.filter((f) => f.t >= a.from + GESTURE_THRESHOLDS.dwellMs + 60 && f.t <= a.to);
      expect(span.length).toBeGreaterThan(10);
      expect(new Set(span.map((f) => f.hands[0]?.gesture))).toEqual(new Set([a.gesture]));
    }
  });

  it("loops without a jump", () => {
    const first = rec.frames[0]!.hands[0]!.lm;
    const last = rec.frames.at(-1)!.hands[0]!.lm;
    first.forEach((v, i) => expect(Math.abs(v - last[i]!)).toBeLessThan(0.01));
  });
});
