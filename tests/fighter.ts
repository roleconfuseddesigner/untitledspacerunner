import { cellIndex, LANE_X, LANE_Y } from '../src/sim/course';
import { Game } from '../src/sim/game';
import { GestureReader } from '../src/sim/gesture';
import { Rng } from '../src/sim/rng';
import type { ControlMode, Tuning } from '../src/sim/tuning';
import { OFFERS, pathLevel, type PathId } from '../src/sim/upgrades';

const SCREEN = { height: 932, homeArea: 34 };
const STROKE_MS = 60;

export interface FightOptions {
  reactionMs?: number;
  betweenMs?: number;
  /** Chance of simply not noticing a danger. */
  careless?: number;
  /** False for a player who dodges but never lines up a shot. */
  aims?: boolean;
  maxSeconds?: number;
  mode?: ControlMode;
  /** The path this player prefers. Without one, they mix. */
  build?: PathId;
}

export interface FightResult {
  game: Game;
  seconds: number;
  firstBoss: { met: number; beaten: number } | null;
  hits: number[];
  /** When each level-up came. */
  levels: number[];
  causes: string[];
}

/**
 * Plays the full game with human limits: it sees, waits out a reaction delay,
 * then flicks one track at a time through the real gesture code.
 */
export function fight(seed: number, tuning: Tuning, options: FightOptions = {}): FightResult {
  const { reactionMs = 300, betweenMs = 220, careless = 0.12, aims = true, maxSeconds = 420, mode = 'combo', build } = options;
  const game = new Game(seed, mode, tuning);
  const rng = new Rng(seed * 31 + 5);
  const thumb = new GestureReader(() => ({ mode, tuning }), (e) => {
    if (e.type === 'touch') game.touchStart();
    if (e.type === 'flick') game.flick(e.dx, e.dy, e.quick);
    if (e.type === 'steer') game.steer(e.dx, e.dy);
  });
  game.start(seed);
  const at = { c: 0, r: 0 };
  const plans: { when: number; c: number; r: number }[] = [];
  let goal = { c: 0, r: 0 };
  let stroke: { dx: number; dy: number; start: number } | null = null;
  let ready = 0;
  let nextLook = 0;
  let ignore = -1;
  let taken = 0;
  const result: FightResult = { game, seconds: 0, firstBoss: null, hits: [], levels: [], causes: [] };

  let fidget = 1;
  while ((game.phase === 'running' || game.phase === 'choosing') && game.time < maxSeconds) {
    const now = game.time * 1000;
    if (game.phase === 'choosing') {
      const { choice, gold, rerollCost, levels } = game.combat;
      // Look again if nothing suits and there is money to spare.
      const suits = !build || choice!.offers.some((id) => OFFERS[id].path === build) || choice!.fusions.some(Boolean);
      if (!suits && gold > rerollCost * (levels.hoard > 0 ? 8 : 2) && game.reroll()) continue;
      game.choose(pickCard(game, build, rng));
      continue;
    }
    if (now >= nextLook) {
      nextLook = now + 100;
      if (rng.next() < careless * 0.1) ignore = now + 900;
      plans.push({ when: now + reactionMs, ...choose(game, at, now < ignore, aims) });
    }
    while (plans.length && plans[0]!.when <= now) goal = plans.shift()!;
    if (stroke) {
      const t = Math.min(1, (now - stroke.start) / STROKE_MS);
      const x = 215 + stroke.dx * 60 * t;
      const y = 600 - stroke.dy * 60 * t;
      if (t < 1) thumb.move(1, x, y, now);
      else {
        thumb.up(1, x, y, now);
        stroke = null;
      }
    } else if (now >= ready) {
      const dx = Math.sign(goal.c - at.c);
      let dy = dx === 0 ? Math.sign(goal.r - at.r) : 0;
      // With Flick shot, people flick for the joy of it when it looks clear.
      if (!dx && !dy && aims && game.combat.levels.flick > 0 && game.combat.enemies.length > 0) {
        if (at.r + fidget > 1 || at.r + fidget < -1) fidget = -fidget;
        if (clearAt(game, at.c, at.r + fidget)) dy = fidget;
      }
      if (dx || dy) {
        stroke = { dx, dy, start: now };
        at.c += dx;
        at.r += dy;
        ready = now + betweenMs;
        thumb.down(1, 215, 600, now, SCREEN);
      }
    }
    const hits = game.hits;
    game.step();
    if (game.hits > hits) result.causes.push(game.lastHurt);
    if (game.hits > hits) result.hits.push(Math.round(game.time));
    if (game.combat.upgradesTaken > taken) {
      taken = game.combat.upgradesTaken;
      result.levels.push(Math.round(game.time));
    }
    if (game.combat.boss && !result.firstBoss) result.firstBoss = { met: game.time, beaten: 0 };
    if (result.firstBoss && !result.firstBoss.beaten && game.combat.bossesBeaten > 0) result.firstBoss.beaten = game.time;
  }
  result.seconds = game.time;
  return result;
}

/** Fusions first, then the favourite path, then whatever. */
function pickCard(game: Game, build: PathId | undefined, rng: Rng): number {
  const { offers, fusions } = game.combat.choice!;
  const score = (i: number): number => {
    const path = OFFERS[offers[i]!].path;
    const loyal = build ? (path === build ? 3 : 0) : path ? 0.3 * pathLevel(game.combat.levels, path) : 0;
    return loyal + (fusions[i] ? 2 : 0) + (path ? 0.5 : 0) + rng.next();
  };
  return [0, 1, 2].sort((a, b) => score(b) - score(a))[0]!;
}

function clearAt(game: Game, c: number, r: number): boolean {
  const row = game.rowsAhead(game.s + game.speed * 1.3)[0];
  if (row?.blocked[cellIndex(c, r)]) return false;
  if (game.combat.beams.some((b) => b.lanes.includes(b.axis === 'x' ? c : r))) return false;
  const x = c * LANE_X;
  const y = r * LANE_Y;
  return !game.combat.enemies.some((e) => e.kind === 'swarm' && e.d > 0 && e.d < 40 && Math.hypot(e.x - x, e.y - y) < 3) &&
    !game.combat.bullets.some((b) => Math.abs(b.x + b.vx * 0.5 - x) < 2 && Math.abs(b.y + b.vy * 0.5 - y) < 1.6 && b.d < 30);
}

/** Scores all nine spots for danger first, then for targets. */
function choose(game: Game, at: { c: number; r: number }, careless: boolean, aims: boolean): { c: number; r: number } {
  const { combat } = game;
  let best = { ...at };
  let bestScore = -Infinity;
  const rows = game.rowsAhead(game.s + game.speed * 1.5);
  for (let c = -1; c <= 1; c++) {
    for (let r = -1; r <= 1; r++) {
      const x = c * LANE_X;
      const y = r * LANE_Y;
      let score = -0.4 * (Math.abs(c - at.c) + Math.abs(r - at.r));
      if (!careless) {
        const row = rows[0];
        if (row?.blocked[cellIndex(c, r)]) score -= 60;
        for (const b of combat.bullets) {
          const time = b.d / -b.vd;
          if (time > 0 && time < 1.1 && Math.abs(b.x + b.vx * time - x) < 1.9 && Math.abs(b.y + b.vy * time - y) < 1.4) score -= 40;
        }
        for (const e of combat.enemies) {
          if (e.kind === 'swarm' && e.d > 0 && e.d < 48 && Math.abs(e.x - x) < 2.4 && Math.abs(e.y - y) < 2.2) score -= 30;
        }
        for (const b of combat.beams) if (b.lanes.includes(b.axis === 'x' ? c : r)) score -= 80;
      }
      if (aims) {
        for (const e of combat.enemies) {
          if (!e.shut && !e.leaving && e.d < 150 && Math.abs(e.x - x) < 2.2) score += e.kind === 'swarm' ? 1.5 : e.kind === 'cargo' ? 4 : 3;
        }
        for (const p of combat.pickups) {
          if (p.d > 5 && p.d < 60 && Math.abs(p.x - x) < 2 && Math.abs(p.y - y) < 2) score += 0.8;
        }
      }
      const { door } = combat;
      if (aims && door && door.s - game.s < game.speed * 2.5 && c === door.lane) score += 4;
      const p = combat.power;
      if (aims && p && p.s - game.s < game.speed * 1.6 && Math.abs(p.x - x) < 1 && Math.abs(p.y - y) < 1) score += 5;
      if (score > bestScore) {
        bestScore = score;
        best = { c, r };
      }
    }
  }
  return best;
}
