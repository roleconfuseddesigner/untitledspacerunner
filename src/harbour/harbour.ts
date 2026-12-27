import { type Fit, ROUTES } from './trip';

// The harbour's books. No graphics and no browser: only what things cost, what
// they do, and what comes in when you land. Nothing happens while you are away,
// and nothing is ever handed to you. You choose every single thing it becomes.

export type BuildId = 'dock' | 'drones' | 'market' | 'dry' | 'yard' | 'rockets' | 'light' | 'bank';
export interface Build { name: string; does: string; cost: number }
/** Eight ruins. Each one does a single thing you can say in a breath. */
export const BUILDS: Record<BuildId, Build> = {
  dock: { name: 'Deep dock', does: 'Opens the Drowned City', cost: 130 },
  drones: { name: 'Drone loft', does: 'Two drones fly with you', cost: 160 },
  market: { name: 'Market', does: 'Your own cargo pays 50% more', cost: 320 },
  dry: { name: 'Dry dock', does: 'One more shield for you', cost: 380 },
  yard: { name: 'Shipyard', does: 'Your pilots bring 50% more', cost: 900 },
  rockets: { name: 'Rocket works', does: 'Two rocket pods on your ship', cost: 800 },
  light: { name: 'Lighthouse', does: 'Opens the Standing Storm', cost: 1500 },
  bank: { name: 'Counting house', does: 'Each trip, 1 per 8 saved. 250 at most', cost: 1100 },
};
export const BUILD_IDS = Object.keys(BUILDS) as BuildId[];
export const PILOTS = [{ name: 'Hollis', cost: 60 }, { name: 'Juno', cost: 550 }, { name: 'Pell', cost: 2600 }] as const;
/** Lighting the tower is the end of this test. */
export const TOWER = 11000;
export const BANK = { each: 8, most: 250 } as const;
const EXTRA = 0.5;

export interface Books {
  coins: number;
  /** Trips flown. */
  day: number;
  built: BuildId[];
  hired: boolean[];
  /** Your best cargo on each route. A pilot brings home the same, every time. */
  best: number[];
  /** The route the town pays double for today. */
  wanted: number;
  lit: boolean;
}
export type What = BuildId | `pilot${0 | 1 | 2}` | 'tower';
export interface Landed { route: number; cargo: number; flown: number; crashed: boolean }
/** One thing that came in, and why. */
export interface Line { from: string; coins: number; why?: string }

export const newBooks = (): Books => ({ coins: 0, day: 0, built: [], hired: [false, false, false], best: [0, 0, 0], wanted: -1, lit: false });

export const has = (b: Books, id: BuildId): boolean => b.built.includes(id);
export const isOpen = (b: Books, route: number): boolean => route === 0 || has(b, route === 1 ? 'dock' : 'light');
export const fitOf = (b: Books): Fit => ({ drones: has(b, 'drones') ? 2 : 0, rockets: has(b, 'rockets') ? 2 : 0, shield: has(b, 'dry') });
const pilotOf = (what: What): number => (what.startsWith('pilot') ? Number(what.slice(5)) : -1);

export function cost(what: What): number {
  const p = pilotOf(what);
  return what === 'tower' ? TOWER : p >= 0 ? PILOTS[p]!.cost : BUILDS[what as BuildId].cost;
}
/** Not bought yet, and nothing else in the way. Money is a separate question. */
export function offered(b: Books, what: What): boolean {
  const p = pilotOf(what);
  // You have to have flown a route home yourself before anyone else will.
  if (p >= 0) return isOpen(b, p) && b.best[p]! > 0 && !b.hired[p];
  if (what === 'tower') return !b.lit;
  return !has(b, what as BuildId);
}
export function buy(b: Books, what: What): boolean {
  if (!offered(b, what) || b.coins < cost(what)) return false;
  b.coins -= cost(what);
  const p = pilotOf(what);
  if (p >= 0) b.hired[p] = true;
  else if (what === 'tower') b.lit = true;
  else b.built.push(what as BuildId);
  if (what === 'dock' || what === 'light') b.wanted = what === 'dock' ? 1 : 2;
  return true;
}

/** What a pilot brings on a full day. */
export const wage = (b: Books, route: number): number => (b.hired[route] ? Math.round(b.best[route]! * (has(b, 'yard') ? 1 + EXTRA : 1)) : 0);
export const fleet = (b: Books): number => [0, 1, 2].reduce((n, r) => n + wage(b, r), 0);
export const interest = (b: Books): number => (has(b, 'bank') ? Math.min(BANK.most, Math.floor(b.coins / BANK.each)) : 0);

/** You are down. Everything that comes in, line by line, and the harbour's next day. */
export function land(b: Books, t: Landed, roll: number): { lines: Line[]; record: boolean } {
  const lines: Line[] = [], record = !t.crashed && t.cargo > b.best[t.route]!, was = b.hired[t.route] && record ? b.best[t.route]! : 0;
  // A better trip raises what your pilot brings from this very landing on.
  if (record) b.best[t.route] = t.cargo;
  const paid = interest(b);
  let own = t.cargo;
  const why: string[] = [];
  if (t.crashed) why.push('half lost');
  if (b.wanted === t.route) { own *= 2; why.push('wanted: double'); }
  if (has(b, 'market')) { own *= 1 + EXTRA; why.push('market'); }
  lines.push({ from: 'You', coins: Math.round(own), ...(why.length ? { why: why.join(', ') } : {}) });
  for (const r of [0, 1, 2]) if (b.hired[r]) lines.push({ from: PILOTS[r]!.name, coins: Math.round(wage(b, r) * t.flown), ...(t.flown < 1 ? { why: 'turned back with you' } : r === t.route && was ? { why: `was ${was}` } : {}) });
  if (paid) lines.push({ from: BUILDS.bank.name, coins: paid });
  for (const l of lines) b.coins += l.coins;
  b.day++;
  // The town wants something different next, once there is more than one way out.
  const ways = [0, 1, 2].filter((r) => isOpen(b, r)), next = ways.filter((r) => r !== b.wanted);
  b.wanted = ways.length > 1 ? next[Math.floor(roll * next.length)]! : -1;
  return { lines, record };
}
export const everything = (): What[] => [...BUILD_IDS, 'pilot0', 'pilot1', 'pilot2', 'tower'];
/** Roads to choose between right now, for the test's own notes. */
export const affordable = (b: Books): What[] => everything().filter((w) => offered(b, w) && b.coins >= cost(w));

/** Any text at all becomes usable books. */
export function readBooks(text: string | null): Books {
  const b = newBooks();
  let raw: Partial<Record<keyof Books, unknown>> = {};
  try {
    const v: unknown = JSON.parse(text ?? '{}');
    if (typeof v === 'object' && v !== null) raw = v;
  } catch { /* Damaged: start fresh. */ }
  const whole = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.floor(v) : 0), list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
  b.coins = whole(raw.coins);
  b.day = whole(raw.day);
  b.built = BUILD_IDS.filter((id) => list(raw.built).includes(id));
  b.hired = b.hired.map((_, i) => list(raw.hired)[i] === true);
  b.best = b.best.map((_, i) => whole(list(raw.best)[i]));
  b.wanted = [0, 1, 2].includes(raw.wanted as number) && isOpen(b, raw.wanted as number) ? (raw.wanted as number) : -1;
  b.lit = raw.lit === true;
  return b;
}
export { ROUTES };
