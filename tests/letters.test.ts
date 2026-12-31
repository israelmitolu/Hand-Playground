import { describe, expect, it } from "vitest";
import { acting } from "@/lib/vfx/acting";
import type { FistCharge } from "@/lib/vfx/handFx";
import { LetterField, makeLetter } from "@/lib/vfx/letters";
import { WandController } from "@/lib/vfx/spells";

const U = 450;
const field = () => {
  const f = new LetterField();
  f.size = 200;
  f.letters = [300, 600, 900, 1200].map((x) => makeLetter(x, 450));
  return f;
};
const run = (f: LetterField, now: typeof acting, seconds: number) => {
  let most = 0;
  for (let t = 0; t < seconds; t += 1 / 60) {
    f.update(now, 1 / 60, U, 720, 450);
    most = Math.max(most, ...f.letters.map((l) => Math.hypot(l.x, l.y)));
  }
  return most;
};
const nothing: typeof acting = { forces: null, charge: null, wand: null };

describe("the title's letters", () => {
  it("fly from an explosion, nearest hardest, and come home", () => {
    const f = field();
    const blast = { x: 0, y: 0, age: 0, strength: 1, size: 0.4 };
    const now = { ...nothing, charge: { blasts: [blast], charge: new Float32Array(2) } as unknown as FistCharge };
    run(f, now, 0.15);
    const [a, b, c, d] = f.letters as [ReturnType<typeof makeLetter>, ...ReturnType<typeof makeLetter>[]];
    expect(b!.x).toBeLessThan(-40); // left of the blast, thrown left
    expect(c!.x).toBeGreaterThan(40);
    expect(Math.abs(b!.x)).toBeGreaterThan(Math.abs(a.x));
    expect(Math.abs(c!.x)).toBeGreaterThan(Math.abs(d!.x));
    // The same blast, still listed, throws them once.
    run(f, now, 3);
    expect(f.resting).toBe(true);
  });

  it("are knocked along by a bolt that passes them", () => {
    const f = field();
    const wand = new WandController();
    wand.fire(-1.6, 0, 1, 0, 0.3);
    run(f, { ...nothing, wand }, 0.35);
    expect(f.letters[0]!.x).toBeGreaterThan(20);
    const g = field();
    const high = new WandController();
    high.fire(-1.6, 0.9, 1, 0, 0.3);
    expect(run(g, { ...nothing, wand: high }, 1)).toBeLessThan(1);
  });
});
