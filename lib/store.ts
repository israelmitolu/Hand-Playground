import { create } from "zustand";
import type { CameraErrorKind } from "./hands/camera";

export type SessionStatus = "idle" | "starting" | "running" | "error";
/** What is feeding the pipeline. "synthetic" and "file" are both replays. */
export type SourceLabel = "camera" | "synthetic" | "file" | null;
/** What the particles draw. */
export type Effect = "light" | "fire" | "ink";
export const EFFECTS: readonly Effect[] = ["light", "fire", "ink"];

/** Low-frequency UI state only. Per-frame hand data lives in lib/hands/latest.ts. */
interface UIState {
  status: SessionStatus;
  source: SourceLabel;
  errorKind: CameraErrorKind | null;
  showSkeleton: boolean;
  effect: Effect;
  handCount: number;
  recording: boolean;
  /** One-line message for the status area (recording saved, file rejected). */
  notice: string | null;
  setStatus: (s: SessionStatus, errorKind?: CameraErrorKind | null) => void;
  setSource: (s: SourceLabel) => void;
  setHandCount: (n: number) => void;
  setRecording: (r: boolean) => void;
  setNotice: (n: string | null) => void;
  toggleSkeleton: () => void;
  setEffect: (e: Effect) => void;
}

export const useUI = create<UIState>()((set) => ({
  status: "idle",
  source: null,
  errorKind: null,
  // Particles are the main view from slice 3; the skeleton is a diagnostic layer.
  showSkeleton: false,
  effect: "fire",
  handCount: 0,
  recording: false,
  notice: null,
  setStatus: (status, errorKind = null) => set({ status, errorKind }),
  setSource: (source) => set({ source }),
  setHandCount: (handCount) => set({ handCount }),
  setRecording: (recording) => set({ recording }),
  setNotice: (notice) => set({ notice }),
  toggleSkeleton: () => set((s) => ({ showSkeleton: !s.showSkeleton })),
  setEffect: (effect) => set({ effect }),
}));
