"use client";

import { useEffect, useRef } from "react";
import { drawGlove, type GloveColors } from "@/lib/glove/draw";
import { frameVersion, readFrame } from "@/lib/hands/latest";
import { stageFit, toBox } from "@/lib/hands/mapping";
import { INK, PAPER, WORLDS } from "@/lib/effects";
import { useUI, type Effect } from "@/lib/store";

/** White cotton, shaded with the effect's own colour. */
function gloveColors(effect: Effect): GloveColors {
  const { ground, tone, shade } = WORLDS[effect];
  return { line: INK, shade, light: PAPER, cuff: ground, cuffShade: tone };
}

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
      const { mirrored, backdrop, effect } = useUI.getState();
      const key = `${frameVersion()} ${mirrored} ${backdrop} ${effect}`;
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
      const colors = gloveColors(effect);
      const frame = readFrame();
      const fit = stageFit(frame.width, frame.height, w, h, mirrored, backdrop);
      for (const hand of frame.hands) {
        const pts = hand.landmarks.map((p) => ({ ...toBox(p.x, p.y, fit), z: p.z * fit.srcW * fit.scale }));
        drawGlove(ctx, pts, colors);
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
