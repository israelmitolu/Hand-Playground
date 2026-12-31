import type { Effect } from "./store";

/** Text and outlines on every ground. */
export const INK = "#130f2a";
export const PAPER = "#ffffff";

/** What doing a move looks like, to the coach (lib/coach.ts) and to the hand that shows it. */
export type Feat = "open" | "side" | "pinch" | "release" | "point" | "flick" | "circle";

/** One gesture and what it does. `calm` replaces `does` under reduced motion. */
export interface Move {
  feat: Feat;
  gesture: string;
  does: string;
  calm?: string;
}

/**
 * Each effect is a small colour world: a dark stage, where light can glow, and
 * one bright colour for whatever is switched on or wants pressing.
 */
export interface World {
  name: string;
  /** What the mouse or a finger does on the homepage. */
  play: string;
  /** The bright colour: buttons, the title's outline, a drawn hand's edge. Ink is readable on it. */
  ground: string;
  /** The stage, and the camera picture's shadows. */
  disc: string;
  moves: Move[];
}

const explode = (does: string): Move => ({
  feat: "release",
  gesture: "Fist, then open",
  does,
  calm: `${does.replace(/\.$/, "")} (no flash).`,
});

const PRESS = "Press and hold. Let go.";

export const WORLDS: Record<Effect, World> = {
  rasengan: {
    name: "Rasengan",
    play: PRESS,
    ground: "#ff8a1f",
    disc: "#101b52",
    moves: [
      { feat: "open", gesture: "Open your hand", does: "Hold a Rasengan." },
      { feat: "pinch", gesture: "Pinch", does: "Shrink it to your fingertips." },
      explode("Charge it, then explode."),
    ],
  },
  fire: {
    name: "Fire",
    play: PRESS,
    ground: "#ffc927",
    disc: "#35091d",
    moves: [
      { feat: "open", gesture: "Open your hand", does: "Hold a swirling flame." },
      { feat: "side", gesture: "Turn it sideways", does: "Rest the flame on your palm." },
      { feat: "pinch", gesture: "Pinch", does: "Shoot it from your fingertips." },
      explode("Charge it, then explode."),
    ],
  },
  bluefire: {
    name: "Blue fire",
    play: PRESS,
    ground: "#ff6179",
    disc: "#26093a",
    moves: [
      { feat: "open", gesture: "Open your hand", does: "Hold a swirling blue flame." },
      { feat: "side", gesture: "Turn it sideways", does: "Rest the flame on your palm." },
      { feat: "pinch", gesture: "Pinch", does: "Shoot it from your fingertips." },
      explode("Charge it, then explode."),
    ],
  },
  chidori: {
    name: "Chidori",
    play: PRESS,
    ground: "#46b4ff",
    disc: "#0a1246",
    moves: [
      { feat: "open", gesture: "Open your hand", does: "Hold a ball of lightning." },
      { feat: "side", gesture: "Turn it sideways", does: "Balance it on your palm." },
      { feat: "pinch", gesture: "Pinch", does: "Fire a bolt." },
      explode("Charge it, then burst."),
    ],
  },
  light: {
    name: "Particles",
    play: PRESS,
    ground: "#b592ff",
    disc: "#150a36",
    moves: [
      { feat: "open", gesture: "Open your hand", does: "Wear stars on your fingertips." },
      { feat: "pinch", gesture: "Pinch", does: "Bring them together." },
      {
        feat: "release",
        gesture: "Fist, then open",
        does: "Wind them up, then let fly.",
        calm: "Wind them up, then let go.",
      },
    ],
  },
  spells: {
    name: "Spells",
    play: "Flick to fire. Draw a circle for a shield.",
    ground: "#5be3a4",
    disc: "#04231d",
    moves: [
      { feat: "point", gesture: "Point two fingers", does: "Light your wand. Lumos." },
      { feat: "flick", gesture: "Flick it", does: "Fire a stunning spell. Stupefy." },
      { feat: "circle", gesture: "Draw a circle", does: "Raise a shield. Protego." },
      explode("Charge a burst of light."),
    ],
  },
};

export type Rgb = [number, number, number];
export const hexToRgb = (hex: string): Rgb => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as Rgb;

/** `a` with a share `k` of `b` in it, for canvases, which may not know color-mix(). */
export function mixHex(a: string, b: string, k: number): string {
  const [p, q] = [hexToRgb(a), hexToRgb(b)];
  return `rgb(${p.map((v, i) => Math.round((v + (q[i]! - v) * k) * 255)).join(" ")})`;
}
