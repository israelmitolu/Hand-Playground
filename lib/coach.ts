import type { Feat, Move } from "./effects";
import { LM } from "./hands/skeleton";
import type { ProcessedFrame } from "./hands/types";
import { MAX_HANDS } from "./particles/handForces";
import type { acting } from "./vfx/acting";

/**
 * Teaches an effect's moves on camera, one at a time: a move stays up until the
 * visitor has done it. Moves done out of turn count, so nobody is asked for
 * what they have already found. Framework-free. Times in seconds.
 */
export const COACH_TUNING = {
  /** A pose counts once held this long. */
  hold: 0.5,
  /** A finished move stays up, ticked, this long. */
  praise: 1.2,
  /** The closing line. */
  goodbye: 6,
  /** Trouble is only worth mentioning after this long. */
  noHand: 5,
  cut: 0.9,
  far: 1.5,
} as const;

/** Why the hand can't be followed well. */
export type Trouble = "none" | "gone" | "cut" | "far";
export type CoachPhase = "try" | "done" | "goodbye" | "off";

export interface CoachView {
  /** Which move is showing. */
  step: number;
  phase: CoachPhase;
  trouble: Trouble;
  /** Per move: whether it has been done. */
  done: readonly boolean[];
}

/** What is wrong with this frame, before any waiting. */
export function framing(frame: ProcessedFrame): Trouble {
  if (!frame.hands.length) return "gone";
  const cut = frame.hands.every((h) => h.landmarks.filter((p) => p.x < 0 || p.x > 1 || p.y < 0 || p.y > 1).length >= 4);
  if (cut) return "cut";
  const far = frame.hands.every(({ landmarks }) => {
    const w = landmarks[LM.WRIST];
    const m = landmarks[LM.MIDDLE_MCP];
    return !!w && !!m && Math.hypot((w.x - m.x) * frame.width, (w.y - m.y) * frame.height) < frame.height * 0.07;
  });
  return far ? "far" : "none";
}

export class Coach {
  private readonly held = new Map<Feat, number>();
  private since = 0;
  private view: CoachView;
  private charge: (typeof acting)["charge"] = null;
  private base = { releases: 0, bolts: 0, shields: 0 };
  private seen: Trouble = "none";
  private seenFor = 0;

  /** `known`: nothing to teach, only trouble to point out. */
  constructor(
    private readonly moves: readonly Move[],
    known = false,
  ) {
    this.view = { step: 0, phase: known ? "off" : "try", trouble: "none", done: moves.map(() => false) };
  }

  update(now: typeof acting, frame: ProcessedFrame, dt: number): CoachView {
    const T = COACH_TUNING;
    // A new effect counts from zero.
    if (now.charge !== this.charge) {
      this.charge = now.charge;
      this.base = { releases: now.charge?.releases ?? 0, bolts: now.wand?.boltCount ?? 0, shields: now.wand?.shieldCount ?? 0 };
    }
    const found = framing(frame);
    this.seenFor = found === this.seen ? this.seenFor + dt : 0;
    this.seen = found;
    const patience = { none: 0, gone: T.noHand, cut: T.cut, far: T.far }[found];
    const trouble = this.seenFor >= patience ? found : "none";

    let { step, phase, done } = this.view;
    const news = this.moves.map((m, i) => !done[i] && this.did(m.feat, now, dt));
    if (news.includes(true)) done = done.map((d, i) => d || news[i]!);
    this.since += dt;
    if (phase === "try" && done[step]) [phase, this.since] = ["done", 0];
    else if (phase === "done" && this.since > T.praise) {
      const next = done.indexOf(false);
      [step, phase, this.since] = next < 0 ? [step, "goodbye", 0] : [next, "try", 0];
    } else if (phase === "goodbye" && this.since > T.goodbye) phase = "off";
    if (step !== this.view.step || phase !== this.view.phase || trouble !== this.view.trouble || done !== this.view.done)
      this.view = { step, phase, trouble, done };
    return this.view;
  }

  /** The same object until something changes, so callers can compare it. */
  get current(): CoachView {
    return this.view;
  }

  skip(): CoachView {
    return (this.view = { ...this.view, phase: "off" });
  }

  private did(feat: Feat, now: typeof acting, dt: number): boolean {
    const { forces: f, charge, wand } = now;
    if (!f) return false;
    if (feat === "release") return (charge?.releases ?? 0) > this.base.releases;
    if (feat === "flick") return (wand?.boltCount ?? 0) > this.base.bolts;
    if (feat === "circle") return (wand?.shieldCount ?? 0) > this.base.shields;
    let on = false;
    for (let h = 0; h < MAX_HANDS; h++) {
      if (!f.seen[h]) continue;
      const strength = { open: f.open[h]! * (1 - f.side[h]!), side: f.side[h]! * (1 - f.state[h * 4 + 2]!), pinch: f.state[h * 4 + 1]!, point: f.point[h]! }[feat];
      if (strength > 0.6) on = true;
    }
    const held = on ? (this.held.get(feat) ?? 0) + dt : 0;
    this.held.set(feat, held);
    return held >= COACH_TUNING.hold;
  }
}
