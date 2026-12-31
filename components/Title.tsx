"use client";

import { useEffect, useRef } from "react";
import { worldUnit } from "@/lib/particles/handForces";
import { useUI } from "@/lib/store";
import { acting } from "@/lib/vfx/acting";
import { LetterField, makeLetter } from "@/lib/vfx/letters";
import { Poster } from "./Poster";

/** On tall screens the second word breaks in two, so the letters stay big. */
const LINES = [["Hand"], ["Play", "ground"]];
/** Bottom to top: a shadow thrown by the light, the bright edge, the face. Apart, so no letter's edge covers its neighbour's face. */
const LAYERS = ["shadow", "edge", "face"] as const;

/**
 * The homepage's picture: focus lines that follow the light, and the name in
 * letters it can throw about (lib/vfx/letters.ts). Drawn under the effects.
 */
export function Title({ shown }: { shown: boolean }) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const root = ref.current;
    if (!root) return;
    const poster = root.querySelector<SVGElement>(".poster");
    const layers = LAYERS.map((l) => [...root.querySelectorAll<HTMLElement>(`[data-layer="${l}"] .letter`)]);
    const field = new LetterField();
    let [w, h] = [1, 1];
    let light: { x: number; y: number } | null = null;

    const measure = () => {
      w = root.clientWidth;
      h = root.clientHeight;
      const face = layers[2]!;
      field.letters = face.map((el) => {
        // offsetLeft ignores transforms, so a letter in flight still reports its place.
        let [x, y] = [el.offsetWidth / 2, el.offsetHeight / 2];
        for (let e: HTMLElement | null = el; e && e !== root; e = e.offsetParent as HTMLElement | null) {
          x += e.offsetLeft;
          y += e.offsetTop;
        }
        return makeLetter(x, y);
      });
      if (face[0]) field.size = face[0].offsetHeight;
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(root);
    void document.fonts.ready.then(measure);

    let raf = 0;
    let last = performance.now();
    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      const f = acting.forces;
      const unit = worldUnit({ width: w, height: h });
      if (f && f.seen[0]) {
        const wand = acting.wand && f.point[0]! > 0.5 ? acting.wand.tip : f.palm;
        light = { x: w / 2 + wand[0]! * unit, y: h / 2 - wand[1]! * unit };
      }
      if (light && poster) poster.style.transform = `translate(${light.x.toFixed(1)}px, ${light.y.toFixed(1)}px) translate(-50%, -50%)`;
      const still = useUI.getState().reducedMotion;
      if (!still) field.update(acting, dt, unit, w / 2, h / 2);
      field.letters.forEach((l, i) => {
        const move = still ? "" : `translate(${l.x.toFixed(2)}px, ${l.y.toFixed(2)}px) rotate(${l.turn.toFixed(4)}rad)`;
        layers[1]![i]!.style.transform = layers[2]![i]!.style.transform = move;
        // The shadow falls away from the light, longer the nearer it is.
        const [dx, dy] = light ? [l.hx + l.x - light.x, l.hy + l.y - light.y] : [0, 1];
        const d = Math.hypot(dx, dy) || 1;
        const long = field.size * (0.07 + 0.1 * Math.exp(-d / field.size / 2));
        layers[0]![i]!.style.transform = `translate(${((dx / d) * long).toFixed(2)}px, ${((dy / d) * long).toFixed(2)}px) ${move}`;
      });
    };
    raf = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, [shown]);

  return (
    <div ref={ref} className="title">
      <Poster />
      {shown && (
        <h1 id="intro-title" className="wordmark" aria-label="Hand Playground">
          {LAYERS.map((layer) => (
            <span key={layer} className="wordmark-layer" data-layer={layer} aria-hidden="true">
              {LINES.map((parts) => (
                <span key={parts[0]} className="wordmark-line">
                  {parts.map((part) => (
                    <span key={part} className="wordmark-part">
                      {[...part].map((c, i) => (
                        <span key={i} className="letter">
                          {c}
                        </span>
                      ))}
                    </span>
                  ))}
                </span>
              ))}
            </span>
          ))}
        </h1>
      )}
    </div>
  );
}
