import { decodeFrame, type Recording } from "./recording";
import type { HandSource } from "./source";
import type { HandFrame } from "./types";

/** A clip's length, with one frame interval of padding so the loop seam keeps its cadence. */
function periodOf({ frames }: Recording): number {
  const last = frames.at(-1)!;
  return last.t + (frames.length > 1 ? last.t / (frames.length - 1) : 33);
}

/** Plays a recording on its original timing, looping. Emits frames on a performance.now() clock. */
export class ReplaySource implements HandSource {
  readonly kind = "replay";
  onRestart?: () => void;
  private raf = 0;
  private stopped = false;
  private changed = false;

  constructor(
    private rec: Recording,
    private readonly opts: {
      loop?: boolean;
      now?: () => number;
      /** ms into the clip to begin at */
      startAt?: number;
      /** Freeze the clip at this time (ms) and keep re-emitting that frame: stills, screenshots. */
      holdAt?: number;
    } = {},
  ) {}

  /** Plays another clip from its start, without ending the session. */
  setClip(rec: Recording): void {
    this.rec = rec;
    this.changed = true;
  }

  async start(emit: (frame: HandFrame) => void): Promise<void> {
    const now = this.opts.now ?? (() => performance.now());
    let { frames } = this.rec;
    let period = periodOf(this.rec);
    let start = now() - Math.max(0, Math.min(this.opts.startAt ?? 0, period - 1));
    let index = -1;

    const tick = () => {
      if (this.stopped) return;
      if (this.changed) {
        this.changed = false;
        ({ frames } = this.rec);
        period = periodOf(this.rec);
        start = now();
        index = -1;
        this.onRestart?.();
      }
      let elapsed = now() - start;
      const holdAt = this.opts.holdAt;
      if (holdAt !== undefined && elapsed >= holdAt) {
        // Jump to the frame at holdAt (a stalled page may have skipped past it),
        // then re-emit it with a fresh timestamp so smoothing and dwell keep running.
        while (index + 1 < frames.length && frames[index + 1]!.t <= holdAt) index++;
        if (index >= 0) emit(decodeFrame(frames[index]!, this.rec.width, this.rec.height, now() - frames[index]!.t));
        this.raf = requestAnimationFrame(tick);
        return;
      }
      if (elapsed >= period) {
        if (this.opts.loop === false) return;
        start += Math.floor(elapsed / period) * period;
        elapsed = now() - start;
        index = -1;
        this.onRestart?.();
      }
      // Advance to the newest frame at or before `elapsed`.
      let next = index;
      while (next + 1 < frames.length && frames[next + 1]!.t <= elapsed) next++;
      if (next !== index && next >= 0) {
        index = next;
        emit(decodeFrame(frames[index]!, this.rec.width, this.rec.height, start));
      }
      this.raf = requestAnimationFrame(tick);
    };
    this.raf = requestAnimationFrame(tick);
  }

  stop(): void {
    this.stopped = true;
    cancelAnimationFrame(this.raf);
  }
}
