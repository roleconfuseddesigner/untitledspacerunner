import { folk } from '../src/demos/folk';
import { before, bench, board, cityState, finish, fit, follow, following, type Home, keep, lives, newHome, newTally, rumours, WORLDS } from '../src/demos/home';
import { play, wildCore } from './demo-bot';
import { type Player, PLAYERS } from './playtest';

// Whole careers, from an empty city on, to see whether there is something new
// often enough. Nothing here judges fun: it counts firsts.

export interface Run { run: number; time: number; light: number; wake: number; home: number; news: string[]; rumour: string | null; sunset: boolean }
export interface Career { player: Player; seed: number; runs: Run[]; end: Home }
const LANDS: Record<number, string> = { 0: 'Long March', 4: 'Drowned City', 5: 'Standing Storm' };

export function career(player: Player, seed: number, runs = 20): Career {
  const h = newHome(), p = PLAYERS[player], met = new Set<string>(), log: Run[] = [];
  for (let run = 1; run <= runs; run++) {
    const news: string[] = [], first = (what: string): void => {
      if (met.has(what)) return;
      met.add(what);
      news.push(what);
    };
    // In the city: fit a part, then follow something.
    const two = bench(h);
    if (two[0] && fit(h, two[(seed + run) % two.length]!)) first('part');
    if (!h.rumour && lives(h, 'odile')) {
      const three = rumours(h), r = three[(seed + run) % Math.max(1, three.length)];
      if (r) follow(h, r.id);
    }
    if (h.bosses.length === 3) h.sky = 1;
    const was = before(h), tally = newTally(), g = wildCore(), r = following(h);
    board(h, g, seed * 1000 + run);
    // Everyone wants to see a world they have not been to.
    const unseen = WORLDS.find((w) => was.worlds.includes(w) && !met.has(`world ${LANDS[w]}`));
    play(g, seed * 1000 + run, {
      ...p, boarded: true, seconds: 640, turns: 0.3, seek: unseen ?? (r ? r.land : null), each: () => {
        if (g.saved > tally.light || g.titans > tally.titans || g.rescued.length || g.felled.length || g.finds.length || g.gated) keep(h, g, tally);
        first(`world ${LANDS[g.land]}`);
        for (const e of g.foes) if (e.d < 120) first(`foe ${e.kind === 'titan' && e.holds ? e.holds : e.kind}`);
        for (const w of g.weapons) if (w.gold) first(`evolved ${w.id}`);
        if (g.links.length) first(`fused ${[...g.links].sort().join('+')}`);
        if (g.special) first(`power ${g.special.id}`);
      },
    });
    const back = finish(h, g, tally, was), wake = cityState(h).wake;
    for (const id of back.freed) first(`${folk(id)!.name} home`);
    for (const l of back.bosses) first(`boss of ${LANDS[l]}`);
    for (const l of back.opened) first(`way to ${LANDS[l]}`);
    for (const o of back.parts) first(`found ${o}`);
    log.push({ run, time: g.time, light: back.light, wake, home: h.freed.length, news, rumour: r?.id ?? null, sunset: g.homeward });
  }
  return { player, seed, runs: log, end: h };
}
/** Something you would notice back home or remember: not another fused pair. */
export const big = (n: string): boolean => /home$|^boss|^way|^found|^world|^part|^power/.test(n);
