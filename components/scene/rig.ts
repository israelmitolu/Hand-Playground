"use client";

import { useFrame } from "@react-three/fiber";
import { useEffect, useState } from "react";
import * as THREE from "three";
import { readFrame } from "@/lib/hands/latest";
import { HandForces, MAX_HANDS } from "@/lib/particles/handForces";
import { sceneStats } from "@/lib/particles/stats";
import { audioContext } from "@/lib/sfx/context";
import type { Sides } from "@/lib/sfx/blast";
import { SoundEngine, type Levels, type SoundKind } from "@/lib/sfx/engine";
import { pointerState } from "@/lib/hands/pointer";
import { useUI } from "@/lib/store";
import { acting } from "@/lib/vfx/acting";
import { SHOCK_LIFE, type FistCharge, type Blast } from "@/lib/vfx/handFx";
import type { WandController } from "@/lib/vfx/spells";
import { CHARGE_FRAG, SHOCK_FRAG, VFX_VERT } from "./toonShaders";

/** What every effect is built from: quads, palettes, shockwaves, the impact frame, sound and the per-frame loop. */

const MAX_FRAME_DT = 0.1;
export const REDUCED_MOTION = 0.25;

type UniformValue = number | THREE.Vector2 | THREE.Vector3;
export const rgb = (r: number, g: number, b: number) => new THREE.Vector3(r, g, b);

/** Each effect's colours for the shared shockwave and charge-line shaders. */
export const PALETTES = {
  orb: { ringA: rgb(0.22, 0.62, 1.0), ringB: rgb(0.72, 0.93, 1.0), lineA: rgb(0.22, 0.62, 1.0), lineB: rgb(0.72, 0.93, 1.0) },
  fire: { ringA: rgb(1.0, 0.47, 0.07), ringB: rgb(1.0, 0.8, 0.2), lineA: rgb(0.9, 0.16, 0.07), lineB: rgb(1.0, 0.8, 0.2) },
  blue: { ringA: rgb(0.16, 0.6, 1.0), ringB: rgb(0.55, 0.9, 1.0), lineA: rgb(0.07, 0.28, 0.92), lineB: rgb(0.55, 0.9, 1.0) },
  chidori: { ringA: rgb(0.16, 0.42, 1.0), ringB: rgb(0.75, 0.9, 1.0), lineA: rgb(0.2, 0.5, 1.0), lineB: rgb(0.85, 0.95, 1.0) },
  spells: { ringA: rgb(1.0, 0.72, 0.18), ringB: rgb(1.0, 0.93, 0.6), lineA: rgb(1.0, 0.62, 0.1), lineB: rgb(1.0, 0.93, 0.6) },
  stun: { ringA: rgb(1.0, 0.14, 0.1), ringB: rgb(1.0, 0.7, 0.55), lineA: rgb(1.0, 0.14, 0.1), lineB: rgb(1.0, 0.7, 0.55) },
  stars: { ringA: rgb(0.75, 0.3, 1.0), ringB: rgb(1.0, 0.75, 0.95), lineA: rgb(0.55, 0.3, 1.0), lineB: rgb(1.0, 0.8, 0.9) },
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
export function quad(frag: string, extra: Record<string, UniformValue>, order: number, anchor?: "bottom" | "left") {
  const geo = new THREE.PlaneGeometry(1, 1);
  if (anchor === "bottom") geo.translate(0, 0.5, 0);
  if (anchor === "left") geo.translate(0.5, 0, 0);
  const mesh = new THREE.Mesh(geo, material(frag, extra));
  mesh.frustumCulled = false;
  mesh.renderOrder = order;
  mesh.visible = false;
  return mesh;
}

export const u = (m: THREE.Mesh) => (m.material as THREE.ShaderMaterial).uniforms;

/**
 * The release: an anime impact frame (the whole stage inverts for a few
 * frames) and a short screen shake. Not with reduced motion.
 */
export function impact(strength = 1) {
  const ui = useUI.getState();
  // On the homepage only for the visitor's own: it shouldn't flash and jump by itself.
  if (ui.reducedMotion || (ui.backdrop && !pointerState.driving)) return;
  const stage = document.querySelector<HTMLElement>(".stage");
  if (!stage) return;
  // A mouse flicks the wand far more often than a hand does: on the homepage a bolt only shakes the page.
  if (!ui.backdrop || strength > 0.5) {
    stage.dataset.impact = "true";
    window.setTimeout(() => delete stage.dataset.impact, 90);
  }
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

/** Per-frame hand input. */
export function stepForces(forces: HandForces, delta: number, size: { width: number; height: number }) {
  const ui = useUI.getState();
  const dt = Math.min(delta, MAX_FRAME_DT);
  forces.update(readFrame(), dt, size, { burst: !ui.reducedMotion, mirrored: ui.mirrored });
  sceneStats.bursts = forces.bursts;
  // With reduced motion the homepage is a still picture until the visitor steers it.
  return { dt, motion: ui.reducedMotion ? (ui.backdrop && !pointerState.driving ? 0 : REDUCED_MOTION) : 1 };
}

/** The explosions are rendered in a worker, so turning sound on doesn't stall the picture. */
function startEngine(ctx: AudioContext): SoundEngine {
  const sound = new SoundEngine(ctx);
  const worker = new Worker(new URL("../../lib/sfx/blast.worker.ts", import.meta.url));
  worker.onmessage = (e: MessageEvent<{ kind: SoundKind; sides: Sides }>) => sound.setBlast(e.data.kind, e.data.sides);
  worker.postMessage(ctx.sampleRate);
  return sound;
}

let engine: { ctx: AudioContext; sound: SoundEngine } | null = null;

/** Drives the sound from the same values as the visuals. `released`: strength of an explosion this frame, else 0. */
export function playSound(kind: SoundKind, levels: Levels, released: number) {
  const ctx = audioContext();
  const ui = useUI.getState();
  if (!ctx || !ui.sound || ui.backdrop || ctx.state !== "running") return engine?.sound.silence();
  if (engine?.ctx !== ctx) engine = { ctx, sound: startEngine(ctx) };
  engine.sound.set(kind, levels);
  if (released > 0) engine.sound.release(kind, released);
}

/** The stronger hand's value. */
export const strongest = (of: (h: number) => number) => Math.max(...Array.from({ length: MAX_HANDS }, (_, h) => of(h)));

export interface FrameState {
  size: { width: number; height: number };
  clock: { elapsedTime: number };
}

/** Owns a group of effect quads; no React in here. */
export abstract class Rig {
  readonly group = new THREE.Group();
  protected readonly forces = new HandForces();
  constructor(protected readonly meshes: THREE.Mesh[]) {
    meshes.forEach((m) => this.group.add(m));
  }
  /** For rigs that build their quads after super(): added here, they are drawn and disposed of too. */
  protected add(...meshes: THREE.Mesh[]) {
    this.meshes.push(...meshes);
    this.group.add(...meshes);
  }
  abstract frame(state: FrameState, delta: number): void;
  /** Tells the rest of the page what this effect is doing (lib/vfx/acting.ts). */
  protected act(charge: FistCharge, wand: WandController | null = null) {
    acting.forces = this.forces;
    acting.charge = charge;
    acting.wand = wand;
  }
  dispose() {
    if (acting.forces === this.forces) acting.forces = acting.charge = acting.wand = null;
    engine?.sound.silence();
    for (const m of this.meshes) {
      m.geometry.dispose();
      (m.material as THREE.Material).dispose();
    }
  }
}

/** Shockwave quad in a palette. */
export const shock = (pal: Palette) => quad(SHOCK_FRAG, { uAge: 0, uStrength: 1, uColA: pal.ringA, uColB: pal.ringB }, 1);
/** Charge-line quad in a palette. */
export const chargeLines = (pal: Palette) => quad(CHARGE_FRAG, { uCharge: 0, uColA: pal.lineA, uColB: pal.lineB }, 0);

export function setCommon(m: THREE.Mesh, time: number, motion: number) {
  const un = u(m);
  un.uTime!.value = motion === 0 ? 1 : time;
  un.uMotion!.value = motion;
  return un;
}

/** A shockwave from a release: visible for its first 0.7 s. */
export function placeShock(m: THREE.Mesh, b: Blast | undefined, time: number) {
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
export function handState(f: HandForces, charge: FistCharge, h: number) {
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

/** Sound levels for effects that hold something: held in a palm or fist, charging, or fired from a pinch. */
export function heldLevels(f: HandForces, charge: FistCharge): Levels {
  const present = (h: number) => f.state[h * 4]!;
  return {
    hold: strongest((h) => present(h) * Math.max(f.open[h]!, f.state[h * 4 + 2]!)),
    charge: strongest((h) => charge.charge[h]!),
    jet: strongest((h) => present(h) * f.state[h * 4 + 1]!),
  };
}

export const MAX_BLASTS = 3;

export const smoothstep = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

export function useRig<T extends Rig>(make: () => T) {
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
