"use client";

import { useEffect } from "react";
import * as THREE from "three";
import { MAX_HANDS } from "@/lib/particles/handForces";
import { sceneStats } from "@/lib/particles/stats";
import { BoltBatch } from "@/lib/vfx/bolts";
import { CHARGE_TUNING, FistCharge, SHOCK_LIFE } from "@/lib/vfx/handFx";
import { boltStretch, MAX_SHIELDS, WAND_TUNING, WandController } from "@/lib/vfx/spells";
import { arcMesh, uploadArcs } from "./arcs";
import {
  chargeLines,
  handState,
  impact,
  MAX_BLASTS,
  PALETTES,
  placeShock,
  playSound,
  quad,
  rgb,
  Rig,
  setCommon,
  shock,
  smoothstep,
  stepForces,
  strongest,
  useRig,
  type FrameState,
} from "./rig";
import { GLINT_FRAG, SHIELD_FRAG, WAND_FRAG } from "./toonShaders";

/** Bolts in flight that are drawn at once: a head and a ring each. */
const MAX_BOLTS = 3;
/** The shield's quad leaves room round it for the rim. */
const SHIELD_SCALE = 2 / 0.8;

const GOLD = [rgb(1, 0.66, 0.12), rgb(1, 0.9, 0.52)] as const;
const RED = [rgb(1, 0.05, 0.04), rgb(1, 0.3, 0.2)] as const;
const glint = (order: number, [a, b]: readonly [THREE.Vector3, THREE.Vector3] = GOLD) => quad(GLINT_FRAG, { uIntensity: 0, uTurn: 0, uColA: a, uColB: b }, order);

/** Wands and their light, spells in flight, shields, and the shared fist charge with its burst of light. */
class SpellRig extends Rig {
  private readonly charge = new FistCharge();
  private readonly wand = new WandController();
  private readonly wands: THREE.Mesh[];
  private readonly lights: THREE.Mesh[];
  private readonly hearts: THREE.Mesh[];
  private readonly lines: THREE.Mesh[];
  private readonly shields: THREE.Mesh[];
  private readonly heads: THREE.Mesh[];
  private readonly rings: THREE.Mesh[];
  private readonly flashes: THREE.Mesh[];
  private readonly shocks: THREE.Mesh[];
  private readonly trail = new BoltBatch(700);
  private readonly bolts = new BoltBatch(2400);
  private readonly trailMesh: THREE.Mesh;
  private readonly boltMesh: THREE.Mesh;

  constructor() {
    super([]);
    const each = (n: number, make: () => THREE.Mesh) => Array.from({ length: n }, make);
    this.shields = each(MAX_SHIELDS, () => quad(SHIELD_FRAG, { uForm: 0, uHit: 1, uHitAt: new THREE.Vector2() }, 1));
    this.lines = each(MAX_HANDS, () => chargeLines(PALETTES.spells));
    this.wands = each(MAX_HANDS, () => quad(WAND_FRAG, { uIntensity: 0 }, 2, "left"));
    this.lights = each(MAX_HANDS, () => glint(6));
    this.hearts = each(MAX_HANDS, () => glint(3));
    this.heads = each(MAX_BOLTS, () => glint(6, RED));
    this.rings = each(MAX_BOLTS, () => shock(PALETTES.stun));
    this.flashes = each(MAX_BLASTS, () => glint(4));
    this.shocks = each(MAX_BLASTS, () => shock(PALETTES.spells));
    this.trailMesh = arcMesh(this.trail, rgb(1, 0.6, 0.08), rgb(1, 0.9, 0.5));
    this.boltMesh = arcMesh(this.bolts, rgb(1, 0.03, 0.03), rgb(1, 0.1, 0.07));
    this.add(
      ...this.shields, ...this.lines, ...this.wands, ...this.lights, ...this.hearts, ...this.heads, ...this.rings,
      ...this.flashes, ...this.shocks, this.trailMesh, this.boltMesh,
    );
  }

  frame(state: FrameState, delta: number) {
    const { charge, wand, forces } = this;
    const { dt, motion } = stepForces(forces, delta, state.size);
    // A still picture (the homepage under reduced motion) stays still.
    const step = motion === 0 ? 0 : dt;
    const strength = charge.update(forces, step) ? (charge.blasts.at(-1)?.strength ?? 1) : 0;
    const cast = wand.update(forces, step);
    if (strength) impact(0.8 + 0.4 * strength);
    else if (cast.bolt) impact(0.45);
    const lit = (h: number) => forces.state[h * 4]! * forces.point[h]!;
    playSound(
      "spells",
      { hold: strongest((h) => Math.max(lit(h), forces.state[h * 4 + 2]!)), charge: strongest((h) => charge.charge[h]!), jet: wand.shields.length ? 0.6 : 0 },
      strength || (cast.bolt ? 0.55 : cast.shield ? 0.3 : 0),
    );
    sceneStats.releases = charge.releases;
    this.act(charge, wand);
    sceneStats.bolts = wand.boltCount;
    sceneStats.shields = wand.shieldCount;
    const time = state.clock.elapsedTime;
    const star = (m: THREE.Mesh, x: number, y: number, size: number, intensity: number, turn = 0) => {
      m.visible = intensity > 0.01;
      m.position.set(x, y, 0);
      m.scale.setScalar(size);
      const un = setCommon(m, time, motion);
      un.uIntensity!.value = intensity;
      un.uTurn!.value = turn;
    };

    this.trail.clear();
    for (let h = 0; h < MAX_HANDS; h++) {
      const st = handState(forces, charge, h);
      const { S } = st;
      const on = lit(h);
      const [tx, ty] = [wand.tip[h * 2]!, wand.tip[h * 2 + 1]!];
      const [ax, ay] = [wand.aim[h * 2]!, wand.aim[h * 2 + 1]!];
      // The wand lies along the fingers and sticks out past them.
      const length = wand.length[h]! + S * 0.8;
      const stick = this.wands[h]!;
      stick.visible = on > 0.02;
      stick.position.set(tx - ax * length, ty - ay * length, 0);
      stick.rotation.z = Math.atan2(ay, ax);
      stick.scale.set(length, S * 0.3, 1);
      setCommon(stick, time, motion).uIntensity!.value = on * 1.1;
      star(this.lights[h]!, tx, ty, S * 1.7, on, 0.15 * Math.sin(time * 2 * motion));

      // Its line of light, thinning as it fades.
      const pts = wand.trails[h]!;
      for (let i = 1; i < pts.length; i++) {
        const [p, q] = [pts[i - 1]!, pts[i]!];
        const left = (age: number) => Math.max(0, 1 - age / WAND_TUNING.trailLife);
        const [a, b] = [left(p.age), left(q.age)];
        if (b <= 0) continue;
        this.trail.piece(p.x, p.y, q.x, q.y, S * 0.05 * a, S * 0.05 * b, S * 0.26, smoothstep(0, 0.35, b));
      }

      // A light gathers in the fist; an open hand holds a small one.
      const held = Math.max(st.fist * (0.35 + 0.65 * st.charge), 0.4 * st.open * (1 - st.pinch));
      star(this.hearts[h]!, st.px, st.py, S * (2.2 + 2.2 * st.charge), st.present * held, st.charge * 0.5 * Math.sin(time * 3 * motion));
      const lines = this.lines[h]!;
      const k = st.charge * st.fist;
      lines.visible = k > 0.01;
      lines.position.set(st.px, st.py, 0);
      lines.scale.setScalar(S * 4);
      setCommon(lines, time, motion).uCharge!.value = k;
    }
    uploadArcs(this.trailMesh, this.trail);

    this.shields.forEach((m, i) => {
      const s = wand.shields[i];
      const form = s ? smoothstep(0, 0.22, s.age) * (1 - smoothstep(WAND_TUNING.shieldLife - 0.4, WAND_TUNING.shieldLife, s.age)) : 0;
      m.visible = form > 0.01;
      if (!s || !m.visible) return;
      m.position.set(s.x, s.y, 0);
      m.scale.setScalar(s.r * SHIELD_SCALE);
      const un = setCommon(m, time, motion);
      un.uForm!.value = form;
      un.uHit!.value = s.sinceHit < 0 ? 1 : Math.min(1, s.sinceHit / WAND_TUNING.shieldHit);
      (un.uHitAt!.value as THREE.Vector2).set(s.hitX, s.hitY);
    });

    this.bolts.clear();
    for (let i = 0; i < MAX_BOLTS; i++) {
      const b = wand.bolts[i];
      const head = this.heads[i]!;
      const ring = this.rings[i]!;
      placeShock(ring, b && b.age < SHOCK_LIFE ? { x: b.path[0]!.x, y: b.path[0]!.y, age: b.age * 1.4, strength: 0.4, size: b.size * 0.55 } : undefined, time);
      head.visible = false;
      if (!b) continue;
      const lane = boltStretch(b, b.size * 5);
      const end = lane.at(-1);
      if (!end) continue;
      for (let j = 0; j + 1 < lane.length; j++) {
        this.bolts.strike(lane[j]!.x, lane[j]!.y, lane[j + 1]!.x, lane[j + 1]!.y, {
          width: b.size * 0.05, glow: b.size * 0.6, bright: 1, rough: 0.035, branches: 2, depth: 1, taper: 1,
        });
      }
      star(head, end.x, end.y, b.size * 2.6, 1, b.age * 9);
    }
    uploadArcs(this.boltMesh, this.bolts);

    for (let i = 0; i < MAX_BLASTS; i++) {
      const b = charge.blasts[i];
      placeShock(this.shocks[i]!, b, time);
      const t = b ? b.age / CHARGE_TUNING.blastLife : 1;
      const m = this.flashes[i]!;
      if (b && t < 1) star(m, b.x, b.y, b.size * 11 * (0.55 + 0.45 * b.strength), (0.35 + 0.65 * Math.min(1, t * 8)) * (1 - smoothstep(0.2, 0.9, t)), t * 0.5);
      else m.visible = false;
    }
  }
}

/**
 * Spells: two raised fingers hold a wand whose tip draws light; a flick fires a
 * bolt, a circle raises a shield that turns bolts away, and a fist charges a burst of light.
 */
export function SpellField() {
  const rig = useRig(() => new SpellRig());
  useEffect(() => void (sceneStats.sim = "spells"), []);
  return <primitive object={rig.group} />;
}
