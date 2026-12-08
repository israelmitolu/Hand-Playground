"use client";

import { useEffect, useRef } from "react";
import { trackerStats } from "@/lib/hands/latest";
import { RateMeter } from "@/lib/perf/fps";

declare global {
  interface Window {
    __handPlayground?: { stats: () => Record<string, number | string> };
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
    });
    window.__handPlayground = { stats };

    const id = window.setInterval(() => {
      const el = ref.current;
      if (!el) return;
      const s = stats();
      const rows: Array<[string, string]> = [
        ["Render", `${s.renderFps} fps`],
        ["Tracker", `${s.trackerFps} fps`],
        ["Inference", `${s.inferenceMs} ms`],
        ["Delegate", s.delegate],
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
    };
  }, []);

  return <dl ref={ref} className="hud" aria-label="Performance" />;
}
