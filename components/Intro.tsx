"use client";

import { useEffect } from "react";
import type { CameraErrorKind } from "@/lib/hands/camera";
import { WORLDS } from "@/lib/effects";
import { useUI } from "@/lib/store";
import { EffectPicker } from "./EffectPicker";

interface ErrorCopy {
  title: string;
  body: string;
  /** Whether trying again can work without leaving the page. */
  retry: boolean;
}

const ERRORS: Record<CameraErrorKind, ErrorCopy> = {
  denied: {
    title: "The camera is blocked.",
    body: "Your browser is blocking the camera for this site. Open the site settings from the address bar (the camera or lock icon), allow the camera, then try again.",
    retry: true,
  },
  "not-found": {
    title: "No camera found.",
    body: "Connect a webcam, or check it isn’t switched off in your system settings, then try again.",
    retry: true,
  },
  "in-use": {
    title: "The camera is busy.",
    body: "Another app, perhaps a video call, is using it. Close that app, then try again.",
    retry: true,
  },
  insecure: {
    title: "This page needs a secure connection.",
    body: "Browsers only open cameras on https:// pages. Open the https address of this page instead.",
    retry: false,
  },
  unsupported: {
    title: "This browser can’t open a camera.",
    body: "Try a recent version of Chrome, Edge, Firefox or Safari.",
    retry: false,
  },
  tracker: {
    title: "Hand tracking didn’t load.",
    body: "The tracking model couldn’t be loaded. Check your connection, then try again.",
    retry: true,
  },
  unknown: {
    title: "The camera didn’t start.",
    body: "Something went wrong opening it. Try again, and if it keeps failing, reload the page.",
    retry: true,
  },
};

interface Props {
  onStartCamera: () => void;
  onWatchDemo: () => void;
  onCancel: () => void;
}

export function Intro({ onStartCamera, onWatchDemo, onCancel }: Props) {
  const status = useUI((s) => s.status);
  const source = useUI((s) => s.source);
  const errorKind = useUI((s) => s.errorKind);
  const backdrop = useUI((s) => s.backdrop);
  const effect = useUI((s) => s.effect);
  const setError = useUI((s) => s.setError);
  useKnownPermission();

  if (status === "starting" && source === "camera") {
    return (
      <section className="intro" aria-labelledby="intro-title">
        <div aria-live="polite">
          <h1 id="intro-title" className="intro-title-small">
            Waiting for the camera…
          </h1>
          <p>If your browser asks, choose Allow. The video stays in this tab: it isn’t uploaded or saved.</p>
        </div>
        <div className="intro-actions">
          <button type="button" className="button-text" onClick={onCancel}>
            Cancel
          </button>
        </div>
      </section>
    );
  }

  if (errorKind) {
    const e = ERRORS[errorKind];
    return (
      <section className="intro" aria-labelledby="intro-title" data-error={errorKind}>
        <h1 id="intro-title" className="intro-title-small" role="alert">
          {e.title}
        </h1>
        <p>{e.body}</p>
        <div className="intro-actions">
          {e.retry && (
            <button type="button" className="button-primary" onClick={onStartCamera}>
              Try again
            </button>
          )}
          <button type="button" className={e.retry ? "button-text" : "button-primary"} onClick={() => setError(null)}>
            Play without a camera
          </button>
        </div>
      </section>
    );
  }

  // While the homepage's hand loads, the buttons stay live: pressing one replaces it.
  const starting = status === "starting" && !backdrop;
  return (
    <section className="intro intro-home" aria-labelledby="intro-title">
      <div className="intro-say">
        <p className="intro-lead">{WORLDS[effect].play}</p>
        <p className="intro-aside">
          <span className="intro-privacy">With the camera on, your hand does it. No video is uploaded or saved.</span>
          {/* Shown by the styles after a press that came too early (lib/early.ts). */}
          <span className="intro-early" role="status">
            Still loading. If it doesn’t start by itself, reload the page.
          </span>
        </p>
      </div>
      <EffectPicker />
      <div className="intro-actions">
        <button type="button" className="button-primary" onClick={onStartCamera} disabled={starting} data-early="camera">
          Start camera
        </button>
        <button type="button" className="button-text" onClick={onWatchDemo} disabled={starting} data-early="demo">
          {starting ? "Loading the demo…" : "Watch a demo"}
        </button>
      </div>
    </section>
  );
}

/**
 * If the browser already knows the camera is blocked for this site, show that
 * state up front instead of a Start button that can only fail; and clear it if
 * the visitor unblocks the camera in site settings while the page is open.
 */
function useKnownPermission() {
  useEffect(() => {
    let status: PermissionStatus | null = null;
    let cancelled = false;
    const apply = () => {
      const ui = useUI.getState();
      // Only while the intro is showing (idle, an error, or its hand playing).
      if (!status || (ui.status !== "idle" && ui.status !== "error" && !ui.backdrop)) return;
      if (status.state === "denied") ui.setError("denied");
      else if (ui.errorKind === "denied") ui.setError(null);
    };
    // Firefox and older Safari reject "camera" as a permission name; then we just find out on Start.
    navigator.permissions
      ?.query({ name: "camera" as PermissionName })
      .then((s) => {
        if (cancelled) return;
        status = s;
        apply();
        s.addEventListener("change", apply);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
      status?.removeEventListener("change", apply);
    };
  }, []);
}
