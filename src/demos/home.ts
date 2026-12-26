// Everything you own, and how it grows. There is no shop. Light you bring home is
// never spent: it only adds up, and the city wakes by itself. People come home one
// at a time, and each brings one new thing for your runs. Nothing here ever looks
// at the date or the clock on the wall.

import { type CharmId, SECRETS } from './cards';
import { type Core, DAY, type FindId, type Lead } from './core';
import { BOSS_LANDS, type CityState, FOLK, folk, type FolkId } from './folk';
import { PIECES, type PieceId, PLACES, PLAIN, SETS, setOf, type SetId, slotOf, type Slot, VOWS, type Worn } from './frames';
import { DROWNED, DUSK, STORM } from './realm';
import { type BuildingId, TOWN } from './town';

export interface Home {
  /** All the light you ever brought home. */
  light: number;
  runs: number; best: number;
  /** Titans brought down, ever. */
  downs: number;
  /** Everyone home, in the order they came, and whose gift you have been told about. */
  freed: FolkId[]; told: FolkId[];
  /** Worlds whose own boss is down, and worlds a rumour opened early. */
  bosses: number[]; gates: number[];
  /** Titan cores on the bench. Each becomes one ship part. */
  cores: number;
  owned: PieceId[]; worn: Worn;
  feats: CharmId[]; found: string[];
  /** The rumour you follow, and how many runs it has not shown itself. */
  rumour: string | null; tries: number;
  /** Rumours that came true. */
  done: string[];
  /** The colour of your flame, the world you start in and the sky you start under. */
  flame: number; origin: number; sky: number;
}
export const newHome = (): Home => ({ light: 0, runs: 0, best: 0, downs: 0, freed: [], told: [], bosses: [], gates: [], cores: 0, owned: [], worn: { ...PLAIN }, feats: [], found: [], rumour: null, tries: 0, done: [], flame: 0, origin: DUSK, sky: 0 });
export const WORLDS = [DUSK, DROWNED, STORM] as const;
export const FLAMES = [0, 0xffb347, 0x5fd6b4, 0x7fb2ff, 0xc08bff, 0xfff2dc] as const;
export const SKIES = [{ name: 'Day', text: 'As it was' }, { name: 'Evening', text: 'Harder. Light counts twice' }, { name: 'Night', text: 'Hardest. Light counts three times' }] as const;

// ---- What is open ----

export const lives = (h: Home, id: FolkId): boolean => h.freed.includes(id);
/** Worlds you can fly to. The first titan opens the second, and its boss opens the third. */
export function worlds(h: Home): number[] {
  return [DUSK, ...(h.downs > 0 || h.gates.includes(DROWNED) || h.bosses.length ? [DROWNED] : []), ...(h.bosses.includes(DROWNED) || h.gates.includes(STORM) ? [STORM] : [])];
}
export const towerLit = (h: Home): boolean => BOSS_LANDS.every((l) => h.bosses.includes(l));
export const skies = (h: Home): number => (!towerLit(h) ? 0 : h.done.includes('tower') ? 2 : 1);
/** Who is held in this world next. If nobody is left here, someone from another open world was brought this way. */
const next = (h: Home, land: number, open: readonly number[]): FolkId | undefined => (FOLK.find((f) => f.land === land && !h.freed.includes(f.id)) ?? FOLK.find((f) => open.includes(f.land) && !h.freed.includes(f.id)))?.id;
/** A world's own boss only stirs once you have brought this many people home from there. */
const STIRS: Record<number, number> = { [DUSK]: 4, [DROWNED]: 2, [STORM]: 2 };
export const stirs = (h: Home, land: number): boolean => h.freed.filter((id) => folk(id)!.land === land).length >= STIRS[land]!;
/** People stay one at a time until you know your way about. */
export const mostFreed = (h: Home): number => (h.runs < 10 ? 1 : 2);

/** How awake the city is. Most of it is light, and the rest is the three bosses. The first light shows the most. */
export const wakeOf = (light: number, bosses: number): number => Math.min(1, 0.7 * Math.min(1, (light / 24000) ** 0.6) + 0.1 * bosses);
export function cityState(h: Home): CityState {
  return { wake: wakeOf(h.light, h.bosses.length), parts: BOSS_LANDS.map((l) => h.bosses.includes(l)) as unknown as CityState['parts'], people: [...h.freed], workshop: lives(h, 'ines'), observatory: lives(h, 'odile'), tower: towerLit(h) };
}

/** Whoever draws the city hears here how it changed, the moment you are back on the pad. */
export const onWake: ((from: CityState, to: CityState) => void)[] = [];
/** For the old 3D city only: how many of its buildings stand. Goes when nothing draws it. */
export const stand = (h: Home): BuildingId[] => TOWN.slice(0, Math.floor(cityState(h).wake * TOWN.length + 0.6)).map((b) => b.id);

// ---- The workshop ----

/** Titans leave parts of these two. The others are only ever found by following a rumour. */
const FORGED: readonly SetId[] = ['kestrel', 'bastion'];
const missing = (h: Home, sets: readonly SetId[]): PieceId[] => PIECES.filter((p) => sets.includes(setOf(p)) && !h.owned.includes(p));
/** The two parts on the bench, if a core waits there. The same two until you pick one. */
export function bench(h: Home): PieceId[] {
  if (!lives(h, 'ines') || h.cores < 1) return [];
  const left = missing(h, FORGED), a = left[(h.owned.length * 5 + 1) % Math.max(1, left.length)];
  if (!a) return [];
  const other = left.filter((p) => p !== a), b = other.find((p) => setOf(p) !== setOf(a) && slotOf(p) !== slotOf(a)) ?? other[0];
  return b ? [a, b] : [a];
}
/** Takes one off the bench and puts it on. */
export function fit(h: Home, id: PieceId): boolean {
  if (!bench(h).includes(id)) return false;
  h.cores--;
  h.owned.push(id);
  h.worn = { ...h.worn, [slotOf(id)]: setOf(id) };
  return true;
}
/** What you could wear in one place: the plain one, and all you own. */
export const fits = (h: Home, slot: Slot): SetId[] => ['courier', ...SETS.filter((s) => h.owned.includes(`${s}-${slot}`))];
export function swap(h: Home, slot: Slot, by = 1): void {
  const all = fits(h, slot), i = all.indexOf(h.worn[slot]);
  h.worn = { ...h.worn, [slot]: all[(i + by + all.length) % all.length]! };
}

// ---- Rumours ----

export type RumourKind = 'captive' | 'gateway' | 'heart' | 'beacon' | 'pylon' | 'tower';
export interface Rumour { id: string; kind: RumourKind; land: number; title: string; line: string; /** What you get, said up front. */ reward: string }
const HEARTS: Record<number, [title: string, line: string]> = {
  [DUSK]: ['The one that stops', 'One of them turns round.'], [DROWNED]: ['The long shadow', 'It’s bigger than the street.'], [STORM]: ['Behind the cloud', 'You only see it when it strikes.'],
};
/** Everything you could hear about now. */
export function heard(h: Home): Rumour[] {
  if (!lives(h, 'odile')) return [];
  const open = worlds(h), out: Rumour[] = [];
  for (const land of open) {
    if (!h.bosses.includes(land) && stirs(h, land)) out.push({ id: `heart:${land}`, kind: 'heart', land, title: HEARTS[land]![0], line: HEARTS[land]![1], reward: 'Part of the city wakes' });
    // Someone further down the list than whoever you would meet anyway.
    const held = FOLK.filter((f) => f.land === land && !h.freed.includes(f.id)), one = held[1] ?? held[0];
    if (one) out.push({ id: `captive:${one.id}`, kind: 'captive', land, title: one.name, line: `${one.trade}. Still out there.`, reward: one.toy });
  }
  if (!open.includes(STORM) && open.includes(DROWNED)) out.push({ id: 'gateway', kind: 'gateway', land: STORM, title: 'The unmarked gate', line: 'It isn’t always there.', reward: 'Opens the Standing Storm' });
  if (open.includes(DROWNED) && missing(h, ['reliquary']).length) out.push({ id: 'beacon', kind: 'beacon', land: DROWNED, title: 'The drowned lamp', line: 'Still lit, all this time.', reward: 'A Reliquary part' });
  if (open.includes(STORM) && missing(h, ['halberd']).length) out.push({ id: 'pylon', kind: 'pylon', land: STORM, title: 'The last pylon', line: 'Everything strikes it. It stays.', reward: 'A Halberd part' });
  if (towerLit(h) && !h.done.includes('tower')) out.push({ id: 'tower', kind: 'tower', land: DUSK, title: 'The late bell', line: 'Set out in the evening. Come home with the sun.', reward: 'Opens the night sky' });
  return out;
}
/** Up to three to pick from: the one you follow, then one of each kind as far as they go. They change as you finish them. */
export function rumours(h: Home): Rumour[] {
  const all = heard(h), from = h.done.length + h.bosses.length, turned = all.map((_, i) => all[(i + from) % all.length]!), out = all.filter((r) => r.id === h.rumour);
  for (const r of turned) if (out.length < 3 && !out.some((o) => o.kind === r.kind)) out.push(r);
  for (const r of turned) if (out.length < 3 && !out.includes(r)) out.push(r);
  return out;
}
export const following = (h: Home): Rumour | null => heard(h).find((r) => r.id === h.rumour) ?? null;
/** One at a time. Picking it again lets it go. */
export function follow(h: Home, id: string): void {
  h.rumour = h.rumour === id ? null : heard(h).some((r) => r.id === id) ? id : h.rumour;
  h.tries = 0;
}
/** It may not show itself at first. Every run it doesn't, it gets likelier, and the third time is certain. */
export const odds = (tries: number): number => Math.min(1, 0.5 + 0.25 * tries);

// ---- Out and back ----

/** Puts everything you own into the next run. */
export function board(h: Home, g: Core, seed: number): void {
  const r = following(h), open = worlds(h), cages: Partial<Record<number, FolkId>> = {};
  // Nobody is waiting on the very first flight. It is only you out there.
  if (h.runs > 0) for (const land of open) cages[land] = next(h, land, open);
  if (r?.kind === 'captive') cages[r.land] = r.id.split(':')[1] as FolkId;
  const lead: Lead | null = r && (r.kind === 'gateway' || r.kind === 'beacon' || r.kind === 'pylon') ? { kind: r.kind, land: r.land, odds: odds(h.tries) } : null;
  const origin = towerLit(h) && open.includes(h.origin) ? h.origin : DUSK;
  Object.assign(g, {
    freed: [...h.freed], opened: open.length > 1 ? open : [], cages, comes: mostFreed(h), lead, hunt: r?.kind === 'heart' ? r.land : null, rams: h.runs > 1, still: WORLDS.filter((w) => !stirs(h, w)),
    origin, sky: Math.min(h.sky, skies(h)), worn: { ...h.worn }, feats: [...h.feats], known: [...h.found],
  });
  g.board(seed);
}

/** What the run has already handed over, so nothing is counted twice. */
export interface Tally { light: number; cores: number; titans: number; /** How many things were already looked through. */ seen: number }
export const newTally = (): Tally => ({ light: 0, cores: 0, titans: 0, seen: 0 });
/** Everything that is yours the moment it happens, even if you crash. Says whether there was anything. */
export function keep(h: Home, g: Core, t: Tally): boolean {
  // Asked every frame, and nearly always nothing happened.
  const seen = g.rescued.length + g.felled.length + g.finds.length + g.proved.length + g.found.length + (g.gated ? 1 : 0);
  if (seen === t.seen && Math.floor(g.saved) <= t.light && g.loot.cores <= t.cores && g.titans <= t.titans) return false;
  t.seen = seen;
  const before = JSON.stringify([h.freed, h.bosses, h.gates, h.feats, h.found, h.done, h.owned]), add = <T>(to: T[], from: readonly T[]): void => { for (const o of from) if (!to.includes(o)) to.push(o); };
  let more = false;
  const finish = (id: string): void => {
    if (h.rumour === id) [h.rumour, h.tries] = [null, 0];
    // A part can be looked for again. Everything else comes true once.
    if (id !== 'beacon' && id !== 'pylon') add(h.done, [id]);
  };
  for (const [k, now] of [['cores', g.loot.cores], ['downs', g.titans]] as const) {
    const key = k === 'downs' ? 'titans' : 'cores';
    if (now <= t[key]) continue;
    h[k] += now - t[key];
    t[key] = now;
    more = true;
  }
  if (Math.floor(g.saved) > t.light) {
    h.light += Math.floor(g.saved) - t.light;
    t.light = Math.floor(g.saved);
    more = true;
  }
  for (const id of g.rescued) if (!h.freed.includes(id)) {
    h.freed.push(id);
    finish(`captive:${id}`);
  }
  for (const land of g.felled) if (!h.bosses.includes(land)) {
    h.bosses.push(land);
    finish(`heart:${land}`);
  }
  if (g.gated && !h.gates.includes(STORM)) {
    h.gates.push(STORM);
    finish('gateway');
  }
  // Each find is a part of its own set, and only counts while you look for it.
  for (const f of g.finds) if (h.rumour === f) {
    const part = missing(h, [PARTS[f]])[0];
    if (part) h.owned.push(part);
    finish(f);
  }
  add(h.feats, g.proved);
  add(h.found, g.found);
  return more || before !== JSON.stringify([h.freed, h.bosses, h.gates, h.feats, h.found, h.done, h.owned]);
}
const PARTS: Record<FindId, SetId> = { beacon: 'reliquary', pylon: 'halberd' };

/** What came of a run, for one small slip of paper. */
export interface Back { line: string; best: boolean; light: number; freed: FolkId[]; bosses: number[]; opened: number[]; cores: number; parts: PieceId[]; /** The rumour you followed did not show itself. */ missed: boolean }
/** Taken before a run, to tell afterwards what is new. */
export interface Before { freed: number; bosses: number; worlds: number[]; owned: number; rumour: string | null; city: CityState }
export const before = (h: Home): Before => ({ freed: h.freed.length, bosses: h.bosses.length, worlds: worlds(h), owned: h.owned.length, rumour: h.rumour, city: cityState(h) });
/** The run is over, however it ended. */
export function finish(h: Home, g: Core, t: Tally, was: Before): Back {
  keep(h, g, t);
  const light = Math.max(0, g.haul - t.light), best = h.best > 0 && g.time > h.best;
  h.light += light;
  t.light += light;
  h.runs++;
  h.best = Math.max(h.best, g.time);
  if (h.rumour === 'tower' && g.sky > 0 && g.homeward && !g.wrecked && g.time >= DAY) {
    h.done.push('tower');
    h.rumour = null;
  }
  const missed = was.rumour !== null && h.rumour === was.rumour && was.rumour !== 'tower';
  if (missed) h.tries++;
  return { line: g.ending(), best, light: g.haul, freed: h.freed.slice(was.freed), bosses: h.bosses.slice(was.bosses), opened: worlds(h).filter((w) => !was.worlds.includes(w)), cores: lives(h, 'ines') ? g.loot.cores : 0, parts: h.owned.slice(was.owned), missed };
}
/** People whose gift you have not been told about yet. */
export const news = (h: Home): FolkId[] => h.freed.filter((id) => !h.told.includes(id));

// ---- The save ----

export const SAVE = 'untitled-flight:home';
export const TEST = 'untitled-flight:home:test';
/** From before the city was free. It is read once and left where it is. */
export const OLD = 'untitled-flight:core:home';

const list = <T>(all: readonly T[], got: unknown): T[] => (Array.isArray(got) ? got.filter((v, i): v is T => all.includes(v as T) && got.indexOf(v) === i) : []);
const good = (n: unknown, most = 1e12): number => (typeof n === 'number' && Number.isFinite(n) && n >= 0 ? Math.min(most, Math.floor(n)) : 0);
const inside = (o: unknown, k: string): unknown => (o && typeof o === 'object' ? (o as Record<string, unknown>)[k] : undefined);
const parse = (text: string | null): Record<string, unknown> | null => {
  try {
    const v: unknown = JSON.parse(text ?? 'null');
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
  } catch { return null; }
};
const IDS = FOLK.map((f) => f.id);
const wornOf = (v: unknown, owned: readonly PieceId[]): Worn => Object.fromEntries(PLACES.map((p) => {
  const set = inside(v, p) as SetId;
  return [p, owned.includes(`${set}-${p}`) ? set : 'courier'];
})) as unknown as Worn;
/** Reads a save. Anything odd is dropped, and a broken one is a fresh start, never a crash. */
export function readHome(text: string | null): Home {
  const v = parse(text), h = newHome();
  if (!v) return h;
  const freed = list(IDS, v.freed), owned = list(PIECES, v.owned), bosses = list(WORLDS as readonly number[], v.bosses);
  Object.assign(h, {
    light: good(v.light), runs: good(v.runs), best: typeof v.best === 'number' && Number.isFinite(v.best) && v.best >= 0 ? v.best : 0, downs: good(v.downs), freed, told: list(freed, v.told), bosses, gates: list(WORLDS as readonly number[], v.gates),
    cores: good(v.cores, 999), owned, worn: wornOf(v.worn, owned), feats: list(VOWS.map((o) => o.id), v.feats), found: list(SECRETS, v.found), tries: good(v.tries, 99),
    done: Array.isArray(v.done) ? [...new Set(v.done.filter((d): d is string => typeof d === 'string' && d.length < 40))].slice(0, 60) : [], flame: good(v.flame, FLAMES.length - 1), origin: list(WORLDS as readonly number[], [v.origin])[0] ?? DUSK, sky: good(v.sky, 2),
  });
  h.rumour = typeof v.rumour === 'string' && heard(h).some((r) => r.id === v.rumour) ? v.rumour : null;
  return h;
}
/** What the seven buildings cost, and who does that work now. */
const BUILT: Record<string, [cost: number, by: FolkId]> = { storm: [120, 'teo'], lookout: [260, 'odile'], bell: [450, 'mirele'], smith: [750, 'marlow'], observatory: [1100, 'odile'], wall: [1600, 'brask'], dock: [2400, 'ysolde'] };
/** Turns the old city into the new one: what you had put up is who has come home, and what you paid is light again. */
export function fromOld(text: string | null): Home | null {
  const v = parse(text);
  if (!v) return null;
  const h = newHome(), built = list(Object.keys(BUILT), v.built), old: Record<string, PieceId> = { wings: 'kestrel-wings', prow: 'bastion-wings', plate: 'bastion-engine' };
  const armour = (Array.isArray(v.armour) ? v.armour : []).map((a) => old[String(a)]);
  h.owned = PIECES.filter((p) => armour.includes(p) || list(PIECES, v.owned).includes(p));
  h.worn = wornOf(v.worn, h.owned);
  h.feats = list(VOWS.map((o) => o.id), v.feats);
  h.found = list(SECRETS, v.found);
  Object.assign(h, { runs: good(v.runs), best: typeof v.best === 'number' && Number.isFinite(v.best) && v.best >= 0 ? v.best : 0, downs: good(v.downs), cores: good(v.cores, 999) });
  h.light = good(v.light) + built.reduce((n, b) => n + BUILT[b]![0], 0);
  const by = new Set<FolkId>([...built.map((b) => BUILT[b]![1]), ...(h.owned.length || h.cores ? ['ines' as const] : []), ...(h.feats.length ? ['aune' as const, 'dov' as const] : []), ...(built.length ? ['ines' as const, 'seven' as const] : [])]);
  h.freed = IDS.filter((id) => by.has(id));
  h.told = [...h.freed];
  // Nothing worth keeping is a fresh start.
  return h.runs || h.light || h.freed.length ? h : null;
}

/** Places to jump to, for trying things out. Your own save is never touched. */
export const TESTS: readonly { name: string; text: string; make: () => Home }[] = [
  { name: 'First run', text: 'Alone, and dark', make: newHome },
  { name: 'After the first titan', text: 'Four people home', make: () => some(5, 4200, { downs: 1, cores: 1 }) },
  { name: 'Drowned City open', text: 'Nine home, one boss down', make: () => some(12, 14000, { downs: 7, cores: 1, bosses: [DUSK], owned: ['kestrel-wings', 'bastion-engine'], worn: { ...PLAIN, wings: 'kestrel' } }) },
  { name: 'All worlds', text: 'Fifteen home, two bosses down', make: () => some(20, 30000, { downs: 19, cores: 1, bosses: [DUSK, DROWNED], owned: ['kestrel-hull', 'kestrel-wings', 'bastion-engine', 'reliquary-hull'], worn: { hull: 'kestrel', wings: 'kestrel', engine: 'bastion' } }) },
  { name: 'Everything', text: 'The whole city, every part', make: () => some(40, 90000, { downs: 60, cores: 0, bosses: [...WORLDS], owned: [...PIECES], worn: { hull: 'kestrel', wings: 'kestrel', engine: 'kestrel' }, feats: VOWS.map((v) => v.id), found: [...SECRETS], done: ['tower'], gates: [STORM] }) },
];
function some(runs: number, light: number, over: Partial<Home>): Home {
  const n = runs === 5 ? 4 : runs === 12 ? 9 : runs === 20 ? 15 : FOLK.length;
  return { ...newHome(), runs, light, best: Math.min(DAY, 90 + runs * 25), freed: IDS.slice(0, n), told: IDS.slice(0, n), ...over };
}

