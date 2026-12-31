"use client";

import { useEffect, useRef, useState } from "react";
import { WORLDS } from "@/lib/effects";
import { useUI, type SourceLabel } from "@/lib/store";
import { Coach } from "./Coach";
import { EffectPicker, Moves } from "./EffectPicker";
import { EffectIcon, SettingsIcon, SoundIcon, StopIcon, SwitchCameraIcon } from "./icons";
import { useDwellPicker } from "./useDwellPicker";

const SOURCE_TEXT: Record<Exclude<SourceLabel, null>, string> = {
  camera: "Camera on",
  synthetic: "Animated demo",
  file: "Your recording",
  pointer: "",
};
const PANEL = "settings";

function handLabel(n: number, live: boolean, ready: boolean): string {
  if (live && !ready) return "Loading…";
  if (n === 0) return live ? "Hold up a hand" : "No hands in view";
  return n === 1 ? "1 hand" : `${n} hands`;
}

interface Props {
  onStop: () => void;
  onSwitchCamera: () => void;
  onToggleRecording: () => void;
  onOpenFile: (f: File) => void;
  recordedMs: () => number;
}

/** Everything on screen while playing: status, effects and buttons along the top (effects along the bottom on small screens), the coach along the bottom, settings in a panel. */
export function Controls({ onStop, onSwitchCamera, onToggleRecording, onOpenFile, recordedMs }: Props) {
  const source = useUI((s) => s.source);
  const handCount = useUI((s) => s.handCount);
  const recording = useUI((s) => s.recording);
  const notice = useUI((s) => s.notice);
  const sound = useUI((s) => s.sound);
  const setSound = useUI((s) => s.setSound);
  const ready = useUI((s) => s.trackerReady);
  const canSwitch = useUI((s) => s.canSwitchCamera);
  const live = source === "camera";
  const effect = useUI((s) => s.effect);
  const dockRef = useRef<HTMLElement>(null);
  useDwellPicker(dockRef, live && ready);

  return (
    <>
      <div className="topbar">
        <p className="status" aria-live="polite">
          <span className="status-dot" data-active={handCount > 0} aria-hidden="true" />
          <span>
            <strong>{handLabel(handCount, live, ready)}</strong>
            {source && <span className="status-source">{SOURCE_TEXT[source]}</span>}
          </span>
        </p>
        <div className="topbar-actions">
          {recording && (
            <button type="button" className="chip" data-recording onClick={onToggleRecording}>
              <RecordingTime recordedMs={recordedMs} />
            </button>
          )}
          {live && canSwitch && (
            <button type="button" className="chip chip-icon" aria-label="Switch camera" title="Switch camera (C)" onClick={onSwitchCamera}>
              <SwitchCameraIcon />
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

      <nav ref={dockRef} className="dock" aria-label="Effects">
        <EffectPicker />
      </nav>

      <div className="foot">
        {notice && (
          <p className="notice" role="status">
            {notice}
          </p>
        )}
        {live && !ready && <TrackerProgress />}
        {live && ready && <Coach key={effect} effect={effect} />}
      </div>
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
  const showPicture = useUI((s) => s.showPicture);
  const setShowPicture = useUI((s) => s.setShowPicture);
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
        {live && <Switch label="Show the camera picture" hint="V" on={showPicture} onToggle={() => setShowPicture(!showPicture)} />}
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

/** The camera is on, but nothing can follow the hands yet. */
function TrackerProgress() {
  const percent = useUI((s) => s.trackerPercent);
  return (
    <div className="loading">
      <span>{percent < 100 ? "Loading hand tracking" : "Starting hand tracking"}</span>
      <progress max={100} value={percent} aria-label="Loading hand tracking" />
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
