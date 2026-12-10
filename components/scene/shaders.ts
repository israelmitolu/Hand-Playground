/**
 * GLSL for the particle effect. Simulation runs in two GPGPU passes (velocity,
 * then position) over N×N float textures; each particle is drawn as a small
 * quad stretched along its motion, so slow ones are stars and fast ones are
 * streaks. World units: origin at screen centre, 1 unit = half the shorter
 * screen side (see lib/particles/handForces.ts).
 */

const HASH = /* glsl */ `
float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
`;

/** Divergence-free drift: the curl of a stream function made of a few sines. */
const FLOW = /* glsl */ `
vec2 flow(vec2 p, float t) {
  float a = 1.7 * p.x + 0.6 * t;
  float b = 1.3 * p.y - 0.4 * t;
  float c = 2.3 * p.x + 3.1 * p.y + 0.9 * t;
  float dx = 1.7 * cos(a) * cos(b) + 1.15 * cos(c);
  float dy = -1.3 * sin(a) * sin(b) + 1.55 * cos(c);
  return vec2(dy, -dx);
}
`;

/** Which hand a particle belongs to (its own if present, else the other one), and which of its fingers. */
const PICK_HAND = /* glsl */ `
int pickHand(float r, vec4 hands[2]) {
  int h = r < 0.5 ? 0 : 1;
  if (hands[h].x < 0.5 && hands[1 - h].x > hands[h].x) h = 1 - h;
  return h;
}
int fingerOf(float r) {
  return int(floor(fract(r * 2.0) * 5.0));
}
`;

// GPUComputationRenderer injects: uniform sampler2D texturePosition, textureVelocity; #define resolution.
export const VELOCITY_FRAG = /* glsl */ `
uniform float uTime;
uniform float uDt;
uniform vec2 uView;
uniform sampler2D tRest;
uniform vec4 uHand[2];   // presence, pinch, fist, palm size
uniform vec4 uTips[10];  // fingertip position, speed
uniform vec4 uCharge[2]; // charge 0..1, blast strength on its first step else 0, seconds since a blast, open palm
uniform vec2 uPinch[2];
uniform vec2 uPalm[2];
uniform float uMotion;   // 1 normal, lower = calmer (reduced motion)
${HASH}
${FLOW}
${PICK_HAND}
void main() {
  vec2 uv = gl_FragCoord.xy / resolution.xy;
  vec2 pos = texture2D(texturePosition, uv).xy;
  vec2 vel = texture2D(textureVelocity, uv).xy;
  vec4 rest = texture2D(tRest, uv); // xy: rest spot in [-1,1]², z, w: per-particle randoms
  float r1 = hash12(uv * 517.0), r2 = hash12(uv * 911.0 + 3.0), r3 = hash12(uv * 233.0 + 7.0);

  // No hand: a field of stars, drifting.
  vec2 restAcc = (rest.xy * uView * 1.05 - pos) * 0.9 - vel * 1.3 + flow(pos * 1.2, uTime * 0.3) * 0.3 * uMotion;

  int h = pickHand(rest.z, uHand);
  vec4 hs = uHand[h];
  vec4 ch = uCharge[h];
  float pinch = hs.y, fist = hs.z, S = hs.w, charge = ch.x;

  // Each star belongs to one fingertip and circles it: most in a small bright
  // cluster, some on a wider tilted orbit.
  int f = fingerOf(rest.z);
  vec4 tip = uTips[h * 5 + f];
  float turn = r1 * 6.2831853 + uTime * (1.2 + 2.2 * r2) * uMotion;
  bool orbit = r3 > 0.72;
  float rad = S * (orbit ? mix(0.3, 0.38, rest.w) : 0.085 * sqrt(-2.0 * log(1.0 - 0.99 * rest.w))) * mix(0.8, 1.1, ch.w);
  vec2 ringAt = rad * vec2(cos(turn), sin(turn) * (orbit ? 0.45 : 1.0));
  float tilt = 0.5 + 1.1 * float(f);
  vec2 around = mat2(cos(tilt), sin(tilt), -sin(tilt), cos(tilt)) * ringAt;

  // Fist: most of it falls into a ring racing round the hand, like light round
  // a black hole, drawing in as the charge fills; the rest packs into the core.
  float ringR = S * (mix(1.9, 1.2, charge) + 0.5 * (r1 + r2 - 1.0) * mix(0.8, 0.35, charge));
  float fast = rest.w * 6.2831853 + uTime * (2.0 + 5.0 * charge) * uMotion;
  vec2 ring = ringR * vec2(cos(fast), sin(fast) * 0.42);
  ring = mat2(0.9, -0.44, 0.44, 0.9) * ring;
  vec2 core = S * 0.4 * r2 * vec2(cos(fast * 1.7), sin(fast * 1.7));
  vec2 knot = r3 < 0.25 ? core : ring;
  vec2 target = mix(tip.xy + around, uPalm[h] + knot, fist);
  // Pinch: all five clusters meet between thumb and finger.
  target = mix(target, uPinch[h] + around * 1.25, pinch);
  // Most are held tight and move at the finger's own speed, so they stay on it
  // however fast it goes. The rest are loose, and trail behind.
  bool loose = r2 > 0.8;
  float k = mix(loose ? 45.0 : 260.0, 90.0, fist);
  float damp = mix(loose ? 9.0 : 30.0, 12.0, fist);
  vec2 carried = mix(tip.zw, 0.5 * (uTips[h * 5].zw + uTips[h * 5 + 1].zw), pinch) * (loose ? 0.0 : 1.0 - fist);
  vec2 handAcc = (target - pos) * k - (vel - carried) * damp;

  // After a blast particles fly free, slow down and swirl, then get pulled back in.
  float since = ch.z;
  float home = smoothstep(0.9, 2.3, since - 0.5 * r1);
  vec2 free = -vel * mix(2.6, 1.3, r2) + flow(pos * 1.6, uTime) * 1.6 * uMotion;
  handAcc = mix(free, handAcc, home);

  vel += mix(restAcc, handAcc, hs.x) * uDt;

  // The blast: a hard, bright front, and behind it long spikes and slower dust.
  if (ch.y > 0.0) {
    float a = r1 * 6.2831853;
    float spikes = pow(0.5 + 0.5 * cos(a * 7.0 + rest.z * 0.6), 5.0);
    float speed = r2 < 0.16 ? 5.4 + 1.6 * r3 : mix(0.8, 5.0, r3) + 7.5 * spikes * r3;
    vel = vec2(cos(a), sin(a)) * speed * ch.y;
  }
  gl_FragColor = vec4(vel, 0.0, 1.0);
}
`;

export const POSITION_FRAG = /* glsl */ `
uniform float uDt;
void main() {
  vec2 uv = gl_FragCoord.xy / resolution.xy;
  vec4 p = texture2D(texturePosition, uv);
  p.xy += texture2D(textureVelocity, uv).xy * uDt;
  gl_FragColor = p;
}
`;

export const STREAK_VERT = /* glsl */ `
uniform sampler2D tPos;
uniform sampler2D tVel;
uniform sampler2D tRest;
uniform float uSize;     // star radius, world units
uniform vec4 uHand[2];
uniform vec4 uCharge[2];
uniform vec2 uPalm[2];
uniform vec4 uTips[10];
uniform float uDensity;
attribute vec2 ref;
varying vec2 vQ;
varying vec3 vColor;
${HASH}
${PICK_HAND}
void main() {
  vec2 pos = texture2D(tPos, ref).xy;
  vec2 vel = texture2D(tVel, ref).xy;
  vec4 rest = texture2D(tRest, ref);
  int h = pickHand(rest.z, uHand);
  vec4 hs = uHand[h];
  vec4 ch = uCharge[h];
  float r1 = hash12(ref * 373.0), r2 = hash12(ref * 911.0);
  float speed = length(vel);
  vec2 d = speed > 1e-3 ? vel / speed : vec2(1.0, 0.0);

  // A few big stars among many small ones.
  float big = r1 > 0.985 ? 3.2 : 0.7 + 0.8 * r2;
  float w = uSize * big * mix(1.0, 0.8, hs.z);
  // The tail trails behind the particle, as a camera would smear it.
  float tail = min(speed * 0.04, 0.34);
  vQ = position.xy * 2.0;
  vec2 at = pos + d * (position.x * 2.0 * w - (0.5 - position.x) * tail) + vec2(-d.y, d.x) * position.y * 2.0 * w;

  // Hot at the fingertip, cooling outward: cream, rose, violet, with blue strays.
  vec2 centre = mix(uTips[h * 5 + fingerOf(rest.z)].xy, uPalm[h], hs.z);
  float q = length(pos - centre) / max(hs.w * mix(0.42, 1.6, hs.z), 1e-3);
  vec3 cool = r2 > 0.8 ? vec3(0.25, 0.75, 1.0) : mix(vec3(0.42, 0.25, 1.0), vec3(0.75, 0.25, 1.0), r1);
  vec3 c = mix(vec3(1.0, 0.8, 0.5), vec3(1.0, 0.34, 0.58), smoothstep(0.1, 0.45, q));
  c = mix(c, cool, smoothstep(0.4, 0.9, q));
  vec3 dust = mix(vec3(0.75, 0.82, 1.0), cool, 0.45);
  c = mix(dust, c, hs.x);
  // A blast is gold, rose, violet and blue streaks, white-hot only for an instant.
  float heat = hs.x * exp(-ch.z * 2.2);
  float flash = hs.x * exp(-ch.z * 11.0);
  vec3 fire = r2 < 0.3 ? vec3(1.0, 0.66, 0.22) : r2 < 0.62 ? vec3(1.0, 0.26, 0.5) : r2 < 0.86 ? vec3(0.55, 0.28, 1.0) : vec3(0.3, 0.8, 1.0);
  c = mix(c, fire, smoothstep(0.05, 0.3, heat) * (1.0 - hs.z));
  c = mix(c, vec3(1.0, 0.95, 0.88), flash);

  float a = mix(0.5, 0.24, hs.x);
  a = mix(a, 0.1 + 0.06 * ch.x, hs.z * hs.x);       // packed round a fist: thousands overlap
  a = mix(a, 0.3, hs.y * hs.x);
  // The same light on a smaller hand is packed tighter: dim it, except in flight.
  float packed = clamp(hs.w / 0.4, 0.4, 1.0) * (uHand[1 - h].x < 0.5 ? 0.8 : 1.0);
  a *= mix(1.0, mix(packed, 1.0, smoothstep(0.1, 0.3, heat)), hs.x);
  a *= (0.4 + 0.6 * r2) * (0.85 + 0.6 * heat) * (r1 > 0.985 ? 1.6 : 1.0);
  // A streak spreads the same light over its length.
  a *= mix(1.0, 0.55, smoothstep(0.0, 0.2, tail));
  vColor = c * a * uDensity;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(at, 0.0, 1.0);
}
`;

export const STREAK_FRAG = /* glsl */ `
varying vec2 vQ;
varying vec3 vColor;
void main() {
  // Round at rest; along a streak, bright at the head and fading to the tail.
  float across = 1.0 - vQ.y * vQ.y;
  float along = vQ.x > 0.0 ? 1.0 - vQ.x * vQ.x : 1.0 + vQ.x;
  float a = max(0.0, across) * max(0.0, along);
  vec3 c = vColor * a;
  gl_FragColor = vec4(c, max(c.r, max(c.g, c.b)));
}
`;
