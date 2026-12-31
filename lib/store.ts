import { create } from "zustand";
import type { CameraErrorKind, Facing } from "./hands/camera";
import type { Tier } from "./perf/quality";

export type SessionStatus = "idle" | "starting" | "running" | "error";
/** What is feeding the pipeline. "synthetic" and "file" are both replays; "pointer" is the mouse, on the homepage. */
export type SourceLabel = "camera" | "synthetic" | "file" | "pointer" | null;
/** What the scene draws. "light" is the particle field (labelled Particles). */
export type Effect = "rasengan" | "fire" | "bluefire" | "chidori" | "light" | "spells";
export const EFFECTS: readonly Effect[] = ["rasengan", "fire", "bluefire", "chidori", "light", "spells"];

/** Low-frequency UI state only. Per-frame hand data lives in lib/hands/latest.ts. */
interface UIState {
  status: SessionStatus;
  source: SourceLabel;
  /** The homepage is up, with its hand playing or being steered, rather than the main view. */
  backdrop: boolean;
  errorKind: CameraErrorKind | null;
  /** With the camera on, the tracker may still be loading: whether it runs yet, and how much has arrived (whole percent). */
  trackerReady: boolean;
  trackerPercent: number;
  /** The camera in use, or last used, and whether there is another to switch to. */
  facing: Facing;
  canSwitchCamera: boolean;
  /** Show the camera picture. Off, the hands are drawn, as in the demo. */
  showPicture: boolean;
  showSkeleton: boolean;
  effect: Effect;
  /** Show the view like a mirror (default), or as the camera sees it. */
  mirrored: boolean;
  /** Rendering quality, picked by measured frame time unless fixed (?tier=). */
  tier: Tier;
  tierFixed: boolean;
  /** prefers-reduced-motion: calmer drift, no bursts. */
  reducedMotion: boolean;
  /** Sound effects, while a session is running (never on the homepage). Off until asked for. */
  sound: boolean;
  handCount: number;
  recording: boolean;
  /** One-line message for the status area (recording saved, file rejected). */
  notice: string | null;
  /** Sets the status; also sets the error if one is given, else leaves it. */
  setStatus: (s: SessionStatus, errorKind?: CameraErrorKind | null) => void;
  setError: (e: CameraErrorKind | null) => void;
  setTrackerReady: (ready: boolean) => void;
  /** A camera came on. Changing direction also flips the mirroring: only a front camera is a mirror. */
  setCamera: (facing: Facing, canSwitch: boolean) => void;
  setShowPicture: (show: boolean) => void;
  setTrackerPercent: (p: number) => void;
  setBackdrop: (b: boolean) => void;
  setSource: (s: SourceLabel) => void;
  setHandCount: (n: number) => void;
  setRecording: (r: boolean) => void;
  setNotice: (n: string | null) => void;
  toggleSkeleton: () => void;
  setEffect: (e: Effect) => void;
  toggleMirrored: () => void;
  setSound: (on: boolean) => void;
  setTier: (t: Tier, fixed?: boolean) => void;
  setReducedMotion: (r: boolean) => void;
}

export const useUI = create<UIState>()((set) => ({
  status: "idle",
  source: null,
  backdrop: false,
  errorKind: null,
  trackerReady: false,
  trackerPercent: 0,
  facing: "front",
  canSwitchCamera: false,
  showPicture: true,
  // Particles are the main view from slice 3; the skeleton is a diagnostic layer.
  showSkeleton: false,
  effect: "rasengan",
  mirrored: true,
  tier: "high",
  tierFixed: false,
  reducedMotion: false,
  sound: false,
  handCount: 0,
  recording: false,
  notice: null,
  setStatus: (status, errorKind) => set(errorKind === undefined ? { status } : { status, errorKind }),
  setError: (errorKind) => set({ errorKind }),
  setTrackerReady: (trackerReady) => set({ trackerReady }),
  setCamera: (facing, canSwitchCamera) =>
    set((s) => ({ facing, canSwitchCamera, mirrored: facing === s.facing ? s.mirrored : facing === "front" })),
  setShowPicture: (showPicture) => set({ showPicture }),
  setTrackerPercent: (trackerPercent) => set({ trackerPercent }),
  setBackdrop: (backdrop) => set({ backdrop }),
  setSource: (source) => set({ source }),
  setHandCount: (handCount) => set({ handCount }),
  setRecording: (recording) => set({ recording }),
  setNotice: (notice) => set({ notice }),
  toggleSkeleton: () => set((s) => ({ showSkeleton: !s.showSkeleton })),
  setEffect: (effect) => set({ effect }),
  toggleMirrored: () => set((s) => ({ mirrored: !s.mirrored })),
  setSound: (sound) => set({ sound }),
  setTier: (tier, fixed) => set((s) => ({ tier, tierFixed: fixed ?? s.tierFixed })),
  setReducedMotion: (reducedMotion) => set({ reducedMotion }),
}));
