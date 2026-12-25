import { cellIndex, LANE_X, LANE_Y, ROW_DEPTH, SHIP_HALF, type Row } from '../src/sim/course';
import { Game, STEP_SECONDS } from '../src/sim/game';
import { GestureReader } from '../src/sim/gesture';
import type { ControlMode, Tuning } from '../src/sim/tuning';

const SCREEN = { height: 932, homeArea: 34 };
const STROKE_MS = 60;
const BETWEEN_FLICKS_MS = 200;
const THUMB_PX_PER_MS = 0.9;

/**
 * A player with human limits. It only starts to consider a row once the one
 * before is behind it, waits out its reaction delay, then uses a simulated
 * thumb through the real gesture code. Never dashes.
 */
export class Bot {
  private readonly thumb: GestureReader;
  private row: Row | null = null;
  private noticedAt = 0;
  private goal = { c: 0, r: 0 };
  private at = { c: 0, r: 0 };
  private stroke: { dx: number; dy: number; start: number } | null = null;
  private readyAt = 0;
  private pos = { x: 215, y: 600 };
  private holding = false;
  private id = 0;

  constructor(private readonly game: Game, private readonly reactionMs: number, private readonly style: 'flick' | 'drag' = game.mode === 'drag' ? 'drag' : 'flick') {
    this.thumb = new GestureReader(
      () => ({ mode: game.mode, tuning: game.tuning }),
      (e) => {
        if (e.type === 'touch') game.touchStart();
        if (e.type === 'flick') game.flick(e.dx, e.dy, e.quick);
        if (e.type === 'steer') game.steer(e.dx, e.dy);
      },
    );
  }

  update(now: number): void {
    const { game } = this;
    const reach = ROW_DEPTH / 2 + SHIP_HALF.z;
    const next = game.rowsAhead(game.s + 420).find((r) => r.s + reach > game.s) ?? null;
    if (next !== this.row) {
      this.row = next;
      this.noticedAt = now;
    }
    if (this.row && now - this.noticedAt >= this.reactionMs) this.goal = this.nearestGap(this.row);
    if (this.style === 'flick') this.flickTowardsGoal(now);
    else this.dragTowardsGoal(now);
  }

  private nearestGap(row: Row): { c: number; r: number } {
    let best = this.goal;
    let cost = Infinity;
    for (let r = -1; r <= 1; r++) {
      for (let c = -1; c <= 1; c++) {
        const d = Math.abs(c - this.goal.c) + Math.abs(r - this.goal.r);
        if (!row.blocked[cellIndex(c, r)] && d < cost) {
          best = { c, r };
          cost = d;
        }
      }
    }
    return best;
  }

  private flickTowardsGoal(now: number): void {
    if (this.stroke) {
      const t = Math.min(1, (now - this.stroke.start) / STROKE_MS);
      const x = 215 + this.stroke.dx * 60 * t;
      const y = 600 - this.stroke.dy * 60 * t;
      if (t < 1) return this.thumb.move(this.id, x, y, now);
      this.thumb.up(this.id, x, y, now);
      this.stroke = null;
    }
    if (now < this.readyAt) return;
    const dx = Math.sign(this.goal.c - this.at.c);
    const dy = dx === 0 ? Math.sign(this.goal.r - this.at.r) : 0;
    if (dx === 0 && dy === 0) return;
    this.stroke = { dx, dy, start: now };
    this.at = { c: this.at.c + dx, r: this.at.r + dy };
    this.readyAt = now + BETWEEN_FLICKS_MS;
    this.thumb.down(++this.id, 215, 600, now, SCREEN);
  }

  private dragTowardsGoal(now: number): void {
    if (!this.holding) this.holding = this.thumb.down(1, this.pos.x, this.pos.y, now, SCREEN);
    const k = this.game.tuning.dragSensitivity;
    const wantX = 215 + (this.goal.c * LANE_X) / k;
    const wantY = 600 - (this.goal.r * LANE_Y) / k;
    const dx = wantX - this.pos.x;
    const dy = wantY - this.pos.y;
    const d = Math.hypot(dx, dy);
    if (d < 0.01) return;
    const move = Math.min(1, (THUMB_PX_PER_MS * STEP_SECONDS * 1000) / d);
    this.pos = { x: this.pos.x + dx * move, y: this.pos.y + dy * move };
    this.thumb.move(1, this.pos.x, this.pos.y, now);
  }
}

export function playRun(seed: number, mode: ControlMode, tuning: Tuning, metres: number, reactionMs: number, style?: 'flick' | 'drag'): Game {
  const game = new Game(seed, mode, tuning, { combat: false });
  const bot = new Bot(game, reactionMs, style);
  game.start(seed);
  while (game.phase === 'running' && game.s < metres) {
    // No enemies here, so the boss would never fall. Carry straight on.
    if (game.course.bossAt !== null) game.course.release(game.course.bossAt);
    bot.update(game.time * 1000);
    game.step();
  }
  return game;
}
