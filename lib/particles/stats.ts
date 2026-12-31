/** Read by the debug readout. Written by the particle scene; no React. */
export const sceneStats = {
  particles: 0,
  /** What the current effect simulates, for the readout, e.g. "65,536 particles" or "cel-shaded fire". */
  sim: "none",
  bursts: 0,
  /** Rasengan releases or fireballs thrown (cel-shaded effects). */
  releases: 0,
  /** Spells cast: bolts and shields. */
  bolts: 0,
  shields: 0,
  /** Automatic quality tier changes this session. */
  tierChanges: 0,
  dataType: "none" as "float" | "half" | "none",
  /** Debug only (?debug): freezes the simulation so a moment can be inspected or screenshotted. */
  paused: false,
};
