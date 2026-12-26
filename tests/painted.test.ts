import { describe, expect, it } from 'vitest';
import { Core } from '../src/demos/core';
import { type CityState, FOLK } from '../src/demos/folk';
import { asleep, GUEST, lit, PADS, places } from '../src/demos/homely';
import { PAINTED, RELIEF } from '../src/demos/relief';
import { TIMES, TURN, Voyage } from '../src/demos/voyage';

const city = (o: Partial<CityState> = {}): CityState => ({ wake: 0, parts: [false, false, false], people: [], workshop: false, observatory: false, tower: false, ...o });
const all = FOLK.map((f) => f.id);

describe('the painted city', () => {
  it('starts with no light at all, and ends with all of it', () => {
    expect(Math.max(...lit(city()))).toBe(0);
    expect(asleep(0)).toBe(1);
    expect(Math.min(...lit(city({ wake: 1, parts: [true, true, true], workshop: true, observatory: true, tower: true })))).toBe(1);
    expect(asleep(1)).toBe(0);
  });
  it('only ever wakes further as light comes home, the pad first', () => {
    let was = lit(city());
    for (let w = 0.05; w <= 1; w += 0.05) {
      const now = lit(city({ wake: w }));
      now.forEach((v, i) => expect(v).toBeGreaterThanOrEqual(was[i]!));
      expect(now[0]).toBeGreaterThanOrEqual(Math.max(...now));
      was = now;
    }
  });
  it('wakes each house with its keeper, and each part with its boss', () => {
    const base = lit(city({ wake: 0.2 }));
    ([['workshop', 2], ['observatory', 3], ['tower', 4]] as const).forEach(([k, i]) => {
      const now = lit(city({ wake: 0.2, [k]: true }));
      now.forEach((v, n) => (n === i ? expect(v).toBeGreaterThan(base[n]! + 0.5) : expect(v).toBe(base[n])));
    });
    [0, 1, 2].forEach((i) => expect(lit(city({ wake: 0.2, parts: [i === 0, i === 1, i === 2] }))[5 + i]).toBeGreaterThan(base[5 + i]! + 0.3));
  });
  it('has a place for everyone, few of them near and nobody in anybody', () => {
    for (let n = 0; n <= all.length; n++) {
      const here = places(all.slice(0, n)), near = here.filter((p) => p.near);
      expect(here).toHaveLength(n);
      expect(near.length).toBeLessThanOrEqual(7);
      for (const a of here) for (const b of here) if (a !== b && a.near === b.near) expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(a.near ? 1.4 : 15);
    }
    expect(new Set(places(all).map((p) => `${p.x} ${p.y}`)).size).toBe(all.length);
  });
  it('keeps people clear of the ship and on the stone', () => {
    for (const [x, v] of [...Object.values(PADS), GUEST]) {
      expect(Math.hypot(x, v)).toBeGreaterThan(5);
      expect(Math.hypot(x, v)).toBeLessThan(8.6);
    }
  });
  it('knows how far away every part of the painting is', () => {
    expect(atob(RELIEF.data)).toHaveLength((RELIEF.w + 1) * (RELIEF.h + 1));
    // The middle of the pad is where the painter's camera says it is.
    expect((PAINTED.lens * PAINTED.high) / (PAINTED.y - PAINTED.horizon)).toBeCloseTo(PAINTED.away, 1);
  });
});

describe('between the painting and the canyon', () => {
  const fly = (v: Voyage, g: Core, seen: (v: Voyage) => void): void => {
    for (let i = 0; i < 60 * 8 && v.stage !== 'run' && v.stage !== 'city'; i++) {
      v.step(g, 1 / 60, g.cruise);
      seen(v);
    }
  };
  const ready = (): Core => {
    const g = new Core();
    g.board(3);
    return g;
  };
  /** The cloud on each side of every change of scene. */
  const changes = (v: Voyage, g: Core): number[] => {
    const out: number[] = [];
    let was = v.painted, cloud = v.cloud;
    fly(v, g, () => {
      if (v.painted !== was) out.push(Math.min(cloud, v.cloud));
      [was, cloud] = [v.painted, v.cloud];
    });
    return out;
  };
  it('changes only behind full cloud, on the way out and on the way in', () => {
    const g = ready(), v = new Voyage();
    v.launch(g);
    const out = changes(v, g);
    expect([out.length, v.stage, v.cloud, v.painted]).toEqual([1, 'run', 0, false]);
    expect(out[0]).toBeGreaterThan(0.99);
    g.s = -200;
    v.land(g);
    const home = changes(v, g);
    expect([home.length, v.stage, v.cloud, v.painted]).toEqual([1, 'city', 0, true]);
    expect(home[0]).toBeGreaterThan(0.99);
    expect(TIMES.launch).toBeLessThan(3);
    expect(TURN.home).toBeLessThan(1);
  });
  it('shows the city as soon as the cloud opens after a fall', () => {
    const g = ready(), v = new Voyage();
    v.fall(g);
    expect(v.painted).toBe(false);
    v.land(g);
    expect([v.painted, v.cloud]).toEqual([true, 1]);
  });
});
