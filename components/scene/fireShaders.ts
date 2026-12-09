import { FLOW, HASH, PICK_HAND, SIM_UNIFORMS, type ParticleShaders } from "./shaders";

/**
 * Fire: particles live about a second. They spawn at a fingertip, rise on
 * buoyancy through turbulence, and cool from white to orange to red as their
 * life (position.w, 1 → 0) runs out, then wait a moment and respawn.
 *   pinch  → a blue torch jet from the palm through the pinch point
 *   fist   → smoulder: sparse, long-lived embers from the palm
 *   open   → fireball: half the hand's particles respawn at the palm, flung outward
 * With no hands, a few embers drift up from the bottom edge.
 *
 * The velocity and position passes must agree on when a particle respawns,
 * so both evaluate the same `respawn()` from the same old life and uniforms.
 */
const FIRE_COMMON = /* glsl */ `
${SIM_UNIFORMS}
${FLOW}
${HASH}
${PICK_HAND}

// How long a dead particle waits before respawning, in lifetimes. Flames come
// straight back; fist embers and idle embers wait, which keeps them sparse
// (about 40% and 5% of particles alive at once).
bool respawn(float life, vec4 rest, vec4 hs, float burst) {
  float wait = rest.w * mix(40.0, 3.0 * hs.z, hs.x);
  bool burstNow = burst > 0.0 && rest.w < 0.5 && hs.x > 0.5;
  return life <= -wait || burstNow;
}

// Per-spawn random, different each time the particle respawns.
float spawnHash(vec2 uv, float k) {
  return hash12(uv * 613.0 + vec2(floor(uTime * 60.0) * 0.137, k));
}

// Fireball speed in [0, 1]: Rayleigh-distributed so the ball has a soft edge, not a rim.
float fireballSpeed(vec2 uv) {
  return min(sqrt(-2.0 * log(1.0 - 0.99 * spawnHash(uv, 2.0))) / 3.0, 1.0);
}
`;

const FIRE_VELOCITY = /* glsl */ `
${FIRE_COMMON}
void main() {
  vec2 uv = gl_FragCoord.xy / resolution.xy;
  vec4 p = texture2D(texturePosition, uv);
  vec2 vel = texture2D(textureVelocity, uv).xy;
  vec4 rest = texture2D(tRest, uv);
  int h = pickHand(rest.z, uHand);
  vec4 hs = uHand[h];
  float life = p.w;

  if (respawn(life, rest, hs, uBurst[h])) {
    float a = spawnHash(uv, 1.0) * 6.2831853;
    float r = spawnHash(uv, 2.0);
    if (uBurst[h] > 0.0 && hs.x > 0.5) {
      // Fireball: outward from the palm at a spread of speeds.
      vel = vec2(cos(a), sin(a)) * uBurst[h] * 0.6 * fireballSpeed(uv);
    } else if (hs.x > 0.5 && hs.y > 0.5) {
      // Torch: a jet from the palm out through the pinch point.
      vec2 dir = normalize(uPinch[h] - uPalm[h] + vec2(0.0, 1e-4));
      vel = dir * (0.9 + 0.6 * r) + vec2(cos(a), sin(a)) * 0.08;
    } else if (hs.x > 0.5) {
      // Flame: up, with a little sideways scatter. Fist embers rise slower.
      vel = vec2((r - 0.5) * 0.18, mix(0.28, 0.04, hs.z) + mix(0.3, 0.12, hs.z) * spawnHash(uv, 3.0));
    } else {
      // Idle ember from the bottom edge.
      vel = vec2((r - 0.5) * 0.06, 0.08 + 0.12 * spawnHash(uv, 3.0));
    }
  } else if (life > 0.0) {
    float heat = life;
    vel.y += (0.9 * heat + 0.1) * uDt * mix(1.0, 0.3, hs.z);       // buoyancy
    // Turbulence: fine-grained and fast-changing so it reads as flicker, not wind.
    vel += flow(p.xy * 9.0 + rest.z, uTime * 3.0) * 0.7 * uDt * uMotion;
    vel *= 1.0 - min(1.6 * uDt, 0.5);                                 // drag
    // A burst also shoves flames that are already alive.
    vec2 away = p.xy - uPalm[h];
    float d = max(length(away), 0.02);
    vel += (away / d) * uBurst[h] * hs.x * 0.25 / (1.0 + d * 4.0);
  }
  gl_FragColor = vec4(vel, 0.0, 1.0);
}
`;

const FIRE_POSITION = /* glsl */ `
${FIRE_COMMON}
void main() {
  vec2 uv = gl_FragCoord.xy / resolution.xy;
  vec4 p = texture2D(texturePosition, uv);
  vec2 vel = texture2D(textureVelocity, uv).xy;
  vec4 rest = texture2D(tRest, uv);
  int h = pickHand(rest.z, uHand);
  vec4 hs = uHand[h];

  if (respawn(p.w, rest, hs, uBurst[h])) {
    float a = spawnHash(uv, 1.0) * 6.2831853;
    float r = sqrt(spawnHash(uv, 2.0));
    vec2 disc = vec2(cos(a), sin(a)) * r;
    int f = int(floor(fract(rest.z * 2.0) * 5.0));
    p.w = 1.0;
    if (uBurst[h] > 0.0 && hs.x > 0.5) {
      p.xy = uPalm[h] + disc * 0.03;
      // The fireball's fast edge starts cooler than its core.
      p.w = 1.0 - 0.6 * fireballSpeed(uv);
    } else if (hs.x > 0.5 && hs.y > 0.5) {
      p.xy = uPinch[h] + disc * 0.012;
    } else if (hs.x > 0.5 && hs.z > 0.5) {
      p.xy = uPalm[h] + disc * 0.04;
    } else if (hs.x > 0.5) {
      p.xy = uTips[h * 5 + f] + disc * 0.018;
    } else {
      p.xy = vec2((spawnHash(uv, 4.0) * 2.0 - 1.0) * uView.x, -uView.y - 0.02);
    }
  } else {
    // Lifetimes vary per particle; embers (fist, idle) last longer.
    float lifetime = mix(0.45, 1.1, rest.w) * mix(1.0, 2.2, max(hs.z, 1.0 - hs.x));
    p.w -= uDt / lifetime;
    p.xy += vel * uDt;
  }
  gl_FragColor = p;
}
`;

const FIRE_VERT = /* glsl */ `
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
${HASH}
${PICK_HAND}

// Black-body-ish ramp, hot (t = 1) to cold (t = 0).
vec3 fireColor(float t) {
  vec3 c = mix(vec3(0.12, 0.02, 0.02), vec3(0.75, 0.12, 0.03), smoothstep(0.0, 0.3, t));
  c = mix(c, vec3(1.0, 0.45, 0.08), smoothstep(0.25, 0.6, t));
  c = mix(c, vec3(1.0, 0.82, 0.38), smoothstep(0.55, 0.85, t));
  return mix(c, vec3(1.0, 0.97, 0.88), smoothstep(0.85, 1.0, t));
}

void main() {
  vec4 p = texture2D(tPos, ref);
  float life = p.w;
  if (life <= 0.0) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    gl_PointSize = 0.0;
    vAlpha = 0.0;
    return;
  }
  vec4 rest = texture2D(tRest, ref);
  vec4 hs = uHand[pickHand(rest.z, uHand)];
  vec3 c = fireColor(life);
  // The torch burns blue-white at its hot end.
  c = mix(c, mix(c, vec3(0.45, 0.65, 1.0), smoothstep(0.4, 1.0, life)), hs.y * hs.x);
  vColor = c;
  // Fade in over the first moments and out as it cools.
  // Embers (fist, idle) are few and small, so each burns brighter.
  float ember = max(hs.z, 1.0 - hs.x);
  vAlpha = smoothstep(1.0, 0.97, life) * smoothstep(0.0, 0.25, life) * mix(0.16, 0.5, ember)
    * uDensity * (0.5 + 0.5 * hash12(ref * 373.0));
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p.xy, 0.0, 1.0);
  // Flames swell as they cool; embers (fist, idle) stay small.
  float swell = mix(1.4, 4.0, 1.0 - life) * mix(1.0, 0.5, ember);
  gl_PointSize = uSize * swell * (0.7 + 0.6 * hash12(ref * 911.0));
}
`;

const FIRE_FRAG = /* glsl */ `
varying vec3 vColor;
varying float vAlpha;
void main() {
  vec2 q = gl_PointCoord - 0.5;
  float d2 = dot(q, q);
  if (d2 > 0.25) discard;
  float a = exp(-d2 * 14.0) * vAlpha;
  gl_FragColor = vec4(vColor * a, a);
}
`;

export const FIRE: ParticleShaders = {
  velocity: FIRE_VELOCITY,
  position: FIRE_POSITION,
  vertex: FIRE_VERT,
  fragment: FIRE_FRAG,
};
