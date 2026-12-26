import { approach, clamp, lerp } from '../sim/maths';
import type { Core } from './core';
import type { Foe, Spot } from './flight';
import type { Boss, Realm } from './realm';

// The Drowned City. The water's surface is only a height, and you cross it by
// steering. Above it is loud and full of enemies. Below it is quiet: they lose
// you, their shots die on the water, and the best prizes lie there. But your
// guns reach less far, and the longer you stay the darker it gets, until what
// lives in the dark comes for you. Bursting out again is the reward. Rules only.

/** The water's surface, and the lowest ground under it. */
export const SURFACE = 15;
export const BED = -12;
/** Seconds under water until it is fully dark, and until you have your light back. */
const DARK = 11, BACK = 2.6;
/** From here on, something in the dark has seen you. */
const FOUND = 0.55;
/** Seconds of fast fire after a good leap, and how much faster. */
const FRENZY = 2.6, FASTER = 0.9;
/** Seconds under water that make a leap a full one. */
const FULL = 1.6;

/** A wall of water, thrown up by a wing. `side` is the half it runs down, or 0 for all of it. */
export interface Wave { d: number; side: -1 | 0 | 1; done: boolean }
export const WAVE = { low: SURFACE - 4, high: SURFACE + 9, speed: 78 } as const;

export class Drowned implements Realm {
  readonly caves = [];
  readonly boss = new Choir(this);
  under = false;
  /** Seconds since you went under, or 0. */
  since = 0;
  /** How dark it has got around you, from 0 to 1. */
  dark = 0;
  /** Seconds of fast fire left, and how good the leap was. */
  frenzy = 0;
  power = 0;
  waves: Wave[] = [];
  private next = 0;

  floor(): number { return BED; }
  reach(g: Core): number { return this.under && !g.freed?.includes('ondra') ? 0.42 : 1; }
  sees(g: Core, e: Foe): boolean { return e.holds === 'hunter' || g.y > SURFACE; }
  hides(_g: Core, y: number): boolean { return y < SURFACE && !this.under; }
  haste(): number { return this.frenzy > 0 ? 1 + FASTER * this.power : 1; }
  muffled(): number { return this.under ? 1 : 0; }

  /** The good things lie on the bottom. From above they are only a glint. */
  lay(g: Core): void {
    this.waves = [];
    const { rng } = g;
    g.pickups.forEach((p, i) => {
      const down = i % 2 === 1;
      for (let k = 0; k < 24; k++) {
        const x = rng.range(-1, 1) * (g.half(p.s) - 7), y = down ? rng.range(BED + 5, 7) : rng.range(SURFACE + 5, 34);
        if (g.lane(x, y, p.s) < 3) continue;
        Object.assign(p, { x, y });
        // Worth the dive.
        if (down && p.kind !== 'double') p.count = Math.max(p.count, 2);
        return;
      }
    });
    for (const m of g.seams) {
      const y = rng.range(BED + 4, 8);
      if (g.lane(m.x - m.side * 3, y, m.s, 90, 40) > 1.8) m.y = y;
    }
  }

  spawn(g: Core, wave: number): boolean {
    // Nothing small gets in its way while the big one sings.
    const boss = g.boss?.holds === this.boss.id;
    if (boss && wave % 2) return true;
    const n = (k: number): number => Math.max(1, Math.round(k * (1 + g.heat * 0.42) * (boss ? 0.5 : 1.15)));
    if (wave % 3 === 0) g.flock('mite', n(6));
    else if (wave % 3 === 1) {
      g.flock('gunner', n(1.4));
      g.flock('mite', n(2));
    } else {
      g.flock('ram', n(1.2));
      g.flock('mite', n(3));
    }
    return true;
  }

  tick(g: Core, dt: number): void {
    const now = g.y < SURFACE;
    this.frenzy = Math.max(0, this.frenzy - dt);
    if (now !== this.under) this.cross(g, now);
    this.since = now ? this.since + dt : 0;
    const singing = g.boss?.holds === this.boss.id;
    // It keeps the lamps of the deep lit while it plays.
    this.dark = now ? Math.min(singing ? 0.35 : 1, this.dark + dt / DARK) : Math.max(0, this.dark - dt / BACK);
    if (now && !singing && this.dark > FOUND && (this.next -= dt) <= 0) this.hunt(g);
    for (const e of g.foes) {
      if (e.kind === 'titan') continue;
      if (e.holds === 'hunter') {
        // They never leave the water.
        e.y = Math.min(e.y, SURFACE - e.r - 0.4);
        e.oy = Math.min(e.oy, 6);
        if (!now && e.mode !== 'hold') Object.assign(e, { mode: 'hold', timer: 1.5, od: 60 });
      } else {
        e.oy = Math.max(e.oy, SURFACE + 7);
        const low = SURFACE + e.r * 0.7;
        if (e.y < low && e.age > 0.4) {
          if (e.mode === 'charge' && e.vy < -4) g.fx('dip', { ...e, y: SURFACE }, 0.7);
          e.y = low;
          e.vy = Math.max(0, e.vy);
        }
      }
    }
    // Shots die on the water, whoever fired them.
    for (const b of g.bullets) if (b.life > 0 && crossed(b, dt)) {
      b.life = 0;
      if (b.d < 60 && g.rng.next() < 0.5) g.fx('dip', { x: b.x, y: SURFACE, d: b.d }, 0.35);
    }
    for (const p of g.shots) if (p.life > 0 && p.d > 4 && crossed(p, dt)) p.life = 0;
    this.roll(g, dt);
  }

  private cross(g: Core, down: boolean): void {
    this.under = down;
    if (down) {
      this.next = 0;
      return g.fx('dip', { x: g.x, y: SURFACE, d: 2 }, 1.4);
    }
    const k = clamp(this.since / FULL, 0, 1);
    g.fx('splash', { x: g.x, y: SURFACE, d: 6 }, 0.8 + 2.2 * k);
    if (k < 0.3) return;
    this.power = k;
    this.frenzy = FRENZY;
    g.boost = Math.max(g.boost, 0.55 * k);
    // The water you bring with you hits whatever is near.
    for (const e of g.foes) if (e.d < 62 && e.d > -2 && Math.hypot(e.x - g.x, (e.y - g.y) * 0.7) < 17 + e.r) g.strike(e, 40 * k);
    for (const b of g.bullets) if (b.d < 34 && Math.hypot(b.x - g.x, b.y - g.y) < 16) b.life = 0;
  }

  /** Out of the dark, one or two at a time. They show their line, and then they come. */
  private hunt(g: Core): void {
    this.next = lerp(3.6, 1.7, (this.dark - FOUND) / (1 - FOUND));
    if (g.foes.filter((e) => e.holds === 'hunter').length >= 4) return;
    const e = g.add('ram', clamp(g.x + g.rng.range(-16, 16), -g.half(g.s) + 6, g.half(g.s) - 6), g.rng.range(BED + 5, 6), 'hunter');
    Object.assign(e, { d: 130, od: g.rng.range(56, 74), timer: 1.3 });
  }

  // ---- The wall of water ----

  private roll(g: Core, dt: number): void {
    for (const w of this.waves) {
      w.d -= WAVE.speed * dt;
      if (w.done || w.d > 1.5) continue;
      w.done = true;
      const on = (w.side === 0 || g.x * w.side > -4) && g.y > WAVE.low && g.y < WAVE.high;
      if (on) g.hurt('A wall of water', { x: g.x, y: SURFACE + 2, d: 1 });
      g.fx('dip', { x: g.x, y: SURFACE, d: 2 }, 1.2);
    }
    this.waves = this.waves.filter((w) => w.d > -30);
  }
}
const crossed = (p: Spot & { vy: number }, dt: number): boolean => (p.y - SURFACE) * (p.y - p.vy * dt - SURFACE) < 0;

/** What it is doing. `sing` is over the water, `deep` is under it. */
export type Part = 'sing' | 'dive' | 'deep' | 'breach' | 'fall';
/** Seconds each part lasts at most, and the least before it may move on. */
const LASTS: Record<Part, number> = { sing: 12, dive: 1.3, deep: 10, breach: 2.6, fall: 1.1 }, LEAST = 6;
/** Its health, against that of the usual titan. */
const TOUGH = 1.3;
/** Seconds between two notes in a row of the tune. */
const BEAT = 0.46;
/** Where the gap in each row is, so staying in it is a line you can follow. */
const TUNES = [[2, 3, 4, 4, 3, 2, 1, 1, 2, 3], [5, 4, 3, 2, 2, 3, 4, 5, 5, 4], [3, 3, 1, 1, 3, 3, 5, 5, 3, 3]] as const;
/** Lanes across, and metres between them. */
export const LANES = 7, LANE = 8;

/**
 * A flying organ as wide as the way through. Its heart hangs under its head, and
 * armour covers it from above. So over the water you hit it from low down, and
 * when it dives you have to follow it, or wait for it to leap.
 */
export class Choir implements Boss {
  readonly id = 'choir';
  readonly needs = 62;
  readonly name = 'The Low Choir';
  part: Part = 'sing';
  /** Seconds in this part, and all in all. */
  t = 0;
  whole = 0;
  /** Thirds of its health already gone. */
  verse = 0;
  /** How far the armour over its heart is open, from 0 to 1. */
  bare = 0;
  /** Which wing is about to come down, and seconds until it does. */
  wing: { side: -1 | 1; in: number } | null = null;
  private note = 0;
  private bar = 0;
  private from = { x: 0, y: 0, d: 0 };
  constructor(private readonly sea: Drowned) {}

  arrive(g: Core): void {
    const e = g.add('titan', 0, -4, this.id);
    Object.assign(e, { r: 8, d: 150, od: 74, shut: true });
    // It is open for longer than it is shut, so it can take more than other titans.
    e.max = e.hp *= TOUGH;
    e.least = 2 / 3;
    Object.assign(this, { part: 'sing', t: 0, whole: 0, verse: 0, bare: 0, wing: null, note: 0, bar: 0 });
    this.come(g, e, 0);
  }
  /** At first it is only a shadow that passes under you. Then it comes up in front. */
  come(g: Core, e: Foe, t: number): void {
    const k = clamp(t / 0.72, 0, 1), up = clamp((t - 0.74) / 0.26, 0, 1);
    e.x = Math.sin(k * 5) * 15 * (1 - k * 0.6);
    e.d = t < 0.74 ? lerp(150, 26, Math.sin(k * Math.PI)) : lerp(e.d, 74, 0.09);
    e.y = up > 0 ? lerp(-3, 31, up * up * (3 - 2 * up)) : -3;
    if (up > 0.2 && up < 0.9 && g.rng.next() < 0.5) g.fx('splash', { x: e.x + g.rng.range(-22, 22), y: SURFACE, d: e.d }, 2.2);
  }

  private get third(): number { return (2 - this.verse) / 3; }
  private to(part: Part, e: Foe): void {
    this.part = part;
    this.t = 0;
    this.note = 1;
    this.wing = null;
    this.from = { x: e.x, y: e.y, d: e.d };
  }
  move(g: Core, e: Foe, dt: number): void {
    this.t += dt;
    this.whole += dt;
    const { part, t } = this, k = approach(dt, 0.5), under = g.y < SURFACE, glide = (x: number, y: number, d: number): void => {
      const was = { x: e.x, y: e.y };
      e.x += (x - e.x) * k;
      e.y += (y - e.y) * k;
      e.d += (d - e.d) * k;
      e.vx = (e.x - was.x) / dt;
      e.vy = (e.y - was.y) / dt;
    };
    let open = false;
    if (part === 'sing') {
      glide(Math.sin(this.whole * 0.5) * 13, SURFACE + 9 + Math.sin(this.whole * 1.1) * 1.6, 72);
      // From above there is only armour.
      open = t > 0.8 && !under && g.y < e.y + 5;
      this.play(g, e, dt, false);
    } else if (part === 'dive') {
      e.y = lerp(this.from.y, -1, clamp(t / LASTS.dive, 0, 1) ** 2);
      e.d = lerp(this.from.d, 82, t / LASTS.dive);
    } else if (part === 'deep') {
      glide(Math.sin(this.whole * 0.42) * 14, 1 + Math.sin(this.whole * 0.9) * 2, 68);
      open = t > 0.5 && under && g.y < e.y + 5;
      if (under) this.play(g, e, dt, true);
    } else {
      // Up through the water in one leap, with everything it has on show, and then the weight of it coming down.
      const at = part === 'breach' ? clamp(t / LASTS.breach, 0, 1) : 1;
      e.x += (clamp(g.x, -16, 16) - e.x) * approach(dt, 0.7);
      e.y = part === 'breach' ? lerp(this.from.y, SURFACE + 8, at) + Math.sin(at * Math.PI) * 15 : e.y;
      e.d += (64 - e.d) * k;
      open = part === 'breach' && t > 0.5;
    }
    const was = e.shut;
    e.shut = !open;
    if (was && open) {
      g.fx('heart', e, 2);
      // Each time it opens it can lose one more third, so no gun skips a part of it.
      e.least = this.verse === 2 ? undefined : this.third;
    }
    this.bare += ((open ? 1 : 0) - this.bare) * approach(dt, 0.1);
    // It tires. Whoever stays with it always gets there.
    if (open && this.whole > 70) e.hp -= e.max * 0.03 * dt;
    if (t < LEAST && part !== 'dive' && part !== 'breach' && part !== 'fall') return;
    if (this.verse < 2 && e.hp <= e.max * this.third + 1e-6) {
      this.verse++;
      g.bullets = [];
      g.fx('snap', e, 8, 0x7ff0e0);
      return this.on(g, e);
    }
    // Stay out of the water while it is down there, and it soon comes up for you.
    if (t > (part === 'deep' && !under ? 5 : LASTS[part])) this.on(g, e);
  }
  private on(g: Core, e: Foe): void {
    const { part } = this, next: Part = part === 'sing' ? 'dive' : part === 'dive' ? 'deep' : part === 'deep' ? 'breach' : 'sing';
    this.to(next, e);
    if (next !== 'deep') g.fx('splash', { x: e.x, y: SURFACE, d: e.d }, 3.4);
    if (next === 'breach') for (const side of [-1, 1]) g.fx('splash', { x: e.x + side * 24, y: SURFACE, d: e.d }, 2.4);
    // It lands, and the whole sea jumps.
    if (part === 'breach') this.slap(g, 0);
  }
  private slap(g: Core, side: Wave['side']): void {
    this.sea.waves.push({ d: 70, side, done: false });
    g.fx('swash', { x: side * 20, y: SURFACE, d: 68 }, 3);
  }

  /** Rows of notes, one from each pipe, with a gap that wanders like a tune. Between two bars a wing comes down. */
  private play(g: Core, e: Foe, dt: number, deep: boolean): void {
    if (this.wing) {
      if ((this.wing.in -= dt) > 0) return;
      this.slap(g, this.wing.side);
      this.wing = null;
      this.note = 1.1;
      return;
    }
    if ((this.note -= dt) > 0) return;
    const tune = TUNES[(this.verse + Math.floor(this.bar / 8)) % TUNES.length]!, gap = tune[this.bar % tune.length]!;
    this.bar++;
    this.note = BEAT * (deep ? 1.35 : 1) * (this.verse === 2 ? 0.86 : 1);
    const v = deep ? 52 : 66, from = e.d - 4, t = from / v, y = deep ? clamp(g.y, BED + 3, SURFACE - 3) : Math.max(g.y, SURFACE + 2.4);
    for (let i = 0; i < LANES; i++) {
      // The gap is always two lanes wide or more.
      if (i === gap || i === gap + (gap < 3 ? 1 : -1)) continue;
      const x = (i - (LANES - 1) / 2) * LANE, up = deep ? 3 : 9;
      g.bullets.push({ x: e.x + (i - 3) * 3.2, y: e.y + up, d: from, vx: (x - e.x - (i - 3) * 3.2) / t, vy: (y - e.y - up) / t, vd: -v, life: 3.2, near: false });
    }
    g.fx('note', { x: e.x, y: e.y + 9, d: e.d }, 1 + gap * 0.2);
    // Eight notes to a bar.
    if (this.bar % 8 === 0) {
      if (deep) this.note = 1.6;
      else this.wing = { side: g.x > 0 ? 1 : -1, in: 1.15 };
    }
  }
}
