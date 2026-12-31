import type { HandFrame } from "./types";

/**
 * Anything that produces raw hand frames: the live camera tracker, a replay, or the mouse on the homepage.
 * Everything downstream (smoothing, gestures, rendering) cannot tell them apart.
 */
export interface HandSource {
  readonly kind: "live" | "replay" | "pointer";
  /** Begins emitting. Resolves once frames are flowing (or rejects, e.g. camera denied). */
  start(emit: (frame: HandFrame) => void): Promise<void>;
  /** Ends it, also while start() is still pending; that start() then rejects or never emits. */
  stop(): void;
  /** Set by sources whose timeline restarts (replay loop), so filters can be reset. */
  onRestart?: () => void;
}
