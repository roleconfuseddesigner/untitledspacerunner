import { BLOCK_HALF_X, BLOCK_HALF_Y, Course, LANE_X, LANE_Y, ROW_DEPTH, SHIP_HALF, type Row } from './course';
import { approach, clamp, easeOut } from './maths';
import type { Route } from './track';
import type { ControlMode, Tuning } from './tuning';

export const STEP_SECONDS = 1 / 120;
export const RESUME_CLEAR_SECONDS = 1;

export type Phase = 'ready' | 'running' | 'paused' | 'crashed';

interface Slide {
  from: number;
  to: number;
  time: number;
  duration: number;
}

const still = (): Slide => ({ from: 0, to: 0, time: 1, duration: 1 });
const slideValue = (a: Slide): number => a.from + (a.to - a.from) * easeOut(a.time / a.duration);

/** Do ship and row overlap, given the stretch the ship covered this step? */
export function hitsRow(row: Row, sFrom: number, sTo: number, x: number, y: number): boolean {
  const reach = ROW_DEPTH / 2 + SHIP_HALF.z;
  if (row.cleared || sTo < row.s - reach || sFrom > row.s + reach) return false;
  return row.shapes.some((h) => {
    const left = h.c0 * LANE_X - BLOCK_HALF_X - SHIP_HALF.x;
    const right = h.c1 * LANE_X + BLOCK_HALF_X + SHIP_HALF.x;
    const low = h.r0 * LANE_Y - BLOCK_HALF_Y - SHIP_HALF.y;
    const high = h.r1 * LANE_Y + BLOCK_HALF_Y + SHIP_HALF.y;
    return x > left && x < right && y > low && y < high;
  });
}

/** The whole game, with no graphics, clock or browser. Call step() at 120 Hz. */
export class Game {
  phase: Phase = 'ready';
  course: Course;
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
  private dash: { fromX: number; fromY: number; toX: number; toY: number; time: number } | null = null;

  constructor(seed: number, mode: ControlMode, public tuning: Tuning) {
    this.mode = mode;
    this.course = new Course(seed, { ...tuning });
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
    this.phase = 'ready';
    this.s = this.x = this.y = this.time = this.boost = 0;
    this.route = 0;
    this.invulnerable = this.dashCooldown = 0;
    this.lastSideFlick = 0;
    this.nextRow = 0;
    this.slideX = still();
    this.slideY = still();
    this.targetX = this.targetY = 0;
    this.dash = null;
    this.previous = { s: 0, x: 0, y: 0 };
  }

  pause(): void {
    if (this.phase === 'running') this.phase = 'paused';
  }

  /** Carry on, with every obstacle in the next second removed. */
  resume(): void {
    if (this.phase !== 'paused') return;
    const fastest = this.course.speedAt(this.s + 200) * this.course.boostAmount;
    const reach = ROW_DEPTH / 2 + SHIP_HALF.z;
    const until = this.s + fastest * RESUME_CLEAR_SECONDS + reach;
    this.course.extendTo(until);
    for (const row of this.course.rows) {
      if (row.s > until) break;
      if (row.s > this.s - reach) row.cleared = true;
    }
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
    this.targetX = this.x;
    this.targetY = this.y;
  }

  /** A flick. dy is positive upwards. */
  flick(dx: number, dy: number): void {
    if (this.phase !== 'running') return;
    const sideways = Math.abs(dx) >= Math.abs(dy);
    if (sideways && dx !== 0) this.lastSideFlick = dx > 0 ? 1 : -1;
    if (this.mode === 'drag') return this.startDash(dx, dy);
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
    if (this.phase !== 'running' || this.mode !== 'drag' || this.dash) return;
    const k = this.tuning.dragSensitivity;
    this.targetX = clamp(this.targetX + dx * k, -LANE_X, LANE_X);
    this.targetY = clamp(this.targetY + dy * k, -LANE_Y, LANE_Y);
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

  get forkAhead(): boolean {
    return this.s >= this.course.forkNotice && this.s < this.course.fork.start;
  }

  /**
   * The route the ship would take right now. Side columns win. In the middle,
   * use the last sideways flick this run, else the clearer route.
   */
  get likelyRoute(): -1 | 1 {
    if (this.aimX < -LANE_X / 2) return -1;
    if (this.aimX > LANE_X / 2) return 1;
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
    this.collide();
    this.invulnerable = Math.max(0, this.invulnerable - dt);
  }

  private move(dt: number): void {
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
    const k = approach(dt, this.tuning.dragSmoothing);
    this.x += (this.targetX - this.x) * k;
    this.y += (this.targetY - this.y) * k;
  }

  private collide(): void {
    const reach = ROW_DEPTH / 2 + SHIP_HALF.z;
    this.course.extendTo(this.s + 50);
    const rows = this.course.rows;
    while (this.nextRow < rows.length && rows[this.nextRow]!.s + reach < this.previous.s) this.nextRow++;
    if (this.invulnerable > 0) return;
    for (let i = this.nextRow; i < rows.length && rows[i]!.s - reach <= this.s; i++) {
      const row = rows[i]!;
      if (row.route !== 0 && row.route !== this.route) continue;
      if (hitsRow(row, this.previous.s, this.s, this.x, this.y)) {
        this.phase = 'crashed';
        return;
      }
    }
  }
}
