import * as THREE from "three";
import type { HandForces } from "@/lib/particles/handForces";
import { MAX_HANDS } from "@/lib/particles/handForces";
import {
  ADVECTION_FRAG,
  BASE_VERT,
  CLEAR_FRAG,
  CURL_FRAG,
  DISPLAY_FRAG,
  DIVERGENCE_FRAG,
  GRADIENT_SUBTRACT_FRAG,
  PRESSURE_FRAG,
  SPLAT_FRAG,
  VORTICITY_FRAG,
} from "./fluidShaders";

/** Tunables. Velocities are in simulation texels per second. */
export const FLUID_TUNING = {
  pressureIterations: 20,
  curl: 25,
  velocityDissipation: 0.8,
  dyeDissipation: 1.8,
  pressureDecay: 0.8,
  /** Fingertip motion → fluid velocity. */
  tipForce: 1.2,
  /** Gaussian radii, in (shorter screen side)². */
  tipRadius: 0.0005,
  swirlRadius: 0.004,
  swirlSpeed: 260,
  suctionRadius: 0.012,
  suctionSpeed: -160,
  burstRadius: 0.012,
  /** Texels/s of outward push per world-unit/s of burst speed. */
  burstForce: 90,
  /** Ink left per screen-height of fingertip travel. */
  tipInk: 4,
  /** Ink per second while pinching. */
  pinchInk: 0.5,
} as const;

// Cyanotype palette, pushed a little more saturated so thin ink still reads.
const HAND_COLORS = [new THREE.Color(0.85, 0.9, 0.95), new THREE.Color(0.22, 0.56, 0.95)];
const PINCH_COLOR = new THREE.Color(0.95, 0.85, 0.22);

type Pass = "splat" | "advection" | "divergence" | "curl" | "vorticity" | "pressure" | "gradient" | "clear";

class DoubleTarget {
  read: THREE.WebGLRenderTarget;
  write: THREE.WebGLRenderTarget;
  constructor(make: () => THREE.WebGLRenderTarget) {
    this.read = make();
    this.write = make();
  }
  swap() {
    [this.read, this.write] = [this.write, this.read];
  }
  dispose() {
    this.read.dispose();
    this.write.dispose();
  }
}

/** Grid size with `res` cells on the shorter side. */
function gridSize(res: number, width: number, height: number) {
  const aspect = width / height;
  const long = Math.round(res * Math.max(aspect, 1 / aspect));
  return aspect >= 1 ? { w: long, h: res } : { w: res, h: long };
}

/**
 * A 2D stable-fluids simulation (velocity, pressure, vorticity, dye) on
 * half-float render targets, driven by hands: fingertips stir and leave ink,
 * pinch spins a vortex, fist pulls ink in, open palm blows it out. `mesh`
 * draws the dye full-screen. No React in here.
 */
export class FluidSim {
  readonly mesh: THREE.Mesh;
  readonly error: string | null = null;
  readonly sim: { w: number; h: number };
  readonly dyeSize: { w: number; h: number };

  private readonly renderer: THREE.WebGLRenderer;
  private readonly velocity: DoubleTarget;
  private readonly dye: DoubleTarget;
  private readonly pressure: DoubleTarget;
  private readonly divergence: THREE.WebGLRenderTarget;
  private readonly curlTarget: THREE.WebGLRenderTarget;
  private readonly quad: THREE.Mesh;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly mats: Record<Pass, THREE.ShaderMaterial>;
  private readonly prevTips = new Float32Array(MAX_HANDS * 10);
  private readonly tipsValid: boolean[] = Array(MAX_HANDS).fill(false);
  private aspect = 1;
  private idleFor = 0;
  private nextIdleSplat = 0;

  constructor(
    renderer: THREE.WebGLRenderer,
    width: number,
    height: number,
    opts: { simRes: number; dyeRes: number } = { simRes: 128, dyeRes: 512 },
    private readonly tuning: typeof FLUID_TUNING = FLUID_TUNING,
  ) {
    this.renderer = renderer;
    this.aspect = width / height;
    const canRender = renderer.extensions.has("EXT_color_buffer_float") || renderer.extensions.has("EXT_color_buffer_half_float");
    if (!canRender) this.error = "no half-float render targets";

    this.sim = gridSize(opts.simRes, width, height);
    this.dyeSize = gridSize(opts.dyeRes, width, height);
    const target = (s: { w: number; h: number }) => () =>
      new THREE.WebGLRenderTarget(s.w, s.h, {
        type: THREE.HalfFloatType,
        format: THREE.RGBAFormat,
        minFilter: THREE.LinearFilter,
        magFilter: THREE.LinearFilter,
        wrapS: THREE.ClampToEdgeWrapping,
        wrapT: THREE.ClampToEdgeWrapping,
        depthBuffer: false,
        stencilBuffer: false,
      });
    this.velocity = new DoubleTarget(target(this.sim));
    this.dye = new DoubleTarget(target(this.dyeSize));
    this.pressure = new DoubleTarget(target(this.sim));
    this.divergence = target(this.sim)();
    this.curlTarget = target(this.sim)();

    const texel = new THREE.Vector2(1 / this.sim.w, 1 / this.sim.h);
    const mat = (fragmentShader: string, uniforms: Record<string, unknown>) =>
      new THREE.ShaderMaterial({
        vertexShader: BASE_VERT,
        fragmentShader,
        uniforms: Object.fromEntries(
          Object.entries({ texelSize: texel, ...uniforms }).map(([k, value]) => [k, { value }]),
        ),
        depthTest: false,
        depthWrite: false,
        blending: THREE.NoBlending,
      });
    this.mats = {
      splat: mat(SPLAT_FRAG, {
        uTarget: null,
        aspectRatio: 1,
        color: new THREE.Vector3(),
        point: new THREE.Vector2(),
        radius: 0.001,
        mode: 0,
      }),
      advection: mat(ADVECTION_FRAG, { uVelocity: null, uSource: null, dt: 0, dissipation: 0 }),
      divergence: mat(DIVERGENCE_FRAG, { uVelocity: null }),
      curl: mat(CURL_FRAG, { uVelocity: null }),
      vorticity: mat(VORTICITY_FRAG, { uVelocity: null, uCurl: null, curl: tuning.curl, dt: 0 }),
      pressure: mat(PRESSURE_FRAG, { uPressure: null, uDivergence: null }),
      gradient: mat(GRADIENT_SUBTRACT_FRAG, { uPressure: null, uVelocity: null }),
      clear: mat(CLEAR_FRAG, { uTexture: null, value: tuning.pressureDecay }),
    };
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.mats.splat);
    this.quad.frustumCulled = false;
    this.scene.add(this.quad);

    this.mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(2, 2),
      new THREE.ShaderMaterial({
        vertexShader: BASE_VERT,
        fragmentShader: DISPLAY_FRAG,
        uniforms: { texelSize: { value: texel }, uTexture: { value: this.dye.read.texture } },
        transparent: true,
        depthTest: false,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        premultipliedAlpha: true,
      }),
    );
    this.mesh.frustumCulled = false;
  }

  private run(mat: THREE.ShaderMaterial, target: THREE.WebGLRenderTarget) {
    this.quad.material = mat;
    this.renderer.setRenderTarget(target);
    this.renderer.render(this.scene, this.camera);
  }

  private u(name: Pass) {
    return this.mats[name].uniforms;
  }

  /**
   * Adds a gaussian of `value` (mode 0), a swirl (1) or a radial push (2) at
   * uv `x, y`. `radius` is in (shorter screen side)²; it's converted to the
   * shader's height-relative units here.
   */
  private splat(field: DoubleTarget, x: number, y: number, value: [number, number, number], radius: number, mode = 0) {
    const u = this.u("splat");
    u.uTarget!.value = field.read.texture;
    u.aspectRatio!.value = this.aspect;
    (u.point!.value as THREE.Vector2).set(x, y);
    (u.color!.value as THREE.Vector3).set(...value);
    u.radius!.value = radius * Math.min(1, this.aspect) ** 2;
    u.mode!.value = mode;
    this.run(this.mats.splat, field.write);
    field.swap();
  }

  /**
   * One frame: hand input, then a fluid step. `frameDt` is the real time since
   * the last frame (fingertip speeds are measured over it); the simulation
   * itself steps at most 1/30 s. `half` is half the view in world units.
   */
  step(frameDt: number, forces: HandForces, half: { x: number; y: number }, motion = 1): void {
    if (this.error || frameDt <= 0) return;
    const T = this.tuning;
    const prevTarget = this.renderer.getRenderTarget();
    this.aspect = half.x / half.y;
    const dt = frameDt;
    // Continuous forces (swirl, suction) are tuned per 60 fps frame.
    const perFrame = Math.min(frameDt * 60, 3);
    const toUv = (x: number, y: number): [number, number] => [(x / half.x + 1) / 2, (y / half.y + 1) / 2];
    let anyHand = false;

    for (let h = 0; h < MAX_HANDS; h++) {
      const s = forces.state;
      const present = s[h * 4]!;
      if (present < 0.5) {
        this.tipsValid[h] = false;
        continue;
      }
      anyHand = true;
      const pinch = s[h * 4 + 1]!;
      const fist = s[h * 4 + 2]!;
      const color = HAND_COLORS[forces.isLeft[h]! > 0.5 ? 0 : 1]!;

      for (let f = 0; f < 5; f++) {
        const i = h * 10 + f * 2;
        const [x, y] = toUv(forces.tips[i]!, forces.tips[i + 1]!);
        if (this.tipsValid[h]) {
          const vx = ((x - this.prevTips[i]!) / dt) * this.sim.w * T.tipForce * motion;
          const vy = ((y - this.prevTips[i + 1]!) / dt) * this.sim.h * T.tipForce * motion;
          const dist = Math.hypot(x - this.prevTips[i]!, y - this.prevTips[i + 1]!); // in screens
          if (dist / dt > 0.02 && fist < 0.5) {
            this.splat(this.velocity, x, y, [vx, vy, 0], T.tipRadius);
            const ink = Math.min(dist * T.tipInk, 0.25);
            this.splat(this.dye, x, y, [color.r * ink, color.g * ink, color.b * ink], T.tipRadius);
          }
        }
        this.prevTips[i] = x;
        this.prevTips[i + 1] = y;
      }
      this.tipsValid[h] = true;

      if (pinch > 0.5) {
        const [x, y] = toUv(forces.pinchPoint[h * 2]!, forces.pinchPoint[h * 2 + 1]!);
        this.splat(this.velocity, x, y, [T.swirlSpeed * pinch * motion * perFrame, 0, 0], T.swirlRadius, 1);
        const ink = T.pinchInk * dt;
        this.splat(this.dye, x, y, [PINCH_COLOR.r * ink, PINCH_COLOR.g * ink, PINCH_COLOR.b * ink], T.tipRadius);
      }
      const [px, py] = toUv(forces.palm[h * 2]!, forces.palm[h * 2 + 1]!);
      if (fist > 0.5) {
        this.splat(this.velocity, px, py, [T.suctionSpeed * fist * motion * perFrame, 0, 0], T.suctionRadius, 2);
      }
      const burst = forces.burst[h]!;
      if (burst > 0) {
        this.splat(this.velocity, px, py, [T.burstForce * burst * motion, 0, 0], T.burstRadius, 2);
        this.splat(this.dye, px, py, [color.r * 0.9, color.g * 0.9, color.b * 0.9], T.burstRadius * 0.6);
      }
    }

    // With no hands for a while, an occasional slow stroke keeps the screen alive.
    this.idleFor = anyHand ? 0 : this.idleFor + dt;
    if (this.idleFor > 1 && this.idleFor > this.nextIdleSplat) {
      this.nextIdleSplat = this.idleFor + 1.2 + Math.random() * 1.2;
      const x = 0.15 + Math.random() * 0.7;
      const y = 0.15 + Math.random() * 0.7;
      const a = Math.random() * Math.PI * 2;
      const c = HAND_COLORS[Math.random() < 0.5 ? 0 : 1]!;
      this.splat(this.velocity, x, y, [Math.cos(a) * 120 * motion, Math.sin(a) * 120 * motion, 0], T.swirlRadius);
      this.splat(this.dye, x, y, [c.r * 0.25, c.g * 0.25, c.b * 0.25], T.swirlRadius);
    }

    this.simulate(Math.min(dt, 1 / 30));
    (this.mesh.material as THREE.ShaderMaterial).uniforms.uTexture!.value = this.dye.read.texture;
    this.renderer.setRenderTarget(prevTarget);
  }

  private simulate(dt: number) {
    const T = this.tuning;
    let u = this.u("curl");
    u.uVelocity!.value = this.velocity.read.texture;
    this.run(this.mats.curl, this.curlTarget);

    u = this.u("vorticity");
    u.uVelocity!.value = this.velocity.read.texture;
    u.uCurl!.value = this.curlTarget.texture;
    u.dt!.value = dt;
    this.run(this.mats.vorticity, this.velocity.write);
    this.velocity.swap();

    u = this.u("divergence");
    u.uVelocity!.value = this.velocity.read.texture;
    this.run(this.mats.divergence, this.divergence);

    u = this.u("clear");
    u.uTexture!.value = this.pressure.read.texture;
    this.run(this.mats.clear, this.pressure.write);
    this.pressure.swap();

    u = this.u("pressure");
    u.uDivergence!.value = this.divergence.texture;
    for (let i = 0; i < T.pressureIterations; i++) {
      u.uPressure!.value = this.pressure.read.texture;
      this.run(this.mats.pressure, this.pressure.write);
      this.pressure.swap();
    }

    u = this.u("gradient");
    u.uPressure!.value = this.pressure.read.texture;
    u.uVelocity!.value = this.velocity.read.texture;
    this.run(this.mats.gradient, this.velocity.write);
    this.velocity.swap();

    u = this.u("advection");
    u.uVelocity!.value = this.velocity.read.texture;
    u.uSource!.value = this.velocity.read.texture;
    u.dt!.value = dt;
    u.dissipation!.value = T.velocityDissipation;
    this.run(this.mats.advection, this.velocity.write);
    this.velocity.swap();

    u.uVelocity!.value = this.velocity.read.texture;
    u.uSource!.value = this.dye.read.texture;
    u.dissipation!.value = T.dyeDissipation;
    this.run(this.mats.advection, this.dye.write);
    this.dye.swap();
  }

  dispose(): void {
    this.velocity.dispose();
    this.dye.dispose();
    this.pressure.dispose();
    this.divergence.dispose();
    this.curlTarget.dispose();
    for (const m of Object.values(this.mats)) m.dispose();
    this.quad.geometry.dispose();
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}
