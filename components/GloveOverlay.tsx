"use client";

import { useEffect, useRef } from "react";
import { drawGlove, type GloveColors } from "@/lib/glove/draw";
import { frameVersion, readFrame } from "@/lib/hands/latest";
import { stageFit, toBox } from "@/lib/hands/mapping";
import { useUI } from "@/lib/store";

const COLORS: GloveColors = {
  line: "#071a2c",
  shade: "#5d9cc4",
  light: "#e8eef0",
  cuff: "#cfc85b",
  cuffShade: "#8f8a35",
};

/**
 * Replays have no camera picture, so the hands are drawn as gloves under the
 * effects: on the homepage, in the demo and for recordings.
 */
export function GloveOverlay() {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    let raf = 0;
    let drawn = "";
    let resized = true;
    const ro = new ResizeObserver(() => (resized = true));
    ro.observe(canvas);

    const draw = () => {
      raf = requestAnimationFrame(draw);
      const { mirrored, backdrop } = useUI.getState();
      const key = `${frameVersion()} ${mirrored} ${backdrop}`;
      if (!resized && key === drawn) return;
      drawn = key;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = canvas.clientWidth;
      const h = canvas.clientHeight;
      if (resized) {
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
        resized = false;
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      const frame = readFrame();
      const fit = stageFit(frame.width, frame.height, w, h, mirrored, backdrop);
      for (const hand of frame.hands) {
        const pts = hand.landmarks.map((p) => ({ ...toBox(p.x, p.y, fit), z: p.z * fit.srcW * fit.scale }));
        drawGlove(ctx, pts, COLORS);
      }
    };
    raf = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, []);

  return <canvas ref={canvasRef} className="overlay" aria-hidden="true" />;
}
