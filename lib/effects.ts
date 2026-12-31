import type { Effect } from "./store";

/** Text and outlines on every ground. */
export const INK = "#130f2a";
export const PAPER = "#ffffff";

/** One gesture and what it does. `calm` replaces `does` under reduced motion. */
export interface Move {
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
  /** The bright colour: buttons, the title's outline, the glove's cuff. Ink is readable on it. */
  ground: string;
  /** The same, a step darker: the cuff's shaded side. */
  tone: string;
  /** The stage, and the camera picture's shadows. */
  disc: string;
  /** The glove's shaded side. */
  shade: string;
  moves: Move[];
}

const explode = (does: string): Move => ({
  gesture: "Fist, then open",
  does,
  calm: `${does.replace(/\.$/, "")} (no flash).`,
});

export const WORLDS: Record<Effect, World> = {
  rasengan: {
    name: "Rasengan",
    ground: "#ff8a1f",
    tone: "#f56c06",
    disc: "#101b52",
    shade: "#7fb2e8",
    moves: [
      { gesture: "Open your hand", does: "Hold a Rasengan." },
      { gesture: "Pinch", does: "Shrink it to your fingertips." },
      explode("Charge it, then explode."),
    ],
  },
  fire: {
    name: "Fire",
    ground: "#ffc927",
    tone: "#f9ab0a",
    disc: "#35091d",
    shade: "#e59a8c",
    moves: [
      { gesture: "Open your hand", does: "Hold a swirling flame." },
      { gesture: "Turn it sideways", does: "Rest the flame on your palm." },
      { gesture: "Pinch", does: "Shoot it from your fingertips." },
      explode("Charge it, then explode."),
    ],
  },
  bluefire: {
    name: "Blue fire",
    ground: "#ff6179",
    tone: "#f04461",
    disc: "#26093a",
    shade: "#a3a5ee",
    moves: [
      { gesture: "Open your hand", does: "Hold a swirling blue flame." },
      { gesture: "Turn it sideways", does: "Rest the flame on your palm." },
      { gesture: "Pinch", does: "Shoot it from your fingertips." },
      explode("Charge it, then explode."),
    ],
  },
  chidori: {
    name: "Chidori",
    ground: "#46b4ff",
    tone: "#2399f2",
    disc: "#0a1246",
    shade: "#7fa8f0",
    moves: [
      { gesture: "Spread your fingers", does: "Sparks jump between them." },
      { gesture: "Open your hand", does: "Hold a ball of lightning." },
      { gesture: "Pinch", does: "Fire a bolt." },
      explode("Charge it, then burst."),
    ],
  },
  light: {
    name: "Particles",
    ground: "#b592ff",
    tone: "#9c74f8",
    disc: "#150a36",
    shade: "#a79be6",
    moves: [
      { gesture: "Open your hand", does: "Wear stars on your fingertips." },
      { gesture: "Pinch", does: "Bring them together." },
      {
        gesture: "Fist, then open",
        does: "Wind them up, then let fly.",
        calm: "Wind them up, then let go.",
      },
    ],
  },
  spells: {
    name: "Spells",
    ground: "#5be3a4",
    tone: "#2fc585",
    disc: "#04231d",
    shade: "#8fc7b4",
    moves: [
      { gesture: "Point two fingers", does: "Light your wand. Lumos." },
      { gesture: "Flick it", does: "Fire a stunning spell. Stupefy." },
      { gesture: "Draw a circle", does: "Raise a shield. Protego." },
      explode("Charge a burst of light."),
    ],
  },
};

export type Rgb = [number, number, number];
export const hexToRgb = (hex: string): Rgb => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as Rgb;
