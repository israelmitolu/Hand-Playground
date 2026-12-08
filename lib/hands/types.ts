/** Normalized image coordinates: x, y in [0, 1] of the source video, z relative depth. */
export interface Point3 {
  x: number;
  y: number;
  z: number;
}

/** The subject's hand, as MediaPipe reports it (not the viewer's left/right). */
export type Handedness = "Left" | "Right";

export interface TrackedHand {
  handedness: Handedness;
  /** Handedness classifier confidence, 0..1. */
  score: number;
  /** 21 landmarks in MediaPipe order. */
  landmarks: Point3[];
}

export interface HandFrame {
  /** Timestamp in ms (performance.now() clock for live, recording clock for replay). */
  t: number;
  /** Source video size in px, needed to map normalized coords onto a cover-fit view. */
  width: number;
  height: number;
  hands: TrackedHand[];
}

export const EMPTY_FRAME: HandFrame = { t: 0, width: 0, height: 0, hands: [] };
