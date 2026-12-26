import { clamp, lerp } from '../sim/maths';
import type { Core } from './core';
import type { Block, Foe, Spot } from './flight';
import type { Boss, Realm } from './realm';
import { gapTo } from './wild';

// The Standing Storm. Fly close to copper and the ship charges. Pull away and it
// lets go: a bolt that leaps from enemy to enemy, further the longer you stayed.
// Iron masts draw the lightning down: red is where it lands, blue is close enough
// to drink from. Rules only.

/** Metres from the copper to the edge of its field. */
export const FIELD = 9;
/** Metres of flying right beside copper for a full charge. */
const FULL = 46;
/** The least charge worth letting go of. */
export const SPARK = 0.3;
/** How far a bolt looks for its first enemy, and for each one after. */
const LEAP = { first: 155, next: 46 } as const;
/** A strike hurts within `red` metres and fills you within `blue`. */
export const STRIKE = { red: 6.5, blue: 17 } as const;
/** Seconds you see a strike coming, at the least. */
const NOTICE = 1.7;
/** Metres ahead of you when it lands, so you see it and are judged at the same moment. */
const LANDS_AT = 9;
export const BLUE = 0xaebcff;

export interface Strike { id: number; s: number; x: number;
  /** 0 until you come near, then up to 1, when it lands. */
  brew: number;
  done: boolean;
  /** It comes down on a mast. The boss's own come down on open water. */
  mast: boolean;
}

const isCopper = (b: Block): boolean => b.kind === 'coil' || b.kind === 'drum';

export class Storm implements Realm {
  /** No caves here: the sky is what you came for. */
  readonly caves: readonly number[] = [];
  /** How charged the ship is, from 0 to 1. */
  charge = 0;
  /** The copper you are drawing from now, and how close you are to it, from 0 to 1. */
  from: { block: Block; near: number } | null = null;
  strikes: Strike[] = [];
  readonly boss = new Thunderhead(this);
  private copper: Block[] = [];
  private away = 0;
  private rest = 0;
  private told = false;
  private nextId = 1;

  lay(g: Core): void {
    this.copper = g.blocks.filter(isCopper);
    this.strikes = [];
    for (const b of g.blocks) if (b.kind === 'pylon') this.mark((b.s0 + b.s1) / 2, (b.x0 + b.x1) / 2, true);
    // Its own boss needs a longer road than a titan does.
    if (g.theirs) g.titanAt = 0.27;
  }
  mark(s: number, x: number, mast = false): void { this.strikes.push({ id: this.nextId++, s, x, brew: 0, done: false, mast }); }

  tick(g: Core, dt: number): void {
    if (g.homeward) return;
    if (!this.told && g.deep === 1) {
      const first = this.copper.find((b) => b.s0 > g.s);
      if (first && first.s0 - g.s < 330) {
        this.told = true;
        g.say('Fly close to copper');
      }
    }
    this.draw(g, dt);
    this.fall(g, dt);
    this.rest = Math.max(0, this.rest - dt);
    this.away = this.from ? 0 : this.away + dt;
    if (this.rest <= 0 && this.charge >= SPARK && (this.away > 0.1 || this.charge >= 1)) this.release(g);
  }

  /** Copper fills the ship, faster the closer you are. It counts metres, so speed changes nothing. */
  private draw(g: Core, dt: number): void {
    this.from = null;
    for (const b of this.copper) {
      if (b.s1 < g.s - 20 || b.s0 > g.s + 20 || g.smashed.has(b.id)) continue;
      const near = 1 - gapTo(b, g.x, g.y, g.s) / FIELD;
      if (near > 0 && (!this.from || near > this.from.near)) this.from = { block: b, near: Math.min(1, near) };
    }
    if (this.from) this.fill(g, (g.speed * dt * (0.4 + this.from.near * 0.8)) / FULL);
  }
  private fill(g: Core, by: number): void {
    const was = this.charge;
    this.charge = Math.min(1, was + by);
    if (was < 1 && this.charge >= 1) g.fx('ready', g.me, 1, BLUE);
  }

  /** What a bolt would reach from here, one after another. The boss draws it first. */
  private path(g: Core, n: number): Foe[] {
    const out: Foe[] = [];
    let from: Spot = g.me;
    while (out.length < n) {
      const far = (e: Foe): number => Math.hypot(e.x - from.x, e.y - from.y, e.d - from.d) - (e.holds === this.boss.id ? 200 : 0);
      const next = g.foes.filter((e) => e.hp > 0 && e.d > 5 && e.d < LEAP.first && !out.includes(e)).sort((a, b) => far(a) - far(b))[0];
      if (!next || (out.length && far(next) > LEAP.next)) break;
      out.push(next);
      from = next;
    }
    return out;
  }
  private release(g: Core): void {
    if (g.coming > 0) return;
    const { charge } = this, path = this.path(g, 2 + Math.round(charge * 6));
    // Nothing to hit: it stays with you until there is.
    if (!path.length) return;
    let from: Spot = g.me;
    path.forEach((e, i) => {
      const to = { x: e.x, y: e.y, d: e.d };
      g.effects.push({ kind: 'arc', x: from.x, y: from.y, d: from.d, size: (i ? 1.5 : 2.3) * (0.7 + charge * 0.5), colour: BLUE, to });
      from = to;
      e.flash = 1;
      if (e.holds === this.boss.id) this.boss.light(g, e, charge);
      else e.hp -= e.kind === 'titan' ? e.max * 0.05 * charge + 20 : e.max * (0.3 + charge * 0.8) + 8;
      g.fx('hit', e, 1);
    });
    this.charge = 0;
    this.rest = 0.4;
  }

  /** Lightning comes down as you pass. You see where for well over a second. */
  private fall(g: Core, dt: number): void {
    const notice = g.speed * NOTICE + LANDS_AT;
    for (const o of this.strikes) {
      const d = o.s - g.s;
      if (o.done || d > notice) continue;
      o.brew = Math.min(1, Math.max(o.brew, 1 - (d - LANDS_AT) / (notice - LANDS_AT)));
      if (d > LANDS_AT) continue;
      o.done = true;
      const off = Math.abs(o.x - g.x), at = { x: o.x, y: g.y, d };
      g.fx('strike', { ...at, y: o.mast ? 62 : 0 }, o.mast ? 1 : 0.7, BLUE);
      if (off < STRIKE.red) g.hurt('Lightning', at);
      else if (off < STRIKE.blue) {
        g.effects.push({ kind: 'arc', ...at, size: 1.6, colour: BLUE, to: { ...g.me } });
        this.fill(g, 1);
      }
    }
    if (dt > 0) this.strikes = this.strikes.filter((o) => o.s > g.s - 60);
  }
}

/** Seconds it stays open once your bolt finds it, and lit after it fires. */
const OPEN = 9, GLIMPSE = 1.3, SEEN = 8.5;
/** Share of its health an open coil burns a second, and how long it hides from someone who never charges. */
const BURN = 0.02, PATIENCE = 4;
/** Rounds in the fight. Each ends at its own share of health, however strong you are. */
const ROUNDS = [2 / 3, 1 / 3, 0] as const;

/**
 * A horned mask that hangs in the cloud. You see it only by lightning: its own,
 * for a moment, or yours, which opens its coils and bares the jewel.
 */
export class Thunderhead implements Boss {
  readonly id = 'thunderhead';
  readonly name = 'The Thunderhead';
  round = 0;
  /** Seconds left of being lit up, and of being open. */
  lit = 0;
  open = 0;
  /** 0 to 1 while it gathers its next attack. */
  brew = 0;
  /** Seconds it is gone from sight between rounds. */
  hush = 0;
  private wait = 2.2;
  private shift = 1;
  private age = 0;
  private openFor = 0;
  private roundFor = 0;
  private dark = 0;
  private attack = 0;
  constructor(private readonly storm: Storm) {}

  arrive(g: Core): void {
    const e = g.add('titan', 0, 26, this.id);
    Object.assign(e, { r: 11, shut: true, least: ROUNDS[0] });
    e.max = e.hp *= 9;
    Object.assign(this, { round: 0, lit: 0, open: 0, brew: 0, hush: 0, wait: 2.2, age: 0, attack: 0, openFor: 0, roundFor: 0, dark: 0 });
    this.come(g, e, 0);
  }
  come(_g: Core, e: Foe, t: number): void {
    const k = t * t * (3 - 2 * t);
    Object.assign(e, { x: 0, y: lerp(64, 27, k), d: lerp(270, 122, k), vx: 0, vy: 0, vd: 0 });
  }

  /** Your bolt found it. */
  light(g: Core, e: Foe, charge: number): void {
    if (this.hush > 0) return;
    const was = this.open;
    this.open = Math.max(this.open, OPEN * (0.45 + 0.55 * charge));
    if (was <= 0) this.openFor = 0;
    e.shut = false;
    g.fx('crack', e, 6);
  }

  move(g: Core, e: Foe, dt: number): void {
    this.age += dt;
    this.lit = Math.max(0, this.lit - dt);
    this.open = Math.max(0, this.open - dt);
    this.hush = Math.max(0, this.hush - dt);
    this.roundFor += dt;
    if (this.open > 0) {
      this.openFor += dt;
      this.dark = 0;
      // Open coils burn out by themselves, faster as the round goes on, so even the weakest ship wears it down.
      e.hp -= e.max * BURN * (1 + this.roundFor / 7) * dt;
    } else if (this.hush <= 0 && (this.dark += dt) > PATIENCE) {
      // Nobody lit it up, so its own lightning does.
      this.light(g, e, 0.7);
    }
    const least = ROUNDS[this.round]!;
    // The last blow waits a moment too, so you always see the jewel. Between rounds nothing moves.
    if (this.hush <= 0) e.least = least || (this.openFor < SEEN ? 0.02 : 0);
    // The round is over: it breaks off into the cloud and comes back somewhere else.
    if (least > 0 && this.hush <= 0 && e.hp <= e.max * least * 1.001 && (this.openFor > SEEN || this.open <= 0)) {
      this.round++;
      Object.assign(this, { open: 0, lit: 0.7, hush: 3.6, brew: 0, wait: 4.2, openFor: 0, roundFor: 0, dark: 0 });
      this.shift *= -1;
      g.fx('snap', { x: e.x - this.shift * 13, y: e.y + 9, d: e.d }, 6, BLUE);
    }
    e.shut = this.hush > 0 || (this.lit <= 0 && this.open <= 0);
    // It drifts from side to side, never so fast you lose it, and leans in when it is open.
    const side = Math.min(17, g.half(g.s + e.d) - 14), tx = this.shift * side * Math.sin(this.age * 0.36 + 0.4), ty = 26 + Math.sin(this.age * 0.7) * 3 + (this.hush > 0 ? 9 : 0), td = this.open > 0 ? 88 : this.hush > 0 ? 150 : 118, k = 1 - Math.exp(-dt * 1.5);
    const was = { x: e.x, y: e.y };
    e.x += (tx - e.x) * k;
    e.y += (ty - e.y) * k;
    e.d += (td - e.d) * k;
    e.vx = dt > 0 ? (e.x - was.x) / dt : 0;
    e.vy = dt > 0 ? (e.y - was.y) / dt : 0;
    e.vd = 0;
    if (this.hush > 0) return;
    this.wait -= dt;
    this.brew = clamp(1 - this.wait / 1, 0, 1);
    if (this.wait > 0) return;
    this.brew = 0;
    this.lit = GLIMPSE;
    this.wait = [2.9, 2.6, 2.3][this.round]! + (this.open > 0 ? 0.8 : 0);
    const n = this.attack++;
    if (this.round === 0 || n % 2 === 0) this.volley(g, e, this.round === 2);
    else this.call(g);
  }
  /** A fan with gaps, or a ring you slip through. It comes from exactly where the light was. */
  private volley(g: Core, e: Foe, ring: boolean): void {
    const v = 72 + g.heat * 8, t = e.d / v, n = ring ? 14 : 7, gap = Math.floor(g.rng.next() * n);
    for (let i = 0; i < n; i++) {
      const away = Math.min((i - gap + n) % n, (gap - i + n) % n);
      if (ring && away < 2) continue;
      const a = (i / n) * Math.PI * 2, ox = ring ? Math.cos(a) * 11 : (i - 3) * 9, oy = ring ? Math.sin(a) * 11 : Math.abs(i - 3) * (this.attack % 2 ? 2.5 : 0);
      g.bullets.push({ x: e.x, y: e.y + 3, d: e.d - 6, vx: (g.x + ox - e.x) / t, vy: (g.y + oy - e.y - 3) / t, vd: -v, life: 3.4, near: false });
    }
    g.fx('spit', { x: e.x, y: e.y + 3, d: e.d - 6 }, 1);
  }
  /** It calls lightning down on the water ahead: one where you are, and two that leave you ways out. */
  private call(g: Core): void {
    const s = g.s + g.speed * (NOTICE + 0.15) + LANDS_AT, w = g.half(s) - 5, x = clamp(g.x, -w, w), far = this.round === 2 ? 19 : 22;
    for (const o of [x, x - far, x + far]) if (Math.abs(o) <= w + 2) this.storm.mark(s + Math.abs(o - x) * 0.8, o);
  }
}
