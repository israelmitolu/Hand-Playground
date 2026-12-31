"use client";

import { useEffect, useRef } from "react";
import { readFrame, trackerStats } from "@/lib/hands/latest";
import { RateMeter } from "@/lib/perf/fps";
import { sceneStats } from "@/lib/particles/stats";
import { useUI } from "@/lib/store";

declare global {
  interface Window {
    __handPlayground?: { stats: () => Record<string, unknown>; pause: (on?: boolean) => void };
  }
}

/** Debug readout (?debug). Writes text directly so it never re-renders React. */
export function PerfHud() {
  const ref = useRef<HTMLDListElement>(null);

  useEffect(() => {
    const meter = new RateMeter();
    let raf = 0;
    const loop = (now: number) => {
      meter.tick(now);
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);

    const stats = () => ({
      renderFps: Math.round(meter.rate(performance.now())),
      trackerFps: Math.round(trackerStats.fps),
      inferenceMs: Number(trackerStats.inferenceMs.toFixed(1)),
      delegate: trackerStats.delegate,
      tier: `${useUI.getState().tier}${useUI.getState().tierFixed ? " (fixed)" : ""}`,
      tierChanges: sceneStats.tierChanges,
      motion: useUI.getState().reducedMotion ? "reduced" : "full",
      mirrored: useUI.getState().mirrored,
      sim: sceneStats.sim,
      particles: sceneStats.particles,
      simType: sceneStats.dataType,
      bursts: sceneStats.bursts,
      releases: sceneStats.releases,
      bolts: sceneStats.bolts,
      shields: sceneStats.shields,
      hands: readFrame().hands.map((h) => ({
        hand: h.handedness,
        gesture: h.gesture,
        pinch: Number(h.features.pinch.toFixed(2)),
        minExt: Number(Math.min(...h.features.extension).toFixed(2)),
        meanExt: Number((h.features.extension.reduce((a, b) => a + b, 0) / 4).toFixed(2)),
        thumb: Number(h.features.thumbSpread.toFixed(2)),
      })),
    });
    window.__handPlayground = {
      stats,
      pause: (on = true) => {
        sceneStats.paused = on;
      },
    };

    const id = window.setInterval(() => {
      const el = ref.current;
      if (!el) return;
      const s = stats();
      const rows: Array<[string, string]> = [
        ["Render", `${s.renderFps} fps`],
        ["Tracker", `${s.trackerFps} fps`],
        ["Inference", `${s.inferenceMs} ms`],
        ["Delegate", s.delegate],
        ["Quality", `${s.tier}, ${s.tierChanges} change${s.tierChanges === 1 ? "" : "s"}`],
        ["Simulation", `${s.sim} (${s.simType})`],
        ["Motion", s.motion],
        ["Bursts / releases", `${s.bursts} / ${s.releases}`],
        ...s.hands.map(
          (h): [string, string] => [
            `${h.hand} hand`,
            `${h.gesture}, pinch ${h.pinch}, ext ${h.minExt}/${h.meanExt}, thumb ${h.thumb}`,
          ],
        ),
      ];
      el.replaceChildren(
        ...rows.flatMap(([k, v]) => {
          const dt = document.createElement("dt");
          dt.textContent = k;
          const dd = document.createElement("dd");
          dd.textContent = v;
          return [dt, dd];
        }),
      );
    }, 250);

    return () => {
      cancelAnimationFrame(raf);
      window.clearInterval(id);
      delete window.__handPlayground;
      sceneStats.paused = false;
    };
  }, []);

  return <dl ref={ref} className="hud" aria-label="Performance" />;
}
