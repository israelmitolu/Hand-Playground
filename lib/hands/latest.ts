import { EMPTY_PROCESSED, type ProcessedFrame } from "./types";

/**
 * The single place the newest smoothed, classified hand frame lives. Deliberately not React state
 * and not Zustand: it changes up to 60 times a second and renderers poll it
 * from their own animation loops, so nothing re-renders.
 */
let frame: ProcessedFrame = EMPTY_PROCESSED;
let version = 0;

export const trackerStats = {
  /** Wall time of the last detectForVideo call, ms. */
  inferenceMs: 0,
  /** Detections per second over the last second. */
  fps: 0,
  delegate: "none" as "GPU" | "CPU" | "none",
};

export function publishFrame(next: ProcessedFrame): void {
  frame = next;
  version++;
}

export function readFrame(): ProcessedFrame {
  return frame;
}

/** Increments on every publish; lets loops skip redraws when nothing changed. */
export function frameVersion(): number {
  return version;
}

export function resetFrame(): void {
  frame = EMPTY_PROCESSED;
  version++;
}
