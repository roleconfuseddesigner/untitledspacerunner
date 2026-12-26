import { describe, expect, it } from 'vitest';
import { DRUMS, type Core } from '../src/demos/core';
import { BED, type Choir, Drowned, LANE, LANES, SURFACE } from '../src/demos/drowned';
import { type Foe, STEP } from '../src/demos/flight';
import { DROWNED } from '../src/demos/realm';
import { gapTo } from '../src/demos/wild';
import { play, wildCore } from './demo-bot';
import { open } from './demo-tools';

/** Off the first road and into the city. `alone` takes everything else away. */
const city = (seed = 3, alone = true, hunt = false): Core => {
  const g = wildCore();
  g.start(seed);
  g.time = 90;
  if (hunt) g.hunt = DROWNED;
  open(g).onto({ x: 0, y: 0, land: DROWNED });
  if (alone) {
    g.blocks = [];
    g.pickups = [];
    g.seams = [];
    open(g).waveIn = 1e9;
  }
  return g;
};
const sea = (g: Core): Drowned => g.realm as Drowned;
/** Steps on, held at one height, and kept safe. */
const at = (g: Core, y: number | ((t: number) => number), seconds: number, each: () => void = () => undefined): void => {
  for (let t = 0; t < seconds; t += STEP) {
    if (g.phase === 'choosing') g.choose(0);
    g.safe = 9;
    g.y = typeof y === 'number' ? y : y(t);
    g.vy = 0;
    g.step();
    each();
    g.effects.length = 0;
  }
};

describe('the water', () => {
  it('is crossed just by steering, both ways, without losing speed', () => {
    const g = city();
    g.y = 24;
    let low = 99, slowest = 999;
    const start = g.speed;
    for (let i = 0; i < 120; i++) { g.drag(0, -0.5); g.step(); low = Math.min(low, g.y); slowest = Math.min(slowest, g.speed); }
    expect(low).toBeLessThan(SURFACE - 15);
    expect(sea(g).under).toBe(true);
    for (let i = 0; i < 160; i++) { g.drag(0, 0.5); g.step(); slowest = Math.min(slowest, g.speed); }
    expect(g.y).toBeGreaterThan(SURFACE + 8);
    expect(sea(g).under).toBe(false);
    expect(slowest).toBeGreaterThanOrEqual(start * 0.98);
  });
  it('hides you from everything above, until you come up', () => {
    const g = city(), e = open(g).add('gunner', 0, 26) as Foe;
    Object.assign(e, { d: 70 });
    let shots = 0;
    at(g, 4, 4, () => { shots += g.bullets.length; });
    expect(shots).toBe(0);
    at(g, 24, 4, () => { shots += g.bullets.length; });
    expect(shots).toBeGreaterThan(0);
  });
  it('stops every shot, theirs and yours', () => {
    const g = city();
    g.bullets.push({ x: 0, y: 24, d: 60, vx: 0, vy: -20, vd: -50, life: 3, near: false });
    let lowest = 99;
    at(g, 5, 1.2, () => { for (const b of g.bullets) lowest = Math.min(lowest, b.y); });
    expect(lowest).toBeGreaterThan(SURFACE - 1);
    expect(g.bullets.length).toBe(0);
  });
  it('shortens your guns, unless the diver lives in your city', () => {
    const g = city();
    at(g, 4, 0.1);
    expect(open(g).reach).toBeLessThan(0.5);
    g.freed = ['ondra'];
    expect(open(g).reach).toBe(1);
  });
  it('gives a long dive a bigger leap: a splash that hits what is near, and fast guns', () => {
    const leap = (under: number): { hp: number; faster: number; size: number } => {
      const g = city();
      at(g, 6, under);
      const e = open(g).add('gunner', 4, 24) as Foe;
      Object.assign(e, { d: 40, od: 40, hp: 1e4, max: 1e4 });
      open(g).fire = () => false;
      let size = 0;
      at(g, 20, 0.05, () => { for (const o of g.effects) if (o.kind === 'splash') size = o.size; });
      return { hp: 1e4 - e.hp, faster: sea(g).haste(), size };
    };
    const small = leap(0.2), big = leap(2);
    expect(small.hp).toBe(0);
    expect(small.faster).toBe(1);
    expect(big.hp).toBeGreaterThan(20);
    expect(big.faster).toBeGreaterThan(1.7);
    expect(big.size).toBeGreaterThan(small.size * 2);
  });
  it('gets dark if you stay, then something comes, and it lets go when you leave', () => {
    const g = city(), hunters = (): Foe[] => g.foes.filter((e) => e.holds === 'hunter');
    at(g, 2, 4);
    expect(hunters().length).toBe(0);
    at(g, 2, 7);
    expect(sea(g).dark).toBeGreaterThan(0.9);
    expect(hunters().length).toBeGreaterThan(0);
    at(g, 24, 4, () => { for (const e of hunters()) expect(e.y).toBeLessThan(SURFACE); });
    expect(sea(g).dark).toBe(0);
    expect(hunters().every((e) => e.mode === 'hold')).toBe(true);
  });
  it('puts half the prizes and most of the ore below, where you can get at them', () => {
    let below = 0, all = 0, ore = 0, ores = 0;
    for (let seed = 1; seed <= 12; seed++) {
      const g = city(seed, false);
      for (const p of g.pickups) {
        all++;
        if (p.y < SURFACE) below++;
        expect(p.y).toBeGreaterThan(BED + 2);
        for (const b of g.blocks) if (b.s0 < p.s && b.s1 > p.s) expect(gapTo(b, p.x, p.y, p.s)).toBeGreaterThan(1.4);
      }
      for (const m of g.seams) { ores++; if (m.y < SURFACE) ore++; }
    }
    expect(below / all).toBeGreaterThan(0.35);
    expect(below / all).toBeLessThan(0.65);
    expect(ore / ores).toBeGreaterThan(0.6);
  });
  it('always leaves a way over and a way under', () => {
    for (let seed = 1; seed <= 10; seed++) {
      const g = city(seed, false);
      for (let s = 320; s < g.length - 500; s += 12) {
        const half = g.half(s) - 3, best = (from: number, to: number): number => {
          let most = 0;
          for (let x = -half; x <= half; x += 2) for (let y = from; y <= to; y += 2) most = Math.max(most, g.room(x, y, s).gap);
          return most;
        };
        expect(best(SURFACE + 2, 40), `over the water at ${s}, seed ${seed}`).toBeGreaterThan(2.6);
        expect(best(BED + 3, SURFACE - 2), `under the water at ${s}, seed ${seed}`).toBeGreaterThan(2.6);
      }
    }
  });
});

describe('The Low Choir', () => {
  const parts = ['sing', 'dive', 'deep', 'breach'] as const;
  /** Fights it: over the water it aims low down, and it dives when the boss does. */
  const fight = (firepower: number, follow = true, seed = 3): { g: Core; seconds: number; seen: Set<string>; verses: number } => {
    const g = city(seed, true, true), seen = new Set<string>();
    g.firepower = firepower;
    g.s = g.length * 0.45 + 5;
    open(g).waveIn = 0;
    at(g, 24, DRUMS.at(-1)! + 0.3);
    open(g).waveIn = 1e9;
    const boss = g.boss!, choir = sea(g).boss as Choir;
    let seconds = 0, verses = 0;
    for (; seconds < 170 && boss.hp > 0; seconds += STEP) {
      seen.add(choir.part);
      verses = Math.max(verses, choir.verse);
      g.foes = g.foes.filter((e) => e === boss);
      g.s = g.length * 0.5;
      g.x = Math.max(-24, Math.min(24, boss.x));
      at(g, choir.part === 'deep' && follow ? Math.min(10, boss.y) : Math.max(SURFACE + 3, Math.min(boss.y, 36)), STEP / 2);
    }
    return { g, seconds, seen, verses };
  };
  it('is the boss of the city, and keeps away from other lands', () => {
    const g = city(3, true, true);
    expect(g.theirs).toBe(true);
    expect(g.boss).toBeFalsy();
  });
  it('is first a shadow under the water, then comes up in front', () => {
    const g = city(3, true, true);
    open(g).arrive();
    let low = true, near = 999;
    at(g, 24, DRUMS.at(-1)! * 0.7, () => { low &&= g.boss!.y < SURFACE - 8; near = Math.min(near, g.boss!.d); });
    expect(low).toBe(true);
    expect(near).toBeLessThan(35);
    at(g, 24, DRUMS.at(-1)! * 0.32);
    expect(g.boss!.y).toBeGreaterThan(SURFACE + 6);
  });
  it('shows every part of itself however strong you are', () => {
    const { seconds, seen, verses, g } = fight(1e9);
    console.log(seconds, [...seen], verses, g.phase, g.boss?.hp);
    for (const p of parts) expect(seen.has(p), p).toBe(true);
    expect(verses).toBe(2);
    expect(seconds).toBeGreaterThan(12);
    expect(g.titans).toBe(1);
  });
  it('lasts about a minute for a plain gun, and can never be stuck', () => {
    for (const power of [100, 200, 400]) {
      const { seconds } = fight(power);
      console.log('choir', power, seconds.toFixed(1));
      expect(seconds).toBeLessThan(120);
    }
    console.log('choir from above', fight(200, false).seconds.toFixed(1));
    expect(fight(200, false).seconds).toBeLessThan(160);
  });
  it('leaves a gap in every row of notes that you can sit in', () => {
    const g = city(3, true, true);
    open(g).arrive();
    at(g, 24, DRUMS.at(-1)! + 0.2);
    const rows: number[][] = [];
    let last = 0;
    at(g, 24, 9, () => {
      if (g.bullets.length > last) rows.push(g.bullets.slice(last).map((b) => b.x + b.vx * (b.d / -b.vd)).sort((a, b) => a - b));
      last = g.bullets.length;
    });
    expect(rows.length).toBeGreaterThan(8);
    for (const r of rows) {
      const edges = [-(LANES / 2) * LANE - 4, ...r, (LANES / 2) * LANE + 4];
      expect(Math.max(...edges.slice(1).map((x, i) => x - edges[i]!))).toBeGreaterThan(LANE * 1.9);
    }
  });
});

it('is fair: someone who plays like a person gets through the city', () => {
  let through = 0;
  const falls: string[] = [];
  for (let seed = 1; seed <= 8; seed++) {
    const g = wildCore();
    let moved = false, end = false;
    play(g, seed, { seconds: 150, each: () => {
      if (!moved && g.s > 60) { moved = true; g.time = 90; g.hunt = DROWNED; open(g).onto({ x: 0, y: 0, land: DROWNED }); }
      if (moved && g.stage > 2) end = true;
    } });
    if (end || g.phase !== 'lost') through++;
    else falls.push(`${g.lastHit} at ${Math.round(g.s)}`);
  }
  console.log('through', through, falls);
  expect(through).toBeGreaterThanOrEqual(3);
}, 40_000);
