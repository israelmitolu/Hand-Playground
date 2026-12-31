"use client";

import { useEffect, useRef, useState } from "react";
import { Coach as CoachLogic, type CoachView, type Trouble } from "@/lib/coach";
import { INK, WORLDS, type Feat } from "@/lib/effects";
import { drawHand } from "@/lib/hands/drawHand";
import { readFrame } from "@/lib/hands/latest";
import { lessonHand } from "@/lib/hands/lesson";
import { useUI, type Effect } from "@/lib/store";
import { acting } from "@/lib/vfx/acting";

const TROUBLE: Record<Exclude<Trouble, "none">, [title: string, body: string]> = {
  gone: ["Where’s your hand?", "Raise it into the picture, palm to the camera."],
  cut: ["Move back a little", "Part of your hand is out of the picture."],
  far: ["Come a bit closer", "Your hand is too small to follow."],
};

/** Effects whose moves this visitor has been through, until the page is reloaded; Skip covers them all. */
const known = new Set<Effect>();
let skipped = false;

/** One move at a time, shown by a small hand, until the visitor has done it (lib/coach.ts). Remounted per effect. */
export function Coach({ effect }: { effect: Effect }) {
  const { moves } = WORLDS[effect];
  const reducedMotion = useUI((s) => s.reducedMotion);
  const [coach] = useState(() => new CoachLogic(moves, skipped || known.has(effect)));
  const [view, setView] = useState<CoachView>(coach.current);

  useEffect(() => {
    let raf = 0;
    let last = performance.now();
    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      setView(coach.update(acting, readFrame(), Math.min(0.1, (now - last) / 1000)));
      last = now;
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [coach]);

  const { step, phase, trouble } = view;
  useEffect(() => {
    if (phase === "goodbye") known.add(effect);
  }, [phase, effect]);
  const move = moves[step]!;
  if (phase === "off" && trouble === "none") return null;

  const [title, body] =
    trouble !== "none"
      ? TROUBLE[trouble]
      : phase === "goodbye"
        ? ["That’s all of them", null]
        : [move.gesture, reducedMotion && move.calm ? move.calm : move.does];

  return (
    <div className="coach" data-phase={trouble === "none" ? phase : "trouble"}>
      <LessonHand feat={trouble === "none" ? move.feat : "open"} effect={effect} still={reducedMotion} />
      <p className="coach-text" aria-live="polite">
        <strong>{title}</strong>
        {body ?? (
          <>
            <span className="coach-reach">Hold a fingertip on another effect to switch.</span>
            <span className="coach-tap">Tap another effect to switch.</span>
          </>
        )}
      </p>
      {(phase === "try" || phase === "done") && (
        <div className="coach-side">
          <ol className="coach-steps" aria-label={`Move ${step + 1} of ${moves.length}`}>
            {moves.map((m, i) => (
              <li key={m.gesture} data-on={view.done[i]} data-now={i === step} />
            ))}
          </ol>
          <button
            type="button"
            onClick={() => {
              skipped = true;
              setView(coach.skip());
            }}
          >
            Skip
          </button>
        </div>
      )}
    </div>
  );
}

function LessonHand({ feat, effect, still }: { feat: Feat; effect: Effect; still: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const size = canvas.clientWidth;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = canvas.height = Math.round(size * dpr);
    const colors = { line: INK, fill: WORLDS[effect].ground };
    const start = performance.now();
    let raf = 0;
    const draw = (now: number) => {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, size, size);
      const { hand, line } = lessonHand(feat, still ? null : (now - start) / 1000, size);
      if (line.length > 1) {
        ctx.strokeStyle = "#fff";
        ctx.lineWidth = size * 0.035;
        ctx.lineCap = ctx.lineJoin = "round";
        ctx.beginPath();
        line.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
        ctx.stroke();
      }
      drawHand(ctx, hand, colors);
      if (!still) raf = requestAnimationFrame(draw);
    };
    draw(start);
    return () => cancelAnimationFrame(raf);
  }, [feat, effect, still]);
  return <canvas ref={ref} className="coach-hand" aria-hidden="true" />;
}
