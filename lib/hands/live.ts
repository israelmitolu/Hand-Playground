import { BASE_PATH } from "../base";
import { CameraError, openCamera, stopStream } from "./camera";
import { trackerStats } from "./latest";
import type { HandSource } from "./source";
import { HandTracker } from "./tracker";
import type { HandFrame } from "./types";
import { RateMeter } from "../perf/fps";

const WASM_BASE = `${BASE_PATH}/mediapipe/wasm`;
const MODEL_PATH = `${BASE_PATH}/models/hand_landmarker.task`;

/** Size of the two files above, from next.config.ts. */
const TRACKER_BYTES = Number(process.env.TRACKER_BYTES) || 0;

export interface LiveHooks {
  /** The camera is on; the tracker may still be loading. */
  onCamera?: () => void;
  /** Tracker download, in whole percent. Called once per step. */
  onProgress?: (percent: number) => void;
}

type VideoWithRVFC = HTMLVideoElement & {
  requestVideoFrameCallback?: (cb: (now: number) => void) => number;
  cancelVideoFrameCallback?: (id: number) => void;
};

/**
 * Camera → MediaPipe → raw frames. MediaPipe reads pixels straight from the
 * <video> element; nothing is copied off the device.
 */
export class LiveSource implements HandSource {
  readonly kind = "live";
  private stream: MediaStream | null = null;
  private tracker: HandTracker | null = null;
  private stopFn: (() => void) | null = null;
  /** Ends a start() that is still under way. */
  private readonly abort = new AbortController();

  constructor(
    private readonly video: HTMLVideoElement,
    private readonly hooks: LiveHooks = {},
  ) {}

  async start(emit: (frame: HandFrame) => void): Promise<void> {
    const video = this.video;
    // Start the camera and load the model in parallel; the model is the slow part.
    const { signal } = this.abort;
    let percent = 0;
    const onBytes = (loaded: number) => {
      const p = TRACKER_BYTES ? Math.min(100, Math.floor((loaded / TRACKER_BYTES) * 100)) : 0;
      if (p > percent) this.hooks.onProgress?.((percent = p));
    };
    const trackerP = HandTracker.create({ wasmBase: WASM_BASE, modelPath: MODEL_PATH, signal, onBytes });
    trackerP.catch(() => {}); // handled below, once the camera is settled
    try {
      this.stream = await openCamera();
      // The browser's prompt can't be withdrawn: if the visitor cancelled and
      // then allowed the camera, it must go straight off again.
      signal.throwIfAborted();
      video.srcObject = this.stream;
      video.muted = true;
      video.playsInline = true;
      await video.play();
      this.hooks.onCamera?.();
      this.tracker = await trackerP.catch((e: unknown) => {
        throw new CameraError("tracker", e);
      });
      signal.throwIfAborted();
    } catch (err) {
      this.abort.abort();
      this.releaseCamera();
      this.tracker = null;
      trackerP.then((t) => t.close()).catch(() => {});
      throw err;
    }

    const tracker = this.tracker;
    trackerStats.delegate = tracker.delegate;
    const meter = new RateMeter();
    const v = video as VideoWithRVFC;
    const useRVFC = typeof v.requestVideoFrameCallback === "function";
    let handle = 0;
    let stopped = false;
    // detectForVideo is synchronous. On slow devices it can eat the whole frame
    // budget, so after each detection we wait at least as long as it took:
    // detection never takes more than ~half of main-thread time.
    let nextAllowed = 0;

    const step = (now: number) => {
      if (stopped) return;
      if (video.readyState >= 2 && video.videoWidth > 0 && performance.now() >= nextAllowed) {
        const t0 = performance.now();
        const frame = tracker.detect(video, now);
        const t1 = performance.now();
        trackerStats.inferenceMs = t1 - t0;
        nextAllowed = t1 + trackerStats.inferenceMs;
        meter.tick(t0);
        trackerStats.fps = meter.rate(t0);
        emit(frame);
      }
      schedule();
    };
    // rVFC fires once per decoded video frame, so the model never runs twice on one frame.
    const schedule = () => {
      handle = useRVFC ? v.requestVideoFrameCallback!(step) : requestAnimationFrame(step);
    };
    schedule();

    this.stopFn = () => {
      stopped = true;
      if (useRVFC) v.cancelVideoFrameCallback?.(handle);
      else cancelAnimationFrame(handle);
    };
  }

  /** Also cancels a start() that hasn't finished: downloads end and the camera goes off at once. */
  stop(): void {
    this.abort.abort();
    this.stopFn?.();
    this.stopFn = null;
    this.tracker?.close();
    this.tracker = null;
    this.releaseCamera();
    trackerStats.delegate = "none";
    trackerStats.fps = 0;
  }

  private releaseCamera(): void {
    // Only our own picture: a newer session may already be using the <video>.
    if (this.stream && this.video.srcObject === this.stream) this.video.srcObject = null;
    stopStream(this.stream);
    this.stream = null;
  }
}
