import { describe, expect, it } from 'vitest';
import { along, CEILING, EXPOSED, LAP, Planet, PLACES, RING, SIDE, passage, river } from '../src/roam/planet';
import { IDS, LEARN, MAX_COPIES, MAX_KINDS, noParts, offer, PARTS } from '../src/roam/parts';
import { BITE, DRIVE_SECONDS, HULL, KINDS, newCareer, Roam, SALVAGE, SKIM, STEP, wormLink, type Career, type Enemy, type EnemyKind } from '../src/roam/roam';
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
/** Empty sky over the last stretch, where nothing spawns and nothing stands. */
const calm = (career?: Career): Roam => {
  const g = fresh(career);
  g.s = 11_320;
  g.y = 40;
  inside(g).place = 'home';
  return g;
};
const run = (g: Roam, seconds: number, each?: () => void): void => {
  for (let i = 0; i < Math.round(seconds * 60); i++) {
    each?.();
    g.step(STEP);
  }
};
const foe = (g: Roam, kind: EnemyKind, x: number, y: number, d: number): Enemy => inside(g).add(kind, x, y, d)!;

describe('the planet', () => {
  it('is the same every time, and joins up after a lap', () => {
    const again = new Planet();
    expect(again.beams).toEqual(planet.beams);
    for (let x = -280; x <= 280; x += 40) expect(Math.abs(planet.height(x, 0.01) - planet.height(x, LAP - 0.01))).toBeLessThan(0.2);
    expect(PLACES[0]!.from).toBe(0);
    PLACES.forEach((p, i) => expect(p.to).toBe(PLACES[i + 1]?.from ?? LAP));
  });
  it('never puts treasure inside rock', () => {
    const g = fresh();
    const stuck = planet.prizes.filter((p) => g.clearance(p.x, p.y, p.s) < 0 || planet.height(p.x, p.s) > p.y + 2);
    expect(stuck.length / planet.prizes.length).toBeLessThan(0.03);
    for (const p of planet.prizes) if (p.kind === 'core' || p.kind === 'echo') expect(g.clearance(p.x, p.y, p.s)).toBeGreaterThan(2);
  });
  it('always leaves room to get through', () => {
    const g = fresh();
    for (let s = 0; s < LAP; s += 20) {
      let open = 0;
      for (let x = -SIDE + 20; x < SIDE - 10; x += 10) for (let y = 10; y < EXPOSED; y += 8) if (planet.height(x, s) < y - 3 && g.clearance(x, y, s) > 4) open++;
      expect(open, `at ${s} m`).toBeGreaterThan(8);
    }
  });
  it('has nothing standing in the way home', () => {
    const g = fresh();
    for (let s = LAP - 250; s < LAP; s += 5) expect(g.clearance(0, RING.y, s)).toBeGreaterThan(RING.r);
  });
});

describe('flying', () => {
  it('always goes forward and follows the thumb both ways', () => {
    const g = calm();
    const s = g.s;
    g.steer({ x: 1, y: 1 });
    run(g, 0.6);
    expect(g.s).toBeGreaterThan(s + 40);
    expect(g.x).toBeGreaterThan(20);
    expect(g.y).toBeGreaterThan(52);
  });
  it('a slide lands almost at once, all of it, and then stops dead', () => {
    const g = calm(), x = g.x, y = g.y;
    g.drag(8, 5);
    run(g, 0.1);
    expect(g.x - x).toBeGreaterThan(7);
    run(g, 0.3);
    expect(g.x - x).toBeCloseTo(8, 1);
    expect(g.y - y).toBeCloseTo(5, 1);
    expect(Math.abs(g.vx)).toBeLessThan(0.5);
  });
  it('a roll ends cleanly instead of sliding on', () => {
    const g = calm();
    g.dodge(1, 0);
    run(g, 0.3);
    const x = g.x;
    run(g, 0.5);
    expect(g.x - x).toBeLessThan(2);
  });
  it('is capped softly by the sky, the mountains and the ground', () => {
    const g = calm();
    g.steer({ x: 1, y: 1 });
    run(g, 5, () => { g.s = 11_400; g.rays = []; });
    expect(g.y).toBeLessThan(CEILING + 8);
    expect(g.x).toBeLessThan(SIDE + 10);
    g.steer({ x: -1, y: -1 });
    run(g, 3, () => { g.s = 11_400; });
    expect(g.y).toBeGreaterThan(planet.height(g.x, g.s));
    expect(g.hull).toBe(HULL);
  });
  it('canyon walls push you back in and never lift you out', () => {
    const g = fresh();
    g.s = 1500;
    g.x = 0;
    for (let x = -60; x < 60; x += 2) if (planet.height(x, 1500) < planet.height(g.x, 1500)) g.x = x;
    g.y = 16;
    g.steer({ x: 1, y: 0 });
    run(g, 1.2, () => { g.s = 1500; g.safe = 1; });
    expect(g.y).toBeLessThan(34);
  });
  it('a roll dodges at once, protects briefly, then needs a rest', () => {
    const g = calm();
    g.dodge(-1, 0);
    expect(g.safe).toBeGreaterThan(0);
    const x = g.x;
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

describe('risk', () => {
  const beside = (gap: number): Roam => {
    const g = calm();
    planet.near(g.s, () => undefined);
    // A wall of our own, exactly as far away as asked.
    const beam = { look: 'rock' as const, a: { x: g.x + gap + 3, y: 0, s: g.s - 50 }, b: { x: g.x + gap + 3, y: 80, s: g.s + 150 }, ra: 3, rb: 3, falls: 0 };
    inside(g).planet = Object.assign(Object.create(planet), { near: (_: number, each: (b: typeof beam, i: number) => void) => each({ ...beam, a: { ...beam.a, y: g.y, s: g.s - 50 }, b: { ...beam.b, y: g.y + 0.1, s: g.s + 50 } }, 9999) });
    return g;
  };
  it('skimming rock heats up, and closer is hotter', () => {
    const near = beside(1.8), far = beside(6), clear = beside(SKIM + 3);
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
    const g = beside(-1);
    g.heat = 99;
    inside(g).warm(5);
    expect(g.drive).toBeCloseTo(DRIVE_SECONDS);
    run(g, 0.2);
    expect(g.hull).toBe(HULL);
    expect(g.smashed.size).toBe(1);
    expect(g.multiplier).toBe(5);
  });
  it('without it, rock costs one hull and one only', () => {
    const g = beside(-1);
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
    g.time = 20;
    run(g, 6, () => { g.y = EXPOSED + 10; g.x = 0; g.s = 11_400; });
    expect(g.hull).toBeLessThan(HULL);
  });
  it('a near miss pays', () => {
    const g = calm();
    g.bullets.push({ x: g.x + 3, y: g.y, d: 2, vx: 0, vy: 0, vd: -60, life: 3, near: false });
    run(g, 0.1);
    expect(g.heat).toBeGreaterThan(3);
  });
});

describe('enemies', () => {
  it('leeches clamp on, drag you, and bite unless you roll', () => {
    const g = calm();
    foe(g, 'leech', g.x, g.y, 12);
    run(g, 0.5, () => { g.shots = []; });
    expect(g.latched).toBe(1);
    expect(g.hull).toBe(HULL);
    run(g, BITE, () => { g.shots = []; g.s = 11_400; });
    expect(g.hull).toBe(HULL - 1);
    g.safe = 0;
    foe(g, 'leech', g.x, g.y, 12);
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
    run(still.g, 2.5, () => { still.g.shots = []; still.g.s = 11_400; still.e.hp = 20; if (still.e.mode === 'aim') warned++; });
    expect(warned).toBeGreaterThan(30);
    expect(still.g.hull).toBe(HULL - 1);
    const quick = start();
    run(quick.g, 1.5, () => { quick.g.shots = []; quick.g.s = 11_400; quick.e.hp = 20; if (quick.e.mode === 'charge') quick.g.steer({ x: 1, y: 0 }); });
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
    const w = { s: 0, from: -30, to: 30, top: 40, t: 0, hit: false };
    expect(wormLink(w, 0)).toBeNull();
    expect(wormLink({ ...w, t: 0.45 }, 0)!.y).toBeGreaterThan(30);
    expect(wormLink({ ...w, t: 1.4 }, 14)).toBeNull();
  });
  it('beams glow for a moment before they burn', () => {
    const g = calm();
    g.rays.push({ across: true, at: g.y, move: 0, warn: 0.5, life: 0.5 });
    run(g, 0.45);
    expect(g.hull).toBe(HULL);
    run(g, 0.2);
    expect(g.hull).toBe(HULL - 1);
  });
  it('the Warden wakes at its place, and killing it pays', () => {
    const g = fresh();
    g.s = 9090;
    g.y = 40;
    run(g, 0.3);
    const boss = g.enemies.find((e) => e.kind === 'warden')!;
    expect(boss).toBeDefined();
    boss.hp = 0;
    g.step();
    expect(g.phase).toBe('choosing');
    expect(g.worth).toBe(2);
    expect(g.drops.filter((d) => d.kind === 'ore').length).toBeGreaterThan(15);
  });
});

describe('home', () => {
  const arrive = (x: number, career = newCareer()): Roam => {
    const g = calm(career);
    g.s = LAP - 60;
    g.x = x;
    g.y = RING.y;
    g.loot = 30;
    g.build.arc = 2;
    run(g, 1.2);
    return g;
  };
  it('through the ring keeps all the loot and the ship as it is', () => {
    const g = arrive(0);
    expect(g.phase).toBe('home');
    expect(g.career).toMatchObject({ bank: 30, trips: 1 });
    expect(g.career.ship.arc).toBe(2);
    g.start(2);
    expect(g.build.arc).toBe(2);
    expect(g.level).toBe(3);
  });
  it('past it starts a harder lap, with the treasure back', () => {
    const g = arrive(80);
    expect(g.phase).toBe('running');
    expect(g.laps).toBe(1);
    expect(g.taken.size).toBe(0);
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
    friend.x = g.x;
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
    expect([a.phase, a.s, a.kills, a.loot]).toEqual([b.phase, b.s, b.kills, b.loot]);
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
    g.s = LAP * 4 + 9000;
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
    expect(along(g.s)).toBeLessThan(LAP);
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
  it('glides only when held far to one side, and coming back stops it at once', () => {
    const { t } = make();
    t.down(1, 200, 600, 0);
    t.move(1, 228, 500, 100);
    expect(t.stick).toEqual({ x: 0, y: 0 });
    t.move(1, 400, 500, 300);
    expect(t.stick!.x).toBe(1);
    t.move(1, 342, 500, 400);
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

describe('the shape of the world', () => {
  const planet = new Planet();
  it('has a roof over the Hollow, and open sky everywhere else', () => {
    let roofed = 0, all = 0;
    for (let s = 2520; s < 3240; s += 20) for (let x = -200; x <= 200; x += 20) {
      all++;
      if (planet.roof(x, s) < 100) roofed++;
    }
    expect(roofed / all).toBeGreaterThan(0.6);
    for (let s = 3400; s < 12000 + 2300; s += 50) expect(planet.roof(0, s)).toBeGreaterThan(120);
  });
  it('always leaves a way through the Hollow, tall enough to fly', () => {
    for (let i = 0; i < 3; i++) for (let s = 2500; s < 3260; s += 5) {
      const x = passage(i, s);
      expect(planet.roof(x, s) - planet.height(x, s)).toBeGreaterThan(14);
    }
  });
  it('never puts a core or signal inside rock', () => {
    for (const p of planet.prizes) if (p.kind === 'core' || p.kind === 'echo') {
      expect(p.y).toBeGreaterThan(planet.height(p.x, p.s) + 2);
      expect(p.y).toBeLessThan(planet.roof(p.x, p.s) - 2);
    }
  });
  it('a roof holds you down', () => {
    const g = new Roam(planet, newCareer());
    g.start(3);
    Object.assign(g, { s: 2600, x: passage(1, 2600), y: 15, safe: 99 });
    for (let i = 0; i < 60; i++) {
      g.steer({ x: 0, y: 1 });
      g.step();
      expect(g.y).toBeLessThan(planet.roof(g.x, g.s) + 1);
    }
  });
  it('a held turn outruns the bends of the canyon', () => {
    let bend = 0;
    for (let s = 1000; s < 2400; s += 5) bend = Math.max(bend, Math.abs(river(0, s + 5) - river(0, s)) / 5);
    const g = new Roam(planet, newCareer());
    g.start(3);
    Object.assign(g, { s: 11400, y: 40, safe: 99 });
    g.steer({ x: 0.98, y: 0 });
    for (let i = 0; i < 20; i++) g.step();
    expect(g.vx).toBeGreaterThan(bend * g.speed);
  });
});
