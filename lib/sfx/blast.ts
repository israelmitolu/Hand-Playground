/**
 * Explosions, rendered sample by sample into stereo buffers. No audio files, no
 * Web Audio: plain arithmetic on arrays, so it can be tested and measured.
 *
 * What makes a bang sound like one rather than a drum machine: its low end is
 * noise, not a falling sine; its loudness flutters, because the air does; high
 * frequencies die first; it is overdriven; and the surroundings answer.
 */
import type { SoundKind } from "./engine";

export type Rng = () => number;

/** Small seeded generator (mulberry32), so a blast can be rendered the same twice. */
export function seeded(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface Blast {
  seconds: number;
  /** Roar: noise through a low-pass that closes from `open` to `shut` Hz. */
  roar: { level: number; attack: number; decay: number; open: number; shut: number; closing: number };
  /** Boom: noise kept below `hz`. This is the weight. */
  boom: { level: number; attack: number; decay: number; hz: number };
  /** How far the loudness flutters, 0..1, and how fast. */
  flutter: number;
  flutterHz: number;
  /** Overdrive: 1 is gentle. Its harmonics are what small speakers can play. */
  drive: number;
  /** Echo off the surroundings. */
  space: number;
  /** Sharp cracks at the front: [seconds, level]. */
  cracks: Array<[number, number]>;
  /** Sparse pops afterwards: per second at first, level, and Hz below which they are cut. */
  debris: { rate: number; level: number; hz: number };
  extra?: (add: Add, sr: number, rng: Rng) => void;
}
type Add = (channel: 0 | 1 | "both", index: number, value: number) => void;

const TAU = Math.PI * 2;

/** A short sine with its own pitch path and a soft start and end. */
function chirp(add: Add, sr: number, at: number, seconds: number, hz: (k: number) => number, level: number, pan: number, fall = 1) {
  const n = Math.floor(seconds * sr);
  const start = Math.floor(at * sr);
  let phase = 0;
  for (let i = 0; i < n; i++) {
    const k = i / n;
    phase += (TAU * hz(k)) / sr;
    const v = Math.sin(phase) * level * Math.min(1, i / (0.004 * sr)) * (1 - k) ** fall;
    add(0, start + i, v * (1 - pan));
    add(1, start + i, v * pan);
  }
}

const BLASTS: Record<SoundKind, Blast> = {
  // A ball of wind bursting: more rush than bang, and the spin winds down in it.
  rasengan: {
    seconds: 2.4,
    roar: { level: 0.9, attack: 0.012, decay: 0.5, open: 3800, shut: 160, closing: 0.28 },
    boom: { level: 1.1, attack: 0.004, decay: 0.42, hz: 95 },
    flutter: 0.45, flutterHz: 16, drive: 1.7, space: 0.34,
    cracks: [[0, 0.5]],
    debris: { rate: 0, level: 0, hz: 2000 },
    extra: (add, sr, rng) => {
      // Band of air that swishes round the head, slower and slower.
      const n = Math.floor(1.7 * sr);
      let lo = 0, band = 0, turn = 0;
      for (let i = 0; i < n; i++) {
        const t = i / sr;
        const hz = 420 + 1500 * Math.exp(-t * 2.4);
        const f = 2 * Math.sin((Math.PI * hz) / sr);
        lo += f * band;
        band += f * (rng() * 2 - 1 - lo - 0.45 * band);
        turn += (TAU * (3 + 11 * Math.exp(-t * 2))) / sr;
        const v = band * 0.42 * Math.min(1, t / 0.03) * Math.exp(-t * 2.3);
        const side = 0.5 + 0.45 * Math.sin(turn);
        add(0, i, v * side);
        add(1, i, v * (1 - side));
      }
    },
  },
  // A fireball: no crack, a deep whoomph that swells, rolls and leaves embers.
  fire: {
    seconds: 3,
    roar: { level: 1, attack: 0.045, decay: 0.75, open: 1600, shut: 100, closing: 0.5 },
    boom: { level: 1.35, attack: 0.018, decay: 0.6, hz: 80 },
    flutter: 0.6, flutterHz: 11, drive: 2.1, space: 0.3,
    cracks: [],
    debris: { rate: 34, level: 0.3, hz: 3800 },
  },
  // Hotter gas: a harder front and a hissing tail.
  bluefire: {
    seconds: 2.4,
    roar: { level: 1, attack: 0.008, decay: 0.5, open: 6500, shut: 260, closing: 0.36 },
    boom: { level: 1.15, attack: 0.005, decay: 0.42, hz: 105 },
    flutter: 0.5, flutterHz: 19, drive: 2.1, space: 0.26,
    cracks: [[0, 0.55]],
    debris: { rate: 22, level: 0.2, hz: 6500 },
  },
  // Lightning close by: tearing cracks, then thunder rolling away, and the birds.
  chidori: {
    seconds: 3.2,
    roar: { level: 0.75, attack: 0.02, decay: 0.95, open: 3000, shut: 95, closing: 0.4 },
    boom: { level: 1.25, attack: 0.03, decay: 0.95, hz: 75 },
    flutter: 0.8, flutterHz: 7, drive: 2, space: 0.42,
    cracks: [[0, 1], [0.028, 0.7], [0.061, 0.95], [0.118, 0.6], [0.19, 0.4], [0.33, 0.22]],
    debris: { rate: 46, level: 0.26, hz: 9000 },
    extra: (add, sr, rng) => {
      for (let i = 0; i < 16; i++) {
        const at = 0.12 + 0.95 * rng() ** 1.3;
        const hz = 2600 + 2600 * rng();
        chirp(add, sr, at, 0.035 + 0.045 * rng(), (k) => hz * (1 + 0.55 * Math.sin(k * Math.PI)), 0.075 * (1.2 - at), rng());
      }
    },
  },
  // A star going off: a soft, very deep bloom under a shower of falling glass.
  light: {
    seconds: 3.4,
    roar: { level: 0.6, attack: 0.03, decay: 0.6, open: 5200, shut: 240, closing: 0.45 },
    boom: { level: 1.3, attack: 0.012, decay: 0.75, hz: 70 },
    flutter: 0.35, flutterHz: 9, drive: 1.5, space: 0.5,
    cracks: [[0, 0.25]],
    debris: { rate: 0, level: 0, hz: 2000 },
    extra: (add, sr, rng) => {
      const scale = [0, 2, 4, 7, 9]; // pentatonic: any two of these notes agree
      for (let i = 0; i < 46; i++) {
        const at = 0.02 + 1.5 * rng() ** 1.6;
        // High at first, sinking as the dust slows.
        const octave = Math.max(0, Math.round(3 - 1.6 * at - rng()));
        const hz = 587 * 2 ** (octave + scale[Math.floor(rng() * 5)]! / 12);
        chirp(add, sr, at, 0.35 + 0.6 * rng(), () => hz, (0.05 * (1.8 - at)) / (1 + 0.35 * octave), 0.1 + 0.8 * rng(), 3);
      }
    },
  },
  // A spell going off: a crack, a rush of air and a falling chord.
  spells: {
    seconds: 2.4,
    roar: { level: 0.95, attack: 0.006, decay: 0.38, open: 7000, shut: 300, closing: 0.24 },
    boom: { level: 1.15, attack: 0.005, decay: 0.4, hz: 90 },
    flutter: 0.4, flutterHz: 21, drive: 1.8, space: 0.45,
    cracks: [[0, 0.8], [0.034, 0.4]],
    debris: { rate: 0, level: 0, hz: 2000 },
    extra: (add, sr, rng) => {
      [1319, 988, 784, 659].forEach((hz, i) => {
        chirp(add, sr, 0.03 + i * 0.055, 1.1, (k) => hz * (1 - 0.03 * k), 0.07, 0.3 + 0.4 * rng(), 3);
      });
    },
  },
};

export const BLAST_KINDS = Object.keys(BLASTS) as SoundKind[];
/** Left and right. */
export type Sides = [Float32Array<ArrayBuffer>, Float32Array<ArrayBuffer>];

/** Renders one explosion, peaking at 0.95. */
export function renderBlast(kind: SoundKind, sr: number, rng: Rng = Math.random): Sides {
  const b = BLASTS[kind];
  const n = Math.floor(b.seconds * sr);
  const out: Sides = [new Float32Array(n), new Float32Array(n)];
  const pole = (hz: number) => 1 - Math.exp((-TAU * hz) / sr);

  // The air's flutter: slow noise shared by both sides, plus a little of each side's own.
  const slow = pole(b.flutterHz);
  const boomPole = pole(b.boom.hz);
  // Band-limiting noise takes most of its energy away; this puts it back.
  const flutterGain = Math.sqrt(2 / slow);
  const boomGain = Math.sqrt(3.2 / boomPole) * 0.42;
  let f1 = 0, f2 = 0, s1 = 0, s2 = 0, s3 = 0;
  const lp = [new Float64Array(2), new Float64Array(2)];
  const own = new Float64Array(2);
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    f1 += slow * (rng() * 2 - 1 - f1);
    f2 += slow * (f1 - f2);
    const shared = f2 * flutterGain * 1.6;

    const white = rng() * 2 - 1;
    s1 += boomPole * (white - s1);
    s2 += boomPole * (s1 - s2);
    s3 += boomPole * 0.25 * (s2 - s3); // removes what is too low to hear
    const boomEnv = Math.min(1, t / b.boom.attack) * Math.exp(-t / b.boom.decay);
    const boom = (s2 - s3) * boomGain * b.boom.level * boomEnv * (1 + 0.5 * b.flutter * shared);

    const roarEnv = Math.min(1, t / b.roar.attack) * Math.exp(-t / b.roar.decay);
    const cut = b.roar.shut + (b.roar.open - b.roar.shut) * Math.exp(-t / b.roar.closing);
    const g = pole(cut);
    const gain = Math.min(6, 0.5 * Math.sqrt(2.6 / g));
    for (let c = 0; c < 2; c++) {
      const two = lp[c]!;
      // Half the noise is common to both sides, so it has a centre as well as width.
      const noise = 0.6 * white + 0.8 * (rng() * 2 - 1);
      two[0] = two[0]! + g * (noise - two[0]!);
      two[1] = two[1]! + g * (two[0]! - two[1]!);
      own[c] = own[c]! + slow * (rng() * 2 - 1 - own[c]!);
      const flutter = Math.max(0.1, 1 + b.flutter * (shared + own[c]! * flutterGain * 0.35));
      out[c]![i] = boom + two[1]! * gain * b.roar.level * roarEnv * flutter;
    }
  }

  const add: Add = (ch, i, v) => {
    if (i < 0 || i >= n) return;
    if (ch !== 1) out[0][i] = out[0][i]! + v;
    if (ch !== 0) out[1][i] = out[1][i]! + v;
  };

  // Cracks: noise torn by its own randomness, gone in a few milliseconds.
  for (const [at, level] of b.cracks) {
    const start = Math.floor(at * sr);
    const len = Math.floor(0.05 * sr);
    let held = 0;
    for (let i = 0; i < len; i++) {
      if (rng() < 0.55) held = rng() * 2 - 1;
      const v = held * level * 1.1 * Math.min(1, i / (0.0006 * sr)) * Math.exp(-i / (0.009 * sr));
      add("both", start + i, v);
    }
  }

  // Debris: pops that thin out.
  if (b.debris.rate) {
    const g = pole(b.debris.hz);
    for (let t = 0.1; t < b.seconds * 0.8; t += -Math.log(1 - rng()) / (b.debris.rate * Math.exp(-t * 0.9))) {
      const decay = (0.0015 + 0.007 * rng()) * sr;
      const level = b.debris.level * (0.25 + 0.75 * rng() ** 2) * Math.exp(-t * 0.8);
      const pan = 0.1 + 0.8 * rng();
      const start = Math.floor(t * sr);
      let low = 0;
      for (let i = 0; i < decay * 5; i++) {
        low += g * (rng() * 2 - 1 - low);
        const v = low * 1.6 * level * Math.exp(-i / decay);
        add(0, start + i, v * (1 - pan));
        add(1, start + i, v * pan);
      }
    }
  }
  b.extra?.(add, sr, rng);

  for (const ch of out) for (let i = 0; i < n; i++) ch[i] = Math.tanh(ch[i]! * b.drive);
  echo(out, sr, b.space);

  // Same peak for all, and a clean end.
  let peak = 1e-6;
  for (const ch of out) for (let i = 0; i < n; i++) peak = Math.max(peak, Math.abs(ch[i]!));
  const fade = Math.floor(0.25 * sr);
  for (const ch of out) for (let i = 0; i < n; i++) ch[i] = ((ch[i]! * 0.95) / peak) * Math.min(1, (n - 1 - i) / fade);
  return out;
}

/** A small reverb: four delay lines feeding each other, each pass duller than the last. */
function echo(out: Sides, sr: number, amount: number) {
  const lines = [0.0497, 0.0671, 0.0839, 0.1073].map((s) => new Float32Array(Math.floor(s * sr)));
  const at = [0, 0, 0, 0];
  const dull = [0, 0, 0, 0];
  const g = 1 - Math.exp((-TAU * 1700) / sr);
  for (let i = 0; i < out[0].length; i++) {
    const l = out[0][i]!;
    const r = out[1][i]!;
    let sum = 0;
    for (let k = 0; k < 4; k++) {
      dull[k] = dull[k]! + g * (lines[k]![at[k]!]! - dull[k]!);
      sum += dull[k]!;
    }
    out[0][i] = l + amount * (dull[0]! + dull[2]!);
    out[1][i] = r + amount * (dull[1]! + dull[3]!);
    for (let k = 0; k < 4; k++) {
      // Householder mix: every line hears every other, and no energy is made.
      lines[k]![at[k]!] = (k % 2 ? r : l) * 0.6 + 0.8 * (dull[k]! - 0.5 * sum);
      at[k] = (at[k]! + 1) % lines[k]!.length;
    }
  }
}
