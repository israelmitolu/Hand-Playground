/** Read by the debug readout. Written by the particle scene; no React. */
export const sceneStats = {
  particles: 0,
  bursts: 0,
  dataType: "none" as "float" | "half" | "none",
  /** Debug only (?debug): freezes the simulation so a moment can be inspected or screenshotted. */
  paused: false,
};
