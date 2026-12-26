import type { Game } from '../sim/game';
import { Rng } from '../sim/rng';
import { danger, Listener, type Cue } from './cues';
import { STEP_LENGTH, writeStep } from './music';
import { createMaster, createNoise, Engine, Synth } from './synth';

export interface SoundSettings {
  sounds: boolean;
  music: boolean;
}

/** Long enough for the crash to ring out before audio stops. */
export const CRASH_TAIL_MS = 3200;
const FADE_SECONDS = 0.03;
/** The hum changes slowly, so it doesn't need setting every frame. */
const ENGINE_EVERY = 0.1;
/** Music is written this far ahead, so a slow frame never leaves a hole. */
const WRITE_AHEAD = 0.3;

/** What the hum and the music should match, each 0 to 1. */
export interface Scene {
  pace: number;
  boost: number;
  danger: number;
  flying: boolean;
  music: boolean;
  /** Under water, from 0 to 1. Everything loses its edge. */
  deep?: number;
}

interface Rig {
  ctx: AudioContext;
  water: BiquadFilterNode;
  volume: GainNode;
  cues: Synth;
  bed: Synth;
  engine: Engine;
}

/**
 * All the game's sound. If the phone can't or won't play it, the game carries
 * on in silence and nothing here throws.
 */
export class Sound {
  private rig: Rig | null = null;
  private broken = false;
  private awake = false;
  private timer = 0;
  private readonly listener = new Listener();
  /** Cues from the moment before audio got going, such as the very first. */
  private waiting: Cue[] = [];
  private readonly rng = new Rng(23);
  private mood = 0;
  private engineIn = 0;
  private step = 0;
  /** When the next step of music is due, on the audio clock. */
  private nextStep = 0;

  constructor(private readonly settings: SoundSettings) {}

  /** Start or carry on. Phones only allow this during a real touch. */
  wake(): void {
    clearTimeout(this.timer);
    if (!this.settings.sounds && !this.settings.music) return;
    this.rig ??= this.build();
    if (!this.rig) return;
    const { ctx, volume, cues, bed } = this.rig;
    if (!this.awake) {
      this.awake = true;
      cues.flush();
      bed.flush();
      this.step -= this.step % 16;
      this.nextStep = 0;
      volume.gain.cancelScheduledValues(ctx.currentTime);
      volume.gain.setTargetAtTime(1, ctx.currentTime, FADE_SECONDS);
    }
    // Phone calls and other apps can stop audio too, so always check.
    if (ctx.state !== 'running') ctx.resume().catch(() => {});
  }

  /** Fall silent and let the phone rest, now or after a while. */
  rest(after = 0): void {
    clearTimeout(this.timer);
    if (!this.rig || !this.awake) return;
    if (after > 0) {
      this.timer = window.setTimeout(() => this.rest(), after);
      return;
    }
    this.awake = false;
    this.waiting.length = 0;
    const { ctx, volume } = this.rig;
    volume.gain.cancelScheduledValues(ctx.currentTime);
    volume.gain.setTargetAtTime(0, ctx.currentTime, FADE_SECONDS / 2);
    this.timer = window.setTimeout(() => void ctx.suspend().catch(() => {}), 120);
  }

  /** Call every frame, after the rules have moved and before drawing. */
  update(game: Game, dt: number): void {
    // Always listen, so switching sound on mid-run doesn't replay old news.
    const cues = this.listener.hear(game);
    const { startSpeed, topSpeed } = game.tuning;
    const pace = (game.course.speedAt(game.s) - startSpeed) / Math.max(1, topSpeed - startSpeed);
    // The music carries on, at its calmest, while you choose an upgrade.
    this.feed(cues, { pace, boost: game.boost, danger: danger(game), flying: game.phase === 'running', music: game.phase === 'running' || game.phase === 'choosing' }, dt);
  }

  /** Plays these cues now, and moves the hum and the music along. */
  feed(cues: readonly Cue[], now: Scene, dt: number): void {
    const { rig, settings } = this;
    if (!rig || !this.awake) return;
    if (settings.sounds) this.waiting = [...this.waiting, ...cues].slice(-6);
    if (rig.ctx.state !== 'running') return;
    for (const cue of this.waiting) rig.cues.play(cue);
    this.waiting.length = 0;

    if ((this.engineIn -= dt) <= 0) {
      this.engineIn = ENGINE_EVERY;
      rig.engine.set(Math.max(0, Math.min(1, now.pace)), now.boost, settings.sounds && now.flying);
    }
    const { water, ctx } = rig;
    water.frequency.setTargetAtTime(now.deep ? 20_000 * 0.03 ** now.deep : 20_000, ctx.currentTime, 0.05);
    // Tension arrives quickly and drains away slowly.
    this.mood += (now.danger - this.mood) * (1 - Math.exp(-dt / (now.danger > this.mood ? 1.5 : 5)));
    if (settings.music && now.music) this.playMusic(rig);
  }

  private playMusic({ ctx, bed }: Rig): void {
    const now = ctx.currentTime;
    if (this.nextStep < now) this.nextStep = now + 0.05;
    while (this.nextStep < now + WRITE_AHEAD) {
      for (const note of writeStep(this.step, this.mood, this.rng)) bed.note(note, this.nextStep - now);
      this.step++;
      this.nextStep += STEP_LENGTH;
    }
  }

  private build(): Rig | null {
    if (this.broken) return null;
    try {
      // Mix with whatever is already playing, such as an audiobook.
      const session = (navigator as { audioSession?: { type: string } }).audioSession;
      if (session) session.type = 'ambient';
      const ctx = new AudioContext({ latencyHint: 'interactive' });
      const volume = ctx.createGain();
      volume.gain.value = 0;
      const water = ctx.createBiquadFilter();
      water.type = 'lowpass';
      water.frequency.value = 20_000;
      volume.connect(water);
      water.connect(createMaster(ctx));
      const noise = createNoise(ctx);
      return { ctx, water, volume, cues: new Synth(ctx, volume, noise), bed: new Synth(ctx, volume, noise), engine: new Engine(ctx, volume, noise) };
    } catch {
      this.broken = true;
      return null;
    }
  }
}
