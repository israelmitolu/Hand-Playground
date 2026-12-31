import { describe, expect, it } from "vitest";
import { Coach, COACH_TUNING, framing } from "@/lib/coach";
import { Dwell } from "@/lib/dwell";
import { WORLDS } from "@/lib/effects";
import { LESSON_LOOP, lessonHand } from "@/lib/hands/lesson";
import { HandPipeline } from "@/lib/hands/pipeline";
import { decodeFrame, parseRecording } from "@/lib/hands/recording";
import { EMPTY_PROCESSED, type ProcessedFrame } from "@/lib/hands/types";
import { HandForces } from "@/lib/particles/handForces";
import { FistCharge } from "@/lib/vfx/handFx";
import { WandController } from "@/lib/vfx/spells";
import demo from "@/public/replays/demo.json";
import spells from "@/public/replays/spells.json";

const VIEW = { width: 1440, height: 900 };

/** A visitor doing what a clip shows, coached. Returns the order things were shown in. */
function lesson(clip: unknown, moves = WORLDS.rasengan.moves) {
  const rec = parseRecording(clip);
  const pipeline = new HandPipeline();
  const now = { forces: new HandForces(), charge: new FistCharge(), wand: new WandController() };
  const coach = new Coach(moves);
  const log: string[] = [];
  for (const f of rec.frames) {
    const frame = pipeline.process(decodeFrame(f, rec.width, rec.height));
    now.forces.update(frame, 1 / 30, VIEW);
    now.charge.update(now.forces, 1 / 30);
    now.wand.update(now.forces, 1 / 30);
    const v = coach.update(now, frame, 1 / 30);
    const line = v.phase === "try" || v.phase === "done" ? `${v.phase} ${moves[v.step]!.feat}` : v.phase;
    if (log.at(-1) !== line) log.push(line);
  }
  return { log, coach };
}

describe("the coach", () => {
  it("goes through the moves as they are done", () => {
    expect(lesson(demo).log).toEqual(["try open", "done open", "try pinch", "done pinch", "try release", "done release", "goodbye"]);
  });

  it("knows the wand's moves, and doesn't ask for one already done", () => {
    const { log } = lesson(spells, WORLDS.spells.moves);
    expect(log.slice(0, 2)).toEqual(["try point", "done point"]);
    expect(log.at(-1)).toBe("goodbye");
    expect(log).not.toContain("try circle"); // drawn before it was asked for
  });

  it("waits as long as it takes, and leaves when told", () => {
    const coach = new Coach(WORLDS.fire.moves);
    const idle = { forces: new HandForces(), charge: new FistCharge(), wand: null };
    for (let i = 0; i < 600; i++) coach.update(idle, EMPTY_PROCESSED, 0.1);
    expect(coach.current).toMatchObject({ step: 0, phase: "try", trouble: "gone" });
    expect(coach.skip().phase).toBe("off");
    // Moves already learned aren't taught again, but a missing hand is still asked for.
    const again = new Coach(WORLDS.fire.moves, true);
    for (let i = 0; i < 80; i++) again.update(idle, EMPTY_PROCESSED, 0.1);
    expect(again.current).toMatchObject({ phase: "off", trouble: "gone" });
  });

  it("says what is wrong with the picture, once it has been wrong for a while", () => {
    const rec = parseRecording(demo);
    const good = new HandPipeline().process(decodeFrame(rec.frames[30]!, rec.width, rec.height));
    const change = (f: (p: { x: number; y: number; z: number }) => { x: number; y: number; z: number }): ProcessedFrame => ({
      ...good,
      hands: good.hands.map((h) => ({ ...h, landmarks: h.landmarks.map(f) })),
    });
    const cut = change((p) => ({ ...p, y: p.y + 0.55 }));
    const far = change((p) => ({ x: 0.5 + (p.x - 0.5) * 0.3, y: 0.5 + (p.y - 0.5) * 0.3, z: p.z }));
    expect([framing(good), framing(cut), framing(far), framing(EMPTY_PROCESSED)]).toEqual(["none", "cut", "far", "gone"]);
    const coach = new Coach(WORLDS.rasengan.moves);
    const none = { forces: null, charge: null, wand: null };
    expect(coach.update(none, cut, 0.1).trouble).toBe("none");
    for (let t = 0; t < COACH_TUNING.cut + 0.2; t += 0.1) coach.update(none, cut, 0.1);
    expect(coach.current.trouble).toBe("cut");
    expect(coach.update(none, good, 0.1).trouble).toBe("none");
  });
});

describe("the hands that show the moves", () => {
  const feats = [...new Set(Object.values(WORLDS).flatMap((w) => w.moves.map((m) => m.feat)))];

  it.each(feats)("%s stays inside its square", (feat) => {
    for (let t = 0; t < LESSON_LOOP; t += 0.05) {
      for (const p of lessonHand(feat, t, 100).hand) {
        expect(p.x).toBeGreaterThan(2);
        expect(p.x).toBeLessThan(98);
        expect(p.y).toBeGreaterThan(2);
      }
    }
  });

  it("read as the gestures they stand for", () => {
    const read = (feat: Parameters<typeof lessonHand>[0]) => {
      const p = new HandPipeline();
      const landmarks = lessonHand(feat, null, 100).hand.map(({ x, y, z }) => ({ x: x / 100, y: y / 100, z: z / 100 }));
      let g = "";
      for (let t = 0; t < 400; t += 33) g = p.process({ t, width: 100, height: 100, hands: [{ handedness: "Right", score: 1, landmarks }] }).hands[0]!.gesture;
      return g;
    };
    expect([read("open"), read("pinch"), read("release"), read("point"), read("flick")]).toEqual(["open", "pinch", "fist", "point", "point"]);
  });
});

describe("resting a fingertip on a button", () => {
  it("picks after a while, once, and not again until the finger has left", () => {
    const d = new Dwell<string>(0.5);
    const hold = (on: string | null, seconds: number) => {
      const picked: string[] = [];
      for (let t = 0; t < seconds; t += 0.05) {
        const p = d.update(on, 0.05);
        if (p) picked.push(p);
      }
      return picked;
    };
    expect(hold("fire", 0.4)).toEqual([]);
    expect(hold("chidori", 0.4)).toEqual([]); // passing over doesn't add up
    expect(hold("chidori", 1)).toEqual(["chidori"]);
    expect(hold("fire", 2)).toEqual([]); // the buttons moved under it
    hold(null, 0.1);
    expect(hold("fire", 1)).toEqual(["fire"]);
  });
});
