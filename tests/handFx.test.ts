import { describe, expect, it } from "vitest";
import { HandForces } from "@/lib/particles/handForces";
import { FireController, OrbController } from "@/lib/vfx/handFx";

type G = "open" | "pinch" | "fist" | "none" | "gone";

/** Puts hand 0 into a gesture directly (the eased strengths fully settled). */
function pose(f: HandForces, g: G, burst = 0) {
  f.state[0] = g === "gone" ? 0 : 1;
  f.state[1] = g === "pinch" ? 1 : 0;
  f.state[2] = g === "fist" ? 1 : 0;
  f.open[0] = g === "open" ? 1 : 0;
  f.burst[0] = burst;
  f.palm[0] = 0.2;
  f.palm[1] = -0.1;
  f.size[0] = 0.3;
}

function hold(c: { update: (f: HandForces, dt: number) => boolean }, f: HandForces, g: G, seconds: number) {
  let events = 0;
  for (let t = 0; t < seconds; t += 1 / 60) {
    pose(f, g);
    if (c.update(f, 1 / 60)) events++;
  }
  return events;
}

describe("orb", () => {
  it("charges fully in ~0.7 s of open palm and sits on the palm", () => {
    const f = new HandForces();
    const orb = new OrbController();
    hold(orb, f, "open", 0.35);
    expect(orb.charge[0]).toBeGreaterThan(0.4);
    expect(orb.charge[0]).toBeLessThan(0.6);
    hold(orb, f, "open", 0.4);
    expect(orb.charge[0]).toBe(1);
    expect(orb.x[0]).toBeCloseTo(0.2);
    expect(orb.radius[0]).toBeCloseTo(0.3 * 0.6);
  });

  it("releases once on a fist, then needs charging again", () => {
    const f = new HandForces();
    const orb = new OrbController();
    hold(orb, f, "open", 1);
    expect(hold(orb, f, "fist", 1)).toBe(1);
    expect(orb.charge[0]).toBe(0);
    expect(orb.shocks).toHaveLength(0); // the shockwave has finished by now
    // A fist with no charge does nothing.
    hold(orb, f, "none", 0.2);
    expect(hold(orb, f, "fist", 0.5)).toBe(0);
  });

  it("keeps its charge through a short gap, so open → relax → fist still releases", () => {
    const f = new HandForces();
    const orb = new OrbController();
    hold(orb, f, "open", 0.8);
    hold(orb, f, "none", 0.6);
    expect(orb.charge[0]).toBe(1);
    expect(hold(orb, f, "fist", 0.2)).toBe(1);
  });

  it("fades when the hand leaves", () => {
    const f = new HandForces();
    const orb = new OrbController();
    hold(orb, f, "open", 1);
    hold(orb, f, "gone", 1.3);
    expect(orb.charge[0]).toBe(0);
    expect(orb.radius[0]).toBe(0);
  });
});

describe("fireball", () => {
  it("is thrown by opening the hand soon after a fist, and only then", () => {
    const f = new HandForces();
    const fire = new FireController();
    // Open palm onset with no fist before: nothing.
    pose(f, "open", 4);
    expect(fire.update(f, 1 / 60)).toBe(false);
    hold(fire, f, "fist", 0.5);
    hold(fire, f, "none", 0.4);
    pose(f, "open", 4);
    expect(fire.update(f, 1 / 60)).toBe(true);
    expect(fire.fireballs).toHaveLength(1);
    // It rises, slows, and is gone after its life.
    const y0 = fire.fireballs[0]!.y;
    hold(fire, f, "open", 0.5);
    expect(fire.fireballs[0]!.y).toBeGreaterThan(y0);
    hold(fire, f, "open", 1);
    expect(fire.fireballs).toHaveLength(0);
  });

  it("needs the fist to be recent", () => {
    const f = new HandForces();
    const fire = new FireController();
    hold(fire, f, "fist", 0.5);
    hold(fire, f, "none", 1.2);
    pose(f, "open", 4);
    expect(fire.update(f, 1 / 60)).toBe(false);
  });
});
