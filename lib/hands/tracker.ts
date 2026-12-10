import type { HandLandmarker, HandLandmarkerResult } from "@mediapipe/tasks-vision";
import { download } from "./download";
import type { HandFrame, Handedness, TrackedHand } from "./types";

export interface TrackerOptions {
  /** Directory serving vision_wasm_internal.{js,wasm}. */
  wasmBase: string;
  modelPath: string;
  numHands?: number;
  /** Stops the downloads. */
  signal?: AbortSignal;
  /** Bytes of the runtime and model received so far, together. */
  onBytes?: (loaded: number) => void;
}

export type Delegate = "GPU" | "CPU";

/**
 * Thin wrapper over MediaPipe HandLandmarker. Knows nothing about React,
 * rendering or smoothing: video frame in, raw HandFrame out.
 */
export class HandTracker {
  private lastTs = -1;

  private constructor(
    private readonly landmarker: HandLandmarker,
    readonly delegate: Delegate,
  ) {}

  /**
   * Picks GPU unless WebGL is software-rendered, then falls back to CPU if GPU
   * cannot initialise. On a software renderer the GPU delegate does initialise,
   * but each detectForVideo call takes seconds and blocks the main thread.
   */
  static async create(opts: TrackerOptions): Promise<HandTracker> {
    const loader = `${opts.wasmBase}/vision_wasm_internal.js`;
    preloadScript(loader);
    // We download the two big files rather than MediaPipe, which would do it one
    // after the other, with no progress and no way to cancel.
    const [{ HandLandmarker }, [wasm, model]] = await Promise.all([
      // Dynamic import keeps the vision bundle (~150 KB raw) out of the initial page JS.
      import("@mediapipe/tasks-vision"),
      download([`${opts.wasmBase}/vision_wasm_internal.wasm`, opts.modelPath], opts),
    ]);
    const modelAssetBuffer = new Uint8Array(await model!.arrayBuffer());
    // MediaPipe only takes a URL for the runtime (hence blob: in the CSP's connect-src).
    const wasmUrl = URL.createObjectURL(new Blob([wasm!], { type: "application/wasm" }));
    const fileset = { wasmLoaderPath: loader, wasmBinaryPath: wasmUrl };
    const make = (delegate: Delegate) =>
      HandLandmarker.createFromOptions(fileset, {
        baseOptions: { modelAssetBuffer, delegate },
        runningMode: "VIDEO",
        numHands: opts.numHands ?? 2,
        minHandDetectionConfidence: 0.5,
        minHandPresenceConfidence: 0.5,
        minTrackingConfidence: 0.5,
      });
    try {
      if (isSoftwareRenderer()) return new HandTracker(await make("CPU"), "CPU");
      try {
        return new HandTracker(await make("GPU"), "GPU");
      } catch (err) {
        console.warn("[tracker] GPU delegate failed, using CPU", err);
        return new HandTracker(await make("CPU"), "CPU");
      }
    } finally {
      URL.revokeObjectURL(wasmUrl);
    }
  }

  /** Runs detection on the current video frame. `now` must be in ms. */
  detect(video: HTMLVideoElement, now: number): HandFrame {
    // MediaPipe rejects non-increasing timestamps in VIDEO mode.
    const ts = now > this.lastTs ? now : this.lastTs + 0.001;
    this.lastTs = ts;
    const result = this.landmarker.detectForVideo(video, ts);
    return toFrame(result, ts, video.videoWidth, video.videoHeight);
  }

  close(): void {
    this.landmarker.close();
  }
}

function toFrame(r: HandLandmarkerResult, t: number, width: number, height: number): HandFrame {
  const hands: TrackedHand[] = r.landmarks.map((lms, i) => {
    const cat = r.handedness[i]?.[0];
    // MediaPipe labels hands as if the image were mirrored (a selfie view). We
    // pass the camera's unmirrored frames, so its "Left" is the subject's right.
    const handedness: Handedness = cat?.categoryName === "Left" ? "Right" : "Left";
    return {
      handedness,
      score: cat?.score ?? 0,
      landmarks: lms.map((l) => ({ x: l.x, y: l.y, z: l.z })),
    };
  });
  return { t, width, height, hands };
}

/** Fetches MediaPipe's small loader script alongside the big files, so it isn't a wait of its own after them. */
function preloadScript(href: string) {
  if (document.querySelector(`link[rel="preload"][href="${href}"]`)) return;
  const link = document.createElement("link");
  link.rel = "preload";
  link.as = "script";
  link.crossOrigin = "anonymous"; // as MediaPipe asks for it, or the browser would fetch it twice
  link.href = href;
  document.head.append(link);
}

/** True when WebGL is missing or backed by a CPU rasteriser (SwiftShader, llvmpipe, etc.). */
export function isSoftwareRenderer(): boolean {
  try {
    const canvas = document.createElement("canvas");
    const gl = canvas.getContext("webgl2") ?? canvas.getContext("webgl");
    if (!gl) return true;
    const info = gl.getExtension("WEBGL_debug_renderer_info");
    const renderer = String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
    gl.getExtension("WEBGL_lose_context")?.loseContext();
    return /swiftshader|llvmpipe|softpipe|software|basic render/i.test(renderer);
  } catch {
    return true;
  }
}
