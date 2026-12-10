import * as THREE from "three";
import { GPUComputationRenderer, type Variable } from "three/examples/jsm/misc/GPUComputationRenderer.js";
import type { HandForces } from "@/lib/particles/handForces";
import { MAX_HANDS } from "@/lib/particles/handForces";
import { POSITION_FRAG, STREAK_FRAG, STREAK_VERT, VELOCITY_FRAG } from "./shaders";

const v2 = (n: number) => Array.from({ length: n }, () => new THREE.Vector2());
const v4 = (n: number) => Array.from({ length: n }, () => new THREE.Vector4());

/** What the particles need to know about charging, per hand. */
export interface ChargeInput {
  charge: ArrayLike<number>;
  /** Strength of a blast starting on this step, else 0. */
  kick: ArrayLike<number>;
  /** Seconds since the hand's last blast. */
  since: ArrayLike<number>;
}

/**
 * side × side particles simulated on the GPU (GPUComputationRenderer ping-pong
 * float textures) and drawn as additive streaks. No React in here.
 */
export class ParticleSim {
  readonly mesh: THREE.Mesh;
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
  constructor(renderer: THREE.WebGLRenderer, side: number, halfView: { x: number; y: number } = { x: 1, y: 1 }) {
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
    }
    this.velVar = gpu.addVariable("textureVelocity", VELOCITY_FRAG, gpu.createTexture());
    this.posVar = gpu.addVariable("texturePosition", POSITION_FRAG, pos0);
    gpu.setVariableDependencies(this.velVar, [this.posVar, this.velVar]);
    gpu.setVariableDependencies(this.posVar, [this.posVar, this.velVar]);
    // The hand uniforms are shared with the drawing material.
    const hands = {
      uHand: { value: v4(MAX_HANDS) },
      uCharge: { value: v4(MAX_HANDS) },
      uPalm: { value: v2(MAX_HANDS) },
      uTips: { value: v4(MAX_HANDS * 5) },
    };
    Object.assign(this.velVar.material.uniforms, {
      ...hands,
      uTime: { value: 0 },
      uDt: { value: 0 },
      uView: { value: new THREE.Vector2(1, 1) },
      tRest: { value: this.restTex },
      uPinch: { value: v2(MAX_HANDS) },
      uMotion: { value: 1 },
    });
    this.posVar.material.uniforms.uDt = this.velVar.material.uniforms.uDt!;
    this.error = gpu.init();
    this.gpu = gpu;

    const quad = new THREE.PlaneGeometry(1, 1);
    const geometry = new THREE.InstancedBufferGeometry();
    geometry.index = quad.index;
    geometry.setAttribute("position", quad.getAttribute("position"));
    geometry.instanceCount = this.count;
    const ref = new Float32Array(this.count * 2);
    for (let i = 0; i < this.count; i++) {
      ref[i * 2] = ((i % side) + 0.5) / side;
      ref[i * 2 + 1] = (Math.floor(i / side) + 0.5) / side;
    }
    geometry.setAttribute("ref", new THREE.InstancedBufferAttribute(ref, 2));

    this.material = new THREE.ShaderMaterial({
      vertexShader: STREAK_VERT,
      fragmentShader: STREAK_FRAG,
      uniforms: {
        ...hands,
        tPos: { value: null },
        tVel: { value: null },
        tRest: { value: this.restTex },
        uSize: { value: 0.003 },
        uDensity: { value: 1 },
      },
      transparent: true,
      depthWrite: false,
      depthTest: false,
      blending: THREE.CustomBlending,
      blendEquation: THREE.AddEquation,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneFactor,
      premultipliedAlpha: true,
    });
    this.mesh = new THREE.Mesh(geometry, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 2;
  }

  /** Advances the simulation one step and points the renderer at the new state. */
  step(dt: number, time: number, halfView: { x: number; y: number }, forces: HandForces, input: ChargeInput, motion = 1): void {
    if (this.error) return;
    const u = this.velVar.material.uniforms;
    u.uTime!.value = time;
    u.uDt!.value = dt;
    u.uMotion!.value = motion;
    (u.uView!.value as THREE.Vector2).set(halfView.x, halfView.y);
    for (let h = 0; h < MAX_HANDS; h++) {
      const s = forces.state;
      (u.uHand!.value as THREE.Vector4[])[h]!.set(s[h * 4]!, s[h * 4 + 1]!, s[h * 4 + 2]!, forces.size[h]!);
      (u.uCharge!.value as THREE.Vector4[])[h]!.set(input.charge[h]!, input.kick[h]!, input.since[h]!, forces.open[h]!);
      (u.uPinch!.value as THREE.Vector2[])[h]!.set(forces.pinchPoint[h * 2]!, forces.pinchPoint[h * 2 + 1]!);
      (u.uPalm!.value as THREE.Vector2[])[h]!.set(forces.palm[h * 2]!, forces.palm[h * 2 + 1]!);
    }
    for (let i = 0; i < MAX_HANDS * 5; i++) {
      const { tips, tipVel } = forces;
      (u.uTips!.value as THREE.Vector4[])[i]!.set(tips[i * 2]!, tips[i * 2 + 1]!, tipVel[i * 2]!, tipVel[i * 2 + 1]!);
    }
    this.gpu.compute();
    this.material.uniforms.tPos!.value = this.gpu.getCurrentRenderTarget(this.posVar).texture;
    this.material.uniforms.tVel!.value = this.gpu.getCurrentRenderTarget(this.velVar).texture;
  }

  /**
   * Star size stays constant in CSS px, so it is set from the world unit. Looks
   * were tuned at 65,536 particles with a unit of 450 px (a 1440×900 window):
   * fewer particles draw brighter, and a smaller screen, which packs them
   * closer, draws each one fainter.
   */
  setScale(unitPx: number): void {
    this.material.uniforms.uSize!.value = 1.25 / unitPx;
    const countFactor = Math.min(2.5, Math.sqrt(65536 / this.count));
    const areaFactor = Math.min(1.5, Math.max(0.45, unitPx / 450));
    this.material.uniforms.uDensity!.value = countFactor * areaFactor;
  }

  dispose(): void {
    this.gpu.dispose();
    this.restTex.dispose();
    this.mesh.geometry.dispose();
    this.material.dispose();
  }
}
