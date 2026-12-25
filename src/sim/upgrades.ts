import type { Rng } from './rng';

export type UpgradeId = 'spread' | 'rapid' | 'seeker' | 'drone' | 'ram' | 'boost';
export type OfferId = UpgradeId | 'repair';
export type FusionId = 'storm' | 'hunters' | 'battering';
export type Levels = Record<UpgradeId, number>;

export const MAX_LEVEL = 3;

export const OFFERS: Record<OfferId, { name: string; effect: string }> = {
  spread: { name: 'Spread', effect: 'Fire wider' },
  rapid: { name: 'Rapid', effect: 'Fire faster' },
  seeker: { name: 'Seeker', effect: 'Homing rockets' },
  drone: { name: 'Drone', effect: 'Helper that fires' },
  ram: { name: 'Ram', effect: 'Smash one thing' },
  boost: { name: 'Boost', effect: 'Kills speed you up' },
  repair: { name: 'Repair', effect: 'One shield back' },
};

/** Own both parts and the fusion switches on by itself. */
export const FUSIONS: Record<FusionId, { parts: readonly [UpgradeId, UpgradeId]; name: string; effect: string }> = {
  storm: { parts: ['spread', 'rapid'], name: 'Storm', effect: 'Shots pass through enemies' },
  hunters: { parts: ['seeker', 'drone'], name: 'Hunters', effect: 'Drones launch rockets' },
  battering: { parts: ['ram', 'boost'], name: 'Battering ram', effect: 'Smash everything while boosting' },
};

export const GUNS: readonly UpgradeId[] = ['spread', 'rapid', 'seeker'];
export const HULL: readonly UpgradeId[] = ['drone', 'ram', 'boost'];
export const ALL: readonly UpgradeId[] = [...GUNS, ...HULL];

export const noLevels = (): Levels => ({ spread: 0, rapid: 0, seeker: 0, drone: 0, ram: 0, boost: 0 });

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

/**
 * Three different offers. A fusion you're one step from is always among them
 * from the third choice on. Repair can appear when a shield is missing.
 */
export function makeOffers(rng: Rng, levels: Levels, pool: readonly UpgradeId[], hurt: boolean, taken: number): OfferId[] {
  const open = pool.filter((id) => levels[id] < MAX_LEVEL);
  const offers: OfferId[] = [];
  if (taken >= 2) {
    const nearly = open.filter((id) => completes(levels, id));
    if (nearly.length) offers.push(rng.pick(nearly));
  }
  while (offers.length < 3) {
    const left = open.filter((id) => !offers.includes(id));
    if (left.length === 0) break;
    offers.push(rng.pick(left));
  }
  if (hurt && offers.length === 3 && rng.next() < 0.45) offers[2] = 'repair';
  while (offers.length < 3) offers.push('repair');
  // Shuffle, so the best choice isn't always in the same place.
  for (let i = 2; i > 0; i--) {
    const j = Math.floor(rng.next() * (i + 1));
    [offers[i], offers[j]] = [offers[j]!, offers[i]!];
  }
  return offers;
}
