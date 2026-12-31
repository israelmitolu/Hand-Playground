"use client";

import dynamic from "next/dynamic";
import { useEffect, useRef, type CSSProperties } from "react";
import { takeEarlyClick } from "@/lib/early";
import { INK, PAPER, WORLDS } from "@/lib/effects";
import { preloadTracker } from "@/lib/hands/trackerFiles";
import { TIER_ORDER, type Tier } from "@/lib/perf/quality";
import { pauseAudio, startAudio } from "@/lib/sfx/context";
import { EFFECTS, useUI, type Effect } from "@/lib/store";
import { Controls } from "./Controls";
import { Duotone } from "./Duotone";
import { EffectIcon } from "./icons";
import { HandOverlay } from "./HandOverlay";
import { Intro } from "./Intro";
import { PerfHud } from "./PerfHud";
import { Poster } from "./Poster";
import { SkeletonOverlay } from "./SkeletonOverlay";
import { Title } from "./Title";
import { useDebugFlag } from "./useDebugFlag";
import { useSessionController } from "./useSessionController";
import { useVideoFit } from "./useVideoFit";

// three.js and R3F load only once a session is running, keeping them out of the first page load.
const ParticleScene = dynamic(() => import("./scene/ParticleScene"), { ssr: false });

const SOUND_KEY = "hand-playground-sound";
const PICTURE_KEY = "hand-playground-picture";

export function Stage() {
  const videoRef = useRef<HTMLVideoElement>(null);
  const stageRef = useRef<HTMLElement>(null);
  useVideoFit(videoRef, stageRef);
  const status = useUI((s) => s.status);
  const source = useUI((s) => s.source);
  const mirrored = useUI((s) => s.mirrored);
  const effect = useUI((s) => s.effect);
  const world = WORLDS[effect];
  const debug = useDebugFlag();
  const ctl = useSessionController(videoRef, stageRef);
  const { startCamera, startReplay, startPointer, showDemo, switchCamera } = ctl;
  const showPicture = useUI((s) => s.showPicture);
  const backdrop = useUI((s) => s.backdrop);
  const errorKind = useUI((s) => s.errorKind);
  const urlReplay = useRef(false);
  const pointerFailed = useRef(false);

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
  // the mouse is a hand. If it can't start, the page is simply still.
  useEffect(() => {
    if (urlReplay.current || pointerFailed.current) return;
    if (status !== "idle" && status !== "error") return;
    startPointer(window.matchMedia("(prefers-reduced-motion: reduce)").matches).catch(() => (pointerFailed.current = true));
  }, [status, startPointer]);

  // A button pressed while this code was still loading. After the effect above,
  // whose hand it replaces, as a press would.
  useEffect(() => {
    const pressed = takeEarlyClick();
    if (pressed === "camera") void startCamera();
    if (pressed === "demo") void showDemo();
  }, [startCamera, showDemo]);

  // Hand tracking is most of the wait after "Start camera", so it starts
  // downloading once the page itself is done and the browser has nothing better to do.
  useEffect(() => {
    let idle = 0;
    const whenIdle = () => {
      // Safari has no requestIdleCallback.
      if ("requestIdleCallback" in window) idle = window.requestIdleCallback(() => void preloadTracker(), { timeout: 3000 });
      else void preloadTracker();
    };
    if (document.readyState === "complete") whenIdle();
    else window.addEventListener("load", whenIdle, { once: true });
    return () => {
      window.removeEventListener("load", whenIdle);
      if (idle) window.cancelIdleCallback(idle);
    };
  }, []);

  useEffect(() => {
    if (localStorage.getItem(PICTURE_KEY) === "off") useUI.getState().setShowPicture(false);
    return useUI.subscribe((s, prev) => {
      if (s.showPicture !== prev.showPicture) localStorage.setItem(PICTURE_KEY, s.showPicture ? "on" : "off");
    });
  }, []);

  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const apply = () => useUI.getState().setReducedMotion(mq.matches);
    apply();
    mq.addEventListener("change", apply);
    return () => mq.removeEventListener("change", apply);
  }, []);

  // Sound may only start from a click or key press; any of them will do. It
  // stops with the tab hidden, where the visuals that steer it stop too.
  useEffect(() => {
    if (localStorage.getItem(SOUND_KEY) === "on") useUI.getState().setSound(true);
    const wake = () => {
      if (useUI.getState().sound && !document.hidden) startAudio();
    };
    const onVisibility = () => (document.hidden ? pauseAudio() : wake());
    const unsubscribe = useUI.subscribe((s, prev) => {
      if (s.sound === prev.sound) return;
      localStorage.setItem(SOUND_KEY, s.sound ? "on" : "off");
      if (s.sound) wake();
      else pauseAudio();
    });
    window.addEventListener("click", wake);
    window.addEventListener("keydown", wake);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      unsubscribe();
      window.removeEventListener("click", wake);
      window.removeEventListener("keydown", wake);
      document.removeEventListener("visibilitychange", onVisibility);
      pauseAudio();
    };
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.target instanceof HTMLElement && e.target.closest("input, textarea, [contenteditable]")) return;
      if (e.key === "s" || e.key === "S") useUI.getState().toggleSkeleton();
      if (e.key === "m" || e.key === "M") useUI.getState().toggleMirrored();
      if (e.key === "a" || e.key === "A") useUI.getState().setSound(!useUI.getState().sound);
      if (useUI.getState().source === "camera") {
        if (e.key === "c" || e.key === "C") void switchCamera();
        if (e.key === "v" || e.key === "V") useUI.getState().setShowPicture(!useUI.getState().showPicture);
      }
      const effect = EFFECTS[Number(e.key) - 1];
      if (effect) useUI.getState().setEffect(effect);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [switchCamera]);

  const playing = status === "running" && !backdrop;
  const picture = playing && source === "camera" && showPicture;
  const colors = {
    "--ink": INK,
    "--paper": PAPER,
    "--ground": world.ground,
    "--disc": world.disc,
  } as CSSProperties;

  return (
    <main
      ref={stageRef}
      className="stage"
      style={colors}
      data-view={playing ? "play" : "poster"}
      data-status={status}
      data-source={source ?? "none"}
      data-mirrored={mirrored}
      data-backdrop={backdrop}
    >
      <Duotone />
      {!playing && <Title shown={!(errorKind || (status === "starting" && source === "camera"))} />}
      {playing && source !== "camera" && <Poster />}
      {status === "starting" && source === "camera" && (
        <div className="poster-icon">
          <EffectIcon effect={effect} />
        </div>
      )}
      <video ref={videoRef} className="feed" playsInline muted aria-hidden="true" />
      {/* Covered rather than hidden: browsers may stop delivering frames of a video that isn't drawn. */}
      {playing && source === "camera" && !picture && (
        <div className="curtain">
          <Poster />
        </div>
      )}
      {playing && !picture && <HandOverlay />}
      {status === "running" && <ParticleScene />}
      <SkeletonOverlay videoRef={videoRef} />
      {playing ? (
        <Controls
          onStop={ctl.stop}
          onSwitchCamera={switchCamera}
          onToggleRecording={ctl.toggleRecording}
          onOpenFile={ctl.openFile}
          recordedMs={ctl.recordedMs}
        />
      ) : (
        <Intro onStartCamera={ctl.startCamera} onWatchDemo={ctl.showDemo} onCancel={ctl.stop} />
      )}
      {debug && <PerfHud />}
    </main>
  );
}
