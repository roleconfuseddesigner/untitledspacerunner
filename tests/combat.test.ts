import { describe, expect, it } from 'vitest';
import { LANE_X, LANE_Y } from '../src/sim/course';
import { Game, SHIELDS } from '../src/sim/game';
import { Rng } from '../src/sim/rng';
import { defaultTuning } from '../src/sim/tuning';
import { ALL, completes, GUNS, hasFusion, HULL, makeOffers, MAX_LEVEL, noLevels } from '../src/sim/upgrades';
import { BEAM_WARN } from '../src/sim/combat';
import { fight } from './fighter';

const start = (seed = 7): Game => {
  const g = new Game(seed, 'combo', defaultTuning());
  g.start(seed);
  return g;
};
const run = (g: Game, seconds: number, each?: () => void): void => {
  for (let i = 0; i < seconds * 120 && g.phase === 'running'; i++) {
    g.step();
    each?.();
  }
};
/** Nothing in the way, so one rule can be watched on its own. */
const quiet = (g: Game): Game => {
  g.course.rows.length = 0;
  g.course.waves.length = 0;
  g.course.slots.length = 0;
  return g;
};
const toBoss = (seed: number): Game => {
  const g = start(seed);
  for (let s = 0; g.course.bossAt === null; s += 500) g.course.extendTo(s);
  g.s = g.course.bossAt;
  g.shields = 1e6;
  return g;
};

describe('upgrades', () => {
  it('always offers three different things, none of them maxed out', () => {
    const rng = new Rng(3);
    for (let i = 0; i < 2000; i++) {
      const levels = noLevels();
      for (const id of ALL) levels[id] = Math.floor(rng.next() * (MAX_LEVEL + 1));
      const pool = rng.pick([ALL, GUNS, HULL]);
      const offers = makeOffers(rng, levels, pool, rng.next() < 0.5, i % 6);
      expect(offers).toHaveLength(3);
      const real = offers.filter((o) => o !== 'repair');
      expect(new Set(real).size).toBe(real.length);
      for (const o of real) expect(levels[o] < MAX_LEVEL && pool.includes(o)).toBe(true);
    }
  });

  it('offers a fusion you are one step from, from the third choice on', () => {
    for (let i = 0; i < 200; i++) {
      const levels = { ...noLevels(), ram: 1 };
      expect(makeOffers(new Rng(i), levels, ALL, false, 2)).toContain('boost');
    }
  });

  it('switches a fusion on when both parts are owned', () => {
    const levels = { ...noLevels(), spread: 1 };
    expect(completes(levels, 'rapid')).toBe('storm');
    expect(completes(levels, 'drone')).toBeNull();
    expect(hasFusion(levels, 'storm')).toBe(false);
    levels.rapid = 1;
    expect(hasFusion(levels, 'storm')).toBe(true);
    expect(completes(levels, 'rapid')).toBeNull();
  });

  it('takes the offer in the column you fly through', () => {
    for (const column of [-1, 0, 1]) {
      const g = quiet(start());
      if (column) g.flick(column, 0);
      run(g, 0.5);
      g.combat.gate = { s: g.s + 1, offers: ['ram', 'spread', 'drone'], fusions: [null, null, null] };
      run(g, 0.1);
      expect(g.combat.gate).toBeNull();
      expect(g.combat.levels[(['ram', 'spread', 'drone'] as const)[column + 1]!]).toBe(1);
      expect(g.phase).toBe('running');
    }
  });

  it('gives weapon gates on the left of the first fork and hull gates on the right', () => {
    for (const side of [-1, 1] as const) {
      const g = start(5);
      g.shields = 1e6;
      g.course.extendTo(6000);
      g.s = g.course.fork.start - 30;
      g.flick(side, 0);
      let seen: readonly string[] = [];
      run(g, 12, () => { if (!seen.length && g.route !== 0 && g.combat.gate) seen = g.combat.gate.offers; });
      expect(g.route === 0 || g.route === side).toBe(true);
      expect(seen).toHaveLength(3);
      const pool: readonly string[] = [...(side < 0 ? GUNS : HULL), 'repair'];
      for (const o of seen) expect(pool).toContain(o);
    }
  });
});

describe('fighting', () => {
  it('fires by itself and destroys what you line up with', () => {
    const g = start();
    run(g, 6);
    expect(g.combat.kills).toBeGreaterThan(0);
  });

  it('knocks out an enemy shot that you are facing', () => {
    const g = quiet(start());
    g.combat.bullets.push({ d: 60, x: 0, y: 0, vd: -38, vx: 0, vy: 0 });
    run(g, 2);
    expect(g.shields).toBe(SHIELDS);
  });

  it('hurts once per hit, then crashes when the shields are gone', () => {
    const g = quiet(start());
    for (let left = SHIELDS - 1; left >= 0; left--) {
      // Close enough that your own shots can't stop it.
      for (let i = 0; i < 3; i++) g.combat.bullets.push({ d: 4 + i, x: 0, y: 0, vd: -38, vx: 0, vy: 0 });
      run(g, 1.4);
      if (left > 0) expect(g.shields).toBe(left);
    }
    expect(g.phase).toBe('crashed');
    expect(g.lastHurt).toBe('shot');
  });

  it('Ram breaks a breakable block, then needs time. It never breaks a solid one', () => {
    const g = start();
    g.combat.levels.ram = 1;
    expect(g.combat.smash(g, false)).toBe(false);
    expect(g.combat.smash(g, true)).toBe(true);
    expect(g.combat.smash(g, true)).toBe(false);
  });

  it('Battering ram breaks anything, but only while boosting', () => {
    const g = start();
    Object.assign(g.combat.levels, { ram: 1, boost: 1 });
    g.combat.ramCooldown = 5;
    g.boost = 0;
    expect(g.combat.smash(g, false)).toBe(false);
    g.boost = 1;
    expect(g.combat.smash(g, false)).toBe(true);
    expect(g.combat.smash(g, false)).toBe(true);
  });

  it('starts clean after a crash', () => {
    const g = start();
    run(g, 12);
    g.combat.levels.drone = 3;
    g.start(8);
    expect(g.combat.levels).toEqual(noLevels());
    expect(g.combat.enemies).toHaveLength(0);
    expect(g.combat.kills).toBe(0);
    expect(g.shields).toBe(SHIELDS);
  });

  it('gives a moment to breathe after a pause', () => {
    const g = quiet(start());
    g.combat.bullets.push({ d: 5, x: 0, y: 0, vd: -38, vx: 0, vy: 0 });
    g.pause();
    g.resume();
    run(g, 0.9);
    expect(g.shields).toBe(SHIELDS);
  });

  it('plays out the same way every time for the same seed', () => {
    const once = (): unknown => {
      const { game, seconds, hits, gates } = fight(11, defaultTuning(), { maxSeconds: 60 });
      return [seconds, hits, gates, game.s, game.combat.kills, game.combat.levels];
    };
    expect(once()).toEqual(once());
  });
});

describe('the Warden', () => {
  it('always leaves a safe spot within two moves of every beam, with time to reach it', () => {
    let beams = 0;
    for (let seed = 1; seed <= 12; seed++) {
      const g = toBoss(seed);
      const known = new Set<unknown>();
      let n = 0;
      run(g, 45, () => {
        g.shields = 1e6;
        if (n++ % 90 === 0) g.flick(n % 4 === 1 ? 1 : -1, 0);
        if (n % 130 === 0) g.flick(0, n % 260 === 0 ? 1 : -1);
        const fresh = g.combat.beams.filter((b) => !known.has(b));
        if (fresh.length === 0) return;
        for (const b of fresh) known.add(b);
        beams++;
        expect(Math.min(...fresh.map((b) => b.warn))).toBeGreaterThan(BEAM_WARN - 0.02);
        const c = Math.round(g['targetX'] / LANE_X);
        const r = Math.round(g['targetY'] / LANE_Y);
        let nearest = 99;
        for (const x of [-1, 0, 1]) {
          for (const y of [-1, 0, 1]) {
            if (g.combat.beams.some((b) => b.lanes.includes(b.axis === 'x' ? x : y))) continue;
            nearest = Math.min(nearest, Math.abs(x - c) + Math.abs(y - r));
          }
        }
        expect(nearest).toBeLessThanOrEqual(2);
      });
    }
    expect(beams).toBeGreaterThan(50);
  }, 30_000);

  it('keeps its core shut until both arms are gone, then lets the run carry on', () => {
    const g = toBoss(3);
    run(g, 3);
    const core = g.combat.enemies.find((e) => e.kind === 'core')!;
    const full = core.hp;
    expect(core.shut).toBe(true);
    for (const e of g.combat.enemies) if (e.kind === 'pod') e.hp = 0;
    run(g, 0.1);
    expect(core.shut).toBe(false);
    expect(core.hp).toBeLessThanOrEqual(full);
    core.hp = 0.1;
    g.combat.shots.push({ d: core.d - 4, x: core.x, y: core.y, vx: 0, damage: 1, speed: 210, kind: 'gun', target: core, hit: [] });
    run(g, 0.2);
    expect(g.combat.bossesBeaten).toBe(1);
    run(g, 4);
    expect(g.combat.boss).toBeNull();
    expect(g.rowsAhead(g.s + 3000).length).toBeGreaterThan(0);
  });
});
