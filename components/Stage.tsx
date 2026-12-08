"use client";

import { useCallback, useEffect, useRef } from "react";
import { classifyCameraError } from "@/lib/hands/camera";
import type { LiveSession } from "@/lib/hands/live";
import { useUI } from "@/lib/store";
import { Controls } from "./Controls";
import { CyanotypeFilter } from "./CyanotypeFilter";
import { Intro } from "./Intro";
import { PerfHud } from "./PerfHud";
import { SkeletonOverlay } from "./SkeletonOverlay";
import { useDebugFlag } from "./useDebugFlag";

export function Stage() {
  const videoRef = useRef<HTMLVideoElement>(null);
  const sessionRef = useRef<LiveSession | null>(null);
  const status = useUI((s) => s.status);
  const debug = useDebugFlag();

  const start = useCallback(async () => {
    const video = videoRef.current;
    if (!video || sessionRef.current) return;
    const { setStatus, setHandCount } = useUI.getState();
    setStatus("starting");
    try {
      // Imported on demand so the tracker code is not in the first page load.
      const { startLive } = await import("@/lib/hands/live");
      sessionRef.current = await startLive({ video, onHandCount: setHandCount });
      setStatus("running");
    } catch (err) {
      console.error(err);
      setStatus("error", classifyCameraError(err));
    }
  }, []);

  const stop = useCallback(() => {
    sessionRef.current?.stop();
    sessionRef.current = null;
    const { setStatus, setHandCount } = useUI.getState();
    setHandCount(0);
    setStatus("idle");
  }, []);

  useEffect(() => () => sessionRef.current?.stop(), []);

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
    <main className="stage" data-status={status}>
      <CyanotypeFilter />
      <video ref={videoRef} className="feed" playsInline muted aria-hidden="true" />
      <SkeletonOverlay videoRef={videoRef} />
      {status === "running" ? <Controls onStop={stop} /> : <Intro onStart={start} />}
      {debug && <PerfHud />}
    </main>
  );
}
