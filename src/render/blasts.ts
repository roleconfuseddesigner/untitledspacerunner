import type { Effect } from '../sim/combat';
import { clamp, lerp } from '../sim/maths';
import { Rng } from '../sim/rng';
import { PATHS } from '../sim/upgrades';
import { joint, newPose, QUAD } from './parts';
import type { Stage } from './stage';

type What = 'puff' | 'dust' | 'chunk' | 'plate' | 'spark' | 'ring' | 'flash' | 'wave';

interface Bit {
  what: What;
  d: number; x: number; y: number;
  vd: number; vx: number; vy: number;
  size: number;
  life: number;
  full: number;
  colour: number;
  turn: number;
  spin: number;
  alpha: number;
}

const MOST = 330;
const PLUM = 0x4a2b4e;
const WAVE_BARS = 40;

/** Explosions, debris and sparks. Quick, bold, and gone before the next thing. */
export class Blasts {
  private readonly rng = new Rng(5);
  private readonly calm = matchMedia('(prefers-reduced-motion: reduce)');
  private bits: Bit[] = [];
  private readonly pose = newPose();
  private readonly part = newPose();

  constructor(private readonly stage: Stage) {}

  reset(): void {
    this.bits = [];
  }

  private bit(what: What, d: number, x: number, y: number, size: number, life: number, colour: number, vd = 0, vx = 0, vy = 0, alpha = 1): void {
    if (this.bits.length >= MOST) return;
    const r = this.rng;
    this.bits.push({ what, d, x, y, vd, vx, vy, size, life, full: life, colour, turn: r.range(0, 6.28), spin: r.range(-9, 9), alpha });
  }

  /** Throws `n` of something outwards at up to `speed`. */
  private scatter(what: What, n: number, d: number, x: number, y: number, size: number, life: number, colours: readonly number[], speed: number, drift = 0): void {
    const r = this.rng;
    for (let i = 0; i < n; i++) {
      const a = r.range(0, Math.PI * 2);
      const v = speed * r.range(0.45, 1);
      this.bit(what, d, x, y, size * r.range(0.6, 1.25), life * r.range(0.65, 1.1), r.pick(colours), drift + r.range(-0.6, 0.6) * speed, Math.cos(a) * v, Math.sin(a) * v);
    }
  }

  /** `speed` is how fast the ship flies, so broken walls are left behind. */
  add(fx: Effect, speed: number): void {
    const r = this.rng;
    const { kind, d, x, y, size } = fx;
    if (kind === 'boom') this.fireball(d, x, y, size);
    else if (kind === 'smash') {
      const drift = -speed * 0.7;
      this.scatter('chunk', 12, d, x, y, 0.85, 0.7, [0xffa27a, 0xffc4a4, 0xd97a58], 17, drift);
      this.scatter('dust', 4, d, x, y, 1.5, 0.36, [0xffc9ae, 0xf0a58c], 9, drift);
      this.bit('ring', d, x, y, 4.6, 0.24, 0xffe2d0, drift);
      this.bit('flash', d, x, y, 3.6, 0.09, 0xfff3e6, drift);
    } else if (kind === 'hurt') {
      this.scatter('spark', 12, d, x, y, 0.34, 0.42, [0xffc21a, 0xffffff], 15);
      this.bit('ring', d, x, y, 4.2, 0.3, 0xffc21a);
      this.bit('flash', d, x, y, 3.4, 0.12, 0xfff0c8);
    } else if (kind === 'spark') {
      this.scatter('spark', 2, d, x, y, 0.24, 0.17, [0xc9fbff], 9);
      if (size > 0.7) this.bit('ring', d, x, y, 1.5, 0.18, 0xc9fbff);
      else this.bit('flash', d, x, y, 0.7, 0.07, 0xffffff);
    } else if (kind === 'clang') {
      // Bounced off: cold and grey, so it never looks like damage.
      this.bit('spark', d - 1, x, y, 0.22, 0.2, 0xa9a6c4, r.range(-14, -4), r.range(-13, 13), r.range(-13, 13));
      this.bit('ring', d - 1, x + r.range(-0.8, 0.8), y + r.range(-0.8, 0.8), 0.9, 0.14, 0xa9a6c4);
    } else if (kind === 'pulse') {
      this.bit('wave', d, x, y - 0.6, size, 0.35, PATHS.tank.colour);
      this.bit('flash', d, x, y, 2.4, 0.14, PATHS.tank.colour, 0, 0, 0, 0.6);
    } else if (kind === 'nova') {
      // A shell that races ahead. The flash is a wash, not a white-out.
      const soft = this.calm.matches ? 0.35 : 1;
      this.bit('ring', d + 4, x, y, 34, 0.42, 0xffc4e4, 150, 0, 0, soft);
      this.bit('ring', d + 2, x, y, 22, 0.36, 0xffffff, 110, 0, 0, soft * 0.8);
      this.bit('flash', d + 24, x, y, 34, 0.24, 0xffd3ea, 60, 0, 0, soft * 0.6);
      if (soft === 1) this.scatter('spark', 18, d + 6, x, y, 0.4, 0.34, [0xffffff, 0xffa9d8], 34, 60);
    } else if (kind === 'power') {
      this.scatter('spark', 18, d + 1, x, y, 0.3, 0.42, [0xffffff, 0xc9fbff, 0xd9c8ff], 17);
      this.bit('ring', d, x, y, 5.6, 0.4, 0xffffff);
      this.bit('ring', d, x, y, 3.4, 0.26, 0xc9fbff);
      this.bit('flash', d, x, y, 3.6, 0.14, 0xffffff, 0, 0, 0, 0.8);
    } else if (kind === 'graze') {
      for (let i = 0; i < 2; i++) this.bit('spark', d + 1, x + r.range(-0.2, 0.2), y + r.range(-0.2, 0.2), 0.16, 0.2, 0xc9fbff, -34);
    } else {
      this.scatter('spark', 3, d, x, y, 0.2, 0.3, [0x6dffc4, 0xd8fff0], 7);
      this.bit('ring', d, x, y, 1.5, 0.2, 0x6dffc4);
    }
  }

  private fireball(d: number, x: number, y: number, size: number): void {
    const r = this.rng;
    // Right in front of the ship it stays small and passes at once.
    const near = d < 14;
    const k = near ? 0.55 : 1;
    const drift = near ? -55 : -10;
    const big = size ** 0.75;
    this.bit('flash', d - 1, x, y, 3.3 * big * k, 0.1, 0xfff6e2, drift);
    this.bit('ring', d, x, y, 3.4 * big * k, 0.26, 0xffd9c4, drift);
    const n = Math.round((3 + size * 2.4) * k);
    for (let i = 0; i < n; i++) {
      const a = r.range(0, Math.PI * 2);
      const out = i === 0 ? 0 : r.range(0.35, 1) * big;
      const v = out * 4.2;
      this.bit('puff', d + r.range(-0.8, 0.8) * big, x + Math.cos(a) * out * 0.8, y + Math.sin(a) * out * 0.8,
        r.range(0.7, 1.15) * big * (i === 0 ? 1.3 : 0.9) * k, r.range(0.34, 0.55) * k, 0xffffff, drift, Math.cos(a) * v, Math.sin(a) * v + 1.5);
    }
    this.scatter('chunk', Math.round((3 + size * 2) * k), d, x, y, 0.42 * Math.sqrt(size), 0.65, [PLUM, 0x6a3f60, 0x38203f], 13 * Math.sqrt(size), drift);
    this.scatter('spark', Math.round((3 + size * 2) * k), d, x, y, 0.3, 0.32, [0xff8a5c, 0xffe0c0], 24 * Math.sqrt(size), drift);
  }

  /** Cargo cracked open: green light and gems, never fire. */
  treasure(d: number, x: number, y: number): void {
    this.scatter('spark', 22, d, x, y, 0.42, 0.5, [0x6dffc4, 0xffffff, 0xc8ffe8], 22);
    this.scatter('chunk', 9, d, x, y, 0.5, 0.75, [0xcabfec, 0x9d8fc6, 0x6dffc4], 15);
    this.bit('ring', d, x, y, 7, 0.45, 0x6dffc4);
    this.bit('ring', d, x, y, 4.4, 0.3, 0xffffff);
    this.bit('flash', d - 1, x, y, 5, 0.2, 0xc8ffe8);
  }

  /** A piece of armour that tumbles away, with a spit of fire behind it. */
  breakOff(d: number, x: number, y: number, kx: number, ky: number, size: number): void {
    this.bit('plate', d, x, y, size, 0.7, 0xffffff, -9, kx * 13, ky * 5 + 5);
    this.scatter('puff', 3, d, x, y, 0.8 * size, 0.36, [0xffffff], 4);
    this.scatter('chunk', 4, d, x, y, 0.4 * size, 0.5, [PLUM, 0x6a3f60], 12);
    this.bit('flash', d, x, y, 1.9 * size, 0.09, 0xfff0dd);
  }

  /** One glint left behind by a rocket. */
  trace(d: number, x: number, y: number, colour: number): void {
    this.bit('spark', d, x, y, 0.26, 0.26, colour, -26, 0, 0);
  }

  /** A curl of smoke from something broken. */
  smoulder(d: number, x: number, y: number, size: number): void {
    const r = this.rng;
    this.bit('puff', d, x + r.range(-0.5, 0.5), y, size, 0.55, 0xffffff, 0, r.range(-1, 1), 6);
  }

  draw(dt: number): void {
    const { stage, pose } = this;
    const { origin } = stage;
    let kept = 0;
    for (const b of this.bits) {
      b.life -= dt;
      if (b.life <= 0) continue;
      this.bits[kept++] = b;
      b.d += b.vd * dt;
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.turn += b.spin * dt;
      if (b.d < -6) continue;
      const left = clamp(b.life / b.full, 0, 1);
      const age = 1 - left;
      switch (b.what) {
        case 'puff': case 'dust': {
          // Bursts open, hangs, then shrinks to nothing: never a grey veil.
          const size = b.size * Math.min(1, 0.45 + age * 3.4) * Math.min(1, left * 2.6);
          joint(pose, stage.at(pose, b.d, b.x, b.y), 0, 0, 0, b.turn * 0.4);
          stage.puffs.add(pose, origin, size, size, size, b.colour, b.what === 'dust' ? -1 : clamp(1.05 - age * 1.35, 0, 1));
          break;
        }
        case 'chunk': case 'plate': {
          if (b.what === 'plate') b.vy -= 34 * dt;
          else b.vy -= 16 * dt;
          const size = b.size * Math.min(1, left * 3);
          joint(pose, stage.at(pose, b.d, b.x, b.y), 0, 0, 0, b.turn, b.turn * 0.7);
          (b.what === 'plate' ? stage.plates : stage.chunks).add(pose, origin, size, size, size, b.colour);
          break;
        }
        case 'spark': {
          // Stretched along the way it flies.
          const away = Math.atan2(-b.vx, b.vy);
          const still = b.vx === 0 && b.vy === 0;
          joint(pose, stage.at(pose, b.d, b.x, b.y), 0, 0, 0, still ? 0 : away, still ? 0 : -1.2);
          stage.bolts.add(pose, origin, b.size * left * 1.3, b.size * left * 1.3, b.size * (still ? 9 : 6) * (0.4 + 0.6 * left), b.colour);
          break;
        }
        case 'ring': {
          const size = b.size * (0.3 + 0.7 * (1 - left * left));
          stage.quads.add(stage.facing(pose, b.d, b.x, b.y), origin, size, size, 1, b.colour, Math.min(1, left * 1.6) * b.alpha, QUAD.ring, lerp(1 - Math.min(0.28, 0.6 / b.size), 0.96, age));
          break;
        }
        case 'wave': {
          // Flat around the ship, so it sweeps under the view and hides
          // nothing. Made of short bars: a huge see-through disc costs more.
          const reach = b.size * (1 - left * left);
          const thick = 0.25 + 0.9 * left * Math.min(1, age * 6);
          stage.at(pose, b.d, b.x, b.y);
          for (let i = 0; i < WAVE_BARS; i++) {
            const a = (i / WAVE_BARS) * Math.PI * 2;
            joint(this.part, pose, Math.cos(a) * reach, 0, Math.sin(a) * reach, 0, 0, -a);
            stage.bars.add(this.part, origin, thick, thick * 0.5, ((reach * Math.PI * 2) / WAVE_BARS) * 1.03, b.colour, 0.5);
          }
          break;
        }
        case 'flash':
          stage.quads.add(stage.facing(pose, b.d, b.x, b.y), origin, b.size, b.size, 1, b.colour, left * b.alpha, QUAD.glow);
          break;
      }
    }
    this.bits.length = kept;
  }
}
