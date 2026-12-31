"use client";

import { useEffect, useRef } from "react";
import { drawHand, type HandColors } from "@/lib/hands/drawHand";
import { frameVersion, readFrame } from "@/lib/hands/latest";
import { fitTransform, toBox } from "@/lib/hands/mapping";
import { mixHex, WORLDS } from "@/lib/effects";
import { useUI, type Effect } from "@/lib/store";

/** A dark hand edged in the effect's bright colour. */
function handColors(effect: Effect): HandColors {
  const { ground, disc } = WORLDS[effect];
  return { line: ground, fill: mixHex(disc, ground, 0.16) };
}

/**
 * With no camera picture (the demo, a recording, or the picture switched off)
 * the hands are drawn, under the effects.
 */
export function HandOverlay() {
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
      const { mirrored, effect } = useUI.getState();
      const key = `${frameVersion()} ${mirrored} ${effect}`;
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
      const colors = handColors(effect);
      const frame = readFrame();
      const fit = fitTransform(frame.width, frame.height, w, h, mirrored);
      for (const hand of frame.hands) {
        const pts = hand.landmarks.map((p) => ({ ...toBox(p.x, p.y, fit), z: p.z * fit.srcW * fit.scale }));
        drawHand(ctx, pts, colors);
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
