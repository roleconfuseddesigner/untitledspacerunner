import { STEP, type Flight, type Option } from '../src/demos/flight';
import { gapTo } from '../src/demos/wild';
import { Core } from '../src/demos/core';
import { Rng } from '../src/sim/rng';
import { Storm, STRIKE } from '../src/demos/storm';
import { Streak } from '../src/demos/streak';
import { Tail } from '../src/demos/tail';
import { Wake } from '../src/demos/wake';
import { Wear } from '../src/demos/wear';

/** Picks like someone with a plan: evolve, then fuse, then whatever completes what they have. */
const wise = (o: Option[]): number => {
  const worth = (c: Option): number => (c.sort === 'Evolve' ? 9 : c.sort === 'Fuse' ? 8 : c.tag === '3' ? 6 : c.pair?.has && c.tag !== '1' ? 5 : c.pair?.has ? 4 : c.tag !== '1' ? 3 : 1);
  return o.map((c, i) => ({ i, w: worth(c) })).sort((a, b) => b.w - a.w)[0]!.i;
};
/** Plays like a person: looks every 0.15 s, aims for the roomiest way through, and wants what the demo rewards. */
export function play(g: Flight, seed: number, { skill = 1, greed = 1, turns = 0, seconds = 260, hunt = 1, plan = false, boarded = false, seek = null as number | null, each = (): void => undefined } = {}): Flight {
  const rng = new Rng(seed * 7 + 1);
  // From the pad, or straight into the air.
  if (boarded) (g as Core).away();
  else g.start(seed);
  let aim = { x: 0, y: 18 }, look = 0, act = 1;
  for (let t = 0; t < seconds / STEP && g.phase !== 'won' && g.phase !== 'lost'; t++) {
    if (g.phase === 'choosing') g.choose(plan ? wise(g.choice!.options) : Math.floor(rng.next() * g.choice!.options.length));
    if ((look -= STEP) <= 0) {
      look = 0.15 + rng.next() * 0.1 * (2 - skill);
      let best = Infinity;
      const half = g.half(g.s + 60), want: { x: number; y: number; pull: number }[] = [];
      if (g instanceof Tail) for (const l of g.loose) want.push({ x: l.x, y: l.y, pull: 3 });
      if (g instanceof Wear) for (const a of g.adrift) if (a.d < 60) want.push({ x: a.x, y: a.y, pull: 3 });
      if (g instanceof Wake) for (const r of g.runes) if (!r.lit && r.s > g.s && r.s < g.s + 170) want.push({ x: r.x, y: r.y, pull: 2.5 });
      if (g instanceof Core) for (const p of g.pickups) if (!p.gone && p.s > g.s && p.s < g.s + 190) want.push({ x: p.x, y: p.y, pull: 2.4 * greed });
      // Guns shoot straight ahead, so you have to point at things.
      const cage = g instanceof Core ? g.foes.find((e) => e.kind === 'jailer' && e.holds && e.d > 0) : undefined;
      if (cage) want.push({ x: cage.x, y: cage.y, pull: 2.6 * Math.max(0.6, hunt) });
      if (g instanceof Core && hunt && !cage) {
        const near = g.foes.filter((e) => e.d > 15 && e.d < 110 && e.mode !== 'charge').sort((a, b) => Math.hypot(a.x - g.x, a.y - g.y) - Math.hypot(b.x - g.x, b.y - g.y))[0];
        if (near && !want.length) want.push({ x: near.x, y: Math.max(5, near.y), pull: 1.3 * hunt });
      }
      // Ore, when there is nothing better to point at.
      if (g instanceof Core && greed && !want.length) for (const m of g.seams) if (m.left > 0 && m.s > g.s + 25 && m.s < g.s + 170) want.push({ x: m.x - m.side * 3, y: m.y, pull: 1.6 * greed });
      // At a parting, some people turn off and some go deeper.
      if (g instanceof Core && g.parting) {
        const ways = g.parting.ways.filter((w) => !w.home), to = ways.find((w) => w.land === seek) ?? ((g.stage * 0.618) % 1 < turns && g.land !== seek ? ways[0] : undefined);
        want.push(to ? { ...to, pull: 6 } : { x: 0, y: 18, pull: 6 });
      }
      for (let i = 0; i < 46; i++) {
        const p = i === 0 ? aim : { x: rng.range(-half + 4, half - 4), y: rng.range(g.floor(g.s) + 4, 38) };
        let c = Math.hypot(p.x - g.x, p.y - g.y) * 0.5 + Math.abs(p.y - 18) * 0.1;
        const extra = g instanceof Wear ? g.width / 2 : 1.4;
        for (const b of g.blocks) {
          const away = b.s0 - g.s;
          if (b.s1 < g.s || away > 150) continue;
          const gap = gapTo(b, p.x, p.y, (b.s0 + b.s1) / 2);
          if (gap < extra + 1.5) c += (240 - away) * (1 - (gap / (extra + 1.5)) * 0.6);
        }
        for (const b of g.bullets) if (b.d > 0 && b.d < 45) {
          const s = -b.d / b.vd, gap = Math.hypot(b.x + b.vx * s - p.x, b.y + b.vy * s - p.y);
          if (gap < extra + 2) c += 60 * skill;
        }
        if (g instanceof Core && g.realm instanceof Storm) for (const o of g.realm.strikes) if (!o.done && o.brew > 0 && Math.abs(o.x - p.x) < STRIKE.red + 1.5) c += 130 * skill;
        for (const e of g.foes) if (e.mode === 'charge' && Math.hypot(e.aim.x - p.x, e.aim.y - p.y) < e.r + extra + 2) c += 80 * skill;
        for (const w of want) c += Math.min(30, Math.hypot(w.x - p.x, w.y - p.y)) * w.pull;
        if (g instanceof Streak) {
          const { gap } = g.room(p.x, p.y, g.s + 30);
          if (gap < 5) c -= 14;
        }
        if (c < best) [best, aim] = [c, p];
      }
    }
    const k = Math.min(1, STEP / 0.12);
    g.drag((aim.x - g.x) * k * 0.6, (aim.y - g.y) * k * 0.6);
    if ((act -= STEP) <= 0) {
      act = 0.4;
      if (g instanceof Tail && g.foes.filter((e) => e.d < 70).length > 2 && rng.next() < 0.3 * skill) g.flick(0, 1);
      if (g instanceof Streak && (g.times > 9 + rng.next() * 12 || (g.left < 1.5 && g.worth > 0))) g.double();
      if (g instanceof Streak && rng.next() < 0.12) g.flick(0, 1);
      if (g instanceof Wear && g.parts.length > 5 && rng.next() < 0.1) g.double();
      if (g instanceof Wake || (g instanceof Core && (g.bullets.length > 8 || g.foes.length > 7 || rng.next() < 0.03) && rng.next() < 0.5 * skill)) g.double();
      if (g.bullets.some((b) => b.d > 0 && b.d < 14 && Math.hypot(b.x - g.x, b.y - g.y) < 4) && rng.next() < 0.5 * skill) g.flick(rng.next() < 0.5 ? 1 : -1, 0);
    }
    g.step();
    each();
    g.effects.length = 0;
    g.words.length = 0;
  }
  return g;
}
/** The core with the painted lands' living obstacles. */
export const wildCore = (): Core => Object.assign(new Core(), { wild: true });
export const DEMOS = { core: () => new Core(), tail: () => new Tail(), wear: () => new Wear(), streak: () => new Streak(), wake: () => new Wake() } as const;
