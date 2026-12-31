/**
 * Cel-shaded effect shaders, drawn on quads placed at the hands. The look is
 * anime effects animation, not simulation: a few flat colour bands with hard,
 * antialiased edges; shapes that read at a glance; noise that "boils" in
 * stepped time (12 drawings a second) like hand-drawn effects; speed lines.
 * All output is premultiplied alpha for normal blending over the video.
 */

export const VFX_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const COMMON = /* glsl */ `
varying vec2 vUv;
uniform float uTime;
uniform float uSeed;
uniform float uMotion;

float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
             mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}
float fbm(vec2 p) {
  float a = 0.5, s = 0.0;
  for (int i = 0; i < 4; i++) {
    s += a * vnoise(p);
    p = p * 2.03 + vec2(1.7, 9.2);
    a *= 0.5;
  }
  return s;
}
/** 0 below edge, 1 above, with a one-pixel antialiased step. */
float band(float v, float edge) {
  float w = fwidth(v) * 0.75 + 1e-4;
  return smoothstep(edge - w, edge + w, v);
}
/** Time in drawings: effects animation is drawn on twos (12 a second), so shapes boil instead of sliding. */
float drawn(float fps) {
  return floor(uTime * fps * max(uMotion, 0.25)) / fps;
}
vec2 rot2(vec2 p, float a) {
  float c = cos(a), s = sin(a);
  return vec2(c * p.x - s * p.y, s * p.x + c * p.y);
}
`;

/**
 * Energy orb. Local space: the orb has radius 1; the quad spans ±EXTENT.
 * A banded sphere (white core → pale → cyan → deep-blue rim) covered in white
 * swirl lines rotating about a tilted axis; two orbit rings; wind blades
 * spiralling just outside. Charging makes the core swell and the spin speed up.
 */
export const ORB_EXTENT = 1.7;
export const ORB_FRAG = /* glsl */ `
${COMMON}
uniform float uForm;   // 0..1: how far the orb has formed
uniform float uCharge; // 0..1: the fist's charge
uniform float uFist;   // 0..1: gripped in a fist, so the body turns see-through
uniform float uSpin;   // seconds of spin, accumulated faster while charging
const float EXTENT = ${ORB_EXTENT.toFixed(2)};
const vec3 DEEP = vec3(0.05, 0.26, 0.80);
const vec3 MID = vec3(0.22, 0.62, 1.00);
const vec3 PALE = vec3(0.72, 0.93, 1.00);
const vec3 WHITE = vec3(1.0);

vec3 rot3(vec3 v, vec3 a, float t) {
  a = normalize(a);
  return v * cos(t) + cross(a, v) * sin(t) + a * dot(a, v) * (1.0 - cos(t));
}

/**
 * Distance to the nearest of a few broad streaks wound around an axis and
 * spinning: 0 on a streak's centre line, 0.5 halfway between two. Divided by a
 * taper, so streaks are fat at the equator and thin to points toward the
 * poles: commas, not stripes.
 */
float swirl(vec3 n, vec3 axis, float speed, float count, float twist) {
  axis = normalize(axis);
  vec3 u = normalize(cross(axis, vec3(0.31, 0.95, 0.07)));
  vec3 v = cross(axis, u);
  float lon = atan(dot(n, v), dot(n, u)) - uSpin * speed;
  float lat = dot(n, axis);
  float s = fract(lon / 6.2831853 * count + lat * twist);
  return abs(s - 0.5) / (0.25 + 0.75 * (1.0 - lat * lat));
}

void main() {
  float t = uSpin;
  vec2 p = (vUv * 2.0 - 1.0) * EXTENT;
  // Boil: the silhouette jitters a little on every drawing.
  float td = drawn(12.0);
  p *= 1.0 + 0.025 * (vnoise(vec2(td * 7.0, uSeed)) - 0.5);
  float r = length(p);
  float ang = atan(p.y, p.x);

  vec3 col = vec3(0.0);
  float alpha = 0.0;

  // --- Wind blades: crescent arcs spiralling just outside the sphere.
  {
    // Distances from a blade's centre lines rather than fract() itself, whose
    // wrap-around makes fwidth spike and scatters dots along the seam.
    float s = ang / 6.2831853 * 4.0 + r * 1.6 - t * 2.4;
    float wide = abs(fract(s + 0.42) - 0.5);
    float lead = abs(fract(s + 0.47) - 0.5);
    float shell = 1.0 + 0.5 * uForm;
    float inR = band(r, 0.98) * (1.0 - band(r, shell));
    float blade = (1.0 - band(wide, 0.08)) * inR;
    float bright = 1.0 - band(lead, 0.03);
    vec3 c = mix(MID, PALE, bright);
    col = mix(col, c, blade);
    alpha = max(alpha, blade * mix(0.55, 0.85, bright));
  }

  // --- Orbit rings (behind the sphere first, front after it).
  float ringFront = 0.0;
  for (int i = 0; i < 2; i++) {
    float fi = float(i);
    vec2 q = rot2(p, t * (1.6 + 0.9 * fi) + fi * 2.1);
    float c = 0.22 + 0.18 * fi;
    q.y /= c;
    float d = abs(length(q) - (1.22 + 0.14 * fi)) * c;
    float line = 1.0 - smoothstep(0.014, 0.028, d);
    float front = step(0.0, q.y);
    // The back half hides behind the sphere.
    float vis = line * max(front, step(1.0, r));
    ringFront = max(ringFront, vis * front);
    col = mix(col, WHITE, vis * (1.0 - front));
    alpha = max(alpha, vis * (1.0 - front));
  }

  // --- The sphere. Not skipped outside its radius: fwidth is undefined at the
  // edge of a branch, which showed as a ring of dots just off the rim.
  {
    float wob = 0.035 * sin(ang * 5.0 + td * 9.0);
    float rr = r + wob;
    float inside = 1.0 - band(rr, 1.0);
    vec3 n = vec3(p, sqrt(max(0.0, 1.0 - r * r)));
    // Mostly saturated blue, so the white swirl lines read; a small hot core.
    vec3 c = DEEP;
    c = mix(c, MID, 1.0 - band(rr, 0.8));
    // Three broad streaks, all turning one way: a pale stroke with a white
    // centre, so each reads as one bold mark (inked, then highlighted).
    float d = swirl(n, vec3(0.25, 1.0, 0.3), 9.0, 3.0, 1.3);
    // Streaks thin out toward the limb, where the sphere turns away.
    d /= 0.35 + 0.65 * smoothstep(0.0, 0.45, n.z);
    float mark = 1.0 - band(d, 0.15);
    c = mix(c, PALE, mark);
    c = mix(c, WHITE, 1.0 - band(d, 0.075));
    // In a fist the core shrinks to a spark between the fingers, then grows with the charge.
    float heart = mix(0.26, 0.08 + 0.24 * uCharge, uFist) + 0.04 * sin(t * 13.0);
    float core = 1.0 - band(rr, heart);
    c = mix(c, PALE, core);
    c = mix(c, WHITE, 1.0 - band(rr, heart * 0.6));
    // See-through where it is only body, so the fist inside shows.
    float body = inside * mix(1.0, 0.42, uFist * (1.0 - max(mark, core)) * band(0.93, rr));
    col = mix(col, c, max(inside * step(alpha, 0.0), body));
    alpha = max(alpha, body);
  }

  col = mix(col, vec3(1.0), ringFront);
  alpha = max(alpha, ringFront);

  alpha *= smoothstep(0.0, 0.15, uForm);
  gl_FragColor = vec4(col * alpha, alpha);
}
`;

/**
 * The orb exploding: the sphere blows out into a spinning disc, which tears
 * into five broad spiral blades as it expands. Local space -1..1.
 */
export const ORB_BURST_FRAG = /* glsl */ `
${COMMON}
uniform float uAge; // 0..1 over its life
const vec3 DEEP = vec3(0.05, 0.26, 0.80);
const vec3 MID = vec3(0.22, 0.62, 1.00);
const vec3 PALE = vec3(0.72, 0.93, 1.00);
void main() {
  vec2 p = vUv * 2.0 - 1.0;
  float t = uAge;
  float r = length(p);
  vec2 dir = p / max(r, 1e-4);
  float R = 0.18 + 0.72 * (1.0 - pow(1.0 - t, 3.0));
  // Noise on the direction, not the angle: no seam.
  float jag = vnoise(dir * 4.0 + vec2(uSeed, drawn(12.0) * 5.0));
  float hole = R * smoothstep(0.1, 0.85, t) * 0.95;
  float rim = min(R * (0.88 + 0.2 * jag) - r, r - hole);
  // Five spiral arms. tri: 0 on an arm's centre line, 1 midway between two.
  float arm = atan(p.y, p.x) / 6.2831853 * 5.0 + r * 1.6 - (1.0 - pow(1.0 - t, 2.0)) * 2.5;
  float tri = abs(fract(arm) - 0.5) * 2.0;
  float width = mix(1.2, 0.1, smoothstep(0.0, 0.75, t));
  float s = min(rim, (width - tri) * 0.628 * r);
  // A solid heart until the arms have formed.
  s = max(s, 0.32 * (1.0 - smoothstep(0.0, 0.4, t)) - 0.02 - r);
  vec3 c = DEEP;
  c = mix(c, MID, band(s, 0.02));
  c = mix(c, PALE, band(s, 0.09));
  c = mix(c, vec3(1.0), band(s, 0.15));
  float a = band(s, 0.0) * (1.0 - smoothstep(0.75, 1.0, t));
  gl_FragColor = vec4(c * a, a);
}
`;

/** Shockwave on a release, in the effect's colours. Local space: the final ring radius is 1. */
export const SHOCK_FRAG = /* glsl */ `
${COMMON}
uniform float uAge;      // 0..1 over its life
uniform float uStrength; // charge at release
uniform vec3 uColA;      // ring body
uniform vec3 uColB;      // speed lines
void main() {
  vec2 p = vUv * 2.0 - 1.0;
  float r = length(p);
  float ang = atan(p.y, p.x);
  float t = uAge;
  float e = 1.0 - pow(1.0 - t, 3.0);
  float ringR = 0.12 + 0.88 * e;
  // Noise on the direction, not the angle: atan's seam would show as a notch.
  vec2 dir = p / max(r, 1e-4);
  float jag = 0.7 + 0.6 * vnoise(dir * 3.0 + vec2(uSeed, drawn(12.0) * 9.0));
  float th = (0.07 * (1.0 - t) + 0.008) * jag;
  float d = abs(r - ringR);
  float core = 1.0 - band(d, th * 0.55);
  float outer = 1.0 - band(d, th);
  vec3 col = mix(uColA, vec3(1.0), core);
  float alpha = outer;

  // Radial speed lines inside the ring.
  float lanes = 64.0;
  float lane = (ang / 6.2831853 + 0.5) * lanes;
  float h = hash(vec2(floor(lane), uSeed + 3.0));
  float across = abs(fract(lane) - 0.5);
  float seg = step(ringR * (0.25 + 0.4 * h), r) * step(r, ringR * 0.97);
  float sl = seg * step(0.5, h) * (1.0 - smoothstep(0.08, 0.16, across)) * (1.0 - t);
  col = mix(col, uColB, sl * (1.0 - alpha));
  alpha = max(alpha, sl * 0.8);

  // The first instant: a white disc (the flash before the wave).
  float flash = (1.0 - band(r, ringR)) * (1.0 - smoothstep(0.0, 0.18, t));
  col = mix(col, vec3(1.0), flash);
  alpha = max(alpha, flash);

  alpha *= (1.0 - smoothstep(0.65, 1.0, t)) * mix(0.6, 1.0, uStrength);
  gl_FragColor = vec4(col * alpha, alpha);
}
`;

/** Five flat fire colours, outline to core. uBlue = 1 swaps them for blue fire. */
const FIRE_PALETTE = /* glsl */ `
uniform float uBlue;
#define F_OUT mix(vec3(0.32, 0.02, 0.05), vec3(0.03, 0.05, 0.30), uBlue)
#define F_RED mix(vec3(0.90, 0.16, 0.07), vec3(0.07, 0.28, 0.92), uBlue)
#define F_ORA mix(vec3(1.00, 0.47, 0.07), vec3(0.16, 0.60, 1.00), uBlue)
#define F_YEL mix(vec3(1.00, 0.80, 0.20), vec3(0.55, 0.90, 1.00), uBlue)
#define F_CORE mix(vec3(1.00, 0.97, 0.84), vec3(0.93, 1.00, 1.00), uBlue)
/** Flat fire bands from a signed shape value s (> 0 inside), scaled by the shape's size. */
vec4 fireBands(float s, float inner, float scale, float coreBias) {
  vec3 c = F_OUT;
  c = mix(c, F_RED, band(s, 0.03 * scale));
  c = mix(c, F_ORA, band(s, 0.1 * scale));
  // Inner bands follow their own shape, so they read as licks inside the flame, not rings.
  c = mix(c, F_YEL, band(inner, 0.19 * scale));
  c = mix(c, F_CORE, band(inner, (0.3 - coreBias) * scale));
  return vec4(c, band(s, 0.0));
}
`;

/**
 * A flame standing on the bottom edge of its quad. x: -1..1 across, y: 0..1 up.
 * uIntensity grows it from nothing to full height. uSwirl winds it into a
 * vortex: the column corkscrews and bright ribbons spiral up around it.
 */
export const FLAME_FRAG = /* glsl */ `
${COMMON}
${FIRE_PALETTE}
uniform float uIntensity;
uniform float uHot;   // 0..1: more white-hot core (a burning, charging fist)
uniform float uSwirl; // 0..1
void main() {
  if (uIntensity < 0.01) discard;
  vec2 q = vec2(vUv.x * 2.0 - 1.0, vUv.y);
  // A small flame is narrow as well as short.
  q.x /= mix(0.25, 1.0, uIntensity);
  float t = uTime * uMotion;
  float td = drawn(12.0);
  float h = (q.y - 0.05) / uIntensity;
  // Teardrop: a round bulb at the base, widest low down, tapering to a tip.
  float w = 0.6 * pow(clamp(1.0 - h, 0.0, 1.0), 0.8) * sqrt(clamp(h * 4.0, 0.0, 1.0));
  float n = fbm(vec2(q.x * 2.5 + uSeed, h * 2.2 - td * 3.2));
  float n2 = fbm(vec2(q.x * 5.5 - uSeed, h * 4.5 - td * 5.5));
  float n3 = fbm(vec2(q.x * 4.0 + uSeed * 2.0, h * 3.0 - td * 4.5));
  // Sway grows with height, and the tip leans with it. A swirling flame
  // corkscrews instead: the centre line winds round as it rises.
  float x = q.x + (n - 0.5) * 0.7 * h * (1.0 - 0.5 * uSwirl);
  x += sin(h * 8.0 - t * 7.0) * 0.13 * uSwirl * smoothstep(0.1, 0.6, h);
  float s = w - abs(x) + (n2 - 0.5) * 0.3 * h;
  // Scalloped sides: licks that run up the edges.
  float licks = vnoise(vec2(sign(x) * 3.0 + uSeed, h * 7.0 - td * 9.0));
  s -= licks * 0.14 * smoothstep(0.15, 0.6, h);
  // The tip splits into two or three licks.
  s -= smoothstep(0.35, 1.0, h) * (0.5 + 0.5 * sin(x * 14.0 + n * 6.0)) * 0.12;
  s -= smoothstep(0.5, 1.0, h) * n2 * 0.25;
  // The noise above is scaled by h, which has no limit in a short flame (it is
  // 50 at the top of the quad at 2% intensity). Without this, the noise wins
  // above the tip and fills the quad with streaks.
  s -= max(0.0, h - 1.0) + max(0.0, -h);
  // Detached tongues breaking off above.
  float tongue = (n2 - 0.6) * 0.9 - abs(x) * 0.3 - max(0.0, 0.6 - h) - max(0.0, h - 1.3) * 2.0;
  s = max(s, tongue);
  // The inner shape sits low and wobbles on its own.
  float inner = s - h * 0.12 + (n3 - 0.5) * 0.18;
  vec4 f = fireBands(s, inner, 1.0, 0.1 * uHot);
  vec3 col = f.rgb;
  // Spiral ribbons: the front strands of a helix wrapped round the column,
  // rising. Near-white over the outer bands, red over the hot core, so they
  // read on both.
  if (uSwirl > 0.01) {
    float phi = asin(clamp(x / max(w, 1e-3), -1.0, 1.0));
    float strand = fract((phi + h * 14.0 - t * 9.0) / 6.2831853 * 2.0);
    float rib = (1.0 - band(abs(strand - 0.5), 0.07 + 0.04 * h)) * band(s, 0.05) * smoothstep(0.08, 0.3, h) * uSwirl;
    vec3 ribCol = mix(F_CORE, F_RED, band(inner, 0.19));
    col = mix(col, ribCol, rib);
  }
  float a = f.a;
  gl_FragColor = vec4(col * a, a);
}
`;

/**
 * Charging: speed lines spiralling in toward the centre, more of them as the
 * charge builds. Local space -1..1. Colours by uniform, so every effect can use it.
 */
export const CHARGE_FRAG = /* glsl */ `
${COMMON}
uniform float uCharge;
uniform vec3 uColA; // the line's head (outer end)
uniform vec3 uColB; // its tail, nearest the centre
void main() {
  if (uCharge < 0.01) discard;
  vec2 p = vUv * 2.0 - 1.0;
  float r = length(p);
  float ang = atan(p.y, p.x);
  float t = uTime * uMotion;
  float lanes = 56.0;
  // Lanes bend with radius, so the lines curl inward like water down a drain.
  float lane = (ang / 6.2831853 + 0.5) * lanes + r * 6.0;
  float h = hash(vec2(floor(lane), uSeed));
  float s = fract(h * 7.0 + t * (1.3 + 1.4 * h));
  float head = mix(1.0, 0.3, s);
  float along = (r - head) / (0.38 * (1.0 - s) + 0.05);
  float on = step(0.0, along) * step(along, 1.0);
  float across = abs(fract(lane) - 0.5);
  float thin = 1.0 - smoothstep(0.1, 0.18, across * (1.0 + along));
  float k = on * thin * step(0.7 - 0.4 * uCharge, h);
  vec3 col = mix(uColB, uColA, clamp(along, 0.0, 1.0));
  // Fade out before the quad's edge, which would cut the lines off straight.
  float a = k * smoothstep(0.0, 0.15, uCharge) * 0.95 * (1.0 - smoothstep(0.75, 1.0, r));
  gl_FragColor = vec4(col * a, a);
}
`;

/**
 * A flamethrower jet along +x from the left edge of its quad. u: 0..1 along,
 * v: -1..1 across. uIntensity sets how far it reaches.
 */
export const JET_FRAG = /* glsl */ `
${COMMON}
${FIRE_PALETTE}
uniform float uIntensity;
void main() {
  if (uIntensity < 0.01) discard;
  float u = vUv.x;
  float v = vUv.y * 2.0 - 1.0;
  float td = drawn(15.0);
  float w = (0.06 + 0.55 * u) * (1.0 - smoothstep(0.7, 1.0, u) * 0.4);
  float n = fbm(vec2(u * 4.0 - td * 9.0, v * 1.8 + uSeed));
  float n2 = fbm(vec2(u * 9.0 - td * 15.0, v * 3.5 - uSeed));
  float s = w - abs(v + (n - 0.5) * 0.7 * u) + (n2 - 0.5) * 0.35 * u;
  // Breaks into puffs toward the end, and reaches only as far as the intensity.
  s -= smoothstep(0.55, 1.0, u) * n2 * 0.45;
  s -= max(0.0, u - uIntensity * 0.95) * 4.0;
  float n3 = fbm(vec2(u * 6.0 - td * 12.0, v * 2.5 + uSeed * 2.0));
  float inner = s - u * 0.12 + (n3 - 0.5) * 0.2;
  // Bluish-white at the nozzle: the hottest part.
  vec4 f = fireBands(s, inner, 1.0, 0.15 * (1.0 - smoothstep(0.0, 0.3, u)));
  vec3 c = mix(f.rgb, vec3(0.85, 0.95, 1.0), band(s, 0.12) * (1.0 - smoothstep(0.05, 0.22, u)));
  gl_FragColor = vec4(c * f.a, f.a);
}
`;

/**
 * Fireball: a cel-shaded burst that rises, then turns to cartoon smoke.
 * Local space -1..1; uAge 0..1 over its life.
 */
export const FIREBALL_FRAG = /* glsl */ `
${COMMON}
${FIRE_PALETTE}
uniform float uAge;
const vec3 S_DARK = vec3(0.16, 0.14, 0.20);
const vec3 S_MID = vec3(0.32, 0.30, 0.38);
const vec3 S_LIGHT = vec3(0.52, 0.50, 0.58);
void main() {
  vec2 p = vUv * 2.0 - 1.0;
  float t = uAge;
  float td = drawn(12.0);
  float r = length(p);
  float ang = atan(p.y, p.x);
  float R = 0.18 + 0.42 * (1.0 - pow(1.0 - t, 2.5));
  float n = fbm(p * 3.2 + vec2(uSeed, -td * 2.0));
  float n2 = fbm(p * 6.5 - vec2(td * 3.0, uSeed));
  // Lumpy, cauliflower edge.
  float s = R - r + (n - 0.5) * 0.32 + (n2 - 0.5) * 0.12;
  // Late on, it breaks up into puffs.
  s -= smoothstep(0.45, 1.0, t) * (n2 * 0.35);

  float fire = 1.0 - smoothstep(0.3, 0.7, t);
  float inner = s - 0.05 + (n2 - 0.5) * 0.15;
  vec4 f = fireBands(s, inner, 0.8, -0.25 * t);
  vec3 smoke = S_DARK;
  smoke = mix(smoke, S_MID, band(s, 0.05));
  smoke = mix(smoke, S_LIGHT, band(s + (n2 - 0.5) * 0.1, 0.14));
  vec3 col = mix(smoke, f.rgb, fire);
  float alpha = band(s, 0.0) * (1.0 - smoothstep(0.7, 1.0, t));

  // Sparks: radial streaks thrown out at the start.
  float lanes = 40.0;
  float lane = (ang / 6.2831853 + 0.5) * lanes;
  float h = hash(vec2(floor(lane), uSeed + 7.0));
  float headR = R + (0.15 + 0.5 * h) * t * 2.0;
  float along = (headR - r) / 0.14;
  float spark = step(0.0, along) * step(along, 1.0) * step(0.6, h)
    * (1.0 - smoothstep(0.08, 0.15, abs(fract(lane) - 0.5))) * (1.0 - smoothstep(0.2, 0.5, t));
  col = mix(col, F_YEL, spark * (1.0 - alpha));
  alpha = max(alpha, spark);

  gl_FragColor = vec4(col * alpha, alpha);
}
`;

/**
 * Bolts and lines of light: each instance is one straight piece of a bolt, drawn as the
 * distance to a segment. A thin white core, a pale sheath, then a glow.
 * Blended with MAX, so pieces meet without bright dots at the joints.
 */
export const ARC_VERT = /* glsl */ `
attribute vec4 iSeg;  // ax, ay, bx, by
attribute vec4 iInfo; // core half-width at a, at b, glow radius, brightness
varying vec2 vP;
varying float vLen;
varying vec4 vInfo;
void main() {
  vec2 a = iSeg.xy, ab = iSeg.zw - iSeg.xy;
  float len = max(length(ab), 1e-5);
  vec2 d = ab / len, n = vec2(-d.y, d.x);
  float R = iInfo.z;
  vP = vec2(mix(-R, len + R, position.x + 0.5), position.y * 2.0 * R);
  vLen = len;
  vInfo = iInfo;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(a + d * vP.x + n * vP.y, 0.0, 1.0);
}
`;
export const ARC_FRAG = /* glsl */ `
uniform vec3 uGlow;
uniform vec3 uSheath;
varying vec2 vP;
varying float vLen;
varying vec4 vInfo;
void main() {
  float along = clamp(vP.x, 0.0, vLen);
  float d = length(vP - vec2(along, 0.0));
  float w = mix(vInfo.x, vInfo.y, along / vLen);
  float px = fwidth(d);
  float core = 1.0 - smoothstep(w - px, w + px, d);
  float sheath = 1.0 - smoothstep(w, w * 2.6 + px, d);
  float fall = max(0.0, 1.0 - d / vInfo.z);
  float glow = fall * fall * fall * 0.75;
  float a = max(max(core, sheath * 0.9), glow) * vInfo.w;
  vec3 c = mix(uGlow, uSheath, sheath);
  c = mix(c, vec3(1.0), core);
  gl_FragColor = vec4(c * a, a);
}
`;

/** The blaze in the hand: burnt-out white, ragged at the edge, in a wide blue light. Local space -1..1. */
export const BLAZE_FRAG = /* glsl */ `
${COMMON}
uniform float uIntensity;
uniform float uCore; // radius of the white, local units
void main() {
  if (uIntensity < 0.01) discard;
  vec2 p = vUv * 2.0 - 1.0;
  float r = length(p);
  vec2 dir = p / max(r, 1e-4);
  float td = drawn(15.0);
  float rag = vnoise(dir * 5.0 + vec2(uSeed, td * 17.0));
  float spikes = vnoise(dir * 14.0 + vec2(td * 23.0, uSeed));
  float R = uCore * (0.75 + 0.35 * rag + 0.5 * spikes * spikes);
  float white = 1.0 - smoothstep(R * 0.55, R * 1.15, r);
  float fall = max(0.0, 1.0 - r);
  float light = fall * fall * fall * (0.75 + 0.25 * rag);
  float mid = 1.0 - smoothstep(R * 0.9, R * 2.2, r);
  vec3 c = mix(vec3(0.08, 0.28, 1.0), vec3(0.5, 0.78, 1.0), mid);
  c = mix(c, vec3(1.0), white);
  float a = max(white, max(light * 0.8, mid * 0.85)) * uIntensity;
  gl_FragColor = vec4(c * a, a);
}
`;

/** A four-pointed star of light: a cel-shaded glint with a smaller one across it, in a soft glow. Local space -1..1. */
export const GLINT_FRAG = /* glsl */ `
${COMMON}
uniform float uIntensity;
uniform float uTurn;
uniform vec3 uColA; // edge and glow
uniform vec3 uColB; // inside it
/** > 0 inside a star with four concave sides. */
float star(vec2 p, float R) {
  vec2 q = sqrt(abs(p) / R);
  return 1.0 - (q.x + q.y);
}
void main() {
  if (uIntensity < 0.01) discard;
  vec2 p = vUv * 2.0 - 1.0;
  float td = drawn(12.0);
  float boil = 0.92 + 0.16 * vnoise(vec2(td * 9.0, uSeed));
  vec2 q = rot2(p, uTurn);
  float R = 0.92 * uIntensity * boil;
  float s = max(star(q, R), star(rot2(q, 0.7854), R * 0.55));
  s = max(s, (0.15 * uIntensity - length(p)) * 3.0);
  float fall = max(0.0, 1.0 - length(p));
  float light = fall * fall * fall * 0.7 * uIntensity;
  float body = band(s, 0.0);
  vec3 c = mix(uColA, uColB, band(s, 0.12));
  c = mix(c, vec3(1.0), band(s, 0.26));
  c = mix(uColA, c, body);
  float a = max(body, light);
  gl_FragColor = vec4(c * a, a);
}
`;

/** The wand, along +x from the left edge of its quad: ink outline, dark wood, a turned handle. v: -1..1 across. */
export const WAND_FRAG = /* glsl */ `
${COMMON}
uniform float uIntensity;
const vec3 LINE = vec3(0.075, 0.059, 0.165);
const vec3 WOOD = vec3(0.33, 0.16, 0.09);
const vec3 WARM = vec3(0.58, 0.32, 0.16);
void main() {
  if (uIntensity < 0.01) discard;
  float u = vUv.x;
  float v = (vUv.y * 2.0 - 1.0);
  float w = mix(0.62, 0.24, smoothstep(0.2, 1.0, u));
  // The handle: three rings and a rounded end.
  w += 0.2 * exp(-pow((u - 0.05) * 38.0, 2.0)) + 0.22 * exp(-pow((u - 0.2) * 48.0, 2.0)) + 0.16 * exp(-pow((u - 0.26) * 60.0, 2.0));
  w *= sqrt(clamp(u * 50.0, 0.0, 1.0)) * sqrt(clamp((1.0 - u) * 60.0, 0.0, 1.0));
  // It grows out of the hand.
  float s = min(w - abs(v), (uIntensity - u) * 12.0);
  vec3 c = mix(LINE, WOOD, band(s, 0.16));
  c = mix(c, WARM, band(s, 0.16) * band(v, 0.0) * (1.0 - band(v, w * 0.55)));
  float a = band(s, 0.0);
  gl_FragColor = vec4(c * a, a);
}
`;

/** A shield: a glassy dome with a hard bright rim, which rings where a spell hits it. Local space: radius 0.8. */
export const SHIELD_FRAG = /* glsl */ `
${COMMON}
uniform float uForm; // 0..1 as it appears, back to 0 as it goes
uniform float uHit;  // 0..1 since a hit; 1 when there is none
uniform vec2 uHitAt; // on the rim, unit vector
const vec3 DEEP = vec3(0.16, 0.45, 0.95);
const vec3 MID = vec3(0.45, 0.80, 1.00);
const vec3 PALE = vec3(0.82, 0.97, 1.00);
void main() {
  if (uForm < 0.01) discard;
  vec2 p = (vUv * 2.0 - 1.0) / 0.8;
  float td = drawn(12.0);
  float r = length(p);
  vec2 dir = p / max(r, 1e-4);
  float R = 0.35 + 0.65 * uForm;
  float jag = vnoise(dir * 5.0 + vec2(uSeed, td * 5.0)) - 0.5;
  // The rim bulges out where it was struck.
  float near = distance(dir, uHitAt);
  float ring = (1.0 - uHit) * exp(-near * near * 6.0);
  float d = abs(r - R * (1.0 + 0.10 * ring * sin(uHit * 25.0)));
  float th = 0.035 + 0.02 * jag + 0.06 * ring;
  float rim = 1.0 - band(d, th);
  float core = 1.0 - band(d, th * 0.5);
  float inside = 1.0 - band(r, R);
  // Glass: clear in the middle, tinted toward the edge, two curved highlights.
  float body = inside * (0.10 + 0.34 * smoothstep(0.45, 1.0, r / R));
  vec2 q = p / R;
  float shine = (1.0 - band(abs(length(q) - 0.78), 0.035)) * band(dot(normalize(q + 1e-4), vec2(-0.707, 0.707)), 0.86);
  shine = max(shine, (1.0 - band(abs(length(q) - 0.66), 0.018)) * band(dot(normalize(q + 1e-4), vec2(-0.707, 0.707)), 0.93));
  // Rings run in from the hit.
  float wave = distance(p, uHitAt * R);
  float ripple = inside * (1.0 - band(abs(wave - uHit * 1.7), 0.05 * (1.0 - uHit))) * step(uHit, 0.99);
  vec3 c = mix(DEEP, MID, smoothstep(0.5, 1.0, r / R));
  float a = body;
  float line = max(shine * inside * 0.9, ripple);
  c = mix(c, PALE, line);
  a = max(a, line);
  c = mix(c, MID, rim);
  c = mix(c, vec3(1.0), core);
  a = max(a, rim);
  a *= smoothstep(0.0, 0.25, uForm);
  gl_FragColor = vec4(c * a, a);
}
`;
