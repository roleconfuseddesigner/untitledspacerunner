import { Rng, subSeed } from './rng';
import { lerp } from './maths';
import { Track, type Fork, type Route } from './track';
import type { Tuning } from './tuning';

/** The playfield is a 3 x 3 grid. Columns and rows run -1, 0, 1. */
export const LANE_X = 4.4;
export const LANE_Y = 3.6;
export const BLOCK_HALF_X = 1.9;
export const BLOCK_HALF_Y = 1.5;
export const ROW_DEPTH = 3;
/** The hit box is smaller than the ship you see, so near misses are kind. */
export const SHIP_HALF = { x: 1.15, y: 0.45, z: 1.5 } as const;

/** Most position changes ever needed to reach a gap, from anywhere. */
export const MAX_MOVES = 2;
/** Signpost lead time, worked out at full boosted speed, so it is a minimum. */
export const FORK_NOTICE_SECONDS = 2.6;
const FIRST_BOSS_SECONDS = 165;
const LATER_BOSS_SECONDS = 120;
const WAVE_SECONDS = 6.8;
/** Quiet space before an upgrade gate, for reading the choices. */
const GATE_CLEAR_SECONDS = 2.3;

/** A solid block covering grid cells c0..c1 by r0..r1. */
export interface Shape {
  c0: number;
  c1: number;
  r0: number;
  r1: number;
}

/** A shape standing in the course. Solid ones have endless health. */
export interface Block extends Shape {
  hp: number;
  flash: number;
}

/** A place where an upgrade gate can appear. */
export interface Slot {
  s: number;
  route: Route;
  /** Always opens, even if no upgrade has been earned. */
  forced: boolean;
}

export interface Row {
  s: number;
  route: Route;
  shapes: Block[];
  /** Nine flags: index (c + 1) + 3 * (r + 1). */
  blocked: readonly boolean[];
  cleared: boolean;
}

export interface Pattern {
  tier: 0 | 1 | 2;
  shapes: readonly Shape[];
  blocked: readonly boolean[];
}

export const cellIndex = (c: number, r: number): number => c + 1 + 3 * (r + 1);

const pillar = (c: number): Shape => ({ c0: c, c1: c, r0: -1, r1: 1 });
const beam = (r: number): Shape => ({ c0: -1, c1: 1, r0: r, r1: r });
const pillars = (c0: number, c1: number): Shape => ({ c0, c1, r0: -1, r1: 1 });
const beams = (r0: number, r1: number): Shape => ({ c0: -1, c1: 1, r0, r1 });
const cell = (c: number, r: number): Shape => ({ c0: c, c1: c, r0: r, r1: r });

function pattern(tier: 0 | 1 | 2, ...shapes: Shape[]): Pattern {
  const blocked = Array.from({ length: 9 }, (_, i) => {
    const c = (i % 3) - 1;
    const r = Math.floor(i / 3) - 1;
    return shapes.some((h) => c >= h.c0 && c <= h.c1 && r >= h.r0 && r <= h.r1);
  });
  return { tier, shapes, blocked };
}

export const PATTERNS: readonly Pattern[] = [
  pattern(0, pillar(-1)), pattern(0, pillar(0)), pattern(0, pillar(1)),
  pattern(0, beam(-1)), pattern(0, beam(0)), pattern(0, beam(1)),
  pattern(1, pillars(-1, 0)), pattern(1, pillars(0, 1)), pattern(1, pillar(-1), pillar(1)),
  pattern(1, beams(-1, 0)), pattern(1, beams(0, 1)), pattern(1, beam(-1), beam(1)),
  pattern(1, pillar(0), beam(0)), pattern(1, pillar(-1), beam(-1)), pattern(1, pillar(1), beam(1)),
  pattern(1, pillar(-1), beam(1)), pattern(1, pillar(1), beam(-1)),
  pattern(2, pillar(-1), pillar(1), cell(0, -1)), pattern(2, pillar(-1), pillar(1), cell(0, 1)),
  pattern(2, beam(-1), beam(1), cell(-1, 0)), pattern(2, beam(-1), beam(1), cell(1, 0)),
  pattern(2, pillar(-1), pillar(1), cell(0, -1), cell(0, 1)),
];

/** Moves to the nearest gap from a cell. */
export function movesToGap(blocked: readonly boolean[], c: number, r: number): number {
  let best = Infinity;
  for (let gr = -1; gr <= 1; gr++) {
    for (let gc = -1; gc <= 1; gc++) {
      if (!blocked[cellIndex(gc, gr)]) best = Math.min(best, Math.abs(gc - c) + Math.abs(gr - r));
    }
  }
  return best;
}

class RowPicker {
  private readonly open = new Array<number>(9).fill(0);
  private last: Pattern | null = null;

  constructor(private readonly rng: Rng) {}

  /** Picks a varied row, leaning towards blocking spots that stayed safe. */
  pick(difficulty: number): Pattern {
    let best = PATTERNS[0]!;
    let bestScore = -1;
    for (let i = 0; i < 4; i++) {
      const roll = this.rng.next();
      const hard = 0.3 * difficulty;
      const medium = 0.15 + 0.55 * difficulty;
      const tier = roll < hard ? 2 : roll < hard + medium ? 1 : 0;
      const p = this.rng.pick(PATTERNS.filter((q) => q.tier === tier));
      const score = p === this.last ? 0 : Math.max(...this.open.map((n, k) => (p.blocked[k] ? n + 1 : 0)));
      if (score > bestScore) {
        best = p;
        bestScore = score;
      }
    }
    best.blocked.forEach((b, k) => (this.open[k] = b ? 0 : this.open[k]! + 1));
    this.last = best;
    return best;
  }
}

/** The block at a spot in a row, or null. The margins widen each block. */
export function shapeHit(row: Row, x: number, y: number, marginX: number, marginY: number): Block | null {
  for (const h of row.shapes) {
    if (h.hp <= 0) continue;
    if (x > h.c0 * LANE_X - BLOCK_HALF_X - marginX && x < h.c1 * LANE_X + BLOCK_HALF_X + marginX &&
        y > h.r0 * LANE_Y - BLOCK_HALF_Y - marginY && y < h.r1 * LANE_Y + BLOCK_HALF_Y + marginY) return h;
  }
  return null;
}

/**
 * One run's worth of track from a seed: obstacles, where enemy waves arrive,
 * where upgrade gates can open, the fork, and the boss.
 */
export class Course {
  readonly track: Track;
  readonly fork: Fork;
  readonly forkNotice: number;
  readonly rows: Row[] = [];
  readonly waves: number[] = [];
  readonly slots: Slot[] = [];
  /** Where the current boss waits. The course stops growing until it falls. */
  bossAt: number | null = null;
  private readonly shared: RowPicker;
  private readonly rng: Rng;
  private cursor = 0;
  private beat = 0;
  private bossDue: number;

  constructor(readonly seed: number, private readonly tuning: Tuning) {
    this.rng = new Rng(subSeed(seed, 9));
    this.shared = new RowPicker(new Rng(subSeed(seed, 2)));
    this.bossDue = this.after(0, FIRST_BOSS_SECONDS);

    // The opening: a wave, a first upgrade, some obstacles, a second wave.
    let s = this.after(0, 1.4);
    this.waves.push(s);
    s = this.after(s, WAVE_SECONDS);
    this.slots.push({ s, route: 0, forced: true });
    s = this.fill(this.after(s, 1.1), Infinity, 0, this.shared, 3);
    s = this.after(s, GATE_CLEAR_SECONDS - 0.8);
    this.slots.push({ s, route: 0, forced: true });
    s = this.after(s, 0.6);
    this.waves.push(s);
    this.forkNotice = this.after(s, WAVE_SECONDS - 0.6);

    // The fork. Each route ends in its own kind of upgrade.
    const start = this.forkNotice + this.speedAt(this.forkNotice) * tuning.boostAmount * (FORK_NOTICE_SECONDS + 0.1);
    this.fork = { start, end: start + Math.max(900, this.speedAt(start) * 15) };
    this.track = new Track(seed, this.fork);
    for (const route of [-1, 1] as const) {
      let from = start;
      while (this.track.separation(from) < 34) from += 5;
      let to = this.fork.end;
      while (this.track.separation(to) < 34) to -= 5;
      this.slots.push({ s: to, route, forced: true });
      const until = to - this.speedAt(to) * GATE_CLEAR_SECONDS;
      this.fill(from, until, route, new RowPicker(new Rng(subSeed(seed, route + 5))));
    }
    this.rows.sort((a, b) => a.s - b.s);
    this.cursor = this.fork.end + 20;
  }

  get boostAmount(): number {
    return this.tuning.boostAmount;
  }

  /** The distance reached some seconds after s, at cruising speed. */
  private after(s: number, seconds: number): number {
    for (let t = seconds; t > 0.001; t -= 0.1) s += this.speedAt(s) * Math.min(0.1, t);
    return s;
  }

  /** The repeating rhythm: fight, choose, fly, fight, fly, choose. */
  private addSection(): void {
    if (this.cursor >= this.bossDue) {
      this.bossAt = this.after(this.cursor, 1);
      return;
    }
    const beat = this.beat++ % 6;
    if (beat === 0 || beat === 3) {
      this.waves.push(this.cursor);
      this.cursor = this.after(this.cursor, WAVE_SECONDS);
    } else if (beat === 1 || beat === 5) {
      this.addSlot(false);
    } else this.cursor = this.fill(this.cursor, Infinity, 0, this.shared, beat === 2 ? 4 : 3);
  }

  private addSlot(forced: boolean): void {
    const s = this.after(this.cursor, GATE_CLEAR_SECONDS);
    this.slots.push({ s, route: 0, forced });
    this.cursor = this.after(s, 0.9);
  }

  /** The boss is beaten, so the course carries on from here. */
  release(s: number): void {
    if (this.bossAt === null) return;
    this.bossAt = null;
    this.cursor = s;
    this.beat = 0;
    this.bossDue = this.after(s, LATER_BOSS_SECONDS);
    this.addSlot(true);
  }

  /** Cruising speed grows with distance, so a course is fixed by its seed. */
  speedAt(s: number): number {
    const { startSpeed, topSpeed, rampDistance } = this.tuning;
    return lerp(topSpeed, startSpeed, Math.exp(-Math.max(0, s) / rampDistance));
  }

  /** Boosts run on dives and just after the fork, never into the fork. */
  boostAt(s: number): boolean {
    const { start } = this.fork;
    if (s >= start) {
      if (s < start + this.speedAt(start) * 2.2) return true;
    } else if (s > this.forkNotice - 40) return false;
    return this.track.pitch(s) < -0.14;
  }

  private fill(from: number, to: number, route: Route, picker: RowPicker, count = Infinity): number {
    let s = from;
    for (let n = 0; n < count && s < to; n++) {
      const difficulty = 1 - Math.exp(-s / this.tuning.rampDistance);
      const p = picker.pick(difficulty);
      const shapes = p.shapes.map((h): Block => ({
        ...h, hp: this.rng.next() < 0.55 ? 4 + 14 * difficulty : Infinity, flash: 0,
      }));
      this.rows.push({ s, route, shapes, blocked: p.blocked, cleared: false });
      s += this.gapAfter(s, difficulty);
    }
    return s;
  }

  /** Gaps are set in seconds at boosted speed, as a boost can start anywhere. */
  private gapAfter(s: number, difficulty: number): number {
    return this.speedAt(s + 250) * this.tuning.boostAmount * (this.tuning.rowSeconds + 0.3 * (1 - difficulty));
  }

  /** Make sure the course exists up to s, unless a boss is in the way. */
  extendTo(s: number): void {
    while (this.bossAt === null && this.cursor <= s) this.addSection();
  }

  /** Share of blocked space on a route. Lower is clearer. */
  clutter(route: -1 | 1): number {
    const rows = this.rows.filter((r) => r.route === route).slice(0, 5);
    if (rows.length === 0) return 0;
    return rows.reduce((n, r) => n + r.blocked.filter(Boolean).length, 0) / (rows.length * 9);
  }
}
