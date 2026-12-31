import { describe, expect, it } from "vitest";
import { HandPipeline } from "@/lib/hands/pipeline";
import { POINTER_TUNING, PointerSource, pointerState } from "@/lib/hands/pointer";
import { HandForces, worldUnit } from "@/lib/particles/handForces";
import { FistCharge } from "@/lib/vfx/handFx";
import { WandController } from "@/lib/vfx/spells";

const VIEW = { width: 1440, height: 900 };
const FLOOR = 720;

/** The homepage's whole chain, from the mouse to the effects' logic, at 60 fps. */
function rig({ wand = false, still = false, view = VIEW } = {}) {
  const source = new PointerSource({
    area: () => ({ ...view, floor: view.height * 0.8 }),
    mirrored: () => true,
    wand: () => wand,
    still,
    target: null as unknown as HTMLElement, // start() isn't called: steer() stands in for the events
    ignore: "",
  });
  const pipeline = new HandPipeline();
  const forces = new HandForces();
  const charge = new FistCharge();
  const spells = new WandController();
  const gestures = new Set<string>();
  let t = 1000;
  const run = (seconds: number, each?: (k: number, t: number) => void) => {
    const n = Math.round(seconds * 60);
    for (let i = 0; i < n; i++) {
      t += 1 / 60;
      each?.((i + 1) / n, t);
      const frame = pipeline.process(source.step(t));
      gestures.add(frame.hands[0]!.gesture);
      forces.update(frame, 1 / 60, view, { mirrored: true });
      charge.update(forces, 1 / 60);
      spells.update(forces, 1 / 60);
    }
  };
  const U = worldUnit(view);
  const px = (p: Float32Array) => ({ x: view.width / 2 + p[0]! * U, y: view.height / 2 - p[1]! * U });
  return { source, forces, charge, spells, gestures, run, px, now: () => t };
}

describe("the mouse as a hand", () => {
  it("holds an open hand under the pointer", () => {
    const r = rig();
    r.run(0.8, (_, t) => r.source.steer(400, 300, false, t));
    expect(r.forces.open[0]).toBeGreaterThan(0.9);
    const palm = r.px(r.forces.palm);
    expect(Math.hypot(palm.x - 400, palm.y - 300)).toBeLessThan(30);
    expect(pointerState.driving).toBe(true);
  });

  it("charges while pressed and lets go when released", () => {
    const r = rig();
    r.run(0.5, (_, t) => r.source.steer(400, 300, false, t));
    r.run(1.3, (_, t) => r.source.steer(400, 300, true, t));
    expect(r.charge.charge[0]).toBe(1);
    r.run(0.4, (_, t) => r.source.steer(400, 300, false, t));
    expect(r.charge.releases).toBe(1);
    expect(r.charge.blasts[0]!.strength).toBe(1);
  });

  it("answers a quick click too, with a small one", () => {
    const r = rig();
    r.run(0.5, (_, t) => r.source.steer(400, 300, false, t));
    r.run(0.05, (_, t) => r.source.steer(400, 300, true, t));
    r.run(0.9, (_, t) => r.source.steer(400, 300, false, t));
    expect(r.charge.releases).toBe(1);
    expect(r.charge.blasts[0]!.strength).toBeLessThan(0.7);
  });

  it("stays clear of the buttons", () => {
    const r = rig();
    r.run(0.8, (_, t) => r.source.steer(700, 890, false, t));
    expect(r.px(r.forces.palm).y).toBeLessThan(FLOOR);
  });

  it("puts the wand's tip at the pointer; a flick fires and a circle shields", () => {
    const r = rig({ wand: true });
    r.run(0.8, (_, t) => r.source.steer(400, 400, false, t));
    const tip = r.px(r.spells.tip);
    expect(Math.hypot(tip.x - 400, tip.y - 400)).toBeLessThan(35);
    r.run(0.14, (k, t) => r.source.steer(400 + 600 * k, 400, false, t));
    r.run(0.4, (_, t) => r.source.steer(1000, 400, false, t));
    expect(r.spells.boltCount).toBe(1);
    r.run(0.8, (_, t) => r.source.steer(1000, 400, false, t));
    r.run(1.2, (k, t) => r.source.steer(1000 + 130 * Math.sin(k * 6.6), 530 - 130 * Math.cos(k * 6.6), false, t));
    expect(r.spells.shieldCount).toBe(1);
    expect(r.spells.boltCount).toBe(1);
  });

  it.each([
    ["a laptop", VIEW],
    ["a phone", { width: 390, height: 844 }],
  ])("plays by itself on %s, and gives way to the visitor", (_, view) => {
    const r = rig({ view });
    r.run(POINTER_TUNING.round * 2);
    expect(r.charge.releases).toBe(2);
    expect(pointerState.driving).toBe(false);
    const w = rig({ wand: true, view });
    w.run(POINTER_TUNING.round);
    expect(w.spells.shieldCount).toBe(1);
    expect(w.spells.boltCount).toBe(1);
  });

  it("holds perfectly still with reduced motion, until steered", () => {
    const r = rig({ still: true });
    r.run(0.5);
    const at = [...r.forces.palm];
    r.run(8);
    expect([...r.forces.palm]).toEqual(at);
    r.run(0.8, (_, t) => r.source.steer(300, 200, false, t));
    expect(r.px(r.forces.palm).x).toBeLessThan(340);
  });
});
