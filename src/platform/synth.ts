import { Rng } from '../sim/rng';
import type { Cue } from './cues';
import type { MusicNote } from './music';
import { STEP_LENGTH } from './music';

// Every sound in the game, made from simple waves and noise. Works in a live
// or an offline audio context, so levels can be measured without speakers.

/** D minor pentatonic from the A below. Shards climb it. */
const SCALE = [69, 72, 74, 77, 79, 81, 84, 86, 89, 91];
const hz = (midi: number): number => 440 * 2 ** ((midi - 69) / 12);

/** Small repeating sounds give way first when a lot is happening. */
const MINOR = new Set<Cue['kind']>(['gun', 'drone', 'rocket', 'enemyShot', 'hit', 'clang']);
const MINOR_VOICES = 14;
const MAX_VOICES = 36;

/** Nothing leaves louder than this: about -4 dB below full. */
const CEILING = 0.62;

/** The way out: evens out loud moments, then a hard promise never to blare. */
export function createMaster(ctx: BaseAudioContext): AudioNode {
  const squash = ctx.createDynamicsCompressor();
  squash.threshold.value = -16;
  squash.knee.value = 8;
  squash.ratio.value = 8;
  squash.attack.value = 0.004;
  squash.release.value = 0.2;
  // Browsers turn a compressor's output up by themselves. This undoes it.
  const trim = ctx.createGain();
  trim.gain.value = 0.42;
  const ceiling = ctx.createWaveShaper();
  ceiling.curve = Float32Array.from({ length: 1025 }, (_, i) => CEILING * Math.tanh((i / 512 - 1) / CEILING));
  squash.connect(trim).connect(ceiling).connect(ctx.destination);
  return squash;
}

export function createNoise(ctx: BaseAudioContext): AudioBuffer {
  const buffer = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
  const rng = new Rng(5);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = rng.range(-1, 1);
  return buffer;
}

interface Envelope {
  /** Seconds from now. */
  at?: number;
  attack?: number;
  hold?: number;
  decay: number;
  gain: number;
  pan?: number;
}

interface Tone extends Envelope {
  from: number;
  to?: number;
  type?: OscillatorType;
  /** Softens bright waves. */
  cutoff?: number;
}

interface Hiss extends Envelope {
  from: number;
  to?: number;
  filter?: BiquadFilterType;
  q?: number;
}

export class Synth {
  /** Sounds playing now. */
  live = 0;
  private bus: GainNode;
  private readonly rng = new Rng(11);

  constructor(private readonly ctx: BaseAudioContext, private readonly out: AudioNode, private readonly noise: AudioBuffer) {
    this.bus = ctx.createGain();
    this.bus.connect(out);
  }

  /** Drops everything still ringing. Only call this while silent. */
  flush(): void {
    this.bus.disconnect();
    this.bus = this.ctx.createGain();
    this.bus.connect(this.out);
  }

  /** Joins a source to the way out, always easing in and out so nothing clicks. */
  private shape(source: AudioScheduledSourceNode, last: AudioNode, sweep: AudioParam, from: number, to: number, e: Envelope): void {
    const { at = 0, attack = 0.004, hold = 0, decay, gain, pan = 0 } = e;
    const begin = this.ctx.currentTime + 0.004 + at;
    const fall = begin + attack + hold;
    const end = fall + decay * 1.4;
    sweep.setValueAtTime(from, begin);
    if (to !== from) sweep.exponentialRampToValueAtTime(to, fall + decay);
    const level = this.ctx.createGain();
    level.gain.setValueAtTime(0, begin);
    level.gain.linearRampToValueAtTime(gain, begin + attack);
    level.gain.setTargetAtTime(0, fall, decay / 5);
    last.connect(level);
    let tail: AudioNode = level;
    if (pan !== 0 && this.ctx.createStereoPanner) {
      const panner = this.ctx.createStereoPanner();
      // Gentle, as one earbud should still hear everything.
      panner.pan.value = pan * 0.5;
      tail = level.connect(panner);
    }
    tail.connect(this.bus);
    source.start(begin);
    source.stop(end);
    this.live++;
    source.onended = () => {
      this.live--;
      tail.disconnect();
    };
  }

  private tone(t: Tone): void {
    const osc = this.ctx.createOscillator();
    osc.type = t.type ?? 'sine';
    let last: AudioNode = osc;
    if (t.cutoff) {
      const soft = this.ctx.createBiquadFilter();
      soft.frequency.value = t.cutoff;
      last = osc.connect(soft);
    }
    this.shape(osc, last, osc.frequency, t.from, t.to ?? t.from, t);
  }

  private hiss(h: Hiss): void {
    const source = this.ctx.createBufferSource();
    source.buffer = this.noise;
    source.loop = true;
    // Start somewhere new each time, so repeats don't sound stamped out.
    source.loopStart = this.rng.range(0, 1);
    const filter = this.ctx.createBiquadFilter();
    filter.type = h.filter ?? 'lowpass';
    filter.Q.value = h.q ?? 0.7;
    this.shape(source, source.connect(filter), filter.frequency, h.from, h.to ?? h.from, h);
  }

  /** A soft bell. */
  private bell(midi: number, gain: number, decay: number, at = 0): void {
    this.tone({ from: hz(midi), gain, decay, at });
    this.tone({ from: hz(midi) * 2.004, gain: gain * 0.28, decay: decay * 0.5, at });
  }

  play({ kind, size, pan, step, delay: at }: Cue): void {
    if (this.live > (MINOR.has(kind) ? MINOR_VOICES : MAX_VOICES)) return;
    const vary = this.rng.range(0.94, 1.06);
    switch (kind) {
      case 'start':
        this.hiss({ from: 260, to: 1400, filter: 'bandpass', attack: 0.35, decay: 0.7, gain: 0.09 });
        this.bell(62, 0.06, 1.1);
        this.bell(69, 0.05, 1.2, 0.12);
        break;
      case 'gun':
        this.tone({ type: 'triangle', from: 760 * vary, to: 380 * vary, decay: 0.05, gain: 0.02 });
        this.hiss({ from: 2300 * vary, filter: 'bandpass', q: 1.2, decay: 0.022, gain: 0.014 });
        break;
      case 'drone':
        this.tone({ from: 1180 * vary, to: 820 * vary, decay: 0.04, gain: 0.009 });
        break;
      case 'rocket':
        this.hiss({ from: 500 * vary, to: 1700 * vary, filter: 'bandpass', attack: 0.03, decay: 0.2, gain: 0.035 });
        break;
      case 'enemyShot':
        this.tone({ type: 'triangle', from: 440 * vary, to: 200 * vary, decay: 0.16, gain: 0.05, pan });
        break;
      case 'hit':
        this.hiss({ from: (size > 0.8 ? 3200 : 1500) * vary, filter: 'bandpass', q: 1.5, decay: 0.04, gain: 0.03 * (0.6 + size), pan });
        break;
      case 'clang':
        this.tone({ from: 1174 * vary, decay: 0.14, gain: 0.018, pan });
        this.tone({ from: 1174 * 1.52 * vary, decay: 0.09, gain: 0.01, pan });
        break;
      case 'boom': {
        const big = Math.sqrt(size);
        this.hiss({ from: 1500 / big, to: 110, attack: 0.005, decay: 0.24 * big, gain: 0.13 * big, pan });
        this.tone({ from: 150 / big + 30, to: 44, decay: 0.2 * big, gain: 0.11 * big, pan });
        break;
      }
      case 'smash':
        this.hiss({ from: 2600, to: 320, decay: 0.2, gain: 0.15, pan });
        this.hiss({ from: 900 * vary, filter: 'bandpass', q: 3, decay: 0.12, gain: 0.12, pan, at: 0.05 });
        this.tone({ type: 'triangle', from: 210, to: 80, decay: 0.16, gain: 0.12, pan });
        break;
      case 'shard': {
        // At the top it circles the last few notes instead of getting shrill.
        const top = SCALE.length - 1;
        const note = SCALE[step <= top ? step : top - ((step - top) % 3)]!;
        this.bell(note, 0.05, 0.28, at);
        break;
      }
      case 'levelUp':
        // A happy climb that lands softly, then leaves you in peace to read.
        [62, 65, 69, 72, 74, 77, 81].forEach((n, i) => this.bell(n, 0.06 + i * 0.003, i === 6 ? 1.6 : 0.5, i * 0.055));
        this.hiss({ from: 700, to: 4200, filter: 'bandpass', attack: 0.3, decay: 0.5, gain: 0.04 });
        break;
      case 'newCards':
        // Three cards landing, one after another.
        [0, 0.07, 0.14].forEach((wait, i) => {
          this.hiss({ from: 2400 + i * 500, filter: 'bandpass', q: 1.2, decay: 0.06, gain: 0.09, at: wait });
          this.bell([69, 72, 74][i]!, 0.035, 0.3, wait);
        });
        break;
      case 'flick':
        // One card snapped off the table. The chime follows when it takes effect.
        this.hiss({ from: 3400, filter: 'bandpass', q: 1, decay: 0.09, gain: 0.16, at: 0 });
        this.tone({ type: 'triangle', from: 210, to: 120, decay: 0.07, gain: 0.09 });
        break;
      case 'fork':
        this.bell(69, 0.055, 0.6);
        this.bell(74, 0.05, 0.6, 0.16);
        break;
      case 'chosen':
        this.tone({ type: 'triangle', from: hz(50), decay: 0.5, gain: 0.1 });
        [69, 74, 81].forEach((n, i) => this.bell(n, 0.08, 0.8, i * 0.05));
        break;
      case 'overdrive':
        this.tone({ type: 'sawtooth', from: 147, to: 587, cutoff: 1500, attack: 0.05, decay: 0.45, gain: 0.08 });
        [74, 81, 86].forEach((n, i) => this.bell(n, 0.05, 0.4, 0.12 + i * 0.05));
        break;
      case 'bubble':
        this.tone({ from: 294, to: 440, attack: 0.08, hold: 0.1, decay: 0.7, gain: 0.09 });
        this.tone({ from: 298, to: 660, attack: 0.12, hold: 0.1, decay: 0.8, gain: 0.06 });
        break;
      case 'magnet':
        [0, 0.13, 0.26].forEach((wait, i) => this.tone({ type: 'triangle', from: 196, to: 294 + i * 73, attack: 0.02, decay: 0.2, gain: 0.08, at: wait }));
        break;
      case 'repair':
        [65, 69, 72, 77].forEach((n, i) => this.bell(n, 0.065, 0.9, i * 0.09));
        break;
      case 'nova':
        this.hiss({ from: 5200, to: 90, attack: 0.02, decay: 1.2, gain: 0.26 });
        this.tone({ from: 190, to: 36, decay: 0.9, gain: 0.24 });
        [74, 81].forEach((n) => this.bell(n, 0.05, 1.4, 0.06));
        break;
      case 'missiles':
        [0, 0.08, 0.16].forEach((wait) => this.hiss({ from: 420, to: 2200, filter: 'bandpass', attack: 0.04, decay: 0.24, gain: 0.1, at: wait }));
        [69, 74, 77].forEach((n, i) => this.bell(n, 0.055, 0.5, i * 0.08));
        break;
      case 'bolts':
        [74, 77, 81, 86].forEach((n, i) => this.tone({ type: 'triangle', from: hz(n), decay: 0.22, gain: 0.07, at: i * 0.05 }));
        break;
      case 'doorUp':
        // Each number is a step higher, so you can hear it filling.
        this.bell([74, 77, 81, 86][Math.min(step, 4) - 1] ?? 74, 0.085, 0.5);
        this.tone({ type: 'triangle', from: hz(62), decay: 0.18, gain: 0.06, pan });
        break;
      case 'sparkle':
        [0, 0.09, 0.2].forEach((wait) => this.tone({ from: hz(this.rng.pick([86, 89, 91, 93])), decay: 0.3, gain: 0.016, pan, at: wait }));
        break;
      case 'treasure':
        [62, 69, 74, 77, 81, 86, 89].forEach((n, i) => this.bell(n, 0.075, 1.3, i * 0.06));
        this.tone({ type: 'triangle', from: hz(50), attack: 0.01, decay: 0.8, gain: 0.12 });
        this.hiss({ from: 2500, to: 7000, filter: 'bandpass', attack: 0.15, decay: 0.8, gain: 0.05 });
        break;
      case 'pulse':
        this.tone({ from: 125, to: 62, attack: 0.015, decay: 0.3, gain: 0.13 });
        this.hiss({ from: 900, to: 260, filter: 'bandpass', attack: 0.02, decay: 0.3, gain: 0.06 });
        break;
      case 'graze':
        this.hiss({ from: 3000, to: 5200, filter: 'bandpass', q: 1.4, attack: 0.02, decay: 0.09, gain: 0.05 });
        this.bell(86, 0.022, 0.16);
        break;
      case 'fusion':
        [50, 57, 62, 65, 69, 72, 76].forEach((n, i) => this.bell(n, 0.075, 2, i * 0.045));
        this.tone({ type: 'triangle', from: hz(38), decay: 1.4, gain: 0.12, attack: 0.02 });
        this.hiss({ from: 500, to: 5000, filter: 'bandpass', attack: 0.25, decay: 0.9, gain: 0.05 });
        break;
      case 'shieldLost':
        this.hiss({ from: 1900, to: 160, decay: 0.35, gain: 0.24 });
        this.tone({ type: 'triangle', from: 330, to: 98, decay: 0.42, gain: 0.2 });
        this.tone({ type: 'triangle', from: 466, to: 139, decay: 0.3, gain: 0.08 });
        break;
      case 'crash':
        this.hiss({ from: 2400, to: 70, attack: 0.006, decay: 1.3, gain: 0.34 });
        this.tone({ from: 130, to: 32, decay: 1.1, gain: 0.3 });
        // Lands on the home chord, so the end of a run sounds finished.
        [50, 57, 65].forEach((n, i) => this.tone({ from: hz(n), attack: 0.15, decay: 1.7, gain: 0.05, at: 0.25 + i * 0.05 }));
        break;
      case 'beamWarn':
        // Rises for exactly as long as the warning lasts.
        this.tone({ type: 'triangle', from: 220, to: 587, attack: size * 0.75, decay: size * 0.25, gain: 0.075 });
        this.tone({ type: 'triangle', from: 222, to: 594, attack: size * 0.75, decay: size * 0.25, gain: 0.05 });
        break;
      case 'beamFire':
        this.tone({ type: 'sawtooth', from: 147, to: 110, cutoff: 900, attack: 0.012, hold: 0.42, decay: 0.3, gain: 0.12 });
        this.hiss({ from: 1800, to: 700, filter: 'bandpass', attack: 0.01, hold: 0.4, decay: 0.3, gain: 0.11 });
        break;
      case 'drum':
        // A skin the size of a house, hit harder each time.
        this.tone({ from: 96, to: 34, decay: 0.42, gain: 0.3 * Math.min(1.3, size) });
        this.hiss({ from: 420, to: 60, decay: 0.12, gain: 0.16 * size });
        break;
      case 'bossArrive':
        for (const n of [38, 45, 50, 53]) {
          this.tone({ type: 'sawtooth', from: hz(n), cutoff: 420, attack: 1.1, hold: 0.7, decay: 1.8, gain: 0.075 });
        }
        this.hiss({ from: 90, to: 420, attack: 1.4, decay: 1.6, gain: 0.16 });
        break;
      case 'coreOpen':
        [62, 65, 69].forEach((n, i) => this.bell(n, 0.075, 0.8, i * 0.09));
        break;
      case 'bossDown':
        [38, 50, 57, 62, 69, 74, 76, 81].forEach((n, i) => this.bell(n, 0.07, 3, 0.35 + i * 0.09));
        this.hiss({ from: 1300, to: 60, decay: 1.6, gain: 0.26 });
        break;
      case 'boost':
        this.hiss({ from: 380, to: 1900, filter: 'bandpass', attack: 0.16, decay: 0.55, gain: 0.14 });
        break;
    }
  }

  /** One note of the music bed. `at` is seconds from now. */
  note({ layer, midi, steps, gain }: MusicNote, at: number): void {
    const length = steps * STEP_LENGTH;
    if (layer === 'pad') {
      this.tone({ type: 'triangle', from: hz(midi), cutoff: 620, attack: 2.2, hold: length - 2.2, decay: 3, gain: 0.02 * gain, at });
      this.tone({ from: hz(midi) * 1.003, attack: 2.6, hold: length - 2.6, decay: 3, gain: 0.012 * gain, at });
    } else if (layer === 'keys') {
      this.tone({ from: hz(midi), attack: 0.012, decay: 1.9, gain: 0.032 * gain, at });
      // A faint echo, so single notes feel like they hang in the haze.
      this.tone({ from: hz(midi), attack: 0.02, decay: 1.5, gain: 0.011 * gain, at: at + STEP_LENGTH * 1.5 });
    } else if (layer === 'bass') {
      this.tone({ type: 'triangle', from: hz(midi + 12), cutoff: 480, attack: 0.02, decay: length, gain: 0.06 * gain, at });
    } else if (layer === 'arp') {
      this.tone({ type: 'triangle', from: hz(midi), cutoff: 1500, attack: 0.01, decay: 0.42, gain: 0.018 * gain, at });
    } else {
      this.tone({ from: 120, to: 52, attack: 0.004, decay: 0.2, gain: 0.09 * gain, at });
      this.hiss({ from: 5200, filter: 'highpass', decay: 0.05, gain: 0.007 * gain, at: at + STEP_LENGTH * 2 });
    }
  }
}

/** The ship's hum. Runs all the time and follows the speed. */
export class Engine {
  private readonly level: GainNode;
  private readonly soft: BiquadFilterNode;
  private readonly wind: BiquadFilterNode;
  private readonly windLevel: GainNode;
  private readonly waves: OscillatorNode[];

  constructor(private readonly ctx: BaseAudioContext, out: AudioNode, noise: AudioBuffer) {
    this.level = ctx.createGain();
    this.level.gain.value = 0;
    this.level.connect(out);
    this.soft = ctx.createBiquadFilter();
    this.soft.frequency.value = 260;
    this.soft.connect(this.level);
    // Two notes very slightly apart make a slow, warm wobble.
    this.waves = [0, 5].map((cents) => {
      const wave = ctx.createOscillator();
      wave.type = 'sawtooth';
      wave.frequency.value = 73;
      wave.detune.value = cents;
      wave.connect(this.soft);
      wave.start();
      return wave;
    });
    this.wind = ctx.createBiquadFilter();
    this.wind.type = 'bandpass';
    this.wind.Q.value = 0.6;
    this.wind.frequency.value = 500;
    this.windLevel = ctx.createGain();
    this.windLevel.gain.value = 0;
    const air = ctx.createBufferSource();
    air.buffer = noise;
    air.loop = true;
    air.connect(this.wind).connect(this.windLevel).connect(out);
    air.start();
  }

  /** `speed` runs from 0 to 1. Zero volume lets it glide to a stop. */
  set(speed: number, boost: number, on: boolean): void {
    const t = this.ctx.currentTime;
    const ease = on ? 0.18 : 0.3;
    const pitch = on ? 73 * (1 + speed * 0.35 + boost * 0.18) : 40;
    for (const wave of this.waves) wave.frequency.setTargetAtTime(pitch, t, ease);
    this.soft.frequency.setTargetAtTime(230 + speed * 130 + boost * 260, t, ease);
    this.level.gain.setTargetAtTime(on ? 0.026 + boost * 0.012 : 0, t, ease);
    this.wind.frequency.setTargetAtTime(420 + speed * 420 + boost * 500, t, ease);
    this.windLevel.gain.setTargetAtTime(on ? 0.012 + speed * 0.012 + boost * 0.02 : 0, t, ease);
  }
}
