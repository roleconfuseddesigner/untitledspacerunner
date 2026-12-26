import { describe, expect, it } from 'vitest';
import { growRock, layLog, layStone, REACH, SPARE } from '../src/demos/cliffs';
import { METAL, gapTo, THINGS, WORM, wormAt, type Thing } from '../src/demos/wild';
import type { Core } from '../src/demos/core';
import { DEMOS, wildCore } from './demo-bot';
import { Rng } from '../src/sim/rng';

// The picture and the rules must agree: no invisible walls, and no air that looks solid.
describe('rock that grows round the rules', () => {
  const g = wildCore();
  g.start(5);
  /** Is there rock in front of this point, seen from straight ahead? */
  const hit = (tris: ReturnType<typeof growRock>, x: number, y: number): boolean => {
    for (let i = 0; i < tris.length; i += 3) {
      const [a, b, c] = [tris[i]!, tris[i + 1]!, tris[i + 2]!], k = (p: number[], q: number[]): number => (q[0]! - p[0]!) * (y - p[1]!) - (q[1]! - p[1]!) * (x - p[0]!);
      const u = k(a, b), v = k(b, c), w = k(c, a);
      if ((u >= 0 && v >= 0 && w >= 0) || (u <= 0 && v <= 0 && w <= 0)) return true;
    }
    return false;
  };
  const solid = g.blocks.filter((b) => !b.worm && b.kind !== 'geyser' && b.kind !== 'fall'), cut = (b: (typeof solid)[number]): boolean => b.kind === 'bridge' || b.kind === 'gate';
  const some = solid.filter((b) => !b.log).slice(0, 80).map((b) => ({ b, w: g.half(b.s0), tris: (cut(b) ? layStone : growRock)(b, g.blocks, g.half(b.s0), new Rng(b.id + 1)) }));

  it('covers everything you can hit', () => {
    for (const { b, w, tris } of some) {
      const x0 = Math.max(b.x0, -w), x1 = Math.min(b.x1, w), y0 = Math.max(b.y0, REACH.low), y1 = Math.min(b.y1, REACH.high);
      for (let i = 0; i <= 12; i++) for (let j = 0; j <= 12; j++) {
        const x = x0 + ((x1 - x0) * (0.02 + i * 0.96)) / 12.01, y = y0 + ((y1 - y0) * (0.02 + j * 0.96)) / 12.01;
        expect(hit(tris, x, y), `stone ${b.id} is open at ${x}, ${y}`).toBe(true);
      }
    }
  });
  it('never looks bigger than it is where you fly', () => {
    for (const { b, tris } of some) for (const [x, y] of tris) {
      if (y < 7 || y > REACH.high) continue;
      expect(x).toBeGreaterThan(b.x0 - SPARE);
      expect(x).toBeLessThan(b.x1 + SPARE);
      expect(y).toBeGreaterThan(Math.min(7, b.y0) - SPARE);
      if (b.y1 < REACH.high) expect(y).toBeLessThan(b.y1 + SPARE);
    }
  });
  it('marks the edges you could clip, and stays light to draw', () => {
    const tree = some.find(({ b, w }) => b.kind === 'tree' && Math.abs(b.x0) < w - 8)!;
    expect(tree.tris.some((c) => c[5] === 0)).toBe(true);
    for (const { tris } of some) expect(tris.length / 3).toBeLessThan(1700);
  });
  it('wraps a fallen trunk round its rule', () => {
    const b = g.blocks.find((o) => o.log)!, { y, lean, r } = b.log!;
    for (const c of layLog(b, new Rng(3))) {
      const far = Math.hypot(c[1] - y - lean * c[0], c[2] - (b.s0 + b.s1) / 2);
      expect(far).toBeGreaterThan(r);
      expect(far).toBeLessThan(r + SPARE);
    }
  });
  it('deals every kind of thing, the easy ones first', () => {
    expect(new Set(g.blocks.map((b) => b.kind))).toEqual(new Set((Object.keys(THINGS) as Thing[]).filter((k) => !METAL.has(k) && k !== 'works' && k !== 'tower'))); // Metal stands only in the storm, towers in the drowned city, machinery in a boss.
    expect(['fall', 'bridge']).toContain(g.blocks[0]!.kind);
  });
  it('lets you duck under a leaping worm, and hits you if you fly into it', () => {
    const b = g.blocks.find((o) => o.worm)!, s = (b.s0 + b.s1) / 2, part = wormAt(b.worm!, 0, 6);
    expect(gapTo(b, part.x, part.y, s)).toBeLessThan(0);
    expect(gapTo(b, 0, 3, s)).toBeGreaterThan(5);
    // It comes from below the cloud, and it's on its way before you get there.
    expect(wormAt(b.worm!, WORM.run, 0).p).toBeLessThan(0);
  });
});

describe('Prizes', () => {
  /** Slides through the route on a grid, one easy step sideways at a time. */
  const sweep = (g: Core, from: Uint8Array, s0: number, s1: number): Uint8Array => {
    const N = 40, M = 20;
    let open = from;
    for (let s = s0; s < s1; s += 6) {
      const next = new Uint8Array(N * M), w = g.half(s) - 2;
      for (let i = 0; i < N; i++) for (let j = 0; j < M; j++) {
        const x = (i - N / 2) * 2, y = 3 + j * 2;
        if (Math.abs(x) > w || g.room(x, y, s).gap < 1.6) continue;
        for (let a = -1; a <= 1 && !next[i * M + j]; a++) for (let b = -1; b <= 1; b++) if (i + a >= 0 && i + a < N && j + b >= 0 && j + b < M && open[(i + a) * M + j + b]) next[i * M + j] = 1;
      }
      open = next;
    }
    return open;
  };
  it('can always be reached, and always leave you a way on', () => {
    for (const make of [wildCore, DEMOS.core]) for (let seed = 1; seed <= 14; seed++) {
      const g = make() as Core;
      g.start(seed);
      expect(g.pickups.length).toBeGreaterThan(12);
      for (const p of g.pickups) {
        expect(g.lane(p.x, p.y, p.s), `seed ${seed}, prize ${p.id}`).toBeGreaterThan(3);
        const at = sweep(g, new Uint8Array(800).fill(1), p.s - 260, p.s), on = at.map((v, k) => (v && Math.hypot((Math.floor(k / 20) - 20) * 2 - p.x, 3 + (k % 20) * 2 - p.y) < 4 ? 1 : 0));
        expect(on.some(Boolean), `seed ${seed}, prize ${p.id} is out of reach`).toBe(true);
        expect(sweep(g, on, p.s, p.s + 260).some(Boolean), `seed ${seed}, prize ${p.id} is a trap`).toBe(true);
      }
    }
  }, 60000);
});
