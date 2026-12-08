"use client";

import type { CameraErrorKind } from "@/lib/hands/camera";
import { useUI } from "@/lib/store";

// Placeholder wording; slice 4 turns each of these into a designed state.
const ERRORS: Record<CameraErrorKind, string> = {
  denied: "Camera access is blocked for this site. Allow it in your browser’s site settings, then start again.",
  "not-found": "No camera was found. Connect one, then start again.",
  "in-use": "Another app is using your camera. Close it, then start again.",
  insecure: "Camera access needs a secure (https) connection.",
  unsupported: "This browser can’t open a camera.",
  unknown: "The camera didn’t start. Try again.",
};

export function Intro({ onStartCamera, onStartReplay }: { onStartCamera: () => void; onStartReplay: () => void }) {
  const status = useUI((s) => s.status);
  const source = useUI((s) => s.source);
  const errorKind = useUI((s) => s.errorKind);
  const starting = status === "starting";

  return (
    <section className="intro" aria-labelledby="intro-title">
      <h1 id="intro-title">Move light with your hands.</h1>
      <p>Hold a hand up to your camera. Tracking runs in this tab, and no video is uploaded or saved.</p>
      {errorKind && (
        <p className="intro-error" role="alert">
          {ERRORS[errorKind]}
        </p>
      )}
      <div className="intro-actions">
        <button type="button" className="button-primary" onClick={onStartCamera} disabled={starting}>
          {starting && source === "camera" ? "Starting camera…" : "Start camera"}
        </button>
        <button type="button" className="button-text" onClick={onStartReplay} disabled={starting}>
          Try it without a camera
        </button>
      </div>
    </section>
  );
}
