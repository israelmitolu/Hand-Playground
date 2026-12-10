"use client";

import { useEffect, useRef, useState } from "react";
import { EFFECTS, useUI, type Effect, type SourceLabel } from "@/lib/store";

const SOURCE_TEXT: Record<Exclude<SourceLabel, null>, string> = {
  camera: "Camera",
  synthetic: "Demo (animated hands)",
  file: "Your recording",
};

const EFFECT_TEXT: Record<Effect, string> = {
  rasengan: "Rasengan",
  fire: "Fire",
  bluefire: "Blue fire",
  lightning: "Lightning",
  light: "Particles",
};

function handLabel(n: number): string {
  if (n === 0) return "No hands in view";
  return n === 1 ? "1 hand" : `${n} hands`;
}

interface Props {
  onStop: () => void;
  onToggleRecording: () => void;
  onOpenFile: (f: File) => void;
  recordedMs: () => number;
}

export function Controls({ onStop, onToggleRecording, onOpenFile, recordedMs }: Props) {
  const source = useUI((s) => s.source);
  const handCount = useUI((s) => s.handCount);
  const showSkeleton = useUI((s) => s.showSkeleton);
  const recording = useUI((s) => s.recording);
  const notice = useUI((s) => s.notice);
  const toggleSkeleton = useUI((s) => s.toggleSkeleton);
  const effect = useUI((s) => s.effect);
  const setEffect = useUI((s) => s.setEffect);
  const mirrored = useUI((s) => s.mirrored);
  const toggleMirrored = useUI((s) => s.toggleMirrored);
  const sound = useUI((s) => s.sound);
  const setSound = useUI((s) => s.setSound);
  const fileRef = useRef<HTMLInputElement>(null);
  const live = source === "camera";

  return (
    <div className="controls">
      <p className="controls-status" aria-live="polite">
        <span className="dot" data-active={handCount > 0} aria-hidden="true" />
        <span>
          {source && <span className="controls-source">{SOURCE_TEXT[source]}</span>}
          {handLabel(handCount)}
        </span>
      </p>
      <nav className="controls-actions" aria-label="Playground controls">
        {EFFECTS.map((e, i) => (
          <button
            key={e}
            type="button"
            className="button-text"
            aria-pressed={effect === e}
            onClick={() => setEffect(e)}
          >
            {EFFECT_TEXT[e]} <kbd>{i + 1}</kbd>
          </button>
        ))}
        <button type="button" className="button-text" aria-pressed={showSkeleton} onClick={toggleSkeleton}>
          Skeleton <kbd>S</kbd>
        </button>
        <button type="button" className="button-text" aria-pressed={mirrored} onClick={toggleMirrored}>
          Mirror <kbd>M</kbd>
        </button>
        <button type="button" className="button-text" aria-pressed={sound} onClick={() => setSound(!sound)}>
          Sound <kbd>A</kbd>
        </button>
        {live ? (
          <button type="button" className="button-text" data-recording={recording} onClick={onToggleRecording}>
            {recording ? <RecordingTime recordedMs={recordedMs} /> : "Record hand data"}
          </button>
        ) : (
          <>
            <button type="button" className="button-text" onClick={() => fileRef.current?.click()}>
              Open a recording
            </button>
            <input
              ref={fileRef}
              type="file"
              accept="application/json,.json"
              hidden
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (f) onOpenFile(f);
              }}
            />
          </>
        )}
        <button type="button" className="button-text" onClick={onStop}>
          {live ? "Stop camera" : "Stop replay"}
        </button>
      </nav>
      {notice && (
        <p className="controls-notice" role="status">
          {notice}
        </p>
      )}
    </div>
  );
}

/** Re-renders itself twice a second while recording; nothing else does. */
function RecordingTime({ recordedMs }: { recordedMs: () => number }) {
  const [ms, setMs] = useState(0);
  useEffect(() => {
    const id = window.setInterval(() => setMs(recordedMs()), 500);
    return () => window.clearInterval(id);
  }, [recordedMs]);
  return <>Stop recording ({(ms / 1000).toFixed(0)} s)</>;
}
