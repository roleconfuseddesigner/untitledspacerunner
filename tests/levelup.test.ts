import { describe, expect, it } from 'vitest';
import { noLevels, PATHS } from '../src/sim/upgrades';
import { OPEN_GUARD_MS, pathNews, settle, TapGuard } from '../src/ui/levelup';

const opened = () => {
  const guard = new TapGuard();
  guard.open(1000);
  return guard;
};
const LATER = 1000 + OPEN_GUARD_MS;

describe('choosing an upgrade', () => {
  it('takes a clean tap on a card, once', () => {
    const g = opened();
    g.down(1, 2, 100, 500, LATER);
    expect(g.up(1, 2, 104, 503)).toBe(2);
    expect(g.up(1, 2, 104, 503)).toBeNull();
  });

  it('ignores a touch that began before the screen, or too soon after it', () => {
    const g = opened();
    expect(g.up(1, 0, 100, 500)).toBeNull();
    g.down(1, 0, 100, 500, LATER - 1);
    expect(g.up(1, 0, 100, 500)).toBeNull();
  });

  it('ignores flicks, sliding to another card, and second fingers', () => {
    const g = opened();
    g.down(1, 0, 100, 500, LATER);
    expect(g.up(1, 0, 160, 500)).toBeNull();
    g.down(1, 0, 100, 500, LATER);
    expect(g.up(1, 1, 100, 505)).toBeNull();
    g.down(1, 0, 100, 500, LATER);
    g.down(2, 1, 100, 650, LATER);
    expect(g.up(1, 0, 100, 500)).toBeNull();
    expect(g.up(2, 1, 100, 650)).toBeNull();
  });

  it('starts guarding again for the next choice', () => {
    const g = opened();
    g.open(5000);
    expect(g.ready(5000 + OPEN_GUARD_MS - 1)).toBe(false);
    expect(g.ready(5000 + OPEN_GUARD_MS)).toBe(true);
  });

  it('says how close a path is to its bonus, and when a card unlocks it', () => {
    const levels = noLevels();
    expect(pathNews(levels, 'spread')).toMatchObject({ progress: '1/3', unlocks: '' });
    levels.rapid = 2;
    expect(pathNews(levels, 'spread')).toMatchObject({ progress: '', unlocks: PATHS.fire.bonus });
    levels.rapid = 3;
    expect(pathNews(levels, 'spread')).toMatchObject({ progress: '4/6', unlocks: '' });
    Object.assign(levels, { seeker: 3, focus: 3 });
    expect(pathNews(levels, 'spread')).toMatchObject({ progress: '', unlocks: '' });
    expect(pathNews(levels, 'repair')).toBeNull();
  });

  it('eases the game back to full speed', () => {
    expect(settle(0)).toBeCloseTo(0.35);
    expect(settle(0.4)).toBeGreaterThan(0.6);
    expect(settle(0.8)).toBe(1);
    expect(settle(Infinity)).toBe(1);
  });
});
