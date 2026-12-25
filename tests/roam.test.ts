import { describe, expect, it } from 'vitest';
import { CEILING, CUTS, EXPOSED, Planet, RING, short, SIZE, START, touch, TOWER, type Rock } from '../src/roam/planet';
import { IDS, LEARN, MAX_COPIES, MAX_KINDS, noParts, offer, PARTS } from '../src/roam/parts';
import { BITE, DRIVE_SECONDS, HULL, KINDS, newCareer, Roam, SALVAGE, SKIM, STEP, TURN, WAKES, wormLink, type Career, type Enemy, type EnemyKind } from '../src/roam/roam';
import { parseCareer } from '../src/roam/save';
import { Thumb } from '../src/roam/thumb';
import { Rng } from '../src/sim/rng';
import { RoamBot } from './roam-bot';

const planet = new Planet();
// The tests reach inside for things a player can't do directly.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const inside = (g: Roam): any => g;
const fresh = (career: Career = newCareer(), seed = 7): Roam => {
  const g = new Roam(planet, career);
  g.start(seed);
  g.safe = 0;
  return g;
};
/** The same map with nothing in it. */
const nowhere = (rocks: Rock[] = []): Planet => Object.assign(Object.create(planet) as Planet, {
  near: (_x: number, _s: number, each: (k: Rock, i: number) => void) => rocks.forEach(each),
  solid: () => false, floor: () => 0, beamGrid: { near: () => [] }, prizeGrid: { near: () => [] },
});
/** Empty air over still water, where nothing spawns and nothing stands. */
const calm = (career: Career = newCareer(), rocks: Rock[] = []): Roam => {
  const g = new Roam(nowhere(rocks), career);
  g.start(7);
  Object.assign(g, { safe: 0, x: 1000, y: 40, s: 1000 });
  inside(g).spawn = () => undefined;
  inside(g).wonders = () => undefined;
  return g;
};
const run = (g: Roam, seconds: number, each?: () => void): void => {
  for (let i = 0; i < Math.round(seconds * 60); i++) {
    each?.();
    g.step(STEP);
  }
};
const foe = (g: Roam, kind: EnemyKind, x: number, y: number, d: number): Enemy => inside(g).add(kind, x, y, d)!;

describe('the map', () => {
  it('is the same every time, and joins up at every edge', () => {
    const again = new Planet();
    expect(again.rocks).toEqual(planet.rocks);
    expect(again.prizes).toEqual(planet.prizes);
    for (const k of planet.rocks.slice(0, 200)) {
      const x = k.x + k.r * 0.4, y = (k.low + k.high) / 2;
      expect(planet.solid(x + SIZE, y, k.s - SIZE)).toBe(planet.solid(x, y, k.s));
    }
  });
  it('what you can hit is exactly the shape that is drawn', () => {
    for (const k of planet.rocks.filter((_, i) => i % 9 === 0)) {
      const cut = CUTS[k.cut]!, j = Math.floor(cut.length / 2), level = cut[j]!, y = k.low + (k.high - k.low) * level.t;
      level.r.forEach((r, i) => {
        const a = k.turn + (i / level.r.length) * Math.PI * 2, at = (far: number) => touch(k, k.x + Math.cos(a) * r * k.r * far, y, k.s + Math.sin(a) * r * k.r * far).gap;
        expect(Math.abs(at(1))).toBeLessThan(0.02);
        expect(at(1.1)).toBeGreaterThan(0);
        expect(at(0.8)).toBeLessThan(0);
      });
    }
  });
  it('never puts treasure inside rock, and has plenty', () => {
    const g = fresh();
    for (const p of planet.prizes) expect(g.clearance(p.x, p.y, p.s)).toBeGreaterThan(p.kind === 'shard' || p.kind === 'ore' ? 2 : 3);
    expect(planet.prizes.filter((p) => p.kind === 'core').length).toBeGreaterThan(6);
    expect(planet.prizes.filter((p) => p.kind === 'echo').length).toBe(1);
  });
  it('is mostly open air, with real cliffs and real islands', () => {
    let open = 0, all = 0;
    for (let x = 0; x < SIZE; x += 64) for (let s = 0; s < SIZE; s += 64) {
      all++;
      if (!planet.solid(x, 24, s)) open++;
    }
    expect(open / all).toBeGreaterThan(0.7);
    expect(open / all).toBeLessThan(0.93);
    expect(planet.rocks.filter((k) => k.low > 20 && !k.loose).length).toBeGreaterThan(40);
    expect(planet.falls.length).toBeGreaterThan(100);
  });
  it('starts you in the open, with a clear ring to come home to', () => {
    expect(planet.room(START.x, START.y, START.s)).toBeGreaterThan(20);
    for (let s = -80; s <= 80; s += 5) expect(planet.room(RING.x, RING.y, RING.s + s)).toBeGreaterThan(RING.r);
  });
});

describe('flying', () => {
  it('always goes forward, wherever it points', () => {
    for (const heading of [0, 1.2, 3, -2]) {
      const g = calm(), { x, s } = g;
      g.heading = heading;
      run(g, 1);
      expect(((g.x - x) * Math.sin(heading) + (g.s - s) * Math.cos(heading)) / g.flown).toBeCloseTo(1, 3);
      expect(g.flown).toBeGreaterThan(70);
    }
  });
  it('holding to one side really turns, all the way round if you like', () => {
    const g = calm(), { x, s } = g;
    g.steer({ x: 1, y: 0 });
    run(g, 0.3);
    expect(g.heading).toBeGreaterThan(0.25);
    run(g, (Math.PI * 2 - g.heading) / TURN);
    expect(Math.hypot(g.x - x, g.s - s)).toBeLessThan(25);
    g.steer({ x: 0, y: 0 });
    run(g, 0.4);
    const h = g.heading;
    run(g, 1);
    expect(g.heading).toBeCloseTo(h, 2);
  });
  it('left is the mirror of right', () => {
    const [a, b] = [calm(), calm()];
    a.steer({ x: 1, y: 0 });
    b.steer({ x: -1, y: 0 });
    for (const g of [a, b]) run(g, 1);
    expect(a.heading).toBeCloseTo(-b.heading, 5);
    expect(a.x - 1000).toBeCloseTo(1000 - b.x, 3);
  });
  it('a slide moves the ship almost at once, and points the nose a little', () => {
    const g = calm(), { x, y } = g;
    g.drag(8, 5);
    run(g, 0.1);
    expect(g.x - x).toBeGreaterThan(7);
    expect(g.y - y).toBeGreaterThan(4);
    run(g, 0.3);
    expect(g.y - y).toBeCloseTo(5, 1);
    expect(Math.abs(g.vx)).toBeLessThan(0.5);
    expect(g.heading).toBeGreaterThan(0.12);
    expect(g.heading).toBeLessThan(0.3);
  });
  it('the world swings round you when you turn, so nothing jumps', () => {
    const g = calm();
    g.drops.push({ x: 10, y: 90, d: 200, vx: 0, vy: 0, kind: 'ore', age: 0 } as never);
    foe(g, 'turret', 12, 90, 220).timer = 99;
    const at = g.place(12, 220);
    g.steer({ x: 1, y: 0 });
    run(g, 1, () => { g.shots = []; });
    const e = g.enemies[0]!, now = g.place(e.x, e.d);
    expect(Math.hypot(now.x - at.x, now.s - at.s)).toBeLessThan(0.05);
  });
  it('places on the map and places from the ship are the same thing twice', () => {
    const g = calm();
    Object.assign(g, { x: 3900, s: -200, heading: 2.2 });
    const p = g.place(-31, 140), back = g.seen(p.x + SIZE, p.s - SIZE);
    expect(back.x).toBeCloseTo(-31, 6);
    expect(back.d).toBeCloseTo(140, 6);
    expect(short(SIZE - 3)).toBe(-3);
  });
  it('a roll ends cleanly instead of sliding on', () => {
    const g = calm();
    g.dodge(1, 0);
    run(g, 0.3);
    const { x } = g;
    run(g, 0.5);
    expect(g.x - x).toBeLessThan(2);
  });
  it('is capped softly by the sky and the water', () => {
    const g = calm();
    g.steer({ x: 0, y: 1 });
    run(g, 5, () => { g.rays = []; });
    expect(g.y).toBeLessThan(CEILING + 8);
    g.steer({ x: 0, y: -1 });
    run(g, 5, () => { g.rays = []; });
    expect(g.y).toBeGreaterThan(1.5);
  });
  it('a roll dodges at once, protects briefly, then needs a rest', () => {
    const g = calm();
    g.dodge(-1, 0);
    expect(g.safe).toBeGreaterThan(0);
    const { x } = g;
    run(g, 0.27);
    expect(g.x).toBeLessThan(x - 18);
    g.rolling = 0;
    g.dodge(1, 0);
    expect(g.rolling).toBe(0);
    run(g, 0.6);
    g.dodge(1, 0);
    expect(g.rolling).toBeGreaterThan(0);
  });
});

/** One great stone, standing this far from the ship on its right, or dead ahead. */
const wall = (x: number, s: number, loose = false): Rock => ({ x: 1000 + x, s: 1000 + s, low: -8, high: 90, r: 50, turn: 0, cut: 0, loose });

describe('stone', () => {
  it('a glancing wall scrapes, costs no hull, and turns you along it', () => {
    const k = wall(74, 60), g = calm(newCareer(), [k]);
    g.heading = 0.35;
    run(g, 1.6, () => expect(touch(k, g.x, g.y, g.s).gap).toBeGreaterThan(-1.5));
    expect(g.hull).toBe(HULL);
    expect(g.s).toBeGreaterThan(1090);
  });
  it('head on hurts once, then lets you fly away', () => {
    const k = wall(0, 120), g = calm(newCareer(), [k]);
    run(g, 3);
    expect(g.hull).toBe(HULL - 1);
    expect(touch(k, g.x, g.y, g.s).gap).toBeGreaterThan(5);
  });
  it('a flat top is easy flying', () => {
    const k = { ...wall(0, 60), high: 30, r: 200 }, g = calm(newCareer(), [k]);
    g.y = 44;
    g.steer({ x: 0, y: -1 });
    run(g, 1);
    expect(g.y).toBeGreaterThan(30);
    expect(g.y).toBeLessThan(33);
    expect(g.hull).toBe(HULL);
  });
});

describe('risk', () => {
  /** A wall of our own, exactly as far away as asked, flying along beside you. */
  const beside = (gap: number, loose = false): Roam => {
    const k = { ...wall(0, 0, loose), cut: 0 }, g = calm(newCareer(), [k]);
    const place = (): void => {
      let r = k.r * 1.6;
      Object.assign(k, { x: g.x + r, s: g.s });
      for (let i = 0; i < 40; i++) {
        r -= touch(k, g.x, g.y, g.s).gap - gap;
        k.x = g.x + r;
      }
    };
    const step = g.step.bind(g);
    place();
    g.step = (dt) => { if (!g.smashed.size) place(); step(dt); };
    return g;
  };
  it('skimming rock heats up, and closer is hotter', () => {
    const near = beside(2.2), far = beside(6), clear = beside(SKIM + 3);
    for (const g of [near, far, clear]) run(g, 0.5);
    expect(near.heat).toBeGreaterThan(far.heat);
    expect(far.heat).toBeGreaterThan(0);
    expect(clear.heat).toBe(0);
    expect(near.multiplier).toBeGreaterThan(1);
  });
  it('makes every shard worth more', () => {
    const g = calm();
    g.heat = 80;
    inside(g).gain('shard', 1, g);
    expect(g.shards).toBe(4);
  });
  it('fills into Overdrive: untouchable, and rock breaks instead of you', () => {
    const g = beside(0.5, true);
    g.heat = 99;
    inside(g).warm(5);
    expect(g.drive).toBeCloseTo(DRIVE_SECONDS);
    run(g, 0.2);
    expect(g.hull).toBe(HULL);
    expect(g.smashed.size).toBe(1);
    expect(g.multiplier).toBe(5);
  });
  it('without it, rock costs one hull and one only', () => {
    const g = beside(0.5, true);
    run(g, 0.3);
    expect(g.hull).toBe(HULL - 1);
  });
  it('drains when you play safe', () => {
    const g = calm();
    g.heat = 60;
    run(g, 3);
    expect(g.heat).toBeLessThan(55);
  });
  it('the open sky burns whoever stays in it', () => {
    const g = calm();
    delete inside(g).wonders;
    g.time = 20;
    run(g, 6, () => { g.y = EXPOSED + 10; });
    expect(g.hull).toBeLessThan(HULL);
  });
  it('a near miss pays', () => {
    const g = calm();
    g.bullets.push({ x: 3, y: g.y, d: 2, vx: 0, vy: 0, vd: -60, life: 3, near: false });
    run(g, 0.1);
    expect(g.heat).toBeGreaterThan(3);
  });
});

describe('enemies', () => {
  it('leeches clamp on, drag you, and bite unless you roll', () => {
    const g = calm();
    foe(g, 'leech', 0, g.y, 12);
    run(g, 0.5, () => { g.shots = []; });
    expect(g.latched).toBe(1);
    expect(g.hull).toBe(HULL);
    run(g, BITE, () => { g.shots = []; });
    expect(g.hull).toBe(HULL - 1);
    g.safe = 0;
    foe(g, 'leech', 0, g.y, 12);
    run(g, 0.5, () => { g.shots = []; });
    g.dodge(1, 0);
    expect(g.latched).toBe(0);
  });
  it('a charge shows its spot first, and a sidestep beats it', () => {
    const start = (): { g: Roam; e: Enemy } => {
      const g = calm(), e = foe(g, 'rammer', 0, 40, 60);
      e.ox = e.oy = 0;
      e.timer = 0;
      return { g, e };
    };
    const still = start();
    let warned = 0;
    run(still.g, 2.5, () => { still.g.shots = []; still.e.hp = 20; if (still.e.mode === 'aim') warned++; });
    expect(warned).toBeGreaterThan(30);
    expect(still.g.hull).toBe(HULL - 1);
    const quick = start();
    run(quick.g, 1.5, () => { quick.g.shots = []; quick.e.hp = 20; if (quick.e.mode === 'charge') quick.g.drag(1.2, 0); });
    expect(quick.g.hull).toBe(HULL);
  });
  it('nothing ever attacks from behind', () => {
    const g = fresh();
    g.laps = 2;
    const bot = new RoamBot(new Rng(3), true);
    for (let i = 0; i < 60 * 40; i++) {
      bot.act(g);
      g.hull = HULL;
      g.step();
      for (const e of g.enemies) if (e.d < -14) throw new Error('left behind but still here');
      for (const b of g.bullets) expect(b.vd).toBeLessThan(0);
    }
  });
  it('worms warn before they rise, then come down again', () => {
    const w = { from: { x: -30, s: 0 }, to: { x: 30, s: 0 }, top: 40, t: 0, hit: false };
    expect(wormLink(w, 0)).toBeNull();
    expect(wormLink({ ...w, t: 0.45 }, 0)!.y).toBeGreaterThan(30);
    expect(wormLink({ ...w, t: 1.4 }, 14)).toBeNull();
  });
  it('beams glow for a moment before they burn', () => {
    const g = calm();
    delete inside(g).wonders;
    g.rays.push({ across: true, at: g.y, move: 0, warn: 0.5, life: 0.5 });
    run(g, 0.45);
    expect(g.hull).toBe(HULL);
    run(g, 0.2);
    expect(g.hull).toBe(HULL - 1);
  });
  const near = (level: number, away: number): Roam => {
    const g = calm();
    g.level = level;
    g.time = 30;
    Object.assign(g, { x: 0, y: 60, s: -away });
    run(g, 0.2);
    return g;
  };
  it('the Warden sleeps until you are worth eating, or poke it', () => {
    expect(near(1, WAKES - 60).enemies.length).toBe(0);
    expect(near(8, WAKES + 60).enemies.length).toBe(0);
    expect(near(8, WAKES - 60).enemies[0]!.kind).toBe('warden');
    const g = calm();
    Object.assign(g, { time: 30, x: 0, y: TOWER.y, s: -90 });
    run(g, 0.1);
    expect(g.enemies[0]!.kind).toBe('warden');
  });
  it('the Warden stays in reach of your guns', () => {
    const g = near(8, WAKES - 60);
    run(g, 8, () => { g.hull = HULL; g.bullets = []; });
    expect(g.wardenHp).toBeLessThan(1);
  });
  it('killing it pays, and fills the world again', () => {
    const g = near(8, WAKES - 60);
    g.taken.add(4);
    g.enemies[0]!.hp = 0;
    g.step();
    expect(g.phase).toBe('choosing');
    expect(g.worth).toBe(2);
    expect(g.taken.size).toBe(0);
    expect(g.laps).toBe(1);
    expect(g.drops.filter((d) => d.kind === 'ore').length).toBeGreaterThan(15);
  });
});

describe('home', () => {
  const arrive = (x: number, heading = 0): Roam => {
    const g = calm();
    Object.assign(g, { x, y: RING.y, s: RING.s - 60 * Math.cos(heading), heading, flown: 3000, loot: 30 });
    g.build.arc = 2;
    run(g, 1.2);
    return g;
  };
  it('through the ring, from either side, keeps all the loot and the ship as it is', () => {
    for (const heading of [0, Math.PI]) {
      const g = arrive(0, heading);
      expect(g.phase).toBe('home');
      expect(g.career).toMatchObject({ bank: 30, trips: 1 });
      expect(g.career.ship.arc).toBe(2);
      g.start(2);
      expect(g.build.arc).toBe(2);
      expect(g.level).toBe(3);
      expect([g.x, g.s, g.heading]).toEqual([START.x, START.s, 0]);
    }
  });
  it('past it nothing happens, so you can stay as long as you dare', () => {
    expect(arrive(80).phase).toBe('running');
  });
  it('dying loses the ship but saves a third of the loot', () => {
    const g = calm({ ...newCareer(), trips: 3 });
    g.loot = 30;
    g.build.arc = 2;
    g.hull = 1;
    inside(g).hurt();
    expect(g.phase).toBe('dead');
    expect(g.career.bank).toBe(Math.floor(30 * SALVAGE));
    expect(g.career.ship).toEqual(noParts());
    expect(g.career.trips).toBe(0);
  });
});

describe('parts', () => {
  const armed = (build: Partial<Roam['build']>): Roam => {
    const g = calm();
    Object.assign(g.build, build);
    return g;
  };
  it('offers three known, different parts and keeps the ceiling', () => {
    const rng = new Rng(1), b = noParts();
    for (let i = 0; i < 60; i++) {
      const o = offer(rng, IDS, b);
      if (o.length === 0) break;
      expect(new Set(o).size).toBe(o.length);
      b[o[0]!]++;
    }
    const held = IDS.filter((id) => b[id] > 0);
    expect(held.length).toBe(MAX_KINDS);
    for (const id of held) expect(b[id]).toBe(MAX_COPIES);
  });
  it('a core gives two copies, but never past the limit', () => {
    const g = calm();
    inside(g).owed = [2];
    g.step();
    expect(g.phase).toBe('choosing');
    const id = g.offers[0]!;
    g.build[id] = 2;
    g.choose(0);
    expect(g.build[id]).toBe(MAX_COPIES);
    expect(g.phase).toBe('running');
  });
  it('never explains a combination, and says what each part does briefly', () => {
    for (const id of IDS) for (const text of [PARTS[id].does, PARTS[id].again]) {
      expect(text.length).toBeLessThan(48);
      for (const other of IDS) if (other !== id) expect(text).not.toContain(PARTS[other].name);
    }
    expect(LEARN.length).toBeGreaterThan(3);
  });
  it('burning things explode, and the fire spreads', () => {
    const g = armed({ keg: 2 });
    const a = foe(g, 'leech', 0, 40, 60), b = foe(g, 'spitter', 6, 40, 60);
    a.burn = 2;
    a.hp = 0;
    g.step();
    expect(b.burn).toBeGreaterThan(0);
    expect(b.hp).toBeLessThan(b.max);
  });
  it('wells gather, and a black star eats and bursts', () => {
    const g = armed({ star: 2 });
    const e = foe(g, 'leech', 14, 40, 60);
    g.wells.push({ x: 0, y: 40, d: 60, r: 30, life: 1.5, eaten: 0 });
    run(g, 0.6);
    expect(g.enemies).not.toContain(e);
  });
  it('lightning, shattering and flint all hurt what is ahead', () => {
    for (const build of [{ arc: 2 }, { frost: 3 }, { ricochet: 2 }, { echo: 1 }]) {
      const g = armed(build), e = foe(g, 'brood', 0, 40, 60);
      run(g, 1);
      expect(e.hp, JSON.stringify(build)).toBeLessThan(e.max);
    }
  });
  it('a roll steals shots, throws enemies and calls the sky down', () => {
    const g = armed({ thief: 2, bowling: 2, meteor: 2 });
    foe(g, 'brood', 3, 40, 3);
    g.bullets.push({ x: 5, y: 41, d: 5, vx: 0, vy: 0, vd: -1, life: 3, near: true });
    g.dodge(1, 0);
    g.step();
    expect(g.bullets).toEqual([]);
    expect(g.effects.some((e) => e.kind === 'steal')).toBe(true);
    expect(g.enemies[0]!.thrown).toBeGreaterThan(0);
    expect(g.meteors.length).toBe(2);
  });
  it('a turncoat fights for you and can never hurt you', () => {
    const g = armed({ turncoat: 3 });
    for (let i = 0; i < 5; i++) foe(g, 'leech', i * 4, 40, 60).hp = 0;
    g.step();
    const friend = g.enemies.find((e) => e.friend > 0)!;
    expect(friend).toBeDefined();
    friend.d = 0;
    friend.x = 0;
    friend.y = g.y;
    g.step();
    expect(g.hull).toBe(HULL);
  });
});

describe('whole runs', () => {
  const lap = (seed: number, bold: boolean): Roam => {
    const g = fresh(newCareer(), seed), bot = new RoamBot(new Rng(seed + 40), bold);
    while (g.time < 200 && (g.phase === 'running' || g.phase === 'choosing')) {
      bot.act(g);
      g.step();
      g.effects.length = 0;
    }
    return g;
  };
  it('the same seed and the same flying give the same run', () => {
    const [a, b] = [lap(4, true), lap(4, true)];
    expect([a.phase, a.x, a.s, a.kills, a.loot]).toEqual([b.phase, b.x, b.s, b.kills, b.loot]);
  });
  it('playing safe leaves you weak', () => {
    const sum = (bold: boolean) => [1, 2, 3].map((s) => lap(s, bold)).reduce((t, g) => ({ level: t.level + g.level, loot: t.loot + g.loot }), { level: 0, loot: 0 });
    const brave = sum(true), timid = sum(false);
    expect(brave.level).toBeGreaterThan(timid.level * 1.3);
    expect(brave.loot).toBeGreaterThan(timid.loot * 2);
  });
  it('stays within its limits when everything happens at once', () => {
    const g = fresh();
    for (const id of ['ember', 'undertow', 'keg', 'frost', 'ricochet'] as const) g.build[id] = 3;
    g.flown = 50_000;
    g.level = 16;
    g.laps = 4;
    const bot = new RoamBot(new Rng(9), true);
    for (let i = 0; i < 60 * 25; i++) {
      bot.act(g);
      g.hull = HULL;
      g.step();
      g.effects.length = 0;
      expect(g.enemies.length).toBeLessThanOrEqual(100);
      expect(g.bullets.length).toBeLessThanOrEqual(320);
      expect(Number.isFinite(g.x + g.y + g.s)).toBe(true);
    }
    expect(Object.keys(KINDS).length).toBe(7);
  });
});

describe('saving', () => {
  it('turns any input into a usable save', () => {
    for (const text of [null, '', '{', '[]', 'null', '{"bank":-4}', '{"bank":"x","ship":7}']) expect(parseCareer(text)).toEqual(newCareer());
    const c = { bank: 40, echo: true, ship: { ...noParts(), flint: 2 }, trips: 2 };
    expect(parseCareer(JSON.stringify(c))).toEqual(c);
    expect(parseCareer(JSON.stringify({ ship: Object.fromEntries(IDS.map((id) => [id, 99])) })).ship.ember).toBe(MAX_COPIES);
  });
});

describe('the thumb', () => {
  const make = () => {
    const seen = { flicks: [] as [number, number][], taps: 0, x: 0, y: 0 };
    const t = new Thumb((x, y) => seen.flicks.push([Math.sign(x), Math.sign(y)]), () => seen.taps++, (dx, dy) => { seen.x += dx; seen.y += dy; });
    return { t, seen };
  };
  it('passes on every pixel of a slide, from the first', () => {
    const { t, seen } = make();
    t.down(1, 200, 600, 0);
    t.move(1, 201, 599, 16);
    expect(seen).toMatchObject({ x: 1, y: -1 });
    t.move(1, 240, 560, 300);
    expect(seen).toMatchObject({ x: 40, y: -40 });
  });
  it('a fast slide never rolls until you let go', () => {
    const { t, seen } = make();
    t.down(1, 100, 600, 0);
    for (let i = 1; i <= 10; i++) t.move(1, 100 + i * 25, 600, i * 16);
    expect(seen.flicks).toEqual([]);
    for (let i = 1; i <= 10; i++) t.move(1, 350, 600, 160 + i * 16);
    t.up(1, 350, 600, 330);
    expect(seen.flicks).toEqual([]);
    t.down(2, 200, 600, 1000);
    t.move(2, 200, 570, 1016);
    t.up(2, 200, 530, 1040);
    expect(seen.flicks).toEqual([[0, -1]]);
  });
  it('turns only when held far to one side, and coming back stops it at once', () => {
    const { t } = make();
    t.down(1, 200, 600, 0);
    t.move(1, 214, 500, 100);
    expect(t.stick).toEqual({ x: 0, y: 0 });
    t.move(1, 400, 500, 300);
    expect(t.stick!.x).toBe(1);
    t.move(1, 330, 500, 400);
    expect(t.stick!.x).toBeCloseTo(0);
    t.up(1, 354, 500, 900);
    expect(t.stick).toBeNull();
  });
  it('a still touch is a tap', () => {
    const { t, seen } = make();
    t.down(3, 100, 100, 2000);
    t.up(3, 101, 100, 2060);
    expect(seen.taps).toBe(1);
  });
});
