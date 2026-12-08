import { describe, expect, it } from "vitest";
import { OneEuroFilter } from "@/lib/hands/smoothing";

// Deterministic Gaussian noise.
function noise(seed: number) {
  let s = seed;
  const r = () => {
    s = (s * 16807) % 2147483647;
    return s / 2147483647;
  };
  return () => Math.sqrt(-2 * Math.log(r())) * Math.cos(2 * Math.PI * r());
}

const rms = (xs: number[]) => Math.sqrt(xs.reduce((a, x) => a + x * x, 0) / xs.length);

describe("OneEuroFilter", () => {
  it("passes a constant through unchanged", () => {
    const f = new OneEuroFilter();
    for (let i = 0; i < 60; i++) expect(f.filter(0.5, i * 16.7)).toBeCloseTo(0.5, 10);
  });

  it("cuts jitter on a still hand", () => {
    const f = new OneEuroFilter();
    const n = noise(7);
    const inErr: number[] = [];
    const outErr: number[] = [];
    for (let i = 0; i < 300; i++) {
      const raw = 0.5 + n() * 0.0012; // ~1.5 px at 1280 wide
      const out = f.filter(raw, i * 33.3);
      if (i > 30) {
        inErr.push(raw - 0.5);
        outErr.push(out - 0.5);
      }
    }
    const ratio = rms(outErr) / rms(inErr);
    console.log(`[measured] still-hand jitter: output RMS = ${(ratio * 100).toFixed(1)}% of input RMS`);
    expect(ratio).toBeLessThan(0.5);
  });

  it("keeps lag small on a fast sweep", () => {
    // 1 frame-width per second, 30 Hz tracker: a brisk hand movement.
    const f = new OneEuroFilter();
    let lag = 0;
    for (let i = 0; i < 60; i++) {
      const t = i * 33.3;
      const x = t / 1000;
      lag = x - f.filter(x, t);
    }
    console.log(`[measured] steady lag at 1 width/s: ${(lag * 1280).toFixed(1)} px at 1280 wide (${((lag / 1) * 1000).toFixed(0)} ms)`);
    expect(lag).toBeLessThan(0.05);
  });

  it("handles uneven frame timing and ignores repeated timestamps", () => {
    const f = new OneEuroFilter();
    f.filter(0, 0);
    const a = f.filter(1, 100);
    expect(f.filter(5, 100)).toBe(a);
    expect(Number.isFinite(f.filter(1, 101))).toBe(true);
  });
});
