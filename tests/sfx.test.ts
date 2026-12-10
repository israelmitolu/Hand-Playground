import { describe, expect, it } from "vitest";
import { mixFor, type SoundKind } from "@/lib/sfx/engine";

const KINDS: SoundKind[] = ["rasengan", "fire", "bluefire", "lightning"];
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
