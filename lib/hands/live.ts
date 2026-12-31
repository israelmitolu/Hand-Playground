import { CameraError, facingOf, listCameras, openCamera, otherCamera, stopStream, type CameraPick, type Facing } from "./camera";
import { trackerStats } from "./latest";
import type { HandSource } from "./source";
import { HandTracker } from "./tracker";
import type { HandFrame } from "./types";
import { RateMeter } from "../perf/fps";

/** Size of the tracker's runtime and model, from next.config.ts. */
const TRACKER_BYTES = Number(process.env.TRACKER_BYTES) || 0;

/** An allowed camera opens faster than this; if it takes longer, the browser is asking. */
const PROMPT_MS = 1200;

export interface CameraInfo {
  facing: Facing;
  /** There is another camera to switch to. */
  canSwitch: boolean;
}

export interface LiveHooks {
  /** A camera is on: at the start, and after every switch. */
  onCamera?: (camera: CameraInfo) => void;
  /** Tracker download, in whole percent. Called once per step. */
  onProgress?: (percent: number) => void;
  /** Hands are being tracked from here on. */
  onReady?: () => void;
  /** The tracker didn't load. The camera is off again. */
  onFail?: (err: CameraError) => void;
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
  onRestart?: () => void;
  private stream: MediaStream | null = null;
  private tracker: HandTracker | null = null;
  private loop: { start: () => void; stop: () => void } | null = null;
  private switching = false;
  /** Ends whatever is still under way. */
  private readonly abort = new AbortController();

  constructor(
    private readonly video: HTMLVideoElement,
    private readonly hooks: LiveHooks = {},
    private readonly pick: CameraPick = { facing: "front" },
  ) {}

  /** Resolves as soon as the camera picture is there. The tracker joins when it has loaded (onReady). */
  async start(emit: (frame: HandFrame) => void): Promise<void> {
    const { signal } = this.abort;
    let percent = 0;
    const onBytes = (loaded: number) => {
      const p = TRACKER_BYTES ? Math.min(100, Math.floor((loaded / TRACKER_BYTES) * 100)) : 0;
      if (p > percent && !signal.aborted) this.hooks.onProgress?.((percent = p));
    };
    // The picture first, as setting up the tracker would hold it up. Unless the
    // browser is asking for permission: then there is time to get ready meanwhile.
    let shown = () => {};
    const after = Promise.race([new Promise<void>((r) => (shown = r)), new Promise((r) => setTimeout(r, PROMPT_MS))]);
    const loading = HandTracker.create({ signal, onBytes, after });
    loading.catch(() => {}); // handled below, once the camera is settled
    try {
      await this.show(await openCamera(this.pick));
      // A moment for the page to draw it.
      setTimeout(shown, 120);
    } catch (err) {
      this.stop();
      loading.then((t) => t.close()).catch(() => {});
      throw err;
    }
    loading.then(
      (tracker) => {
        if (signal.aborted) return tracker.close();
        this.track(tracker, emit);
        this.hooks.onReady?.();
      },
      (err: unknown) => {
        if (signal.aborted) return;
        this.stop();
        this.hooks.onFail?.(new CameraError("tracker", err));
      },
    );
  }

  /**
   * Changes to the other camera; the tracker carries on. If that camera won't
   * open, goes back to the one it had and returns false. Rejects if neither opens.
   */
  async switchCamera(): Promise<boolean> {
    const current = this.stream?.getVideoTracks()[0]?.getSettings();
    if (!current || this.switching) return true;
    this.switching = true;
    try {
      const next = otherCamera(current, await listCameras());
      if (!next || this.abort.signal.aborted) return !!next;
      // Many phones can't have two cameras open, so the old one goes first.
      this.loop?.stop();
      this.releaseCamera();
      let switched = true;
      const stream = await openCamera(next).catch(() => {
        switched = false;
        return openCamera(current.deviceId ? { deviceId: current.deviceId } : { facing: facingOf(current) });
      });
      await this.show(stream);
      // The new picture has nothing to do with the last one: no smoothing across the two.
      this.onRestart?.();
      this.loop?.start();
      return switched;
    } catch (err) {
      if (this.abort.signal.aborted) return true;
      this.stop();
      throw err;
    } finally {
      this.switching = false;
    }
  }

  /** Puts a camera on the <video>. */
  private async show(stream: MediaStream): Promise<void> {
    const { video } = this;
    const { signal } = this.abort;
    // The browser's prompt can't be withdrawn: if the visitor cancelled and
    // then allowed the camera, it must go straight off again.
    if (signal.aborted) stopStream(stream);
    signal.throwIfAborted();
    this.stream = stream;
    video.srcObject = stream;
    video.muted = true;
    video.playsInline = true;
    await video.play();
    const cameras = await listCameras();
    signal.throwIfAborted();
    const settings = stream.getVideoTracks()[0]!.getSettings();
    this.hooks.onCamera?.({ facing: facingOf(settings), canSwitch: otherCamera(settings, cameras) !== null });
  }

  /** Runs the tracker on every new video frame. */
  private track(tracker: HandTracker, emit: (frame: HandFrame) => void): void {
    this.tracker = tracker;
    trackerStats.delegate = tracker.delegate;
    const meter = new RateMeter();
    const v = this.video as VideoWithRVFC;
    const useRVFC = typeof v.requestVideoFrameCallback === "function";
    let handle = 0;
    let running = false;
    // detectForVideo is synchronous. On slow devices it can eat the whole frame
    // budget, so after each detection we wait at least as long as it took:
    // detection never takes more than ~half of main-thread time.
    let nextAllowed = 0;

    const step = (now: number) => {
      if (!running) return;
      if (v.readyState >= 2 && v.videoWidth > 0 && performance.now() >= nextAllowed) {
        const t0 = performance.now();
        const frame = tracker.detect(v, now);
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
    this.loop = {
      start: () => {
        if (running) return;
        running = true;
        schedule();
      },
      stop: () => {
        running = false;
        if (useRVFC) v.cancelVideoFrameCallback?.(handle);
        else cancelAnimationFrame(handle);
      },
    };
    // Mid-switch there is no picture; switchCamera starts the loop when there is.
    if (this.stream) this.loop.start();
  }

  /** Also ends a start() or a switch that hasn't finished; the camera goes off at once. */
  stop(): void {
    this.abort.abort();
    this.loop?.stop();
    this.loop = null;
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
