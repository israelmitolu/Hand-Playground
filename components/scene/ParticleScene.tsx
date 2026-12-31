"use client";

import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { Bloom, EffectComposer } from "@react-three/postprocessing";
import { Component, useState, type ReactNode } from "react";
import type { WebGLRenderer } from "three";
import { worldUnit } from "@/lib/particles/handForces";
import { QualityGovernor, TIERS, type Tier } from "@/lib/perf/quality";
import { sceneStats } from "@/lib/particles/stats";
import { useUI, type Effect } from "@/lib/store";
import { ChidoriField } from "./ChidoriField";
import { SpellField } from "./SpellField";
import { StarField } from "./StarField";
import { OrbField, ToonFireField } from "./VfxFields";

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
    case "rasengan":
      return <OrbField />;
    case "fire":
      return <ToonFireField />;
    case "bluefire":
      return <ToonFireField blue />;
    case "chidori":
      return <ChidoriField />;
    case "spells":
      return <SpellField />;
    case "light":
      return <StarField key={tier} side={q.side} onError={fallBack} />;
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
