import { describe, expect, it } from 'vitest';
import type { Core } from '../src/demos/core';
import type { Foe } from '../src/demos/flight';
import { FIELD, Storm, STRIKE } from '../src/demos/storm';
import { gapTo } from '../src/demos/wild';
import { wildCore } from './demo-bot';

/** A run that has just turned off into the storm. `power` is how strong its guns are, next to what's normal there. */
function storm(seed = 3, { boss = false, power = 1 } = {}): { g: Core; r: Storm } {
  const g = wildCore();
  g.start(seed);
  g.away();
  g.time = 90;
  g.hunt = boss ? 5 : null;
  (g as unknown as { onto(w: { x: number; y: number; land: number }): void }).onto({ x: 0, y: 0, land: 5 });
  g.firepower = 100 * power;
  g.phase = 'running';
  return { g, r: g.realm as Storm };
}
/** One step, held in place, unhurt. */
function hold(g: Core, x: number, y: number, safe = 9): void {
  if (g.phase === 'choosing') g.choose(0);
  Object.assign(g, { x, y, vx: 0, vy: 0, safe, hull: 3 });
  g.effects.length = 0;
  g.step();
}
const quiet = (g: Core): void => { g.foes = []; g.bullets = []; };
/** Straight to its boss, once the drums are over. */
function fight(seed: number, power = 1): { g: Core; r: Storm; e: Foe } {
  const { g, r } = storm(seed, { boss: true, power });
  g.s = g.titanAt * g.length + 5;
  for (let i = 0; i < 900 && !(g.coming > 0); i++) hold(g, 0, 20);
  for (let i = 0; i < 900 && g.coming > 0; i++) hold(g, 0, 20);
  r.charge = 0;
  return { g, r, e: g.foes.find((o) => o.holds === 'thunderhead')! };
}

describe('copper', () => {
  it('stands in every stretch, with room to pass it', () => {
    for (const seed of [1, 2, 3, 4, 5]) {
      const { g } = storm(seed), copper = g.blocks.filter((b) => b.kind === 'coil' || b.kind === 'drum');
      expect(copper.length).toBeGreaterThan(6);
      for (const b of copper) expect(Math.max(g.half(b.s0) + b.x0, g.half(b.s0) - b.x1)).toBeGreaterThan(6);
    }
  });
  it('is as round as it looks', () => {
    const b = storm().g.blocks.find((o) => o.kind === 'coil')!, x = (b.x0 + b.x1) / 2, s = (b.s0 + b.s1) / 2, r = (b.x1 - b.x0) / 2, k = Math.SQRT1_2 * (r + 2);
    expect(gapTo(b, x + r + 2, 12, s)).toBeCloseTo(2);
    expect(gapTo(b, x + k, 12, s + k)).toBeCloseTo(2);
  });
  it('fills the ship beside it, and does nothing from afar', () => {
    const { g, r } = storm(), b = g.blocks.find((o) => o.kind === 'drum' && o.s0 > 300)!, side = b.x0 + b.x1 > 0 ? b.x0 : b.x1, out = Math.sign(side - (b.x0 + b.x1) / 2), y = (b.y0 + b.y1) / 2;
    const run = (away: number): number => {
      g.s = b.s0 - 30;
      r.charge = 0;
      let most = 0;
      while (g.s < b.s1) {
        hold(g, side + out * away, y);
        quiet(g);
        most = Math.max(most, r.charge);
      }
      return most;
    };
    expect(run(3)).toBe(1);
    expect(run(FIELD + 6)).toBe(0);
  });
});

describe('letting go', () => {
  it('leaps from enemy to enemy, and further with a fuller charge', () => {
    const jumps = (charge: number): number => {
      const { g, r } = storm();
      hold(g, 0, 20);
      quiet(g);
      for (let i = 0; i < 9; i++) Object.assign(g.add('mite', i * 2 - 8, 20), { d: 70 + i * 3, hp: 1e9, max: 1e9 });
      r.charge = charge;
      let n = 0;
      for (let i = 0; i < 12; i++) {
        hold(g, 0, 20);
        n += g.effects.filter((e) => e.kind === 'arc' && e.colour === 0xaebcff).length;
      }
      expect(r.charge).toBeLessThan(0.3);
      return n;
    };
    expect(jumps(0.4)).toBeGreaterThan(2);
    expect(jumps(1)).toBeGreaterThan(jumps(0.4));
  });
  it('keeps the charge while there is nothing to hit', () => {
    const { g, r } = storm();
    r.charge = 1;
    for (let i = 0; i < 30; i++) {
      quiet(g);
      hold(g, 0, 20);
      quiet(g);
      if (!g.foes.length) expect(r.charge).toBe(1);
    }
  });
});

describe('a strike', () => {
  /** Passes one strike `off` metres to its side. */
  function pass(off: number): { hits: number; charge: number; notice: number } {
    const { g, r } = storm();
    hold(g, 0, 20);
    g.blocks = [];
    (r as unknown as { copper: unknown[] }).copper = [];
    r.strikes = [];
    r.mark(g.s + 500, off);
    const [o] = r.strikes;
    let hits = 0, notice = 0;
    while (!o!.done) {
      quiet(g);
      hold(g, 0, 20, 0);
      hits += 3 - g.hull;
      if (o!.brew > 0) notice += 1 / 60;
    }
    if (hits) expect(g.lastHit).toBe('Lightning');
    return { hits, charge: r.charge, notice };
  }
  it('is seen coming for well over a second', () => expect(pass(30).notice).toBeGreaterThan(1.2));
  it('hurts in the red, fills you in the blue, and leaves you alone outside', () => {
    expect(pass(STRIKE.red - 1)).toMatchObject({ hits: 1, charge: 0 });
    expect(pass(STRIKE.red + 2)).toMatchObject({ hits: 0, charge: 1 });
    expect(pass(STRIKE.blue + 2)).toMatchObject({ hits: 0, charge: 0 });
  });
  it('leaves a way through the metal and round every strike that a person can reach', () => {
    for (const seed of [1, 2, 3]) {
      const { g, r } = storm(seed), N = 40, M = 14, STEPS = [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]] as const;
      let open = new Uint8Array(N * M).fill(1);
      for (let s = 200; s < g.length; s += 6) {
        const next = new Uint8Array(N * M), w = g.half(s) - 2, hot = r.strikes.filter((o) => Math.abs(o.s - s) < 6);
        for (let i = 0; i < N; i++) for (let j = 0; j < M; j++) {
          const x = (i - N / 2) * 2, y = 3 + j * 3;
          if (!STEPS.some(([a, b]) => open[Math.max(0, Math.min(N - 1, i + a)) * M + Math.max(0, Math.min(M - 1, j + b))])) continue;
          if (Math.abs(x) > w || hot.some((o) => Math.abs(o.x - x) < STRIKE.red + 1) || g.room(x, y, s).gap < 1.8) continue;
          next[i * M + j] = 1;
        }
        expect(next.some(Boolean), `seed ${seed} at ${s} m`).toBe(true);
        open = next;
      }
    }
  }, 60000);
  it('always leaves somewhere to be', () => {
    for (const seed of [1, 2, 3, 4]) {
      const { g, r } = storm(seed);
      for (const o of r.strikes) {
        const w = g.half(o.s) - 3, near = r.strikes.filter((q) => Math.abs(q.s - o.s) < 80);
        const free = Array.from({ length: 41 }, (_, i) => -w + (i / 20) * w).filter((x) => near.every((q) => Math.abs(q.x - x) > STRIKE.red + 1));
        expect(free.length).toBeGreaterThan(6);
      }
    }
  });
});

describe('The Thunderhead', () => {
  it('cannot be hurt in the dark, and opens to your bolt', () => {
    const { g, r, e } = fight(2);
    Object.assign(r.boss, { wait: 9, open: 0, lit: 0 });
    hold(g, 0, 20);
    const was = e.hp;
    expect(e.shut).toBe(true);
    for (let i = 0; i < 30; i++) {
      r.charge = 0;
      hold(g, 0, 20);
    }
    expect(e.hp).toBe(was);
    r.charge = 1;
    for (let i = 0; i < 12 && r.boss.open <= 0; i++) hold(g, 0, 20);
    hold(g, 0, 20);
    hold(g, 0, 20);
    expect(r.boss.open).toBeGreaterThan(5);
    expect(e.shut).toBe(false);
    expect(e.hp).toBeLessThan(was);
  });
  /** How long it lasts when `charge` says whether you ever use the copper. */
  function last(seed: number, power: number, charge: boolean): { seconds: number; rounds: number } {
    const { g, r } = fight(seed, power), t = g.time, titans = g.titans, seen = new Set<number>();
    for (let i = 0; i < 60 * 150 && g.titans === titans && !g.parting; i++) {
      if (!charge) r.charge = 0;
      else if (i % 420 === 60) r.charge = 1;
      hold(g, 0, 20);
      seen.add(r.boss.round);
    }
    return { seconds: g.titans > titans ? g.time - t : Infinity, rounds: seen.size };
  }
  it('shows every round to the strongest ship', () => {
    const { seconds, rounds } = last(3, 5000, true);
    expect(rounds).toBe(3);
    expect(seconds).toBeGreaterThan(22);
    expect(seconds).toBeLessThan(60);
  });
  it('falls to the weakest ship too, even one that never charges', () => {
    const with_ = last(3, 0.05, true), without = last(3, 0.05, false);
    expect(with_.seconds).toBeLessThan(75);
    expect(without.seconds).toBeLessThan(110);
    expect(without.rounds).toBe(3);
  });
});
