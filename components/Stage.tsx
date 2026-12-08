"use client";

import { useEffect, useRef } from "react";
import { useUI } from "@/lib/store";
import { Controls } from "./Controls";
import { CyanotypeFilter } from "./CyanotypeFilter";
import { Intro } from "./Intro";
import { PerfHud } from "./PerfHud";
import { SkeletonOverlay } from "./SkeletonOverlay";
import { useDebugFlag } from "./useDebugFlag";
import { useSessionController } from "./useSessionController";

export function Stage() {
  const videoRef = useRef<HTMLVideoElement>(null);
  const status = useUI((s) => s.status);
  const source = useUI((s) => s.source);
  const debug = useDebugFlag();
  const ctl = useSessionController(videoRef);
  const { startReplay } = ctl;

  // ?replay starts the synthetic replay straight away; ?at=<ms> starts it part-way in.
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    if (q.has("replay")) void startReplay(undefined, Number(q.get("at")) || 0);
  }, [startReplay]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.target instanceof HTMLElement && e.target.closest("input, textarea, [contenteditable]")) return;
      if (e.key === "s" || e.key === "S") useUI.getState().toggleSkeleton();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <main className="stage" data-status={status} data-source={source ?? "none"}>
      <CyanotypeFilter />
      <video ref={videoRef} className="feed" playsInline muted aria-hidden="true" />
      <SkeletonOverlay videoRef={videoRef} />
      {status === "running" ? (
        <Controls
          onStop={ctl.stop}
          onToggleRecording={ctl.toggleRecording}
          onOpenFile={ctl.openFile}
          recordedMs={ctl.recordedMs}
        />
      ) : (
        <Intro onStartCamera={ctl.startCamera} onStartReplay={() => ctl.startReplay()} />
      )}
      {debug && <PerfHud />}
    </main>
  );
}
