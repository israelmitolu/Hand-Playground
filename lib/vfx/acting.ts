import type { HandForces } from "../particles/handForces";
import type { FistCharge } from "./handFx";
import type { WandController } from "./spells";

/**
 * What the effect on screen is doing, for things outside the scene that react
 * to it: the title's letters and the coach. Written by the running effect each
 * frame and read by polling; no React, like lib/hands/latest.ts.
 */
export const acting: { forces: HandForces | null; charge: FistCharge | null; wand: WandController | null } = {
  forces: null,
  charge: null,
  wand: null,
};
