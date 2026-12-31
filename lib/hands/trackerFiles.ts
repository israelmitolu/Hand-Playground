import { BASE_PATH } from "../base";
import { download } from "./download";

/** MediaPipe's small loader script and the two big files: its runtime, then the model. */
export const LOADER_URL = `${BASE_PATH}/mediapipe/wasm/vision_wasm_internal.js`;
const FILES = [`${BASE_PATH}/mediapipe/wasm/vision_wasm_internal.wasm`, `${BASE_PATH}/models/hand_landmarker.task`];

export interface TrackerFiles {
  runtime: Blob;
  model: Blob;
}

let pending: Promise<TrackerFiles> | null = null;
let loaded = 0;
const listeners = new Set<(loaded: number) => void>();

/**
 * Downloads the tracker's files once per page and keeps them: a second caller
 * joins the download under way, and a second start needs none. `onBytes` gets
 * the bytes so far at once, then every step. A failed download can be retried.
 */
export function loadTrackerFiles(onBytes?: (loaded: number) => void): Promise<TrackerFiles> {
  if (onBytes) {
    listeners.add(onBytes);
    if (loaded) onBytes(loaded);
  }
  pending ??= download(FILES, {
    onBytes: (n) => {
      loaded = n;
      listeners.forEach((l) => l(n));
    },
  }).then(
    ([runtime, model]) => ({ runtime: runtime!, model: model! }),
    (err: unknown) => {
      pending = null;
      loaded = 0;
      throw err;
    },
  );
  const files = pending;
  const forget = () => onBytes && listeners.delete(onBytes);
  files.then(forget, forget);
  return files;
}

/** Puts the loader script in the browser's cache, so it isn't a wait of its own after the big files. */
export function preloadLoader(): void {
  void fetch(LOADER_URL).catch(() => {});
}

interface Connection {
  saveData?: boolean;
  effectiveType?: string;
}

/** Whether to spend about 10 MB before being asked: not on a metered or very slow connection, nor without a camera. */
export async function worthPreloading(nav: Navigator & { connection?: Connection } = navigator): Promise<boolean> {
  if (nav.connection?.saveData || /2g/.test(nav.connection?.effectiveType ?? "")) return false;
  if (!nav.mediaDevices?.enumerateDevices) return false;
  const devices = await nav.mediaDevices.enumerateDevices().catch(() => []);
  return devices.some((d) => d.kind === "videoinput");
}

/** Gets everything "Start camera" will need, quietly. If it fails, starting tries again. */
export async function preloadTracker(): Promise<void> {
  if (!(await worthPreloading())) return;
  preloadLoader();
  await Promise.all([import("@mediapipe/tasks-vision"), loadTrackerFiles()]).catch(() => {});
}
