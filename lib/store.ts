import { create } from "zustand";
import type { CameraErrorKind } from "./hands/camera";

export type SessionStatus = "idle" | "starting" | "running" | "error";

/** Low-frequency UI state only. Per-frame hand data lives in lib/hands/latest.ts. */
interface UIState {
  status: SessionStatus;
  errorKind: CameraErrorKind | null;
  showSkeleton: boolean;
  handCount: number;
  setStatus: (s: SessionStatus, errorKind?: CameraErrorKind | null) => void;
  setHandCount: (n: number) => void;
  toggleSkeleton: () => void;
}

export const useUI = create<UIState>()((set) => ({
  status: "idle",
  errorKind: null,
  showSkeleton: true,
  handCount: 0,
  setStatus: (status, errorKind = null) => set({ status, errorKind }),
  setHandCount: (handCount) => set({ handCount }),
  toggleSkeleton: () => set((s) => ({ showSkeleton: !s.showSkeleton })),
}));
