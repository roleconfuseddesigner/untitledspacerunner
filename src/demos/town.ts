// The town you fly out of. Every run brings light home, and light puts up
// buildings. Each one adds something new to a run. None is a plain percentage.

import { ARMOUR, type ArmourId, FEATS, type PartId, type Stores } from './base';
import { type CharmId, SECRETS } from './cards';

export type BuildingId = 'storm' | 'lookout' | 'bell' | 'smith' | 'observatory' | 'wall' | 'dock';
export const TOWN: readonly { id: BuildingId; name: string; text: string; cost: number; colour: number }[] = [
  { id: 'storm', name: 'Storm tower', text: 'Adds Lightning to the cards', cost: 120, colour: 0xffe14d },
  { id: 'lookout', name: 'Lookout', text: 'Start with a card. Opens the Green valley', cost: 260, colour: 0x6dffc4 },
  { id: 'bell', name: 'Bell tower', text: 'Adds Shock wave to the cards', cost: 450, colour: 0xb8a0ff },
  { id: 'smith', name: 'Smithy', text: 'Fused weapons set each other off twice as often', cost: 750, colour: 0xff8a4a },
  { id: 'observatory', name: 'Observatory', text: 'A fourth card to pick from. Opens the Gold dunes', cost: 1100, colour: 0x7ab8ff },
  { id: 'wall', name: 'Shield wall', text: 'A fourth shield', cost: 1600, colour: 0xff6a7a },
  { id: 'dock', name: 'Great dock', text: 'A fifth weapon slot', cost: 2400, colour: 0xffd98a },
];

/** Which building opens each land, in the order of LANDS. The first two are open from the start. */
export const OPENS: readonly (BuildingId | null)[] = [null, null, 'lookout', 'observatory'];

export interface Home extends Stores { built: BuildingId[]; best: number; guns: number; feats: CharmId[]; /** Everything you have ever evolved or fused. */ found: string[] }
export const newHome = (): Home => ({ light: 0, built: [], best: 0, guns: 0, parts: { claw: 0, horn: 0, heart: 0 }, armour: [], feats: [], found: [] });
/** The ship's own guns can always be made better. There is no last level. */
export const GUNS_ADD = 20;
export const gunsCost = (home: Home): number => Math.round((60 * 1.28 ** home.guns) / 10) * 10;
export function betterGuns(home: Home): boolean {
  if (home.light < gunsCost(home)) return false;
  home.light -= gunsCost(home);
  home.guns++;
  return true;
}

/** Reads a save. Anything odd becomes a fresh start, never a crash. */
export function readHome(text: string | null): Home {
  try {
    const v = JSON.parse(text ?? 'null') as Partial<Home> | null, good = (n: unknown): number => (typeof n === 'number' && Number.isFinite(n) && n >= 0 ? n : 0);
    if (!v || typeof v !== 'object') return newHome();
    const some = <T extends string>(all: readonly T[], got: unknown): T[] => all.filter((id) => Array.isArray(got) && got.includes(id)), part = (id: PartId): number => Math.min(9999, Math.floor(good((v.parts as Partial<Record<PartId, number>> | undefined)?.[id])));
    return { parts: { claw: part('claw'), horn: part('horn'), heart: part('heart') }, armour: some<ArmourId>(ARMOUR.map((a) => a.id), v.armour), feats: some<CharmId>(FEATS.map((f) => f.id), v.feats), found: some(SECRETS, v.found), light: Math.floor(good(v.light)), built: TOWN.map((b) => b.id).filter((id) => Array.isArray(v.built) && v.built.includes(id)), best: good(v.best), guns: Math.min(500, Math.floor(good(v.guns))) };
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
