"use client";

import dynamic from "next/dynamic";
import { useEffect, useRef } from "react";
import { TIER_ORDER, type Tier } from "@/lib/perf/quality";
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
  const mirrored = useUI((s) => s.mirrored);
  const debug = useDebugFlag();
  const ctl = useSessionController(videoRef);
  const { startReplay, startBackdrop } = ctl;
  const backdrop = useUI((s) => s.backdrop);
  const urlReplay = useRef(false);
  const backdropFailed = useRef(false);

  // ?replay starts the synthetic replay straight away; ?at=<ms> starts it part-way
  // in; ?hold=<ms> freezes it at that clip time; ?effect=<name> picks the effect.
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const effect = q.get("effect");
    if (EFFECTS.includes(effect as Effect)) useUI.getState().setEffect(effect as Effect);
    // ?tier=low|medium|high fixes the quality tier (screenshots, comparisons).
    const tier = q.get("tier");
    if (TIER_ORDER.includes(tier as Tier)) useUI.getState().setTier(tier as Tier, true);
    if (q.get("mirror") === "0" && useUI.getState().mirrored) useUI.getState().toggleMirrored();
    const hold = q.get("hold");
    urlReplay.current = q.has("replay");
    if (q.has("replay")) void startReplay(undefined, Number(q.get("at")) || 0, hold ? Number(hold) : undefined);
  }, [startReplay]);

  // Whenever the intro is up (first visit, after Stop, after a camera error),
  // the demo plays behind it. Not with reduced motion: the intro stays still.
  useEffect(() => {
    if (urlReplay.current || backdropFailed.current) return;
    if (status !== "idle" && status !== "error") return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    startBackdrop().catch(() => (backdropFailed.current = true));
  }, [status, startBackdrop]);

  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const apply = () => useUI.getState().setReducedMotion(mq.matches);
    apply();
    mq.addEventListener("change", apply);
    return () => mq.removeEventListener("change", apply);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.target instanceof HTMLElement && e.target.closest("input, textarea, [contenteditable]")) return;
      if (e.key === "s" || e.key === "S") useUI.getState().toggleSkeleton();
      if (e.key === "m" || e.key === "M") useUI.getState().toggleMirrored();
      const effect = EFFECTS[Number(e.key) - 1];
      if (effect) useUI.getState().setEffect(effect);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <main ref={stageRef} className="stage" data-status={status} data-source={source ?? "none"} data-mirrored={mirrored} data-backdrop={backdrop}>
      <CyanotypeFilter />
      <video ref={videoRef} className="feed" playsInline muted aria-hidden="true" />
      {status === "running" && <ParticleScene />}
      <SkeletonOverlay videoRef={videoRef} />
      {backdrop && <div className="scrim" aria-hidden="true" />}
      {status === "running" && !backdrop ? (
        <Controls
          onStop={ctl.stop}
          onToggleRecording={ctl.toggleRecording}
          onOpenFile={ctl.openFile}
          recordedMs={ctl.recordedMs}
        />
      ) : (
        <Intro onStartCamera={ctl.startCamera} onStartReplay={ctl.showDemo} onCancel={ctl.stop} />
      )}
      {debug && <PerfHud />}
    </main>
  );
}
