import { describe, expect, it } from 'vitest';
import { HOLLOW, HOME, LAIR, Planet, WORLD, between, wrap } from '../src/roam/planet';
import { IDS, known, MAX_COPIES, MAX_KINDS, noParts, offer, type PartId } from '../src/roam/parts';
import { HOMING_SECONDS, HULL, newCareer, Roam, SALVAGE, STEP, type Enemy } from '../src/roam/roam';
import { parseCareer } from '../src/roam/save';
import { Thumb } from '../src/roam/thumb';
import { Rng } from '../src/sim/rng';
import { RoamBot } from './roam-bot';

const planet = new Planet();
const start = (parts: Partial<Record<PartId, number>> = {}, career = newCareer()): Roam => {
  Object.assign(career.ship, parts);
  const g = new Roam(planet, career);
  g.start(5);
  return g;
};
const run = (g: Roam, seconds: number): void => {
  for (let i = 0; i < seconds / STEP; i++) {
    if (g.phase === 'choosing') g.choose(0);
    g.step();
  }
};
/** Puts one enemy beside the ship, wide awake. */
const foe = (g: Roam, x: number, z: number, more: Partial<Enemy> = {}): Enemy => {
  const e = (g as unknown as { add(kind: string, x: number, z: number, age: number): Enemy }).add('spitter', g.x + x, g.z + z, 1);
  return Object.assign(e, more);
};

describe('the planet', () => {
  it('is the same every time, so it can be learnt', () => {
    const again = new Planet();
    expect(again.heights).toEqual(planet.heights);
    expect(again.rocks).toEqual(planet.rocks);
  });

  it('joins up with itself all the way round', () => {
    for (const z of [-700, 13, 1999]) expect(planet.ground(WORLD / 2 - 0.01, z)).toBeCloseTo(planet.ground(-WORLD / 2 + 0.01, z), 0);
    expect(wrap(WORLD + 5)).toBeCloseTo(5);
  });

  it('keeps home and the boss clear of rocks, and leaves a way into the secret', () => {
    expect(planet.rockAt(HOME.x, HOME.z, 60)).toBeNull();
    expect(planet.rockAt(LAIR.x, LAIR.z, 90)).toBeNull();
    expect(planet.rockAt(HOLLOW.x, HOLLOW.z, 40)).toBeNull();
    const ways = Array.from({ length: 180 }, (_, i) => (i * Math.PI) / 90).filter((a) => {
      for (let d = 0; d < 90; d += 2) if (planet.rockAt(HOLLOW.x + Math.cos(a) * d, HOLLOW.z + Math.sin(a) * d, 2.5)) return false;
      return true;
    });
    expect(ways.length).toBeGreaterThan(0);
    expect(ways.length).toBeLessThan(40);
  });
});

describe('flying', () => {
  it('goes where it is told, at full speed, in any direction', () => {
    for (const a of [0, 1, 2.5, 4]) {
      const g = start();
      const [x, z] = [g.x, g.z];
      g.steer({ x: Math.cos(a), z: Math.sin(a) });
      run(g, 1);
      expect(Math.atan2(g.z - z, g.x - x)).toBeCloseTo(Math.atan2(Math.sin(a), Math.cos(a)), 0);
      expect(Math.hypot(g.vx, g.vz)).toBeGreaterThan(48);
    }
  });

  it('slides along rocks without harm and never ends up inside one', () => {
    const g = start();
    const rock = planet.rocks[0]!;
    g.x = rock.x - rock.r - 12;
    g.z = rock.z;
    for (let i = 0; i < 90; i++) {
      g.steer({ x: 1, z: 0 });
      g.step();
      const d = Math.hypot(wrap(g.x - rock.x), wrap(g.z - rock.z));
      expect(d).toBeGreaterThan(rock.r + 1);
    }
    expect(g.hull).toBe(HULL);
  });

  it('dodges fast, unharmed, and then has to rest', () => {
    const g = start();
    g.safe = 0;
    g.dodge(1, 0);
    expect(g.safe).toBeGreaterThan(0.3);
    const x = g.x;
    run(g, 0.3);
    expect(g.x - x).toBeGreaterThan(25);
    const rest = g.rollRest;
    g.dodge(-1, 0);
    expect(g.rollRest).toBe(rest);
  });
});

describe('going home', () => {
  it('keeps all loot and the whole ship when you hold out', () => {
    const g = start({ ember: 2, arc: 1 });
    g.loot = 10;
    g.callHome();
    for (let i = 0; i < (HOMING_SECONDS + 0.1) / STEP && g.phase === 'running'; i++) {
      g.safe = 1;
      g.step();
    }
    expect(g.phase).toBe('home');
    expect(g.kept).toBeGreaterThanOrEqual(10);
    expect(g.career.ship.ember).toBe(2);
    expect(g.career.trips).toBe(1);
    g.start(9);
    expect([g.build.ember, g.build.arc, g.level, g.loot, g.hull]).toEqual([2, 1, 4, 0, HULL]);
  });

  it('loses the ship and most of the loot when you die', () => {
    const g = start({ ember: 2 });
    g.loot = 10;
    g.hull = 1;
    g.safe = 0;
    foe(g, 0, 0);
    g.step();
    expect(g.phase).toBe('dead');
    expect(g.career.bank).toBe(Math.floor(10 * SALVAGE));
    expect(g.career.ship).toEqual(noParts());
    expect(g.career.trips).toBe(0);
  });

  it('also ends the run if you fly back yourself, but not as you leave', () => {
    const g = start();
    run(g, 1);
    expect(g.phase).toBe('running');
    g.x = 500;
    g.z = 0;
    g.step();
    Object.assign(g, { x: 0, z: 10 });
    g.step();
    expect(g.phase).toBe('home');
  });

  it('is harder for a ship that has been out before', () => {
    const c = newCareer();
    c.trips = 3;
    expect(start({}, c).threat).toBeGreaterThan(start().threat);
  });
});

describe('parts', () => {
  it('never passes five kinds or three copies, new ship or old', () => {
    const rng = new Rng(3);
    const build = noParts();
    for (let i = 0; i < 60; i++) {
      const [id] = offer(rng, IDS, build);
      if (id) build[id]++;
    }
    expect(IDS.filter((i) => build[i] > 0)).toHaveLength(MAX_KINDS);
    expect(Math.max(...IDS.map((i) => build[i]))).toBe(MAX_COPIES);
    expect(offer(rng, IDS, build)).toEqual([]);
  });

  it('starts with few and learns more from loot and secrets', () => {
    expect(known(0, false)).toHaveLength(8);
    expect(known(15, false)).toContain('hearts');
    expect(known(1000, false)).not.toContain('echo');
    expect(known(0, true)).toContain('echo');
  });

  it('finds the fixed secret in the same place on every seed', () => {
    for (const seed of [1, 2]) {
      const g = new Roam(planet, newCareer());
      g.start(seed);
      Object.assign(g, { x: HOLLOW.x, z: HOLLOW.z });
      g.step();
      expect(g.career.echo).toBe(true);
      expect(g.build.echo).toBe(1);
    }
  });
});

describe('combos nobody is told about', () => {
  it('Ember and Keg: what dies burning takes its neighbours with it', () => {
    const g = start({ keg: 1 });
    foe(g, 60, 0, { hp: 0.01, burn: 1 });
    const beside = foe(g, 66, 0);
    const before = beside.hp;
    g.step();
    expect(beside.hp).toBeLessThan(before);
    expect(beside.burn).toBeGreaterThan(0);
  });

  it('Undertow and Moons: moons swing wider inside a well', () => {
    const g = start({ moons: 1 });
    run(g, 0.5);
    const calm = Math.hypot(g.moons[0]!.x - g.x, g.moons[0]!.z - g.z);
    for (let i = 0; i < 60; i++) {
      g.wells = [{ x: g.x, z: g.z, r: 40, life: 2, eaten: 0 }];
      g.step();
    }
    expect(Math.hypot(g.moons[0]!.x - g.x, g.moons[0]!.z - g.z)).toBeGreaterThan(calm + 6);
  });

  it('Moons and Ember: a moon that passes through fire sets things alight', () => {
    const g = start({ moons: 1 });
    g.step();
    const m = g.moons[0]!;
    g.fires.push({ x: m.x, z: m.z, r: 4, life: 5, full: 5 });
    g.step();
    expect(g.moons[0]!.hot).toBeGreaterThan(0);
  });

  it('Thief: dodging near enemy shots turns them round', () => {
    const g = start({ thief: 1 });
    g.bullets.push({ x: g.x + 5, z: g.z, vx: -10, vz: 0, life: 3 });
    g.dodge(0, -1);
    g.step();
    expect(g.bullets).toHaveLength(0);
    expect(g.shots.some((s) => s.kind === 'stolen')).toBe(true);
  });

  it('Bowling: one thing sent flying knocks the next', () => {
    const g = start({ bowling: 2 });
    foe(g, 3, 0, { hp: 200 });
    const next = foe(g, 14, 0, { hp: 200 });
    g.dodge(1, 0);
    for (let i = 0; i < 20 && next.thrown <= 0; i++) g.step();
    expect(next.thrown).toBeGreaterThan(0);
  });

  it('Glass Winter and Ricochet: splinters leap as well', () => {
    const g = start({ frost: 1, ricochet: 2 });
    foe(g, 50, 0, { hp: -1, frozen: 1 });
    g.step();
    const splinters = g.shots.filter((s) => s.kind === 'splinter');
    expect(splinters.length).toBeGreaterThan(4);
    expect(splinters[0]!.leaps).toBe(2);
  });

  it('Black Star: a well eats the weak and bursts', () => {
    const g = start({ star: 1 });
    foe(g, 60, 0, { hp: 5 });
    g.wells = [{ x: g.x + 60, z: g.z, r: 30, life: 1, eaten: 0 }];
    run(g, 0.5);
    expect(g.kills).toBeGreaterThan(0);
  });

  it('Turncoat: friends never hurt you', () => {
    const g = start();
    foe(g, 0, 0, { friend: 5 });
    g.safe = 0;
    g.step();
    expect(g.hull).toBe(HULL);
  });
});

describe('a whole run', () => {
  it('plays out the same way from the same seed', () => {
    const play = (): number[] => {
      const g = start({ ember: 1, undertow: 1, ricochet: 1 });
      const bot = new RoamBot(new Rng(4));
      for (let i = 0; i < 2400; i++) {
        bot.act(g, { x: 600, z: -300 });
        g.step();
      }
      return [g.x, g.z, g.kills, g.hull, g.level];
    };
    expect(play()).toEqual(play());
  });

  it('begins calm and never outgrows its limits, even with everything on', () => {
    const g = start({ ember: 3, undertow: 3, moons: 3, ricochet: 3, meteor: 3, hearts: 3, frost: 3, echo: 3, arc: 3, turncoat: 3 });
    const bot = new RoamBot(new Rng(4));
    run(g, 5);
    expect(g.enemies).toHaveLength(0);
    g.time = 300;
    for (let i = 0; i < 3000; i++) {
      g.hull = HULL;
      bot.act(g, { x: 900, z: 900 });
      g.step();
      g.effects.length = 0;
      expect(Number.isFinite(g.x + g.z)).toBe(true);
    }
    expect(g.kills).toBeGreaterThan(200);
    expect(g.enemies.length).toBeLessThanOrEqual(200);
    expect(g.bullets.length).toBeLessThanOrEqual(420);
    expect(g.shots.length).toBeLessThanOrEqual(420);
  });

  it('wakes the Warden at its lair, once', () => {
    const g = start();
    Object.assign(g, { x: LAIR.x + 100, z: LAIR.z });
    g.step();
    g.step();
    expect(g.enemies.filter((e) => e.kind === 'warden')).toHaveLength(1);
    g.enemies.find((e) => e.kind === 'warden')!.hp = 0;
    run(g, 0.1);
    expect(g.wardenDown).toBe(true);
    expect(g.enemies.some((e) => e.kind === 'warden')).toBe(false);
  });

  it('puts treasure somewhere new each run, never where you start', () => {
    const [a, b] = [1, 2].map((seed) => {
      const g = new Roam(planet, newCareer());
      g.start(seed);
      return g.chests.filter((c) => !c.hollow);
    });
    expect(a![0]!.x).not.toBe(b![0]!.x);
    for (const c of [...a!, ...b!]) expect(between(c, HOME)).toBeGreaterThan(400);
  });
});

describe('the thumb', () => {
  const make = (): { t: Thumb; flicks: number[][]; taps: number[] } => {
    const flicks: number[][] = [], taps: number[] = [];
    return { t: new Thumb((x, y) => flicks.push([Math.sign(Math.round(x / 9)), Math.sign(Math.round(y / 9))]), (at) => taps.push(at)), flicks, taps };
  };
  const slide = (t: Thumb, dx: number, dy: number, ms: number, from = 0): void => {
    t.down(1, 200, 600, from);
    for (let i = 1; i <= 10; i++) t.move(1, 200 + (dx * i) / 10, 600 + (dy * i) / 10, from + (ms * i) / 10);
  };

  it('steers on a slow slide, without dodging', () => {
    const { t, flicks } = make();
    slide(t, 80, 0, 600);
    expect(t.stick).toEqual({ x: 1, y: 0 });
    t.up(1, 280, 600, 700);
    expect(flicks).toHaveLength(0);
    expect(t.stick).toBeNull();
  });

  it('dodges on a quick flick, each way, once', () => {
    for (const [dx, dy] of [[50, 0], [-50, 0], [0, -50], [0, 50]] as const) {
      const { t, flicks } = make();
      slide(t, dx, dy, 60);
      t.up(1, 200 + dx, 600 + dy, 62);
      expect(flicks).toEqual([[Math.sign(dx), Math.sign(dy)]]);
    }
  });

  it('dodges on a jerk while still steering', () => {
    const { t, flicks } = make();
    slide(t, 60, 0, 600);
    for (let i = 1; i <= 4; i++) t.move(1, 260 - i * 25, 600, 620 + i * 12);
    expect(flicks).toEqual([[-1, 0]]);
    expect(t.stick!.x).toBeLessThan(0);
  });

  it('turns back at once after a long slide', () => {
    const { t } = make();
    slide(t, 200, 0, 1500);
    t.move(1, 340, 600, 1700);
    expect(t.stick!.x).toBeLessThan(0);
  });

  it('knows a tap, and lets a new touch take over', () => {
    const { t, taps } = make();
    t.down(1, 10, 10, 0);
    t.up(1, 11, 10, 90);
    expect(taps).toEqual([0]);
    t.down(2, 50, 50, 200);
    t.move(9, 400, 50, 220);
    expect(t.stick).toBeNull();
  });
});

describe('saving', () => {
  it('survives damage and refuses impossible ships', () => {
    for (const bad of [null, '', '{', '[]', 'null', '7', '{"ship":4,"bank":"x","trips":-3}']) expect(parseCareer(bad)).toEqual(newCareer());
    const all = Object.fromEntries(IDS.map((i) => [i, 99]));
    const c = parseCareer(JSON.stringify({ bank: 12.7, ship: all, echo: true }));
    expect(c.bank).toBe(12);
    expect(IDS.filter((i) => c.ship[i] > 0)).toHaveLength(MAX_KINDS);
    expect(Math.max(...IDS.map((i) => c.ship[i]))).toBe(MAX_COPIES);
    expect(parseCareer(JSON.stringify(c))).toEqual(c);
  });
});
