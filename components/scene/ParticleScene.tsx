"use client";

import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { Bloom, EffectComposer } from "@react-three/postprocessing";
import { Component, useEffect, useState, type ReactNode } from "react";
import type { WebGLRenderer } from "three";
import { readFrame } from "@/lib/hands/latest";
import { HandForces, worldUnit } from "@/lib/particles/handForces";
import { QualityGovernor, TIERS, type Tier } from "@/lib/perf/quality";
import { sceneStats } from "@/lib/particles/stats";
import { useUI, type Effect } from "@/lib/store";
import { FluidSim } from "./FluidSim";
import { ParticleSim } from "./ParticleSim";
import { LIGHT } from "./shaders";
import { OrbField, ToonFireField } from "./VfxFields";

const MAX_STEP_DT = 1 / 15;
const MAX_FRAME_DT = 0.1;

/** Reduced motion: drift and flicker run at this fraction, and bursts are off. */
const REDUCED_MOTION = 0.25;

/** Per-frame inputs both fields share. */
function frameInputs() {
  const ui = useUI.getState();
  return {
    motion: ui.reducedMotion ? REDUCED_MOTION : 1,
    opts: { burst: !ui.reducedMotion, mirrored: ui.mirrored },
  };
}

/** Remounted (key) when the effect or tier changes: each has its own simulation. */
function Field({ side }: { side: number }) {
  const gl = useThree((s) => s.gl);
  const size = useThree((s) => s.size);
  const [sim] = useState(() => {
    const U = worldUnit(size);
    return new ParticleSim(gl, side, { x: size.width / 2 / U, y: size.height / 2 / U }, LIGHT);
  });
  const [forces] = useState(() => new HandForces());

  useEffect(() => {
    sceneStats.particles = sim.error ? 0 : sim.count;
    sceneStats.sim = `${sceneStats.particles.toLocaleString("en")} particles`;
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
    // Keep simulated time equal to real time down to ~10 fps by sub-stepping
    // (each step ≤ 1/15 s, stable for these springs). Beyond that, clamp: after
    // a stall (hidden tab, GC) a huge step would fling particles off screen.
    const elapsed = Math.min(delta, MAX_FRAME_DT);
    const steps = Math.max(1, Math.ceil(elapsed / MAX_STEP_DT));
    const dt = elapsed / steps;
    const { motion, opts } = frameInputs();
    forces.update(readFrame(), elapsed, state.size, opts);
    sceneStats.bursts = forces.bursts;
    sim.setScale(2, state.viewport.dpr, U);
    const half = { x: width / 2 / U, y: height / 2 / U };
    const t0 = state.clock.elapsedTime - elapsed;
    for (let i = 0; i < steps; i++) {
      sim.step(dt, t0 + (i + 1) * dt, half, forces, motion);
      // The burst is an impulse: apply it on the first sub-step only.
      if (i === 0) forces.burst.fill(0);
    }
  });

  return sim.error ? null : <primitive object={sim.points} />;
}

/** Ink: a fluid simulation stirred by the hands. */
function InkField({ fluidRes, dyeRes }: { fluidRes: number; dyeRes: number }) {
  const gl = useThree((s) => s.gl);
  const size = useThree((s) => s.size);
  const [sim] = useState(() => new FluidSim(gl, size.width, size.height, { simRes: fluidRes, dyeRes }));
  const [forces] = useState(() => new HandForces());

  useEffect(() => {
    sceneStats.particles = 0;
    sceneStats.sim = `fluid ${sim.sim.w}×${sim.sim.h}, dye ${sim.dyeSize.w}×${sim.dyeSize.h}`;
    sceneStats.dataType = "half";
    if (sim.error) {
      console.error(`[ink] ${sim.error}`);
      const ui = useUI.getState();
      ui.setNotice("This browser can’t run the ink effect, so fire is shown instead.");
      ui.setEffect("fire");
    }
    return () => sim.dispose();
  }, [sim]);

  useFrame((state, delta) => {
    if (sceneStats.paused) return;
    const elapsed = Math.min(delta, MAX_FRAME_DT);
    const { motion, opts } = frameInputs();
    forces.update(readFrame(), elapsed, state.size, opts);
    sceneStats.bursts = forces.bursts;
    const U = worldUnit(state.size);
    sim.step(elapsed, forces, { x: state.size.width / 2 / U, y: state.size.height / 2 / U }, motion);
  });

  return sim.error ? null : <primitive object={sim.mesh} />;
}

/** Orthographic camera in world units: one unit is half the shorter screen side. */
function WorldCamera() {
  useFrame((state) => {
    const U = worldUnit(state.size);
    if (state.camera.zoom !== U) {
      state.camera.zoom = U;
      state.camera.updateProjectionMatrix();
    }
  });
  return null;
}

function EffectField({ effect, tier }: { effect: Effect; tier: Tier }) {
  const q = TIERS[tier];
  switch (effect) {
    case "orb":
      return <OrbField />;
    case "fire":
      return <ToonFireField />;
    case "ink":
      return <InkField key={tier} fluidRes={q.fluidRes} dyeRes={q.dyeRes} />;
    case "light":
      return <Field key={tier} side={q.side} />;
  }
}

/** True when WebGL is drawn by a CPU rasteriser (SwiftShader, llvmpipe): start on the low tier. */
function isSoftwareGL(gl: WebGLRenderer): boolean {
  const ctx = gl.getContext();
  const ext = ctx.getExtension("WEBGL_debug_renderer_info");
  const name = String(ctx.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : ctx.RENDERER));
  return /swiftshader|llvmpipe|softpipe|software/i.test(name);
}

/**
 * Measures frame time and moves between quality tiers (see lib/perf/quality.ts).
 * Writes to the store only when the tier changes.
 */
function QualityWatch() {
  const gl = useThree((s) => s.gl);
  const [governor] = useState(() => {
    const ui = useUI.getState();
    if (!ui.tierFixed && isSoftwareGL(gl)) ui.setTier("low");
    return new QualityGovernor(useUI.getState().tier);
  });
  useFrame((_, delta) => {
    const ui = useUI.getState();
    if (sceneStats.paused || ui.tierFixed) return;
    const next = governor.frame(delta * 1000);
    if (next) {
      sceneStats.tierChanges = governor.changes;
      ui.setTier(next);
    }
  });
  return null;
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
  const effect = useUI((s) => s.effect);
  const tier: Tier = useUI((s) => s.tier);
  const q = TIERS[tier];
  return (
    <div className="scene" aria-hidden="true">
      <SceneBoundary>
        <Canvas
          orthographic
          dpr={[1, q.dpr]}
          gl={{ alpha: true, antialias: false, powerPreference: "high-performance" }}
          camera={{ position: [0, 0, 10], near: 0.1, far: 100 }}
          onCreated={({ gl }) => gl.setClearColor(0x000000, 0)}
        >
          <WorldCamera />
          <QualityWatch />
          <EffectField key={effect} effect={effect} tier={tier} />
          {q.bloom && (
            <EffectComposer multisampling={0}>
              <Bloom mipmapBlur luminanceThreshold={0.3} luminanceSmoothing={0.3} intensity={0.9} radius={0.45} />
            </EffectComposer>
          )}
        </Canvas>
      </SceneBoundary>
    </div>
  );
}
