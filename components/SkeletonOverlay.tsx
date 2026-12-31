"use client";

import { useEffect, useRef, type RefObject } from "react";
import { frameVersion, readFrame } from "@/lib/hands/latest";
import { stageFit, toBox } from "@/lib/hands/mapping";
import { BONES, FINGERTIPS, LM } from "@/lib/hands/skeleton";
import type { Gesture } from "@/lib/hands/types";
import { INK, WORLDS } from "@/lib/effects";
import { useUI } from "@/lib/store";

const COLORS = { Left: "#ffffff", Right: "#c9d4ff" } as const;
const TIPS = new Set<number>(FINGERTIPS);
const GESTURE_TEXT: Record<Gesture, string> = { none: "", pinch: "Pinch", fist: "Fist", open: "Open palm", point: "Point" };

/** 2D canvas skeleton drawn in the same cover-fit space as the video. */
export function SkeletonOverlay({ videoRef }: { videoRef: RefObject<HTMLVideoElement | null> }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;

    let raf = 0;
    let drawnVersion = -1;
    let drawnVisible = false;
    let drawnMirrored = false;
    let drawnBackdrop = false;
    let sizeDirty = true;
    const fontFamily = getComputedStyle(canvas).fontFamily;
    const ro = new ResizeObserver(() => (sizeDirty = true));
    ro.observe(canvas);

    const draw = () => {
      raf = requestAnimationFrame(draw);
      const { showSkeleton: visible, mirrored, backdrop, effect } = useUI.getState();
      const active = WORLDS[effect].ground;
      const v = frameVersion();
      if (!sizeDirty && v === drawnVersion && visible === drawnVisible && mirrored === drawnMirrored && backdrop === drawnBackdrop) return;

      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = canvas.clientWidth;
      const h = canvas.clientHeight;
      if (sizeDirty) {
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
        sizeDirty = false;
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      drawnVersion = v;
      drawnVisible = visible;
      drawnMirrored = mirrored;
      drawnBackdrop = backdrop;
      if (!visible) return;

      const frame = readFrame();
      const video = videoRef.current;
      const srcW = frame.width || video?.videoWidth || 0;
      const srcH = frame.height || video?.videoHeight || 0;
      const t = stageFit(srcW, srcH, w, h, mirrored, backdrop);
      // Joint size follows apparent hand size so far hands don't get fat dots.
      const unit = Math.max(1, Math.min(w, h) / 400);

      for (const hand of frame.hands) {
        const pts = hand.landmarks.map((p) => toBox(p.x, p.y, t));
        ctx.strokeStyle = COLORS[hand.handedness];
        ctx.fillStyle = COLORS[hand.handedness];
        ctx.lineWidth = 1.5 * unit;
        ctx.lineCap = "round";
        ctx.globalAlpha = 0.85;
        ctx.beginPath();
        for (const [a, b] of BONES) {
          const pa = pts[a];
          const pb = pts[b];
          if (!pa || !pb) continue;
          ctx.moveTo(pa.x, pa.y);
          ctx.lineTo(pb.x, pb.y);
        }
        ctx.stroke();
        ctx.globalAlpha = 1;
        pts.forEach((p, i) => {
          ctx.beginPath();
          ctx.arc(p.x, p.y, (TIPS.has(i) ? 4 : 2.25) * unit, 0, Math.PI * 2);
          ctx.fill();
        });

        // Gesture marks: where the gesture acts, plus a label under the wrist.
        const wrist = pts[LM.WRIST];
        if (hand.gesture === "none" || !wrist) continue;
        ctx.strokeStyle = active;
        ctx.fillStyle = active;
        ctx.lineWidth = 2 * unit;
        const at = gestureAnchor(hand.gesture, pts);
        if (at) {
          ctx.beginPath();
          ctx.arc(at.x, at.y, (hand.gesture === "pinch" ? 12 : 22) * unit, 0, Math.PI * 2);
          ctx.stroke();
        }
        ctx.font = `600 ${Math.round(Math.min(10 * unit, 20))}px ${fontFamily}`;
        ctx.textAlign = "center";
        ctx.textBaseline = "top";
        ctx.lineWidth = 4 * unit;
        ctx.lineJoin = "round";
        ctx.strokeStyle = INK;
        ctx.strokeText(GESTURE_TEXT[hand.gesture], wrist.x, wrist.y + 14 * unit);
        ctx.fillText(GESTURE_TEXT[hand.gesture], wrist.x, wrist.y + 14 * unit);
      }
    };
    raf = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, [videoRef]);

  return <canvas ref={canvasRef} className="overlay" aria-hidden="true" />;
}

type P = { x: number; y: number };
const mid = (...ps: Array<P | undefined>): P | null => {
  const ok = ps.filter((p): p is P => !!p);
  if (ok.length === 0) return null;
  return { x: ok.reduce((a, p) => a + p.x, 0) / ok.length, y: ok.reduce((a, p) => a + p.y, 0) / ok.length };
};

/** Pointing acts at the index fingertip. Pinch acts between thumb and index tips; fist and open palm at the palm centre. */
function gestureAnchor(g: Gesture, pts: P[]): P | null {
  if (g === "pinch") return mid(pts[LM.THUMB_TIP], pts[LM.INDEX_TIP]);
  if (g === "point") return pts[LM.INDEX_TIP] ?? null;
  return mid(pts[LM.WRIST], pts[LM.INDEX_MCP], pts[LM.PINKY_MCP]);
}
