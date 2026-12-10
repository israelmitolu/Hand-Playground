import { create } from "zustand";
import type { CameraErrorKind } from "./hands/camera";
import type { Tier } from "./perf/quality";

export type SessionStatus = "idle" | "starting" | "running" | "error";
/** What is feeding the pipeline. "synthetic" and "file" are both replays. */
export type SourceLabel = "camera" | "synthetic" | "file" | null;
/** What the scene draws. "light" is the particle field (labelled Particles). */
export type Effect = "rasengan" | "fire" | "bluefire" | "chidori" | "light";
export const EFFECTS: readonly Effect[] = ["rasengan", "fire", "bluefire", "chidori", "light"];

/** Low-frequency UI state only. Per-frame hand data lives in lib/hands/latest.ts. */
interface UIState {
  status: SessionStatus;
  source: SourceLabel;
  /** The demo replay is playing behind the intro, not as the main view. */
  backdrop: boolean;
  errorKind: CameraErrorKind | null;
  /** While starting with the camera: it is on, and how much of the tracker has arrived (whole percent). */
  cameraOn: boolean;
  trackerPercent: number;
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
  setCameraOn: (on: boolean) => void;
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
  cameraOn: false,
  trackerPercent: 0,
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
  setCameraOn: (cameraOn) => set({ cameraOn }),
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
