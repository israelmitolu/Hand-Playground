"use client";

import { useFrame } from "@react-three/fiber";
import { useEffect, useState } from "react";
import * as THREE from "three";
import { readFrame } from "@/lib/hands/latest";
import { HandForces, MAX_HANDS } from "@/lib/particles/handForces";
import { sceneStats } from "@/lib/particles/stats";
import { audioContext } from "@/lib/sfx/context";
import { SoundEngine, type Levels, type SoundKind } from "@/lib/sfx/engine";
import { useUI } from "@/lib/store";
import { CHARGE_TUNING, FistCharge, OrbController, SHOCK_LIFE, type Blast } from "@/lib/vfx/handFx";
import {
  BOLT_FRAG,
  CHARGE_FRAG,
  FIREBALL_FRAG,
  FLAME_FRAG,
  JET_FRAG,
  ORB_BURST_FRAG,
  ORB_EXTENT,
  ORB_FRAG,
  SHOCK_FRAG,
  SPARK_FRAG,
  VFX_VERT,
} from "./toonShaders";

const MAX_FRAME_DT = 0.1;
const REDUCED_MOTION = 0.25;

type UniformValue = number | THREE.Vector3;
const rgb = (r: number, g: number, b: number) => new THREE.Vector3(r, g, b);

/** Each effect's colours for the shared shockwave and charge-line shaders. */
const PALETTES = {
  orb: { ringA: rgb(0.22, 0.62, 1.0), ringB: rgb(0.72, 0.93, 1.0), lineA: rgb(0.22, 0.62, 1.0), lineB: rgb(0.72, 0.93, 1.0) },
  fire: { ringA: rgb(1.0, 0.47, 0.07), ringB: rgb(1.0, 0.8, 0.2), lineA: rgb(0.9, 0.16, 0.07), lineB: rgb(1.0, 0.8, 0.2) },
  blue: { ringA: rgb(0.16, 0.6, 1.0), ringB: rgb(0.55, 0.9, 1.0), lineA: rgb(0.07, 0.28, 0.92), lineB: rgb(0.55, 0.9, 1.0) },
  lightning: { ringA: rgb(0.66, 0.56, 1.0), ringB: rgb(0.9, 0.88, 1.0), lineA: rgb(0.66, 0.56, 1.0), lineB: rgb(1, 1, 1) },
};
type Palette = (typeof PALETTES)[keyof typeof PALETTES];

function material(fragmentShader: string, extra: Record<string, UniformValue> = {}) {
  const uniforms: Record<string, THREE.IUniform> = {
    uTime: { value: 0 },
    uSeed: { value: Math.random() * 100 },
    uMotion: { value: 1 },
  };
  for (const [k, v] of Object.entries(extra)) uniforms[k] = { value: v };
  return new THREE.ShaderMaterial({
    vertexShader: VFX_VERT,
    fragmentShader,
    uniforms,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    premultipliedAlpha: true,
    blending: THREE.NormalBlending,
  });
}

/** A unit quad; `anchor` moves its origin to the bottom edge ("bottom") or left edge ("left"). */
function quad(frag: string, extra: Record<string, UniformValue>, order: number, anchor?: "bottom" | "left") {
  const geo = new THREE.PlaneGeometry(1, 1);
  if (anchor === "bottom") geo.translate(0, 0.5, 0);
  if (anchor === "left") geo.translate(0.5, 0, 0);
  const mesh = new THREE.Mesh(geo, material(frag, extra));
  mesh.frustumCulled = false;
  mesh.renderOrder = order;
  mesh.visible = false;
  return mesh;
}

const u = (m: THREE.Mesh) => (m.material as THREE.ShaderMaterial).uniforms;

/**
 * The release: an anime impact frame (the whole stage inverts for a few
 * frames) and a short screen shake. Not with reduced motion.
 */
function impact(strength = 1) {
  const ui = useUI.getState();
  // Nor on the homepage: the copy and buttons shouldn't flash and jump.
  if (ui.reducedMotion || ui.backdrop) return;
  const stage = document.querySelector<HTMLElement>(".stage");
  if (!stage) return;
  stage.dataset.impact = "true";
  window.setTimeout(() => delete stage.dataset.impact, 90);
  const a = 7 * strength;
  stage.animate(
    [
      { transform: "translate(0, 0)" },
      { transform: `translate(${-a}px, ${a * 0.6}px)` },
      { transform: `translate(${a * 0.8}px, ${-a * 0.7}px)` },
      { transform: `translate(${-a * 0.4}px, ${a * 0.3}px)` },
      { transform: "translate(0, 0)" },
    ],
    { duration: 280, easing: "ease-out" },
  );
}

/** Per-frame hand input shared by both effects. */
function stepForces(forces: HandForces, delta: number, size: { width: number; height: number }) {
  const ui = useUI.getState();
  const dt = Math.min(delta, MAX_FRAME_DT);
  forces.update(readFrame(), dt, size, { burst: !ui.reducedMotion, mirrored: ui.mirrored, backdrop: ui.backdrop });
  sceneStats.bursts = forces.bursts;
  // With reduced motion the homepage is a still picture.
  return { dt, motion: ui.reducedMotion ? (ui.backdrop ? 0 : REDUCED_MOTION) : 1 };
}

let engine: { ctx: AudioContext; sound: SoundEngine } | null = null;

/** Drives the sound from the same values as the visuals. `released`: strength of an explosion this frame, else 0. */
function playSound(kind: SoundKind, levels: Levels, released: number) {
  const ctx = audioContext();
  const ui = useUI.getState();
  if (!ctx || !ui.sound || ui.backdrop || ctx.state !== "running") return engine?.sound.silence();
  if (engine?.ctx !== ctx) engine = { ctx, sound: new SoundEngine(ctx) };
  engine.sound.set(kind, levels);
  if (released > 0) engine.sound.release(kind, released);
}

/** The stronger hand's value. */
const strongest = (of: (h: number) => number) => Math.max(...Array.from({ length: MAX_HANDS }, (_, h) => of(h)));

interface FrameState {
  size: { width: number; height: number };
  clock: { elapsedTime: number };
}

/** Owns a group of effect quads; no React in here. */
abstract class Rig {
  readonly group = new THREE.Group();
  protected readonly forces = new HandForces();
  constructor(protected readonly meshes: THREE.Mesh[]) {
    meshes.forEach((m) => this.group.add(m));
  }
  abstract frame(state: FrameState, delta: number): void;
  dispose() {
    engine?.sound.silence();
    for (const m of this.meshes) {
      m.geometry.dispose();
      (m.material as THREE.Material).dispose();
    }
  }
}

/** Shockwave quad in a palette. */
const shock = (pal: Palette) => quad(SHOCK_FRAG, { uAge: 0, uStrength: 1, uColA: pal.ringA, uColB: pal.ringB }, 1);
/** Charge-line quad in a palette. */
const chargeLines = (pal: Palette) => quad(CHARGE_FRAG, { uCharge: 0, uColA: pal.lineA, uColB: pal.lineB }, 0);

function setCommon(m: THREE.Mesh, time: number, motion: number) {
  const un = u(m);
  un.uTime!.value = motion === 0 ? 1 : time;
  un.uMotion!.value = motion;
  return un;
}

/** A shockwave from a release: visible for its first 0.7 s. */
function placeShock(m: THREE.Mesh, b: Blast | undefined, time: number) {
  const age = b ? b.age / SHOCK_LIFE : 2;
  m.visible = age < 1;
  if (!b || !m.visible) return;
  m.position.set(b.x, b.y, 0);
  m.scale.setScalar(b.size * 5 * (0.6 + 0.4 * b.strength));
  const un = setCommon(m, time, 1);
  un.uAge!.value = age;
  un.uStrength!.value = b.strength;
}

/** Hand state the fist-charge effects share, read once per hand per frame. */
function handState(f: HandForces, charge: FistCharge, h: number) {
  const present = f.state[h * 4]!;
  const pinch = f.state[h * 4 + 1]!;
  const fist = f.state[h * 4 + 2]!;
  const side = f.side[h]!;
  return {
    present,
    pinch,
    fist,
    open: f.open[h]!,
    side,
    /** Holding something on a sideways palm (not while clenched or pinching). */
    held: present * side * (1 - fist) * (1 - pinch),
    charge: charge.charge[h]!,
    S: f.size[h]!,
    px: f.palm[h * 2]!,
    py: f.palm[h * 2 + 1]!,
    tx: f.top[h * 2]!,
    ty: f.top[h * 2 + 1]!,
    qx: f.pinchPoint[h * 2]!,
    qy: f.pinchPoint[h * 2 + 1]!,
  };
}

/** Sound levels for the fire and lightning effects: held in a palm or fist, charging, or fired from a pinch. */
function heldLevels(f: HandForces, charge: FistCharge): Levels {
  const present = (h: number) => f.state[h * 4]!;
  return {
    hold: strongest((h) => present(h) * Math.max(f.open[h]!, f.state[h * 4 + 2]!)),
    charge: strongest((h) => charge.charge[h]!),
    jet: strongest((h) => present(h) * f.state[h * 4 + 1]!),
  };
}

const MAX_BLASTS = 3;

/** Per hand: the orb and its charge lines. Then per explosion: a burst and a shockwave. */
const ORB_PER_HAND = 2;

class OrbRig extends Rig {
  private readonly orb = new OrbController();
  private readonly spin = new Float32Array(MAX_HANDS);
  constructor() {
    super([
      ...Array.from({ length: MAX_HANDS }, () => [
        quad(ORB_FRAG, { uForm: 0, uCharge: 0, uFist: 0, uSpin: 0 }, 2),
        chargeLines(PALETTES.orb),
      ]).flat(),
      ...Array.from({ length: MAX_BLASTS }, () => [quad(ORB_BURST_FRAG, { uAge: 0 }, 4), shock(PALETTES.orb)]).flat(),
    ]);
  }

  frame(state: FrameState, delta: number) {
    const { orb, meshes, forces, spin } = this;
    const { fist } = orb;
    const { dt, motion } = stepForces(forces, delta, state.size);
    const strength = orb.update(forces, dt) ? (fist.blasts.at(-1)?.strength ?? 1) : 0;
    if (strength) impact(0.8 + 0.4 * strength);
    const pinch = (h: number) => forces.state[h * 4 + 1]! * orb.form[h]!;
    playSound("rasengan", { hold: strongest((h) => orb.form[h]!), charge: strongest((h) => fist.charge[h]!), jet: 0.6 * strongest(pinch) }, strength);
    sceneStats.releases = fist.releases;
    const time = state.clock.elapsedTime;

    for (let h = 0; h < MAX_HANDS; h++) {
      const charge = fist.charge[h]!;
      // Accumulated, not time × speed: changing the speed must not jump the angle.
      spin[h] = spin[h]! + dt * motion * (1 + 1.5 * charge);
      const m = meshes[h * ORB_PER_HAND]!;
      m.visible = orb.radius[h]! > 0;
      m.position.set(orb.x[h]!, orb.y[h]!, 0);
      m.scale.setScalar(orb.radius[h]! * 2 * ORB_EXTENT);
      const un = setCommon(m, time, motion);
      un.uForm!.value = orb.form[h]!;
      un.uCharge!.value = charge;
      un.uFist!.value = forces.state[h * 4 + 2]!;
      un.uSpin!.value = spin[h]!;
      // Charging: lines spiral into the fist.
      const lines = meshes[h * ORB_PER_HAND + 1]!;
      lines.position.set(orb.x[h]!, orb.y[h]!, 0);
      lines.scale.setScalar(forces.size[h]! * 4.4);
      const k = charge * forces.state[h * 4 + 2]!;
      lines.visible = k > 0.01;
      setCommon(lines, time, motion).uCharge!.value = k;
    }

    for (let i = 0; i < MAX_BLASTS; i++) {
      const o = MAX_HANDS * ORB_PER_HAND + i * 2;
      const burst = meshes[o]!;
      const b = fist.blasts[i];
      burst.visible = !!b;
      placeShock(meshes[o + 1]!, b, time);
      if (!b) continue;
      burst.position.set(b.x, b.y, 0);
      burst.scale.setScalar(b.size * 7 * (0.5 + 0.6 * b.strength));
      setCommon(burst, time, motion).uAge!.value = b.age / CHARGE_TUNING.blastLife;
    }
  }
}

/**
 * Per hand: palm flame, held flame, fist flame, jet, charge lines. Then per
 * explosion: a fireball and a shockwave.
 */
const FIRE_PER_HAND = 5;

class FireRig extends Rig {
  private readonly charge = new FistCharge();
  constructor(private readonly blue: boolean) {
    const pal = blue ? PALETTES.blue : PALETTES.fire;
    const flame = (order: number, swirl = 0) => quad(FLAME_FRAG, { uIntensity: 0, uHot: 0, uSwirl: swirl }, order, "bottom");
    super([
      ...Array.from({ length: MAX_HANDS }, () => [
        flame(1, 0.6),
        flame(2, 1),
        flame(3),
        quad(JET_FRAG, { uIntensity: 0 }, 3, "left"),
        chargeLines(pal),
      ]).flat(),
      ...Array.from({ length: MAX_BLASTS }, () => [quad(FIREBALL_FRAG, { uAge: 0 }, 4), shock(pal)]).flat(),
    ]);
    for (const m of this.meshes) {
      const un = u(m);
      if (un.uBlue === undefined) un.uBlue = { value: 0 };
      un.uBlue.value = blue ? 1 : 0;
    }
  }

  frame(state: FrameState, delta: number) {
    const { charge, meshes, forces } = this;
    const { dt, motion } = stepForces(forces, delta, state.size);
    const strength = charge.update(forces, dt) ? (charge.blasts.at(-1)?.strength ?? 1) : 0;
    if (strength) impact(0.8 + 0.4 * strength);
    playSound(this.blue ? "bluefire" : "fire", heldLevels(forces, charge), strength);
    sceneStats.releases = charge.releases;
    const time = state.clock.elapsedTime;
    const set = (m: THREE.Mesh, intensity: number) => {
      m.visible = intensity > 0.01;
      const un = setCommon(m, time, motion);
      un.uIntensity!.value = intensity;
      return un;
    };

    for (let h = 0; h < MAX_HANDS; h++) {
      const o = h * FIRE_PER_HAND;
      const st = handState(forces, charge, h);
      const { present, pinch, fist, open, S } = st;

      // Open palm, facing the camera: a big swirling flame in the palm.
      const palm = meshes[o + 0]!;
      palm.position.set(st.px, st.py - S * 0.35, 0);
      palm.scale.set(S * 1.7, S * 3.0, 1);
      set(palm, present * open * (1 - st.side));
      // Palm turned sideways: the flame rests on top of the hand, as if held.
      const held = meshes[o + 1]!;
      held.position.set(st.tx, st.ty - S * 0.15, 0);
      held.scale.set(S * 1.9, S * 2.4, 1);
      set(held, st.held);
      // Fist: burns, and grows hotter and starts to spin as it charges.
      const fistM = meshes[o + 2]!;
      fistM.position.set(st.px, st.py - S * 0.6, 0);
      fistM.scale.set(S * (2.0 + 0.9 * st.charge), S * (2.4 + 1.4 * st.charge), 1);
      const fu = set(fistM, present * fist);
      fu.uHot!.value = st.charge;
      fu.uSwirl!.value = st.charge;
      // Pinch: a jet from the pinch point, away from the palm.
      const jet = meshes[o + 3]!;
      jet.position.set(st.qx, st.qy, 0);
      jet.rotation.z = Math.atan2(st.qy - st.py, st.qx - st.px);
      jet.scale.set(S * 3.2, S * 1.6, 1);
      set(jet, present * pinch);
      // Charging: lines spiral into the fist.
      const lines = meshes[o + 4]!;
      lines.position.set(st.px, st.py, 0);
      lines.scale.setScalar(S * 3.6);
      const k = st.charge * fist;
      lines.visible = k > 0.01;
      setCommon(lines, time, motion).uCharge!.value = k;
    }

    for (let i = 0; i < MAX_BLASTS; i++) {
      const ball = meshes[MAX_HANDS * FIRE_PER_HAND + i * 2]!;
      const b = charge.blasts[i];
      ball.visible = !!b;
      placeShock(meshes[MAX_HANDS * FIRE_PER_HAND + i * 2 + 1]!, b, time);
      if (!b) continue;
      // The explosion swells where the fist opened, drifting up as it turns to smoke.
      ball.position.set(b.x, b.y + b.age * b.size * 0.8, 0);
      ball.scale.setScalar(b.size * 7 * (0.5 + 0.6 * b.strength));
      setCommon(ball, time, motion).uAge!.value = b.age / CHARGE_TUNING.blastLife;
    }
  }
}

/**
 * Per hand: 4 arcs between neighbouring fingertips, palm ball, held ball,
 * pinch beam, fist ball, charge lines. Then per release: a burst and a shockwave.
 */
const BOLT_PER_HAND = 9;

class LightningRig extends Rig {
  private readonly charge = new FistCharge();
  constructor() {
    const arc = (order: number, pin: number, branch: number) =>
      quad(BOLT_FRAG, { uIntensity: 0, uAspect: 1, uPin: pin, uBranch: branch }, order, "left");
    const ball = (order: number) => quad(SPARK_FRAG, { uIntensity: 0, uCharge: 0.5, uCore: 0.2 }, order);
    super([
      ...Array.from({ length: MAX_HANDS }, () => [
        ...Array.from({ length: 4 }, () => arc(2, 1, 0.3)),
        ball(1),
        ball(2),
        arc(3, 0, 0.8),
        ball(3),
        chargeLines(PALETTES.lightning),
      ]).flat(),
      ...Array.from({ length: MAX_BLASTS }, () => [ball(4), shock(PALETTES.lightning)]).flat(),
    ]);
  }

  frame(state: FrameState, delta: number) {
    const { charge, meshes, forces } = this;
    const { dt, motion } = stepForces(forces, delta, state.size);
    const strength = charge.update(forces, dt) ? (charge.blasts.at(-1)?.strength ?? 1) : 0;
    if (strength) impact(0.8 + 0.4 * strength);
    playSound("lightning", heldLevels(forces, charge), strength);
    sceneStats.releases = charge.releases;
    const time = state.clock.elapsedTime;
    const set = (m: THREE.Mesh, intensity: number) => {
      m.visible = intensity > 0.01;
      const un = setCommon(m, time, motion);
      un.uIntensity!.value = intensity;
      return un;
    };
    /** Stretches an arc quad from (ax, ay) to (bx, by), height H. */
    const span = (m: THREE.Mesh, ax: number, ay: number, bx: number, by: number, H: number) => {
      const len = Math.max(1e-3, Math.hypot(bx - ax, by - ay));
      m.position.set(ax, ay, 0);
      m.rotation.z = Math.atan2(by - ay, bx - ax);
      m.scale.set(len, H, 1);
      u(m).uAspect!.value = len / H;
    };
    const ball = (m: THREE.Mesh, x: number, y: number, size: number, intensity: number, chargeK: number, core: number) => {
      m.position.set(x, y, 0);
      m.scale.setScalar(size);
      const un = set(m, intensity);
      un.uCharge!.value = chargeK;
      un.uCore!.value = core;
    };

    for (let h = 0; h < MAX_HANDS; h++) {
      const o = h * BOLT_PER_HAND;
      const st = handState(forces, charge, h);
      const { present, pinch, fist, open, S } = st;
      const tip = (f: number) => [forces.tips[(h * 5 + f) * 2]!, forces.tips[(h * 5 + f) * 2 + 1]!] as const;

      // Arcs jump between neighbouring fingertips; stronger with the hand open.
      const arcI = present * (1 - pinch) * (1 - fist) * (0.45 + 0.45 * open) * (1 - 0.5 * st.side);
      for (let f = 0; f < 4; f++) {
        const m = meshes[o + f]!;
        const [ax, ay] = tip(f);
        const [bx, by] = tip(f + 1);
        span(m, ax, ay, bx, by, S * 0.5);
        set(m, arcI);
      }
      // Open palm: a crackling ball in the palm.
      ball(meshes[o + 4]!, st.px, st.py, S * 2.6, present * open * (1 - st.side), 0.55, 0.12);
      // Sideways palm: the ball rests on top of the hand.
      ball(meshes[o + 5]!, st.tx, st.ty + S * 0.55, S * 3.2, st.held, 0.8, 0.16);
      // Pinch: a forked beam from the pinch point, away from the palm.
      const beam = meshes[o + 6]!;
      const dx = st.qx - st.px;
      const dy = st.qy - st.py;
      const dl = Math.hypot(dx, dy) || 1;
      span(beam, st.qx, st.qy, st.qx + (dx / dl) * S * 3.2, st.qy + (dy / dl) * S * 3.2, S * 1.0);
      set(beam, present * pinch);
      // Fist: a ball that grows, sprouts more bolts and reaches further as it charges.
      ball(meshes[o + 7]!, st.px, st.py, S * (2.2 + 2.0 * st.charge), present * fist, 0.15 + 0.85 * st.charge, 0.1 + 0.1 * st.charge);
      const lines = meshes[o + 8]!;
      lines.position.set(st.px, st.py, 0);
      lines.scale.setScalar(S * 4);
      const k = st.charge * fist;
      lines.visible = k > 0.01;
      setCommon(lines, time, motion).uCharge!.value = k;
    }

    for (let i = 0; i < MAX_BLASTS; i++) {
      const m = meshes[MAX_HANDS * BOLT_PER_HAND + i * 2]!;
      const b = charge.blasts[i];
      placeShock(meshes[MAX_HANDS * BOLT_PER_HAND + i * 2 + 1]!, b, time);
      if (!b) {
        m.visible = false;
        continue;
      }
      // The release: long bolts thrown out in every direction, then gone.
      const t = b.age / CHARGE_TUNING.blastLife;
      ball(m, b.x, b.y, b.size * 8 * (0.5 + 0.6 * b.strength), 1 - smoothstep(0.45, 0.9, t), 1, 0.3 * (1 - t));
    }
  }
}

const smoothstep = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

function useRig<T extends Rig>(make: () => T) {
  const [rig] = useState(make);
  useEffect(() => {
    sceneStats.particles = 0;
    sceneStats.dataType = "none";
    return () => rig.dispose();
  }, [rig]);
  useFrame((state, delta) => {
    if (!sceneStats.paused) rig.frame(state, delta);
  });
  return rig;
}

/** Rasengan: an open palm holds a spinning energy sphere; a held fist charges it until it opens and explodes. */
export function OrbField() {
  const rig = useRig(() => new OrbRig());
  useEffect(() => void (sceneStats.sim = "cel-shaded rasengan"), []);
  return <primitive object={rig.group} />;
}

/**
 * Fire (or blue fire): an open palm holds a swirling flame, a sideways palm holds one on top, a pinch is a flamethrower, and a fist
 * charges until it opens and explodes.
 */
export function ToonFireField({ blue = false }: { blue?: boolean }) {
  const rig = useRig(() => new FireRig(blue));
  useEffect(() => void (sceneStats.sim = blue ? "cel-shaded blue fire" : "cel-shaded fire"), [blue]);
  return <primitive object={rig.group} />;
}

/**
 * Lightning: arcs jump between fingertips, an open or sideways palm holds a
 * ball of lightning, a pinch fires a forked beam, and a fist charges until it
 * opens and bursts.
 */
export function LightningField() {
  const rig = useRig(() => new LightningRig());
  useEffect(() => void (sceneStats.sim = "cel-shaded lightning"), []);
  return <primitive object={rig.group} />;
}
