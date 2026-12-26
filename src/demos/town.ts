// The city, and everything you own. Every run brings something home, and light
// puts buildings back on their feet. Each adds something new to a run. None is a
// plain percentage. Nothing here ever looks at the date or the clock on the wall.

import { type CharmId, SECRETS } from './cards';
import { type Hangar, PIECES, type PieceId, PLACES, PLAIN, SETS, type SetId, VOWS } from './frames';
import { PEOPLE, type PersonId } from './people';

export type BuildingId = 'storm' | 'lookout' | 'bell' | 'smith' | 'observatory' | 'wall' | 'dock';
export const TOWN: readonly { id: BuildingId; name: string; text: string; cost: number; colour: number }[] = [
  { id: 'storm', name: 'Storm tower', text: 'Adds Lightning to the cards', cost: 120, colour: 0xffe9a0 },
  { id: 'lookout', name: 'Lookout', text: 'Start with a card. Opens the Green valley', cost: 260, colour: 0x6dffc4 },
  { id: 'bell', name: 'Bell tower', text: 'Adds Shock wave to the cards', cost: 450, colour: 0xb8a0ff },
  { id: 'smith', name: 'Foundry', text: 'Ines can make the Halberd. Fused weapons go off twice as often', cost: 750, colour: 0xff8a4a },
  { id: 'observatory', name: 'Observatory', text: 'A fourth card to pick from. Opens the Gold dunes and the Reliquary', cost: 1100, colour: 0x7ab8ff },
  { id: 'wall', name: 'Shield wall', text: 'A fourth shield', cost: 1600, colour: 0xff6a7a },
  { id: 'dock', name: 'Great dock', text: 'A fifth weapon slot', cost: 2400, colour: 0xffd98a },
];

/** Which building opens each land, in the order of LANDS. The first two are open from the start. */
export const OPENS: readonly (BuildingId | null)[] = [null, null, 'lookout', 'observatory'];
/** And each frame. */
export const FRAMED: Record<Exclude<SetId, 'courier'>, BuildingId | null> = { kestrel: null, bastion: null, halberd: 'smith', reliquary: 'observatory' };
export const framesOpen = (home: Home): Exclude<SetId, 'courier'>[] => SETS.filter((s) => !FRAMED[s] || home.built.includes(FRAMED[s]));

export interface Home extends Hangar {
  built: BuildingId[]; best: number; guns: number; feats: CharmId[];
  /** Everything you have ever evolved or fused. */
  found: string[];
  /** How much each person has told you. */
  told: Record<PersonId, number>;
  runs: number;
  /** Titans brought down, ever. */
  downs: number;
}
const nobody = (): Record<PersonId, number> => Object.fromEntries(PEOPLE.map((p) => [p.id, 0])) as Record<PersonId, number>;
export const newHome = (): Home => ({ light: 0, ore: 0, cores: 0, built: [], best: 0, guns: 0, owned: [], worn: { ...PLAIN }, feats: [], found: [], told: nobody(), runs: 0, downs: 0 });

/** What the city is called, and how far along it is. */
export const RANKS = [{ at: 0, name: 'The Outpost' }, { at: 3, name: 'The Nexus' }, { at: 6, name: 'The Citadel' }] as const;
export const rankOf = (built: number): (typeof RANKS)[number] => [...RANKS].reverse().find((r) => built >= r.at)!;

/** The ship's own guns can always be made better. There is no last level. */
export const GUNS_ADD = 20;
export const gunsCost = (home: Home): number => Math.round((60 * 1.28 ** home.guns) / 10) * 10;
export function betterGuns(home: Home): boolean {
  if (home.light < gunsCost(home)) return false;
  home.light -= gunsCost(home);
  home.guns++;
  return true;
}

/** What the first version of the forge made, and what it is now. */
const OLD_ARMOUR: Record<string, PieceId> = { wings: 'kestrel-wings', prow: 'bastion-wings', plate: 'bastion-engine' };
/** Reads a save. Anything odd becomes a fresh start, never a crash. */
export function readHome(text: string | null): Home {
  try {
    const v = JSON.parse(text ?? 'null') as (Partial<Record<keyof Home, unknown>> & { parts?: Record<string, unknown>; armour?: unknown }) | null;
    if (!v || typeof v !== 'object') return newHome();
    const good = (n: unknown, most = Infinity): number => (typeof n === 'number' && Number.isFinite(n) && n >= 0 ? Math.min(most, Math.floor(n)) : 0);
    const some = <T extends string>(all: readonly T[], got: unknown): T[] => all.filter((id) => Array.isArray(got) && got.includes(id)), inside = (o: unknown, k: string): unknown => (o && typeof o === 'object' ? (o as Record<string, unknown>)[k] : undefined);
    const home = newHome(), old = Array.isArray(v.armour) ? v.armour.map((a) => OLD_ARMOUR[String(a)]) : [];
    const owned = PIECES.filter((p) => old.includes(p) || some(PIECES, v.owned).includes(p));
    // Claws, horns and hearts from before are cores now.
    const cores = good(inside(v.parts, 'heart'), 9999) + Math.floor((good(inside(v.parts, 'claw'), 9999) + good(inside(v.parts, 'horn'), 9999)) / 3);
    for (const p of PLACES) {
      const set = [inside(v.worn, p), ...(v.worn ? [] : SETS)].find((s) => owned.includes(`${s as SetId}-${p}`));
      if (set) home.worn[p] = set as SetId;
    }
    for (const p of PEOPLE) home.told[p.id] = good(inside(v.told, p.id), p.says.length);
    return Object.assign(home, {
      light: good(v.light), ore: good(v.ore), cores: good(v.cores) + cores, owned, built: some(TOWN.map((b) => b.id), v.built), feats: some(VOWS.map((f) => f.id), v.feats), found: some(SECRETS, v.found),
      best: typeof v.best === 'number' && Number.isFinite(v.best) && v.best >= 0 ? v.best : 0, guns: good(v.guns, 500), runs: good(v.runs), downs: good(v.downs),
    });
  } catch { return newHome(); }
}
export function build(home: Home, id: BuildingId): boolean {
  const b = TOWN.find((o) => o.id === id);
  if (!b || home.built.includes(id) || home.light < b.cost) return false;
  home.light -= b.cost;
  home.built.push(id);
  return true;
}
/** What to show next: the cheapest few you don't have. */
export const plans = (home: Home, n = 3): (typeof TOWN)[number][] => TOWN.filter((b) => !home.built.includes(b.id)).slice(0, n);
