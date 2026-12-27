import { affordable, type Books, buy, type BuildId, everything, fitOf, isOpen, land, newBooks, offered, cost, type What } from '../src/harbour/harbour';
import { Rng } from '../src/sim/rng';

// Owners with different plans, to see that no one plan always wins. Cargo is drawn
// from what the automated pilots really brought home. It can't say what is fun.

/** Middle cargo and chance of a crash, bare and fitted, from flying each route many times. */
const CARGO = [[70, 98], [125, 200], [235, 370]] as const, CRASH = [[0.1, 0.08], [0.45, 0.25], [0.26, 0.09]] as const;
export type Plan = 'owner' | 'flyer' | 'cheapest' | 'random' | 'saver';
const ORDER: Record<'owner' | 'flyer', What[]> = {
  owner: ['pilot0', 'dock', 'pilot1', 'yard', 'light', 'pilot2', 'bank', 'market', 'drones', 'dry', 'rockets', 'tower'],
  flyer: ['drones', 'dock', 'market', 'dry', 'light', 'rockets', 'pilot0', 'pilot1', 'pilot2', 'yard', 'bank', 'tower'],
};
export interface Story { days: number; log: string[]; gaps: number[]; choices: number; end: Books }
export function own(plan: Plan, seed: number, most = 90): Story {
  const b = newBooks(), rng = new Rng(seed), log: string[] = [], gaps: number[] = [];
  let since = 0, choices = 0;
  while (!b.lit && b.day < most) {
    const ways = [0, 1, 2].filter((r) => isOpen(b, r)), route = b.wanted >= 0 ? b.wanted : ways.at(-1)!, f = fitOf(b), k = (Number(f.drones > 0) + Number(f.rockets > 0) + Number(f.shield)) / 3;
    const crashed = rng.next() < CRASH[route]![0] + (CRASH[route]![1] - CRASH[route]![0]) * k, full = (CARGO[route]![0] + (CARGO[route]![1] - CARGO[route]![0]) * k) * rng.range(0.6, 1.3), flown = crashed ? rng.range(0.3, 1) : 1;
    land(b, { route, cargo: Math.round(full * flown * (crashed ? 0.5 : 1)), flown, crashed }, rng.next());
    if (affordable(b).length > 1) choices++;
    since++;
    for (;;) {
      const can = affordable(b), left = everything().filter((w) => offered(b, w));
      const want = plan === 'cheapest' ? [...left].sort((x, y) => cost(x) - cost(y))[0] : plan === 'random' ? can[Math.floor(rng.next() * can.length)] : plan === 'saver' ? (left.includes('tower') && b.day > 14 ? 'tower' : [...left].sort((x, y) => cost(x) - cost(y))[0]) : ORDER[plan].find((w) => left.includes(w));
      if (!want || !can.includes(want) || !buy(b, want)) break;
      log.push(`${b.day}:${want as BuildId}`);
      if (want !== 'tower') { gaps.push(since); since = 0; }
    }
  }
  return { days: b.day, log, gaps, choices, end: b };
}
