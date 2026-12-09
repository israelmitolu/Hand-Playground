/**
 * GLSL for the particle field. Simulation runs in two GPGPU passes
 * (velocity, then position) over N×N float textures; rendering reads the
 * position texture in the vertex shader. World units: origin at screen centre,
 * 1 unit = half the shorter screen side (see lib/particles/handForces.ts).
 */

/**
 * Divergence-free drift: the curl of a stream function made of a few sines.
 * Cheaper than simplex curl noise and looks like slow water, which suits
 * a print being rinsed.
 */
export const FLOW = /* glsl */ `
vec2 flow(vec2 p, float t) {
  float a = 1.7 * p.x + 0.6 * t;
  float b = 1.3 * p.y - 0.4 * t;
  float c = 2.3 * p.x + 3.1 * p.y + 0.9 * t;
  float dx = 1.7 * cos(a) * cos(b) + 1.15 * cos(c);
  float dy = -1.3 * sin(a) * sin(b) + 1.55 * cos(c);
  return vec2(dy, -dx);
}
`;

/** Cheap per-particle hash in [0,1), independent of the rest texture's randoms. */
export const HASH = /* glsl */ `
float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
`;

/** Which hand slot a particle belongs to: its own if present, else the other one. */
export const PICK_HAND = /* glsl */ `
int pickHand(float r, vec4 hands[2]) {
  int h = r < 0.5 ? 0 : 1;
  if (hands[h].x < 0.5 && hands[1 - h].x > hands[h].x) h = 1 - h;
  return h;
}
`;

// GPUComputationRenderer injects: uniform sampler2D texturePosition, textureVelocity; #define resolution.
/** Uniforms every particle effect's velocity pass receives (see ParticleSim.step). */
export const SIM_UNIFORMS = /* glsl */ `
uniform float uTime;
uniform float uDt;
uniform vec2 uView;
uniform sampler2D tRest;
uniform vec2 uTips[10];
uniform vec4 uHand[2];   // presence, pinch, fist, spring
uniform vec2 uPinch[2];
uniform vec2 uPalm[2];
uniform float uBurst[2];
uniform float uMotion;   // 1 normal, lower = calmer (reduced motion)
`;

export const VELOCITY_FRAG = /* glsl */ `
${SIM_UNIFORMS}
${FLOW}
${HASH}
${PICK_HAND}
void main() {
  vec2 uv = gl_FragCoord.xy / resolution.xy;
  vec2 pos = texture2D(texturePosition, uv).xy;
  vec2 vel = texture2D(textureVelocity, uv).xy;
  vec4 rest = texture2D(tRest, uv); // xy: rest spot in [-1,1]², z, w: per-particle randoms

  // At rest: loosely hold a scattered spot and drift with the flow.
  vec2 restAcc = (rest.xy * uView - pos) * 0.8 - vel * 1.2 + flow(pos * 1.2, uTime * 0.3) * 0.35 * uMotion;

  int h = pickHand(rest.z, uHand);
  vec4 hs = uHand[h];
  float present = hs.x, pinch = hs.y, fist = hs.z, spring = hs.w;
  int f = int(floor(fract(rest.z * 2.0) * 5.0));
  vec2 tip = uTips[h * 5 + f];

  // Each particle orbits its target at its own radius. Radii follow a Rayleigh
  // distribution (a 2D Gaussian blob): a bright core fading to a soft edge, with
  // no hole in the middle and no hard rim. Angle and radius come from
  // independent randoms, or every cluster collapses onto one spiral curve.
  float ang = hash12(uv * 517.0) * 6.2831853 + uTime * (0.5 + rest.z) * uMotion;
  vec2 ring = vec2(cos(ang), sin(ang)) * sqrt(-2.0 * log(1.0 - 0.995 * rest.w));

  // Sigma per state, in world units: fingertip glow, pinch knot, fist ember.
  vec2 target = tip + ring * 0.026;
  target = mix(target, uPinch[h] + ring * 0.014, pinch);
  target = mix(target, uPalm[h] + ring * 0.016, fist);
  float k = mix(32.0, 70.0, max(pinch, fist)) * spring;
  float damp = mix(7.0, 13.0, max(pinch, fist)) * (0.4 + 0.6 * spring);
  vec2 handAcc = (target - pos) * k - vel * damp + flow(pos * 3.0, uTime) * 0.35 * (1.0 - fist) * uMotion;

  vel += mix(restAcc, handAcc, present) * uDt;

  // Open palm: a one-frame outward kick from the palm centre.
  vec2 away = pos - uPalm[h];
  float d = max(length(away), 0.02);
  vel += (away / d) * uBurst[h] * present * (0.5 + rest.w);

  gl_FragColor = vec4(vel, 0.0, 1.0);
}
`;

export const POSITION_FRAG = /* glsl */ `
uniform float uDt;
void main() {
  vec2 uv = gl_FragCoord.xy / resolution.xy;
  vec4 p = texture2D(texturePosition, uv);
  vec2 v = texture2D(textureVelocity, uv).xy;
  p.xy += v * uDt;
  gl_FragColor = p;
}
`;

export const POINTS_VERT = /* glsl */ `
uniform sampler2D tPos;
uniform sampler2D tVel;
uniform sampler2D tRest;
uniform float uSize;
uniform vec4 uHand[2];
uniform float uIsLeft[2];
uniform float uDensity;
attribute vec2 ref;
varying vec3 vColor;
varying float vAlpha;
const vec3 PAPER = vec3(0.910, 0.933, 0.941);
const vec3 RINSE = vec3(0.557, 0.757, 0.871);
const vec3 ACTIVE = vec3(0.812, 0.784, 0.357);
${HASH}
${PICK_HAND}
void main() {
  vec2 pos = texture2D(tPos, ref).xy;
  float speed = length(texture2D(tVel, ref).xy);
  vec4 rest = texture2D(tRest, ref);
  int h = pickHand(rest.z, uHand);
  vec4 hs = uHand[h];

  // Same colours as the skeleton: subject's left hand paper, right hand rinse.
  // Unclaimed dust is a mix of both.
  vec3 handColor = uIsLeft[h] > 0.5 ? PAPER : RINSE;
  vec3 dust = rest.w > 0.5 ? PAPER : RINSE;
  vColor = mix(dust, handColor, hs.x);
  vColor = mix(vColor, ACTIVE, hs.y * 0.75);

  // Per-particle brightness per state. Concentrated states pack thousands of
  // additive points into a few pixels, so each must be faint or the cluster
  // clips to flat white and loses its colour. Values tuned at 65,536 particles;
  // uDensity rescales for other counts.
  float a = mix(0.28, 0.13, hs.x);  // loose dust → fingertip glow
  a = mix(a, 0.028, hs.y);          // pinch knot
  a = mix(a, 0.045, hs.z);          // fist ember
  // Brightness varies by its own hash: tying it to rest.w (which sets orbit
  // radius) made centres faintest and left a hole in small knots.
  vAlpha = (a * (0.45 + 0.55 * hash12(ref * 373.0)) + min(speed * 0.08, 0.3)) * uDensity;

  gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 0.0, 1.0);
  // Fast particles (a burst) draw a little larger so the spray reads as light, not dust.
  gl_PointSize = uSize * (0.6 + 0.8 * hash12(ref * 911.0)) * (1.0 + min(speed * 0.25, 0.8));
}
`;

export const POINTS_FRAG = /* glsl */ `
varying vec3 vColor;
varying float vAlpha;
void main() {
  float d = length(gl_PointCoord - 0.5);
  float a = smoothstep(0.5, 0.05, d) * vAlpha;
  if (d > 0.5) discard;
  gl_FragColor = vec4(vColor * a, a);
}
`;

export interface ParticleShaders {
  velocity: string;
  position: string;
  vertex: string;
  fragment: string;
}

/** The original look: fingertip glows in the cyanotype palette. */
export const LIGHT: ParticleShaders = {
  velocity: VELOCITY_FRAG,
  position: POSITION_FRAG,
  vertex: POINTS_VERT,
  fragment: POINTS_FRAG,
};
