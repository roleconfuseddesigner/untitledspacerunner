import type { CharmId } from './cards';

// Home, and who lives there. Molt turns what you break off titans into armour.
// The Liar tells tall tales: do what they only claim, and the tale becomes a card.
// Nothing here ever looks at the date or the clock on the wall.

/** What comes off a titan. */
export type PartId = 'claw' | 'horn' | 'heart';
export const PARTS: Record<PartId, { name: string; colour: number }> = {
  claw: { name: 'Claw', colour: 0xe2c6a4 }, horn: { name: 'Horn', colour: 0xffc27a }, heart: { name: 'Heart', colour: 0xff4a5e },
};
export type ArmourId = 'wings' | 'prow' | 'plate';
export interface Armour { id: ArmourId; name: string; text: string; needs: Partial<Record<PartId, number>>; light: number; colour: number }
export const ARMOUR: readonly Armour[] = [
  { id: 'wings', name: 'Claw wings', text: 'A flick slashes everything beside you', needs: { claw: 3 }, light: 60, colour: 0xe0a070 },
  { id: 'prow', name: 'Horn prow', text: 'One stone a stretch breaks, not you', needs: { horn: 2, claw: 1 }, light: 120, colour: 0xffc27a },
  { id: 'plate', name: 'Heart plate', text: 'Once a run, get back up', needs: { heart: 2, horn: 1 }, light: 200, colour: 0xff5a6e },
];
export const SET = { name: 'Titan’s fury', text: 'Break a titan part and your guns go wild' } as const;

export interface Feat { id: CharmId; tale: string; deed: string; need: number }
/** What the Liar says they did, and what you have to really do, all in one run. */
export const FEATS: readonly Feat[] = [
  { id: 'magpie', tale: 'Four hundred, before breakfast. I counted twice.', deed: 'Shoot down 400', need: 400 },
  { id: 'comet', tale: 'Forty flicks in a row. My hat is still up there.', deed: 'Flick sideways 40 times', need: 40 },
  { id: 'twins', tale: 'I never pick up anything that isn’t full. Ask anyone.', deed: 'Grab 5 prizes at their biggest', need: 5 },
  { id: 'spite', tale: 'Three things hit me in one night. One was a compliment.', deed: 'Get hit by 3 different things', need: 3 },
  { id: 'daredevil', tale: 'I flew so close to their guns, they said excuse me.', deed: '30 near misses', need: 30 },
  { id: 'stand', tale: 'Down to one shield, I told the titan to sit. It sat.', deed: 'Beat a titan on your last shield', need: 1 },
];
/** The better their stories get, the more cards the Liar can talk out of your deck in a run. */
export const strikesFor = (feats: number): number => (feats >= 6 ? 3 : feats >= 3 ? 2 : feats >= 1 ? 1 : 0);

export const MOLT = ['I was a hull inspector. Then I moved into one.', 'Bring me a claw. Say please to it first.', 'I’ve outgrown eleven engines. This one hums.', 'Titans don’t need all those bits. I asked one.'] as const;
export const LIAR = ['I invented falling. You’re welcome.', 'That scar? The sun. We don’t speak.', 'Sit. This one is nearly true.', 'I taught the void worm to dance. It can’t.'] as const;

export interface Stores { light: number; parts: Record<PartId, number>; armour: ArmourId[] }
export const lacks = (a: Armour, home: Stores): boolean => home.light < a.light || (Object.keys(a.needs) as PartId[]).some((p) => home.parts[p] < a.needs[p]!);
/** Molt makes it, if you have what it takes. */
export function forge(home: Stores, id: ArmourId): boolean {
  const a = ARMOUR.find((o) => o.id === id);
  if (!a || home.armour.includes(id) || lacks(a, home)) return false;
  home.light -= a.light;
  for (const p of Object.keys(a.needs) as PartId[]) home.parts[p] -= a.needs[p]!;
  home.armour.push(id);
  return true;
}
