import { LANE_X, LANE_Y, ROW_DEPTH, shapeHit, SHIP_HALF, type Row, type Slot } from './course';
import type { Game } from './game';
import { clamp, easeOut } from './maths';
import { Rng, subSeed } from './rng';
import {
  completes, FUSIONS, hasFusion, makeOffers, MAX_LEVEL, noLevels, OFFERS, tierOf, UPGRADES, type FusionId, type Levels, type OfferId, type PathId,
} from './upgrades';

// Everything in a fight is placed relative to the ship: d is metres ahead.

/** Cargo is not hostile. It sits among the enemies because you shoot it. */
export type EnemyKind = 'swarm' | 'shooter' | 'armoured' | 'pod' | 'core' | 'cargo';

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

/** Would this beam hit a ship at this spot? The rules and the warning colour both ask. */
export function beamCovers(b: Beam, x: number, y: number): boolean {
  const at = b.axis === 'x' ? x / LANE_X : y / LANE_Y;
  return b.lanes.some((l) => Math.abs(at - l) < 0.5);
}

/** Short-lived boosts found on the track. No reading, no decision. */
export type PowerId = 'overdrive' | 'bubble' | 'magnet' | 'nova' | 'repair' | DoorKind;

/** What a multiplier gate gives: extra missiles, or extra bolts side by side. */
export type DoorKind = 'missiles' | 'bolts';

/** How long each lasts in seconds. 0 means it happens at once. */
export const POWER_SECONDS: Record<PowerId, number> = {
  overdrive: 7, bubble: 7, magnet: 9, nova: 0, repair: 0, missiles: 8, bolts: 8,
};

/** Something you can shoot to raise its number before you take it. */
interface Counter {
  s: number;
  count: number;
  /** Progress to the next number, 0 to 1. */
  fill: number;
}

/** Fills one column, top to bottom. */
export interface Door extends Counter {
  kind: DoorKind;
  lane: -1 | 0 | 1;
}

/** Floats in one spot. Worth taking as it is, and better if you shoot it first. */
export interface Power extends Counter {
  kind: PowerId;
  x: number;
  y: number;
}

/** The three cards on offer while the game waits for you to choose. */
export interface Choice {
  offers: OfferId[];
  fusions: (FusionId | null)[];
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
  kind: 'boom' | 'spark' | 'smash' | 'hurt' | 'collect' | 'clang' | 'pulse' | 'nova' | 'power' | 'graze';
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
/** How far ahead a power-up and its trail of shards appear. */
const SLOT_SECONDS = 4;
/** Dodging out of danger this late counts as a close call. */
const LATE_SECONDS = 0.5;
const CLOSE_CALL_SECONDS = 2.5;
const FLICK_SHOT_REST = 0.35;
/** Time for the last shard to land before the cards appear. */
const LEVEL_UP_DELAY = 0.25;
const LEVEL_UP_REST = 3;
const REROLL_COST = 10;
export const DOOR_MAX = 5;
/** Damage that raises a gate's number by one, before toughness. */
const DOOR_STEP = 5;
/** Floating power-ups start lower and are in view for less time. */
const POWER_STEP = 3;
/** Seconds between the blasts of a Nova that was shot up. */
const NOVA_GAP = 0.45;
/** Seconds before cargo gets away. */
export const CARGO_SECONDS = 9;
const JACKPOT_GOLD = 40;
const INSURANCE_GOLD = 15;
const SHOCKSTEP_REST = 1.1;
const PLAIN_REACH = 3.4;
/** Each upgrade's strength at levels 1, 2 and 3. */
const STRENGTH = {
  focus: [0.6, 0.95, 1.3],
  flickShots: [3, 4, 5],
  flickDamage: [1.1, 1.4, 1.7],
  graze: [0.6, 0.95, 1.3],
  phase: [0.26, 0.33, 0.4],
  phaseRest: [3, 2.3, 1.6],
  mend: [24, 17, 12],
  pulseRest: [3, 2.6, 2.2],
  pulseReach: [58, 66, 75],
  pulseDamage: [11, 17, 25],
  ramRest: [7, 5, 3.5],
  magnet: [9, 15, 26],
  wealth: [0.6, 1.1, 1.8],
  study: [0.25, 0.5, 0.8],
  /** Extra damage at 60 gold, and up to half as much again at 90. */
  hoard: [0.7, 1.15, 1.6],
  /** Path bonuses, by how many are won. */
  fireBonus: [0, 0.15, 0.35, 0.65],
  agilityBonus: [0, 0.12, 0.28, 0.5],
  tankBonus: [0, 0.25, 0.5, 0.8],
  salvageBonus: [0, 0.3, 0.55, 0.9],
} as const;

const SIZE: Record<EnemyKind, { x: number; y: number; z: number }> = {
  swarm: { x: 1.1, y: 1, z: 1.4 },
  shooter: { x: 1.6, y: 1.2, z: 1.6 },
  armoured: { x: 2, y: 2.2, z: 2 },
  pod: { x: 1.9, y: 4.6, z: 2.5 },
  core: { x: 2.2, y: 2.6, z: 2.5 },
  cargo: { x: 1.7, y: 1.7, z: 1.7 },
};
const HP: Record<EnemyKind, number> = { swarm: 2, shooter: 7, armoured: 20, pod: 260, core: 800, cargo: 24 };
/** Gold goes straight to you. Shards are what you fly for. */
const GOLD: Record<EnemyKind, number> = { swarm: 1, shooter: 2, armoured: 5, pod: 8, core: 20, cargo: 5 };
const SHARDS: Record<EnemyKind, number> = { swarm: 2, shooter: 5, armoured: 9, pod: 6, core: 0, cargo: 4 };

const LANES = [-1, 0, 1] as const;

export class Combat {
  levels: Levels = noLevels();
  enemies: Enemy[] = [];
  shots: Shot[] = [];
  bullets: Bullet[] = [];
  pickups: Pickup[] = [];
  beams: Beam[] = [];
  /** The power-up waiting on the track. Only ever one. */
  power: Power | null = null;
  door: Door | null = null;
  /** Power-ups running now. `count` is the number from a multiplier gate. */
  powers: { kind: PowerId; left: number; full: number; count: number }[] = [];
  choice: Choice | null = null;
  boss: Boss | null = null;
  kills = 0;
  bossesBeaten = 0;
  upgradesTaken = 0;
  shards = 0;
  /** Spend it on new cards, or save it for Hoard. */
  gold = 0;
  /** Level-ups earned but not yet chosen. */
  owed = 0;
  ramCooldown = 0;
  /** Focus: how long you have held this track, as 0 to 1. */
  focus = 0;
  /** Seconds left of faster fire after a close call. */
  closeCall = 0;
  /** Seconds left of slipping through danger after a flick. */
  phasing = 0;
  /** One-off happenings for the drawing code to show, then empty. */
  effects: Effect[] = [];
  notes: Note[] = [];

  private readonly rng: Rng;
  private nextId = 1;
  private gunTimer = 0;
  private rocketTimer = 1;
  private droneTimer = 0;
  private droneCount = 0;
  private phaseRest = 0;
  private flickRest = 0;
  private mendTimer = 0;
  private pulseTimer = 1;
  private levelUpWait = LEVEL_UP_DELAY;
  private lastPower: PowerId | null = null;
  /** Where the ship was over the last moment, oldest first. */
  private trail: { x: number; y: number }[] = [];
  private waveIndex = 0;
  private slotIndex = 0;
  private earned = 0;
  /** Parts of a shard or a coin left over from bonuses. */
  private spareShards = 0;
  private spareGold = 0;
  private towardsJackpot = 0;
  private rerolls = 0;
  private ambush = 0;
  /** Blasts won but not yet set off. One a step, so a blast can't loop. */
  private jackpots = 0;
  private slotsUsed = 0;
  private novasLeft = 0;
  private novaTimer = 0;
  private missileTimer = 0;
  private shockRest = 0;

  /** With `active` false there are no enemies or upgrades, only the track. */
  constructor(seed: number, readonly active: boolean) {
    this.rng = new Rng(subSeed(seed, 77));
  }

  /** Shards needed for the next level. */
  get shardsNeeded(): number {
    return 12 + this.earned * 4;
  }

  /** Your level this run, starting at 1. */
  get level(): number {
    return this.earned + 1;
  }

  tier(path: PathId): number {
    return tierOf(this.levels, path);
  }

  /** New cards cost more each time within one choice. */
  get rerollCost(): number {
    return REROLL_COST * (this.rerolls + 1);
  }

  /** The number on a running power-up, or 0. */
  private times(kind: PowerId): number {
    return this.powers.find((p) => p.kind === kind)?.count ?? 0;
  }

  has(kind: PowerId): boolean {
    return this.powers.some((p) => p.kind === kind);
  }

  /** True while nothing can hurt you, apart from the usual recovery. */
  get safe(): boolean {
    return this.phasing > 0 || this.has('bubble');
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
    for (const p of this.powers) p.left -= dt;
    this.powers = this.powers.filter((p) => p.left > 0);
    this.ramCooldown = Math.max(0, this.ramCooldown - dt);
    this.phasing = Math.max(0, this.phasing - dt);
    this.phaseRest = Math.max(0, this.phaseRest - dt);
    this.flickRest = Math.max(0, this.flickRest - dt);
    this.closeCall = Math.max(0, this.closeCall - dt);
    this.ambush = Math.max(0, this.ambush - dt);
    this.shockRest = Math.max(0, this.shockRest - dt);
    this.levelUpWait = Math.max(0, this.levelUpWait - dt);
    this.followShip(dt, game);
    this.followCourse(game);
    this.takePower(game);
    this.takeDoor(game);
    if (this.novasLeft > 0 && (this.novaTimer -= dt) <= 0) {
      this.novasLeft--;
      this.novaTimer = NOVA_GAP;
      this.nova(game);
    }
    this.tankStep(dt, game);
    if (this.jackpots > 0) {
      this.jackpots = 0;
      this.nova(game, 18);
    }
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
   * hurting: Ram breaks one breakable thing, then rests. Battering ram and the
   * bubble break anything.
   */
  smash(game: Game, breakable: boolean): boolean {
    if (this.has('bubble')) return true;
    const { ram } = this.levels;
    const battering = this.fused('battering');
    if (ram === 0 || this.ramCooldown > 0 || !(breakable || battering)) return false;
    this.ramCooldown = battering ? 1.2 : STRENGTH.ramRest[ram - 1]!;
    if (battering) this.pulse(game);
    if (this.fused('warhead')) for (let i = 0; i < 8; i++) this.rocket(game, game.x + (i - 3.5) * 0.6, game.y + (i % 2) - 0.5);
    return true;
  }

  // ---- Levelling up ----

  /** Is this a good moment to stop and choose? */
  readyToChoose(game: Game): boolean {
    return this.active && this.owed > 0 && this.levelUpWait === 0 && !game.forkAhead &&
      !(this.boss && this.boss.dying > 0) && !this.beams.some((b) => b.warn <= 0);
  }

  openChoice(): void {
    this.owed--;
    this.rerolls = 0;
    this.deal();
  }

  private deal(): void {
    const offers = makeOffers(this.rng, this.levels);
    this.choice = { offers, fusions: offers.map((id) => completes(this.levels, id)) };
  }

  reroll(): boolean {
    if (!this.choice || this.gold < this.rerollCost) return false;
    this.gold -= this.rerollCost;
    this.rerolls++;
    this.deal();
    return true;
  }

  choose(index: number, game: Game): void {
    const id = this.choice?.offers[index];
    if (!id) return;
    this.choice = null;
    this.levelUpWait = LEVEL_UP_REST;
    this.take(id, game);
  }

  take(id: OfferId, game: Game): void {
    this.upgradesTaken++;
    if (id === 'repair') {
      game.shields = game.maxShields;
      return;
    }
    const fusion = completes(this.levels, id);
    const room = game.maxShields;
    this.levels[id]++;
    // New shields arrive full.
    game.shields += game.maxShields - room;
    if (id === 'mend') this.mendTimer = Math.max(this.mendTimer, 6);
    if (fusion) this.notes.push({ title: FUSIONS[fusion].name, detail: FUSIONS[fusion].effect });
  }

  // ---- Agility ----

  /** Every flick lands here, even one with nowhere left to go. */
  flicked(game: Game): void {
    const { flick, phase } = this.levels;
    if (phase > 0 && this.phaseRest === 0) {
      this.phasing = STRENGTH.phase[phase - 1]!;
      this.phaseRest = STRENGTH.phaseRest[phase - 1]!;
      if (this.fused('ambush')) this.ambush = 1.6;
    }
    if (this.fused('shockstep') && this.shockRest === 0 && this.enemies.length > 0) {
      this.shockRest = SHOCKSTEP_REST;
      this.pulse(game);
    }
    if (flick === 0 || this.flickRest > 0) return;
    this.flickRest = FLICK_SHOT_REST;
    const lanes = this.fused('mirage') ? LANES : [game.column];
    for (const lane of lanes) {
      for (let i = 0; i < STRENGTH.flickShots[flick - 1]!; i++) {
        this.shoot(game, lane * LANE_X, STRENGTH.flickDamage[flick - 1]!, 2.5 - i * 3);
      }
    }
  }

  private followShip(dt: number, game: Game): void {
    this.trail.push({ x: game.x, y: game.y });
    if (this.trail.length > LATE_SECONDS / dt) this.trail.shift();
    const was = this.trail[0]!;
    const held = Math.abs(was.x - game.x) < 0.8;
    // Staying on a track charges Focus. Up and down doesn't break it.
    this.focus = held ? Math.min(1, this.focus + dt / 1.4) : Math.max(0, this.focus - dt * 4);
  }

  private graze(d: number, x: number, y: number): void {
    if (this.levels.graze === 0) return;
    if (this.closeCall < CLOSE_CALL_SECONDS - 0.2) this.effects.push({ kind: 'graze', d, x, y, size: 1 });
    this.closeCall = CLOSE_CALL_SECONDS;
  }

  /** The ship passed a row unhurt. Was it in the way a moment ago? */
  passedRow(row: Row, game: Game): void {
    const was = this.trail[0];
    if (this.levels.graze === 0 || !was) return;
    if (shapeHit(row, was.x, was.y, 0, 0)) this.graze(0, game.x, game.y);
  }

  // ---- Tank ----

  private tankStep(dt: number, game: Game): void {
    const { mend, pulse } = this.levels;
    if (mend > 0 && game.shields < game.maxShields) {
      this.mendTimer += dt;
      if (this.mendTimer >= STRENGTH.mend[mend - 1]!) {
        this.mendTimer = 0;
        game.shields++;
        this.effects.push({ kind: 'power', d: 0, x: game.x, y: game.y, size: 1 });
      }
    } else this.mendTimer = 0;
    if (pulse > 0 && (this.pulseTimer -= dt) <= 0) {
      const reach = STRENGTH.pulseReach[pulse - 1]!;
      // It waits for something to hit, so none are wasted.
      if (this.enemies.some((e) => e.d < reach && e.d > 0 && !e.shut && e.kind !== 'cargo')) {
        this.pulseTimer = STRENGTH.pulseRest[pulse - 1]!;
        this.pulse(game);
      }
    }
  }

  /** A ring of force: hurts everything near and wipes out close shots. */
  private pulse(game: Game): void {
    const level = Math.max(1, this.levels.pulse) - 1;
    const reach = STRENGTH.pulseReach[level]!;
    this.effects.push({ kind: 'pulse', d: 0, x: game.x, y: game.y, size: reach });
    for (const e of this.enemies) {
      if (e.d < reach && e.d > -5 && !e.shut && e.leaving === 0 && e.kind !== 'cargo') this.damage(e, STRENGTH.pulseDamage[level]! * this.might(game), game);
    }
    this.bullets = this.bullets.filter((b) => b.d > 26);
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

    const lead = game.course.speedAt(game.s) * course.boostAmount * SLOT_SECONDS;
    while (this.slotIndex < course.slots.length && course.slots[this.slotIndex]!.s - lead <= game.s) {
      const slot = course.slots[this.slotIndex]!;
      if (slot.route !== 0 && game.route === 0 && game.s < course.fork.start) break;
      this.slotIndex++;
      if (slot.s <= game.s || (slot.route !== 0 && slot.route !== game.route)) continue;
      this.layPower(slot, game);
    }

    if (course.bossAt !== null && game.s >= course.bossAt && !this.boss) this.startBoss();
  }

  /** A flowing line of shards that leads the thumb into a power-up. */
  private layPower(slot: Slot, game: Game): void {
    const r = this.rng;
    const v = game.course.speedAt(slot.s);
    const end = { x: r.pick(LANES), y: r.pick(LANES) };
    const from = r.pick(LANES);
    for (let i = 0; i < 6; i++) {
      const t = i / 6;
      const ease = t * t * (3 - 2 * t);
      this.pickups.push({
        d: slot.s - v * 1.7 * (1 - t) - game.s,
        x: (from + (end.x - from) * ease) * LANE_X,
        y: end.y * ease * LANE_Y,
        fixed: true,
      });
    }
    // Gates and floating power-ups take turns.
    if (this.slotsUsed++ % 2 === 0) {
      this.door = { kind: r.next() < 0.5 ? 'missiles' : 'bolts', s: slot.s, lane: end.x, count: 2, fill: 0 };
      return;
    }
    const hurt = game.shields < game.maxShields;
    const bag: PowerId[] = ['overdrive', 'overdrive', 'bubble', 'magnet', 'nova', 'nova'];
    if (hurt) bag.push('repair', 'repair', 'repair');
    const kind = r.pick(bag.filter((k) => k !== this.lastPower));
    this.lastPower = kind;
    this.power = { kind, s: slot.s, x: end.x * LANE_X, y: end.y * LANE_Y, count: 1, fill: 0 };
  }

  private takePower(game: Game): void {
    const p = this.power;
    if (!p || p.s - game.s > 3) return;
    const near = Math.abs(p.x - game.x) < 2.7 && Math.abs(p.y - game.y) < 2.5;
    if (near) this.usePower(p.kind, game, p.count);
    if (near || p.s < game.s - 3) this.power = null;
  }

  private takeDoor(game: Game): void {
    const door = this.door;
    if (!door || door.s > game.s) return;
    this.door = null;
    if (Math.abs(door.lane * LANE_X - game.x) < LANE_X / 2) this.usePower(door.kind, game, door.count);
  }

  /** Shots spent on it raise its number instead of hurting enemies. */
  private feed(c: Counter, x: number, y: number, damage: number, step: number, game: Game): void {
    if (c.count >= DOOR_MAX) return;
    c.fill += damage / (step * this.toughness(game));
    if (c.fill < 1) return;
    c.count++;
    c.fill = 0;
    this.effects.push({ kind: 'power', d: c.s - game.s, x, y, size: 1.5 });
  }

  /** `count` is the number on it, 1 to 5. Every kind gets clearly better. */
  usePower(kind: PowerId, game: Game, count = 1): void {
    this.effects.push({ kind: 'power', d: 0, x: game.x, y: game.y, size: 1.5 + count / 2 });
    if (kind === 'repair') game.shields = Math.min(game.maxShields, game.shields + count);
    else if (kind === 'nova') {
      this.novasLeft = count - 1;
      this.novaTimer = NOVA_GAP;
      this.nova(game);
    } else {
      const full = POWER_SECONDS[kind] * (kind === 'bubble' ? 1 + 0.3 * (count - 1) : 1);
      this.powers = [...this.powers.filter((p) => p.kind !== kind), { kind, left: full, full, count }];
    }
  }

  /** Clears the screen. Bosses only feel it. */
  private nova(game: Game, bossDamage = 30): void {
    this.effects.push({ kind: 'nova', d: 0, x: game.x, y: game.y, size: SHOT_RANGE });
    this.bullets = [];
    for (const e of this.enemies) {
      if (e.d < 210 && !e.shut && e.kind !== 'cargo') this.damage(e, e.kind === 'pod' || e.kind === 'core' ? bossDamage : 1e9, game);
    }
    for (const row of game.rowsAhead(game.s + SHOT_RANGE)) {
      for (const h of row.shapes) if (Number.isFinite(h.hp) && h.hp > 0) this.breakShape(h, row.s - game.s, true);
    }
  }

  // ---- Enemies ----

  /** Enemies toughen steadily, a little behind a healthy build. */
  toughness(game: Game): number {
    return 1 + game.time / 30;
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
    if (index % 2 === 1) this.spawnCargo(game);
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

  /** A capsule worth more than any enemy, if you can spare the shots. */
  private spawnCargo(game: Game): void {
    const lane = this.rng.pick(LANES);
    this.add('cargo', game, { d: 200, homeX: lane * LANE_X, x: lane * LANE_X, y: 10, moveIn: 4.5 });
  }

  private moveCargo(e: Enemy, dt: number): void {
    this.approachHome(e, dt, HOLD_DISTANCE - 6);
    if ((e.moveIn -= dt) <= 0) {
      e.moveIn = 99;
      e.homeX = this.rng.pick(LANES.filter((l) => l * LANE_X !== e.homeX)) * LANE_X;
    }
    if (e.age > CARGO_SECONDS) e.leaving = 0.01;
  }

  /** Cargo holds an upgrade for the whole run, best for the build you have. */
  private openCargo(game: Game): void {
    const { levels } = this;
    const open = UPGRADES.filter((id) => levels[id] < MAX_LEVEL);
    if (open.length === 0) return this.usePower('repair', game);
    const owned = open.filter((id) => levels[id] > 0);
    const id = this.rng.pick(owned.length > 0 ? owned : open);
    this.effects.push({ kind: 'power', d: 0, x: game.x, y: game.y, size: 3 });
    this.take(id, game);
    this.notes.push({ title: `${OFFERS[id].name} ${levels[id]}`, detail: 'Yours for the whole run' });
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
      else if (e.kind === 'cargo') this.moveCargo(e, dt);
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
      if (game.invulnerable <= 0 && this.phasing <= 0 && !this.smash(game, true)) game.hurt('swarm');
      if (this.phasing > 0) return;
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
    if (e.kind === 'cargo') this.openCargo(game);
    else this.kills++;
    this.effects.push({ kind: 'boom', d: e.d, x: e.x, y: e.y, size: { cargo: 2, swarm: 1, shooter: 1.6, armoured: 2.6, pod: 3.4, core: 5 }[e.kind] });
    this.earn(GOLD[e.kind]);
    for (let i = 0; i < SHARDS[e.kind]; i++) {
      this.pickups.push({
        d: e.d + i * 2.2, x: clamp(e.x + this.rng.range(-1.2, 1.2), -LANE_X, LANE_X),
        y: clamp(e.y + this.rng.range(-1, 1), -LANE_Y, LANE_Y), fixed: false,
      });
    }
    if (e.kind === 'core' && this.boss) this.beatBoss(this.boss, game);
  }

  private earn(amount: number): void {
    const { wealth } = this.levels;
    const more = 1 + (wealth > 0 ? STRENGTH.wealth[wealth - 1]! : 0) + STRENGTH.salvageBonus[this.tier('salvage')]!;
    this.spareGold += amount * more;
    const whole = Math.floor(this.spareGold);
    this.spareGold -= whole;
    this.gold += whole;
    if (!this.fused('jackpot')) return;
    this.towardsJackpot += whole;
    if (this.towardsJackpot < JACKPOT_GOLD) return;
    this.towardsJackpot -= JACKPOT_GOLD;
    this.jackpots++;
  }

  // ---- Your weapons ----

  /** Only guns you aim yourself will go for cargo. Helpers fight enemies. */
  private nearest(aimX: number, width: number, from: number, cargo = false): Enemy | null {
    let best: Enemy | null = null;
    for (const e of this.enemies) {
      if (e.hp <= 0 || e.shut || e.leaving > 0 || (e.kind === 'cargo' && !cargo) || e.d < from + 3 || e.d > SHOT_RANGE) continue;
      if (Math.abs(e.x - aimX) < width && (!best || e.d < best.d)) best = e;
    }
    return best;
  }

  /** Everything that makes your hits harder right now. */
  private might(game: Game): number {
    const { focus, hoard } = this.levels;
    return (1 + STRENGTH.fireBonus[this.tier('fire')]!) *
      (1 + STRENGTH.tankBonus[this.tier('tank')]!) *
      (focus > 0 ? 1 + STRENGTH.focus[focus - 1]! * this.focus : 1) *
      (hoard > 0 ? 1 + STRENGTH.hoard[hoard - 1]! * Math.min(1.5, this.gold / 60) : 1) *
      (this.ambush > 0 ? 2 : 1) *
      (this.fused('fortress') && game.shields >= game.maxShields ? 1.6 : 1) *
      (this.has('overdrive') ? 1.2 + 0.1 * this.times('overdrive') : 1);
  }

  private shoot(game: Game, aimX: number, damage: number, d = 2.5): void {
    this.shots.push({
      d, x: game.x, y: game.y, vx: ((aimX - game.x) * GUN_SPEED) / AIM_DISTANCE, damage: damage * this.might(game),
      speed: GUN_SPEED, kind: 'gun', target: this.nearest(aimX, AIM_WIDTH, 0, true), hit: [],
    });
  }

  private rocket(game: Game, x: number, y: number): void {
    const target = this.nearest(x, 99, 0);
    if (!target) return;
    this.shots.push({ d: 1, x, y, vx: 0, damage: 4 * this.might(game), speed: 115, kind: 'rocket', target, hit: [] });
  }

  private fire(dt: number, game: Game): void {
    const { levels } = this;
    const late = this.closeCall > 0 && levels.graze > 0 ? STRENGTH.graze[levels.graze - 1]! : 0;
    const hurry = 1 + 0.4 * levels.rapid + late + STRENGTH.agilityBonus[this.tier('agility')]! + (this.has('overdrive') ? 0.8 + 0.3 * this.times('overdrive') : 0);
    this.gunTimer -= dt * hurry;
    if (this.gunTimer <= 0) {
      this.gunTimer += 1 / GUN_RATE;
      this.shoot(game, game.x, 1);
      const bolts = this.times('bolts');
      for (let i = 1; i < bolts; i++) {
        this.shoot(game, game.x, 0.7);
        // Side by side, but all still land on what you face.
        this.shots.at(-1)!.x += (i % 2 ? 1 : -1) * Math.ceil(i / 2) * 0.55;
      }
      const side = levels.spread === 3 ? 0.9 : 0.6;
      if (levels.spread >= 1) for (const k of [-1, 1]) this.shoot(game, game.x + k * LANE_X, side);
      if (levels.spread >= 2) for (const k of [-2, 2]) this.shoot(game, game.x + k * LANE_X, side);
    }
    if (levels.seeker > 0 && (this.rocketTimer -= dt) <= 0) {
      this.rocketTimer = 1.3;
      for (let i = 0; i < levels.seeker; i++) this.rocket(game, game.x + (i - 1) * 0.8, game.y - 0.4);
    }
    const missiles = this.times('missiles');
    if (missiles > 0 && (this.missileTimer -= dt) <= 0) {
      this.missileTimer = 0.8;
      for (let i = 0; i < missiles; i++) this.rocket(game, game.x + (i - (missiles - 1) / 2) * 0.9, game.y + 0.3);
    }
    if (levels.drone > 0 && (this.droneTimer -= dt * (1 + late)) <= 0) {
      this.droneTimer = 0.42;
      const volley = this.fused('hunters') && this.droneCount++ % 4 === 0;
      for (const p of this.dronePlaces(game.time)) {
        const x = game.x + p.x;
        const y = game.y + p.y;
        const target = this.nearest(x, 99, 0);
        if (!target) continue;
        this.shots.push({ d: 0.5, x, y, vx: 0, damage: 1.1 * this.might(game), speed: 180, kind: 'drone', target, hit: [] });
        if (volley) this.rocket(game, x, y);
      }
    }
  }

  private moveShots(dt: number, game: Game): void {
    const pierce = this.fused('storm') || this.has('overdrive');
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
      } else if (!t && shot.kind === 'gun' && this.power && this.faces(shot, this.power, game)) {
        const p = this.power;
        const time = Math.max(dt, (p.s - game.s - shot.d) / shot.speed);
        shot.x += ((p.x - shot.x) / time) * dt;
        shot.y += ((p.y - shot.y) / time) * dt;
      } else shot.x += shot.vx * dt;

      for (const e of this.enemies) {
        const half = SIZE[e.kind];
        if (e.hp <= 0 || shot.hit.includes(e.id) || e.d < before - half.z || e.d > shot.d + half.z) continue;
        if (Math.abs(e.x - shot.x) > half.x + 0.25 || Math.abs(e.y - shot.y) > half.y + 0.25) continue;
        this.damage(e, shot.damage, game);
        this.effects.push({ kind: 'spark', d: e.d - half.z, x: shot.x, y: shot.y, size: 0.5 });
        if (shot.kind === 'gun' && this.fused('prospector') && this.rng.next() < 0.07) this.earn(1);
        if (shot.kind === 'rocket' && this.fused('comet')) this.burst(e, shot.damage * 0.7, game);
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
      const door = this.door;
      if (door && shot.kind === 'gun') {
        const at = door.s - game.s;
        if (before <= at && shot.d >= at && Math.abs(shot.x - door.lane * LANE_X) < LANE_X / 2) {
          this.effects.push({ kind: 'spark', d: at, x: shot.x, y: shot.y, size: 0.7 });
          this.feed(door, door.lane * LANE_X, 0, shot.damage, DOOR_STEP, game);
          shot.d = Infinity;
          continue;
        }
      }
      const power = this.power;
      if (power && shot.kind === 'gun') {
        const at = power.s - game.s;
        if (before <= at && shot.d >= at && Math.hypot(shot.x - power.x, shot.y - power.y) < 1.9) {
          this.effects.push({ kind: 'spark', d: at, x: shot.x, y: shot.y, size: 0.7 });
          this.feed(power, power.x, power.y, shot.damage, POWER_STEP, game);
          shot.d = Infinity;
          continue;
        }
      }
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

  /** Is a floating power-up straight ahead of this shot? */
  private faces(shot: Shot, p: Power, game: Game): boolean {
    return p.s - game.s > shot.d && Math.abs(shot.x - p.x) < LANE_X / 2;
  }

  /** Comet: a rocket's blast reaches everything beside its target. */
  private burst(at: Enemy, damage: number, game: Game): void {
    this.effects.push({ kind: 'boom', d: at.d, x: at.x, y: at.y, size: 1.3 });
    for (const e of this.enemies) {
      if (e !== at && !e.shut && Math.abs(e.d - at.d) < 16 && Math.hypot(e.x - at.x, e.y - at.y) < 8) this.damage(e, damage, game);
    }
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
      } else if (before >= 0 && b.d < 0 && this.trail[0]) {
        const was = this.trail[0];
        if (Math.abs(b.x - was.x) < SHIP_HALF.x + 0.6 && Math.abs(b.y - was.y) < SHIP_HALF.y + 0.6) this.graze(0, b.x, b.y);
      }
    }
    this.bullets = this.bullets.filter((b) => b.d > -12);
  }

  private runBeams(dt: number, game: Game): void {
    for (const b of this.beams) {
      if (b.warn > 0) {
        b.warn -= dt;
        const was = this.trail[0];
        if (b.warn <= 0 && was) {
          if (beamCovers(b, was.x, was.y) && !beamCovers(b, game.x, game.y)) this.graze(0, game.x, game.y);
        }
        continue;
      }
      b.live -= dt;
      if (beamCovers(b, game.x, game.y)) game.hurt('beam');
    }
    this.beams = this.beams.filter((b) => b.live > 0);
  }

  private movePickups(dt: number, game: Game): void {
    for (const p of this.pickups) {
      p.d -= (p.fixed ? game.speed : 40) * dt;
      const dx = game.x - p.x;
      const dy = game.y - p.y;
      const away = Math.hypot(dx, dy);
      const magnet = this.has('magnet') || this.fused('miners');
      const reach = this.levels.magnet > 0 ? STRENGTH.magnet[this.levels.magnet - 1]! : PLAIN_REACH;
      if (p.d < (magnet ? 110 : 18 + reach * 1.5) && p.d > -2 && (magnet || away < reach)) {
        const pull = Math.min(1, dt * 11);
        if (magnet) p.d -= 60 * dt;
        p.x += dx * pull;
        p.y += dy * pull;
      }
      if (p.d < 2 && p.d > -4 && away < 2.1) {
        p.d = -99;
        this.effects.push({ kind: 'collect', d: 0, x: p.x, y: p.y, size: 0.6 });
        this.collect(game);
      }
    }
    this.pickups = this.pickups.filter((p) => p.d > -10);
  }

  private collect(game: Game): void {
    const { study } = this.levels;
    // Magnet's number is what each shard is worth.
    this.spareShards += Math.max(1, this.times('magnet')) + (study > 0 ? STRENGTH.study[study - 1]! : 0) + STRENGTH.salvageBonus[this.tier('salvage')]!;
    const whole = Math.floor(this.spareShards);
    this.spareShards -= whole;
    this.shards += whole;
    if (this.fused('harvest')) {
      const target = this.nearest(game.x, 99, 0);
      if (target) this.shots.push({ d: 1, x: game.x, y: game.y, vx: 0, damage: 2.4 * this.might(game), speed: 180, kind: 'drone', target, hit: [] });
    }
    if (this.shards < this.shardsNeeded) return;
    this.shards -= this.shardsNeeded;
    this.earned++;
    this.owed++;
    this.levelUpWait = Math.max(this.levelUpWait, LEVEL_UP_DELAY);
  }

  /** Insurance: gold covers a hit, if there is enough of it. */
  covered(): boolean {
    if (!this.fused('insurance') || this.gold < INSURANCE_GOLD) return false;
    this.gold -= INSURANCE_GOLD;
    return true;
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
    this.owed++;
    this.earned++;
    game.shields = game.maxShields;
    this.notes.push({ title: 'Warden down', detail: 'Shields full. Keep going' });
    game.course.release(game.s + game.course.speedAt(game.s) * 2.5);
  }
}
