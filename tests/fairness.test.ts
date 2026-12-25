import { describe, expect, it } from 'vitest';
import { Course, MAX_MOVES, movesToGap, PATTERNS, ROW_DEPTH, SHIP_HALF } from '../src/sim/course';
import { defaultTuning, TUNING_FIELDS, type Tuning } from '../src/sim/tuning';
import { playRun } from './bot';

const REACTION_MS = 300;
const seeds = (n: number): number[] => Array.from({ length: n }, (_, i) => i * 7919 + 1);
const field = (key: keyof Tuning) => TUNING_FIELDS.find((f) => f.key === key)!;

describe('fairness', () => {
  it('has a gap within two moves of every position, in every pattern', () => {
    for (const p of PATTERNS) {
      for (let c = -1; c <= 1; c++) {
        for (let r = -1; r <= 1; r++) expect(movesToGap(p.blocked, c, r)).toBeLessThanOrEqual(MAX_MOVES);
      }
    }
  });

  it('leaves time to react and move twice between any two rows at boosted speed', () => {
    const t = defaultTuning();
    const needed = REACTION_MS / 1000 + 0.2 + 0.06 + t.flickMoveTime;
    for (const seed of seeds(60)) {
      const course = new Course(seed, t);
      course.extendTo(15000);
      for (const route of [-1, 1]) {
        const rows = course.rows.filter((r) => r.route === 0 || r.route === route);
        for (let i = 1; i < rows.length; i++) {
          const metres = rows[i]!.s - rows[i - 1]!.s - ROW_DEPTH - SHIP_HALF.z * 2;
          const boosted = [0, 0.5, 1].some((k) => course.boostAt(rows[i - 1]!.s + metres * k));
          const fastest = course.speedAt(rows[i]!.s) * (boosted ? t.boostAmount : 1);
          expect(metres / fastest).toBeGreaterThan(needed);
        }
      }
    }
  });

  for (const [name, mode, style] of [
    ['flick', 'flick', 'flick'], ['drag', 'drag', 'drag'],
    ['combo, flicking', 'combo', 'flick'], ['combo, sliding', 'combo', 'drag'],
  ] as const) {
    it(`${name}: a player with 300 ms reactions survives 12 km on 40 courses`, () => {
      for (const seed of seeds(40)) {
        const game = playRun(seed, mode, defaultTuning(), 12000, REACTION_MS, style);
        expect({ seed, phase: game.phase, at: game.distance }).toMatchObject({ phase: 'running' });
      }
    }, 60_000);

    it(`${name}: survives at top speed from the first metre`, () => {
      const t = { ...defaultTuning(), startSpeed: defaultTuning().topSpeed, rampDistance: 500 };
      for (const seed of seeds(40)) {
        const game = playRun(seed, mode, t, 12000, REACTION_MS, style);
        expect({ seed, phase: game.phase, at: game.distance }).toMatchObject({ phase: 'running' });
      }
    }, 60_000);

    it(`${name}: survives the hardest speed settings in the tuning panel`, () => {
      const t: Tuning = {
        ...defaultTuning(),
        startSpeed: field('startSpeed').max, topSpeed: field('topSpeed').max,
        rampDistance: field('rampDistance').min, boostAmount: field('boostAmount').max,
        rowSeconds: field('rowSeconds').min,
      };
      for (const seed of seeds(20)) {
        const game = playRun(seed, mode, t, 12000, REACTION_MS, style);
        expect({ seed, phase: game.phase, at: game.distance }).toMatchObject({ phase: 'running' });
      }
    }, 60_000);
  }

  it('is a real test: a very slow player does crash', () => {
    const crashed = seeds(10).filter((s) => playRun(s, 'flick', defaultTuning(), 12000, 1200).phase === 'crashed');
    expect(crashed.length).toBeGreaterThan(5);
  });

  it('never lets a parked ship survive for long', () => {
    for (const seed of seeds(40)) expect(playRun(seed, 'flick', defaultTuning(), 5000, 1e9).phase).toBe('crashed');
  });
});
