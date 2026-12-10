/**
 * Sound effects, synthesised: filtered noise and a few oscillators, no audio
 * files. Continuous voices follow the same numbers that drive the visuals (how
 * strongly something is held, charged or fired), and a release plays a one-off
 * explosion. Framework-free; works on an OfflineAudioContext, for measuring.
 */

export type SoundKind = "rasengan" | "fire" | "bluefire" | "lightning";

/** Each 0..1, the stronger of the two hands. */
export interface Levels {
  hold: number;
  charge: number;
  jet: number;
}

const SILENT: Levels = { hold: 0, charge: 0, jet: 0 };
/** Time constant for the voices following the hands. */
const GLIDE = 0.05;
const clamp01 = (x: number) => Math.min(1, Math.max(0, x));

/** Voice settings for a moment: gains 0..1, frequencies in Hz. */
interface Mix {
  /** Band-passed noise that pulses: wind, hiss. */
  air: number;
  airHz: number;
  airQ: number;
  pulseHz: number;
  pulseDepth: number;
  /** Low rumble: the body of a fire. */
  rumble: number;
  rumbleHz: number;
  /** Sparse pops: embers, sparks. */
  crackle: number;
  crackleHz: number;
  /** Mains-like buzz: electricity. */
  buzz: number;
  buzzHz: number;
  /** A pure tone that climbs while charging. */
  tone: number;
  toneHz: number;
}

/** What each effect sounds like at these levels. */
export function mixFor(kind: SoundKind, l: Levels): Mix {
  const hold = clamp01(l.hold);
  const c = clamp01(l.charge);
  const jet = clamp01(l.jet);
  const on = Math.max(hold, jet);
  switch (kind) {
    case "rasengan":
      // A whirl of air that spins up, over a hum.
      return {
        air: 0.3 * on + 0.35 * c, airHz: 650 + 1500 * c + 700 * jet, airQ: 2.2, pulseHz: 7 + 15 * c, pulseDepth: 0.65,
        rumble: 0.1 * on, rumbleHz: 220, crackle: 0, crackleHz: 2000, buzz: 0, buzzHz: 60,
        tone: 0.05 * on + 0.1 * c, toneHz: 150 * 2 ** (1.6 * c + jet),
      };
    case "fire":
    case "bluefire": {
      const hot = kind === "bluefire" ? 1.5 : 1;
      return {
        air: 0.06 * hold + 0.16 * c + 0.5 * jet, airHz: (900 + 900 * c + 500 * jet) * hot, airQ: 0.6, pulseHz: 4 + 8 * c, pulseDepth: 0.3,
        rumble: 0.5 * on + 0.4 * c, rumbleHz: (260 + 500 * c + 500 * jet) * hot,
        crackle: 0.5 * hold * (1 - 0.5 * c), crackleHz: 1400 * hot, buzz: 0, buzzHz: 60,
        tone: 0.07 * c, toneHz: 70 * hot * 2 ** (1.5 * c),
      };
    }
    case "lightning":
      return {
        air: 0.1 * on + 0.12 * c, airHz: 4200, airQ: 0.7, pulseHz: 23, pulseDepth: 0.9,
        rumble: 0, rumbleHz: 200, crackle: 0.55 * on + 0.35 * c + 0.3 * jet, crackleHz: 2800,
        buzz: 0.1 * on + 0.1 * c + 0.1 * jet, buzzHz: 55 * 2 ** (c + 0.5 * jet),
        tone: 0.04 * c, toneHz: 220 * 2 ** (2 * c),
      };
  }
}

export class SoundEngine {
  private readonly out: GainNode;
  private readonly noise: AudioBuffer;
  private readonly params: Record<string, AudioParam>;
  private readonly target = new Map<AudioParam, number>();

  constructor(private readonly ctx: BaseAudioContext) {
    // Keeps an explosion on top of everything else in check.
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -14;
    limiter.ratio.value = 12;
    limiter.attack.value = 0.002;
    limiter.release.value = 0.2;
    this.out = ctx.createGain();
    this.out.gain.value = 0.55;
    // The compressor lets the first few milliseconds of a blast through; a soft
    // clip after it guarantees the output never passes ±1.
    const soft = ctx.createWaveShaper();
    soft.curve = Float32Array.from({ length: 1025 }, (_, i) => Math.tanh((i / 512 - 1) * 1.5) / Math.tanh(1.5) * 0.95);
    this.out.connect(limiter).connect(soft).connect(ctx.destination);

    this.noise = noiseBuffer(ctx, 3);
    const gain = (to: AudioNode = this.out) => {
      const g = ctx.createGain();
      g.gain.value = 0;
      g.connect(to);
      return g;
    };
    const filter = (type: BiquadFilterType, hz: number, to: AudioNode) => {
      const f = ctx.createBiquadFilter();
      f.type = type;
      f.frequency.value = hz;
      f.connect(to);
      return f;
    };
    const loop = (buffer: AudioBuffer, to: AudioNode, rate = 1) => {
      const s = ctx.createBufferSource();
      s.buffer = buffer;
      s.loop = true;
      s.playbackRate.value = rate;
      s.connect(to);
      s.start();
    };
    const osc = (type: OscillatorType, hz: number, to: AudioNode | AudioParam) => {
      const o = ctx.createOscillator();
      o.type = type;
      o.frequency.value = hz;
      if (to instanceof AudioParam) o.connect(to);
      else o.connect(to);
      o.start();
      return o;
    };

    // Air: noise → band-pass → pulsing gain → level.
    const air = gain();
    const pulse = ctx.createGain();
    pulse.connect(air);
    const pulseDepth = ctx.createGain();
    pulseDepth.gain.value = 0;
    pulseDepth.connect(pulse.gain);
    const pulseOsc = osc("sine", 6, pulseDepth);
    const airBand = filter("bandpass", 900, pulse);
    loop(this.noise, airBand);

    const rumble = gain();
    const rumbleLow = filter("lowpass", 300, rumble);
    loop(this.noise, rumbleLow, 0.5);

    const crackle = gain();
    const crackleHigh = filter("highpass", 1800, crackle);
    loop(crackleBuffer(ctx, 4), crackleHigh);

    const buzz = gain();
    const buzzLow = filter("lowpass", 1600, buzz);
    const saws = [osc("sawtooth", 55, buzzLow), osc("sawtooth", 55, buzzLow)];
    saws[1]!.detune.value = 22;

    const tone = gain();
    const sine = osc("sine", 110, tone);

    this.params = {
      air: air.gain, airHz: airBand.frequency, airQ: airBand.Q, pulseHz: pulseOsc.frequency, pulseDepth: pulseDepth.gain,
      rumble: rumble.gain, rumbleHz: rumbleLow.frequency,
      crackle: crackle.gain, crackleHz: crackleHigh.frequency,
      buzz: buzz.gain, buzzHz: saws[0]!.frequency, buzzHz2: saws[1]!.frequency,
      tone: tone.gain, toneHz: sine.frequency,
    };
  }

  /** Call every frame; only real changes reach the audio thread. */
  set(kind: SoundKind, levels: Levels): void {
    const mix = mixFor(kind, levels);
    for (const [name, param] of Object.entries(this.params)) {
      const value = mix[(name === "buzzHz2" ? "buzzHz" : name) as keyof Mix];
      const last = this.target.get(param);
      if (last !== undefined && Math.abs(value - last) <= Math.max(1e-4, Math.abs(last) * 0.01)) continue;
      this.target.set(param, value);
      param.setTargetAtTime(value, this.ctx.currentTime, GLIDE);
    }
  }

  silence(): void {
    this.set("fire", SILENT);
  }

  /** The explosion. strength: charge at release, 0..1. */
  release(kind: SoundKind, strength: number): void {
    const s = 0.45 + 0.55 * clamp01(strength);
    // The thump under all of them.
    this.drop(kind === "lightning" ? 110 : 170, 34, 0.55 * s + 0.15, 1.1 * s);
    switch (kind) {
      case "rasengan":
        this.sweep("bandpass", [500, 3200, 260], 1.0, 1.5 * s, 1.1);
        this.sweep("lowpass", [1800, 500, 90], 0.8, 0.7 * s);
        break;
      case "fire":
        this.sweep("lowpass", [4500, 900, 110], 1.1, 1.3 * s);
        break;
      case "bluefire":
        this.sweep("lowpass", [7500, 1500, 150], 0.95, 1.1 * s);
        break;
      case "lightning":
        // A sharp crack, then thunder rolling off.
        this.sweep("highpass", [3500, 1800, 900], 0.14, 1.6 * s);
        this.sweep("lowpass", [2600, 500, 70], 1.3, 1.2 * s);
        break;
    }
  }

  /** A sine falling in pitch: a drum-like thump. */
  private drop(from: number, to: number, seconds: number, level: number) {
    const t = this.ctx.currentTime;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.frequency.setValueAtTime(from, t);
    o.frequency.exponentialRampToValueAtTime(to, t + seconds * 0.6);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(level, t + 0.005);
    g.gain.exponentialRampToValueAtTime(0.001, t + seconds);
    o.connect(g).connect(this.out);
    o.start(t);
    o.stop(t + seconds + 0.05);
  }

  /** A noise burst through a filter that glides through three frequencies. */
  private sweep(type: BiquadFilterType, hz: [number, number, number], seconds: number, level: number, q = 0.7) {
    const t = this.ctx.currentTime;
    const n = this.ctx.createBufferSource();
    const f = this.ctx.createBiquadFilter();
    const g = this.ctx.createGain();
    n.buffer = this.noise;
    f.type = type;
    f.Q.value = q;
    f.frequency.setValueAtTime(hz[0], t);
    f.frequency.exponentialRampToValueAtTime(hz[1], t + seconds * 0.25);
    f.frequency.exponentialRampToValueAtTime(hz[2], t + seconds);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(level, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.001, t + seconds);
    n.connect(f).connect(g).connect(this.out);
    n.start(t, Math.random());
    n.stop(t + seconds + 0.05);
  }
}

function noiseBuffer(ctx: BaseAudioContext, seconds: number): AudioBuffer {
  const buf = ctx.createBuffer(1, Math.ceil(seconds * ctx.sampleRate), ctx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  return buf;
}

/** Short noise pops at random times and strengths: embers, or sparks, depending on the filter after it. */
function crackleBuffer(ctx: BaseAudioContext, seconds: number): AudioBuffer {
  const sr = ctx.sampleRate;
  const buf = ctx.createBuffer(1, Math.ceil(seconds * sr), sr);
  const d = buf.getChannelData(0);
  for (let t = 0; t < seconds - 0.05; t += -Math.log(1 - Math.random()) / 26) {
    const level = 0.2 + 0.8 * Math.random() ** 3;
    const decay = (0.002 + 0.008 * Math.random()) * sr;
    const start = Math.floor(t * sr);
    for (let i = 0; i < decay * 5 && start + i < d.length; i++) {
      d[start + i] = d[start + i]! + (Math.random() * 2 - 1) * level * Math.exp(-i / decay);
    }
  }
  return buf;
}
