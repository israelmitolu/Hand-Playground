"use client";

import { useCallback, useEffect, useRef, type RefObject } from "react";
import { BASE_PATH } from "@/lib/base";
import { classifyCameraError } from "@/lib/hands/camera";
import { parseRecording, Recorder, RecordingError, type Recording } from "@/lib/hands/recording";
import { runSession, type Session } from "@/lib/hands/session";
import type { HandSource } from "@/lib/hands/source";
import { useUI, type SourceLabel } from "@/lib/store";

const DEMO_URL = `${BASE_PATH}/replays/demo.json`;
/** One big hand, for the homepage. */
const INTRO_URL = `${BASE_PATH}/replays/intro.json`;
/** Reduced motion: the homepage holds this moment (ms), an open hand. */
const INTRO_STILL = 2000;

/** Starts and stops sessions (camera or replay) and the recorder. UI calls these; nothing per-frame. */
export function useSessionController(videoRef: RefObject<HTMLVideoElement | null>) {
  const sessionRef = useRef<Session | null>(null);
  /** The source of a session that is still starting. */
  const startingRef = useRef<HandSource | null>(null);
  const recorderRef = useRef<Recorder | null>(null);
  const generation = useRef(0);

  const stop = useCallback(() => {
    generation.current++;
    recorderRef.current = null;
    sessionRef.current?.stop();
    sessionRef.current = null;
    startingRef.current?.stop();
    startingRef.current = null;
    const ui = useUI.getState();
    ui.setRecording(false);
    ui.setHandCount(0);
    ui.setSource(null);
    ui.setBackdrop(false);
    ui.setCameraOn(false);
    ui.setTrackerPercent(0);
    ui.setStatus("idle");
  }, []);

  const begin = useCallback(
    async (label: Exclude<SourceLabel, null>, make: () => Promise<HandSource>, backdrop = false) => {
      stop();
      const gen = generation.current;
      const ui = useUI.getState();
      ui.setNotice(null);
      ui.setSource(label);
      ui.setBackdrop(backdrop);
      // A backdrop plays behind whatever the intro shows, errors included; anything else starts fresh.
      ui.setStatus("starting", backdrop ? undefined : null);
      try {
        const source = await make();
        if (gen !== generation.current) return;
        startingRef.current = source;
        const session = await runSession(source, {
          onRaw: (f) => recorderRef.current?.push(f),
          onSummary: (s) => useUI.getState().setHandCount(s.count),
        });
        // A newer start or a stop happened while this one was loading.
        if (gen !== generation.current) return session.stop();
        startingRef.current = null;
        sessionRef.current = session;
        ui.setStatus("running");
      } catch (err) {
        if (gen !== generation.current) return;
        startingRef.current = null;
        console.error(err);
        ui.setSource(null);
        ui.setBackdrop(false);
        if (backdrop) throw err; // the caller decides; the visitor didn't ask for it
        ui.setStatus("error", classifyCameraError(err));
      }
    },
    [stop],
  );

  const startCamera = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    return begin("camera", async () => {
      // Imported on demand so the tracker is not in the first page load.
      const { LiveSource } = await import("@/lib/hands/live");
      const ui = useUI.getState();
      return new LiveSource(video, { onCamera: () => ui.setCameraOn(true), onProgress: ui.setTrackerPercent });
    });
  }, [begin, videoRef]);

  const startReplay = useCallback(
    (rec?: Recording, startAt = 0, holdAt?: number, backdrop = false) =>
      // Label by what the data is, not where it came from: a synthetic file is still synthetic.
      begin(
        rec && rec.source === "recorded" ? "file" : "synthetic",
        async () => {
          const { ReplaySource } = await import("@/lib/hands/replay");
          const data = rec ?? parseRecording(await (await fetch(backdrop ? INTRO_URL : DEMO_URL)).json());
          return new ReplaySource(data, { startAt, holdAt });
        },
        backdrop,
      ),
    [begin],
  );

  /** The hand on the homepage, frozen if `still`. If it fails, the page simply has no picture. */
  const startBackdrop = useCallback(
    (still = false) => startReplay(undefined, still ? INTRO_STILL : 0, still ? INTRO_STILL : undefined, true),
    [startReplay],
  );

  /** "Try it without a camera". */
  const showDemo = useCallback(() => startReplay(), [startReplay]);

  /** Reads a recording the user picked. The file never leaves the browser. */
  const openFile = useCallback(
    async (file: File) => {
      try {
        const rec = parseRecording(JSON.parse(await file.text()));
        await startReplay(rec);
      } catch (err) {
        if (err instanceof RecordingError) console.warn("[recording]", err.detail);
        const why = err instanceof RecordingError ? err.message : "That file isn’t valid JSON.";
        useUI.getState().setNotice(why);
      }
    },
    [startReplay],
  );

  const toggleRecording = useCallback(() => {
    const ui = useUI.getState();
    if (!recorderRef.current) {
      recorderRef.current = new Recorder();
      ui.setNotice(null);
      ui.setRecording(true);
      return;
    }
    const rec = recorderRef.current.finish();
    recorderRef.current = null;
    ui.setRecording(false);
    if (!rec) return ui.setNotice("Nothing was recorded.");
    downloadJson(rec, `hand-recording-${stamp()}.json`);
    ui.setNotice(`Saved ${(rec.frames.at(-1)!.t / 1000).toFixed(1)} s of hand data to your downloads.`);
  }, []);

  const recordedMs = useCallback(() => recorderRef.current?.durationMs ?? 0, []);

  useEffect(() => () => sessionRef.current?.stop(), []);

  return { startCamera, startReplay, startBackdrop, showDemo, openFile, stop, toggleRecording, recordedMs };
}

function downloadJson(data: unknown, name: string) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(data)], { type: "application/json" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function stamp() {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}
