import { approach, clamp, lerp } from '../sim/maths';
import { Rng } from '../sim/rng';
import { CEILING, EXPOSED, gapTo, RING, short, START, touch, TOWER, type Beam, type Planet, type Point, type Prize } from './planet';
import { known, noParts, offer, type Build, type PartId } from './parts';

// Always forward, flat out, any way you point. The ship has a place on the map
// (x east, s north) and a heading. Everything that moves is measured from the
// ship instead: x to its right, d ahead. When you turn, they swing round you.

export const STEP = 1 / 60;
export const HULL = 5;
export const ROLL = { speed: 98, time: 0.27, safe: 0.42, rest: 0.7 } as const;
export const DRIVE_SECONDS = 5.5;
/** Closer to rock than this is skimming. */
export const SKIM = 7.5;
const SHIP = 1.25;
/** Seconds for most of a slide to land. Just enough to hide the thumb's shake. */
const FOLLOW = 0.035;
const FASTEST = 190;
/** Never owes you more than this, so a wild swipe can't play out late. */
const QUEUE = 24;
/** Radians a second at full turn. At cruising speed that is a circle about 65 m wide each way. */
export const TURN = 1.25;
/** A slide points the nose too, this far for each metre it moves the ship. */
const NOSE = 0.026;
/** The Warden stirs when you come this close to its tower, and sleeps this long after. */
export const WAKES = 380;
/** Until you are worth eating, it only stirs if you come this close. */
const POKED = 95;
const WORTH = 4;
const SLEEPS = 70;
export const SALVAGE = 1 / 3;
/** Kills alone feed you poorly. The multiplier is what makes them pay. */
const KILL_PAYS = 0.34;
/** A latched leech bites after this long. */
export const BITE = 3;
const MAX_ENEMIES = 90;
const MAX_BULLETS = 320;
const MAX_SHOTS = 260;

export type EnemyKind = 'leech' | 'rammer' | 'spitter' | 'brood' | 'net' | 'turret' | 'warden';
export const KINDS: Record<EnemyKind, { hp: number; r: number; shards: number }> = {
  leech: { hp: 5, r: 2, shards: 1 },
  rammer: { hp: 20, r: 2.8, shards: 2 },
  spitter: { hp: 26, r: 3.4, shards: 2 },
  brood: { hp: 95, r: 6, shards: 6 },
  net: { hp: 12, r: 2.4, shards: 1 },
  turret: { hp: 34, r: 3.6, shards: 3 },
  warden: { hp: 1500, r: 20, shards: 30 },
};

export interface Spot { x: number; y: number; d: number }
export interface Enemy extends Spot {
  id: number; kind: EnemyKind; hp: number; max: number; age: number; timer: number;
  vx: number; vy: number; vd: number;
  burn: number; chill: number; frozen: number; thrown: number; friend: number; flash: number; touch: number;
  /** Seconds spent clamped to your hull. Below 0 it is still flying. */
  latched: number;
  /** Where it holds station, beside your line. */
  ox: number; oy: number; od: number;
  aim: Spot; mode: 'hold' | 'aim' | 'charge'; missed: boolean; elite: boolean;
}
export interface Shot extends Spot { vx: number; vy: number; vd: number; damage: number; life: number; leaps: number; hit: number[]; kind: 'gun' | 'heart' | 'splinter' | 'stolen' | 'spark' }
export interface Bullet extends Spot { vx: number; vy: number; vd: number; life: number; near: boolean }
export interface Well extends Spot { r: number; life: number; eaten: number }
export interface Meteor extends Spot { in: number }
export interface Moon extends Spot { hot: number }
export interface Ghost { x: number; y: number }
export interface Drop extends Spot { value: number; age: number; kind: 'shard' | 'ore' | 'repair' }
/** A worm leaping out of the water and back, across your path. Its two ends are places on the map. */
export interface Worm { from: { x: number; s: number }; to: { x: number; s: number }; top: number; t: number; hit: boolean }
/** A beam from the Warden. It turns from warning to deadly at `warn` 0. */
export interface Ray { across: boolean; at: number; move: number; warn: number; life: number }
export interface Effect extends Spot {
  kind: 'boom' | 'spark' | 'hurt' | 'collect' | 'ore' | 'arc' | 'burst' | 'roll' | 'steal' | 'meteor' | 'gun' | 'level' | 'core' | 'rise' | 'shatter' | 'spit'
    | 'skim' | 'smash' | 'drive' | 'latch' | 'shake' | 'charge' | 'ram' | 'worm' | 'topple' | 'close' | 'wake' | 'ray' | 'lap';
  size: number;
  to?: Spot;
}
export type Phase = 'ready' | 'running' | 'choosing' | 'paused' | 'home' | 'dead';

/** What lasts between runs. */
export interface Career {
  /** All loot ever brought home. */
  bank: number;
  echo: boolean;
  /** The parts on your ship. They stay for as long as it survives. */
  ship: Build;
  /** Trips this ship has come home from. */
  trips: number;
}
export const newCareer = (): Career => ({ bank: 0, echo: false, ship: noParts(), trips: 0 });

const len = Math.hypot;

export class Roam {
  phase: Phase = 'ready';
  time = 0;
  /** Where you are on the map. It grows past the edge, and `short` brings it back. */
  x: number = START.x;
  y: number = START.y;
  s: number = START.s;
  /** Which way you point: 0 is north, and right is more. */
  heading = 0;
  /** How fast you are turning, in radians a second. */
  turning = 0;
  /** Metres flown. */
  flown = 0;
  /** Metres slid sideways, so echoes can copy it. */
  private slid = 0;
  vx = 0;
  vy = 0;
  speed = 80;
  hull = HULL;
  safe = 0;
  rolling = 0;
  rollRest = 0;
  roll = { x: 0, y: 0 };
  /** 0 to 100. Risk fills it, safety drains it. Every 25 is one more on the multiplier. */
  heat = 0;
  /** Seconds of overdrive left. */
  drive = 0;
  /** How close the nearest rock is, 0 to 1, and which way. */
  skim = 0;
  skimAt: Spot = { x: 1, y: 0, d: 0 };
  loot = 0;
  kept = 0;
  shards = 0;
  level = 1;
  kills = 0;
  laps = 0;
  build: Build = noParts();
  offers: PartId[] = [];
  /** Copies each card gives now. A core gives two. */
  worth = 1;
  enemies: Enemy[] = [];
  shots: Shot[] = [];
  bullets: Bullet[] = [];
  wells: Well[] = [];
  meteors: Meteor[] = [];
  moons: Moon[] = [];
  ghosts: Ghost[] = [];
  drops: Drop[] = [];
  worms: Worm[] = [];
  rays: Ray[] = [];
  /** How far each toppling tower has gone, 0 to 1. */
  falling = new Map<number, number>();
  smashed = new Set<number>();
  taken = new Set<number>();
  effects: Effect[] = [];
  notes: { title: string; detail: string }[] = [];
  wardenHp = 1;
  private want: { x: number; y: number } | null = null;
  /** Metres your thumb has asked for that the ship hasn't flown yet. */
  private asked = { x: 0, y: 0, nose: 0 };
  /** Steady sideways or upward speed, in metres a second. */
  private glide = { x: 0, y: 0 };
  private rng = new Rng(1);
  private nextId = 1;
  private gun = 0;
  private wellIn = 1;
  private arcIn = 1;
  private sparkIn = 0;
  private waveIn = 2;
  private wormIn = 1;
  private skyIn = 0.6;
  private risen = 0;
  private owed: number[] = [];
  private path: Ghost[] = [];
  private seenHigh = false;
  /** Seconds until the Warden is back on its tower. */
  private sleep = 0;

  constructor(readonly planet: Planet, public career: Career) {}

  start(seed: number): void {
    const { planet: _p, career: _c, ...state } = new Roam(this.planet, this.career) as unknown as Record<string, unknown>;
    Object.assign(this, state);
    this.rng = new Rng(seed);
    this.phase = 'running';
    this.safe = 1.5;
    // A ship that made it home flies again as it was, and levels cost what they did.
    this.build = { ...this.career.ship };
    this.level = 1 + Object.values(this.build).reduce((a, b) => a + b, 0);
  }

  // ---- What the player does ----

  /** Move by this many metres, now. The thumb's slide comes straight here. */
  drag(dx: number, dy: number): void {
    if (this.phase !== 'running' || this.rolling > 0) return;
    this.asked.x = clamp(this.asked.x + dx, -QUEUE, QUEUE);
    this.asked.y = clamp(this.asked.y + dy, -QUEUE, QUEUE);
    this.asked.nose = clamp(this.asked.nose + dx * NOSE, -0.6, 0.6);
  }

  /** Keep turning this way, and climbing or diving. Each from -1 to 1. Up is positive. */
  steer(want: { x: number; y: number } | null): void { this.want = want; }

  dodge(dx: number, dy: number): void {
    const n = len(dx, dy);
    if (this.phase !== 'running' || this.rollRest > 0 || n === 0) return;
    this.roll = { x: dx / n, y: dy / n };
    this.rolling = ROLL.time;
    this.rollRest = ROLL.rest;
    this.safe = Math.max(this.safe, ROLL.safe);
    this.fx('roll', this.me, 1);
    // Leeches can't hold on to a spinning ship.
    for (const e of this.enemies) {
      if (e.latched < 0) continue;
      const a = this.rng.range(0, 6.28);
      Object.assign(e, { latched: -1, thrown: 0.8, vx: Math.cos(a) * 60, vy: Math.sin(a) * 60, vd: 60, hp: Math.min(e.hp, 0.5) });
      this.fx('shake', e, 1);
      this.warm(6);
    }
    for (let i = 0; i < this.build.meteor; i++) {
      const at = this.nearest(0, this.y, 60, 90) ?? { x: 0, y: this.y, d: 70 };
      this.meteors.push({ x: at.x + this.rng.range(-1, 1) * 8 * i, y: at.y, d: at.d, in: 0.5 + i * 0.16 });
    }
  }

  choose(i: number): void {
    const id = this.offers[i];
    if (this.phase !== 'choosing' || !id) return;
    this.build[id] = Math.min(3, this.build[id] + this.worth);
    this.owed.shift();
    this.offers = [];
    this.safe = Math.max(this.safe, 1.4);
    this.phase = 'running';
    if (this.owed.length > 0) this.deal();
  }

  pause(): void { if (this.phase === 'running') this.phase = 'paused'; }
  resume(): void { if (this.phase === 'paused') this.phase = 'running'; }

  // ---- How hard it is, and what risk pays ----

  get threat(): number { return this.flown / 6500 + Math.min(3, this.career.trips * 0.3) + this.laps * 0.6; }
  get multiplier(): number { return this.drive > 0 ? 5 : 1 + Math.min(4, Math.floor(this.heat / 25)); }
  get needed(): number { return 2 + this.level * 6; }
  /** You, in your own measure. */
  get me(): Spot { return { x: 0, y: this.y, d: 0 }; }
  /** The Warden sits on its tower, waiting. */
  get asleep(): boolean { return this.sleep <= 0; }
  /** From the ship's measure to the map. */
  place(x: number, d: number): { x: number; s: number } {
    const c = Math.cos(this.heading), n = Math.sin(this.heading);
    return { x: this.x + x * c + d * n, s: this.s - x * n + d * c };
  }
  /** From the map to the ship's measure, the short way round. */
  seen(x: number, s: number): { x: number; d: number } {
    const dx = short(x - this.x), ds = short(s - this.s), c = Math.cos(this.heading), n = Math.sin(this.heading);
    return { x: dx * c - ds * n, d: dx * n + ds * c };
  }
  get latched(): number { return this.enemies.reduce((n, e) => n + (e.latched >= 0 ? 1 : 0), 0); }

  private warm(by: number): void {
    if (this.drive > 0) return;
    this.heat += by;
    if (this.heat < 100) return;
    this.heat = 100;
    this.drive = DRIVE_SECONDS;
    this.fx('drive', this.me, 1);
  }

  private fx(kind: Effect['kind'], at: { x: number; y: number; d?: number }, size: number, to?: Spot): void {
    if (this.effects.length < 240) this.effects.push({ kind, x: at.x, y: at.y, d: at.d ?? 0, size, ...(to ? { to } : {}) });
  }

  step(dt = STEP): void {
    if (this.phase !== 'running') return;
    this.time += dt;
    this.fly(dt);
    if (this.phase !== 'running') return;
    this.feelRock(dt);
    this.travel();
    this.spawn(dt);
    this.moveEnemies(dt);
    this.useParts(dt);
    this.moveShots(dt);
    this.moveBullets(dt);
    this.wonders(dt);
    this.bury();
    this.pickUp(dt);
    if (this.owed.length > 0 && this.phase === 'running') this.deal();
  }

  private finish(phase: 'home' | 'dead'): void {
    this.phase = phase;
    const { career } = this;
    this.kept = phase === 'home' ? this.loot : Math.floor(this.loot * SALVAGE);
    career.bank += this.kept;
    career.ship = phase === 'home' ? { ...this.build } : noParts();
    career.trips = phase === 'home' ? career.trips + 1 : 0;
  }

  private deal(): void {
    this.worth = this.owed[0]!;
    this.offers = offer(this.rng, known(this.career.bank, this.career.echo), this.build);
    if (this.offers.length === 0) {
      // Nothing left to add, so the ship mends instead.
      this.owed = [];
      this.hull = Math.min(HULL, this.hull + 1);
      return;
    }
    this.phase = 'choosing';
  }

  private fly(dt: number): void {
    this.safe = Math.max(0, this.safe - dt);
    this.rollRest = Math.max(0, this.rollRest - dt);
    if (this.drive > 0 && (this.drive -= dt) <= 0) this.heat = 30;
    const cruise = 78 + Math.min(34, this.threat * 7);
    this.speed = lerp(this.speed, cruise * (this.drive > 0 ? 1.5 : 1), approach(dt, this.drive > 0 ? 0.15 : 0.6));
    this.flown += this.speed * dt;
    // Every leech makes her heavier.
    const grip = 1 / (1 + this.latched * 0.16);
    const quick = approach(dt, 0.06), now = approach(dt, FOLLOW);
    this.turning += ((this.want?.x ?? 0) * TURN * grip - this.turning) * quick;
    const nose = this.asked.nose * now;
    this.asked.nose -= nose;
    const turn = this.turning * dt + nose * grip;
    this.heading += turn;
    if (this.rolling > 0) {
      this.rolling -= dt;
      this.vx = this.roll.x * ROLL.speed;
      this.vy = this.roll.y * ROLL.speed * 0.8;
      if (this.rolling <= 0) {
        // It ends where it ends. No sliding on afterwards.
        this.glide = { x: this.roll.x * 14, y: this.roll.y * 10 };
        this.asked = { x: 0, y: 0, nose: 0 };
      }
    } else {
      // The slide itself lands almost at once.
      this.glide.x -= this.glide.x * quick;
      this.glide.y += ((this.want?.y ?? 0) * 46 * grip - this.glide.y) * quick;
      const most = FASTEST * dt, mx = clamp(this.asked.x * now, -most, most), my = clamp(this.asked.y * now, -most, most);
      this.asked.x -= mx;
      this.asked.y -= my;
      this.vx = this.glide.x + (mx / dt) * grip;
      this.vy = this.glide.y + (my / dt) * grip;
    }
    this.y += this.vy * dt;
    // Thin air above.
    if (this.y > CEILING) this.y = lerp(this.y, CEILING, approach(dt, 0.05));
    Object.assign(this, this.place(this.vx * dt, this.speed * dt));
    this.swing(this.vx * dt, turn, this.speed * dt);

    this.slid += this.vx * dt;
    this.path.unshift({ x: this.slid, y: this.y });
    if (this.path.length > 200) this.path.pop();
    this.ghosts = Array.from({ length: this.build.echo }, (_, i) => {
      const p = this.path[Math.min(this.path.length - 1, 38 * (i + 1))]!;
      return { x: p.x - this.slid, y: p.y };
    });
  }

  /** You moved and turned, so everything else shifts round you. */
  private swing(slide: number, turn: number, ahead: number): void {
    const round = (p: { x: number; d: number }, share = 1): void => {
      const c = Math.cos(turn * share), n = Math.sin(turn * share), { x } = p;
      p.x = x * c - p.d * n - slide;
      p.d = x * n + p.d * c;
    };
    for (const e of this.enemies) {
      if (e.latched >= 0) continue;
      // What flies with you mostly turns with you, so a fight stays in front.
      const share = e.kind === 'warden' ? 0.12 : e.kind === 'turret' || e.kind === 'net' || e.mode === 'charge' ? 1 : 0.45;
      if (e.kind === 'net') {
        const middle = { x: e.ox, d: e.d };
        round(middle);
        [e.ox, e.d] = [middle.x, middle.d];
      } else round(e, share);
      if (e.kind === 'turret') e.d -= ahead;
      round(e.aim, share);
      const c = Math.cos(turn * share), n = Math.sin(turn * share), vx = e.vx;
      e.vx = vx * c - e.vd * n;
      e.vd = vx * n + e.vd * c;
    }
    for (const b of [...this.bullets, ...this.shots]) {
      round(b);
      const c = Math.cos(turn), n = Math.sin(turn), vx = b.vx;
      b.vx = vx * c - b.vd * n;
      b.vd = vx * n + b.vd * c;
    }
    for (const list of [this.drops, this.wells, this.meteors]) for (const p of list) round(p, 0.6);
    for (const q of this.rays) if (!q.across) q.at -= slide;
  }

  /** How far a point is from a beam's skin, and where the closest part is. */
  private gap(b: Beam, index: number, x: number, y: number, s: number): { gap: number } & Point {
    const { a } = b;
    let end = b.b;
    const fall = this.falling.get(index);
    if (fall !== undefined) {
      const tall = end.y - a.y, turn = Math.min(1, fall) ** 2 * 1.36 * b.falls;
      end = { x: a.x + Math.sin(turn) * tall, y: a.y + Math.cos(turn) * tall, s: end.s };
    }
    return gapTo(a, end, b.ra, b.rb, x, y, s);
  }

  /** Room between a place on the map and the nearest solid thing. Used by the test pilot. */
  clearance(x: number, y: number, s: number): number {
    let best = Infinity;
    this.planet.near(x, s, (k, i) => { if (!k.loose || !this.smashed.has(i)) best = Math.min(best, touch(k, x, y, s).gap); });
    for (const i of this.planet.beamGrid.near(x, s)) if (!this.smashed.has(-1 - i)) best = Math.min(best, this.gap(this.planet.beams[i]!, i, x, y, s).gap);
    return best;
  }

  /** Something small enough to break is in the way. */
  private crash(id: number, at: Spot, size: number): void {
    if (this.drive <= 0 && this.safe > 0) return;
    this.smashed.add(id);
    this.fx('smash', { ...at, d: 4 }, size);
    // In overdrive you go straight through.
    if (this.drive > 0) for (let k = 0; k < 3; k++) this.drop('shard', { ...at, d: 20 }, 5);
    else this.hurt();
  }

  private feelRock(dt: number): void {
    const { planet } = this;
    let best = Infinity, at: Spot = this.me;
    planet.near(this.x, this.s, (k, i) => {
      if (k.loose && this.smashed.has(i)) return;
      const g = touch(k, this.x, this.y, this.s);
      if (g.gap > SKIM) return;
      const spot = { ...this.seen(this.x - g.nx * g.gap, this.s - g.ns * g.gap), y: this.y - g.ny * g.gap };
      if (g.gap < SHIP) {
        if (k.loose) return this.crash(i, spot, k.r);
        this.meet(g, spot, dt);
      }
      // A flat top is easy flying, so it pays nothing. Walls and undersides do.
      if (g.ny < 0.7 && g.gap < best) [best, at] = [Math.max(SHIP, g.gap), spot];
    });
    for (const i of planet.beamGrid.near(this.x, this.s)) {
      if (this.smashed.has(-1 - i)) continue;
      const b = planet.beams[i]!, g = this.gap(b, i, this.x, this.y, this.s);
      if (g.gap > SKIM) continue;
      const spot = { ...this.seen(g.x, g.s), y: g.y };
      if (g.gap < SHIP) this.crash(-1 - i, spot, Math.max(b.ra, b.rb));
      else if (g.gap < best) [best, at] = [g.gap, spot];
    }
    // The water never kills. You skate over it.
    if (this.y < 2.2) {
      this.y = lerp(this.y, 2.2, 0.6);
      this.glide.y = Math.max(0, this.glide.y);
      this.asked.y = Math.max(0, this.asked.y);
    }
    const was = this.skim;
    this.skim = best < SKIM ? 1 - (best - SHIP) / (SKIM - SHIP) : 0;
    if (this.skim > 0) {
      this.skimAt = at;
      this.warm((18 + 62 * this.skim) * dt);
      if (was === 0 || this.rng.next() < dt * 26) this.fx('skim', at, this.skim);
      if (this.build.flint > 0 && (this.sparkIn -= dt) <= 0) {
        this.sparkIn = 0.09 / this.build.flint;
        this.shoot({ x: at.x, y: at.y, d: 2 }, 5, 'spark', 90);
      }
    } else if (this.drive <= 0) this.heat = Math.max(0, this.heat - (this.y > EXPOSED ? 16 : 3.5) * dt);
  }

  /** Solid stone. It pushes you out and turns you along it. Head on, it also hurts. */
  private meet(g: { gap: number; nx: number; ny: number; ns: number }, spot: Spot, dt: number): void {
    const out = SHIP - g.gap;
    this.x += g.nx * out;
    this.s += g.ns * out;
    this.y += g.ny * out;
    if (Math.abs(g.ny) > 0.7) {
      this.glide.y = 0;
      this.asked.y = g.ny > 0 ? Math.max(0, this.asked.y) : Math.min(0, this.asked.y);
      return;
    }
    const n = Math.hypot(g.nx, g.ns) || 1, into = -(Math.sin(this.heading) * g.nx + Math.cos(this.heading) * g.ns) / n;
    this.fx('skim', spot, 1);
    this.asked.x = 0;
    if (into <= 0) return;
    if (into > 0.62 && this.safe <= 0 && this.drive <= 0) {
      this.fx('smash', { ...spot, d: 4 }, 4);
      this.hurt();
    } else if (this.rolling <= 0 && this.drive <= 0) this.heat = Math.max(0, this.heat - 60 * dt);
    // Come round to fly along the wall, whichever way is shorter.
    const wall = Math.atan2(g.nx, g.ns), side = Math.sin(this.heading - wall) >= 0 ? 1 : -1;
    const off = Math.atan2(Math.sin(wall + side * 1.4 - this.heading), Math.cos(wall + side * 1.4 - this.heading));
    const turn = off * approach(dt, 0.09);
    this.heading += turn;
    this.asked.nose = 0;
    this.swing(0, turn, 0);
  }

  /** The tower, the thin air, and the ring that takes you home. */
  private travel(): void {
    if (!this.seenHigh && this.y > EXPOSED + 4 && this.time > 12) {
      this.seenHigh = true;
      this.notes.push({ title: 'Too high', detail: 'The sky burns anything that stays up here' });
    }
    this.sleep = Math.max(0, this.sleep - STEP);
    const tower = this.seen(TOWER.x, TOWER.s);
    if (this.asleep && len(tower.x, tower.d, this.y - TOWER.y) < (this.level >= WORTH ? WAKES : POKED) && tower.d > 60 && this.time > 4) this.wakeWarden(tower);
    // Through the ring from either side, once you have been somewhere.
    const off = short(this.s - RING.s), was = off - Math.cos(this.heading) * this.speed * STEP;
    if (this.flown > 600 && off * was <= 0 && Math.abs(off) < 40 && len(short(this.x - RING.x), this.y - RING.y) < RING.r + 3) this.finish('home');
  }

  // ---- Harm ----

  private hurt(): void {
    if (this.safe > 0 || this.drive > 0 || this.phase !== 'running') return;
    this.hull--;
    this.safe = 1.5;
    this.heat = Math.max(0, this.heat - 35);
    this.fx('hurt', this.me, 1);
    if (this.hull <= 0) this.finish('dead');
  }

  private strike(e: Enemy, damage: number, spark = true): void {
    if (e.hp <= 0 || e.friend > 0) return;
    e.hp -= e.frozen > 0 ? damage * 1.6 : damage;
    e.flash = 0.08;
    if (spark) this.fx('spark', e, Math.min(2, 0.5 + damage / 20));
  }

  private around(p: Spot, r: number, each: (e: Enemy, gap: number) => void): void {
    for (const e of this.enemies) {
      if (e.hp <= 0) continue;
      const d = len(e.x - p.x, e.y - p.y, e.d - p.d) - KINDS[e.kind].r;
      if (d < r) each(e, d);
    }
  }

  /** The best target ahead: close to your line first, then close to you. */
  private nearest(x: number, y: number, from: number, reach: number, skip: readonly number[] = []): Enemy | null {
    let best: Enemy | null = null, cost = Infinity;
    for (const e of this.enemies) {
      if (e.hp <= 0 || e.friend > 0 || e.latched >= 0 || e.d < 3 || skip.includes(e.id)) continue;
      // The Warden keeps its distance but is far too big to miss.
      const vast = e.kind === 'warden' ? 85 : 0, side = Math.max(0, len(e.x - x, e.y - y) - vast * 0.3), away = Math.max(0, Math.abs(e.d - from) - vast);
      const c = side * 1.6 + away * 0.6;
      if (away < reach && side < 14 + e.d * 0.62 && c < cost) [best, cost] = [e, c];
    }
    return best;
  }

  private blast(at: Spot, r: number, damage: number, burns: boolean): void {
    this.fx('burst', at, r);
    this.around(at, r, (e) => {
      if (burns) e.burn = 3;
      this.strike(e, damage, false);
    });
  }

  private bury(): void {
    for (let round = 0; round < 6; round++) {
      const dead = this.enemies.filter((e) => e.hp <= 0 && e.age >= 0);
      if (dead.length === 0) break;
      for (const e of dead) {
        e.age = -1;
        this.died(e);
      }
    }
    this.enemies = this.enemies.filter((e) => e.age >= 0 && (e.d > -14 || e.kind === 'warden') && e.d < 420);
  }

  private died(e: Enemy): void {
    const { build } = this, k = KINDS[e.kind];
    this.kills++;
    this.fx(e.frozen > 0 ? 'shatter' : 'boom', e, k.r);
    const many = Math.min(10, k.shards) * (e.elite ? 2 : 1);
    for (let i = 0; i < many; i++) this.drop('shard', e, k.r, (KILL_PAYS * k.shards) / Math.min(10, k.shards));
    if (e.elite || this.rng.next() < 0.05) this.drop('ore', e, 2);
    if (e.elite || (e.kind === 'brood' && this.rng.next() < 0.5)) this.drop('repair', e, 2);
    if (e.kind === 'warden') {
      this.wardenHp = 0;
      // The world fills up again, and it is angrier.
      this.sleep = SLEEPS * 2;
      this.laps++;
      this.taken.clear();
      this.falling.clear();
      this.smashed.clear();
      this.fx('lap', this.me, 1);
      this.owed.push(2);
      this.bullets = [];
      this.rays = [];
      for (let i = 0; i < 22; i++) this.drop('ore', e, 16);
      this.drop('repair', e, 6);
      this.notes.push({ title: 'Warden down', detail: 'New treasure everywhere. Or carry it home.' });
    }
    if (e.burn > 0 && build.keg > 0) this.blast(e, 11 + 4 * build.keg, 10 + 7 * build.keg, true);
    if (e.frozen > 0 && build.frost > 0) {
      const n = 4 + build.frost * 2;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * 6.283 + e.id;
        this.addShot({ x: e.x, y: e.y, d: e.d, vx: Math.cos(a) * 90, vy: Math.sin(a) * 90, vd: 30, damage: 7, life: 0.5, leaps: build.ricochet, hit: [e.id], kind: 'splinter' });
      }
    }
    if (build.turncoat > 0 && e.kind !== 'warden' && e.kind !== 'turret' && ++this.risen >= 8 - build.turncoat) {
      this.risen = 0;
      const f = this.add(e.kind === 'brood' ? 'brood' : 'rammer', e.x, e.y, Math.max(12, e.d));
      if (f) f.friend = 8;
      this.fx('rise', e, 1);
    }
  }

  // ---- Enemies ----

  private add(kind: EnemyKind, x: number, y: number, d: number, elite = false): Enemy | null {
    if (this.enemies.length >= MAX_ENEMIES) return null;
    const { threat, rng } = this;
    const hard = kind === 'warden' ? 1 + threat * 0.28 : 1 + 0.24 * threat ** 1.2 + 0.1 * Math.max(0, threat - 4) ** 2;
    const hp = KINDS[kind].hp * hard * (elite ? 6 : 1);
    const e: Enemy = {
      id: this.nextId++, kind, x, y, d, hp, max: hp, age: 0, timer: rng.range(0.8, 2), vx: 0, vy: 0, vd: 0, burn: 0, chill: 0, frozen: 0, thrown: 0, friend: 0, flash: 0,
      touch: 0, latched: -1, ox: rng.range(-20, 20), oy: rng.range(-9, 13), od: rng.range(44, 74), aim: { x, y, d: 0 }, mode: 'hold', missed: false, elite,
    };
    this.enemies.push(e);
    return e;
  }

  private spawn(dt: number): void {
    const { threat, rng } = this;
    if (this.time < 4) return;
    // Up high they come faster. Down in the rock you have cover.
    const seen = this.y > EXPOSED ? 1.9 : 1;
    if ((this.waveIn -= dt * seen) > 0) return;
    const fighting = this.enemies.filter((e) => e.friend <= 0).length;
    if (fighting > 8 + threat * 9) return;
    this.waveIn = Math.max(1.1, 3.4 - threat * 0.34) * (this.enemies.some((e) => e.kind === 'warden') ? 2.2 : 1);
    const pick = rng.next() * Math.min(5, 1.6 + threat * 1.2);
    const x = rng.range(-26, 26), y = clamp(this.y + rng.range(-8, 18), 14, CEILING);
    const elite = threat > 0.9 && rng.next() < 0.09;
    if (pick < 1.2) {
      const n = 3 + Math.floor(threat * 2.2);
      for (let i = 0; i < n; i++) this.add('leech', x + rng.range(-13, 13), y + rng.range(-9, 9), 210 + i * 9);
    } else if (pick < 2.3) {
      for (let i = 0; i < 1 + Math.min(4, Math.floor(threat)); i++) this.add('rammer', x + rng.range(-20, 20), y + rng.range(-6, 14), 240 + i * 18, elite && i === 0);
    } else if (pick < 3.3) {
      for (let i = 0; i < 2 + Math.min(3, Math.floor(threat * 0.7)); i++) this.add('spitter', x + rng.range(-24, 24), y + rng.range(-4, 14), 250 + i * 8, elite && i === 0);
    } else if (pick < 4) this.add('brood', x, y + 8, 260, elite);
    else {
      // A net: a turning ring you must thread or go round.
      const cx = rng.range(-10, 10), cy = clamp(this.y, 22, 80), n = 12;
      for (let i = 0; i < n; i++) {
        const e = this.add('net', cx, cy, 250);
        if (e) Object.assign(e, { ox: cx, oy: cy, od: (i / n) * 6.283 });
      }
    }
    // Guns on the stones, where there is a flat top to stand on.
    if (rng.next() < 0.3 + threat * 0.08) for (let i = 0; i < 5; i++) {
      const tx = rng.range(-80, 80), at = this.place(tx, 270), h = this.planet.floor(at.x, EXPOSED, at.s);
      if (h < 4) continue;
      this.add('turret', tx, h + 4, 270);
      break;
    }
  }

  /** It tears loose from its tower and flies before you. */
  private wakeWarden(at: { x: number; d: number }): void {
    const e = this.add('warden', at.x, TOWER.y, at.d);
    if (!e) return;
    this.sleep = 9999;
    Object.assign(e, { od: 172, ox: 0, oy: 26, timer: 2.4 });
    this.fx('wake', { x: at.x, y: TOWER.y, d: at.d }, 1);
    this.notes.push({ title: 'The Warden', detail: 'It eats ships' });
  }

  private moveEnemies(dt: number): void {
    const { threat } = this;
    const heave = Math.min(1.5, 1 + threat * 0.06);
    let slot = 0;
    for (const e of this.enemies) {
      const k = KINDS[e.kind];
      e.age += dt;
      e.flash = Math.max(0, e.flash - dt);
      e.touch = Math.max(0, e.touch - dt);
      if (e.burn > 0) {
        e.burn -= dt;
        e.hp -= (4 + 4 * this.build.ember) * dt;
      }
      if (e.friend > 0) {
        if ((e.friend -= dt) <= 0) e.age = -1;
        else this.befriend(e, dt);
        continue;
      }
      if (e.latched >= 0) {
        // Clamped on. It bites unless you roll.
        const a = (slot++ / 5) * 6.283 + 0.6;
        e.x = Math.cos(a) * 2.6;
        e.y = this.y + Math.sin(a) * 1.6;
        e.d = 0.6;
        if (this.drive > 0) e.hp = 0;
        else if ((e.latched += dt) > BITE) {
          e.latched = 0.4;
          e.hp = 0;
          this.safe = 0;
          this.hurt();
        }
        continue;
      }
      if (e.thrown > 0) {
        e.thrown -= dt;
        this.shift(e, dt);
        if (this.build.bowling > 0) this.topple(e);
        continue;
      }
      if (e.frozen > 0) {
        e.frozen -= dt;
        e.d -= 14 * dt;
        continue;
      }
      if (e.kind === 'leech') {
        // Straight at you, steering a little. A swerve beats one, not ten.
        const t = Math.max(0.25, e.d / 60);
        const k2 = approach(dt, 0.35);
        e.vx += (clamp(-e.x / t, -34, 34) * heave - e.vx) * k2;
        e.vy += (clamp((this.y - e.y) / t, -28, 28) * heave - e.vy) * k2;
        e.vd = -62 * heave;
      } else if (e.kind === 'net') {
        e.d -= 58 * heave * dt;
        const a = e.od + e.age * 0.9;
        e.x = e.ox + Math.cos(a) * 15;
        e.y = e.oy + Math.sin(a) * 15;
      } else if (e.kind === 'turret') {
        if ((e.timer -= dt) <= 0 && e.d < 190 && e.d > 28) {
          e.timer = Math.max(0.6, 1.4 - threat * 0.1);
          this.spit(e, 58, 0, 0);
        }
      } else if (e.kind === 'rammer') this.ram(e, dt, heave);
      else if (e.kind === 'warden') this.warden(e, dt);
      else {
        this.hold(e, dt, e.kind === 'brood' ? 1.1 : 0.6);
        if ((e.timer -= dt) <= 0 && e.d < 130) {
          if (e.kind === 'brood') {
            e.timer = 3.6;
            for (let i = 0; i < 3 + Math.min(3, Math.floor(threat / 2)); i++) this.add('leech', e.x + this.rng.range(-6, 6), e.y + this.rng.range(-5, 5), e.d - 4);
          } else {
            e.timer = Math.max(1.3, 2.6 - threat * 0.2);
            const wide = threat > 2.4 ? 1 : 0;
            for (let i = -wide; i <= wide; i++) this.spit(e, 52 + Math.min(22, threat * 4), i * 7, 0);
          }
        }
        // It loses patience in the end.
        if (e.age > 15) e.od = 600;
      }
      if (e.kind !== 'net' && e.kind !== 'turret') {
        if (e.chill > 0) e.vd *= 0.8;
        this.shift(e, dt);
        if (e.kind !== 'warden' && e.mode !== 'charge') this.dodgeRock(e, k.r, dt);
      }
      const near = len(e.x, e.y - this.y, e.d) - k.r;
      if (near < SHIP + 0.5) {
        if (this.drive > 0 && e.kind !== 'warden') {
          e.hp = 0;
          this.fx('ram', e, k.r);
        } else if (this.rolling > 0) continue;
        else if (e.kind === 'leech') {
          if (this.latched < 6) {
            e.latched = 0;
            this.fx('latch', e, 1);
          }
        } else if (this.safe <= 0) {
          this.hurt();
          if (e.kind !== 'warden') e.hp -= 30;
        }
      } else if (!e.missed && e.d < 2 && e.kind !== 'leech' && near < 6) {
        // That close, and it missed. Nerve pays.
        e.missed = true;
        this.warm(14);
        this.fx('close', e, 1);
      }
    }
  }

  private shift(e: Enemy, dt: number): void {
    e.x += e.vx * dt;
    e.y += e.vy * dt;
    e.d += e.vd * dt;
  }

  /** They climb over stone rather than fly through it. */
  private dodgeRock(e: Enemy, r: number, dt: number): void {
    e.y = Math.max(e.y, r + 1.5);
    if (e.d < 8 || e.d > 300) return;
    const at = this.place(e.x, e.d);
    if (this.planet.solid(at.x, e.y - r, at.s)) e.y += 70 * dt;
  }

  /** Keeps station ahead of you, drifting. */
  private hold(e: Enemy, dt: number, lag: number): void {
    const tx = e.ox + Math.sin(e.age * 0.9 + e.id) * 10, ty = clamp(this.y + e.oy + Math.sin(e.age * 1.3 + e.id * 2) * 5, 10, CEILING);
    const k = approach(dt, 0.3);
    e.vx += (clamp((tx - e.x) / lag, -58, 58) - e.vx) * k;
    e.vy += (clamp((ty - e.y) / lag, -40, 40) - e.vy) * k;
    e.vd += (clamp((e.od - e.d) * 1.2, -110, 90) - e.vd) * k;
  }

  /** Falls in ahead of you, shows its line, then comes straight down it. */
  private ram(e: Enemy, dt: number, heave: number): void {
    if (e.mode === 'hold') {
      this.hold(e, dt, 0.45);
      if (e.d < 110 && (e.timer -= dt) <= 0) {
        e.mode = 'aim';
        e.timer = 0.62;
        e.aim = { x: clamp(this.vx, -62, 62) * 0.25, y: this.y + clamp(this.vy, -46, 46) * 0.25, d: 0 };
        this.fx('charge', e, 1);
      }
    } else if (e.mode === 'aim') {
      e.vx = e.vy = e.vd = 0;
      if ((e.timer -= dt) <= 0) {
        e.mode = 'charge';
        const n = len(e.aim.x - e.x, e.aim.y - e.y, e.d) || 1, v = 165 * heave;
        e.vx = ((e.aim.x - e.x) / n) * v;
        e.vy = ((e.aim.y - e.y) / n) * v;
        e.vd = (-e.d / n) * v;
      }
    }
  }

  private spit(e: Spot, speed: number, ox: number, oy: number): void {
    if (this.bullets.length >= MAX_BULLETS || e.d < 14) return;
    const t = e.d / speed;
    // Leads you a little, so standing still and drifting both get hit.
    const dx = clamp(this.vx, -62, 62) * t * 0.35 + ox - e.x, dy = this.y + clamp(this.vy, -46, 46) * t * 0.35 + oy - e.y, n = len(dx, dy, e.d);
    this.bullets.push({ x: e.x, y: e.y, d: e.d, vx: (dx / n) * speed, vy: (dy / n) * speed, vd: (-e.d / n) * speed, life: 5, near: false });
    this.fx('spit', e, 1);
  }

  private warden(e: Enemy, dt: number): void {
    this.hold(e, dt, 1.4);
    this.wardenHp = Math.max(0, e.hp / e.max);
    if (e.age > 75) {
      // It loses interest and goes back to its tower.
      if (this.sleep > SLEEPS) this.sleep = SLEEPS;
      e.od = 700;
      return;
    }
    if (e.d > 235 || (e.timer -= dt) > 0) return;
    const angry = 1 - this.wardenHp, turn = Math.floor(e.age / 5.5) % 4;
    const throwOut = (a: number, wide: number, speed: number): void => {
      if (this.bullets.length < MAX_BULLETS) this.bullets.push({ x: e.x + Math.cos(a) * 10, y: e.y + Math.sin(a) * 10, d: e.d - 12, vx: Math.cos(a) * wide - e.x / 2.7, vy: Math.sin(a) * wide + (this.y - e.y) / 2.7, vd: -speed * 1.25, life: 5, near: false });
    };
    if (turn === 0) {
      // A spiral that opens like a flower.
      e.timer = 0.13;
      const arms = angry > 0.5 ? 4 : 3;
      for (let i = 0; i < arms; i++) throwOut(e.age * 2.1 + (i * 6.283) / arms, 4 + (e.age % 1.4) * 9, 50);
      this.fx('spit', e, 1);
    } else if (turn === 1) {
      // Beams across the sky. They glow first, then burn.
      e.timer = 1.7 - angry * 0.6;
      const across = this.rng.next() < 0.5;
      this.rays.push({ across, at: across ? this.y : 0, move: this.rng.range(-5, 5), warn: 0.95, life: 0.85 });
      if (angry > 0.45) this.rays.push({ across: !across, at: across ? 0 : this.y, move: 0, warn: 1.25, life: 0.85 });
    } else if (turn === 2) {
      // Rings with one way through.
      e.timer = 1.15 - angry * 0.3;
      const gap = this.rng.range(0, 6.283), n = 26;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * 6.283;
        if (Math.abs(Math.atan2(Math.sin(a - gap), Math.cos(a - gap))) > 0.42) for (const wide of [3.2, 7]) throwOut(a, wide, 52);
      }
    } else {
      e.timer = 1.3 - angry * 0.4;
      this.add(this.rng.next() < 0.5 ? 'rammer' : 'leech', e.x + this.rng.range(-18, 18), e.y + this.rng.range(-8, 8), e.d - 8);
      this.spit(e, 66, 0, 0);
    }
  }

  // ---- Your parts ----

  private addShot(s: Shot): void { if (this.shots.length < MAX_SHOTS) this.shots.push(s); }

  private shoot(from: Spot, damage: number, kind: Shot['kind'], reach = 150): boolean {
    const t = this.nearest(from.x, from.y, from.d, reach);
    if (!t) return false;
    const v = 300, time = (t.d - from.d) / v;
    const dx = t.x + t.vx * time - from.x, dy = t.y + t.vy * time - from.y, dd = t.d + t.vd * time - from.d, n = len(dx, dy, dd) || 1;
    this.addShot({ ...{ x: from.x, y: from.y, d: from.d }, vx: (dx / n) * v, vy: (dy / n) * v, vd: (dd / n) * v, damage, life: 0.7, leaps: this.build.ricochet, hit: [], kind });
    return true;
  }

  private useParts(dt: number): void {
    const { build } = this;
    const from: Spot[] = [{ x: 0, y: this.y, d: 2 }, ...this.ghosts.map((g) => ({ ...g, d: 4 }))];
    if ((this.gun -= dt) <= 0) {
      this.gun = this.drive > 0 ? 0.065 : 0.15;
      from.forEach((p, i) => { if (this.shoot(p, i ? 3 : 4, 'gun') && i === 0) this.fx('gun', this.me, 1); });
    }
    if (build.undertow > 0 && (this.wellIn -= dt) <= 0) {
      this.wellIn = 4.6 - build.undertow * 0.9;
      for (const p of from) {
        const t = this.nearest(p.x, p.y, 60, 90);
        if (t) this.wells.push({ x: t.x, y: t.y, d: Math.max(38, t.d), r: 24 + 7 * build.undertow, life: 2.4, eaten: 0 });
      }
    }
    if (build.arc > 0 && (this.arcIn -= dt) <= 0) {
      this.arcIn = 0.8;
      for (const p of from) this.lightning(p);
    }
    this.circle(dt);
    this.pull(dt);
    for (const m of this.meteors) {
      if ((m.in -= dt) > 0) continue;
      this.fx('meteor', m, 1);
      this.blast(m, 17, 34, true);
    }
    this.meteors = this.meteors.filter((m) => m.in > 0);
    // Fire leaps between things that fly close together.
    if (build.ember > 1) for (const e of this.enemies) if (e.burn > 0 && this.rng.next() < dt * 2.5) this.around(e, 5 * build.ember, (o) => { if (o.friend <= 0) o.burn = Math.max(o.burn, 1.5); });
    if (this.rolling > 0) {
      if (build.bowling > 0) this.bowl();
      if (build.thief > 0) this.steal();
    }
  }

  /** Lightning likes fire and ice: each one it touches buys another jump. */
  private lightning(p: Spot): void {
    let at = p, left = 2 + this.build.arc * 2;
    const done: number[] = [];
    for (let n = 0; n < 24 && left > 0; n++, left--) {
      let e: Enemy | null = n === 0 ? this.nearest(p.x, p.y, p.d, 110) : null;
      if (n > 0) {
        let close = 24;
        this.around(at, 24, (o, d) => { if (d < close && o.friend <= 0 && !done.includes(o.id)) [e, close] = [o, d]; });
      }
      if (!e) return;
      done.push(e.id);
      this.fx('arc', at, 1, { x: e.x, y: e.y, d: e.d });
      if (e.burn > 0 || e.frozen > 0) left++;
      this.strike(e, 9, false);
      at = e;
    }
  }

  private circle(dt: number): void {
    const n = this.build.moons * 2;
    this.moons = Array.from({ length: n }, (_, i) => {
      const a = this.time * 4.2 + (i / n) * 6.283, was = this.moons[i];
      const m: Moon = { x: Math.cos(a) * 7.5, y: this.y + Math.sin(a) * 6.5, d: 5 + Math.sin(a * 2) * 3, hot: Math.max(0, (was?.hot ?? 0) - dt) };
      this.around(m, 3, (e) => {
        if (e.touch > 0 || e.friend > 0) return;
        e.touch = 0.25;
        // A moon that smashes something burning carries the fire on.
        if (e.burn > 0) m.hot = 2.5;
        if (m.hot > 0) e.burn = 3;
        this.strike(e, 16);
      });
      return m;
    });
  }

  private pull(dt: number): void {
    const { star } = this.build;
    for (const w of this.wells) {
      w.life -= dt;
      w.d = Math.max(22, w.d - 9 * dt);
      this.around(w, w.r, (e) => {
        if (e.kind === 'warden' || e.kind === 'turret' || e.friend > 0 || e.latched >= 0) return;
        const dx = w.x - e.x, dy = w.y - e.y, dd = w.d - e.d, n = len(dx, dy, dd) || 1;
        const by = Math.min(n, (e.elite ? 40 : 95) * dt);
        e.x += (dx / n) * by;
        e.y += (dy / n) * by;
        e.d += (dd / n) * by;
        if (e.mode === 'charge') e.mode = 'hold';
        if (star > 0 && n < 7 && e.hp < 14 + star * 20) {
          e.hp = 0;
          w.eaten++;
        }
      });
      if (w.life <= 0 && star > 0) this.blast(w, 16 + Math.min(22, w.eaten * 2), 18 + w.eaten * 9, false);
    }
    this.wells = this.wells.filter((w) => w.life > 0);
  }

  private bowl(): void {
    this.around({ x: 0, y: this.y, d: 2 }, 6, (e) => {
      if (e.thrown > 0 || e.friend > 0 || e.kind === 'warden' || e.kind === 'turret') return;
      this.throwIt(e, this.roll.x * 0.7 + this.rng.range(-0.3, 0.3), this.roll.y * 0.7 + this.rng.range(-0.3, 0.3));
      this.warm(5);
    });
  }

  private throwIt(e: Enemy, x: number, y: number): void {
    const speed = 70 + this.build.bowling * 25;
    Object.assign(e, { vx: x * speed, vy: y * speed, vd: speed * 1.3, thrown: 0.6 + this.build.bowling * 0.2, latched: -1 });
    this.strike(e, 8 + this.build.bowling * 8);
  }

  private topple(e: Enemy): void {
    this.around(e, KINDS[e.kind].r + 3, (o) => {
      if (o === e || o.thrown > 0 || o.friend > 0) return;
      if (e.burn > 0) o.burn = 3;
      if (o.kind === 'warden' || o.kind === 'turret') {
        e.thrown = 0;
        this.strike(o, 40);
      } else this.throwIt(o, (o.x - e.x) * 0.1, (o.y - e.y) * 0.1);
    });
  }

  private steal(): void {
    const reach = 8 + this.build.thief * 5;
    this.bullets = this.bullets.filter((b) => {
      if (len(b.x, b.y - this.y, b.d) > reach) return true;
      if (!this.shoot(b, 18, 'stolen')) this.addShot({ x: b.x, y: b.y, d: b.d, vx: 0, vy: 0, vd: 260, damage: 18, life: 0.7, leaps: this.build.ricochet, hit: [], kind: 'stolen' });
      this.fx('steal', b, 1);
      return false;
    });
  }

  private befriend(e: Enemy, dt: number): void {
    const t = this.nearest(e.x, e.y, e.d, 120, [e.id]);
    const to = t ?? { x: 9, y: this.y + 5, d: 18 };
    const dx = to.x - e.x, dy = to.y - e.y, dd = to.d - e.d, n = len(dx, dy, dd) || 1, k = approach(dt, 0.12), v = Math.min(120, n * 6);
    e.vx += ((dx / n) * v - e.vx) * k;
    e.vy += ((dy / n) * v - e.vy) * k;
    e.vd += ((dd / n) * v - e.vd) * k;
    this.shift(e, dt);
    if (t && e.touch <= 0 && n < KINDS[e.kind].r + KINDS[t.kind].r + 2) {
      e.touch = 0.25;
      if (e.burn > 0) t.burn = 3;
      this.strike(t, 26);
    }
  }

  private moveShots(dt: number): void {
    const { build } = this;
    for (const s of this.shots) {
      s.life -= dt;
      if (s.kind === 'heart' || s.kind === 'stolen') {
        const t = this.nearest(s.x, s.y, s.d, 130, s.hit);
        if (t) {
          const dx = t.x - s.x, dy = t.y - s.y, dd = t.d - s.d, n = len(dx, dy, dd) || 1, v = len(s.vx, s.vy, s.vd), k = approach(dt, 0.08);
          s.vx += ((dx / n) * v - s.vx) * k;
          s.vy += ((dy / n) * v - s.vy) * k;
          s.vd += ((dd / n) * v - s.vd) * k;
        }
      }
      // Fast shots cover five metres a step, so check the whole stretch.
      const old = { x: s.x, y: s.y, d: s.d };
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.d += s.vd * dt;
      let e: Enemy | null = null;
      const vx = s.x - old.x, vy = s.y - old.y, vd = s.d - old.d, vv = vx * vx + vy * vy + vd * vd || 1;
      for (const o of this.enemies) {
        if (o.hp <= 0 || o.friend > 0 || o.latched >= 0 || s.hit.includes(o.id)) continue;
        const t = clamp(((o.x - old.x) * vx + (o.y - old.y) * vy + (o.d - old.d) * vd) / vv, 0, 1);
        if (len(old.x + vx * t - o.x, old.y + vy * t - o.y, old.d + vd * t - o.d) < KINDS[o.kind].r + 1.6) {
          e = o;
          break;
        }
      }
      if (!e) continue;
      this.strike(e, s.damage);
      if (build.ember > 0) e.burn = Math.max(e.burn, 1.6 + build.ember * 0.7);
      if (build.frost > 0 && e.kind !== 'warden' && (e.chill += 1) >= 7 - build.frost * 1.5) {
        e.frozen = 2.4;
        e.chill = 0;
      }
      s.hit.push(e.id);
      const next = s.leaps > 0 ? this.nearest(e.x, e.y, e.d, 60, s.hit) : null;
      if (next) {
        const dx = next.x - s.x, dy = next.y - s.y, dd = next.d - s.d, n = len(dx, dy, dd) || 1;
        s.leaps--;
        [s.vx, s.vy, s.vd, s.life] = [(dx / n) * 240, (dy / n) * 240, (dd / n) * 240, 0.4];
      } else s.life = 0;
    }
    this.shots = this.shots.filter((s) => s.life > 0);
  }

  private moveBullets(dt: number): void {
    for (const b of this.bullets) {
      b.life -= dt;
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.d += b.vd * dt;
      const near = len(b.x, b.y - this.y, b.d);
      if (near < 1.7 && this.safe <= 0) {
        b.life = 0;
        this.hurt();
      } else if (!b.near && near < 5 && b.d < 0) {
        b.near = true;
        this.warm(5);
        this.fx('close', b, 1);
      }
    }
    // Rock is cover: shots break on it.
    this.bullets = this.bullets.filter((b) => b.life > 0 && b.d > -10 && b.d < 420 && !this.hidden(b));
  }

  private hidden(b: Spot): boolean {
    const at = this.place(b.x, b.d);
    return this.planet.solid(at.x, b.y, at.s);
  }

  // ---- The world fights too ----

  private wonders(dt: number): void {
    const { rng, planet } = this;
    // Pillars come down as you reach them.
    const front = this.place(0, 130);
    for (const i of planet.beamGrid.near(front.x, front.s)) {
      const b = planet.beams[i]!;
      if (b.falls === 0 || this.falling.has(i)) continue;
      const at = this.seen(b.a.x, b.a.s);
      if (at.d < 20 || at.d > 215 || Math.abs(at.x) > b.b.y + 26) continue;
      this.falling.set(i, 0);
      this.fx('topple', { x: at.x, y: 8, d: at.d }, b.ra);
    }
    for (const [i, t] of this.falling) if (t < 1) this.falling.set(i, Math.min(1, t + dt / 1.9));

    // Worms leap across your line, out of open water.
    if (this.flown > 1800 && (this.wormIn -= dt) <= 0) {
      this.wormIn = 1;
      const side = rng.next() < 0.5 ? 1 : -1, d = this.speed * 2.5, from = this.place(side * rng.range(26, 42), d), to = this.place(-side * rng.range(22, 42), d + rng.range(-10, 10));
      if (!planet.solid(from.x, 3, from.s) && !planet.solid(to.x, 3, to.s)) {
        this.wormIn = (6.5 / (1 + this.threat * 0.12)) * rng.range(0.8, 1.3);
        this.worms.push({ from, to, top: clamp(this.y + rng.range(2, 20), 26, 66), t: 0, hit: false });
        this.fx('worm', { ...this.seen(from.x, from.s), y: 1 }, 1);
      }
    }
    for (const w of this.worms) {
      w.t += dt / 3.6;
      if (this.drive > 0 || w.hit) continue;
      const gap = this.wormGap(w);
      if (gap < SHIP) {
        w.hit = true;
        this.hurt();
      } else if (gap < SKIM + 2) this.warm(50 * dt);
    }
    this.worms = this.worms.filter((w) => w.t < 1.5);

    // Open sky is not safe: beams sweep it for as long as you stay.
    if (this.y > EXPOSED && this.time > 6 && (this.skyIn -= dt) <= 0) {
      this.skyIn = 1.15;
      const across = rng.next() < 0.6;
      this.rays.push({ across, at: across ? this.y : 0, move: 0, warn: 0.75, life: 0.5 });
    }
    for (const r of this.rays) {
      r.at += r.move * dt;
      if (r.warn > 0) {
        if ((r.warn -= dt) <= 0) this.fx('ray', this.me, 1);
        continue;
      }
      r.life -= dt;
      const off = Math.abs((r.across ? this.y : 0) - r.at);
      if (off < RAY_WIDTH + 0.6) this.hurt();
      else if (off < 8) this.warm(30 * dt);
    }
    this.rays = this.rays.filter((r) => r.life > 0);
  }

  private wormGap(w: Worm): number {
    let best = Infinity;
    for (let i = 0; i < WORM_LINKS; i++) {
      const p = wormLink(w, i);
      if (p) best = Math.min(best, len(p.x - this.x, p.y - this.y, p.s - this.s) - p.r);
    }
    return best;
  }

  // ---- Loot ----

  private drop(kind: Drop['kind'], at: Spot, scatter: number, value = 1): void {
    const { rng } = this;
    this.drops.push({ x: at.x + rng.range(-1, 1) * scatter, y: at.y + rng.range(-1, 1) * scatter, d: at.d + rng.range(-1, 1) * scatter, value, age: 0, kind });
  }

  private gain(kind: Drop['kind'], value: number, at: Spot): void {
    if (kind === 'ore') {
      this.loot += this.multiplier >= 3 ? 2 : 1;
      this.fx('ore', at, 1);
    } else if (kind === 'repair') {
      this.hull = Math.min(HULL, this.hull + 1);
      this.fx('ore', at, 1);
    } else {
      this.shards += value * this.multiplier;
      this.fx('collect', at, this.multiplier);
      for (let i = 0; i < this.build.hearts; i++) {
        const a = this.rng.range(0, 6.28);
        this.addShot({ x: 0, y: this.y, d: 2, vx: Math.cos(a) * 90, vy: Math.sin(a) * 90, vd: 120, damage: 9, life: 1.3, leaps: this.build.ricochet, hit: [], kind: 'heart' });
      }
      while (this.shards >= this.needed) {
        this.shards -= this.needed;
        this.level++;
        this.owed.push(1);
        this.fx('level', this.me, 1);
      }
    }
  }

  private pickUp(dt: number): void {
    // Shards on the map must be flown to. Only the last few metres are free.
    for (const q of [this.place(0, 5), this.place(0, -5)]) for (const i of this.planet.prizeGrid.near(q.x, q.s)) {
      const p = this.planet.prizes[i]!;
      if (this.taken.has(i)) continue;
      const at = this.seen(p.x, p.s);
      if (Math.abs(at.d) > 5 || len(at.x, p.y - this.y) > (p.kind === 'core' || p.kind === 'echo' ? 9 : 6.5)) continue;
      this.taken.add(i);
      this.prize(p, { ...at, y: p.y });
    }
    for (const s of this.drops) {
      s.age += dt;
      const dx = -s.x, dy = this.y - s.y, d = len(dx, dy, s.d) || 1;
      // Spoils of a fight always fly to you, faster and faster.
      const by = Math.min(d, (30 + s.age * 260) * dt);
      s.x += (dx / d) * by;
      s.y += (dy / d) * by;
      s.d -= (s.d / d) * by;
      if (d > 2.5) continue;
      s.age = -1;
      this.gain(s.kind, s.value, s);
    }
    this.drops = this.drops.filter((s) => s.age >= 0).slice(-240);
  }

  private prize(p: Prize, at: Spot): void {
    if (p.kind === 'shard' || p.kind === 'ore') {
      // Following a trail builds heat, so a clean line is worth flying.
      this.warm(p.kind === 'ore' ? 7 : 3.5);
      return this.gain(p.kind, 1, at);
    }
    this.fx('core', at, 1);
    this.warm(30);
    if (p.kind === 'echo' && !this.career.echo) {
      this.career.echo = true;
      this.build.echo = Math.max(1, this.build.echo);
      this.notes.push({ title: 'Echo found', detail: 'It can turn up in any run now' });
      return;
    }
    this.owed.push(2);
  }
}

export const RAY_WIDTH = 2.6;
export const WORM_LINKS = 15;
/** Where one link of a worm is, or null while it is under the surface. */
export function wormLink(w: Worm, i: number): { x: number; y: number; s: number; r: number } | null {
  const t = w.t * 1.35 - 0.12 - i * 0.034;
  if (t < 0 || t > 1) return null;
  return { x: lerp(w.from.x, w.to.x, t), s: lerp(w.from.s, w.to.s, t), y: Math.sin(t * Math.PI) * w.top - 4, r: 5.4 * Math.sin(Math.min(1, (i + 2) / 5) * 1.57) * (1 - i / (WORM_LINKS * 1.35)) };
}
