import type { Rng } from './rng';

export type PathId = 'fire' | 'agility' | 'tank' | 'salvage';
export type UpgradeId =
  | 'spread' | 'rapid' | 'seeker' | 'focus'
  | 'flick' | 'drone' | 'graze' | 'phase'
  | 'plating' | 'mend' | 'pulse' | 'ram'
  | 'magnet' | 'wealth' | 'study' | 'hoard';
export type OfferId = UpgradeId | 'repair';
export type FusionId =
  | 'storm' | 'comet' | 'mirage' | 'hunters' | 'fortress' | 'battering' | 'harvest' | 'jackpot'
  | 'ambush' | 'warhead' | 'prospector' | 'shockstep' | 'miners' | 'insurance';
export type Levels = Record<UpgradeId, number>;

export const MAX_LEVEL = 3;

/** Own this many levels on one path to earn its next bonus. */
export const TIERS = [3, 6, 9] as const;

/** Four ways to play. Each one can win a boss fight in its own way. */
export const PATHS: Record<PathId, { name: string; colour: number; bonus: string }> = {
  fire: { name: 'Firepower', colour: 0xff6a5c, bonus: 'Hit harder' },
  agility: { name: 'Agility', colour: 0x7fe3ff, bonus: 'Fire faster' },
  tank: { name: 'Tank', colour: 0xb9a2ff, bonus: 'Extra shield, more damage' },
  salvage: { name: 'Salvage', colour: 0x6dffc4, bonus: 'More gold and shards' },
};

export const OFFERS: Record<OfferId, { name: string; effect: string; path: PathId | null }> = {
  spread: { name: 'Spread', effect: 'Fire wider', path: 'fire' },
  rapid: { name: 'Rapid', effect: 'Fire faster', path: 'fire' },
  seeker: { name: 'Seeker', effect: 'Launch homing rockets', path: 'fire' },
  focus: { name: 'Focus', effect: 'Stay on a track to hit harder', path: 'fire' },
  flick: { name: 'Flick shot', effect: 'Every flick fires a burst', path: 'agility' },
  drone: { name: 'Drone', effect: 'A helper fires while you dodge', path: 'agility' },
  graze: { name: 'Close call', effect: 'Late dodges speed up your guns', path: 'agility' },
  phase: { name: 'Phase', effect: 'A flick slips through danger', path: 'agility' },
  plating: { name: 'Plating', effect: 'One more shield', path: 'tank' },
  mend: { name: 'Mend', effect: 'Shields grow back', path: 'tank' },
  pulse: { name: 'Pulse', effect: 'Shock waves hurt all nearby', path: 'tank' },
  ram: { name: 'Ram', effect: 'Smash what you hit, then recharge', path: 'tank' },
  magnet: { name: 'Magnet', effect: 'Pull in shards from further away', path: 'salvage' },
  wealth: { name: 'Fortune', effect: 'More gold from every kill', path: 'salvage' },
  study: { name: 'Insight', effect: 'Shards count for more', path: 'salvage' },
  hoard: { name: 'Hoard', effect: 'Saved gold makes you hit harder', path: 'salvage' },
  repair: { name: 'Repair', effect: 'All shields back', path: null },
};

/**
 * Own both parts and the fusion switches on by itself. Two on each path,
 * then one for every pair of paths, so mixed builds pay off too.
 */
export const FUSIONS: Record<FusionId, { parts: readonly [UpgradeId, UpgradeId]; name: string; effect: string }> = {
  storm: { parts: ['spread', 'rapid'], name: 'Storm', effect: 'Shots pass through enemies' },
  comet: { parts: ['seeker', 'focus'], name: 'Comet', effect: 'Rockets explode' },
  mirage: { parts: ['flick', 'phase'], name: 'Mirage', effect: 'Flicks fire on every track' },
  hunters: { parts: ['drone', 'graze'], name: 'Hunters', effect: 'Drones launch rockets' },
  fortress: { parts: ['plating', 'mend'], name: 'Fortress', effect: 'Full shields, much harder hits' },
  battering: { parts: ['pulse', 'ram'], name: 'Battering ram', effect: 'Smash through everything' },
  harvest: { parts: ['magnet', 'study'], name: 'Harvest', effect: 'Shards you collect become shots' },
  jackpot: { parts: ['wealth', 'hoard'], name: 'Jackpot', effect: 'Every 40 gold sets off a blast' },
  ambush: { parts: ['focus', 'phase'], name: 'Ambush', effect: 'Hit twice as hard after Phase' },
  warhead: { parts: ['seeker', 'ram'], name: 'Warhead', effect: 'Ramming launches eight rockets' },
  prospector: { parts: ['rapid', 'wealth'], name: 'Prospector', effect: 'Hits shake gold loose' },
  shockstep: { parts: ['flick', 'pulse'], name: 'Shock step', effect: 'Flicks send out a shock wave' },
  miners: { parts: ['drone', 'magnet'], name: 'Miners', effect: 'Drones fetch every shard' },
  insurance: { parts: ['plating', 'hoard'], name: 'Insurance', effect: 'Gold pays for hits first' },
};

export const UPGRADES = Object.keys(OFFERS).filter((id) => id !== 'repair') as UpgradeId[];

export const noLevels = (): Levels => Object.fromEntries(UPGRADES.map((id) => [id, 0])) as Levels;

export const hasFusion = (levels: Levels, id: FusionId): boolean =>
  FUSIONS[id].parts.every((p) => levels[p] > 0);

/** The fusion this offer would switch on, if any. */
export function completes(levels: Levels, id: OfferId): FusionId | null {
  if (id === 'repair' || levels[id] > 0) return null;
  for (const [f, { parts }] of Object.entries(FUSIONS)) {
    const other = parts[0] === id ? parts[1] : parts[1] === id ? parts[0] : null;
    if (other && levels[other] > 0) return f as FusionId;
  }
  return null;
}

/** How far down a path this build has gone. */
export const pathLevel = (levels: Levels, path: PathId): number =>
  UPGRADES.reduce((n, id) => n + (OFFERS[id].path === path ? levels[id] : 0), 0);

/** How many of a path's bonuses are won, 0 to 3. */
export const tierOf = (levels: Levels, path: PathId): number =>
  TIERS.filter((n) => pathLevel(levels, path) >= n).length;

/**
 * Three different cards. The first choice shows three different paths, so the
 * ways to play are clear. After that, paths you have invested in come up
 * more often, a fusion one step away is always there, and at least two paths
 * are on offer.
 */
export function makeOffers(rng: Rng, levels: Levels): OfferId[] {
  const open = UPGRADES.filter((id) => levels[id] < MAX_LEVEL);
  const offers: OfferId[] = [];
  const pathOf = (id: OfferId): PathId | null => OFFERS[id].path;
  const add = (from: UpgradeId[]): void => {
    const left = from.filter((id) => !offers.includes(id));
    if (left.length === 0 || offers.length >= 3) return;
    const weight = (id: UpgradeId): number => 1 + 0.7 * pathLevel(levels, pathOf(id)!) + (levels[id] > 0 ? 0.8 : 0);
    let roll = rng.next() * left.reduce((n, id) => n + weight(id), 0);
    offers.push(left.find((id) => (roll -= weight(id)) <= 0) ?? left[0]!);
  };
  if (UPGRADES.every((id) => levels[id] === 0)) {
    for (let i = 0; i < 3; i++) add(open.filter((id) => !offers.some((o) => pathOf(o) === pathOf(id))));
  } else {
    add(open.filter((id) => completes(levels, id)));
    add(open);
    const seen = new Set(offers.map(pathOf));
    if (seen.size === 1) add(open.filter((id) => !seen.has(pathOf(id))));
    add(open);
  }
  while (offers.length < 3) offers.push('repair');
  for (let i = 2; i > 0; i--) {
    const j = Math.floor(rng.next() * (i + 1));
    [offers[i], offers[j]] = [offers[j]!, offers[i]!];
  }
  return offers;
}
