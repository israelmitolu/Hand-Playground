import { describe, expect, it } from "vitest";
import { QualityGovernor, type Tier } from "@/lib/perf/quality";
import { fitTransform, stageFit, toBox } from "@/lib/hands/mapping";

/** Runs `seconds` of frames at `fps`; returns each tier change with the time it happened. */
function run(g: QualityGovernor, seconds: number, fps: number | ((tier: Tier) => number), start = 0) {
  const changes: Array<{ t: number; tier: Tier }> = [];
  let t = start;
  while (t < start + seconds * 1000) {
    const rate = typeof fps === "number" ? fps : fps(g.tier);
    const dt = 1000 / rate;
    t += dt;
    const tier = g.frame(dt);
    if (tier) changes.push({ t: Math.round(t), tier });
  }
  return { changes, end: t };
}

describe("quality tiers", () => {
  it("stays on high at a steady 60 fps", () => {
    const g = new QualityGovernor("high");
    expect(run(g, 60, 60).changes).toEqual([]);
    expect(g.tier).toBe("high");
  });

  it("steps down within ~3.5 s of sustained 30 fps, one tier at a time", () => {
    const g = new QualityGovernor("high");
    const { changes } = run(g, 10, 30);
    expect(changes.map((c) => c.tier)).toEqual(["medium", "low"]);
    // warm-up 1.5 s + 2 s window
    expect(changes[0]!.t).toBeGreaterThan(3400);
    expect(changes[0]!.t).toBeLessThan(3700);
  });

  it("ignores stalls (hidden tab, GC)", () => {
    const g = new QualityGovernor("high");
    run(g, 3, 60);
    expect(g.frame(2000)).toBeNull();
    expect(g.frame(900)).toBeNull();
    run(g, 10, 60);
    expect(g.tier).toBe("high");
  });

  it("steps up slowly when there is headroom", () => {
    const g = new QualityGovernor("low");
    const { changes } = run(g, 30, 60);
    expect(changes.map((c) => c.tier)).toEqual(["medium", "high"]);
    // warm-up 1.5 s + 8 s window each time
    expect(changes[0]!.t).toBeGreaterThan(9400);
  });

  it("backs off instead of oscillating on a device that only manages medium", () => {
    const g = new QualityGovernor("high");
    const device = (tier: Tier) => (tier === "high" ? 35 : 60);
    const { changes } = run(g, 120, device);
    const ups = changes.filter((c) => c.tier === "high").map((c) => c.t);
    // It retries high, but less and less often: gaps grow (20 s, then 40 s back-off).
    expect(ups.length).toBeGreaterThanOrEqual(1);
    expect(ups.length).toBeLessThanOrEqual(3);
    for (let i = 2; i < ups.length; i++) expect(ups[i]! - ups[i - 1]!).toBeGreaterThan(ups[i - 1]! - ups[i - 2]!);
    expect(g.tier === "medium" || g.tier === "high").toBe(true);
    // It never fell to low: medium is fine on this device.
    expect(changes.some((c) => c.tier === "low")).toBe(false);
  });
});

describe("mirrored mapping", () => {
  it("flips x about the frame centre and leaves y alone", () => {
    const plain = fitTransform(1280, 720, 1440, 900);
    const mirror = fitTransform(1280, 720, 1440, 900, true);
    const a = toBox(0.2, 0.3, plain);
    const b = toBox(0.8, 0.3, mirror);
    expect(b.x).toBeCloseTo(a.x);
    expect(b.y).toBeCloseTo(a.y);
    // The centre stays put.
    expect(toBox(0.5, 0.5, mirror).x).toBeCloseTo(720);
  });
});

describe("stageFit", () => {
  const spot = (w: number, h: number, backdrop: boolean) => {
    const t = stageFit(900, 900, w, h, true, backdrop);
    return toBox(0.5, 0.5, t);
  };

  it("centres the picture, except on the homepage, where it stays clear of the copy", () => {
    expect(spot(1440, 900, false)).toEqual({ x: 720, y: 450 });
    const wide = spot(1440, 900, true);
    expect(wide.x).toBeGreaterThan(1440 * 0.6);
    expect(wide.y).toBe(450);
    const sideways = spot(844, 390, true);
    expect(sideways.x).toBeGreaterThan(844 * 0.6);
    const phone = spot(390, 844, true);
    expect(phone.x).toBeCloseTo(195);
    expect(phone.y).toBeLessThan(844 * 0.25);
  });
});
