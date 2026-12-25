import { LANE_X, LANE_Y, ROW_DEPTH, shapeHit, SHIP_HALF, type Slot } from './course';
import type { Game } from './game';
import { clamp, easeOut } from './maths';
import { Rng, subSeed } from './rng';
import {
  ALL, completes, FUSIONS, GUNS, hasFusion, HULL, makeOffers, noLevels, OFFERS,
  type FusionId, type Levels, type OfferId,
} from './upgrades';

// Everything in a fight is placed relative to the ship: d is metres ahead.

export type EnemyKind = 'swarm' | 'shooter' | 'armoured' | 'pod' | 'core';

export interface Enemy {
  id: number;
  kind: EnemyKind;
  d: number;
  x: number;
  y: number;
  hp: number;
  maxHp: number;
  age: number;
  /** Seconds left of the white "I've been hit" flash. */
  flash: number;
  /** Seconds until it shoots. Below WARN it glows as a warning. */
  charge: number;
  /** The boss core takes no damage while shut. */
  shut: boolean;
  leaving: number;
  homeX: number;
  homeY: number;
  phase: number;
  moveIn: number;
}

export interface Shot {
  d: number;
  x: number;
  y: number;
  vx: number;
  damage: number;
  speed: number;
  kind: 'gun' | 'drone' | 'rocket';
  target: Enemy | null;
  hit: number[];
}

export interface Bullet {
  d: number;
  x: number;
  y: number;
  vd: number;
  vx: number;
  vy: number;
}

export interface Pickup {
  d: number;
  x: number;
  y: number;
  /** Shards laid out on the track pass at flying speed. Dropped ones drift. */
  fixed: boolean;
}

/** A boss beam that fills one or more tracks. Harmless until `warn` runs out. */
export interface Beam {
  axis: 'x' | 'y';
  lanes: readonly number[];
  warn: number;
  live: number;
}

export interface Gate {
  s: number;
  offers: readonly OfferId[];
  fusions: readonly (FusionId | null)[];
}

export interface Boss {
  age: number;
  d: number;
  x: number;
  y: number;
  targetX: number;
  nextAttack: number;
  nextMove: number;
  lastAttack: number;
  number: number;
  dying: number;
}

export interface Effect {
  kind: 'boom' | 'spark' | 'smash' | 'hurt' | 'collect' | 'clang';
  d: number;
  x: number;
  y: number;
  size: number;
}

export interface Note {
  title: string;
  detail: string;
}

export const SHOT_RANGE = 175;
export const WARN_SECONDS = 0.55;
export const BEAM_WARN = 1.15;
const BEAM_LIVE = 0.65;
const GUN_RATE = 6;
const GUN_SPEED = 210;
const AIM_WIDTH = 1.8;
const AIM_DISTANCE = 45;
const BULLET_SPEED = 38;
const BULLET_HALF = 0.4;
/** How close a shot must pass to knock out an enemy's. */
const BLOCK_WIDTH = 0.85;
/** Only this far out, so it takes lining up and not just standing still. */
const BLOCK_FROM = 14;
const HOLD_DISTANCE = 42;
const BOSS_DISTANCE = 56;
export const GATE_SECONDS = 4;

const SIZE: Record<EnemyKind, { x: number; y: number; z: number }> = {
  swarm: { x: 1.1, y: 1, z: 1.4 },
  shooter: { x: 1.6, y: 1.2, z: 1.6 },
  armoured: { x: 2, y: 2.2, z: 2 },
  pod: { x: 1.9, y: 4.6, z: 2.5 },
  core: { x: 2.2, y: 2.6, z: 2.5 },
};
const HP: Record<EnemyKind, number> = { swarm: 2, shooter: 7, armoured: 20, pod: 95, core: 235 };
const SHARDS: Record<EnemyKind, number> = { swarm: 2, shooter: 5, armoured: 9, pod: 6, core: 0 };

const LANES = [-1, 0, 1] as const;

export class Combat {
  levels: Levels = noLevels();
  enemies: Enemy[] = [];
  shots: Shot[] = [];
  bullets: Bullet[] = [];
  pickups: Pickup[] = [];
  beams: Beam[] = [];
  gate: Gate | null = null;
  boss: Boss | null = null;
  kills = 0;
  bossesBeaten = 0;
  upgradesTaken = 0;
  shards = 0;
  /** Upgrades earned but not yet offered. */
  owed = 0;
  /** Seconds of extra boost earned from kills. */
  boostTime = 0;
  ramCooldown = 0;
  /** One-off happenings for the drawing code to show, then empty. */
  effects: Effect[] = [];
  notes: Note[] = [];

  private readonly rng: Rng;
  private nextId = 1;
  private gunTimer = 0;
  private rocketTimer = 1;
  private droneTimer = 0;
  private boostKills = 0;
  private waveIndex = 0;
  private slotIndex = 0;
  private earned = 0;

  /** With `active` false there are no enemies or upgrades, only the track. */
  constructor(seed: number, readonly active: boolean) {
    this.rng = new Rng(subSeed(seed, 77));
  }

  /** Shards needed for the next upgrade. */
  get shardsNeeded(): number {
    return 20 + this.earned * 4;
  }

  fused(id: FusionId): boolean {
    return hasFusion(this.levels, id);
  }

  /** Where drones sit, relative to the ship. */
  dronePlaces(time: number): { x: number; y: number }[] {
    return Array.from({ length: this.levels.drone }, (_, i) => {
      const a = time * 1.6 + (i * Math.PI * 2) / this.levels.drone;
      return { x: Math.cos(a) * 2.4, y: 0.7 + Math.sin(a) * 1.1 };
    });
  }

  /** Clears immediate danger, for resuming after a pause. */
  calm(): void {
    this.bullets = [];
    this.beams = [];
    for (const e of this.enemies) if (e.d < 60 && e.kind === 'swarm') e.leaving ||= 0.01;
    if (this.boss) this.boss.nextAttack = Math.max(this.boss.nextAttack, 1.2);
  }

  step(dt: number, game: Game): void {
    if (!this.active) return;
    this.boostTime = Math.max(0, this.boostTime - dt);
    this.ramCooldown = Math.max(0, this.ramCooldown - dt);
    this.followCourse(game);
    this.passGate(game);
    this.fire(dt, game);
    this.moveShots(dt, game);
    this.moveEnemies(dt, game);
    if (this.boss) this.runBoss(this.boss, dt, game);
    this.moveBullets(dt, game);
    this.runBeams(dt, game);
    this.movePickups(dt, game);
    if (this.effects.length > 80) this.effects.splice(0, this.effects.length - 80);
  }

  /**
   * The ship touched something solid. Returns true if it is smashed instead of
   * hurting: Ram breaks one breakable thing, Battering ram breaks anything
   * for as long as a boost lasts.
   */
  smash(game: Game, breakable: boolean): boolean {
    if (this.fused('battering') && game.boost > 0.4) return true;
    if (!breakable || this.levels.ram === 0 || this.ramCooldown > 0) return false;
    this.ramCooldown = [7, 5, 3.5][this.levels.ram - 1]!;
    return true;
  }

  // ---- What the course brings ----

  private followCourse(game: Game): void {
    const { course } = game;
    if (game.forkAhead) for (const e of this.enemies) e.leaving ||= 0.01;

    const waves = course.waves;
    while (this.waveIndex < waves.length && waves[this.waveIndex]! <= game.s) {
      // A test can skip ahead. Waves far behind are not brought back.
      if (game.s - waves[this.waveIndex]! < 60) this.spawnWave(this.waveIndex, game);
      this.waveIndex++;
    }

    const lead = game.course.speedAt(game.s) * course.boostAmount * GATE_SECONDS;
    while (this.slotIndex < course.slots.length && course.slots[this.slotIndex]!.s - lead <= game.s) {
      const slot = course.slots[this.slotIndex]!;
      if (slot.route !== 0 && game.route === 0 && game.s < course.fork.start) break;
      this.slotIndex++;
      if (slot.s <= game.s || (slot.route !== 0 && slot.route !== game.route)) continue;
      this.openSlot(slot, game);
    }

    if (course.bossAt !== null && game.s >= course.bossAt && !this.boss) this.startBoss();
  }

  private openSlot(slot: Slot, game: Game): void {
    this.layShards(slot, game);
    if (!slot.forced && this.owed === 0) return;
    if (this.owed > 0) this.owed--;
    const pool = slot.route === -1 ? GUNS : slot.route === 1 ? HULL : ALL;
    const offers = makeOffers(this.rng, this.levels, pool, game.shields < game.maxShields, this.upgradesTaken);
    this.gate = { s: slot.s, offers, fusions: offers.map((id) => completes(this.levels, id)) };
  }

  /** A flowing line of shards that leads the thumb across the tracks. */
  private layShards(slot: Slot, game: Game): void {
    const v = game.course.speedAt(slot.s);
    const from = this.rng.range(-1, 1);
    const swing = this.rng.next() < 0.5 ? -1 : 1;
    const height = this.rng.range(-0.8, 0.8);
    for (let i = 0; i < 6; i++) {
      const t = i / 5;
      this.pickups.push({
        d: slot.s - v * (2.1 - 1.5 * t) - game.s,
        x: clamp(from + swing * Math.sin(t * Math.PI) * 1.4, -1, 1) * LANE_X,
        y: height * Math.cos(t * Math.PI) * LANE_Y,
        fixed: true,
      });
    }
  }

  private passGate(game: Game): void {
    const gate = this.gate;
    if (!gate || game.s < gate.s) return;
    this.gate = null;
    this.take(gate.offers[game.column + 1]!, game);
  }

  take(id: OfferId, game: Game): void {
    this.upgradesTaken++;
    this.effects.push({ kind: 'collect', d: 0, x: game.x, y: game.y, size: 3 });
    if (id === 'repair') {
      game.shields = Math.min(game.maxShields, game.shields + 1);
      this.notes.push({ title: 'Repair', detail: 'One shield back' });
      return;
    }
    const fusion = completes(this.levels, id);
    this.levels[id]++;
    if (fusion) this.notes.push({ title: FUSIONS[fusion].name, detail: FUSIONS[fusion].effect });
    else this.notes.push({ title: `${OFFERS[id].name} ${this.levels[id]}`, detail: OFFERS[id].effect });
  }

  // ---- Enemies ----

  /** Enemies toughen steadily, a little behind a healthy build. */
  toughness(game: Game): number {
    return 1 + game.time / 38;
  }

  private add(kind: EnemyKind, game: Game, at: Partial<Enemy>): Enemy {
    const hp = HP[kind] * (kind === 'pod' || kind === 'core' ? 1 + this.bossesBeaten * 0.9 : this.toughness(game));
    const e: Enemy = {
      id: this.nextId++, kind, d: 190, x: 0, y: 0, hp, maxHp: hp, age: 0, flash: 0, charge: 99,
      shut: false, leaving: 0, homeX: 0, homeY: 0, phase: 0, moveIn: 0, ...at,
    };
    this.enemies.push(e);
    return e;
  }

  private spawnWave(index: number, game: Game): void {
    const r = this.rng;
    // The first waves teach one enemy at a time.
    if (index === 0) return this.spawnSwarm(game, 7);
    if (index === 1) {
      this.spawnShooters(game, 1);
      return this.spawnSwarm(game, 5);
    }
    if (index === 2) {
      this.spawnArmoured(game);
      return this.spawnSwarm(game, 4);
    }
    const hard = Math.min(5, Math.floor(game.time / 38));
    const roll = r.next();
    if (roll < 0.34) {
      this.spawnSwarm(game, 7 + hard * 2);
      this.spawnShooters(game, 1 + Math.floor(hard / 2));
    } else if (roll < 0.67) {
      this.spawnShooters(game, 2 + Math.floor(hard / 2));
      this.spawnSwarm(game, 4 + hard);
    } else {
      this.spawnArmoured(game);
      this.spawnShooters(game, 1 + Math.floor(hard / 3));
      this.spawnSwarm(game, 4 + hard);
    }
  }

  /** A ribbon of small ships that must be shot or dodged. */
  private spawnSwarm(game: Game, count: number): void {
    const r = this.rng;
    const style = Math.floor(r.next() * 3);
    const start = r.pick(LANES);
    const way = r.next() < 0.5 ? -1 : 1;
    const y = r.pick(LANES);
    for (let i = 0; i < count; i++) {
      // Three shapes: a snake across the tracks, a column, or a pair of lines.
      const lane = style === 0 ? Math.sin((i / 2.2) * way + start) : style === 1 ? start : i % 2 === 0 ? -1 : 1;
      const homeY = style === 1 ? ((i % 3) - 1) * LANE_Y * 0.8 : y * LANE_Y * 0.8;
      this.add('swarm', game, { d: 175 + i * (style === 2 ? 6 : 9), homeX: lane * LANE_X, homeY, phase: i * 0.5 });
    }
  }

  private spawnShooters(game: Game, count: number): void {
    const lanes = [...LANES].sort(() => this.rng.next() - 0.5);
    for (let i = 0; i < count; i++) {
      this.add('shooter', game, {
        d: 210, x: lanes[i % 3]! * 14, y: 12, homeX: lanes[i % 3]! * LANE_X,
        homeY: this.rng.pick(LANES) * LANE_Y * 0.7, charge: 1.9 + i * 0.7, moveIn: 2.6 + i * 0.5,
      });
    }
  }

  private spawnArmoured(game: Game): void {
    const lane = this.rng.pick(LANES);
    this.add('armoured', game, { d: 220, homeX: lane * LANE_X, x: lane * LANE_X, y: 16, charge: 3 });
  }

  private moveEnemies(dt: number, game: Game): void {
    for (const e of this.enemies) {
      e.age += dt;
      e.flash = Math.max(0, e.flash - dt);
      if (e.kind === 'pod' || e.kind === 'core') continue;
      if (e.leaving > 0) {
        e.leaving += dt;
        e.y += 60 * e.leaving * dt;
        e.x += Math.sign(e.x || 1) * 40 * e.leaving * dt;
        continue;
      }
      if (e.kind === 'swarm') this.moveSwarm(e, dt, game);
      else if (e.kind === 'shooter') this.moveShooter(e, dt, game);
      else this.moveArmoured(e, dt, game);
    }
    this.enemies = this.enemies.filter((e) => e.hp > 0 && e.d > -14 && e.leaving < 1.1);
  }

  private moveSwarm(e: Enemy, dt: number, game: Game): void {
    e.d -= 38 * dt;
    e.x = e.homeX + Math.sin(e.age * 2 + e.phase) * 0.9;
    e.y = e.homeY + Math.cos(e.age * 1.7 + e.phase) * 0.7;
    const half = SIZE.swarm;
    if (Math.abs(e.d) < half.z + SHIP_HALF.z && Math.abs(e.x - game.x) < half.x + SHIP_HALF.x * 0.8 &&
        Math.abs(e.y - game.y) < half.y + SHIP_HALF.y) {
      if (game.invulnerable <= 0 && !this.smash(game, true)) game.hurt('swarm');
      this.damage(e, 1e9, game);
    }
  }

  private approachHome(e: Enemy, dt: number, hold: number): void {
    e.d += (hold - e.d) * (1 - Math.exp(-dt * 2.6));
    e.x += (e.homeX - e.x) * (1 - Math.exp(-dt * 3.2));
    e.y += (e.homeY - e.y) * (1 - Math.exp(-dt * 3.2));
  }

  private moveShooter(e: Enemy, dt: number, game: Game): void {
    this.approachHome(e, dt, HOLD_DISTANCE);
    if (e.age > 22) e.leaving = 0.01;
    if ((e.moveIn -= dt) <= 0) {
      e.moveIn = 2.2;
      const lanes = LANES.filter((l) => l * LANE_X !== e.homeX);
      e.homeX = this.rng.pick(lanes) * LANE_X;
      e.homeY = this.rng.pick(LANES) * LANE_Y * 0.7;
    }
    if ((e.charge -= dt) <= 0) {
      // Left alone, it gets bolder. Ignoring it is not a plan.
      e.charge = Math.max(1.1, 2.3 - e.age * 0.08);
      this.shootAt(e, game.x, game.y);
    }
  }

  private moveArmoured(e: Enemy, dt: number, game: Game): void {
    this.approachHome(e, dt, HOLD_DISTANCE + 8 - e.age * 0.8);
    // Slowly lines itself up with you, so standing still is a bad idea.
    e.homeX += clamp(game.x - e.homeX, -1.6 * dt, 1.6 * dt);
    if (e.age > 20) e.leaving = 0.01;
    if ((e.charge -= dt) <= 0) {
      e.charge = 2.8;
      // Three shots fill its track from top to bottom, so change track.
      for (const lane of LANES) this.shootAt(e, e.x, lane * LANE_Y);
    }
  }

  /** Aimed where you are now, not where you'll be, so moving always works. */
  private shootAt(e: { d: number; x: number; y: number }, x: number, y: number): void {
    const time = e.d / BULLET_SPEED;
    this.bullets.push({ d: e.d, x: e.x, y: e.y, vd: -BULLET_SPEED, vx: (x - e.x) / time, vy: (y - e.y) / time });
  }

  private damage(e: Enemy, amount: number, game: Game): void {
    if (e.shut) {
      this.effects.push({ kind: 'clang', d: e.d, x: e.x, y: e.y, size: 1 });
      return;
    }
    if (e.hp <= 0) return;
    e.hp -= amount;
    e.flash = 0.07;
    if (e.hp > 0) return;
    this.kills++;
    this.effects.push({ kind: 'boom', d: e.d, x: e.x, y: e.y, size: { swarm: 1, shooter: 1.6, armoured: 2.6, pod: 3.4, core: 5 }[e.kind] });
    for (let i = 0; i < SHARDS[e.kind]; i++) {
      this.pickups.push({
        d: e.d + i * 2.2, x: clamp(e.x + this.rng.range(-1.2, 1.2), -LANE_X, LANE_X),
        y: clamp(e.y + this.rng.range(-1, 1), -LANE_Y, LANE_Y), fixed: false,
      });
    }
    if (this.levels.boost > 0 && ++this.boostKills >= [10, 8, 6][this.levels.boost - 1]!) {
      this.boostKills = 0;
      this.boostTime = 2.5 + this.levels.boost * 0.5;
    }
    if (e.kind === 'core' && this.boss) this.beatBoss(this.boss, game);
  }

  // ---- Your weapons ----

  private nearest(aimX: number, width: number, from: number): Enemy | null {
    let best: Enemy | null = null;
    for (const e of this.enemies) {
      if (e.hp <= 0 || e.shut || e.leaving > 0 || e.d < from + 3 || e.d > SHOT_RANGE) continue;
      if (Math.abs(e.x - aimX) < width && (!best || e.d < best.d)) best = e;
    }
    return best;
  }

  private shoot(game: Game, aimX: number, damage: number): void {
    this.shots.push({
      d: 2.5, x: game.x, y: game.y, vx: ((aimX - game.x) * GUN_SPEED) / AIM_DISTANCE, damage,
      speed: GUN_SPEED, kind: 'gun', target: this.nearest(aimX, AIM_WIDTH, 0), hit: [],
    });
  }

  private rocket(x: number, y: number): void {
    const target = this.nearest(x, 99, 0);
    if (!target) return;
    this.shots.push({ d: 1, x, y, vx: 0, damage: 4, speed: 115, kind: 'rocket', target, hit: [] });
  }

  private fire(dt: number, game: Game): void {
    const { levels } = this;
    const hurry = 1 + 0.4 * levels.rapid + (levels.boost > 0 && game.boost > 0.4 ? 0.35 : 0);
    this.gunTimer -= dt * hurry;
    if (this.gunTimer <= 0) {
      this.gunTimer += 1 / GUN_RATE;
      this.shoot(game, game.x, 1);
      const side = levels.spread === 3 ? 0.9 : 0.6;
      if (levels.spread >= 1) for (const k of [-1, 1]) this.shoot(game, game.x + k * LANE_X, side);
      if (levels.spread >= 2) for (const k of [-2, 2]) this.shoot(game, game.x + k * LANE_X, side);
    }
    if (levels.seeker > 0 && (this.rocketTimer -= dt) <= 0) {
      this.rocketTimer = 1.3;
      for (let i = 0; i < levels.seeker; i++) this.rocket(game.x + (i - 1) * 0.8, game.y - 0.4);
    }
    if (levels.drone > 0 && (this.droneTimer -= dt) <= 0) {
      this.droneTimer = 0.42;
      const volley = this.fused('hunters') && Math.floor(game.time / 0.42) % 4 === 0;
      for (const p of this.dronePlaces(game.time)) {
        const x = game.x + p.x;
        const y = game.y + p.y;
        const target = this.nearest(x, 99, 0);
        if (!target) continue;
        this.shots.push({ d: 0.5, x, y, vx: 0, damage: 0.9, speed: 180, kind: 'drone', target, hit: [] });
        if (volley) this.rocket(x, y);
      }
    }
  }

  private moveShots(dt: number, game: Game): void {
    const pierce = this.fused('storm');
    const rows = game.rowsAhead(game.s + SHOT_RANGE);
    for (const shot of this.shots) {
      const before = shot.d;
      shot.d += shot.speed * dt;
      const t = shot.target;
      if (t && t.hp > 0 && t.d > shot.d && t.leaving === 0) {
        // Shots bend gently onto their target, so lining up is enough.
        const time = Math.max(dt, (t.d - shot.d) / shot.speed);
        shot.x += ((t.x - shot.x) / time) * dt;
        shot.y += ((t.y - shot.y) / time) * dt;
      } else shot.x += shot.vx * dt;

      for (const e of this.enemies) {
        const half = SIZE[e.kind];
        if (e.hp <= 0 || shot.hit.includes(e.id) || e.d < before - half.z || e.d > shot.d + half.z) continue;
        if (Math.abs(e.x - shot.x) > half.x + 0.25 || Math.abs(e.y - shot.y) > half.y + 0.25) continue;
        this.damage(e, shot.damage, game);
        this.effects.push({ kind: 'spark', d: e.d - half.z, x: shot.x, y: shot.y, size: 0.5 });
        if (pierce && shot.kind === 'gun' && !e.shut) {
          shot.hit.push(e.id);
          shot.target = null;
          shot.vx = 0;
        } else {
          shot.d = Infinity;
          break;
        }
      }
      if (shot.d === Infinity) continue;
      // Your shots knock out theirs. Facing an enemy is also your best defence.
      const b = shot.kind === 'rocket' ? undefined : this.bullets.find((q) =>
        q.d > BLOCK_FROM && q.d > before - 1.5 && q.d < shot.d + 1.5 && Math.abs(q.x - shot.x) < BLOCK_WIDTH && Math.abs(q.y - shot.y) < BLOCK_WIDTH);
      if (b) {
        this.effects.push({ kind: 'spark', d: b.d, x: b.x, y: b.y, size: 0.9 });
        b.d = -99;
        shot.d = Infinity;
        continue;
      }
      // Rockets fly around walls. Everything else hits them.
      if (shot.kind === 'rocket') continue;
      for (const row of rows) {
        const at = row.s - game.s;
        if (at + ROW_DEPTH / 2 < before || at - ROW_DEPTH / 2 > shot.d) continue;
        const h = shapeHit(row, shot.x, shot.y, 0.1, 0.1);
        if (!h) continue;
        this.effects.push({ kind: 'spark', d: at - ROW_DEPTH / 2, x: shot.x, y: shot.y, size: 0.4 });
        if (Number.isFinite(h.hp)) {
          h.hp -= shot.damage;
          h.flash = 0.07;
          if (h.hp <= 0) this.breakShape(h, at, true);
        }
        shot.d = Infinity;
        break;
      }
    }
    this.shots = this.shots.filter((s) => s.d < SHOT_RANGE);
    for (const row of rows) for (const h of row.shapes) h.flash = Math.max(0, h.flash - dt);
  }

  breakShape(h: { c0: number; c1: number; r0: number; r1: number; hp: number }, d: number, reward: boolean): void {
    h.hp = 0;
    const x = ((h.c0 + h.c1) / 2) * LANE_X;
    const y = ((h.r0 + h.r1) / 2) * LANE_Y;
    this.effects.push({ kind: 'smash', d, x, y, size: 2 });
    if (reward) for (const k of [-1, 1]) this.pickups.push({ d, x: x + k * 0.6, y, fixed: false });
  }

  // ---- Danger ----

  private moveBullets(dt: number, game: Game): void {
    for (const b of this.bullets) {
      const before = b.d;
      b.d += b.vd * dt;
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      if (before < -SHIP_HALF.z || b.d > SHIP_HALF.z) continue;
      if (Math.abs(b.x - game.x) < BULLET_HALF + SHIP_HALF.x * 0.75 && Math.abs(b.y - game.y) < BULLET_HALF + SHIP_HALF.y) {
        b.d = -99;
        game.hurt('shot');
      }
    }
    this.bullets = this.bullets.filter((b) => b.d > -12);
  }

  private runBeams(dt: number, game: Game): void {
    for (const b of this.beams) {
      if (b.warn > 0) {
        b.warn -= dt;
        continue;
      }
      b.live -= dt;
      const at = b.axis === 'x' ? game.x / LANE_X : game.y / LANE_Y;
      if (b.lanes.some((l) => Math.abs(at - l) < 0.5)) game.hurt('beam');
    }
    this.beams = this.beams.filter((b) => b.live > 0);
  }

  private movePickups(dt: number, game: Game): void {
    for (const p of this.pickups) {
      p.d -= (p.fixed ? game.speed : 40) * dt;
      const dx = game.x - p.x;
      const dy = game.y - p.y;
      const away = Math.hypot(dx, dy);
      if (p.d < 22 && p.d > -2 && away < 3.4) {
        const pull = Math.min(1, dt * 11);
        p.x += dx * pull;
        p.y += dy * pull;
      }
      if (p.d < 2 && p.d > -4 && away < 2.1) {
        p.d = -99;
        this.effects.push({ kind: 'collect', d: 0, x: p.x, y: p.y, size: 0.6 });
        if (++this.shards >= this.shardsNeeded) {
          this.shards = 0;
          this.earned++;
          this.owed++;
          // Fighting well keeps you alive, so hiding is never the best plan.
          game.shields = Math.min(game.maxShields, game.shields + 1);
        }
      }
    }
    this.pickups = this.pickups.filter((p) => p.d > -10);
  }

  // ---- Boss ----

  private startBoss(): void {
    this.boss = {
      age: 0, d: 330, x: 0, y: 0, targetX: 0, nextAttack: 3.4, nextMove: 3, lastAttack: -1,
      number: this.bossesBeaten + 1, dying: 0,
    };
    for (const e of this.enemies) e.leaving ||= 0.01;
    this.notes.push({ title: 'The Warden', detail: 'Break both arms, then the core' });
  }

  private runBoss(b: Boss, dt: number, game: Game): void {
    b.age += dt;
    if (b.dying > 0) {
      b.dying -= dt;
      if (Math.floor(b.dying * 8) !== Math.floor((b.dying + dt) * 8)) {
        this.effects.push({ kind: 'boom', d: b.d, x: b.x + this.rng.range(-6, 6), y: b.y + this.rng.range(-5, 5), size: 3 });
      }
      b.d += 14 * dt;
      b.y -= 6 * dt;
      if (b.dying <= 0) this.boss = null;
      return;
    }
    b.d = 330 + (BOSS_DISTANCE - 330) * easeOut(b.age / 2.6);
    if (b.age < 2.6) return;

    let parts = this.enemies.filter((e) => e.kind === 'pod' || e.kind === 'core');
    if (parts.length === 0) {
      for (const lane of [-1, 1]) this.add('pod', game, { homeX: lane * LANE_X, phase: lane });
      this.add('core', game, { shut: true });
      parts = this.enemies.filter((e) => e.kind === 'pod' || e.kind === 'core');
    }
    const armed = parts.some((e) => e.kind === 'pod');
    if (!armed && (b.nextMove -= dt) <= 0) {
      // With both arms gone it dodges, so you have to follow the core.
      b.nextMove = 2.4;
      b.targetX = this.rng.pick(LANES.filter((l) => l * LANE_X !== b.targetX)) * LANE_X;
    }
    b.x += clamp(b.targetX - b.x, -7 * dt, 7 * dt);
    b.y = Math.sin(b.age * 0.9) * 0.6;
    for (const e of parts) {
      e.d = b.d - 3;
      e.x = b.x + e.homeX;
      e.y = b.y;
      if (e.kind === 'core' && e.shut && !armed) {
        e.shut = false;
        this.notes.push({ title: 'Core open', detail: 'Follow it and keep firing' });
      }
    }
    if ((b.nextAttack -= dt) <= 0) this.bossAttack(b, game, armed);
  }

  private bossAttack(b: Boss, game: Game, armed: boolean): void {
    const r = this.rng;
    // Long fights speed up, so waiting is never the best plan.
    b.nextAttack = Math.max(1.7, (armed ? 2.7 : 2.3) - b.age / 90);
    let pick = Math.floor(r.next() * 4);
    if (pick === b.lastAttack) pick = (pick + 1) % 4;
    b.lastAttack = pick;
    const beam = (axis: 'x' | 'y', lanes: number[]): void => {
      this.beams.push({ axis, lanes, warn: BEAM_WARN, live: BEAM_LIVE });
    };
    if (pick === 0) {
      // Two tracks, leaving one safe. It always covers where you are.
      const safe = r.pick(LANES.filter((l) => l !== game.column));
      beam('x', LANES.filter((l) => l !== safe));
    } else if (pick === 1) {
      const row = Math.round(clamp(game.y / LANE_Y, -1, 1));
      beam('y', [row, r.pick(LANES.filter((l) => l !== row))]);
    } else if (pick === 2) {
      for (const k of LANES) this.shootAt({ d: b.d, x: b.x + k * LANE_X, y: b.y }, game.x + k * LANE_X * 0.9, game.y);
    } else if (armed) {
      this.spawnSwarm(game, 4);
    } else {
      beam('x', [game.column]);
      beam('y', [Math.round(clamp(game.y / LANE_Y, -1, 1))]);
    }
  }

  private beatBoss(b: Boss, game: Game): void {
    b.dying = 2;
    this.bossesBeaten++;
    this.beams = [];
    this.bullets = [];
    for (const e of this.enemies) if (e.kind === 'swarm') e.leaving ||= 0.01;
    this.owed += 2;
    game.shields = game.maxShields;
    this.notes.push({ title: 'Warden down', detail: 'Shields full. Keep going' });
    game.course.release(game.s + game.course.speedAt(game.s) * 2.5);
  }
}
