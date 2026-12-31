"use client";

import { useEffect, type RefObject } from "react";
import { Dwell } from "@/lib/dwell";
import { readFrame } from "@/lib/hands/latest";
import { fitTransform, toBox } from "@/lib/hands/mapping";
import { LM } from "@/lib/hands/skeleton";
import { useUI, type Effect } from "@/lib/store";

/** Room round each button that still counts as on it, px. */
const PAD = 10;

/**
 * Lets a fingertip pick an effect by resting on its button, which fills up
 * meanwhile. Only where the buttons are at the top (globals.css): a hand low
 * in the picture is mostly out of it, and is often just resting.
 */
export function useDwellPicker(ref: RefObject<HTMLElement | null>, enabled: boolean) {
  useEffect(() => {
    const dock = ref.current;
    if (!dock || !enabled) return;
    const dwell = new Dwell<HTMLButtonElement>();
    let lit: HTMLButtonElement | null = null;
    let last = performance.now();
    let raf = 0;
    const under = (): HTMLButtonElement | null => {
      const box = dock.getBoundingClientRect();
      const [w, h] = [window.innerWidth, window.innerHeight];
      if (box.bottom > h / 2) return null;
      const frame = readFrame();
      const fit = fitTransform(frame.width, frame.height, w, h, useUI.getState().mirrored);
      for (const hand of frame.hands) {
        const tip = hand.landmarks[LM.INDEX_TIP];
        if (!tip || hand.gesture === "fist" || hand.gesture === "pinch") continue;
        const { x, y } = toBox(tip.x, tip.y, fit);
        if (y > box.bottom + PAD || x < box.left - PAD || x > box.right + PAD) continue;
        for (const b of dock.querySelectorAll<HTMLButtonElement>("button[data-effect]")) {
          const r = b.getBoundingClientRect();
          if (x >= r.left - 2 && x <= r.right + 2) return b;
        }
      }
      return null;
    };
    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      const on = under();
      const picked = dwell.update(on, Math.min(0.1, (now - last) / 1000));
      last = now;
      if (lit && lit !== on) lit.style.removeProperty("--dwell");
      lit = on;
      // The one in use has nothing to fill up for.
      if (on && on.getAttribute("aria-pressed") !== "true") on.style.setProperty("--dwell", dwell.progress.toFixed(3));
      if (picked) {
        picked.style.removeProperty("--dwell");
        useUI.getState().setEffect(picked.dataset.effect as Effect);
      }
    };
    raf = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(raf);
      lit?.style.removeProperty("--dwell");
    };
  }, [ref, enabled]);
}
