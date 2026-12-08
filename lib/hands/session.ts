import { publishFrame, resetFrame } from "./latest";
import { HandPipeline } from "./pipeline";
import type { HandSource } from "./source";
import type { HandFrame, ProcessedFrame } from "./types";

export interface SessionHooks {
  /** Every raw frame, before smoothing (the recorder taps in here). */
  onRaw?: (frame: HandFrame) => void;
  /** Called only when the number of hands or any hand's gesture changes. */
  onSummary?: (summary: HandSummary) => void;
}

export interface HandSummary {
  count: number;
  gestures: string;
}

export interface Session {
  readonly source: HandSource;
  stop(): void;
}

/** Source → pipeline → latest store. */
export async function runSession(source: HandSource, hooks: SessionHooks = {}): Promise<Session> {
  const pipeline = new HandPipeline();
  let lastKey = "";
  source.onRestart = () => pipeline.reset();

  const onFrame = (raw: HandFrame) => {
    hooks.onRaw?.(raw);
    const processed: ProcessedFrame = pipeline.process(raw);
    publishFrame(processed);
    const key = processed.hands.map((h) => `${h.slot}:${h.gesture}`).join(",");
    if (key !== lastKey) {
      lastKey = key;
      hooks.onSummary?.({ count: processed.hands.length, gestures: key });
    }
  };

  await source.start(onFrame);
  return {
    source,
    stop() {
      source.stop();
      resetFrame();
    },
  };
}
