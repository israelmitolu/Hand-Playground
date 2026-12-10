import { hexToRgb, WORLDS } from "@/lib/effects";
import { useUI } from "@/lib/store";

/**
 * Maps the camera picture's brightness onto the effect's colours: shadows to
 * its disc, highlights to a pale tint of its ground. The lower half stays close
 * to the disc, so light drawn on top has something dark to glow against.
 */
export function Duotone() {
  const world = WORLDS[useUI((s) => s.effect)];
  const dark = hexToRgb(world.disc);
  const pale = hexToRgb(world.ground).map((c) => c * 0.4 + 0.6);
  const table = (i: number) => [0, 0.05, 0.22, 0.7].map((k) => (dark[i]! + (pale[i]! - dark[i]!) * k).toFixed(3)).join(" ");
  const luma = "0.2126 0.7152 0.0722 0 0 ";
  return (
    <svg width="0" height="0" aria-hidden="true" focusable="false" style={{ position: "absolute" }}>
      <filter id="duotone" colorInterpolationFilters="sRGB">
        <feColorMatrix type="matrix" values={`${luma.repeat(3)}0 0 0 1 0`} />
        <feComponentTransfer>
          <feFuncR type="table" tableValues={table(0)} />
          <feFuncG type="table" tableValues={table(1)} />
          <feFuncB type="table" tableValues={table(2)} />
        </feComponentTransfer>
      </filter>
    </svg>
  );
}
