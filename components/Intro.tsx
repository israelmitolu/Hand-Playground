"use client";

import { useEffect } from "react";
import type { CameraErrorKind } from "@/lib/hands/camera";
import { useUI, type Effect } from "@/lib/store";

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

/** What each gesture does, per effect. The third value replaces the line under reduced motion. */
const GUIDES: Record<Effect, Array<[string, string, string?]>> = {
  rasengan: [
    ["Open your hand", "Hold a Rasengan."],
    ["Pinch", "Shrink it to your fingertips."],
    ["Hold a fist, then open", "Charge it, then explode.", "Charge it, then explode (no flash or shake with reduced motion)."],
  ],
  fire: [
    ["Open your hand", "Hold a swirling flame."],
    ["Turn it sideways", "Rest the flame on your palm."],
    ["Pinch", "Shoot fire from your fingertips."],
    ["Hold a fist, then open", "Charge it, then explode.", "Charge it, then explode (no flash or shake with reduced motion)."],
  ],
  bluefire: [
    ["Open your hand", "Hold a swirling blue flame."],
    ["Turn it sideways", "Rest the flame on your palm."],
    ["Pinch", "Shoot blue fire from your fingertips."],
    ["Hold a fist, then open", "Charge it, then explode.", "Charge it, then explode (no flash or shake with reduced motion)."],
  ],
  lightning: [
    ["Spread your fingers", "Lightning jumps between them."],
    ["Open or turn sideways", "Hold a ball of lightning."],
    ["Pinch", "Fire a bolt."],
    ["Hold a fist, then open", "Charge it, then burst.", "Charge it, then burst (no flash or shake with reduced motion)."],
  ],
  light: [
    ["Move", "The light follows your fingertips."],
    ["Pinch", "Focus it to a point."],
    ["Fist", "Gather it in."],
    ["Open your hand", "Let it go.", "Let it go, gently. (Bursts are off with reduced motion.)"],
  ],
};

interface Props {
  onStartCamera: () => void;
  onStartReplay: () => void;
  onCancel: () => void;
}

export function Intro({ onStartCamera, onStartReplay, onCancel }: Props) {
  const status = useUI((s) => s.status);
  const source = useUI((s) => s.source);
  const errorKind = useUI((s) => s.errorKind);
  const reducedMotion = useUI((s) => s.reducedMotion);
  const backdrop = useUI((s) => s.backdrop);
  const effect = useUI((s) => s.effect);
  useKnownPermission();

  if (status === "starting" && source === "camera") {
    return (
      <section className="intro" aria-labelledby="intro-title" aria-live="polite">
        <h1 id="intro-title" className="intro-title-small">
          Waiting for the camera…
        </h1>
        <p>If your browser asks, choose Allow. The video stays in this tab: it isn’t uploaded or saved.</p>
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
        <p className="intro-aside">You can still play with a demo pair of hands (simulated, not recorded).</p>
        <div className="intro-actions">
          {e.retry && (
            <button type="button" className="button-primary" onClick={onStartCamera}>
              Try again
            </button>
          )}
          <button type="button" className={e.retry ? "button-text" : "button-primary"} onClick={onStartReplay}>
            Try it without a camera
          </button>
        </div>
      </section>
    );
  }

  // While the backdrop loads, the buttons stay live: pressing one replaces it.
  const starting = status === "starting" && !backdrop;
  return (
    <section className="intro" aria-labelledby="intro-title">
      <h1 id="intro-title" className="wordmark">
        Fistful
      </h1>
      <p className="intro-lead">Catch fire, lightning or a Rasengan in your hand. Squeeze it, then let it go.</p>
      <dl className="gestures" aria-label="Gestures">
        {GUIDES[effect].map(([name, what, calm]) => (
          <div key={name}>
            <dt>{name}</dt>
            <dd>{reducedMotion && calm ? calm : what}</dd>
          </div>
        ))}
      </dl>
      <div className="intro-actions">
        <button type="button" className="button-primary" onClick={onStartCamera} disabled={starting}>
          Start camera
        </button>
        <button type="button" className="button-text" onClick={onStartReplay} disabled={starting}>
          {starting ? "Loading the demo…" : "Try it without a camera"}
        </button>
      </div>
      <p className="intro-aside">It uses your webcam. No video is uploaded or saved. There’s sound, too.</p>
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
      // Only while the intro is showing (idle, an error, or the demo behind it).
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
