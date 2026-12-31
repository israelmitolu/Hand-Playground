"use client";

import { useCallback, useEffect, useRef, type RefObject } from "react";
import { BASE_PATH } from "@/lib/base";
import { classifyCameraError, type CameraError, type Facing } from "@/lib/hands/camera";
import type { LiveSource } from "@/lib/hands/live";
import { parseRecording, Recorder, RecordingError, type Recording } from "@/lib/hands/recording";
import { runSession, type Session } from "@/lib/hands/session";
import type { ReplaySource } from "@/lib/hands/replay";
import type { HandSource } from "@/lib/hands/source";
import { useUI, type Effect, type SourceLabel } from "@/lib/store";

const DEMO_URL = `${BASE_PATH}/replays/demo.json`;
/** One hand with a wand, for Spells: its moves are its own, so it needs a clip of its own. */
const SPELLS_URL = `${BASE_PATH}/replays/spells.json`;
const clipUrl = (effect: Effect) => (effect === "spells" ? SPELLS_URL : DEMO_URL);
const loadClip = async (url: string) => parseRecording(await (await fetch(url)).json());

/** Which camera to open next time. */
const CAMERA_KEY = "hand-playground-camera";

/** Starts and stops sessions (camera or replay) and the recorder. UI calls these; nothing per-frame. */
export function useSessionController(videoRef: RefObject<HTMLVideoElement | null>, stageRef: RefObject<HTMLElement | null>) {
  const sessionRef = useRef<Session | null>(null);
  /** The source of a session that is still starting. */
  const startingRef = useRef<HandSource | null>(null);
  const recorderRef = useRef<Recorder | null>(null);
  const liveRef = useRef<LiveSource | null>(null);
  /** A replay of one of our own clips, and which one. */
  const clipRef = useRef<{ source: ReplaySource; url: string } | null>(null);
  const generation = useRef(0);

  const stop = useCallback(() => {
    generation.current++;
    recorderRef.current = null;
    liveRef.current = null;
    clipRef.current = null;
    sessionRef.current?.stop();
    sessionRef.current = null;
    startingRef.current?.stop();
    startingRef.current = null;
    const ui = useUI.getState();
    ui.setRecording(false);
    ui.setHandCount(0);
    ui.setSource(null);
    ui.setBackdrop(false);
    ui.setTrackerReady(false);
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
      // The homepage's hand plays behind whatever the intro shows, errors included; anything else starts fresh.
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

  /** A session that was running can't go on. */
  const fail = useCallback(
    (err: CameraError) => {
      console.error(err);
      stop();
      useUI.getState().setStatus("error", classifyCameraError(err));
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
      const facing: Facing = localStorage.getItem(CAMERA_KEY) === "back" ? "back" : "front";
      const source: LiveSource = new LiveSource(
        video,
        {
          onCamera: (c) => ui.setCamera(c.facing, c.canSwitch),
          onProgress: ui.setTrackerPercent,
          onReady: () => ui.setTrackerReady(true),
          onFail: (err) => liveRef.current === source && fail(err),
        },
        { facing },
      );
      return (liveRef.current = source);
    });
  }, [begin, fail, videoRef]);

  const switchCamera = useCallback(async () => {
    const source = liveRef.current;
    if (!source) return;
    const ui = useUI.getState();
    ui.setNotice(null);
    try {
      const switched = await source.switchCamera();
      if (liveRef.current !== source) return;
      if (switched) localStorage.setItem(CAMERA_KEY, useUI.getState().facing);
      else ui.setNotice("The other camera didn’t open, so this one stays on.");
    } catch (err) {
      if (liveRef.current === source) fail(err as CameraError);
    }
  }, [fail]);

  const startReplay = useCallback(
    (rec?: Recording, startAt = 0, holdAt?: number) =>
      // Label by what the data is, not where it came from: a synthetic file is still synthetic.
      begin(
        rec && rec.source === "recorded" ? "file" : "synthetic",
        async () => {
          const { ReplaySource } = await import("@/lib/hands/replay");
          if (rec) return new ReplaySource(rec, { startAt, holdAt });
          const url = clipUrl(useUI.getState().effect);
          const source = new ReplaySource(await loadClip(url), { startAt, holdAt });
          clipRef.current = { source, url };
          return source;
        },
      ),
    [begin],
  );

  // Changing to or from Spells changes the clip, if one of ours is playing.
  useEffect(
    () =>
      useUI.subscribe(({ effect }, prev) => {
        const clip = clipRef.current;
        if (effect === prev.effect || !clip) return;
        const url = clipUrl(effect);
        if (url === clip.url) return;
        clip.url = url;
        loadClip(url).then(
          (rec) => clipRef.current === clip && clip.url === url && clip.source.setClip(rec),
          (err: unknown) => console.warn("[replay]", err), // the old clip plays on
        );
      }),
    [],
  );

  /** The mouse as a hand, on the homepage. `still`: it doesn't play by itself. */
  const startPointer = useCallback(
    async (still = false) => {
      const target = stageRef.current;
      if (!target) return;
      const area = () => {
        const { clientWidth: width, clientHeight: height } = target;
        return { width, height, floor: target.querySelector<HTMLElement>(".intro")?.offsetTop ?? height };
      };
      const options = {
        area,
        still,
        target,
        mirrored: () => useUI.getState().mirrored,
        wand: () => useUI.getState().effect === "spells",
        ignore: ".intro",
      };
      // Imported inside, so that a camera started meanwhile wins: begin() drops whatever a newer start overtook.
      await begin("pointer", async () => new (await import("@/lib/hands/pointer")).PointerSource(options), true);
    },
    [begin, stageRef],
  );

  /** "Watch a demo". */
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

  return { startCamera, switchCamera, startReplay, startPointer, showDemo, openFile, stop, toggleRecording, recordedMs };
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
