"use client";

import { useEffect } from "react";
import type * as THREE from "three";
import { MAX_HANDS } from "@/lib/particles/handForces";
import { sceneStats } from "@/lib/particles/stats";
import { CHARGE_TUNING, FistCharge, OrbController } from "@/lib/vfx/handFx";
import {
  chargeLines,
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
  stepForces,
  strongest,
  u,
  useRig,
  type FrameState,
} from "./rig";
import { FIREBALL_FRAG, FLAME_FRAG, JET_FRAG, ORB_BURST_FRAG, ORB_EXTENT, ORB_FRAG } from "./toonShaders";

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
    this.act(fist);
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
    this.act(charge);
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
