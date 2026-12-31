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

/** "point": the index finger straight, alone or with the middle one, the other two curled. */
export type Gesture = "none" | "pinch" | "fist" | "open" | "point";

/** Scale-free measurements the gesture classifier works from. See gestures.ts. */
export interface GestureFeatures {
  /** Thumb tip to index tip distance / palm length. Small = pinching. */
  pinch: number;
  /** Per finger (index, middle, ring, pinky): wrist→tip / wrist→PIP. ~1.3 straight, <0.9 curled. */
  extension: [number, number, number, number];
  /** Thumb tip to index MCP / palm length. Large = thumb spread out. */
  thumbSpread: number;
}

/** A hand after smoothing and gesture classification. */
export interface ProcessedHand extends TrackedHand {
  /** Stable slot (0 or 1) for as long as the hand stays in view. */
  slot: number;
  gesture: Gesture;
  /** Timestamp (frame clock) at which the current gesture was confirmed. Consumers detect edges with it. */
  gestureSince: number;
  features: GestureFeatures;
}

export interface ProcessedFrame extends HandFrame {
  hands: ProcessedHand[];
}

export const EMPTY_PROCESSED: ProcessedFrame = { t: 0, width: 0, height: 0, hands: [] };
