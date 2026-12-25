import { describe, expect, it } from 'vitest';
import { LANE_X, LANE_Y } from '../src/sim/course';
import { Game, SHIELDS } from '../src/sim/game';
import { Rng } from '../src/sim/rng';
import { LOOK_SECONDS, threatOf } from '../src/sim/threat';
import { defaultTuning } from '../src/sim/tuning';
import {
  completes, FUSIONS, hasFusion, makeOffers, MAX_LEVEL, noLevels, OFFERS, PATHS, TIERS, tierOf, UPGRADES, type FusionId, type PathId,
} from '../src/sim/upgrades';
import { beamCovers, BEAM_WARN, CARGO_SECONDS, DOOR_MAX, type Power, type PowerId } from '../src/sim/combat';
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

/** Straight to the cards. */
const levelUp = (g: Game): void => {
  g.combat.owed = 1;
  run(g, 5);
  expect(g.phase).toBe('choosing');
};

describe('upgrades', () => {
  it('always offers three different things, none of them maxed out', () => {
    const rng = new Rng(3);
    for (let i = 0; i < 2000; i++) {
      const levels = noLevels();
      for (const id of UPGRADES) levels[id] = Math.floor(rng.next() * (MAX_LEVEL + 1));
      const offers = makeOffers(rng, levels);
      expect(offers).toHaveLength(3);
      const real = offers.filter((o) => o !== 'repair');
      expect(new Set(real).size).toBe(real.length);
      for (const o of real) expect(levels[o]).toBeLessThan(MAX_LEVEL);
    }
  });

  it('shows three different paths first, and at least two after that', () => {
    for (let i = 0; i < 300; i++) {
      const rng = new Rng(i);
      expect(new Set(makeOffers(rng, noLevels()).map((o) => OFFERS[o].path)).size).toBe(3);
      const levels = { ...noLevels(), spread: 2, seeker: 1 };
      expect(new Set(makeOffers(rng, levels).map((o) => OFFERS[o].path)).size).toBeGreaterThan(1);
    }
  });

  it('always offers a fusion you are one step from', () => {
    for (let i = 0; i < 200; i++) {
      const offers = makeOffers(new Rng(i), { ...noLevels(), pulse: 1 });
      expect(offers.some((o) => completes({ ...noLevels(), pulse: 1 }, o))).toBe(true);
    }
  });

  it('gives every path two fusions of its own, and one with every other path', () => {
    const pairs = Object.values(FUSIONS).map(({ parts }) => parts.map((p) => OFFERS[p].path!).sort().join('+')).sort();
    const paths = (Object.keys(PATHS) as PathId[]).sort();
    const wanted = paths.flatMap((a, i) => [...paths.slice(i + 1).map((b) => `${a}+${b}`), `${a}+${a}`, `${a}+${a}`]).sort();
    expect(pairs).toEqual(wanted);
  });

  it('switches a fusion on when both parts are owned', () => {
    const levels = { ...noLevels(), spread: 1 };
    expect(completes(levels, 'rapid')).toBe('storm');
    expect(completes(levels, 'mend')).toBeNull();
    expect(hasFusion(levels, 'storm')).toBe(false);
    levels.rapid = 1;
    expect(hasFusion(levels, 'storm')).toBe(true);
    expect(completes(levels, 'rapid')).toBeNull();
  });

  it('counts path bonuses at 3, 6 and 9 levels', () => {
    const levels = noLevels();
    let owned = 0;
    for (const id of ['spread', 'rapid', 'seeker', 'focus'] as const) {
      for (let k = 0; k < MAX_LEVEL; k++) {
        levels[id]++;
        owned++;
        expect(tierOf(levels, 'fire')).toBe(TIERS.filter((n) => owned >= n).length);
      }
    }
    expect(tierOf(levels, 'tank')).toBe(0);
  });
});

describe('levelling up', () => {
  it('waits for a choice once the bar is full, and nothing moves meanwhile', () => {
    const g = quiet(start());
    for (let i = 0; i < g.combat.shardsNeeded; i++) g.combat.pickups.push({ d: 3, x: 0, y: 0, fixed: false });
    run(g, 1);
    expect(g.phase).toBe('choosing');
    expect(g.combat.level).toBe(2);
    const { s, time } = g;
    for (let i = 0; i < 500; i++) g.step();
    g.flick(1, 0);
    g.steer(50, 0);
    expect([g.s, g.time, g.phase]).toEqual([s, time, 'choosing']);
  });

  it('gives you the card you pick, then a safe second', () => {
    const g = start();
    levelUp(g);
    const id = g.combat.choice!.offers[1]!;
    g.choose(7);
    expect(g.phase).toBe('choosing');
    g.choose(1);
    expect(g.phase).toBe('running');
    if (id !== 'repair') expect(g.combat.levels[id]).toBe(1);
    g.combat.bullets.push({ d: 5, x: g.x, y: g.y, vd: -38, vx: 0, vy: 0 });
    run(g, 0.9);
    expect(g.hits).toBe(0);
  });

  it('sells new cards for gold, at a rising price', () => {
    const g = start();
    levelUp(g);
    g.combat.gold = 0;
    expect(g.reroll()).toBe(false);
    const price = g.combat.rerollCost;
    g.combat.gold = price + 5;
    expect(g.reroll()).toBe(true);
    expect(g.combat.gold).toBe(5);
    expect(g.combat.rerollCost).toBeGreaterThan(price);
    expect(g.combat.choice!.offers).toHaveLength(3);
  });

  it('never interrupts the fork or a live beam', () => {
    const g = start();
    g.shields = 1e6;
    g.course.extendTo(4000);
    g.s = g.course.forkNotice + 1;
    g.combat.owed = 1;
    run(g, 1);
    expect(g.phase).toBe('running');
    expect(g.combat.owed).toBe(1);
  });

  it('adds shields for Plating and for Tank bonuses, already full', () => {
    const g = start();
    for (let i = 0; i < 3; i++) g.combat.take('plating', g);
    expect(g.maxShields).toBe(SHIELDS + 4);
    expect(g.shields).toBe(SHIELDS + 4);
  });
});

describe('power-ups', () => {
  it('are taken by flying into them, and missed by flying past', () => {
    for (const lane of [0, 1]) {
      const g = quiet(start());
      g.combat.power = { kind: 'overdrive', s: g.s + 30, x: lane * LANE_X, y: 0, count: 1, fill: 0 };
      run(g, 1);
      expect(g.combat.power).toBeNull();
      expect(g.combat.has('overdrive')).toBe(lane === 0);
    }
  });

  it('run out', () => {
    const g = quiet(start());
    g.combat.usePower('bubble', g);
    expect(g.combat.safe).toBe(true);
    g.hurt('shot');
    expect(g.shields).toBe(SHIELDS);
    run(g, 7.2);
    expect(g.combat.safe).toBe(false);
  });

  it('only ever wait where a trail of shards leads', () => {
    let seen = 0;
    for (let seed = 1; seed <= 6; seed++) {
      const g = start(seed);
      g.shields = 1e6;
      let last: unknown = null;
      run(g, 60, () => {
        const p = g.combat.power;
        if (g.phase === 'choosing') g.choose(0);
        if (!p || p === last) return;
        last = p;
        seen++;
        const end = g.combat.pickups.filter((q) => q.fixed).at(-1)!;
        expect(Math.hypot(end.x - p.x, end.y - p.y)).toBeLessThan(1);
        expect(p.s - g.s).toBeGreaterThan(g.speed * 2);
      });
    }
    expect(seen).toBeGreaterThan(5);
  });
});

describe('warnings you can trust', () => {
  it('a beam says it covers you exactly when it would hurt', () => {
    for (const axis of ['x', 'y'] as const) {
      for (let at = -6; at <= 6; at += 0.37) {
        const g = quiet(start());
        if (axis === 'x') g.x = at; else g.y = Math.max(-LANE_Y, Math.min(LANE_Y, at));
        const beam = { axis, lanes: [0, 1], warn: 0, live: 0.05 };
        g.combat.beams.push(beam);
        const covered = beamCovers(beam, g.x, g.y);
        expect(threatOf(g).beam).toBe(covered);
        // Hold still, whatever the thumb last asked for.
        const { x, y } = g;
        Object.assign(g, { targetX: x, targetY: y });
        run(g, 0.03);
        expect(g.hits > 0).toBe(covered);
      }
    }
  });

  it('a wall counts as a threat only if holding this line would hit it', () => {
    let hits = 0, misses = 0;
    for (let seed = 1; seed <= 4; seed++) {
      const g = new Game(seed, 'combo', defaultTuning(), { combat: false });
      g.start(seed);
      g.shields = 1e6;
      for (const row of g.course.rows.slice(0, 5)) {
        g.s = row.s - 45;
        const { wall, wallIn } = threatOf(g);
        const before = g.hits;
        while (g.s < row.s + 12) g.step();
        expect(g.hits > before).toBe(wall !== null);
        if (wall) {
          hits++;
          expect(wallIn).toBeLessThan(LOOK_SECONDS);
        } else misses++;
        run(g, 1);
      }
    }
    expect(hits).toBeGreaterThan(2);
    expect(misses).toBeGreaterThan(2);
  });
});

describe('things worth shooting', () => {
  const door = (g: Game, lane: -1 | 0 | 1) => (g.combat.door = { kind: 'missiles', s: g.s + 240, lane, count: 2, fill: 0 });

  it('a gate counts up while you shoot it, and gives what it shows', () => {
    const g = quiet(start());
    const d = door(g, 0);
    run(g, 4);
    expect(d.count).toBeGreaterThan(2);
    expect(d.count).toBeLessThanOrEqual(DOOR_MAX);
    expect(g.combat.powers).toMatchObject([{ kind: 'missiles', count: d.count }]);
  });

  it('a gate you ignore stays at two, and gives nothing if you fly past', () => {
    const g = quiet(start());
    const d = door(g, 1);
    run(g, 4);
    expect(d.count).toBe(2);
    expect(g.combat.door).toBeNull();
    expect(g.combat.powers).toHaveLength(0);
  });

  const float = (g: Game, kind: PowerId, lane = 0): Power =>
    (g.combat.power = { kind, s: g.s + 200, x: lane * LANE_X, y: LANE_Y, count: 1, fill: 0 });

  it('a floating power-up counts up while you shoot it, even from another height', () => {
    const g = quiet(start());
    const p = float(g, 'magnet');
    run(g, 1.6);
    expect(p.count).toBeGreaterThan(1);
    expect(p.count).toBeLessThanOrEqual(DOOR_MAX);
  });

  it('a floating power-up in another lane stays as it is', () => {
    const g = quiet(start());
    const p = float(g, 'magnet', 1);
    run(g, 1.6);
    expect(p.count).toBe(1);
  });

  it('a bigger number makes every kind better', () => {
    const shards = (count: number): number => {
      const g = quiet(start());
      g.combat.usePower('magnet', g, count);
      g.combat.pickups.push({ d: 3, x: 0, y: 0, fixed: false });
      run(g, 0.5);
      return g.combat.shards;
    };
    expect([shards(1), shards(4)]).toEqual([1, 4]);

    const g = quiet(start());
    g.shields = 1;
    g.combat.usePower('repair', g, 2);
    expect(g.shields).toBe(3);

    let blasts = 0;
    g.combat.usePower('nova', g, 3);
    run(g, 3, () => {
      blasts += g.combat.effects.filter((e) => e.kind === 'nova').length;
      g.combat.effects.length = 0;
    });
    expect(blasts).toBe(3);

    const rate = (count: number): number => {
      const h = quiet(start());
      h.combat.usePower('overdrive', h, count);
      run(h, 1);
      return h.combat.shots.length;
    };
    expect(rate(5)).toBeGreaterThan(rate(1) * 1.3);
  });

  const cargo = (g: Game, x: number): void => {
    g.combat.enemies.push({ id: 5000, kind: 'cargo', d: 36, x, y: 0, hp: 24, maxHp: 24, age: 0, flash: 0, charge: 99, shut: false, leaving: 0, homeX: x, homeY: 0, phase: 0, moveIn: 99 });
  };

  it('cargo gives an upgrade for the run if you break it in time', () => {
    const g = quiet(start());
    cargo(g, 0);
    run(g, 6);
    expect(g.combat.upgradesTaken).toBe(1);
    expect(g.combat.kills).toBe(0);
  });

  it('cargo gets away if you fight something else, even with helpers', () => {
    const g = quiet(start());
    Object.assign(g.combat.levels, { drone: 3, seeker: 3, pulse: 3 });
    cargo(g, LANE_X);
    run(g, CARGO_SECONDS + 2);
    expect(g.combat.upgradesTaken).toBe(0);
    expect(g.combat.enemies).toHaveLength(0);
  });
});

describe('what upgrades do', () => {
  const foe = (g: Game, d = 40, hp = 1000, x = 0): { hp: number } => {
    const e = { id: 900 + d, kind: 'armoured' as const, d, x, y: 0, hp, maxHp: hp, age: 0, flash: 0, charge: 99, shut: false, leaving: 0, homeX: x, homeY: 0, phase: 0, moveIn: 0 };
    g.combat.enemies.push(e);
    return e;
  };
  /** Damage done to one big target straight ahead in a few seconds. */
  const damage = (set: (g: Game) => void, each?: (g: Game, i: number) => void): number => {
    const g = quiet(start());
    g.shields = 1e6;
    set(g);
    const e = foe(g);
    let i = 0;
    run(g, 5, () => each?.(g, i++));
    return 1000 - e.hp;
  };
  const plain = damage(() => {});

  it('every path adds damage in its own way', () => {
    const own = (levels: object) => (g: Game) => { Object.assign(g.combat.levels, levels); };
    expect(damage(own({ rapid: 1 }))).toBeGreaterThan(plain * 1.2);
    expect(damage(own({ focus: 1 }))).toBeGreaterThan(plain * 1.2);
    expect(damage(own({ pulse: 1 }))).toBeGreaterThan(plain * 1.2);
    expect(damage(own({ drone: 1 }))).toBeGreaterThan(plain * 1.2);
    expect(damage((g) => { g.combat.levels.hoard = 1; g.combat.gold = 80; })).toBeGreaterThan(plain * 1.2);
    const flicking = (g: Game, i: number): void => { if (i % 60 === 0) g.flick(0, i % 120 === 0 ? 1 : -1); };
    expect(damage(own({ flick: 1 }), flicking)).toBeGreaterThan(damage(() => {}, flicking) * 1.2);
  });

  it('Phase slips through a wall after a flick, then needs a rest', () => {
    const g = quiet(start());
    g.combat.levels.phase = 1;
    g.flick(0, 1);
    expect(g.combat.safe).toBe(true);
    run(g, 0.4);
    g.flick(0, -1);
    expect(g.combat.safe).toBe(false);
  });

  it('Close call rewards a late dodge, not an early one', () => {
    for (const late of [true, false]) {
      const g = quiet(start());
      g.combat.levels.graze = 1;
      if (!late) g.flick(1, 0);
      run(g, 1);
      g.combat.bullets.push({ d: 10, x: 0, y: 0, vd: -38, vx: 0, vy: 0 });
      if (late) g.flick(1, 0);
      run(g, 0.35);
      expect(g.hits).toBe(0);
      if (late) expect(g.combat.closeCall).toBeGreaterThan(0);
    }
  });

  it('Mend grows a shield back', () => {
    const g = quiet(start());
    g.combat.levels.mend = 3;
    g.shields = 1;
    run(g, 13);
    expect(g.shields).toBe(2);
  });

  it('Insurance pays with gold before shields', () => {
    const g = quiet(start());
    Object.assign(g.combat.levels, { plating: 1, hoard: 1 });
    g.combat.gold = 20;
    g.shields = 4;
    g.hurt('shot');
    expect([g.shields, g.combat.gold]).toEqual([4, 5]);
    run(g, 2);
    g.hurt('shot');
    expect(g.shields).toBe(3);
  });

  it('Fortress hits much harder, but only while your shields are full', () => {
    const own = (missing: number) => (g: Game) => {
      for (const p of FUSIONS.fortress.parts) g.combat.levels[p] = 1;
      g.shields = g.maxShields - missing;
    };
    const full = damage(own(0));
    expect(full).toBeGreaterThan(damage(own(1)) * 1.4);
    expect(full).toBeGreaterThan(plain * 1.4);
  });

  it('every fusion runs in a real fight without breaking anything', () => {
    for (const id of Object.keys(FUSIONS) as FusionId[]) {
      const g = start(5);
      for (const p of FUSIONS[id].parts) g.combat.levels[p] = 2;
      run(g, 45, () => {
        g.shields = g.maxShields;
        if (Math.floor(g.time * 120) % 70 === 0) g.flick(0, g.y > 0 ? -1 : 1);
        if (g.phase === 'choosing') g.choose(0);
      });
      expect(g.phase).toBe('running');
      expect(g.combat.kills).toBeGreaterThan(0);
      expect(Number.isInteger(g.combat.gold) && Number.isInteger(g.combat.shards)).toBe(true);
      expect(g.combat.shots.length).toBeLessThan(260);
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

  it('Battering ram breaks solid blocks too', () => {
    const g = start();
    Object.assign(g.combat.levels, { ram: 1, pulse: 1 });
    expect(g.combat.smash(g, false)).toBe(true);
    expect(g.combat.smash(g, false)).toBe(false);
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
      const { game, seconds, hits, levels } = fight(11, defaultTuning(), { maxSeconds: 60 });
      return [seconds, hits, levels, game.s, game.combat.kills, game.combat.levels];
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
        g.combat.owed = 0;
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
    g.combat.owed = 0;
    run(g, 4);
    expect(g.combat.boss).toBeNull();
    expect(g.rowsAhead(g.s + 3000).length).toBeGreaterThan(0);
  });
});
