import { Combat } from './combat';
import { Course, LANE_X, LANE_Y, ROW_DEPTH, shapeHit, SHIP_HALF, type Block, type Row } from './course';
import { approach, clamp, easeOut } from './maths';
import type { Route } from './track';
import type { ControlMode, Tuning } from './tuning';

export const STEP_SECONDS = 1 / 120;
export const RESUME_CLEAR_SECONDS = 1;
export const SHIELDS = 3;
/** Time to recover after a hit. */
const RECOVER_SECONDS = 1.2;

export type Phase = 'ready' | 'running' | 'choosing' | 'paused' | 'crashed';

export type HurtBy = 'wall' | 'swarm' | 'shot' | 'beam';

interface Slide {
  from: number;
  to: number;
  time: number;
  duration: number;
}

const still = (): Slide => ({ from: 0, to: 0, time: 1, duration: 1 });
const slideValue = (a: Slide): number => a.from + (a.to - a.from) * easeOut(a.time / a.duration);

/** The block the ship hits, given the stretch it covered this step. */
export function hitsRow(row: Row, sFrom: number, sTo: number, x: number, y: number): Block | null {
  const reach = ROW_DEPTH / 2 + SHIP_HALF.z;
  if (row.cleared || sTo < row.s - reach || sFrom > row.s + reach) return null;
  return shapeHit(row, x, y, SHIP_HALF.x, SHIP_HALF.y);
}

export interface GameOptions {
  /** False for an empty track with only obstacles, used by fairness tests. */
  combat: boolean;
}

/** The whole game, with no graphics, clock or browser. Call step() at 120 Hz. */
export class Game {
  phase: Phase = 'ready';
  course: Course;
  combat: Combat;
  shields = SHIELDS;
  /** Times hurt this run. */
  hits = 0;
  /** What did it, for the crash screen. */
  lastHurt: HurtBy = 'wall';
  mode: ControlMode;
  s = 0;
  x = 0;
  y = 0;
  route: Route = 0;
  boost = 0;
  /** Seconds since this run began, not counting pauses. */
  time = 0;
  invulnerable = 0;
  dashCooldown = 0;
  /** Ship position one step ago, so drawing can blend between steps. */
  previous = { s: 0, x: 0, y: 0 };

  private lastSideFlick: -1 | 0 | 1 = 0;
  private nextRow = 0;
  private slideX = still();
  private slideY = still();
  private targetX = 0;
  private targetY = 0;
  /** Where the ship was aimed when this touch began, and how long ago. */
  private touch = { x: 0, y: 0, age: Infinity };
  private dash: { fromX: number; fromY: number; toX: number; toY: number; time: number } | null = null;

  constructor(seed: number, mode: ControlMode, public tuning: Tuning, private readonly options: GameOptions = { combat: true }) {
    this.mode = mode;
    this.course = new Course(seed, { ...tuning });
    this.combat = new Combat(seed, options.combat);
  }

  get maxShields(): number {
    return SHIELDS + this.combat.levels.plating + this.combat.tier('tank');
  }

  /** Whole metres flown. This is the score. */
  get distance(): number {
    return Math.floor(this.s);
  }

  get speed(): number {
    return this.course.speedAt(this.s) * (1 + this.boost * (this.course.boostAmount - 1));
  }

  /** Begin a fresh run at once. Used for the first start and every restart. */
  start(seed: number, mode: ControlMode = this.mode): void {
    this.reset(seed, mode);
    this.phase = 'running';
  }

  reset(seed: number, mode: ControlMode): void {
    this.mode = mode;
    this.course = new Course(seed, { ...this.tuning });
    this.combat = new Combat(seed, this.options.combat);
    this.shields = this.maxShields;
    this.hits = 0;
    this.lastHurt = 'wall';
    this.phase = 'ready';
    this.s = this.x = this.y = this.time = this.boost = 0;
    this.route = 0;
    this.invulnerable = this.dashCooldown = 0;
    this.lastSideFlick = 0;
    this.nextRow = 0;
    this.slideX = still();
    this.slideY = still();
    this.targetX = this.targetY = 0;
    this.touch = { x: 0, y: 0, age: Infinity };
    this.dash = null;
    this.previous = { s: 0, x: 0, y: 0 };
  }

  pause(): void {
    if (this.phase === 'running') this.phase = 'paused';
  }

  /** Carry on, with every obstacle in the next second removed. */
  resume(): void {
    if (this.phase === 'paused') this.carryOn();
  }

  /** Pick one of the three level-up cards and fly on. */
  choose(index: number): void {
    if (this.phase !== 'choosing' || !this.combat.choice?.offers[index]) return;
    this.combat.choose(index, this);
    this.carryOn();
  }

  /** Pay gold for three new cards. False if there isn't enough. */
  reroll(): boolean {
    return this.phase === 'choosing' && this.combat.reroll();
  }

  private carryOn(): void {
    const fastest = this.course.speedAt(this.s + 200) * this.course.boostAmount;
    const reach = ROW_DEPTH / 2 + SHIP_HALF.z;
    const until = this.s + fastest * RESUME_CLEAR_SECONDS + reach;
    this.course.extendTo(until);
    for (const row of this.course.rows) {
      if (row.s > until) break;
      if (row.s > this.s - reach) row.cleared = true;
    }
    this.combat.calm();
    this.invulnerable = Math.max(this.invulnerable, RESUME_CLEAR_SECONDS);
    this.phase = 'running';
  }

  /** Switch controls mid-run without moving the ship. */
  setMode(mode: ControlMode): void {
    if (mode === this.mode) return;
    this.mode = mode;
    this.dash = null;
    const c = Math.round(clamp(this.x / LANE_X, -1, 1));
    const r = Math.round(clamp(this.y / LANE_Y, -1, 1));
    this.slideX = { from: this.x, to: c * LANE_X, time: 0, duration: this.tuning.flickMoveTime };
    this.slideY = { from: this.y, to: r * LANE_Y, time: 0, duration: this.tuning.flickMoveTime };
    this.targetX = mode === 'combo' ? this.slideX.to : this.x;
    this.targetY = mode === 'combo' ? this.slideY.to : this.y;
    this.touch.age = Infinity;
  }

  /** A thumb has landed. Flicks in Combo are measured from here. */
  touchStart(): void {
    this.touch = { x: this.targetX, y: this.targetY, age: 0 };
  }

  /** A flick. dy is positive upwards. `quick` means it was the whole touch. */
  flick(dx: number, dy: number, quick = false): void {
    if (this.phase !== 'running') return;
    const sideways = Math.abs(dx) >= Math.abs(dy);
    if (sideways && dx !== 0) this.lastSideFlick = dx > 0 ? 1 : -1;
    if (this.mode === 'drag') this.startDash(dx, dy);
    else if (this.mode === 'combo') this.snap(dx, dy, sideways, quick);
    else this.hop(dx, dy, sideways);
    // After the move is set, so a flick shot fires at the new track.
    this.combat.flicked(this);
  }

  private hop(dx: number, dy: number, sideways: boolean): void {
    // A second flick mid-move simply extends the slide, so none are lost.
    const lane = sideways ? LANE_X : LANE_Y;
    const old = sideways ? this.slideX : this.slideY;
    const to = clamp(old.to + Math.sign(sideways ? dx : dy) * lane, -lane, lane);
    if (to === old.to) return;
    const slide = { from: slideValue(old), to, time: 0, duration: this.tuning.flickMoveTime };
    if (sideways) this.slideX = slide;
    else this.slideY = slide;
  }

  /** Thumb movement in screen pixels. dy is positive upwards. */
  steer(dx: number, dy: number): void {
    if (this.phase !== 'running' || this.mode === 'flick' || this.dash) return;
    const k = this.tuning.dragSensitivity;
    this.targetX = clamp(this.targetX + dx * k, -LANE_X, LANE_X);
    this.targetY = clamp(this.targetY + dy * k, -LANE_Y, LANE_Y);
  }

  /**
   * Combo's flick: land exactly on a track. A quick flick moves one track from
   * where the touch began, so the bit of sliding inside it never matters.
   * A flick at the end of a slide lands on the next track in its path.
   */
  private snap(dx: number, dy: number, sideways: boolean, quick: boolean): void {
    const from = quick ? this.touch : { x: this.targetX, y: this.targetY };
    // Already nearly on a track? Then a quick flick means the one beyond it.
    const slack = quick ? 0.3 : 0.02;
    const next = (at: number, lane: number, way: number): number =>
      clamp(way > 0 ? Math.ceil(at / lane + slack) : Math.floor(at / lane - slack), -1, 1) * lane;
    const nearest = (at: number, lane: number): number => clamp(Math.round(at / lane), -1, 1) * lane;
    this.targetX = sideways ? next(from.x, LANE_X, dx) : nearest(from.x, LANE_X);
    this.targetY = sideways ? nearest(from.y, LANE_Y) : next(from.y, LANE_Y, dy);
    const duration = this.tuning.flickMoveTime;
    this.slideX = { from: this.x, to: this.targetX, time: 0, duration };
    this.slideY = { from: this.y, to: this.targetY, time: 0, duration };
    this.touch.age = Infinity;
  }

  private startDash(dx: number, dy: number): void {
    const length = Math.hypot(dx, dy);
    if (length === 0 || this.dash || this.dashCooldown > 0) return;
    const reach = this.tuning.dashDistance / length;
    this.dash = {
      fromX: this.x,
      fromY: this.y,
      toX: clamp(this.x + dx * reach, -LANE_X, LANE_X),
      toY: clamp(this.y + dy * reach, -LANE_Y, LANE_Y),
      time: 0,
    };
    this.invulnerable = this.tuning.dashInvulnerable;
    this.dashCooldown = this.tuning.dashCooldown;
  }

  /** Where the ship is heading sideways, which is what the fork reads. */
  private get aimX(): number {
    if (this.mode === 'flick') return this.slideX.to;
    return this.dash ? this.dash.toX : this.targetX;
  }

  /** The track the ship is heading for: -1, 0 or 1. */
  get column(): -1 | 0 | 1 {
    return this.aimX < -LANE_X / 2 ? -1 : this.aimX > LANE_X / 2 ? 1 : 0;
  }

  /** Lose a shield, or the run if it was the last one. */
  hurt(by: HurtBy): void {
    if (this.invulnerable > 0 || this.combat.safe || this.phase !== 'running') return;
    this.hits++;
    this.lastHurt = by;
    if (!this.combat.covered()) this.shields--;
    this.invulnerable = RECOVER_SECONDS;
    this.combat.effects.push({ kind: 'hurt', d: 0, x: this.x, y: this.y, size: 1 });
    if (this.shields <= 0) this.phase = 'crashed';
  }

  get forkAhead(): boolean {
    return this.s >= this.course.forkNotice && this.s < this.course.fork.start;
  }

  /**
   * The route the ship would take right now. Side columns win. In the middle,
   * use the last sideways flick this run, else the clearer route.
   */
  get likelyRoute(): -1 | 1 {
    if (this.column !== 0) return this.column;
    if (this.lastSideFlick !== 0) return this.lastSideFlick;
    return this.course.clutter(-1) < this.course.clutter(1) ? -1 : 1;
  }

  /** Rows this ship can still meet, nearest first. */
  rowsAhead(until: number): Row[] {
    this.course.extendTo(until);
    const reach = ROW_DEPTH / 2 + SHIP_HALF.z;
    return this.course.rows.filter(
      (r) => r.s + reach >= this.s && r.s <= until && !r.cleared && (r.route === 0 || r.route === this.route),
    );
  }

  step(dt: number = STEP_SECONDS): void {
    if (this.phase !== 'running') return;
    this.previous = { s: this.s, x: this.x, y: this.y };
    this.time += dt;
    this.dashCooldown = Math.max(0, this.dashCooldown - dt);

    const target = this.course.boostAt(this.s) ? 1 : 0;
    this.boost += (target - this.boost) * approach(dt, target ? 0.3 : 0.5);
    this.s += this.speed * dt;

    if (this.route === 0 && this.previous.s < this.course.fork.start && this.s >= this.course.fork.start) {
      this.route = this.likelyRoute;
    }

    this.move(dt);
    this.course.extendTo(this.s + 1200);
    this.combat.step(dt, this);
    this.collide();
    this.invulnerable = Math.max(0, this.invulnerable - dt);
    if (this.phase === 'running' && this.combat.readyToChoose(this)) {
      this.combat.openChoice();
      this.phase = 'choosing';
    }
  }

  private move(dt: number): void {
    this.touch.age += dt;
    if (this.mode === 'flick') {
      for (const a of [this.slideX, this.slideY]) a.time = Math.min(a.duration, a.time + dt);
      this.x = slideValue(this.slideX);
      this.y = slideValue(this.slideY);
      return;
    }
    if (this.dash) {
      const d = this.dash;
      d.time += dt;
      const t = easeOut(d.time / this.tuning.dashTime);
      this.x = d.fromX + (d.toX - d.fromX) * t;
      this.y = d.fromY + (d.toY - d.fromY) * t;
      if (d.time >= this.tuning.dashTime) {
        this.targetX = this.x;
        this.targetY = this.y;
        this.dash = null;
      }
      return;
    }
    if (this.mode === 'combo' && this.slideX.time < this.slideX.duration) {
      // Snapping. A new slide of the thumb bends the move, with no jolt.
      this.slideX.to = this.targetX;
      this.slideY.to = this.targetY;
      for (const a of [this.slideX, this.slideY]) a.time = Math.min(a.duration, a.time + dt);
      this.x = slideValue(this.slideX);
      this.y = slideValue(this.slideY);
      return;
    }
    let toX = this.targetX;
    let toY = this.targetY;
    if (this.mode === 'combo' && this.touch.age < this.tuning.comboFlickTime) {
      // This may still turn out to be a flick, so don't overshoot its track.
      toX = clamp(toX, this.touch.x - LANE_X, this.touch.x + LANE_X);
      toY = clamp(toY, this.touch.y - LANE_Y, this.touch.y + LANE_Y);
    }
    const k = approach(dt, this.tuning.dragSmoothing);
    this.x += (toX - this.x) * k;
    this.y += (toY - this.y) * k;
  }

  private collide(): void {
    const reach = ROW_DEPTH / 2 + SHIP_HALF.z;
    const rows = this.course.rows;
    while (this.nextRow < rows.length && rows[this.nextRow]!.s + reach < this.previous.s) this.nextRow++;
    for (let i = this.nextRow; i < rows.length && rows[i]!.s - reach <= this.s; i++) {
      const row = rows[i]!;
      if (row.route !== 0 && row.route !== this.route) continue;
      const block = hitsRow(row, this.previous.s, this.s, this.x, this.y);
      if (!block && !row.cleared && this.previous.s < row.s && this.s >= row.s) this.combat.passedRow(row, this);
      if (!block || this.invulnerable > 0 || this.combat.phasing > 0) continue;
      if (this.combat.smash(this, Number.isFinite(block.hp))) this.combat.breakShape(block, row.s - this.s, true);
      else this.hurt('wall');
    }
  }
}
