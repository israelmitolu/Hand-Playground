"use client";

import dynamic from "next/dynamic";
import { useEffect, useRef } from "react";
import { EFFECTS, useUI, type Effect } from "@/lib/store";
import { Controls } from "./Controls";
import { CyanotypeFilter } from "./CyanotypeFilter";
import { Intro } from "./Intro";
import { PerfHud } from "./PerfHud";
import { SkeletonOverlay } from "./SkeletonOverlay";
import { useDebugFlag } from "./useDebugFlag";
import { useSessionController } from "./useSessionController";
import { useVideoFit } from "./useVideoFit";

// three.js and R3F load only once a session is running, keeping them out of the first page load.
const ParticleScene = dynamic(() => import("./scene/ParticleScene"), { ssr: false });

export function Stage() {
  const videoRef = useRef<HTMLVideoElement>(null);
  const stageRef = useRef<HTMLElement>(null);
  useVideoFit(videoRef, stageRef);
  const status = useUI((s) => s.status);
  const source = useUI((s) => s.source);
  const debug = useDebugFlag();
  const ctl = useSessionController(videoRef);
  const { startReplay } = ctl;

  // ?replay starts the synthetic replay straight away; ?at=<ms> starts it part-way
  // in; ?hold=<ms> freezes it at that clip time; ?effect=<name> picks the effect.
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const effect = q.get("effect");
    if (EFFECTS.includes(effect as Effect)) useUI.getState().setEffect(effect as Effect);
    const hold = q.get("hold");
    if (q.has("replay")) void startReplay(undefined, Number(q.get("at")) || 0, hold ? Number(hold) : undefined);
  }, [startReplay]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.target instanceof HTMLElement && e.target.closest("input, textarea, [contenteditable]")) return;
      if (e.key === "s" || e.key === "S") useUI.getState().toggleSkeleton();
      const effect = EFFECTS[Number(e.key) - 1];
      if (effect) useUI.getState().setEffect(effect);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <main ref={stageRef} className="stage" data-status={status} data-source={source ?? "none"}>
      <CyanotypeFilter />
      <video ref={videoRef} className="feed" playsInline muted aria-hidden="true" />
      {status === "running" && <ParticleScene />}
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
