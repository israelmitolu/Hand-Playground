"use client";

import { useThree } from "@react-three/fiber";
import { useEffect } from "react";
import type * as THREE from "three";
import { MAX_HANDS, worldUnit } from "@/lib/particles/handForces";
import { sceneStats } from "@/lib/particles/stats";
import { FistCharge } from "@/lib/vfx/handFx";
import { ParticleSim } from "./ParticleSim";
import {
  chargeLines,
  heldLevels,
  impact,
  MAX_BLASTS,
  PALETTES,
  placeShock,
  playSound,
  Rig,
  setCommon,
  shock,
  stepForces,
  useRig,
  type FrameState,
} from "./rig";

const MAX_STEP_DT = 1 / 30;

/** The particle simulation, plus charge lines per hand and a shockwave per blast. */
class StarRig extends Rig {
  readonly sim: ParticleSim;
  private readonly charge = new FistCharge();
  private readonly kick = new Float32Array(MAX_HANDS);
  private readonly since = new Float32Array(MAX_HANDS).fill(60);

  constructor(gl: THREE.WebGLRenderer, side: number, view: { width: number; height: number }) {
    super([
      ...Array.from({ length: MAX_HANDS }, () => chargeLines(PALETTES.stars)),
      ...Array.from({ length: MAX_BLASTS }, () => shock(PALETTES.stars)),
    ]);
    const U = worldUnit(view);
    this.sim = new ParticleSim(gl, side, { x: view.width / 2 / U, y: view.height / 2 / U });
    if (!this.sim.error) this.group.add(this.sim.mesh);
  }

  frame(state: FrameState, delta: number) {
    const { charge, forces, meshes, kick, since, sim } = this;
    const { dt, motion } = stepForces(forces, delta, state.size);
    const strength = charge.update(forces, dt) ? (charge.blasts.at(-1)?.strength ?? 1) : 0;
    if (strength) impact(0.8 + 0.4 * strength);
    playSound("light", heldLevels(forces, charge), strength);
    sceneStats.releases = charge.releases;
    this.act(charge);
    const time = state.clock.elapsedTime;

    for (let h = 0; h < MAX_HANDS; h++) {
      since[h] = since[h]! + dt;
      kick[h] = 0;
      // With reduced motion the fist simply opens back into the galaxy.
      if (charge.released[h] && motion === 1) {
        kick[h] = 0.55 + 0.45 * strength;
        since[h] = 0;
      }
      const lines = meshes[h]!;
      lines.position.set(forces.palm[h * 2]!, forces.palm[h * 2 + 1]!, 0);
      lines.scale.setScalar(forces.size[h]! * 5);
      const k = charge.charge[h]! * forces.state[h * 4 + 2]!;
      lines.visible = k > 0.01;
      setCommon(lines, time, motion).uCharge!.value = k;
    }
    for (let i = 0; i < MAX_BLASTS; i++) placeShock(meshes[MAX_HANDS + i]!, charge.blasts[i], time);

    // Short steps keep the springs stable when frames are slow.
    const U = worldUnit(state.size);
    const half = { x: state.size.width / 2 / U, y: state.size.height / 2 / U };
    sim.setScale(U);
    const steps = Math.max(1, Math.ceil(dt / MAX_STEP_DT));
    const simTime = motion === 0 ? 1 : time;
    for (let i = 0; i < steps; i++) {
      sim.step(dt / steps, simTime - dt + ((i + 1) * dt) / steps, half, forces, { charge: charge.charge, kick, since }, motion);
      kick.fill(0);
    }
  }

  override dispose() {
    super.dispose();
    this.sim.dispose();
  }
}

/**
 * Particles: a cluster of stars circles each fingertip, a pinch brings them
 * together, and a fist winds them into a ring until the hand opens and they go
 * off across the whole screen, then come back to the fingers.
 */
export function StarField({ side, onError }: { side: number; onError: (detail: string) => void }) {
  const gl = useThree((s) => s.gl);
  const size = useThree((s) => s.size);
  const rig = useRig(() => new StarRig(gl, side, size));
  useEffect(() => {
    const { sim } = rig;
    sceneStats.particles = sim.error ? 0 : sim.count;
    sceneStats.sim = `${sceneStats.particles.toLocaleString("en")} particles`;
    sceneStats.dataType = sim.dataType;
    if (sim.error) onError(`[particles] ${sim.error}`);
  }, [rig, onError]);
  return <primitive object={rig.group} />;
}
