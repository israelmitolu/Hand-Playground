import { describe, expect, it } from "vitest";
import { computeFeatures, GestureClassifier, GESTURE_THRESHOLDS } from "@/lib/hands/gestures";
import { decodeFrame, parseRecording } from "@/lib/hands/recording";
import type { GestureFeatures } from "@/lib/hands/types";
import demo from "@/public/replays/demo.json";

const feat = (over: Partial<GestureFeatures> = {}): GestureFeatures => ({
  pinch: 1,
  extension: [1.05, 1.05, 1.05, 1.05],
  thumbSpread: 0.5,
  ...over,
});

describe("GestureClassifier", () => {
  it("holds a pinch while the ratio wobbles between the enter and exit thresholds", () => {
    const c = new GestureClassifier();
    const { enter, exit } = GESTURE_THRESHOLDS.pinch;
    let t = 0;
    for (let i = 0; i < 10; i++) c.update(feat({ pinch: enter - 0.05 }), (t += 33));
    expect(c.gesture).toBe("pinch");
    let flips = 0;
    let prev = c.gesture;
    for (let i = 0; i < 100; i++) {
      // oscillates across `enter` but never past `exit`
      const v = i % 2 ? enter + 0.05 : enter - 0.05;
      expect(v).toBeLessThan(exit);
      c.update(feat({ pinch: v }), (t += 33));
      if (c.gesture !== prev) flips++;
      prev = c.gesture;
    }
    expect(flips).toBe(0);
  });

  it("ignores a blip shorter than the dwell time", () => {
    const c = new GestureClassifier();
    let t = 0;
    for (let i = 0; i < 10; i++) c.update(feat({ extension: [0.7, 0.7, 0.7, 0.7] }), (t += 33));
    expect(c.gesture).toBe("fist");
    c.update(feat(), (t += 33)); // one frame of "none"
    c.update(feat({ extension: [0.7, 0.7, 0.7, 0.7] }), (t += 33));
    expect(c.gesture).toBe("fist");
  });

  it("prefers fist over pinch when the thumb sits on a curled index", () => {
    const c = new GestureClassifier();
    let t = 0;
    for (let i = 0; i < 10; i++) c.update(feat({ pinch: 0.1, extension: [0.7, 0.7, 0.7, 0.7] }), (t += 33));
    expect(c.gesture).toBe("fist");
  });

  it("needs a spread thumb as well as straight fingers for open palm", () => {
    const c = new GestureClassifier();
    let t = 0;
    for (let i = 0; i < 10; i++) c.update(feat({ extension: [1.3, 1.3, 1.3, 1.3], thumbSpread: 0.3 }), (t += 33));
    expect(c.gesture).toBe("none");
    for (let i = 0; i < 10; i++) c.update(feat({ extension: [1.3, 1.3, 1.3, 1.3], thumbSpread: 0.8 }), (t += 33));
    expect(c.gesture).toBe("open");
  });
});

describe("computeFeatures", () => {
  it("does not change with hand size or position", () => {
    const rec = parseRecording(demo);
    const frame = decodeFrame(rec.frames[30]!, rec.width, rec.height);
    const lm = frame.hands[0]!.landmarks;
    const a = computeFeatures(lm, rec.width, rec.height);
    const moved = lm.map((p) => ({ x: 0.1 + p.x * 0.5, y: 0.2 + p.y * 0.5, z: p.z * 0.5 }));
    const b = computeFeatures(moved, rec.width, rec.height);
    expect(b.pinch).toBeCloseTo(a.pinch, 6);
    expect(b.thumbSpread).toBeCloseTo(a.thumbSpread, 6);
    b.extension.forEach((e, i) => expect(e).toBeCloseTo(a.extension[i]!, 6));
  });
});
