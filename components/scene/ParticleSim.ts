import * as THREE from "three";
import { GPUComputationRenderer, type Variable } from "three/examples/jsm/misc/GPUComputationRenderer.js";
import type { HandForces } from "@/lib/particles/handForces";
import { MAX_HANDS } from "@/lib/particles/handForces";
import { LIGHT, type ParticleShaders } from "./shaders";

const v2 = (n: number) => Array.from({ length: n }, () => new THREE.Vector2());
const v4 = (n: number) => Array.from({ length: n }, () => new THREE.Vector4());

/**
 * side × side particles simulated on the GPU (GPUComputationRenderer ping-pong
 * float textures) and drawn as additive points. No React in here.
 */
export class ParticleSim {
  readonly points: THREE.Points;
  readonly count: number;
  /** Non-null if the GPU can't run the simulation (no float render targets, no vertex textures). */
  readonly error: string | null;
  readonly dataType: "float" | "half";

  private readonly gpu: GPUComputationRenderer;
  private readonly velVar: Variable;
  private readonly posVar: Variable;
  private readonly material: THREE.ShaderMaterial;
  private readonly restTex: THREE.DataTexture;

  /** `halfView`: half the screen size in world units, so particles start spread over the whole screen. */
  constructor(
    renderer: THREE.WebGLRenderer,
    side: number,
    halfView: { x: number; y: number } = { x: 1, y: 1 },
    shaders: ParticleShaders = LIGHT,
  ) {
    this.count = side * side;
    const gpu = new GPUComputationRenderer(side, side, renderer);
    // Full float where the GPU can render to it; half float otherwise (older mobile GPUs).
    const fullFloat = renderer.extensions.has("EXT_color_buffer_float");
    gpu.setDataType(fullFloat ? THREE.FloatType : THREE.HalfFloatType);
    this.dataType = fullFloat ? "float" : "half";

    // Per particle: a scattered rest spot (xy in [-1,1]²) and two randoms (z, w).
    const rest = new Float32Array(this.count * 4);
    for (let i = 0; i < this.count; i++) {
      rest[i * 4] = Math.random() * 2 - 1;
      rest[i * 4 + 1] = Math.random() * 2 - 1;
      rest[i * 4 + 2] = Math.random();
      rest[i * 4 + 3] = Math.random();
    }
    this.restTex = new THREE.DataTexture(rest, side, side, THREE.RGBAFormat, THREE.FloatType);
    this.restTex.minFilter = this.restTex.magFilter = THREE.NearestFilter;
    this.restTex.needsUpdate = true;

    const pos0 = gpu.createTexture();
    const posData = pos0.image.data as Float32Array;
    for (let i = 0; i < this.count; i++) {
      posData[i * 4] = rest[i * 4]! * halfView.x;
      posData[i * 4 + 1] = rest[i * 4 + 1]! * halfView.y;
      // w: life for effects that respawn (fire). Start dead at random depths so spawning is staggered.
      posData[i * 4 + 3] = -Math.random();
    }
    const vel0 = gpu.createTexture();

    this.velVar = gpu.addVariable("textureVelocity", shaders.velocity, vel0);
    this.posVar = gpu.addVariable("texturePosition", shaders.position, pos0);
    gpu.setVariableDependencies(this.velVar, [this.posVar, this.velVar]);
    gpu.setVariableDependencies(this.posVar, [this.posVar, this.velVar]);
    Object.assign(this.velVar.material.uniforms, {
      uTime: { value: 0 },
      uDt: { value: 0 },
      uView: { value: new THREE.Vector2(1, 1) },
      tRest: { value: this.restTex },
      uTips: { value: v2(MAX_HANDS * 5) },
      uHand: { value: v4(MAX_HANDS) },
      uPinch: { value: v2(MAX_HANDS) },
      uPalm: { value: v2(MAX_HANDS) },
      uBurst: { value: new Array(MAX_HANDS).fill(0) },
      uMotion: { value: 1 },
    });
    // The position pass gets the same uniforms (fire respawns particles at fingertips there).
    Object.assign(this.posVar.material.uniforms, this.velVar.material.uniforms);
    this.error = gpu.init();
    this.gpu = gpu;

    const geometry = new THREE.BufferGeometry();
    const ref = new Float32Array(this.count * 2);
    for (let i = 0; i < this.count; i++) {
      ref[i * 2] = ((i % side) + 0.5) / side;
      ref[i * 2 + 1] = (Math.floor(i / side) + 0.5) / side;
    }
    geometry.setAttribute("position", new THREE.BufferAttribute(new Float32Array(this.count * 3), 3));
    geometry.setAttribute("ref", new THREE.BufferAttribute(ref, 2));

    this.material = new THREE.ShaderMaterial({
      vertexShader: shaders.vertex,
      fragmentShader: shaders.fragment,
      uniforms: {
        tPos: { value: null },
        tVel: { value: null },
        tRest: { value: this.restTex },
        uSize: { value: 2 * renderer.getPixelRatio() },
        uHand: { value: v4(MAX_HANDS) },
        uIsLeft: { value: new Array(MAX_HANDS).fill(0) },
        uDensity: { value: 1 },
      },
      transparent: true,
      depthWrite: false,
      depthTest: false,
      blending: THREE.AdditiveBlending,
      premultipliedAlpha: true,
    });
    this.points = new THREE.Points(geometry, this.material);
    this.points.frustumCulled = false;
  }

  /** Advances the simulation one step and points the renderer at the new state. */
  step(dt: number, time: number, halfView: { x: number; y: number }, forces: HandForces, motion = 1): void {
    if (this.error) return;
    const u = this.velVar.material.uniforms;
    u.uTime!.value = time;
    u.uDt!.value = dt;
    u.uMotion!.value = motion;
    (u.uView!.value as THREE.Vector2).set(halfView.x, halfView.y);
    const tips = u.uTips!.value as THREE.Vector2[];
    tips.forEach((t, i) => t.set(forces.tips[i * 2]!, forces.tips[i * 2 + 1]!));
    const hands = u.uHand!.value as THREE.Vector4[];
    const renderHands = this.material.uniforms.uHand!.value as THREE.Vector4[];
    for (let h = 0; h < MAX_HANDS; h++) {
      const s = forces.state;
      hands[h]!.set(s[h * 4]!, s[h * 4 + 1]!, s[h * 4 + 2]!, s[h * 4 + 3]!);
      renderHands[h]!.copy(hands[h]!);
      (u.uPinch!.value as THREE.Vector2[])[h]!.set(forces.pinchPoint[h * 2]!, forces.pinchPoint[h * 2 + 1]!);
      (u.uPalm!.value as THREE.Vector2[])[h]!.set(forces.palm[h * 2]!, forces.palm[h * 2 + 1]!);
      (u.uBurst!.value as number[])[h] = forces.burst[h]!;
      (this.material.uniforms.uIsLeft!.value as number[])[h] = forces.isLeft[h]!;
    }

    this.gpu.compute();
    this.material.uniforms.tPos!.value = this.gpu.getCurrentRenderTarget(this.posVar).texture;
    this.material.uniforms.tVel!.value = this.gpu.getCurrentRenderTarget(this.velVar).texture;
  }

  /**
   * Point size in CSS px, and brightness compensation. Looks were tuned at
   * 65,536 particles with a world unit of 450 px (a 1440×900 window). Fewer
   * particles each draw brighter; a smaller world unit (phones) packs the same
   * particles into fewer pixels, so each draws fainter.
   */
  setScale(cssPx: number, dpr: number, unitPx: number): void {
    this.material.uniforms.uSize!.value = cssPx * dpr;
    const countFactor = Math.min(2.5, Math.sqrt(65536 / this.count));
    // Floor at 0.3: below ~1/255 per particle, additive points vanish in an 8-bit canvas.
    const areaFactor = Math.min(1.5, Math.max(0.3, (unitPx / 450) ** 2));
    this.material.uniforms.uDensity!.value = countFactor * areaFactor;
  }

  dispose(): void {
    this.gpu.dispose();
    this.restTex.dispose();
    this.points.geometry.dispose();
    this.material.dispose();
  }
}
