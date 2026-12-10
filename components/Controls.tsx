"use client";

import { useEffect, useRef, useState } from "react";
import { WORLDS } from "@/lib/effects";
import { useUI, type SourceLabel } from "@/lib/store";
import { EffectPicker, Moves } from "./EffectPicker";
import { EffectIcon, SettingsIcon, SoundIcon, StopIcon } from "./icons";

const SOURCE_TEXT: Record<Exclude<SourceLabel, null>, string> = {
  camera: "Camera on",
  synthetic: "Animated demo",
  file: "Your recording",
};
const PANEL = "settings";

function handLabel(n: number, live: boolean): string {
  if (n === 0) return live ? "Hold up a hand" : "No hands in view";
  return n === 1 ? "1 hand" : `${n} hands`;
}

interface Props {
  onStop: () => void;
  onToggleRecording: () => void;
  onOpenFile: (f: File) => void;
  recordedMs: () => number;
}

/** Everything on screen while playing: status and buttons along the top, effects along the bottom, settings in a panel. */
export function Controls({ onStop, onToggleRecording, onOpenFile, recordedMs }: Props) {
  const source = useUI((s) => s.source);
  const handCount = useUI((s) => s.handCount);
  const recording = useUI((s) => s.recording);
  const notice = useUI((s) => s.notice);
  const sound = useUI((s) => s.sound);
  const setSound = useUI((s) => s.setSound);
  const live = source === "camera";

  return (
    <>
      <div className="topbar">
        <p className="status" aria-live="polite">
          <span className="status-dot" data-active={handCount > 0} aria-hidden="true" />
          <span>
            <strong>{handLabel(handCount, live)}</strong>
            {source && <span className="status-source">{SOURCE_TEXT[source]}</span>}
          </span>
        </p>
        <div className="topbar-actions">
          {recording && (
            <button type="button" className="chip" data-recording onClick={onToggleRecording}>
              <RecordingTime recordedMs={recordedMs} />
            </button>
          )}
          <button
            type="button"
            className="chip chip-icon"
            aria-pressed={sound}
            aria-label="Sound"
            title={sound ? "Turn sound off (A)" : "Turn sound on (A)"}
            onClick={() => setSound(!sound)}
          >
            <SoundIcon on={sound} />
          </button>
          <button type="button" className="chip chip-icon" aria-label="Settings" title="Settings" popoverTarget={PANEL}>
            <SettingsIcon />
          </button>
          <button type="button" className="chip" aria-label={live ? "Stop camera" : "Stop replay"} onClick={onStop}>
            <StopIcon />
            <span className="chip-text">{live ? "Stop camera" : "Stop replay"}</span>
          </button>
        </div>
      </div>

      <SettingsPanel live={live} onToggleRecording={onToggleRecording} onOpenFile={onOpenFile} />

      <nav className="dock" aria-label="Effects">
        {notice && (
          <p className="notice" role="status">
            {notice}
          </p>
        )}
        <EffectPicker />
      </nav>
    </>
  );
}

function SettingsPanel({ live, onToggleRecording, onOpenFile }: Pick<Props, "onToggleRecording" | "onOpenFile"> & { live: boolean }) {
  const effect = useUI((s) => s.effect);
  const recording = useUI((s) => s.recording);
  const sound = useUI((s) => s.sound);
  const setSound = useUI((s) => s.setSound);
  const mirrored = useUI((s) => s.mirrored);
  const toggleMirrored = useUI((s) => s.toggleMirrored);
  const showSkeleton = useUI((s) => s.showSkeleton);
  const toggleSkeleton = useUI((s) => s.toggleSkeleton);
  const fileRef = useRef<HTMLInputElement>(null);

  // A popover: the browser closes it on Escape or a click elsewhere, and returns focus.
  return (
    <div id={PANEL} popover="auto" className="panel" role="dialog" aria-label="Settings">
      <header className="panel-head">
        <EffectIcon effect={effect} />
        <h2>{WORLDS[effect].name}</h2>
      </header>
      <Moves />
      <div className="panel-body">
        <Switch label="Sound" hint="A" on={sound} onToggle={() => setSound(!sound)} />
        <Switch label="Mirror the view" hint="M" on={mirrored} onToggle={toggleMirrored} />
        <Switch label="Show the tracked joints" hint="S" on={showSkeleton} onToggle={toggleSkeleton} />
      </div>
      <div className="panel-foot">
        {live ? (
          <>
            <button type="button" className="button-panel" popoverTarget={PANEL} popoverTargetAction="hide" onClick={onToggleRecording}>
              {recording ? "Finish recording" : "Record hand data"}
            </button>
            <p>Saves how your hands move as a small file you can play back here. No video.</p>
          </>
        ) : (
          <>
            <button type="button" className="button-panel" onClick={() => fileRef.current?.click()}>
              Open a recording
            </button>
            <p>Plays back hand data you recorded here with your camera.</p>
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
      </div>
    </div>
  );
}

function Switch({ label, hint, on, onToggle }: { label: string; hint: string; on: boolean; onToggle: () => void }) {
  return (
    <button type="button" role="switch" aria-checked={on} className="switch" onClick={onToggle}>
      <span>{label}</span>
      <kbd aria-hidden="true">{hint}</kbd>
      <span className="switch-track" aria-hidden="true" />
    </button>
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
