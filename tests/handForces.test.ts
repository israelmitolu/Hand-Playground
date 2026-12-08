import { describe, expect, it } from "vitest";
import { HandPipeline } from "@/lib/hands/pipeline";
import { decodeFrame, parseRecording } from "@/lib/hands/recording";
import { HandForces, worldUnit } from "@/lib/particles/handForces";
import demo from "@/public/replays/demo.json";

const rec = parseRecording(demo);
const view = { width: 1440, height: 900 };

function play(view: { width: number; height: number }) {
  const pipeline = new HandPipeline();
  const forces = new HandForces();
  const log: Array<{ t: number; burst: number[]; state: number[] }> = [];
  let last = 0;
  for (const f of rec.frames) {
    const frame = pipeline.process(decodeFrame(f, rec.width, rec.height));
    forces.update(frame, (f.t - last) / 1000 || 1 / 30, view);
    last = f.t;
    log.push({ t: f.t, burst: [...forces.burst], state: [...forces.state] });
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
