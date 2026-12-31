import type { HandLandmarker, HandLandmarkerResult } from "@mediapipe/tasks-vision";
import { loadTrackerFiles, LOADER_URL, preloadLoader } from "./trackerFiles";
import type { HandFrame, Handedness, TrackedHand } from "./types";

export interface TrackerOptions {
  numHands?: number;
  /** Gives up before the expensive part if nobody is waiting any more. */
  signal?: AbortSignal;
  /** Bytes of the runtime and model received so far, together. */
  onBytes?: (loaded: number) => void;
  /** Setting up blocks the page for up to a few seconds: don't begin before this. */
  after?: Promise<unknown>;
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
  static async create(opts: TrackerOptions = {}): Promise<HandTracker> {
    preloadLoader();
    // We download the two big files rather than MediaPipe, which would do it one
    // after the other, with no progress and only once the camera is wanted.
    const [{ HandLandmarker }, { runtime, model }] = await Promise.all([
      // Dynamic import keeps the vision bundle (~150 KB raw) out of the initial page JS.
      import("@mediapipe/tasks-vision"),
      loadTrackerFiles(opts.onBytes),
    ]);
    await opts.after;
    opts.signal?.throwIfAborted();
    const modelAssetBuffer = new Uint8Array(await model.arrayBuffer());
    // MediaPipe only takes a URL for the runtime (hence blob: in the CSP's connect-src).
    const wasmUrl = URL.createObjectURL(new Blob([runtime], { type: "application/wasm" }));
    const fileset = { wasmLoaderPath: LOADER_URL, wasmBinaryPath: wasmUrl };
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
        const tracker = new HandTracker(await make("GPU"), "GPU");
        await breathe(); // two shorter freezes rather than one long one
        tracker.warmUp();
        return tracker;
      } catch (err) {
        console.warn("[tracker] GPU delegate failed, using CPU", err);
        return new HandTracker(await make("CPU"), "CPU");
      }
    } finally {
      URL.revokeObjectURL(wasmUrl);
    }
  }

  /**
   * The first detection compiles the GPU programs, which can freeze the page for
   * a second or more. Spend that on an empty picture while the page still says
   * it is starting. (Programs for a hand's joints still compile with the first hand.)
   */
  private warmUp(): void {
    const blank = document.createElement("canvas");
    blank.width = blank.height = 256;
    if (!blank.getContext("2d")) return;
    this.lastTs = performance.now();
    this.landmarker.detectForVideo(blank, this.lastTs);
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

/** Lets the page draw a frame or two. */
const breathe = () => new Promise((r) => setTimeout(r, 50));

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
