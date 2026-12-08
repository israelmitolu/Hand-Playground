import { openCamera, stopStream } from "./camera";
import { publishFrame, resetFrame, trackerStats } from "./latest";
import { HandTracker } from "./tracker";
import { RateMeter } from "../perf/fps";

export interface LiveSession {
  stop(): void;
  delegate: "GPU" | "CPU";
}

export interface LiveOptions {
  video: HTMLVideoElement;
  /** Called only when the number of hands in view changes, so UI state stays low-frequency. */
  onHandCount?: (n: number) => void;
}

const WASM_BASE = "/mediapipe/wasm";
const MODEL_PATH = "/models/hand_landmarker.task";

type VideoWithRVFC = HTMLVideoElement & {
  requestVideoFrameCallback?: (cb: (now: number) => void) => number;
  cancelVideoFrameCallback?: (id: number) => void;
};

/**
 * Camera → tracker → latest store. Frames are read straight from the <video>
 * element by MediaPipe; nothing is copied off the device.
 */
export async function startLive({ video, onHandCount }: LiveOptions): Promise<LiveSession> {
  // Start the camera and load the model in parallel; the model is the slow part.
  const trackerP = HandTracker.create({ wasmBase: WASM_BASE, modelPath: MODEL_PATH });
  let stream: MediaStream | null = null;
  try {
    stream = await openCamera();
    video.srcObject = stream;
    video.muted = true;
    video.playsInline = true;
    await video.play();
  } catch (err) {
    stopStream(stream);
    trackerP.then((t) => t.close()).catch(() => {});
    throw err;
  }

  let tracker: HandTracker;
  try {
    tracker = await trackerP;
  } catch (err) {
    stopStream(stream);
    throw err;
  }

  trackerStats.delegate = tracker.delegate;
  const meter = new RateMeter();
  const v = video as VideoWithRVFC;
  const useRVFC = typeof v.requestVideoFrameCallback === "function";
  let handle = 0;
  let stopped = false;
  let lastCount = -1;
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
      publishFrame(frame);
      if (frame.hands.length !== lastCount) {
        lastCount = frame.hands.length;
        onHandCount?.(lastCount);
      }
    }
    schedule();
  };
  // rVFC fires once per decoded video frame, so we never run the model twice on one frame.
  const schedule = () => {
    handle = useRVFC ? v.requestVideoFrameCallback!(step) : requestAnimationFrame(step);
  };
  schedule();

  return {
    delegate: tracker.delegate,
    stop() {
      stopped = true;
      if (useRVFC) v.cancelVideoFrameCallback?.(handle);
      else cancelAnimationFrame(handle);
      tracker.close();
      stopStream(stream);
      video.srcObject = null;
      trackerStats.delegate = "none";
      trackerStats.fps = 0;
      resetFrame();
    },
  };
}
