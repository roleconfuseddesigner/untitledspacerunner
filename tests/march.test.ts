import { describe, expect, it } from 'vitest';
import { Core } from '../src/demos/core';
import { STEP } from '../src/demos/flight';
import { barAt, BEAT, bend, footAt, GALLERY, legAt, legGap, March, RIG, type Walker } from '../src/demos/march';
import { play, wildCore } from './demo-bot';

const SEEDS = [1, 2, 3, 7, 42, 99];
const begin = (seed: number, hunt: number | null = null): { g: Core; m: March } => {
  const g = wildCore();
  g.hunt = hunt;
  g.start(seed);
  return { g, m: g.realm as March };
};
/** Flies on, straight and unharmed. */
const fly = (g: Core, until: () => boolean, x = 0, y = 20, most = 4000): void => {
  for (let i = 0; i < most && !until(); i++) {
    if (g.phase === 'choosing') g.choose(0);
    Object.assign(g, { x, y, vx: 0, vy: 0, safe: 9, hull: 3 });
    g.step();
    g.effects.length = 0;
  }
};
const one = (): Walker => ({ s0: 1000, x: 0, wide: 18, since: 0, ids: [0, 0] });

describe('the machines', () => {
  it('walk to one beat, one foot at a time', () => {
    const w = one();
    for (let beat = 3; beat < 12; beat++) {
      const k = (beat % 2) as 0 | 1;
      // Just before the beat it is still in the air, and on it, it stands where the ring said.
      const before = footAt(w, k, beat * BEAT - 0.03), after = footAt(w, k, beat * BEAT + 0.001);
      expect(before.swing).toBeGreaterThan(0.9);
      expect(after.swing).toBe(-1);
      expect(after.s).toBeCloseTo(before.to, 3);
      expect(footAt(w, (1 - k) as 0 | 1, beat * BEAT - 0.03).lift).toBe(0);
    }
  });
  it('show where a foot will land at least 1.2 seconds before', () => {
    const w = one();
    for (let t = 5; t < 12; t += 0.05) for (const k of [0, 1] as const) {
      const f = footAt(w, k, t);
      if (f.swing > 0 && f.swing < 0.1) expect(footAt(w, k, t + 1.2).swing).toBeGreaterThan(0);
      if (f.swing > 0) expect(footAt(w, k, t + BEAT * (1 - f.swing) + 0.01).s).toBeCloseTo(f.to, 3);
    }
  });
  it('have legs that never come apart', () => {
    for (let lift = 0; lift <= RIG.lift; lift += 4) for (const off of [-20, 0, 20]) {
      const l = bend([11, RIG.hip, 0], 18, off, lift, 1), far = (a: readonly number[], b: readonly number[]): number => Math.hypot(a[0]! - b[0]!, a[1]! - b[1]!, a[2]! - b[2]!);
      expect(far(l.ankle, l.knee)).toBeCloseTo(RIG.shin, 1);
      expect(far(l.knee, l.hip)).toBeCloseTo(RIG.thigh, 1);
    }
  });
  it('always leave the middle open', () => {
    for (const seed of SEEDS) {
      const { g, m } = begin(seed);
      expect(m.walkers.length).toBeGreaterThan(1);
      for (const w of m.walkers) for (let t = 0; t < 40; t += 0.35) for (let s = w.s0 - 40; s < w.s0 + 420; s += 9) for (const y of [4, 20, 40]) {
        const mine = { ...w, since: 0 };
        for (const k of [0, 1] as const) expect(legGap(legAt(mine, k, t), w.x, y, s)).toBeGreaterThan(4);
      }
      expect(g.phase).toBe('running');
    }
  });
  it('meet you within 25 seconds, and keep other things out of their way', () => {
    for (const seed of SEEDS) {
      const { g, m } = begin(seed);
      expect((m.walkers[0]!.s0 - 420) / 78).toBeLessThan(25);
      for (const o of m.open) {
        for (const b of g.blocks) if (b.kind !== 'leg' && b.kind !== 'works') expect(b.s1 < o.from || b.s0 > o.to).toBe(true);
        for (const c of g.caves) expect(c.to < o.from || c.from > o.to).toBe(true);
        for (const p of g.pickups) if (p.s > o.from && p.s < o.to) expect(Math.min(...m.walkers.map((w) => Math.abs(w.x - p.x)))).toBeLessThan(4);
      }
      g.blocks.forEach((b, i) => expect(b.id).toBe(i));
    }
  });
  it('cost one shield when you fly into a leg, and never two', () => {
    const { g, m } = begin(3), w = m.walkers[0]!;
    fly(g, () => g.s > w.s0 - 90);
    const x = w.x + w.wide;
    let lost = 0;
    for (let i = 0; i < 220; i++) {
      Object.assign(g, { x, y: 12, vx: 0, vy: 0 });
      if (i === 0) Object.assign(g, { hull: 3, safe: 0, foes: [], bullets: [] });
      g.foes = [];
      g.bullets = [];
      const before = g.hull;
      g.step();
      if (g.hull < before) {
        lost++;
        expect(g.lastHit).toBe('A giant’s foot');
      }
    }
    expect(lost).toBeLessThanOrEqual(1);
  });
  it('warn you of a leg on your line', () => {
    const { g, m } = begin(3), w = m.walkers[0]!;
    let warned = 0, seen = 0;
    fly(g, () => {
      const d = w.s0 + 20 - g.s;
      if (d < 120 && d > 40) {
        seen++;
        if (g.ahead?.kind === 'leg') warned++;
      }
      return d < 40;
    }, w.x + w.wide, 8);
    expect(seen).toBeGreaterThan(20);
    expect(warned / seen).toBeGreaterThan(0.3);
  });
});

describe('the Bellwether', () => {
  it('waits at the end of the first stretch when you hunt it, and otherwise at the second', () => {
    expect(begin(1, 0).g.theirs).toBe(true);
    expect(begin(1).g.theirs).toBe(false);
  });
  it('leaves a way through everything inside it', () => {
    for (const seed of SEEDS) {
      const { m } = begin(seed, 0);
      expect(m.boss.works.length).toBe(18);
      for (const w of m.boss.works) for (let t = 0; t < 8; t += 0.4) {
        let best = 0;
        for (let x = -15; x <= 15; x += 1.5) for (let y = 3.5; y <= 33; y += 1.5) {
          const gap = Math.min(...w.bars.map((b) => { const p = barAt(b, t), c = Math.cos(p.turn), n = Math.sin(p.turn), u = (x - p.x) * c + (y - p.y) * n, v = (y - p.y) * c - (x - p.x) * n; return Math.hypot(Math.max(Math.abs(u) - b.long, 0), Math.max(Math.abs(v) - b.thick, 0)); }));
          best = Math.max(best, Math.min(gap, GALLERY.half - Math.abs(x)));
        }
        expect(best).toBeGreaterThan(3);
      }
    }
  });
  const fight = (seed: number, might: number): { time: number; stages: string[]; g: Core } => {
    const { g, m } = begin(seed, 0), stages: string[] = [];
    let from = 0, to = 0;
    fly(g, () => {
      if (m.boss.stage !== stages.at(-1)) stages.push(m.boss.stage);
      if (g.boss && !from) from = g.time;
      const e = g.boss;
      if (e && !e.shut) e.hp -= might * e.max * STEP;
      if (from && !g.boss && !to) to = g.time;
      return !!g.parting;
    }, 0, 20, 60 * 170);
    if (!g.titans) console.log({ seed, might, stages: stages.join(), s: g.s, L: g.length, phase: g.phase, time: to - from, t: g.time, deep: g.deep });
    return { time: to - from, stages, g };
  };
  it.each([['no guns at all', 0], ['ordinary guns', 0.05], ['absurd guns', 50]])('shows every part and ends, with %s', (_, might) => {
    for (const seed of [1, 7]) {
      const { time, stages, g } = fight(seed, might);
      for (const s of ['turn', 'pass', 'vault', 'kneel', 'inside', 'out']) expect(stages).toContain(s);
      expect(time).toBeGreaterThan(30);
      expect(time).toBeLessThan(62);
      expect(g.titans).toBe(1);
      expect(g.parting).not.toBeNull();
      expect(g.loot.cores).toBe(1);
    }
  });
  it('can be flown by a person', () => {
    let through = 0, hits = 0;
    const by: Record<string, number> = {};
    for (const seed of [1, 2, 3, 4]) {
      const g = wildCore();
      g.hunt = 0;
      let hull = 0;
      play(g, seed, { skill: 1, plan: true, seconds: 150, each: () => {
        if (g.hull < hull && g.boss) {
          hits++;
          by[g.lastHit] = (by[g.lastHit] ?? 0) + 1;
        }
        if (g.boss && g.hull < 2) g.hull = 2;
        hull = g.hull;
      } });
      if (g.titans) through++;
    }
    console.log('bellwether:', { through, hits, by });
    expect(through).toBeGreaterThan(1);
  }, 30_000);
});
