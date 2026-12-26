// Everything you can pick up in a run. Four kinds of card, and each has its own
// job: weapons fire by themselves, bonuses change how you fly and shoot, a power
// waits for your double tap, and the gold and merge cards are what you build towards.

export type WeaponId = 'rockets' | 'drones' | 'laser' | 'lightning' | 'blades' | 'wave';
export type BonusId = 'powder' | 'seeker' | 'lens' | 'battery' | 'magnet' | 'plating';
export type PowerId = 'ram' | 'nova' | 'rush' | 'slow';

/** Levels to the top. Past it a weapon needs its bonus to turn gold. */
export const WEAPON_TOP = 4;
export const BONUS_TOP = 2;
export const POWER_TOP = 3;
export const SLOTS = 4;
export const BONUS_SLOTS = 4;
/** Both weapons need this many levels before they can merge. */
export const MERGE_AT = 2;
export const GOLD = 0xffdf7a;

export interface Weapon { name: string; text: string; colour: number; bonus: BonusId; gold: string; goldText: string }
export const WEAPONS: Record<WeaponId, Weapon> = {
  rockets: { name: 'Rockets', text: 'Chase enemies and explode', colour: 0xff8a4a, bonus: 'powder', gold: 'Firestorm', goldText: 'Every rocket splits in three' },
  drones: { name: 'Drone', text: 'Flies beside you and shoots', colour: 0x7dffb0, bonus: 'seeker', gold: 'Hive', goldText: 'Drones hunt, twice as fast' },
  laser: { name: 'Laser', text: 'Burns all straight ahead', colour: 0xff6ad0, bonus: 'lens', gold: 'Sunbeam', goldText: 'The beam never stops' },
  lightning: { name: 'Lightning', text: 'Jumps between enemies', colour: 0xffe14d, bonus: 'battery', gold: 'Tempest', goldText: 'Every strike hits twice' },
  blades: { name: 'Blade', text: 'Spins out and cuts shots', colour: 0x9fe8ff, bonus: 'magnet', gold: 'Cyclone', goldText: 'Giant blades' },
  wave: { name: 'Shock wave', text: 'Every flick sends one out', colour: 0xb8a0ff, bonus: 'plating', gold: 'Aegis', goldText: 'Waves with no flick needed' },
};
export const BONUSES: Record<BonusId, { name: string; text: string; colour: number }> = {
  powder: { name: 'Powder', text: 'Enemies explode when they die', colour: 0xffa06a },
  seeker: { name: 'Seeker', text: 'Your shots curve to enemies', colour: 0x9dffc4 },
  lens: { name: 'Lens', text: 'Your shots go through enemies', colour: 0xff9ade },
  battery: { name: 'Battery', text: 'Everything fires faster', colour: 0xffec8a },
  magnet: { name: 'Magnet', text: 'Pulls prizes to you', colour: 0xbdf0ff },
  plating: { name: 'Plating', text: 'Lost shields grow back', colour: 0xcdbcff },
};
export const POWERS: Record<PowerId, { name: string; text: string; colour: number }> = {
  ram: { name: 'Ram', text: 'Smash through anything', colour: 0xff7a6a },
  nova: { name: 'Nova', text: 'Clears shots, hits everything', colour: 0x7ad0ff },
  rush: { name: 'Overdrive', text: 'Fire three times as fast', colour: 0xffc24a },
  slow: { name: 'Slow time', text: 'The world slows. You don’t', colour: 0xa8f0d0 },
};
/** Seconds a power needs to come back, at each level. */
export const POWER_REST = [15, 12, 9] as const;

const NAMES: Record<string, string> = {
  'drones+rockets': 'Gunship', 'laser+rockets': 'Comet', 'lightning+rockets': 'Thunderhead', 'blades+rockets': 'Buzz bomb', 'rockets+wave': 'Earthshaker',
  'drones+laser': 'Prism wing', 'drones+lightning': 'Storm flock', 'blades+drones': 'Hornets', 'drones+wave': 'Choir',
  'laser+lightning': 'Plasma arc', 'blades+laser': 'Lighthouse', 'laser+wave': 'Sun drum',
  'blades+lightning': 'Dynamo', 'lightning+wave': 'Thunderclap', 'blades+wave': 'Whirlpool',
};
export const MERGES = Object.keys(NAMES).length;
/** Fifteen pairs, fifteen names. */
export const mergeName = (a: WeaponId, b: WeaponId): string => NAMES[[a, b].sort().join('+')]!;

export type Card =
  | { sort: 'weapon'; id: WeaponId } | { sort: 'bonus'; id: BonusId } | { sort: 'power'; id: PowerId }
  | { sort: 'gold'; id: WeaponId } | { sort: 'merge'; id: WeaponId; with: WeaponId } | { sort: 'extra'; id: 'guns' | 'shield' };
