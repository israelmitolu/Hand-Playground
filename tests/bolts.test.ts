import { describe, expect, it } from "vitest";
import { seeded } from "@/lib/sfx/blast";
import { BoltBatch, type BoltStyle } from "@/lib/vfx/bolts";

const BARE: BoltStyle = { width: 0.02, glow: 0.2, bright: 1, rough: 0.2, branches: 0, depth: 0, taper: 1 };
const TREE: BoltStyle = { ...BARE, branches: 4, depth: 2, taper: 0.2 };

describe("bolts", () => {
  it("joins its two ends with one unbroken path", () => {
    const b = new BoltBatch(100, seeded(1));
    b.strike(-1, 0, 1, 0.5, BARE);
    expect(b.count).toBeGreaterThan(4);
    const at = (i: number, k: number) => b.seg[i * 4 + k]!;
    expect([at(0, 0), at(0, 1)]).toEqual([-1, 0]);
    expect([at(b.count - 1, 2), at(b.count - 1, 3)]).toEqual([1, 0.5]);
    for (let i = 1; i < b.count; i++) expect([at(i, 0), at(i, 1)]).toEqual([at(i - 1, 2), at(i - 1, 3)]);
  });

  it("wanders off the straight line, and branches", () => {
    const bare = new BoltBatch(2000, seeded(2));
    bare.strike(0, 0, 1, 0, BARE);
    let off = 0;
    for (let i = 0; i < bare.count; i++) off = Math.max(off, Math.abs(bare.seg[i * 4 + 1]!));
    expect(off).toBeGreaterThan(0.01);
    const tree = new BoltBatch(2000, seeded(2));
    tree.strike(0, 0, 1, 0, TREE);
    expect(tree.count).toBeGreaterThan(bare.count * 3);
  });

  it("never writes past its capacity", () => {
    const b = new BoltBatch(50, seeded(3));
    for (let i = 0; i < 20; i++) b.strike(0, 0, 1, 1, TREE);
    expect(b.count).toBeLessThanOrEqual(50);
    expect(b.seg).toHaveLength(200);
  });

  it("draws nothing for a bolt with no length", () => {
    const b = new BoltBatch(50, seeded(4));
    b.strike(1, 1, 1, 1, TREE);
    expect(b.count).toBe(0);
  });
});
