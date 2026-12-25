import { approach, clamp, lerp } from '../sim/maths';
import { Rng } from '../sim/rng';
import { between, HOLLOW, HOME, LAIR, nearestCopy, wrap, type Planet, type Spot } from './planet';
import { known, noParts, offer, type Build, type PartId } from './parts';

export const STEP = 1 / 60;
export const HULL = 5;
const CRUISE = 52;
const ROLL = { speed: 150, time: 0.26, safe: 0.4, rest: 0.85 } as const;
/** You keep this share of your loot if you die. */
export const SALVAGE = 1 / 3;
export const HOMING_SECONDS = 7;
const MAX_ENEMIES = 200;
const MAX_BULLETS = 420;
const GONE = 270;

export type EnemyKind = 'skitter' | 'dart' | 'spitter' | 'brood' | 'weaver' | 'crown' | 'warden';
interface Kind { hp: number; r: number; speed: number; shards: number }
export const KINDS: Record<EnemyKind, Kind> = {
  skitter: { hp: 7, r: 1.7, speed: 37, shards: 1 },
  dart: { hp: 13, r: 1.9, speed: 39, shards: 1 },
  spitter: { hp: 20, r: 2.4, speed: 30, shards: 2 },
  brood: { hp: 75, r: 4.6, speed: 24, shards: 4 },
  weaver: { hp: 11, r: 1.8, speed: 13, shards: 1 },
  crown: { hp: 70, r: 3.6, speed: 0, shards: 5 },
  warden: { hp: 1700, r: 11, speed: 0, shards: 30 },
};

export interface Enemy extends Spot {
  id: number; kind: EnemyKind; vx: number; vz: number; hp: number; max: number; age: number; timer: number;
  burn: number; chill: number; frozen: number; thrown: number; friend: number; flash: number; elite: boolean;
  /** Where a dart is about to charge, or which way a crown is turned. */
  aim: number;
  touch: number;
}
export interface Shot extends Spot { vx: number; vz: number; damage: number; life: number; leaps: number; hit: number[]; kind: 'gun' | 'heart' | 'splinter' | 'stolen' }
export interface Bullet extends Spot { vx: number; vz: number; life: number }
export interface Patch extends Spot { r: number; life: number; full: number }
export interface Well extends Spot { r: number; life: number; eaten: number }
export interface Meteor extends Spot { in: number }
export interface Shard extends Spot { value: number; age: number; kind: 'shard' | 'ore' | 'repair' }
/** `r` is how far out it swings. */
export interface Moon extends Spot { hot: number; r: number }
export interface Chest extends Spot { open: boolean; hollow: boolean }
export interface Ghost extends Spot { heading: number }
export interface Effect extends Spot {
  kind: 'boom' | 'spark' | 'hurt' | 'collect' | 'ore' | 'arc' | 'burst' | 'roll' | 'steal' | 'meteor' | 'gun' | 'level' | 'rise' | 'shatter' | 'spit' | 'home' | 'wake' | 'chest';
  size: number;
  /** The far end of a bolt of lightning. */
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

/** One trip out from home, across a planet that wants you gone. */
export class Roam {
  phase: Phase = 'ready';
  time = 0;
  x = 0;
  z = 0;
  vx = 0;
  vz = -20;
  heading = 0;
  hull = HULL;
  safe = 0;
  rolling = 0;
  rollRest = 0;
  /** Above 0 while the way home is opening. */
  homing = 0;
  loot = 0;
  /** Loot that made it home, once the run is over. */
  kept = 0;
  shards = 0;
  level = 1;
  kills = 0;
  furthest = 0;
  wardenDown = false;
  build: Build = noParts();
  offers: PartId[] = [];
  enemies: Enemy[] = [];
  shots: Shot[] = [];
  bullets: Bullet[] = [];
  fires: Patch[] = [];
  wells: Well[] = [];
  meteors: Meteor[] = [];
  drops: Shard[] = [];
  moons: Moon[] = [];
  ghosts: Ghost[] = [];
  chests: Chest[] = [];
  effects: Effect[] = [];
  notes: { title: string; detail: string }[] = [];
  /** Where the thumb points, or null when it is off the glass. */
  private want: Spot | null = null;
  private roll: Spot = { x: 0, z: 0 };
  private rng = new Rng(1);
  private nextId = 1;
  private gun = 0;
  private wellIn = 1.5;
  private arcIn = 1;
  private fireIn = 0;
  private spawnIn = 0;
  private eventIn = 26;
  private risen = 0;
  private owed = 0;
  private left = false;
  private path: Ghost[] = [];
  private taken = new Set<number>();
  private grid = new Map<number, Enemy[]>();

  constructor(readonly planet: Planet, public career: Career) {}

  start(seed: number): void {
    const fresh = new Roam(this.planet, this.career);
    const { planet: _p, career: _c, ...state } = fresh as unknown as Record<string, unknown>;
    Object.assign(this, state);
    this.rng = new Rng(seed);
    this.phase = 'running';
    this.safe = 1;
    // A ship that made it home flies again as it was, and levels cost what they did.
    this.build = { ...this.career.ship };
    this.level = 1 + Object.values(this.build).reduce((a, b) => a + b, 0);
    this.chests = [{ ...HOLLOW, open: false, hollow: true }];
    // New places every run, each marked by a light you can see from far off.
    for (let i = 0; i < 9; i++) {
      const a = this.rng.range(0, 6.28), d = this.rng.range(420, 1900);
      const p = { x: Math.cos(a) * d, z: Math.sin(a) * d };
      if (between(p, LAIR) > 220 && between(p, HOLLOW) > 220 && !this.planet.rockAt(p.x, p.z, 8)) this.chests.push({ ...p, open: false, hollow: false });
    }
  }

  // ---- What the player does ----

  steer(want: Spot | null): void {
    this.want = want;
  }

  dodge(dx: number, dz: number): void {
    const n = Math.hypot(dx, dz);
    if (this.phase !== 'running' || this.rollRest > 0 || n === 0) return;
    this.roll = { x: dx / n, z: dz / n };
    this.rolling = ROLL.time;
    this.rollRest = ROLL.rest;
    this.safe = Math.max(this.safe, ROLL.safe);
    this.effects.push({ kind: 'roll', x: this.x, z: this.z, size: 1 });
    for (let i = 0; i < this.build.meteor; i++) this.meteors.push({ x: this.x + this.rng.range(-1, 1) * 9 * i, z: this.z + this.rng.range(-1, 1) * 9 * i, in: 0.75 + i * 0.22 });
  }

  callHome(): void {
    if (this.phase !== 'running' || this.homing > 0) return;
    this.homing = HOMING_SECONDS;
    this.closingRing();
    // The next surprise lands while you wait.
    this.eventIn = 3;
    this.effects.push({ kind: 'home', x: this.x, z: this.z, size: 1 });
    this.notes.push({ title: 'Hold on', detail: 'They can hear the way home opening' });
  }

  choose(i: number): void {
    const id = this.offers[i];
    if (this.phase !== 'choosing' || !id) return;
    this.build[id]++;
    this.owed--;
    this.offers = [];
    this.safe = Math.max(this.safe, 1);
    this.phase = 'running';
    if (this.owed > 0) this.deal();
  }

  pause(): void { if (this.phase === 'running') this.phase = 'paused'; }
  resume(): void { if (this.phase === 'paused') this.phase = 'running'; }

  // ---- How hard it is ----

  get fromHome(): number { return between(this, HOME); }
  /** Rises with time, with every metre from home, and with each trip a ship survives. */
  get threat(): number { return this.time / 60 + this.fromHome / 1100 + Math.min(3, this.career.trips * 0.3); }
  get needed(): number { return 6 + this.level * 6; }

  step(dt = STEP): void {
    if (this.phase !== 'running') return;
    this.time += dt;
    this.fly(dt);
    this.sort();
    this.spawn(dt);
    this.moveEnemies(dt);
    this.useParts(dt);
    this.moveShots(dt);
    this.moveBullets(dt);
    this.bury();
    this.pickUp(dt);
    this.places();
    if (this.homing > 0 && (this.homing -= dt) <= 0) this.finish('home');
    if (this.owed > 0 && this.phase === 'running') this.deal();
  }

  private finish(phase: 'home' | 'dead'): void {
    this.phase = phase;
    this.homing = 0;
    const { career } = this;
    this.kept = phase === 'home' ? this.loot : Math.floor(this.loot * SALVAGE);
    career.bank += this.kept;
    career.ship = phase === 'home' ? { ...this.build } : noParts();
    career.trips = phase === 'home' ? career.trips + 1 : 0;
  }

  private deal(): void {
    this.offers = offer(this.rng, known(this.career.bank, this.career.echo), this.build);
    if (this.offers.length === 0) {
      // Nothing left to add, so the ship mends instead.
      this.owed = 0;
      this.hull = Math.min(HULL, this.hull + 1);
      return;
    }
    this.phase = 'choosing';
  }

  private fly(dt: number): void {
    this.safe = Math.max(0, this.safe - dt);
    this.rollRest = Math.max(0, this.rollRest - dt);
    if (this.rolling > 0) {
      this.rolling -= dt;
      this.vx = this.roll.x * ROLL.speed;
      this.vz = this.roll.z * ROLL.speed;
      if (this.rolling <= 0) {
        this.vx = this.roll.x * CRUISE;
        this.vz = this.roll.z * CRUISE;
      }
    } else {
      const drift = { x: Math.sin(this.heading) * 0.4, z: -Math.cos(this.heading) * 0.4 };
      const to = this.want ?? drift;
      const k = approach(dt, 0.13);
      this.vx += (to.x * CRUISE - this.vx) * k;
      this.vz += (to.z * CRUISE - this.vz) * k;
    }
    this.x += this.vx * dt;
    this.z += this.vz * dt;
    // Slide along rocks. They slow you down but never hurt.
    const rock = this.planet.rockAt(this.x, this.z, 1.6);
    if (rock) {
      const dx = wrap(this.x - rock.x), dz = wrap(this.z - rock.z), n = Math.hypot(dx, dz) || 1;
      this.x += (dx / n) * (rock.r + 1.6 - n);
      this.z += (dz / n) * (rock.r + 1.6 - n);
    }
    if (Math.hypot(this.vx, this.vz) > 4) {
      const turn = Math.atan2(this.vx, -this.vz) - this.heading;
      this.heading += Math.atan2(Math.sin(turn), Math.cos(turn)) * approach(dt, 0.07);
    }
    this.furthest = Math.max(this.furthest, this.fromHome);
    this.path.unshift({ x: this.x, z: this.z, heading: this.heading });
    if (this.path.length > 260) this.path.pop();
    this.ghosts = Array.from({ length: this.build.echo }, (_, i) => this.path[Math.min(this.path.length - 1, 75 * (i + 1))]!);
  }

  // ---- Finding things nearby, quickly ----

  private sort(): void {
    this.grid.clear();
    for (const e of this.enemies) {
      const k = this.key(e.x, e.z);
      const list = this.grid.get(k);
      if (list) list.push(e);
      else this.grid.set(k, [e]);
    }
  }

  private key(x: number, z: number): number { return Math.floor(x / 16) * 100003 + Math.floor(z / 16); }

  private around(x: number, z: number, r: number, each: (e: Enemy, d: number) => void): void {
    // The biggest thing is wider than its own square, so look a little further.
    const reach = r + 12;
    for (let i = Math.floor((x - reach) / 16); i <= Math.floor((x + reach) / 16); i++) {
      for (let j = Math.floor((z - reach) / 16); j <= Math.floor((z + reach) / 16); j++) {
        for (const e of this.grid.get(i * 100003 + j) ?? []) {
          const d = Math.hypot(e.x - x, e.z - z) - KINDS[e.kind].r;
          if (e.hp > 0 && d < r) each(e, d);
        }
      }
    }
  }

  private nearest(x: number, z: number, r: number, skip: readonly number[] = [], friend = false): Enemy | null {
    let best: Enemy | null = null, close = Infinity;
    this.around(x, z, r, (e, d) => {
      if (d < close && !skip.includes(e.id) && (friend || e.friend <= 0) && e.age > 0.3) [best, close] = [e, d];
    });
    return best;
  }

  // ---- Harm ----

  private strike(e: Enemy, damage: number, spark = true): void {
    if (e.hp <= 0 || e.friend > 0) return;
    e.hp -= e.frozen > 0 ? damage * 1.6 : damage;
    e.flash = 0.08;
    if (spark) this.effects.push({ kind: 'spark', x: e.x, z: e.z, size: Math.min(2, 0.5 + damage / 20) });
  }

  private blast(x: number, z: number, r: number, damage: number, burns: boolean): void {
    this.effects.push({ kind: 'burst', x, z, size: r });
    this.around(x, z, r, (e) => {
      if (burns) e.burn = 3;
      this.strike(e, damage, false);
    });
  }

  private bury(): void {
    // A death can cause more deaths, so keep going until it is quiet.
    for (let round = 0; round < 6; round++) {
      const dead = this.enemies.filter((e) => e.hp <= 0 && e.age >= 0);
      if (dead.length === 0) break;
      for (const e of dead) {
        e.age = -1;
        this.died(e);
      }
    }
    this.enemies = this.enemies.filter((e) => e.age >= 0 && (e.kind === 'warden' || Math.hypot(e.x - this.x, e.z - this.z) < GONE));
  }

  private died(e: Enemy): void {
    const { build } = this;
    const k = KINDS[e.kind];
    this.kills++;
    this.effects.push({ kind: e.frozen > 0 ? 'shatter' : 'boom', x: e.x, z: e.z, size: k.r });
    for (let i = 0, n = Math.min(10, k.shards); i < n; i++) this.drop('shard', e, 3, k.shards / n);
    if (this.rng.next() < 0.03) this.drop('ore', e, 2);
    if (e.elite) {
      for (let i = 0; i < 4; i++) this.drop('ore', e, 5);
      this.drop('repair', e, 5);
    } else if ((e.kind === 'brood' || e.kind === 'crown') && this.rng.next() < 0.3) this.drop('repair', e, 3);
    if (e.kind === 'brood') for (let i = 0; i < 5; i++) this.add('skitter', e.x + this.rng.range(-4, 4), e.z + this.rng.range(-4, 4), 0.25);
    if (e.kind === 'warden') {
      this.wardenDown = true;
      this.owed++;
      this.bullets = [];
      for (let i = 0; i < 30; i++) this.drop('ore', e, 24);
      this.notes.push({ title: 'The Warden is down', detail: 'Now get it all home' });
    }
    if (e.burn > 0 && build.keg > 0) this.blast(e.x, e.z, 11 + 3 * build.keg, 9 + 5 * build.keg, true);
    if (e.frozen > 0 && build.frost > 0) this.splinter(e);
    if (build.turncoat > 0 && ++this.risen >= 8 - build.turncoat && e.kind !== 'warden' && e.kind !== 'crown') {
      this.risen = 0;
      const f = this.add(e.kind === 'brood' ? 'brood' : 'dart', e.x, e.z, 1);
      if (f) f.friend = 9;
      this.effects.push({ kind: 'rise', x: e.x, z: e.z, size: 1 });
    }
  }

  private splinter(e: Enemy): void {
    const n = 4 + this.build.frost * 2;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * 6.283 + e.id;
      this.shots.push({ x: e.x, z: e.z, vx: Math.cos(a) * 95, vz: Math.sin(a) * 95, damage: 6, life: 0.5, leaps: this.build.ricochet, hit: [e.id], kind: 'splinter' });
    }
  }

  private hurt(): void {
    if (this.safe > 0 || this.phase !== 'running') return;
    this.hull--;
    this.safe = 1.1;
    this.effects.push({ kind: 'hurt', x: this.x, z: this.z, size: 1 });
    // A shove, so one mistake is never two.
    this.around(this.x, this.z, 16, (e) => {
      if (e.kind === 'warden' || e.kind === 'crown') return;
      const n = Math.hypot(e.x - this.x, e.z - this.z) || 1;
      e.thrown = 0.3;
      e.vx = ((e.x - this.x) / n) * 70;
      e.vz = ((e.z - this.z) / n) * 70;
    });
    if (this.hull <= 0) this.finish('dead');
  }

  // ---- Enemies ----

  private add(kind: EnemyKind, x: number, z: number, age = 0, elite = false): Enemy | null {
    if (this.enemies.length >= MAX_ENEMIES) return null;
    // Past the first few minutes they toughen faster than any ship can grow.
    const hard = 1 + 0.2 * this.threat ** 1.25 + 0.16 * Math.max(0, this.threat - 4) ** 2;
    const hp = KINDS[kind].hp * (kind === 'warden' ? 1 : hard) * (elite ? 7 : 1);
    const e: Enemy = {
      id: this.nextId++, kind, x, z, vx: 0, vz: 0, hp, max: hp, age, timer: this.rng.range(0.4, 2), burn: 0, chill: 0, frozen: 0,
      thrown: 0, friend: 0, flash: 0, elite, aim: this.rng.range(0, 6.28), touch: 0,
    };
    this.enemies.push(e);
    return e;
  }

  private spawn(dt: number): void {
    const { threat, rng } = this;
    // A quiet start: time to look around before anything notices you.
    if (this.time < 9) return;
    const rush = this.homing > 0 ? 2.4 : 1;
    const wanted = Math.min(MAX_ENEMIES - 30, (4 + 9 * threat ** 1.35) * rush + (this.homing > 0 ? 14 : 0));
    if ((this.spawnIn -= dt) <= 0 && this.enemies.length < wanted) {
      this.spawnIn = Math.max(0.05, 0.75 - threat * 0.1) / rush;
      // Mostly ahead, so where you are going matters.
      const ahead = Math.atan2(this.vz, this.vx) + (rng.next() < 0.6 ? rng.range(-1.1, 1.1) : rng.range(-3.14, 3.14));
      const d = rng.range(105, 165);
      const x = this.x + Math.cos(ahead) * d, z = this.z + Math.sin(ahead) * d;
      const roll = rng.next() * Math.min(5, 1 + threat);
      const kind: EnemyKind = roll < 1.5 ? 'skitter' : roll < 2.5 ? 'dart' : roll < 3.5 ? 'spitter' : roll < 4.2 ? 'brood' : roll < 4.5 ? 'crown' : 'skitter';
      const pack = kind === 'skitter' ? 2 + Math.floor(threat * 1.3) : 1;
      for (let i = 0; i < pack; i++) this.add(kind, x + rng.range(-9, 9), z + rng.range(-9, 9), 0, i === 0 && threat > 1.2 && kind !== 'crown' && rng.next() < 0.035);
    }
    // Now and then the swarm tries something cleverer.
    if ((this.eventIn -= dt) <= 0) {
      this.eventIn = Math.max(11, 25 - threat * 2.2);
      if (rng.next() < 0.5 || threat < 1.4) this.closingRing();
      else this.stampede();
    }
  }

  /** A ring closes in, with one gap to find. */
  private closingRing(): void {
    const n = Math.min(34, 15 + Math.floor(this.threat * 3));
    const gap = this.rng.range(0, 6.28);
    for (let i = 0; i < n; i++) {
      const a = gap + 0.42 + (i / n) * (6.283 - 0.84);
      const e = this.add('weaver', this.x + Math.cos(a) * 82, this.z + Math.sin(a) * 82);
      if (e) e.aim = a + Math.PI;
    }
  }

  /** A wall of them crosses your path. */
  private stampede(): void {
    const a = Math.atan2(this.vz, this.vx) + this.rng.range(-0.5, 0.5);
    const cx = this.x + Math.cos(a) * 125, cz = this.z + Math.sin(a) * 125;
    for (let i = -8; i <= 8; i++) this.add('dart', cx - Math.sin(a) * i * 8, cz + Math.cos(a) * i * 8);
  }

  private moveEnemies(dt: number): void {
    const { rng, threat } = this;
    const fast = Math.min(1.35, 1 + threat * 0.035);
    for (const e of this.enemies) {
      const k = KINDS[e.kind];
      e.age += dt;
      e.flash = Math.max(0, e.flash - dt);
      e.touch = Math.max(0, e.touch - dt);
      if (e.burn > 0) {
        e.burn -= dt;
        e.hp -= 5.5 * dt;
      }
      if (e.friend > 0) {
        if ((e.friend -= dt) <= 0) e.age = -1;
        else this.befriend(e, dt);
        continue;
      }
      if (e.thrown > 0) {
        e.thrown -= dt;
        e.x += e.vx * dt;
        e.z += e.vz * dt;
        if (this.build.bowling > 0) this.topple(e);
        continue;
      }
      if (e.frozen > 0) {
        e.frozen -= dt;
        continue;
      }
      // Still climbing out of the ground.
      if (e.age < 0.6) continue;
      const dx = this.x - e.x, dz = this.z - e.z, d = Math.hypot(dx, dz) || 1;
      let vx = (dx / d) * k.speed * fast, vz = (dz / d) * k.speed * fast;
      if (e.kind === 'dart') {
        e.timer -= dt;
        if (e.timer > 0 || d > 75) {
          if (e.timer <= 0) e.timer = 0.05;
          e.aim = Math.atan2(dz, dx);
        } else if (e.timer > -0.65) {
          // Holds still and shows its line before it charges.
          vx = vz = 0;
        } else if (e.timer > -1.35) {
          vx = Math.cos(e.aim) * 125;
          vz = Math.sin(e.aim) * 125;
        } else e.timer = rng.range(1.2, 2.4);
      } else if (e.kind === 'spitter') {
        const side = e.id % 2 ? 1 : -1;
        const push = clamp((d - 58) / 12, -1, 1);
        vx = ((dx / d) * push - (dz / d) * side * 0.6) * k.speed;
        vz = ((dz / d) * push + (dx / d) * side * 0.6) * k.speed;
        if ((e.timer -= dt) <= 0 && d < 95) {
          e.timer = Math.max(1.5, 2.8 - threat * 0.14);
          const many = threat > 5 ? 2 : threat > 2.5 ? 1 : 0;
          for (let i = -many; i <= many; i++) this.spit(e, Math.atan2(dz, dx) + i * 0.24, 33 + Math.min(12, threat * 1.3));
        }
      } else if (e.kind === 'weaver') {
        // Keeps its place in the ring instead of chasing.
        vx = Math.cos(e.aim) * k.speed;
        vz = Math.sin(e.aim) * k.speed;
        if (e.age > 8) e.age = -1;
      } else if (e.kind === 'crown') {
        vx = vz = 0;
        e.aim += dt * 1.1;
        if ((e.timer -= dt) <= 0 && d < 110) {
          e.timer = 0.3;
          for (let i = 0; i < 3; i++) this.spit(e, e.aim + (i * 6.283) / 3, 25);
        }
      } else if (e.kind === 'warden') {
        vx = vz = 0;
        this.warden(e, d, Math.atan2(dz, dx), dt);
      }
      if (e.chill > 0) {
        vx *= 0.6;
        vz *= 0.6;
      }
      if (k.speed > 0) this.spread(e, dt);
      const ease = e.kind === 'dart' && e.timer < -0.65 ? 1 : approach(dt, 0.2);
      e.vx += (vx - e.vx) * ease;
      e.vz += (vz - e.vz) * ease;
      e.x += e.vx * dt;
      e.z += e.vz * dt;
      const rock = e.kind === 'warden' ? null : this.planet.rockAt(e.x, e.z, k.r * 0.7);
      if (rock) {
        const ox = wrap(e.x - rock.x), oz = wrap(e.z - rock.z), n = Math.hypot(ox, oz) || 1;
        e.x += (ox / n) * (rock.r + k.r * 0.7 - n);
        e.z += (oz / n) * (rock.r + k.r * 0.7 - n);
      }
      if (d < k.r * 0.8 + 1.2 && this.rolling <= 0) this.hurt();
    }
  }

  /** Keeps a crowd from becoming one dot. */
  private spread(e: Enemy, dt: number): void {
    const list = this.grid.get(this.key(e.x, e.z));
    if (!list || list.length < 2) return;
    const o = list[(e.id + Math.floor(this.time * 30)) % list.length]!;
    if (o === e) return;
    const dx = e.x - o.x, dz = e.z - o.z, n = Math.hypot(dx, dz) || 1;
    const room = KINDS[e.kind].r + KINDS[o.kind].r + 1;
    if (n < room) {
      e.x += (dx / n) * 26 * dt;
      e.z += (dz / n) * 26 * dt;
    }
  }

  private spit(e: Spot, a: number, speed: number): void {
    if (this.bullets.length >= MAX_BULLETS) return;
    this.bullets.push({ x: e.x, z: e.z, vx: Math.cos(a) * speed, vz: Math.sin(a) * speed, life: 5 });
    if (this.effects.length < 60) this.effects.push({ kind: 'spit', x: e.x, z: e.z, size: 1 });
  }

  private warden(e: Enemy, d: number, at: number, dt: number): void {
    if (d > 210) {
      e.hp = Math.min(e.max, e.hp + e.max * 0.06 * dt);
      return;
    }
    if (d > 150) return;
    const angry = 1 - e.hp / e.max;
    e.aim += dt * (0.7 + angry);
    if ((e.timer -= dt) > 0) return;
    const turn = Math.floor(e.age / 6) % 3;
    if (turn === 0) {
      e.timer = 0.17;
      const arms = angry > 0.5 ? 5 : 3;
      for (let i = 0; i < arms; i++) this.spit(e, e.aim + (i * 6.283) / arms, 30);
    } else if (turn === 1) {
      e.timer = 1.25 - angry * 0.4;
      const gap = at + this.rng.range(-0.9, 0.9);
      for (let i = 0; i < 40; i++) {
        const a = (i / 40) * 6.283;
        if (Math.abs(Math.atan2(Math.sin(a - gap), Math.cos(a - gap))) > 0.3) this.spit(e, a, 34);
      }
    } else {
      e.timer = 0.5;
      for (let i = -2; i <= 2; i++) this.spit(e, at + i * 0.16, 44);
    }
  }

  // ---- Your parts ----

  private useParts(dt: number): void {
    const { build } = this;
    const from: Spot[] = [this, ...this.ghosts];
    if ((this.gun -= dt) <= 0) {
      this.gun = 0.27;
      from.forEach((p, i) => {
        const t = this.nearest(p.x, p.z, 88);
        if (!t) return;
        const n = Math.hypot(t.x - p.x, t.z - p.z) || 1;
        // Lead the target a little.
        const ax = t.x + t.vx * (n / 150) - p.x, az = t.z + t.vz * (n / 150) - p.z, m = Math.hypot(ax, az) || 1;
        this.shots.push({ x: p.x, z: p.z, vx: (ax / m) * 150, vz: (az / m) * 150, damage: i ? 3 : 5, life: 0.75, leaps: build.ricochet, hit: [], kind: 'gun' });
        if (i === 0) this.effects.push({ kind: 'gun', x: p.x, z: p.z, size: 1 });
      });
    }
    if (build.ember > 0 && (this.fireIn -= dt) <= 0) {
      this.fireIn = 0.11;
      const life = 2 + build.ember;
      for (const p of from) this.fires.push({ x: p.x, z: p.z, r: 3 + build.ember, life, full: life });
    }
    if (build.undertow > 0 && (this.wellIn -= dt) <= 0) {
      this.wellIn = 5 - build.undertow;
      for (const p of from) this.wells.push({ x: p.x, z: p.z, r: 26 + 7 * build.undertow, life: 3, eaten: 0 });
    }
    if (build.arc > 0 && (this.arcIn -= dt) <= 0) {
      this.arcIn = 1;
      for (const p of from) this.lightning(p);
    }
    this.circle(dt);
    this.burnAndPull(dt);
    for (const m of this.meteors) {
      if ((m.in -= dt) > 0) continue;
      this.effects.push({ kind: 'meteor', x: m.x, z: m.z, size: 1 });
      this.blast(m.x, m.z, 15, 24, true);
      this.fires.push({ x: m.x, z: m.z, r: 7, life: 2.5, full: 2.5 });
    }
    this.meteors = this.meteors.filter((m) => m.in > 0);
    if (this.rolling > 0) {
      if (build.bowling > 0) this.bowl();
      if (build.thief > 0) this.steal();
    }
  }

  /** Lightning likes fire and ice: each one it touches buys another jump. */
  private lightning(p: Spot): void {
    let at = p, left = 2 + this.build.arc * 2;
    const done: number[] = [];
    for (let n = 0; n < 26 && left > 0; n++, left--) {
      const e = this.nearest(at.x, at.z, n === 0 ? 62 : 17, done);
      if (!e) return;
      done.push(e.id);
      this.effects.push({ kind: 'arc', x: at.x, z: at.z, size: 1, to: { x: e.x, z: e.z } });
      if (e.burn > 0 || e.frozen > 0) left++;
      this.strike(e, 7, false);
      at = e;
    }
  }

  private circle(dt: number): void {
    const n = this.build.moons * 2;
    const inWell = this.wells.some((w) => Math.hypot(w.x - this.x, w.z - this.z) < w.r);
    const reach = inWell ? 25 : 14;
    this.moons = Array.from({ length: n }, (_, i) => {
      const a = this.time * 3.4 + (i / n) * 6.283;
      const was = this.moons[i];
      const r = was ? lerp(was.r, reach, approach(dt, 0.25)) : reach;
      const m: Moon = { r, x: this.x + Math.cos(a) * r, z: this.z + Math.sin(a) * r, hot: Math.max(0, (was?.hot ?? 0) - dt) };
      // A moon that passes through fire carries it for a while.
      if (this.fires.some((f) => Math.hypot(f.x - m.x, f.z - m.z) < f.r + 1.5)) m.hot = 1.6;
      this.around(m.x, m.z, 2.2, (e) => {
        if (e.touch > 0 || e.friend > 0) return;
        e.touch = 0.25;
        if (m.hot > 0) e.burn = 3;
        this.strike(e, 10);
      });
      return m;
    });
  }

  private burnAndPull(dt: number): void {
    for (const f of this.fires) {
      f.life -= dt;
      this.around(f.x, f.z, f.r, (e) => { if (e.friend <= 0) e.burn = Math.max(e.burn, 2); });
    }
    this.fires = this.fires.filter((f) => f.life > 0).slice(-260);
    const { star } = this.build;
    for (const w of this.wells) {
      w.life -= dt;
      this.around(w.x, w.z, w.r, (e) => {
        if (e.kind === 'warden' || e.kind === 'crown' || e.friend > 0) return;
        const dx = w.x - e.x, dz = w.z - e.z, n = Math.hypot(dx, dz) || 1;
        const pull = Math.min(n, 48 * dt * (1.3 - (n / (w.r + 6)) * 0.7) * (e.elite ? 0.4 : 1));
        e.x += (dx / n) * pull;
        e.z += (dz / n) * pull;
        if (star > 0 && n < 5 && e.hp < 10 + star * 14) {
          e.hp = 0;
          w.eaten++;
        }
      });
      // Loot falls in too, which gathers it into one place for you.
      for (const s of this.drops) {
        const dx = w.x - s.x, dz = w.z - s.z, n = Math.hypot(dx, dz);
        if (n < w.r && n > 2) {
          s.x += (dx / n) * 24 * dt;
          s.z += (dz / n) * 24 * dt;
        }
      }
      if (w.life <= 0 && star > 0) this.blast(w.x, w.z, 15 + Math.min(22, w.eaten * 1.6), 14 + w.eaten * 7, false);
    }
    this.wells = this.wells.filter((w) => w.life > 0);
  }

  private bowl(): void {
    this.around(this.x, this.z, 4.5, (e) => {
      if (e.thrown > 0 || e.friend > 0 || e.kind === 'warden' || e.kind === 'crown') return;
      this.throwIt(e, this.roll.x * 1.1 + (e.x - this.x) * 0.08, this.roll.z * 1.1 + (e.z - this.z) * 0.08);
    });
  }

  private throwIt(e: Enemy, dx: number, dz: number): void {
    const n = Math.hypot(dx, dz) || 1, speed = 100 + this.build.bowling * 25;
    e.vx = (dx / n) * speed;
    e.vz = (dz / n) * speed;
    e.thrown = 0.45 + this.build.bowling * 0.12;
    this.strike(e, 5 + this.build.bowling * 5);
  }

  /** Something you sent flying knocks others flying too. */
  private topple(e: Enemy): void {
    this.around(e.x, e.z, KINDS[e.kind].r + 1.2, (o) => {
      if (o === e || o.thrown > 0 || o.friend > 0) return;
      if (e.burn > 0) o.burn = 3;
      if (o.kind === 'warden' || o.kind === 'crown') {
        e.thrown = 0;
        this.strike(o, 30);
      } else this.throwIt(o, o.x - e.x + e.vx * 0.05, o.z - e.z + e.vz * 0.05);
    });
  }

  private steal(): void {
    const reach = 7 + this.build.thief * 5;
    this.bullets = this.bullets.filter((b) => {
      if (Math.hypot(b.x - this.x, b.z - this.z) > reach) return true;
      const t = this.nearest(b.x, b.z, 110);
      const a = t ? Math.atan2(t.z - b.z, t.x - b.x) : Math.atan2(-b.vz, -b.vx);
      this.shots.push({ x: b.x, z: b.z, vx: Math.cos(a) * 120, vz: Math.sin(a) * 120, damage: 14, life: 1.1, leaps: this.build.ricochet, hit: [], kind: 'stolen' });
      this.effects.push({ kind: 'steal', x: b.x, z: b.z, size: 1 });
      return false;
    });
  }

  private befriend(e: Enemy, dt: number): void {
    const t = this.nearest(e.x, e.z, 70, [e.id]);
    const to = t ?? this;
    const dx = to.x - e.x, dz = to.z - e.z, n = Math.hypot(dx, dz) || 1;
    const speed = t || n > 14 ? 62 : 0;
    e.vx = lerp(e.vx, (dx / n) * speed, approach(dt, 0.12));
    e.vz = lerp(e.vz, (dz / n) * speed, approach(dt, 0.12));
    e.x += e.vx * dt;
    e.z += e.vz * dt;
    if (t && e.touch <= 0 && n < KINDS[e.kind].r + KINDS[t.kind].r + 1) {
      e.touch = 0.3;
      if (e.burn > 0) t.burn = 3;
      this.strike(t, 16);
    }
  }

  private moveShots(dt: number): void {
    const { build } = this;
    for (const s of this.shots) {
      s.life -= dt;
      if (s.kind === 'heart' || s.kind === 'stolen') {
        const t = this.nearest(s.x, s.z, 70, s.hit);
        if (t) {
          const n = Math.hypot(t.x - s.x, t.z - s.z) || 1, v = Math.hypot(s.vx, s.vz), k = approach(dt, 0.09);
          s.vx += (((t.x - s.x) / n) * v - s.vx) * k;
          s.vz += (((t.z - s.z) / n) * v - s.vz) * k;
        }
      }
      s.x += s.vx * dt;
      s.z += s.vz * dt;
      let struck: Enemy | null = null;
      this.around(s.x, s.z, 1.7, (e) => { if (!struck && e.friend <= 0 && !s.hit.includes(e.id)) struck = e; });
      const e = struck as Enemy | null;
      if (e) {
        this.strike(e, s.damage);
        // A shot that flies through fire sets things alight.
        if (this.fires.length > 0 && this.fires.some((f) => Math.hypot(f.x - e.x, f.z - e.z) < f.r + 3)) e.burn = 3;
        if (build.frost > 0 && e.kind !== 'warden' && (e.chill += 1) >= 5 - build.frost) {
          e.frozen = 2.6;
          e.chill = 0;
        }
        s.hit.push(e.id);
        const next = s.leaps > 0 ? this.nearest(e.x, e.z, 48, s.hit) : null;
        if (next) {
          const n = Math.hypot(next.x - s.x, next.z - s.z) || 1, v = Math.max(130, Math.hypot(s.vx, s.vz));
          s.leaps--;
          s.vx = ((next.x - s.x) / n) * v;
          s.vz = ((next.z - s.z) / n) * v;
          s.life = 0.5;
        } else s.life = 0;
      } else if (this.planet.rockAt(s.x, s.z, 0)) s.life = 0;
    }
    this.shots = this.shots.filter((s) => s.life > 0).slice(-420);
  }

  private moveBullets(dt: number): void {
    for (const b of this.bullets) {
      b.life -= dt;
      b.x += b.vx * dt;
      b.z += b.vz * dt;
      if (Math.hypot(b.x - this.x, b.z - this.z) < 1.9 && this.safe <= 0) {
        b.life = 0;
        this.hurt();
      }
    }
    this.bullets = this.bullets.filter((b) => b.life > 0 && !this.planet.rockAt(b.x, b.z, 0));
  }

  // ---- Loot ----

  private drop(kind: Shard['kind'], at: Spot, scatter: number, value = 1): void {
    this.drops.push({ x: at.x + this.rng.range(-1, 1) * scatter, z: at.z + this.rng.range(-1, 1) * scatter, value, age: 0, kind });
  }

  private pickUp(dt: number): void {
    for (const s of this.drops) {
      s.age += dt;
      const dx = this.x - s.x, dz = this.z - s.z, d = Math.hypot(dx, dz);
      if (d < 21 && s.age > 0.25) {
        const k = Math.min(1, dt * (5 + (21 - d) * 0.8));
        s.x += dx * k;
        s.z += dz * k;
      }
      if (d > 3) {
        if (d > 330 && s.kind === 'shard') s.age = Infinity;
        continue;
      }
      s.age = Infinity;
      this.effects.push({ kind: s.kind === 'ore' ? 'ore' : 'collect', x: s.x, z: s.z, size: 1 });
      if (s.kind === 'ore') this.loot++;
      else if (s.kind === 'repair') this.hull = Math.min(HULL, this.hull + 1);
      else {
        this.shards += s.value;
        for (let i = 0; i < this.build.hearts; i++) {
          const a = this.rng.range(0, 6.28);
          this.shots.push({ x: this.x, z: this.z, vx: Math.cos(a) * 85, vz: Math.sin(a) * 85, damage: 8, life: 1.6, leaps: this.build.ricochet, hit: [], kind: 'heart' });
        }
        if (this.shards >= this.needed) {
          this.shards -= this.needed;
          this.level++;
          this.owed++;
          this.effects.push({ kind: 'level', x: this.x, z: this.z, size: 1 });
        }
      }
    }
    this.drops = this.drops.filter((s) => s.age !== Infinity).slice(-420);
    this.planet.ore.forEach((o, i) => {
      if (this.taken.has(i) || Math.abs(wrap(o.x - this.x)) > 9 || Math.abs(wrap(o.z - this.z)) > 9) return;
      this.taken.add(i);
      this.drops.push({ ...nearestCopy(o, this), value: 1, age: 1, kind: 'ore' });
    });
  }

  hasOre(i: number): boolean { return !this.taken.has(i); }

  /** Fixed and random places that react when you come near. */
  private places(): void {
    if (!this.wardenDown && !this.enemies.some((e) => e.kind === 'warden') && between(this, LAIR) < 230) {
      const at = nearestCopy(LAIR, this);
      if (this.add('warden', at.x, at.z)) {
        this.effects.push({ kind: 'wake', ...at, size: 1 });
        this.notes.push({ title: 'The Warden', detail: 'It never leaves this place' });
      }
    }
    for (const c of this.chests) {
      if (c.open || between(this, c) > 7) continue;
      c.open = true;
      this.owed++;
      const at = nearestCopy(c, this);
      this.effects.push({ kind: 'chest', ...at, size: 1 });
      for (let i = 0; i < (c.hollow ? 12 : 7); i++) this.drop('ore', at, 9);
      if (c.hollow && !this.career.echo) {
        this.career.echo = true;
        this.build.echo++;
        this.notes.push({ title: 'Echo found', detail: 'It can turn up in any run now' });
      } else {
        this.notes.push({ title: 'Treasure', detail: 'It was not unguarded' });
        for (let i = 0; i < 7; i++) this.add('dart', at.x + Math.cos(i * 0.9) * 48, at.z + Math.sin(i * 0.9) * 48);
      }
    }
    const away = this.fromHome;
    if (away > 320) this.left = true;
    if (this.left && away < 32) this.finish('home');
  }
}
