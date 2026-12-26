import type { CharmId } from './cards';

// What you fly. A ship is three pieces: hull, wings and engine. Pieces come in
// sets. Mix them as you like, or wear a whole set and it does something more.
// Every piece is a way to play, never a plain percentage, and you can see it.

export type Slot = 'hull' | 'wings' | 'engine';
export const PLACES: readonly Slot[] = ['hull', 'wings', 'engine'];
export type SetId = 'courier' | 'bastion' | 'kestrel' | 'halberd' | 'reliquary';
export type PieceId = `${SetId}-${Slot}`;

export interface Frame { name: string; /** How it plays, in one line. */ line: string; colour: number; /** How dear it is, next to the cheapest. */ dear: number; pieces: Record<Slot, string>; whole: string }
export const FRAMES: Record<Exclude<SetId, 'courier'>, Frame> = {
  kestrel: {
    name: 'Kestrel', line: 'Thin, quick, and never where they aim', colour: 0x7fc8d8, dear: 1,
    pieces: { hull: 'A near miss makes you fire faster for 2 s', wings: 'A flick cuts everything beside you', engine: 'You can flick again twice as soon' },
    whole: 'Every flick slows the world for a breath',
  },
  bastion: {
    name: 'Bastion', line: 'Siege plate. It takes the hit and flies on', colour: 0xd8a25a, dear: 1.3,
    pieces: { hull: 'One more shield', wings: 'The first stone you hit in each stretch breaks, not you', engine: 'After a hit, nothing touches you for twice as long' },
    whole: 'Once a run, your last shield comes back',
  },
  halberd: {
    name: 'Halberd', line: 'All guns. What is in front of it ends', colour: 0xd8524a, dear: 1.8,
    pieces: { hull: 'Your own guns hit a third harder', wings: 'Two side guns fire along with yours', engine: 'Surges come a third sooner' },
    whole: 'Surges last twice as long',
  },
  reliquary: {
    name: 'Reliquary', line: 'One great power, again and again', colour: 0xa892e8, dear: 2.4,
    pieces: { hull: 'Your double tap comes back a third sooner', wings: 'You choose your double tap before the first stone', engine: 'Your double tap also clears every shot in sight' },
    whole: 'Your double tap lasts twice as long, or hits twice as hard',
  },
};
export const SETS = Object.keys(FRAMES) as Exclude<SetId, 'courier'>[];
export const PIECES: readonly PieceId[] = SETS.flatMap((s) => PLACES.map((p): PieceId => `${s}-${p}`));
export const setOf = (id: PieceId): SetId => id.split('-')[0] as SetId;
export const slotOf = (id: PieceId): Slot => id.split('-')[1] as Slot;

export type Worn = Record<Slot, SetId>;
export const PLAIN: Worn = { hull: 'courier', wings: 'courier', engine: 'courier' };
/** The set you wear all of, if you do. */
export const wholeSet = (w: Worn): Exclude<SetId, 'courier'> | null => (w.hull !== 'courier' && w.hull === w.wings && w.wings === w.engine ? w.hull : null);

/** What a run brings back, besides light. Ore comes out of the cliffs, and cores out of titans. */
export interface Cost { ore: number; cores: number; light: number }
const BASE: Record<Slot, Cost> = { hull: { ore: 40, cores: 3, light: 140 }, wings: { ore: 30, cores: 2, light: 90 }, engine: { ore: 20, cores: 1, light: 60 } };
export function costOf(id: PieceId): Cost {
  const b = BASE[slotOf(id)], set = setOf(id), k = set === 'courier' ? 0 : FRAMES[set].dear;
  return { ore: Math.round((b.ore * k) / 5) * 5, cores: Math.ceil(b.cores * k), light: Math.round((b.light * k) / 10) * 10 };
}

export interface Hangar extends Cost { owned: PieceId[]; worn: Worn }
export const affords = (h: Cost, c: Cost): boolean => h.ore >= c.ore && h.cores >= c.cores && h.light >= c.light;
/** Makes a piece, and puts it on. */
export function forge(h: Hangar, id: PieceId): boolean {
  const c = costOf(id);
  if (!PIECES.includes(id) || h.owned.includes(id) || !affords(h, c)) return false;
  h.ore -= c.ore;
  h.cores -= c.cores;
  h.light -= c.light;
  h.owned.push(id);
  return wear(h, id);
}
/** Puts a piece on, or takes it off if you already wear it. */
export function wear(h: Hangar, id: PieceId): boolean {
  if (!h.owned.includes(id)) return false;
  const slot = slotOf(id);
  h.worn = { ...h.worn, [slot]: h.worn[slot] === setOf(id) ? 'courier' : setOf(id) };
  return true;
}

/** What pilots used to swear to, before they flew. Keep one, all in one run, and its card is yours. */
export interface Vow { id: CharmId; vow: string; need: number }
export const VOWS: readonly Vow[] = [
  { id: 'magpie', vow: 'Shoot down 400', need: 400 },
  { id: 'comet', vow: 'Flick sideways 40 times', need: 40 },
  { id: 'twins', vow: 'Take 5 prizes at their biggest', need: 5 },
  { id: 'spite', vow: 'Be hit by 3 different things', need: 3 },
  { id: 'daredevil', vow: 'Have 30 near misses', need: 30 },
  { id: 'stand', vow: 'Beat a titan on your last shield', need: 1 },
];
/** The more vows you keep, the more cards you can have left out of a run. */
export const strikesFor = (kept: number): number => (kept >= 6 ? 3 : kept >= 3 ? 2 : kept >= 1 ? 1 : 0);
