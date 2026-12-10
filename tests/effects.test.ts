import { describe, expect, it } from "vitest";
import { hexToRgb, INK, PAPER, WORLDS } from "@/lib/effects";
import { EFFECTS } from "@/lib/store";

const luminance = (hex: string) => {
  const [r, g, b] = hexToRgb(hex).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: string, b: string) => {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p) as [number, number];
  return (x + 0.05) / (y + 0.05);
};

describe.each(EFFECTS)("%s's colours", (effect) => {
  const w = WORLDS[effect];
  it("keep ink readable on the page, focus lines included (WCAG AA)", () => {
    expect(contrast(INK, w.ground)).toBeGreaterThan(4.5);
    expect(contrast(INK, w.tone)).toBeGreaterThan(4.5);
  });
  it("keep white readable on the stage", () => {
    expect(contrast(PAPER, w.disc)).toBeGreaterThan(12);
  });
});
