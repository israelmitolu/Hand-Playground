import { describe, expect, it } from "vitest";
import { renderBlast, seeded } from "@/lib/sfx/blast";
import { mixFor, type SoundKind } from "@/lib/sfx/engine";

const KINDS: SoundKind[] = ["rasengan", "fire", "bluefire", "chidori", "light", "spells"];
const loudness = (m: ReturnType<typeof mixFor>) => m.air + m.rumble + m.crackle + m.buzz + m.tone;

describe("sound mix", () => {
  it.each(KINDS)("%s: silent with nothing held, louder and higher as it charges", (kind) => {
    const at = (hold: number, charge: number, jet = 0) => mixFor(kind, { hold, charge, jet });
    expect(loudness(at(0, 0))).toBe(0);
    expect(loudness(at(1, 0))).toBeGreaterThan(0);
    expect(loudness(at(1, 1))).toBeGreaterThan(loudness(at(1, 0)));
    expect(at(1, 1).toneHz).toBeGreaterThan(at(1, 0).toneHz * 2);
    expect(loudness(at(0, 0, 1))).toBeGreaterThan(0);
  });

  it("ignores levels outside 0..1", () => {
    expect(mixFor("fire", { hold: 3, charge: 2, jet: -1 })).toEqual(mixFor("fire", { hold: 1, charge: 1, jet: 0 }));
  });
});

describe("explosions", () => {
  const SR = 22050;
  const rms = (d: Float32Array, from: number, to: number) => {
    let sum = 0;
    for (let i = Math.floor(from * SR); i < to * SR; i++) sum += d[i]! ** 2;
    return Math.sqrt(sum / ((to - from) * SR));
  };
  /** Share of the energy below `hz`, by a one-pole low-pass run twice. */
  const lowShare = (d: Float32Array, hz: number) => {
    const g = 1 - Math.exp((-2 * Math.PI * hz) / SR);
    let a = 0, b = 0, low = 0, all = 0;
    for (const x of d) {
      a += g * (x - a);
      b += g * (a - b);
      low += b * b;
      all += x * x;
    }
    return low / all;
  };

  it.each(KINDS)("%s: hits fast, has weight, dies away and ends silent", (kind) => {
    const [l, r] = renderBlast(kind, SR, seeded(7));
    const seconds = l.length / SR;
    for (const side of [l, r]) {
      expect(side.every(Number.isFinite)).toBe(true);
      expect(side.reduce((m, x) => Math.max(m, Math.abs(x)), 0)).toBeLessThanOrEqual(0.9501);
      expect(Math.abs(side.at(-1)!)).toBeLessThan(1e-3);
      expect(rms(side, 0, 0.3)).toBeGreaterThan(0.12);
      expect(rms(side, seconds - 0.4, seconds)).toBeLessThan(rms(side, 0, 0.3) / 8);
      expect(lowShare(side, 200)).toBeGreaterThan(0.12);
    }
    // Two sides, not one twice.
    expect(l.some((x, i) => Math.abs(x - r[i]!) > 0.05)).toBe(true);
  });

  it("renders the same blast from the same seed", () => {
    expect(renderBlast("chidori", SR, seeded(3))[0]).toEqual(renderBlast("chidori", SR, seeded(3))[0]);
  });
});
