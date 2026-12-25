import { describe, expect, it } from 'vitest';
import { defaultTuning } from '../src/sim/tuning';
import { fight, type FightOptions } from './fighter';

// Wide limits on purpose. These catch a change that breaks the game's shape,
// not small tuning. Only people can say whether it is fun.
const SEEDS = 24;
const play = (options: FightOptions) =>
  Array.from({ length: SEEDS }, (_, i) => fight(i + 1, defaultTuning(), { maxSeconds: 230, ...options }));
const mean = (n: number[]): number => n.reduce((a, b) => a + b, 0) / n.length;

describe('balance', () => {
  it('a beginner gets a real run, but not an endless one', () => {
    const runs = play({ careless: 0.6, reactionMs: 420, betweenMs: 300 });
    const seconds = mean(runs.map((r) => r.seconds));
    expect(seconds).toBeGreaterThan(90);
    expect(seconds).toBeLessThan(215);
  }, 40_000);

  it('most average players meet the boss, about two and a half minutes in', () => {
    const runs = play({ careless: 0.25, reactionMs: 340 });
    const met = runs.flatMap((r) => (r.firstBoss ? [r.firstBoss.met] : []));
    expect(met.length).toBeGreaterThan(SEEDS * 0.5);
    expect(mean(met)).toBeGreaterThan(130);
    expect(mean(met)).toBeLessThan(200);
    expect(mean(runs.map((r) => r.levels.length))).toBeGreaterThan(6);
  }, 40_000);

  it.each(['fire', 'agility', 'tank', 'salvage'] as const)('%s can beat the boss, and it takes a while', (build) => {
    const runs = play({ careless: 0.03, reactionMs: 270, betweenMs: 190, build });
    const fights = runs.flatMap((r) => (r.firstBoss?.beaten ? [r.firstBoss.beaten - r.firstBoss.met] : []));
    expect(fights.length).toBeGreaterThan(SEEDS * 0.6);
    expect(mean(fights)).toBeGreaterThan(15);
    expect(mean(fights)).toBeLessThan(60);
  }, 40_000);

  it('lining up shots clearly beats only dodging', () => {
    const rate = (aims: boolean): number => {
      const runs = play({ careless: 0.25, reactionMs: 340, aims, maxSeconds: 150 });
      return mean(runs.map((r) => r.game.combat.kills / r.seconds));
    };
    expect(rate(true)).toBeGreaterThan(rate(false) * 1.15);
  }, 60_000);
});
