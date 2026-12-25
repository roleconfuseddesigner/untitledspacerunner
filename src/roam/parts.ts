import type { Rng } from '../sim/rng';

export type PartId =
  | 'ember' | 'undertow' | 'keg' | 'moons' | 'ricochet' | 'thief' | 'bowling' | 'meteor' | 'flint'
  | 'arc' | 'hearts' | 'star' | 'turncoat' | 'frost' | 'echo';

export const MAX_COPIES = 3;
/** A run can only hold this many different parts, so every run has a character. */
export const MAX_KINDS = 5;

/**
 * Each part does one odd thing. None of them says what it does to the others:
 * finding that out is the game. `again` is what another copy changes.
 */
export const PARTS: Record<PartId, { name: string; does: string; again: string; colour: number }> = {
  ember: { name: 'Ember', does: 'Your shots set things on fire', again: 'Fire burns hotter and spreads', colour: 0xff7a35 },
  undertow: { name: 'Undertow', does: 'You throw wells that drag enemies together', again: 'Deeper wells, more often', colour: 0x9a7bff },
  keg: { name: 'Powder Keg', does: 'Whatever dies burning explodes', again: 'Bigger blasts', colour: 0xffb03a },
  moons: { name: 'Moons', does: 'Two moons circle you and smash things', again: 'Two more moons', colour: 0xd9d2ff },
  ricochet: { name: 'Ricochet', does: 'Your shots leap to another target', again: 'One more leap', colour: 0x9ff0ff },
  thief: { name: 'Thief', does: 'Roll near enemy shots to steal them', again: 'Steal from further away', colour: 0xff6fd0 },
  bowling: { name: 'Bowling', does: 'Roll into enemies to send them flying', again: 'They fly further and hit harder', colour: 0xffe28a },
  meteor: { name: 'Falling Sky', does: 'Every roll calls a meteor on what is ahead', again: 'One more meteor', colour: 0xff5a4a },
  flint: { name: 'Flint', does: 'Skimming rock sprays sparks at enemies', again: 'Twice the sparks', colour: 0xffc27a },
  arc: { name: 'Arc', does: 'Lightning jumps between close enemies', again: 'More jumps', colour: 0x7fd4ff },
  hearts: { name: 'Hungry Hearts', does: 'Each shard you collect hunts an enemy', again: 'One more hunter per shard', colour: 0x6dffc4 },
  star: { name: 'Black Star', does: 'Wells eat the weak, then burst', again: 'Eats bigger things', colour: 0x8f7bff },
  turncoat: { name: 'Turncoat', does: 'Every 7th kill gets up and fights for you', again: 'Happens more often', colour: 0xb8ff8a },
  frost: { name: 'Glass Winter', does: 'Shots freeze. Frozen things shatter into shots', again: 'Freezes faster, more splinters', colour: 0xd4fbff },
  echo: { name: 'Echo', does: 'A ghost repeats your flight, weapons and all', again: 'One more ghost', colour: 0xff9fe8 },
};

export type Build = Record<PartId, number>;
export const IDS = Object.keys(PARTS) as PartId[];
export const noParts = (): Build => Object.fromEntries(IDS.map((id) => [id, 0])) as Build;

/** Known from the start. */
export const FIRST: readonly PartId[] = ['ember', 'undertow', 'keg', 'moons', 'ricochet', 'thief', 'bowling', 'meteor', 'flint'];
/** Learnt at home, once this much loot has been brought back in total. */
export const LEARN: readonly { id: PartId; at: number }[] = [
  { id: 'hearts', at: 15 }, { id: 'arc', at: 50 }, { id: 'star', at: 110 }, { id: 'turncoat', at: 190 }, { id: 'frost', at: 300 },
];

export function known(bank: number, foundEcho: boolean): PartId[] {
  return [...FIRST, ...LEARN.filter((l) => bank >= l.at).map((l) => l.id), ...(foundEcho ? ['echo' as const] : [])];
}

/** Three different parts at random. Luck decides, so no build can be forced. */
export function offer(rng: Rng, pool: readonly PartId[], build: Build): PartId[] {
  const full = IDS.filter((id) => build[id] > 0).length >= MAX_KINDS;
  const open = pool.filter((id) => build[id] < MAX_COPIES && (build[id] > 0 || !full));
  const out: PartId[] = [];
  while (out.length < 3 && open.length > 0) out.push(...open.splice(Math.floor(rng.next() * open.length), 1));
  return out;
}
