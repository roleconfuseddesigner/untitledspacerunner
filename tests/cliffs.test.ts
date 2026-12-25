import { describe, expect, it } from 'vitest';
import { growRock, layLog, layStone, REACH, SPARE } from '../src/demos/cliffs';
import { gapTo, THINGS, WORM, wormAt } from '../src/demos/wild';
import { wildCore } from './demo-bot';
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
    expect(new Set(g.blocks.map((b) => b.kind))).toEqual(new Set(Object.keys(THINGS)));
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
