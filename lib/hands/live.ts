import { BASE_PATH } from "../base";
import { CameraError, openCamera, stopStream } from "./camera";
import { trackerStats } from "./latest";
import type { HandSource } from "./source";
import { HandTracker } from "./tracker";
import type { HandFrame } from "./types";
import { RateMeter } from "../perf/fps";

const WASM_BASE = `${BASE_PATH}/mediapipe/wasm`;
const MODEL_PATH = `${BASE_PATH}/models/hand_landmarker.task`;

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

  constructor(private readonly video: HTMLVideoElement) {}

  async start(emit: (frame: HandFrame) => void): Promise<void> {
    const video = this.video;
    // Start the camera and load the model in parallel; the model is the slow part.
    const trackerP = HandTracker.create({ wasmBase: WASM_BASE, modelPath: MODEL_PATH });
    try {
      this.stream = await openCamera();
      video.srcObject = this.stream;
      video.muted = true;
      video.playsInline = true;
      await video.play();
      this.tracker = await trackerP.catch((e: unknown) => {
        throw new CameraError("tracker", e);
      });
    } catch (err) {
      stopStream(this.stream);
      this.stream = null;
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

  stop(): void {
    this.stopFn?.();
    this.stopFn = null;
    this.tracker?.close();
    this.tracker = null;
    stopStream(this.stream);
    this.stream = null;
    this.video.srcObject = null;
    trackerStats.delegate = "none";
    trackerStats.fps = 0;
  }
}
