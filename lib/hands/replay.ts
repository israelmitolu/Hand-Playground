import { decodeFrame, type Recording } from "./recording";
import type { HandSource } from "./source";
import type { HandFrame } from "./types";

/** Plays a recording on its original timing, looping. Emits frames on a performance.now() clock. */
export class ReplaySource implements HandSource {
  readonly kind = "replay";
  onRestart?: () => void;
  private raf = 0;
  private stopped = false;

  constructor(
    private readonly rec: Recording,
    private readonly opts: { loop?: boolean; now?: () => number; /** ms into the clip to begin at */ startAt?: number } = {},
  ) {}

  async start(emit: (frame: HandFrame) => void): Promise<void> {
    const now = this.opts.now ?? (() => performance.now());
    const frames = this.rec.frames;
    const last = frames.at(-1)!;
    // One frame interval of padding so the loop seam keeps the clip's cadence.
    const period = last.t + (frames.length > 1 ? last.t / (frames.length - 1) : 33);
    let start = now() - Math.max(0, Math.min(this.opts.startAt ?? 0, period - 1));
    let index = -1;

    const tick = () => {
      if (this.stopped) return;
      let elapsed = now() - start;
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
