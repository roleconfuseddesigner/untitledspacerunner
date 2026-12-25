import { describe, expect, it } from 'vitest';
import { LANE_X, LANE_Y, ROW_DEPTH, SHIP_HALF, type Block, type Row } from '../src/sim/course';
import { Game, hitsRow, STEP_SECONDS } from '../src/sim/game';
import { defaultTuning } from '../src/sim/tuning';
import { playRun } from './bot';

const block = (over: Partial<Block> = {}): Block => ({ c0: 0, c1: 0, r0: -1, r1: 1, hp: Infinity, flash: 0, ...over });
const row = (over: Partial<Row> = {}): Row => ({
  s: 100, route: 0, cleared: false, shapes: [block()], blocked: [], ...over,
});
const newGame = (mode: 'combo' | 'flick' | 'drag' = 'flick', seed = 1): Game => {
  const g = new Game(seed, mode, defaultTuning(), { combat: false });
  g.start(seed);
  return g;
};
const run = (g: Game, seconds: number): void => {
  for (let i = 0; i < Math.round(seconds / STEP_SECONDS); i++) g.step();
};
/** Remove obstacles so a test can fly freely. */
const clearAll = (g: Game): void => {
  g.course.extendTo(12000);
  g.course.rows.forEach((r) => (r.cleared = true));
};
const flyTo = (g: Game, s: number): void => {
  while (g.s < s && g.phase === 'running') g.step();
};

describe('collisions', () => {
  it('hits a block head on and misses in the next column', () => {
    expect(hitsRow(row(), 99, 100, 0, 0) !== null).toBe(true);
    expect(hitsRow(row(), 99, 100, LANE_X, 0) !== null).toBe(false);
  });

  it('covers a block spanning several cells with no holes', () => {
    const beam = row({ shapes: [block({ c0: -1, c1: 1, r0: 0, r1: 0 })] });
    for (let x = -LANE_X; x <= LANE_X; x += 0.1) expect(hitsRow(beam, 99, 100, x, 0) !== null).toBe(true);
    expect(hitsRow(beam, 99, 100, 0, LANE_Y) !== null).toBe(false);
  });

  it('only counts while the ship is alongside the block', () => {
    const reach = ROW_DEPTH / 2 + SHIP_HALF.z;
    expect(hitsRow(row(), 90, 100 - reach - 0.01, 0, 0) !== null).toBe(false);
    expect(hitsRow(row(), 100 + reach + 0.01, 110, 0, 0) !== null).toBe(false);
  });

  it('cannot jump through a block in one long step', () => {
    expect(hitsRow(row(), 50, 150, 0, 0) !== null).toBe(true);
  });

  it('ignores cleared rows', () => {
    expect(hitsRow(row({ cleared: true }), 99, 100, 0, 0) !== null).toBe(false);
  });

  it('costs one shield, then gives time to recover', () => {
    const g = newGame();
    clearAll(g);
    g.course.rows.splice(0, 2, row(), row({ s: 130 }));
    flyTo(g, 135);
    expect([g.shields, g.hits, g.phase]).toEqual([2, 1, 'running']);
  });

  it('ends the run on the last shield and freezes the score', () => {
    const g = newGame();
    g.shields = 1;
    clearAll(g);
    g.course.rows[0] = row();
    run(g, 5);
    expect(g.phase).toBe('crashed');
    const at = g.distance;
    run(g, 1);
    expect(g.distance).toBe(at);
  });

  it('ignores obstacles on the route not taken', () => {
    const g = newGame();
    clearAll(g);
    g.course.rows[0] = row({ route: 1 });
    run(g, 5);
    expect(g.phase).toBe('running');
  });
});

describe('scoring and speed', () => {
  it('scores whole metres flown', () => {
    const g = newGame();
    clearAll(g);
    run(g, 2);
    expect(g.distance).toBe(Math.floor(g.s));
    expect(g.distance).toBeGreaterThan(80);
  });

  it('speeds up with distance, up to the top speed', () => {
    const g = newGame();
    let last = 0;
    for (let s = 0; s < 40000; s += 500) {
      const v = g.course.speedAt(s);
      expect(v).toBeGreaterThan(last);
      expect(v).toBeLessThanOrEqual(g.tuning.topSpeed);
      last = v;
    }
  });

  it('gives the same run for the same seed and inputs', () => {
    const a = playRun(42, 'flick', defaultTuning(), 3000, 300);
    const b = playRun(42, 'flick', defaultTuning(), 3000, 300);
    expect([a.s, a.x, a.y, a.route, a.time]).toEqual([b.s, b.x, b.y, b.route, b.time]);
    expect(a.course.rows).toEqual(b.course.rows);
  });

  it('boosts at some point on every course', () => {
    for (let seed = 1; seed < 30; seed++) {
      const g = newGame('flick', seed);
      let dives = 0;
      for (let s = g.course.fork.end; s < 8000; s += 10) if (g.course.boostAt(s)) dives++;
      expect(dives).toBeGreaterThan(5);
      expect(g.course.boostAt(g.course.fork.start + 5)).toBe(true);
    }
  });
});

describe('restart and pause', () => {
  it('restarts with everything back to the beginning', () => {
    const g = playRun(3, 'flick', defaultTuning(), 9000, 1e9);
    expect(g.phase).toBe('crashed');
    g.start(4);
    const fresh = newGame('flick', 4);
    expect(JSON.stringify(g)).toBe(JSON.stringify(fresh));
    expect(g.phase).toBe('running');
  });

  it('builds a new course in well under a second', () => {
    const g = newGame();
    const t = performance.now();
    for (let i = 0; i < 20; i++) g.start(i);
    expect((performance.now() - t) / 20).toBeLessThan(100);
  });

  it('does not move while paused', () => {
    const g = newGame();
    run(g, 1);
    g.pause();
    const s = g.s;
    run(g, 5);
    g.flick(1, 0);
    expect(g.s).toBe(s);
  });

  it('gives at least one second of clear space on resume, wherever you pause', () => {
    for (let seed = 1; seed <= 15; seed++) {
      for (const mode of ['combo', 'flick', 'drag'] as const) {
        for (const at of [100, 900, 2500, 6000]) {
          const g = playRun(seed, mode, defaultTuning(), at, 300);
          g.pause();
          g.resume();
          const resumed = g.s;
          run(g, 1);
          expect(g.phase).toBe('running');
          expect(g.course.rows.some((r) => !r.cleared && r.s - ROW_DEPTH / 2 - SHIP_HALF.z < g.s && r.s > resumed)).toBe(false);
        }
      }
    }
  });
});

describe('flick controls', () => {
  it('snaps one position per flick and stops at the edge', () => {
    const g = newGame();
    clearAll(g);
    g.flick(30, 2);
    run(g, 0.3);
    expect(g.x).toBeCloseTo(LANE_X);
    g.flick(30, 2);
    run(g, 0.3);
    expect(g.x).toBeCloseTo(LANE_X);
    g.flick(0, 30);
    run(g, 0.3);
    expect(g.y).toBeCloseTo(LANE_Y);
  });

  it('keeps a second flick made mid-move', () => {
    const g = newGame();
    clearAll(g);
    g.flick(-30, 0);
    run(g, 0.3);
    g.flick(30, 0);
    run(g, 0.05);
    g.flick(30, 0);
    run(g, 0.3);
    expect(g.x).toBeCloseTo(LANE_X);
  });
});

describe('drag controls', () => {
  it('follows the thumb and stays in bounds', () => {
    const g = newGame('drag');
    clearAll(g);
    g.steer(40, 20);
    run(g, 0.5);
    expect(g.x).toBeCloseTo(40 * g.tuning.dragSensitivity);
    expect(g.y).toBeCloseTo(20 * g.tuning.dragSensitivity);
    g.steer(5000, -5000);
    run(g, 0.5);
    expect([g.x, g.y]).toEqual([expect.closeTo(LANE_X), expect.closeTo(-LANE_Y)]);
  });

  it('passes through a block while dashing, then waits before the next dash', () => {
    const g = newGame('drag');
    clearAll(g);
    g.course.rows[0] = row({ s: 60, shapes: [block({ c0: -1, c1: 1 })] });
    flyTo(g, 54);
    g.flick(50, 0);
    expect(g.invulnerable).toBeGreaterThan(0);
    run(g, 0.4);
    expect(g.phase).toBe('running');
    expect(g.invulnerable).toBe(0);
    g.flick(-50, 0);
    expect(g.invulnerable).toBe(0);
    run(g, 0.5);
    g.flick(-50, 0);
    expect(g.invulnerable).toBeGreaterThan(0);
  });

  it('crashes into the same block without a dash', () => {
    const g = newGame('drag');
    g.shields = 1;
    clearAll(g);
    g.course.rows[0] = row({ s: 60 });
    run(g, 2);
    expect(g.phase).toBe('crashed');
  });

  it('can switch mode mid-run without the ship jumping', () => {
    const g = newGame('drag');
    clearAll(g);
    g.steer(60, 0);
    run(g, 0.5);
    const x = g.x;
    g.setMode('flick');
    g.step();
    expect(Math.abs(g.x - x)).toBeLessThan(0.5);
    run(g, 0.5);
    expect(g.x).toBeCloseTo(LANE_X);
  });
});

describe('fork', () => {
  const atFork = (mode: 'flick' | 'drag', seed: number, act: (g: Game) => void): Game => {
    const g = newGame(mode, seed);
    clearAll(g);
    act(g);
    flyTo(g, g.course.fork.start + 1);
    return g;
  };

  it('is signposted at least 2 seconds ahead, on every course and at top speed', () => {
    const fast = { ...defaultTuning(), startSpeed: 80, topSpeed: 130, boostAmount: 1.8 };
    for (const t of [defaultTuning(), fast]) {
      for (let seed = 1; seed <= 40; seed++) {
        const g = new Game(seed, 'flick', t, { combat: false });
        g.start(seed);
        clearAll(g);
        while (!g.forkAhead) g.step();
        const shown = g.time;
        while (g.route === 0) {
          expect(g.forkAhead || g.s >= g.course.fork.start).toBe(true);
          g.step();
        }
        expect(g.time - shown).toBeGreaterThanOrEqual(2);
      }
    }
  });

  it('follows the side column', () => {
    expect(atFork('flick', 1, (g) => g.flick(-1, 0)).route).toBe(-1);
    expect(atFork('flick', 1, (g) => g.flick(1, 0)).route).toBe(1);
    expect(atFork('drag', 1, (g) => g.steer(-80, 0)).route).toBe(-1);
  });

  it('uses the last sideways flick in the middle column, ignoring up and down', () => {
    const left = atFork('flick', 1, (g) => { g.flick(1, 0); g.flick(-1, 0); g.flick(0, 1); });
    expect([left.x, left.route]).toEqual([expect.closeTo(0), -1]);
    const right = atFork('flick', 1, (g) => { g.flick(-1, 0); g.flick(1, 0); g.flick(0, -1); });
    expect(right.route).toBe(1);
  });

  it('otherwise picks the clearer route', () => {
    const seen = new Set<number>();
    for (let seed = 1; seed <= 30; seed++) {
      const g = atFork('flick', seed, () => {});
      const other = g.route === 1 ? -1 : 1;
      expect(g.course.clutter(g.route as -1 | 1)).toBeLessThanOrEqual(g.course.clutter(other));
      seen.add(g.route);
    }
    expect(seen.size).toBe(2);
  });

  it('forgets the last flick after a restart', () => {
    const seed = Array.from({ length: 30 }, (_, i) => i + 1).find((n) => {
      const c = newGame('flick', n).course;
      return c.clutter(-1) < c.clutter(1);
    })!;
    const g = newGame('flick', seed);
    g.flick(1, 0);
    g.start(seed);
    expect(g.likelyRoute).toBe(-1);
  });

  it('shows the route it will actually take', () => {
    const g = newGame();
    clearAll(g);
    let shown = 0;
    while (g.route === 0) {
      shown = g.likelyRoute;
      g.step();
    }
    expect(g.route).toBe(shown);
  });
});
