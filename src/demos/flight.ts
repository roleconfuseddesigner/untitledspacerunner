import { gapTo, THINGS, type Thing, type Wild, type Worm } from './wild';
import { approach, clamp, lerp, smoothstep } from '../sim/maths';
import { Rng } from '../sim/rng';

// The flight all four demos share. A wide route winds towards the horizon. You
// fly freely inside it and always forward. `s` is metres along the route, `x`
// is sideways and `y` is height. Things that fly with you use `d`, how far
// ahead of you they are. No drawing here.

export const STEP = 1 / 60;
export const TOP = 46;
export const SHIP = 1.1;
const ROLL = { time: 0.26, rest: 0.5, speed: 88 };
const LOOP = { time: 0.8, rest: 1.1 };

/** A block of stone that grows out of an edge. What you see is what you hit. */
export interface Block { x0: number; x1: number; y0: number; y1: number; s0: number; s1: number; id: number;
  /** What it is, in the painted lands. Plain stone if it doesn't say. */
  kind?: Thing;
  worm?: Worm;
  /** A trunk lying across the way: its height in the middle, its slope and its radius. */
  log?: { y: number; lean: number; r: number };
  /** It moves, and knows how much room it leaves at this place by the time you get there. */
  own?: (x: number, y: number, s: number) => number;
  /** It stands in deep water, so you can fly under and round it below the usual ground. */
  deep?: boolean;
  /** Taken away by the game, not by a crash. */
  cleared?: boolean;
}
/** A hole to thread. */
export interface Hole { x: number; y: number; s: number; r: number; done: boolean }

export interface Traits { fire?: boolean; frost?: boolean; bolt?: boolean; bomb?: boolean; wind?: boolean }
export type Trait = keyof Traits;
export const TRAITS: Record<Trait, { name: string; colour: number }> = {
  fire: { name: 'Fire', colour: 0xff7a35 }, frost: { name: 'Frost', colour: 0x9fe8ff }, bolt: { name: 'Bolt', colour: 0xffe14d },
  bomb: { name: 'Bomb', colour: 0x7dffb0 }, wind: { name: 'Wind', colour: 0xd9c8ff },
};

export type FoeKind = 'mite' | 'gunner' | 'ram' | 'jailer' | 'titan';
export interface Foe {
  id: number; kind: FoeKind; x: number; y: number; d: number; vx: number; vy: number; vd: number;
  hp: number; max: number; r: number; ox: number; oy: number; od: number; timer: number; age: number; mode: 'hold' | 'aim' | 'charge';
  burn: number; chill: number; frozen: number; wet: number; flash: number; aim: { x: number; y: number };
  /** What it carries, in demos where that matters. */
  holds: string;
  /** Nothing can hurt it while this is set. */
  shut?: boolean;
  /** It can't fall below this share of its health yet. */
  least?: number;
}
const FOES: Record<FoeKind, { hp: number; r: number; name: string }> = {
  mite: { hp: 14, r: 1.7, name: 'A dart' }, gunner: { hp: 46, r: 2.4, name: 'A gunner' }, ram: { hp: 56, r: 2.5, name: 'A charger' },
  jailer: { hp: 60, r: 3, name: 'A jailer' }, titan: { hp: 850, r: 10, name: 'The titan' },
};

export interface Bullet { x: number; y: number; d: number; vx: number; vy: number; vd: number; life: number; near: boolean }
export interface Shot extends Traits { x: number; y: number; d: number; vx: number; vy: number; vd: number; damage: number; life: number; colour: number; hit: number[]; homing: boolean; by?: string;
  /** Enemies it goes through before it stops. */
  pierce?: number;
  /** How sharply it curves, in seconds. Only if it is homing. */
  turn?: number;
  /** How far off its line it may look, in radians. It curves less the further off they are. */
  cone?: number;
  /** A little extra width, to be kind to your aim. */
  wide?: number }
export interface Spot { x: number; y: number; d: number }
export interface Effect extends Spot { kind: string; size: number; colour?: number; to?: Spot }

export interface Option { name: string; text: string; colour: number; icon?: string; tag?: string;
  /** What kind of card it is, in a word. */
  sort?: string;
  /** Two drawings that belong together, and whether you have the second. */
  pair?: { id: string; has: boolean };
  gold?: boolean;
}
/** A pause to think. The game waits until you pick. */
export interface Choice { title: string; note: string; style: 'cards' | 'line'; options: Option[]; pick: (i: number) => void }

/** A part of you that can be hit on its own: a ship in the tail, or something bolted on. */
export interface Limb { x: number; y: number; d: number; r: number; id: number }

/** What the screen shows. Each demo fills in what it needs. */
export interface Readout { lives: number; most: number; big: string; small: string; timer: number; target: number }

export abstract class Flight {
  phase: 'ready' | 'running' | 'choosing' | 'paused' | 'won' | 'lost' = 'ready';
  s = 0;
  x = 0;
  y = 18;
  vx = 0;
  vy = 0;
  speed = 70;
  time = 0;
  safe = 0;
  rolling = 0;
  rollWay = { x: 0, y: 0 };
  looping = 0;
  loopWay = 1;
  boost = 0;
  rest = { roll: 0, loop: 0, double: 0 };
  kills = 0;
  light = 0;
  hull = 4;
  skim = 0;
  lastHit = '';
  rng = new Rng(1);
  blocks: Block[] = [];
  holes: Hole[] = [];
  caves: { from: number; to: number }[] = [];
  smashed = new Set<number>();
  /** Goes up when a fresh route is built mid-run, so the picture knows to follow. */
  leg = 0;
  foes: Foe[] = [];
  bullets: Bullet[] = [];
  shots: Shot[] = [];
  effects: Effect[] = [];
  words: { text: string; good: boolean }[] = [];
  choice: Choice | null = null;
  protected asked = { x: 0, y: 0 };
  private want = { x: 0, y: 0 };
  private glide = { x: 0, y: 0 };
  private nextId = 1;
  private gunIn = 0;
  private waveIn = 3;
  protected wave = 0;
  private titanCame = false;

  /** Metres from start to finish. */
  abstract readonly length: number;
  abstract readonly hints: readonly string[];
  protected gun = { damage: 7, every: 0.15 };
  /** How much sturdier enemies are by the end. */
  protected tough = 0.8;
  /** How sturdy the big one is. */
  protected giant = 0.6;
  /** Speed at the start, and how much is added by the end. */
  protected pace: readonly [number, number] = [68, 16];
  /** Seconds between waves, at the start and at the end. */
  protected rhythm: readonly [number, number] = [4.6, 3.2];
  /** Where the two caves start, as shares of the route. */
  protected caveAt: readonly number[] = [0.3, 0.62];
  /** Metres before the first stone. */
  protected clear = 300;
  /** Seconds until you can flick again. */
  protected get rollRest(): number { return ROLL.rest; }
  /** Seconds a loop takes. */
  get loopTime(): number { return LOOP.time; }
  /** How fast your own gun fires, and how fast everything else moves. */
  protected get haste(): number { return 1; }
  protected get calm(): number { return 1; }
  /** Where the big one waits. */
  titanAt = 0.8;

  start(seed: number): void {
    this.rng = new Rng(seed);
    Object.assign(this, {
      phase: 'running', s: 0, x: 0, y: 18, vx: 0, vy: 0, speed: this.pace[0], time: 0, safe: 1.5, rolling: 0, looping: 0, boost: 0, kills: 0, light: 0, hull: 4, skim: 0, lastHit: '',
      blocks: [], holes: [], caves: [], foes: [], bullets: [], shots: [], effects: [], words: [], choice: null, gunIn: 0, waveIn: 3, wave: 0, titanCame: false,
      asked: { x: 0, y: 0 }, want: { x: 0, y: 0 }, glide: { x: 0, y: 0 }, rest: { roll: 0, loop: 0, double: 0 },
    });
    this.smashed = new Set();
    this.leg = 0;
    this.build();
    this.begin();
  }

  // ---- What each demo decides ----

  protected abstract begin(): void;
  protected abstract tick(dt: number): void;
  /** You were hit. Decide what that costs. */
  protected abstract struck(by: string, from: Spot): void;
  protected abstract doubled(): boolean;
  protected limbs(): Limb[] { return []; }
  protected limbHit(_id: number, _by: string): void { /* As below. */ }
  protected looped(): void { /* Only some demos use the loop. */ }
  protected landed(_by: string, _e: Foe): void { /* A shot from something named has hit. */ }
  protected killed(_e: Foe): void { /* As above. */ }
  protected steered(_e: Foe, _dt: number): boolean { return false; }
  /** Whether this enemy knows where you are. */
  protected sees(_e: Foe): boolean { return true; }
  /** How far your shots reach, from 0 to 1. */
  protected get reach(): number { return 1; }
  protected trick(_kind: string, _at?: Spot): void { /* As above. */ }
  protected abstract spawn(wave: number): void;
  abstract readout(): Readout;
  abstract ending(): string;

  // ---- The thumb ----

  drag(dx: number, dy: number): void {
    this.asked.x = clamp(this.asked.x + dx, -24, 24);
    this.asked.y = clamp(this.asked.y + dy, -24, 24);
  }
  steer(way: { x: number; y: number } | null): void { this.want = way ?? { x: 0, y: 0 }; }
  /** Sideways is a roll. Up or down is a loop. */
  flick(x: number, y: number): void {
    if (this.phase !== 'running' || this.rolling > 0 || this.looping > 0) return;
    if (Math.abs(y) > Math.abs(x) * 1.2) {
      if (this.rest.loop > 0) return;
      this.looping = this.loopTime;
      this.loopWay = Math.sign(y);
      this.rest.loop = LOOP.rest + this.loopTime;
      this.safe = Math.max(this.safe, this.loopTime + 0.05);
      this.fx('loop', this.me, 1);
      this.trick('loop');
      this.looped();
      return;
    }
    if (this.rest.roll > 0) return;
    this.rolling = ROLL.time;
    this.rollWay = { x: Math.sign(x) || 1, y: 0 };
    this.rest.roll = this.rollRest;
    this.safe = Math.max(this.safe, ROLL.time + 0.08);
    this.fx('roll', this.me, 1);
    this.trick('roll');
  }
  double(): void {
    if (this.phase !== 'running' || this.rest.double > 0) return;
    if (this.doubled()) this.rest.double = 0.5;
  }
  choose(i: number): void {
    if (this.phase !== 'choosing' || !this.choice?.options[i]) return;
    const c = this.choice;
    this.choice = null;
    this.phase = 'running';
    this.safe = Math.max(this.safe, 1);
    c.pick(i);
  }
  protected ask(c: Choice): void {
    this.choice = c;
    this.phase = 'choosing';
    this.asked = { x: 0, y: 0 };
  }
  pause(): void { if (this.phase === 'running') this.phase = 'paused'; }
  resume(): void { if (this.phase === 'paused') this.phase = 'running'; }

  // ---- The route ----

  get me(): Spot { return { x: this.x, y: this.y, d: 0 }; }
  /** How hard the world pushes back. 0 at the start, and it may climb for ever. */
  protected get heat(): number { return this.done; }
  /** The most enemies at once. */
  protected get crowd(): number { return 16; }
  get done(): number { return clamp(this.s / this.length, 0, 1); }
  /** Which way the route points, in radians. It wanders, but never away from the horizon. */
  static heading(s: number): number { return 0.42 * Math.sin(s / 330) + 0.26 * Math.sin(s / 141 + 1); }
  inCave(s: number): number {
    let k = 0;
    for (const c of this.caves) k = Math.max(k, smoothstep(c.from - 6, c.from + 6, s) * (1 - smoothstep(c.to - 6, c.to + 6, s)));
    return k;
  }
  /** Half the width of the way through. */
  half(s: number): number { return lerp(31 + 7 * Math.sin(s / 190), 19 + 2 * Math.sin(s / 40), this.inCave(s)); }
  /** How far the cliffs stand back from the edge you fly to, to leave room for a town. */
  verge(_s: number): number { return 0; }
  /** The ground, or the water over it. */
  floor(_s: number): number { return 0; }
  roof(s: number): number { return lerp(TOP + 40, 32, this.inCave(s)); }

  /** Stretches the space between stones, for demos that fly faster. */
  protected spread(_s: number): number { return 1; }
  /** The least room on a straight line through a place: on the way in, and on the way out again. */
  lane(x: number, y: number, s: number, before = 96, after = 76): number {
    let least = Infinity;
    for (let at = s - before; at <= s + after; at += 2) least = Math.min(least, this.room(x, y, at).gap, this.roof(at) - y - 2, this.half(at) - Math.abs(x));
    return least;
  }
  /** Somewhere tight to put something good, but always with a clear way in and out. */
  protected nook(s: number, rng: Rng, least = 4): { x: number; y: number; s: number } | null {
    for (let far = 0; far < 5; far++) {
      let best = null, tight = Infinity;
      for (let i = 0; i < 40; i++) {
        const p = { s: s + far * 45 + rng.range(0, 60), x: 0, y: rng.range(6, 34) };
        p.x = rng.range(-1, 1) * (this.half(p.s) - 6);
        const room = this.lane(p.x, p.y, p.s);
        if (room > least && room < tight) [best, tight] = [p, room];
      }
      if (best) return best;
    }
    // Better nothing than something you can't have.
    return null;
  }

  /** Things that belong to the land, in place of plain stones. */
  protected wilds(): Wild | null { return null; }
  /** A fresh route under you, without ending the run. */
  protected onward(): void {
    Object.assign(this, { s: 0, blocks: [], holes: [], foes: [], bullets: [], shots: [], waveIn: 2.5, titanCame: false });
    this.smashed = new Set();
    this.build();
    this.leg++;
  }

  private build(): void {
    const { rng } = this, L = this.length;
    this.caves = this.caveAt.map((k) => ({ from: L * k, to: L * k + 520 }));
    const add = (x0: number, x1: number, y0: number, y1: number, s: number, long: number, more: Partial<Block> = {}): void => {
      this.blocks.push({ x0, x1, y0, y1, s0: s, s1: s + long, id: this.blocks.length, ...more });
    };
    const wild = this.wilds();
    let last = '';
    for (let s = this.clear; s < L - 60; s += rng.range(84, 128) * (1 + 0.45 * this.inCave(s + 60)) * this.spread(s)) {
      const w = this.half(s), high = Math.min(this.roof(s), 62), long = rng.range(5, 13);
      if (wild) {
        wild.place(s, w, high, this.inCave(s) > 0.02 || this.inCave(s + 40) > 0.02, (kind, x0, x1, y0, y1, at, deep, more) => add(x0, x1, y0, y1, at, deep, { kind, ...more }), (x, y, at, r) => this.holes.push({ x, y, s: at, r, done: false }));
        continue;
      }
      const kinds = ['left', 'right', 'low', 'high', 'hole', 'pillar', 'steps'].filter((k) => k !== last);
      const kind = kinds[Math.floor(rng.next() * kinds.length)]!;
      last = kind;
      if (kind === 'left') add(-w - 30, rng.range(-7, 3), 0, high, s, long);
      else if (kind === 'right') add(rng.range(-3, 7), w + 30, 0, high, s, long);
      else if (kind === 'low') add(-w - 30, w + 30, 0, rng.range(11, 19), s, long);
      else if (kind === 'high') add(-w - 30, w + 30, rng.range(14, 21), high + 6, s, long);
      else if (kind === 'pillar') for (const k of [-0.62, 0, 0.62]) add(k * w - 2.6 + rng.range(-2, 2), k * w + 2.6, 0, high, s + rng.range(0, 24), 6);
      else if (kind === 'steps') {
        add(-w - 30, -w * 0.3, 0, rng.range(18, 26), s, long);
        add(w * 0.3, w + 30, rng.range(12, 18), high, s + 20, long);
      } else {
        const x = rng.range(-w * 0.45, w * 0.45), y = rng.range(13, 24), r = 7.2;
        add(-w - 30, x - r, 0, high, s, long);
        add(x + r, w + 30, 0, high, s, long);
        add(x - r, x + r, 0, y - r, s, long);
        add(x - r, x + r, y + r, high + 2, s, long);
        this.holes.push({ x, y, s: s + long / 2, r, done: false });
      }
    }
  }

  /** Room between a ball and the nearest block. Below 0 is a hit. */
  room(x: number, y: number, s: number, skip?: Set<number>): { gap: number; block: Block | null } {
    let gap = Infinity, block: Block | null = null;
    for (const b of this.blocks) {
      if (b.s1 < s - 12 || b.s0 > s + 12 || skip?.has(b.id)) continue;
      const g = gapTo(b, x, y, s);
      if (g < gap) [gap, block] = [g, b];
    }
    return { gap, block };
  }

  // ---- One step ----

  step(dt = STEP): void {
    if (this.phase !== 'running') return;
    this.time += dt;
    this.fly(dt);
    this.stone();
    const shut = this.foes.filter((e) => e.shut).map((e) => [e, e.hp] as const);
    this.fight(dt);
    this.tick(dt);
    for (const [e, hp] of shut) e.hp = Math.max(e.hp, hp);
    for (const e of this.foes) if (e.least) e.hp = Math.max(e.hp, e.max * e.least);
    for (const e of this.foes) if (e.hp <= 0) this.kill(e);
    this.foes = this.foes.filter((e) => e.hp > 0 && e.d > -14);
    if (this.phase === 'running' && this.length > 0 && this.s >= this.length) this.phase = 'won';
  }

  private fly(dt: number): void {
    for (const k of ['roll', 'loop', 'double'] as const) this.rest[k] = Math.max(0, this.rest[k] - dt);
    this.safe = Math.max(0, this.safe - dt);
    this.boost = Math.max(0, this.boost - dt);
    this.looping = Math.max(0, this.looping - dt);
    // A little faster all the way to the end.
    this.speed = lerp(this.speed, this.pace[0] + this.pace[1] * this.done + (this.boost > 0 ? 34 : 0), approach(dt, 0.12));
    this.s += this.speed * dt;
    if (this.rolling > 0) {
      this.rolling -= dt;
      this.vx = this.rollWay.x * ROLL.speed;
      this.vy = 0;
      this.asked = { x: 0, y: 0 };
    } else {
      const k = approach(dt, 0.035), quick = approach(dt, 0.06);
      this.glide.x += (this.want.x * 48 - this.glide.x) * quick;
      this.glide.y += (this.want.y * 40 - this.glide.y) * quick;
      const mx = clamp(this.asked.x * k, -3.2, 3.2), my = clamp(this.asked.y * k, -3.2, 3.2);
      this.asked.x -= mx;
      this.asked.y -= my;
      this.vx = this.glide.x + mx / dt;
      this.vy = this.glide.y + my / dt;
    }
    this.x += this.vx * dt;
    this.y += this.vy * dt;
    const w = this.half(this.s) - 1.6, top = Math.min(TOP, this.roof(this.s) - 2);
    // The sides are stone. They scrape and push, and never kill.
    if (Math.abs(this.x) > w) {
      this.x = Math.sign(this.x) * lerp(Math.abs(this.x), w, 0.6);
      this.asked.x = 0;
      if (this.rng.next() < 0.4) this.fx('scrape', { x: this.x + Math.sign(this.x), y: this.y, d: 1 }, 1);
    }
    if (this.y > top) this.y = lerp(this.y, top, 0.4);
    const low = this.floor(this.s) + 1.8;
    if (this.y < low) this.y = lerp(this.y, low, 0.6);
  }

  private stone(): void {
    const { gap, block } = this.room(this.x, this.y, this.s, this.smashed), side = this.half(this.s) - Math.abs(this.x);
    if (block && gap < SHIP) {
      this.smashed.add(block.id);
      this.fx('smash', { ...this.me, d: 5 }, 5);
      if (this.safe <= 0) this.hurt(THINGS[block.kind ?? 'rock'].name, { x: (block.x0 + block.x1) / 2, y: this.y, d: 1 });
    }
    if (this.safe <= 0) for (const l of this.limbs()) {
      const hit = this.room(l.x, l.y, this.s + l.d, this.smashed);
      if (!hit.block || hit.gap >= l.r) continue;
      this.fx('scrape', l, 3);
      this.knock(l, THINGS[hit.block.kind ?? 'rock'].name);
      break;
    }
    const near = Math.min(gap, side);
    this.skim = near < 5.5 ? 1 - Math.max(0, near - SHIP) / 4.4 : 0;
    for (const h of this.holes) if (!h.done && this.s >= h.s) {
      h.done = true;
      if (Math.hypot(this.x - h.x, this.y - h.y) < h.r + 2) this.trick('thread');
    }
  }

  hurt(by: string, from: Spot): void {
    if (this.safe > 0 || this.phase !== 'running') return;
    this.safe = 1.3;
    this.lastHit = by;
    this.fx('hurt', this.me, 1);
    this.struck(by, from);
  }
  private knock(l: Limb, by: string): void {
    this.safe = 1;
    this.lastHit = by;
    this.fx('hurt', l, 0.6);
    this.limbHit(l.id, by);
  }
  protected die(): void {
    this.phase = 'lost';
    this.fx('boom', this.me, 9);
  }

  // ---- The fight ----

  add(kind: FoeKind, x: number, y: number, holds = ''): Foe {
    const f = FOES[kind], hp = f.hp * (1 + this.heat * this.tough) * (kind === 'titan' ? this.giant : 1), od = kind === 'titan' ? 74 : kind === 'mite' ? this.rng.range(34, 52) : this.rng.range(46, 62);
    const e: Foe = {
      id: this.nextId++, kind, x, y, d: 190, vx: 0, vy: 0, vd: 0, hp, max: hp, r: f.r, ox: x, oy: y, od, timer: this.rng.range(1.2, 2.6), age: 0, mode: 'hold',
      burn: 0, chill: 0, frozen: 0, wet: 0, flash: 0, aim: { x: 0, y: 0 }, holds,
    };
    this.foes.push(e);
    return e;
  }
  /** A bunch of the same thing, spread around one spot. */
  flock(kind: FoeKind, n: number, holds = ''): void {
    const w = this.half(this.s + 190) * 0.6, x = this.rng.range(-w, w), y = this.rng.range(12, 30);
    for (let i = 0; i < n; i++) this.add(kind, clamp(x + (i - (n - 1) / 2) * 6.5, -w - 6, w + 6), y + Math.sin(i * 1.9) * 5, holds);
  }

  private fight(dt: number): void {
    // Your own shots never slow down.
    const slow = dt * this.calm;
    if ((this.waveIn -= slow) <= 0 && this.foes.length < this.crowd) {
      const big = this.foes.some((e) => e.kind === 'titan');
      this.waveIn = big ? 5 : lerp(...this.rhythm, this.done);
      if (this.s > this.length * this.titanAt && !big && !this.titanCame) {
        this.titanCame = true;
        this.arrive();
      } else this.spawn(this.wave++);
    }
    for (const e of this.foes) this.move(e, slow);
    this.shotsFly(dt, slow);
    if ((this.gunIn -= dt) <= 0) {
      this.gunIn = this.gun.every / this.haste;
      if (this.fire()) this.fx('gun', this.me, 1);
    }
  }
  /** Your own gun. */
  protected fire(): boolean { return this.shoot({ x: this.x, y: this.y, d: 2 }, this.gun.damage, {}, 0xffe6b0); }

  /** The big one comes. */
  protected arrive(): void {
    this.add('titan', 0, 26);
    this.fx('titan', { x: 0, y: 26, d: 120 }, 1);
    this.say('A titan blocks the way', true);
  }
  /** How fast their shots fly, in metres a second. */
  protected get sting(): number { return 62; }

  private move(e: Foe, dt: number): void {
    e.age += dt;
    e.flash = Math.max(0, e.flash - dt * 6);
    e.wet = Math.max(0, e.wet - dt);
    if (e.burn > 0) {
      e.burn -= dt;
      e.hp -= 16 * dt;
      if (this.rng.next() < dt * 9) this.fx('ember', e, e.r);
    }
    if (e.frozen > 0) {
      e.frozen -= dt;
      e.vx = e.vy = 0;
      return;
    }
    // Some move by rules of their own.
    if (this.steered(e, dt)) return;
    const steer = (tx: number, ty: number, td: number, lag: number): void => {
      const k = approach(dt, 0.25);
      e.vx += (clamp((tx - e.x) / lag, -50, 50) - e.vx) * k;
      e.vy += (clamp((ty - e.y) / lag, -40, 40) - e.vy) * k;
      e.vd += (clamp((td - e.d) * 1.6, -120, 60) - e.vd) * k;
    };
    if (e.mode === 'hold') {
      const w = this.half(this.s + e.d) - e.r, sway = e.kind === 'titan' ? 6 : 5;
      // They fly over or round the stone, never through it.
      let ty = e.oy + Math.sin(e.age * 1.3 + e.id) * 3, tx = clamp(e.ox + Math.sin(e.age * 0.9 + e.id * 2) * sway, -w, w);
      if (e.kind !== 'titan') for (const b of this.blocks) {
        const gap = b.s0 - this.s - e.d;
        if (gap > 70 || b.s1 < this.s + e.d - 4 || this.smashed.has(b.id) || b.worm || b.log) continue;
        if (ty > b.y0 - 3 && ty < b.y1 + 3 && tx > b.x0 - 3 && tx < b.x1 + 3) {
          const ways = [[b.x0 - 5, ty], [b.x1 + 5, ty], [tx, b.y0 - 5], [tx, b.y1 + 5]].filter(([x, y]) => Math.abs(x!) < w && y! > 4 && y! < 44);
          if (ways.length) [tx, ty] = ways.sort((p, q) => Math.hypot(p[0]! - e.x, p[1]! - e.y) - Math.hypot(q[0]! - e.x, q[1]! - e.y))[0] as [number, number];
        }
      }
      steer(tx, ty, e.od, 0.35);
    }
    e.timer -= dt;
    if (e.d < 110 && e.age > 1 && (e.mode !== 'hold' || this.sees(e))) this.act(e);
    e.x += e.vx * dt;
    e.y += e.vy * dt;
    e.d += e.vd * dt;
    if (e.d < 4 && e.d > -2 && Math.hypot(e.x - this.x, e.y - this.y) < e.r + SHIP) {
      this.hurt(FOES[e.kind].name, e);
      if (e.kind !== 'titan') e.hp -= 60;
    } else if (e.mode === 'charge' && !e.wet && Math.abs(e.d) < 2 && Math.hypot(e.x - this.x, e.y - this.y) < 8) {
      e.wet = 0.01;
      this.trick('near', e);
    }
  }

  private act(e: Foe): void {
    if (e.mode === 'aim') {
      // It shows its line, then comes straight down it.
      e.vx *= 0.9;
      e.vy *= 0.9;
      e.vd = 0;
      if (e.timer <= 0) {
        e.mode = 'charge';
        const t = e.d / 105;
        Object.assign(e, { vd: -105, vx: (e.aim.x - e.x) / t, vy: (e.aim.y - e.y) / t });
      }
      return;
    }
    if (e.mode === 'charge' || e.timer > 0) return;
    if (e.kind === 'ram' || (e.kind === 'mite' && e.age > 6)) {
      e.mode = 'aim';
      e.timer = 0.7;
      e.aim = { x: this.x + clamp(this.vx, -40, 40) * 0.2, y: this.y };
      this.fx('aim', e, 1);
    } else if (e.kind === 'gunner' || e.kind === 'jailer') {
      e.timer = this.rng.range(1.9, 2.8) * (62 / this.sting) ** 2;
      this.spit(e, 0, 0);
    } else if (e.kind === 'titan') {
      // Two clear attacks, in turn: a fan with gaps, then a ring with a hole.
      e.timer = 1.7;
      const turn = Math.floor(e.age / 1.7) % 4;
      if (turn < 3) { for (let i = -3; i <= 3; i++) this.spit(e, i * 9, turn === 1 ? Math.abs(i) * 3 : 0);
      } else for (let i = 0; i < 14; i++) if (i % 7 !== Math.floor(e.age) % 7) this.spit(e, Math.cos(i * 0.449) * 10, Math.sin(i * 0.449) * 10);
    } else e.timer = 1;
  }
  private spit(e: Foe, ox: number, oy: number): void {
    const v = this.sting, t = e.d / v;
    this.bullets.push({ x: e.x, y: e.y, d: e.d - e.r, vx: (this.x + ox - e.x) / t, vy: (this.y + oy - e.y) / t, vd: -v, life: 3.2, near: false });
    this.fx('spit', e, 1);
  }

  /** Moves everything that has been fired. */
  private shotsFly(dt: number, slow: number): void {
    const limbs = this.limbs();
    for (const b of this.bullets) {
      b.life -= slow;
      b.x += b.vx * slow;
      b.y += b.vy * slow;
      b.d += b.vd * slow;
      const gap = Math.hypot(b.x - this.x, b.y - this.y);
      const limb = this.safe > 0 ? undefined : limbs.find((l) => Math.abs(b.d - l.d) < 1.2 && Math.hypot(b.x - l.x, b.y - l.y) < l.r + 0.3);
      if (limb) {
        b.life = 0;
        this.knock(limb, 'An enemy shot');
        continue;
      }
      if (Math.abs(b.d) < 1.4 && gap < SHIP + 0.5) {
        if (this.safe > 0) { if (!b.near && this.rolling > 0) this.trick('slip', b); b.near = true; } else {
          b.life = 0;
          this.hurt('An enemy shot', b);
        }
      } else if (!b.near && b.d < 1 && gap < 5) {
        b.near = true;
        this.trick('near', b);
      }
    }
    this.bullets = this.bullets.filter((b) => b.life > 0 && b.d > -26);
    for (const p of this.shots) {
      p.life -= dt / this.reach;
      if (p.homing) {
        const t = this.nearest(p, 120);
        if (t) {
          const dx = t.x - p.x, dy = t.y - p.y, dd = t.d - p.d, n = Math.hypot(dx, dy, dd) || 1, v = Math.hypot(p.vx, p.vy, p.vd) || 1;
          const off = p.cone ? Math.acos(clamp((dx * p.vx + dy * p.vy + dd * p.vd) / (n * v), -1, 1)) / p.cone : 0, k = off < 1 ? approach(dt, p.turn ?? 0.1) * (1 - off * off) : 0;
          p.vx += ((dx / n) * v - p.vx) * k;
          p.vy += ((dy / n) * v - p.vy) * k;
          p.vd += ((dd / n) * v - p.vd) * k;
        }
      }
      const old = { x: p.x, y: p.y, d: p.d };
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.d += p.vd * dt;
      const vv = (p.vx ** 2 + p.vy ** 2 + p.vd ** 2) * dt * dt || 1;
      for (const e of this.foes) {
        if (e.hp <= 0 || p.life <= 0 || p.hit.includes(e.id)) continue;
        const t = clamp(((e.x - old.x) * p.vx + (e.y - old.y) * p.vy + (e.d - old.d) * p.vd) * dt / vv, 0, 1);
        if (Math.hypot(old.x + p.vx * dt * t - e.x, old.y + p.vy * dt * t - e.y, old.d + p.vd * dt * t - e.d) > e.r + 0.9 + (p.wide ?? 0)) continue;
        p.hit.push(e.id);
        this.strike(e, p.damage, p);
        if (p.by) this.landed(p.by, e);
        if (p.hit.length > (p.pierce ?? (p.wind ? 3 : 0))) p.life = 0;
      }
    }
    this.shots = this.shots.filter((p) => p.life > 0);
  }

  /** What traits do. They act on each other, so mixtures surprise you. */
  strike(e: Foe, damage: number, t: Traits = {}): void {
    let hit = damage * (e.frozen > 0 ? 1.7 : 1);
    e.flash = 1;
    if (t.fire) {
      // Fire on ice cracks it.
      if (e.frozen > 0) {
        hit += 45;
        e.frozen = 0;
        this.fx('crack', e, e.r, TRAITS.frost.colour);
      }
      e.burn = Math.max(e.burn, 2.4);
    }
    if (t.frost && e.kind !== 'titan' && (e.chill += 1) >= 3) {
      e.chill = 0;
      e.frozen = 1.6;
      this.fx('freeze', e, e.r, TRAITS.frost.colour);
    }
    if (t.wind) {
      // Pushes them together, where chains and blasts love them.
      const all = this.foes.filter((o) => o !== e && o.kind !== 'titan' && Math.hypot(o.x - e.x, o.y - e.y, o.d - e.d) < 26);
      for (const o of all) {
        o.ox += (e.x - o.x) * 0.25;
        o.oy += (e.y - o.y) * 0.25;
        o.od += (e.d - o.d) * 0.25;
      }
      if (e.burn > 0) for (const o of all) o.burn = Math.max(o.burn, 1.6);
    }
    e.hp -= hit;
    this.fx('hit', e, 1);
    if (t.bolt) {
      let from: Foe = e;
      const done = [e.id];
      for (let i = 0; i < (e.wet > 0.1 ? 5 : 2); i++) {
        const next = this.foes.filter((o) => o.hp > 0 && !done.includes(o.id) && Math.hypot(o.x - from.x, o.y - from.y, o.d - from.d) < (from.wet > 0.1 ? 40 : 22))[0];
        if (!next) break;
        this.effects.push({ kind: 'arc', x: from.x, y: from.y, d: from.d, size: 1, to: { x: next.x, y: next.y, d: next.d } });
        next.hp -= damage * (next.wet > 0.1 ? 1.8 : 0.7);
        next.flash = 1;
        if (t.fire) next.burn = Math.max(next.burn, 1.5);
        if (t.frost) next.chill++;
        done.push(next.id);
        from = next;
      }
    }
    if (t.bomb) this.blast(e, 9, damage * 0.8, t, e);
  }
  blast(at: Spot, r: number, damage: number, t: Traits = {}, skip?: Foe): void {
    this.fx('blast', at, r * 0.5, t.frost ? TRAITS.frost.colour : undefined);
    for (const e of this.foes) if (e !== skip && Math.hypot(e.x - at.x, e.y - at.y, e.d - at.d) < r + e.r) {
      e.hp -= damage;
      e.flash = 1;
      if (t.fire) e.burn = Math.max(e.burn, 2);
      if (t.frost) e.chill += 1;
    }
  }
  nearest(from: Spot, reach: number): Foe | null {
    let best: Foe | null = null, cost = Infinity;
    for (const e of this.foes) {
      const away = e.d - from.d;
      if (e.hp <= 0 || e.d < 4 || away > reach) continue;
      const c = Math.hypot(e.x - from.x, e.y - from.y) * 1.5 + Math.abs(away) * 0.6 - (e.kind === 'titan' ? 6 : 0);
      if (c < cost) [best, cost] = [e, c];
    }
    return best;
  }
  shoot(from: Spot, damage: number, traits: Traits, colour: number, homing = false, spread = 0, by = ''): boolean {
    const t = this.nearest(from, 100);
    if (!t || this.shots.length > 160) return false;
    const v = homing ? 120 : 260, time = Math.hypot(t.x - from.x, t.y - from.y, t.d - from.d) / v;
    const dx = t.x + t.vx * time - from.x + this.rng.range(-spread, spread), dy = t.y + t.vy * time - from.y + this.rng.range(-spread, spread), dd = t.d + t.vd * time - from.d, n = Math.hypot(dx, dy, dd) || 1;
    this.shots.push({ ...from, vx: (dx / n) * v, vy: (dy / n) * v, vd: (dd / n) * v, damage, life: homing ? 1.8 : 0.6, colour, hit: [], homing, by, ...traits });
    return true;
  }
  private kill(e: Foe): void {
    this.kills++;
    // Nothing is left lying about. What it held flies straight to you.
    this.light += e.kind === 'titan' ? 40 : e.kind === 'mite' ? 1 : 4;
    this.fx('boom', e, e.kind === 'titan' ? 12 : e.r * 1.3);
    if (e.kind === 'titan') {
      this.say('Titan down', true);
      this.bullets = [];
    }
    this.killed(e);
    this.trick('kill', e);
  }

  say(text: string, good = false): void { this.words.push({ text, good }); }
  fx(kind: string, at: Spot, size: number, colour?: number): void { if (this.effects.length < 300) this.effects.push({ kind, x: at.x, y: at.y, d: at.d, size, colour }); }
}
