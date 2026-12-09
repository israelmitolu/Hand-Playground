"use client";

import { useFrame } from "@react-three/fiber";
import { useEffect, useState } from "react";
import * as THREE from "three";
import { readFrame } from "@/lib/hands/latest";
import { HandForces, MAX_HANDS } from "@/lib/particles/handForces";
import { sceneStats } from "@/lib/particles/stats";
import { useUI } from "@/lib/store";
import { FIRE_TUNING, FireController, ORB_TUNING, OrbController } from "@/lib/vfx/handFx";
import {
  FIREBALL_FRAG,
  FLAME_FRAG,
  JET_FRAG,
  ORB_EXTENT,
  ORB_FRAG,
  SHOCK_FRAG,
  VFX_VERT,
} from "./toonShaders";

const MAX_FRAME_DT = 0.1;
const REDUCED_MOTION = 0.25;

function material(fragmentShader: string, extra: Record<string, number> = {}) {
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
function quad(frag: string, extra: Record<string, number>, order: number, anchor?: "bottom" | "left") {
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
  if (useUI.getState().reducedMotion) return;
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
  forces.update(readFrame(), dt, size, { burst: !ui.reducedMotion, mirrored: ui.mirrored });
  sceneStats.bursts = forces.bursts;
  return { dt, motion: ui.reducedMotion ? REDUCED_MOTION : 1 };
}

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
    for (const m of this.meshes) {
      m.geometry.dispose();
      (m.material as THREE.Material).dispose();
    }
  }
}

class OrbRig extends Rig {
  private readonly orb = new OrbController();
  constructor() {
    super([
      ...Array.from({ length: MAX_HANDS }, () => quad(ORB_FRAG, { uCharge: 0 }, 2)),
      ...Array.from({ length: 4 }, () => quad(SHOCK_FRAG, { uAge: 0, uStrength: 1 }, 1)),
    ]);
  }

  frame(state: FrameState, delta: number) {
    const { orb, meshes } = this;
    const { dt, motion } = stepForces(this.forces, delta, state.size);
    if (orb.update(this.forces, dt)) impact(0.8 + 0.4 * (orb.shocks.at(-1)?.strength ?? 1));
    sceneStats.releases = orb.releases;
    const time = state.clock.elapsedTime;
    for (let h = 0; h < MAX_HANDS; h++) {
      const m = meshes[h]!;
      const r = orb.radius[h]!;
      m.visible = r > 0;
      if (!m.visible) continue;
      m.position.set(orb.x[h]!, orb.y[h]!, 0);
      m.scale.setScalar(r * 2 * ORB_EXTENT);
      const un = u(m);
      un.uTime!.value = time;
      un.uMotion!.value = motion;
      un.uCharge!.value = orb.charge[h]!;
    }
    for (let i = 0; i < 4; i++) {
      const m = meshes[MAX_HANDS + i]!;
      const s = orb.shocks[i];
      m.visible = !!s;
      if (!s) continue;
      m.position.set(s.x, s.y, 0);
      m.scale.setScalar(s.size * 5 * (0.6 + 0.4 * s.strength));
      const un = u(m);
      un.uTime!.value = time;
      un.uAge!.value = s.age / ORB_TUNING.shockLife;
      un.uStrength!.value = s.strength;
    }
  }
}

/** Per hand: 5 fingertip flames, palm flame, fist flame, jet. Then the fireballs. */
const PER_HAND = 8;

class FireRig extends Rig {
  private readonly fire = new FireController();
  constructor() {
    super([
      ...Array.from({ length: MAX_HANDS }, () => [
        ...Array.from({ length: 5 }, () => quad(FLAME_FRAG, { uIntensity: 0, uHot: 0 }, 2, "bottom")),
        quad(FLAME_FRAG, { uIntensity: 0, uHot: 0 }, 1, "bottom"),
        quad(FLAME_FRAG, { uIntensity: 0, uHot: 1 }, 3, "bottom"),
        quad(JET_FRAG, { uIntensity: 0 }, 3, "left"),
      ]).flat(),
      ...Array.from({ length: 3 }, () => quad(FIREBALL_FRAG, { uAge: 0 }, 4)),
    ]);
  }

  frame(state: FrameState, delta: number) {
    const { fire, meshes, forces } = this;
    const { dt, motion } = stepForces(forces, delta, state.size);
    if (fire.update(forces, dt)) impact(1);
    sceneStats.releases = fire.launches;
    const time = state.clock.elapsedTime;
    const set = (m: THREE.Mesh, intensity: number) => {
      m.visible = intensity > 0.01;
      const un = u(m);
      un.uTime!.value = time;
      un.uMotion!.value = motion;
      un.uIntensity!.value = intensity;
    };

    for (let h = 0; h < MAX_HANDS; h++) {
      const o = h * PER_HAND;
      const present = forces.state[h * 4]!;
      const pinch = forces.state[h * 4 + 1]!;
      const fist = forces.state[h * 4 + 2]!;
      const open = forces.open[h]!;
      const S = forces.size[h]!;
      const px = forces.palm[h * 2]!;
      const py = forces.palm[h * 2 + 1]!;

      // Fingertips: small flames, gone while pinching (the jet takes over) or in a fist.
      // Smaller with an open palm, where the palm flame is the main shape.
      const tipI = present * (1 - pinch) * (1 - fist) * (0.6 - 0.15 * open);
      for (let f = 0; f < 5; f++) {
        const m = meshes[o + f]!;
        m.position.set(forces.tips[(h * 5 + f) * 2]!, forces.tips[(h * 5 + f) * 2 + 1]! - S * 0.08, 0);
        m.scale.set(S * 0.55, S * 1.1, 1);
        set(m, tipI);
      }
      // Palm flame: an open hand holds a big one.
      const palm = meshes[o + 5]!;
      palm.position.set(px, py - S * 0.35, 0);
      palm.scale.set(S * 1.7, S * 3.0, 1);
      set(palm, present * open);
      // Fist: compact and hot.
      const fistM = meshes[o + 6]!;
      fistM.position.set(px, py - S * 0.6, 0);
      fistM.scale.set(S * 2.2, S * 2.6, 1);
      set(fistM, present * fist);
      // Pinch: a jet from the pinch point, away from the palm.
      const jet = meshes[o + 7]!;
      const qx = forces.pinchPoint[h * 2]!;
      const qy = forces.pinchPoint[h * 2 + 1]!;
      jet.position.set(qx, qy, 0);
      jet.rotation.z = Math.atan2(qy - py, qx - px);
      jet.scale.set(S * 4.5, S * 2, 1);
      set(jet, present * pinch);
    }

    for (let i = 0; i < 3; i++) {
      const m = meshes[MAX_HANDS * PER_HAND + i]!;
      const b = fire.fireballs[i];
      m.visible = !!b;
      if (!b) continue;
      m.position.set(b.x, b.y, 0);
      m.scale.setScalar(b.size * 6);
      const un = u(m);
      un.uTime!.value = time;
      un.uMotion!.value = motion;
      un.uAge!.value = b.age / FIRE_TUNING.fireballLife;
    }
  }
}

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

/** Orb: open palm charges a spinning energy sphere; a fist releases it as a shockwave. */
export function OrbField() {
  const rig = useRig(() => new OrbRig());
  useEffect(() => void (sceneStats.sim = "cel-shaded orb"), []);
  return <primitive object={rig.group} />;
}

/**
 * Fire: fingertips burn, an open palm holds a flame, a pinch is a
 * flamethrower, a fist burns hot, and opening from a fist throws a fireball.
 */
export function ToonFireField() {
  const rig = useRig(() => new FireRig());
  useEffect(() => void (sceneStats.sim = "cel-shaded fire"), []);
  return <primitive object={rig.group} />;
}
