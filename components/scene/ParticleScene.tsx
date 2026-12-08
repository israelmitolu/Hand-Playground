"use client";

import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { Component, useEffect, useState, type ReactNode } from "react";
import { readFrame } from "@/lib/hands/latest";
import { HandForces, worldUnit } from "@/lib/particles/handForces";
import { sceneStats } from "@/lib/particles/stats";
import { useUI } from "@/lib/store";
import { ParticleSim } from "./ParticleSim";

/** Particles per side of the simulation texture: 256² = 65,536. Quality tiers arrive in slice 4. */
const SIDE = 256;
const MAX_STEP_DT = 1 / 15;
const MAX_FRAME_DT = 0.1;

function Field() {
  const gl = useThree((s) => s.gl);
  const size = useThree((s) => s.size);
  const [sim] = useState(() => {
    const U = worldUnit(size);
    return new ParticleSim(gl, SIDE, { x: size.width / 2 / U, y: size.height / 2 / U });
  });
  const [forces] = useState(() => new HandForces());

  useEffect(() => {
    sceneStats.particles = sim.error ? 0 : sim.count;
    sceneStats.dataType = sim.dataType;
    if (sim.error) fallBack(`[particles] ${sim.error}`);
    return () => {
      sim.dispose();
      sceneStats.particles = 0;
    };
  }, [sim]);

  useFrame((state, delta) => {
    if (sceneStats.paused) return;
    const { width, height } = state.size;
    const U = worldUnit(state.size);
    if (state.camera.zoom !== U) {
      state.camera.zoom = U;
      state.camera.updateProjectionMatrix();
    }
    // Keep simulated time equal to real time down to ~10 fps by sub-stepping
    // (each step ≤ 1/15 s, stable for these springs). Beyond that, clamp: after
    // a stall (hidden tab, GC) a huge step would fling particles off screen.
    const elapsed = Math.min(delta, MAX_FRAME_DT);
    const steps = Math.max(1, Math.ceil(elapsed / MAX_STEP_DT));
    const dt = elapsed / steps;
    forces.update(readFrame(), elapsed, state.size);
    sceneStats.bursts = forces.bursts;
    sim.setScale(2, state.viewport.dpr, U);
    const half = { x: width / 2 / U, y: height / 2 / U };
    for (let i = 0; i < steps; i++) {
      sim.step(dt, state.clock.elapsedTime, half, forces);
      // The burst is an impulse: apply it on the first sub-step only.
      if (i === 0) forces.burst.fill(0);
    }
  });

  return sim.error ? null : <primitive object={sim.points} />;
}

/** If WebGL can't run the particles, say so and show the skeleton instead. */
function fallBack(detail: unknown) {
  console.error(detail);
  const ui = useUI.getState();
  ui.setNotice("This browser can’t run the particle effect, so the hand skeleton is shown instead.");
  if (!ui.showSkeleton) ui.toggleSkeleton();
}

class SceneBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  override componentDidCatch(err: unknown) {
    fallBack(err);
  }
  override render() {
    return this.state.failed ? null : this.props.children;
  }
}

export default function ParticleScene() {
  return (
    <div className="scene" aria-hidden="true">
      <SceneBoundary>
        <Canvas
          orthographic
          dpr={[1, 2]}
          gl={{ alpha: true, antialias: false, powerPreference: "high-performance" }}
          camera={{ position: [0, 0, 10], near: 0.1, far: 100 }}
          onCreated={({ gl }) => gl.setClearColor(0x000000, 0)}
        >
          <Field />
        </Canvas>
      </SceneBoundary>
    </div>
  );
}
