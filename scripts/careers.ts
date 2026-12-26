// Plays whole careers and prints what was new in each run.
//   node scripts/careers.mjs [careers] [runs] [player]
import { big, career } from '../tests/career';
import type { Player } from '../tests/playtest';

export function report(players: readonly Player[], seeds: number, runs: number, from = 1): string {
  const out: string[] = [], clock = (t: number): string => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
  for (const player of players) {
    const all = Array.from({ length: seeds }, (_, i) => career(player, from + i, runs));
    const mid = (a: number[]): number => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)]!;
    out.push(`\n${player}, ${seeds} careers of ${runs}`);
    for (let i = 0; i < runs; i++) {
      const r = all.map((c) => c.runs[i]!);
      out.push(`  run ${String(i + 1).padStart(2)}  ${clock(mid(r.map((o) => o.time)))}  light ${String(mid(r.map((o) => o.light))).padStart(5)}  awake ${mid(r.map((o) => o.wake)).toFixed(2)}  home ${String(mid(r.map((o) => o.home))).padStart(2)}  new in ${r.filter((o) => o.news.some(big)).length}/${seeds}  sunset ${r.filter((o) => o.sunset).length}/${seeds}  | ${r[0]!.news.filter(big).join(', ') || '-'}`);
    }
    const n = Math.min(20, runs), had = all.flatMap((c) => c.runs.slice(0, n));
    out.push(`  something new in ${Math.round((had.filter((r) => r.news.some(big)).length / had.length) * 100)}% of the first ${n} runs. Everyone home after ${mid(all.map((c) => { const at = c.runs.findIndex((r) => r.home === 20); return at < 0 ? 99 : at + 1; }))}, third boss after ${mid(all.map((c) => { let b = 0; const at = c.runs.findIndex((r) => (b += r.news.filter((x) => x.startsWith('boss')).length) >= 3); return at < 0 ? 99 : at + 1; }))} (99 is never)`);
  }
  return out.join('\n');
}
