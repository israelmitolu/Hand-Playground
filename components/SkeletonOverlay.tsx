"use client";

import { useEffect, useRef, type RefObject } from "react";
import { frameVersion, readFrame } from "@/lib/hands/latest";
import { coverTransform, toBox } from "@/lib/hands/mapping";
import { BONES, FINGERTIPS } from "@/lib/hands/skeleton";
import { useUI } from "@/lib/store";

const COLORS = { Left: "#E8EEF0", Right: "#8EC1DE" } as const;
const TIPS = new Set<number>(FINGERTIPS);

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
    let sizeDirty = true;
    const ro = new ResizeObserver(() => (sizeDirty = true));
    ro.observe(canvas);

    const draw = () => {
      raf = requestAnimationFrame(draw);
      const visible = useUI.getState().showSkeleton;
      const v = frameVersion();
      if (!sizeDirty && v === drawnVersion && visible === drawnVisible) return;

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
      if (!visible) return;

      const frame = readFrame();
      const video = videoRef.current;
      const srcW = frame.width || video?.videoWidth || 0;
      const srcH = frame.height || video?.videoHeight || 0;
      const t = coverTransform(srcW, srcH, w, h);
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
