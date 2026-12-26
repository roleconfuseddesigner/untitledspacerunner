import { TOWN } from '../src/demos/town';
import { SECRETS, WEAPONS, type WeaponId } from '../src/demos/cards';
import { STEP } from '../src/demos/flight';
import { play, wildCore } from './demo-bot';

// Automated playtesters. They can't tell you if it is fun. They can tell you if a
// run drags, if hits are fair, if one build wins everything, and if there is
// always something to look forward to.

export const PLAYERS = {
  newcomer: { skill: 0.25, greed: 0.6, hunt: 0.5, plan: false, town: 0 },
  casual: { skill: 0.7, greed: 1, hunt: 1, plan: false, town: 0 },
  skilled: { skill: 1, greed: 1.2, hunt: 1, plan: true, town: 0 },
  careful: { skill: 1, greed: 0, hunt: 0, plan: true, town: 0 },
  veteran: { skill: 1, greed: 1.2, hunt: 1, plan: true, town: TOWN.length },
} as const;
export type Player = keyof typeof PLAYERS;

export interface Report {
  player: Player; seed: number; time: number; home: boolean; cards: number[]; gold: number | null; merge: number | null; golds: number; merges: number; hits: { t: number; by: string }[];
  prizes: number; taken: number; titans: number; peakShots: number; peakFoes: number; quiet: number; extras: number; powers: number; ready: number; weapons: WeaponId[]; might: number[]; idle: number; ore: number; cores: number; light: number; surges: number;
}
export function session(player: Player, seed: number): Report {
  const g = wildCore(), p = PLAYERS[player];
  g.town = TOWN.slice(0, p.town).map((b) => b.id);
  // People with a plan have found the combinations already.
  if (p.plan) g.known = SECRETS;
  const r: Report = { player, seed, time: 0, home: false, cards: [], gold: null, merge: null, golds: 0, merges: 0, hits: [], prizes: 0, taken: 0, titans: 0, peakShots: 0, peakFoes: 0, quiet: 0, extras: 0, powers: 0, ready: 0, weapons: [], might: [], idle: 0, ore: 0, cores: 0, light: 0, surges: 0 };
  let surges = 0, lit = false, hull = 0, calm = 0, wasReady = true;
  const seen = new Set<object>();
  play(g, seed, {
    ...p, seconds: 640, turns: 0.3, each: () => {
      if (g.homeward) return;
      if (g.phase === 'choosing') {
        r.cards.push(g.time);
        r.extras += g.choice!.options.filter((o) => o.sort === 'Extra').length;
      }
      if (g.surge > 0 && !lit) surges++;
      lit = g.surge > 0;
      if (g.hull < hull && g.time > 0) r.hits.push({ t: g.time, by: g.lastHit });
      hull = g.hull;
      for (const o of g.pickups) if (o.gone && !seen.has(o)) {
        seen.add(o);
        r.prizes++;
        if (Math.abs(o.s - g.s) < 4) r.taken++;
      }
      // Nothing to shoot, dodge or grab in the next two seconds.
      const busy = g.foes.some((e) => e.d < 170) || g.pickups.some((o) => !o.gone && o.s > g.s && o.s < g.s + 170) || g.blocks.some((b) => !g.smashed.has(b.id) && b.s0 > g.s && b.s0 < g.s + g.speed * 2);
      calm = busy ? 0 : calm + STEP;
      r.quiet = Math.max(r.quiet, calm);
      if (!g.foes.some((e) => e.d < 170)) r.idle += STEP;
      r.peakShots = Math.max(r.peakShots, g.shots.length);
      r.peakFoes = Math.max(r.peakFoes, g.foes.length);
      if (wasReady && g.ready < 1) r.powers++;
      wasReady = g.ready >= 1;
      if (g.special && wasReady) r.ready += STEP;
      if (r.gold === null && g.weapons.some((w) => w.gold)) r.gold = g.time;
      if (r.merge === null && g.links.length) r.merge = g.time;
      if (Math.floor(g.time / 60) >= r.might.length) r.might.push(1 / (g as unknown as { grit: number }).grit);
    },
  });
  return Object.assign(r, { time: g.time, home: g.homeward, golds: g.weapons.filter((w) => w.gold).length, merges: g.links.length / 2, titans: g.titans, ore: g.loot.ore, cores: g.loot.cores, light: g.haul, surges, weapons: g.weapons.map((w) => w.id) });
}

const mid = (a: number[], k = 0.5): number => (a.length ? [...a].sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(a.length * k))]! : NaN);
const clock = (t: number): string => (Number.isFinite(t) ? `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}` : 'never');
export function sum(all: Report[]): string {
  const out: string[] = [], pc = (n: number): string => `${Math.round(n * 100)}%`;
  for (const player of Object.keys(PLAYERS) as Player[]) {
    const a = all.filter((r) => r.player === player);
    if (!a.length) continue;
    const gaps = a.flatMap((r) => r.cards.map((t, i) => t - (r.cards[i - 1] ?? 0))), by: Record<string, number> = {};
    const hits = a.flatMap((r) => r.hits), twice = a.reduce((n, r) => n + r.hits.filter((h, i) => i && h.t - r.hits[i - 1]!.t < 2.2).length, 0);
    hits.forEach((h) => (by[h.by] = (by[h.by] ?? 0) + 1));
    out.push(`\n${player} (${a.length} runs)`,
      `  length  worst tenth ${clock(mid(a.map((r) => r.time), 0.1))}, middle ${clock(mid(a.map((r) => r.time)))}, best tenth ${clock(mid(a.map((r) => r.time), 0.9))}, home by sunset ${pc(a.filter((r) => r.home).length / a.length)}`,
      `  cards   first at ${clock(mid(a.map((r) => r.cards[0]!)))}, then every ${mid(gaps).toFixed(0)} s (slowest tenth ${mid(gaps, 0.9).toFixed(0)} s), ${(a.reduce((n, r) => n + r.cards.length, 0) / a.length).toFixed(1)} a run, filler ${(a.reduce((n, r) => n + r.extras, 0) / a.length).toFixed(1)}`,
      `  evolved ${pc(a.filter((r) => r.gold !== null).length / a.length)} of runs, first at ${clock(mid(a.flatMap((r) => r.gold ?? [])))}, ${(a.reduce((n, r) => n + r.golds, 0) / a.length).toFixed(1)} a run`,
      `  fused   ${pc(a.filter((r) => r.merge !== null).length / a.length)} of runs, first at ${clock(mid(a.flatMap((r) => r.merge ?? [])))}, ${(a.reduce((n, r) => n + r.merges, 0) / a.length).toFixed(1)} a run`,
      `  power   used ${(a.reduce((n, r) => n + r.powers, 0) / (a.reduce((n, r) => n + r.time, 0) / 60)).toFixed(1)} times a minute`,
      `  prizes  ${pc(a.reduce((n, r) => n + r.taken, 0) / a.reduce((n, r) => n + r.prizes, 0))} caught. Titans beaten ${(a.reduce((n, r) => n + r.titans, 0) / a.length).toFixed(1)} a run`,
      `  brings  light ${mid(a.map((r) => r.light))}, ore ${mid(a.map((r) => r.ore))}, cores ${mid(a.map((r) => r.cores))}. Surges ${(a.reduce((n, r) => n + r.surges, 0) / a.length).toFixed(1)} a run`,
      `  hits    ${Object.entries(by).sort((x, y) => y[1] - x[1]).map(([k, n]) => `${k} ${pc(n / hits.length)}`).join(', ')}. Straight after another: ${pc(twice / Math.max(1, hits.length))}`,
      `  lulls   no enemies ${pc(a.reduce((n, r) => n + r.idle, 0) / a.reduce((n, r) => n + r.time, 0))} of the time, longest with nothing at all ${Math.max(...a.map((r) => r.quiet)).toFixed(1)} s. Most at once: ${Math.max(...a.map((r) => r.peakShots))} shots, ${Math.max(...a.map((r) => r.peakFoes))} enemies`,
      `  might   your guns against theirs, by the minute: ${Array.from({ length: 10 }, (_, m) => mid(a.flatMap((r) => r.might[m] ?? []))).filter(Number.isFinite).map((v) => v.toFixed(2)).join(' ')}`);
  }
  // Is one weapon simply better? Only runs that lived long enough to have a build.
  const long = all.filter((r) => r.time > 120), base = mid(long.map((r) => r.time));
  out.push(`\nweapons (runs over 2 minutes, middle ${clock(base)})`, ...(Object.keys(WEAPONS) as WeaponId[]).map((id) => { const a = long.filter((r) => r.weapons.includes(id)); return `  ${id.padEnd(10)} in ${pc(a.length / long.length)}, middle run ${clock(mid(a.map((r) => r.time)))}`; }));
  return out.join('\n');
}
