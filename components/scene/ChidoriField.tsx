"use client";

import { useEffect } from "react";
import * as THREE from "three";
import { MAX_HANDS } from "@/lib/particles/handForces";
import { sceneStats } from "@/lib/particles/stats";
import { BoltBatch, Crown, type BoltStyle } from "@/lib/vfx/bolts";
import { CHARGE_TUNING, FistCharge } from "@/lib/vfx/handFx";
import {
  handState,
  heldLevels,
  impact,
  MAX_BLASTS,
  PALETTES,
  placeShock,
  playSound,
  quad,
  Rig,
  setCommon,
  shock,
  smoothstep,
  stepForces,
  useRig,
  type FrameState,
} from "./rig";
import { ARC_FRAG, ARC_VERT, BLAZE_FRAG } from "./toonShaders";

/** Bolts are re-struck this many times a second. */
const STRIKES = 15;
const MAX_SEGMENTS = 9000;

function arcMesh(batch: BoltBatch) {
  const quadGeo = new THREE.PlaneGeometry(1, 1);
  const geo = new THREE.InstancedBufferGeometry();
  geo.index = quadGeo.index;
  geo.setAttribute("position", quadGeo.getAttribute("position"));
  const attr = (array: Float32Array) => new THREE.InstancedBufferAttribute(array, 4).setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute("iSeg", attr(batch.seg));
  geo.setAttribute("iInfo", attr(batch.info));
  geo.instanceCount = 0;
  const mesh = new THREE.Mesh(
    geo,
    new THREE.ShaderMaterial({
      vertexShader: ARC_VERT,
      fragmentShader: ARC_FRAG,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      premultipliedAlpha: true,
      // The brighter of the two, not the sum: overlapping glows don't pile up.
      blending: THREE.CustomBlending,
      blendEquation: THREE.MaxEquation,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneFactor,
    }),
  );
  mesh.frustumCulled = false;
  mesh.renderOrder = 5;
  return mesh;
}

/** A blaze per hand, then per release a flash and a shockwave; every bolt is in one instanced mesh. */
class ChidoriRig extends Rig {
  private readonly charge = new FistCharge();
  private readonly batch: BoltBatch;
  private readonly arcs: THREE.Mesh;
  private readonly crowns = Array.from({ length: MAX_HANDS }, () => new Crown(16));
  private readonly bursts = Array.from({ length: MAX_BLASTS }, () => new Crown(18));
  private sinceStrike = Infinity;

  constructor() {
    const batch = new BoltBatch(MAX_SEGMENTS);
    const arcs = arcMesh(batch);
    super([
      ...Array.from({ length: MAX_HANDS }, () => quad(BLAZE_FRAG, { uIntensity: 0, uCore: 0.2 }, 3)),
      ...Array.from({ length: MAX_BLASTS }, () => [quad(BLAZE_FRAG, { uIntensity: 0, uCore: 0.2 }, 4), shock(PALETTES.chidori)]).flat(),
      arcs,
    ]);
    this.batch = batch;
    this.arcs = arcs;
  }

  frame(state: FrameState, delta: number) {
    const { charge, forces, meshes } = this;
    const { dt, motion } = stepForces(forces, delta, state.size);
    const strength = charge.update(forces, dt) ? (charge.blasts.at(-1)?.strength ?? 1) : 0;
    if (strength) impact(0.8 + 0.4 * strength);
    playSound("chidori", heldLevels(forces, charge), strength);
    sceneStats.releases = charge.releases;
    const time = state.clock.elapsedTime;
    const blaze = (m: THREE.Mesh, x: number, y: number, size: number, intensity: number, core: number) => {
      m.visible = intensity > 0.01;
      m.position.set(x, y, 0);
      m.scale.setScalar(size);
      const un = setCommon(m, time, motion);
      un.uIntensity!.value = intensity;
      un.uCore!.value = core;
    };

    // New bolts 15 times a second, at once on a release; slower with reduced
    // motion, and only once for a still picture.
    this.sinceStrike += dt * Math.max(motion, 0.2);
    const strike = strength > 0 || (this.sinceStrike >= 1 / STRIKES && (motion > 0 || this.batch.count === 0));
    if (strike) {
      this.sinceStrike = 0;
      this.batch.clear();
    }

    for (let h = 0; h < MAX_HANDS; h++) {
      const st = handState(forces, charge, h);
      const { S, present, pinch, fist, open } = st;
      const c = st.charge;
      // In the palm, on top of a sideways hand, or round the fist.
      const x = st.px + (st.tx - st.px) * st.side * (1 - fist);
      const y = st.py + (st.ty + S * 0.35 - st.py) * st.side * (1 - fist);
      const held = present * Math.max(open * (1 - pinch), fist, st.held);
      blaze(meshes[h]!, x, y, S * (4.2 + 3.2 * c), held, 0.1 + 0.07 * c);
      if (!strike) continue;

      if (held > 0.05) {
        const style: BoltStyle = { width: S * (0.015 + 0.012 * c), glow: S * (0.14 + 0.08 * c), bright: held, rough: 0.2, branches: 3, depth: 2, taper: 0.35 };
        this.crowns[h]!.draw(this.batch, x, y, S * (1.7 + 2.3 * c) * (0.4 + 0.6 * held), 0.6 + 0.4 * c, style);
      }
      // Fingers: arcs run between neighbouring tips.
      const arcs = present * (1 - pinch) * (1 - fist);
      if (arcs > 0.2) {
        for (let f = 0; f < 4; f++) {
          if (Math.random() > 0.75 * motion + 0.25) continue;
          const i = (h * 5 + f) * 2;
          this.batch.strike(forces.tips[i]!, forces.tips[i + 1]!, forces.tips[i + 2]!, forces.tips[i + 3]!, {
            width: S * 0.013, glow: S * 0.1, bright: arcs, rough: 0.22, branches: 1, depth: 1, taper: 1,
          });
        }
      }
      // Pinch: a spear of lightning thrown away from the palm.
      const beam = present * pinch;
      if (beam > 0.1) {
        const a = Math.atan2(st.qy - st.py, st.qx - st.px);
        for (let k = 0; k < 3; k++) {
          const b = a + (Math.random() - 0.5) * 0.22;
          const l = S * (k ? 3.4 : 5.2) * beam;
          this.batch.strike(st.qx, st.qy, st.qx + Math.cos(b) * l, st.qy + Math.sin(b) * l, {
            width: S * (k ? 0.02 : 0.045), glow: S * 0.28, bright: 1, rough: 0.1, branches: 5, depth: 2, taper: 0.4,
          });
        }
      }
    }

    for (let i = 0; i < MAX_BLASTS; i++) {
      const flash = meshes[MAX_HANDS + i * 2]!;
      const b = charge.blasts[i];
      placeShock(meshes[MAX_HANDS + i * 2 + 1]!, b, time);
      if (!b) {
        flash.visible = false;
        continue;
      }
      const t = b.age / CHARGE_TUNING.blastLife;
      const power = 0.55 + 0.45 * b.strength;
      blaze(flash, b.x, b.y, b.size * 13 * power, 1 - smoothstep(0.25, 0.8, t), 0.2 * (1 - t));
      const left = 1 - smoothstep(0.35, 0.85, t);
      if (strike && left > 0.05) {
        // Thrown out to well past the screen's edge, thinning as it dies.
        this.bursts[i]!.draw(this.batch, b.x, b.y, b.size * 8 * power * (0.6 + 0.4 * Math.min(1, t * 5)), 0.4 + 0.6 * left, {
          width: b.size * 0.044 * left, glow: b.size * 0.3, bright: left, rough: 0.17, branches: 4, depth: 2, taper: 0.4,
        });
      }
    }

    if (strike) {
      const geo = this.arcs.geometry as THREE.InstancedBufferGeometry;
      geo.instanceCount = this.batch.count;
      for (const name of ["iSeg", "iInfo"]) {
        const attr = geo.getAttribute(name) as THREE.InstancedBufferAttribute;
        attr.clearUpdateRanges();
        attr.addUpdateRange(0, this.batch.count * 4);
        attr.needsUpdate = true;
      }
    }
  }
}

/**
 * Chidori: an open or sideways palm holds a blinding ball of lightning with
 * branching bolts, a pinch throws a spear of it, and a fist charges it until
 * the hand opens and it bursts.
 */
export function ChidoriField() {
  const rig = useRig(() => new ChidoriRig());
  useEffect(() => void (sceneStats.sim = "chidori"), []);
  return <primitive object={rig.group} />;
}
