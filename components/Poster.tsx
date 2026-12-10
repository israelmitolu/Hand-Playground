import { seeded } from "@/lib/sfx/blast";

const RIM = 100;
const FAR = 560;

/**
 * Manga focus lines: long wedges that point at the disc from all round. Built
 * once from a fixed seed, so the server and the browser draw the same ones.
 */
const LINES = (() => {
  const rng = seeded(11);
  const p = (a: number, r: number) => `${(Math.cos(a) * r).toFixed(1)} ${(Math.sin(a) * r).toFixed(1)}`;
  let d = "";
  for (let a = 0; a < Math.PI * 2; a += 0.035 + 0.075 * rng()) {
    const half = 0.006 + 0.02 * rng() ** 2;
    const tip = RIM * (1.1 + 0.75 * rng() ** 1.5);
    d += `M${p(a, tip)}L${p(a - half, FAR)}L${p(a + half, FAR)}Z`;
  }
  return d;
})();

/** Everything behind the hand: focus lines and, on the homepage, the dark disc. */
export function Poster() {
  return (
    <svg className="poster" viewBox={`${-FAR} ${-FAR} ${FAR * 2} ${FAR * 2}`} aria-hidden="true" focusable="false">
      <path className="poster-lines" d={LINES} />
      <circle className="poster-disc" r={RIM} />
    </svg>
  );
}
