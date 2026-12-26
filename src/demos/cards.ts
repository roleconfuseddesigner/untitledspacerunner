// Everything you can pick up in a run, and the one set of rules it all follows.
//
// 1. Everything has three levels.
// 2. A weapon at the top, with the right bonus at the top, can evolve.
// 3. Two weapons that are both at the top, or evolved, can fuse. That is final,
//    and it frees a place.
//
// Nobody tells you which bonus or which two weapons do what until you have made
// it once. After that the cards remember it for good.

export type WeaponId = 'rockets' | 'drones' | 'laser' | 'lightning' | 'blades' | 'wave';
export type BonusId = 'powder' | 'seeker' | 'lens' | 'battery' | 'magnet' | 'plating';
/** One of a kind, with no levels. You earn them with what you do. They sit with your bonuses. */
export type CharmId = 'daredevil' | 'twins' | 'spite' | 'comet' | 'stand' | 'magpie';
export type PowerId = 'ram' | 'nova' | 'rush' | 'slow';

/** Levels to the top, for everything. */
export const TOP = 3;
export const SLOTS = 4;
export const BONUS_SLOTS = 4;
export const GOLD = 0xffdf7a;

type Three<T> = readonly [T, T, T];
/** How many of each weapon you have at each level. The cards say these numbers, so change both. */
export const COPIES: Record<WeaponId, Three<number>> = {
  rockets: [1, 2, 4], drones: [1, 2, 4], laser: [1, 2, 3], lightning: [2, 3, 5], blades: [1, 2, 3], wave: [1, 2, 3],
};
/** What each bonus does at each level. Every one starts as a nudge and ends as something you feel. */
export const POWDER: Three<{ wide: number; damage: number }> = [{ wide: 7, damage: 14 }, { wide: 11, damage: 28 }, { wide: 16, damage: 45 }];
/** How far off the aim may be, in radians, and how hard a shot turns. It turns less the further off you are. */
export const SEEKER: Three<{ cone: number; turn: number }> = [{ cone: 0.14, turn: 0.3 }, { cone: 0.26, turn: 0.16 }, { cone: 0.5, turn: 0.07 }];
export const LENS: Three<number> = [1, 2, 4];
export const BATTERY: Three<number> = [0.12, 0.25, 0.45];
/** How far aside a prize may be, and how slowly it comes. It comes faster the nearer it is. */
export const MAGNET: Three<{ reach: number; slow: number }> = [{ reach: 9, slow: 1.1 }, { reach: 14, slow: 0.55 }, { reach: 22, slow: 0.25 }];
export const PLATING: Three<number> = [70, 45, 25];
/** Seconds a power lasts, and needs to come back, at each level. */
export const POWER_REST: Three<number> = [15, 12, 9];
export const RAM: Three<number> = [1.5, 2, 2.5];
export const NOVA: Three<number> = [130, 195, 260];
export const RUSH: Three<number> = [4, 5, 6];
export const SLOW: Three<number> = [6, 7.5, 9];

export interface Weapon { name: string; /** What each level gives you. */ adds: Three<string>; colour: number; bonus: BonusId; gold: string; goldText: string }
export const WEAPONS: Record<WeaponId, Weapon> = {
  rockets: { name: 'Rockets', adds: ['A rocket that hunts, then explodes', 'Two rockets at a time', 'Four rockets at a time'], colour: 0xff8a4a, bonus: 'powder', gold: 'Firestorm', goldText: 'Each rocket that lands throws two more' },
  drones: { name: 'Drone', adds: ['A drone flies beside you and shoots', 'A second drone', 'Four drones in all'], colour: 0x7dffb0, bonus: 'seeker', gold: 'Hive', goldText: 'Their shots hunt, and come twice as fast' },
  laser: { name: 'Laser', adds: ['A beam that burns all straight ahead', 'A second beam', 'Three beams, side by side'], colour: 0xff6ad0, bonus: 'lens', gold: 'Sunbeam', goldText: 'The beams never stop' },
  lightning: { name: 'Lightning', adds: ['Strikes two enemies at a time', 'Strikes three at a time', 'Strikes five at a time'], colour: 0xffe14d, bonus: 'battery', gold: 'Tempest', goldText: 'Every strike comes twice' },
  blades: { name: 'Blade', adds: ['A blade that circles, and cuts shots', 'A second blade', 'Three blades in all'], colour: 0x9fe8ff, bonus: 'magnet', gold: 'Cyclone', goldText: 'The blades grow to twice the size' },
  wave: { name: 'Shock wave', adds: ['Each flick sends out a wave', 'Each flick sends two waves', 'Each flick sends three waves'], colour: 0xb8a0ff, bonus: 'plating', gold: 'Aegis', goldText: 'Waves go out by themselves, and wider' },
};
/** What evolving does on top of its own trick. */
export const EVOLVED = 2;

export const BONUSES: Record<BonusId, { name: string; adds: Three<string>; colour: number }> = {
  powder: { name: 'Powder', adds: ['Enemies burst as they die, and singe what’s close', 'The burst is wider, and hits twice as hard', 'The burst takes whole groups with it'], colour: 0xffa06a },
  seeker: { name: 'Seeker', adds: ['Near misses bend a little towards enemies', 'Shots bend harder, from further off', 'Shots chase whatever is ahead'], colour: 0x9dffc4 },
  lens: { name: 'Lens', adds: ['Your shots pass through one enemy', 'Your shots pass through two', 'Your shots pass through four'], colour: 0xff9ade },
  battery: { name: 'Battery', adds: ['Everything fires 12% faster', 'Everything fires 25% faster', 'Everything fires 45% faster'], colour: 0xffec8a },
  magnet: { name: 'Magnet', adds: ['Prizes close by drift your way', 'It reaches further and pulls harder', 'Prizes come to you'], colour: 0xbdf0ff },
  plating: { name: 'Plating', adds: PLATING.map((s) => `A shield grows back after ${s} s without a hit`) as unknown as Three<string>, colour: 0xcdbcff },
};
export const CHARMS: Record<CharmId, { name: string; text: string; colour: number }> = {
  magpie: { name: 'Magpie', text: 'Every 150 kills mends a shield', colour: 0x8ab8ff },
  comet: { name: 'Comet tail', text: 'Every flick throws a blast ahead', colour: 0xff9a5a },
  twins: { name: 'Twins', text: 'Prizes start one bigger', colour: 0xffd24a },
  spite: { name: 'Spite', text: 'Losing a shield hits everything in sight', colour: 0xff5a7a },
  daredevil: { name: 'Daredevil', text: 'Near misses fill your double tap', colour: 0x5ae0d0 },
  stand: { name: 'Last stand', text: 'Fire twice as fast on your last shield', colour: 0xff6a4a },
};
const back = (i: number): string => `Ready again in ${POWER_REST[i]!} s`, three = (say: (i: number) => string): Three<string> => [say(0), say(1), say(2)];
export const POWERS: Record<PowerId, { name: string; adds: Three<string>; colour: number }> = {
  ram: { name: 'Ram', adds: three((i) => `Smash through anything for ${RAM[i]!} s. ${back(i)}`), colour: 0xff7a6a },
  nova: { name: 'Nova', adds: three((i) => `${['Clears every shot and hits all in sight', 'Hits half as hard again', 'Hits twice as hard as at first'][i]!}. ${back(i)}`), colour: 0x7ad0ff },
  rush: { name: 'Overdrive', adds: three((i) => `Fire three times as fast for ${RUSH[i]!} s. ${back(i)}`), colour: 0xffc24a },
  slow: { name: 'Slow time', adds: three((i) => `The world crawls for ${SLOW[i]!} s, and you don’t. ${back(i)}`), colour: 0xa8f0d0 },
};

/** Fifteen pairs. Each half sets the other off where it hits, so each says what that looks like. */
const FUSED: Record<string, readonly [name: string, text: string]> = {
  'drones+rockets': ['Gunship', 'Rockets burst into drone fire. Drone hits call in rockets'],
  'laser+rockets': ['Comet', 'Rockets throw a beam from where they land. The beam throws rockets'],
  'lightning+rockets': ['Thunderhead', 'Rockets land with lightning. Lightning drops rockets'],
  'blades+rockets': ['Buzz bomb', 'Rockets leave a blade spinning where they land. Blades fling rockets'],
  'rockets+wave': ['Earthshaker', 'Rockets land with a shock wave. Waves shake rockets loose'],
  'drones+laser': ['Prism wing', 'Drone hits split into beams. Beams split into drone fire'],
  'drones+lightning': ['Storm flock', 'Drone hits spark lightning. Lightning scatters drone fire'],
  'blades+drones': ['Hornets', 'Drone hits leave blades spinning. Blades scatter drone fire'],
  'drones+wave': ['Choir', 'Drone hits ring out as shock waves. Waves scatter drone fire'],
  'laser+lightning': ['Plasma arc', 'The beam sheds lightning. Lightning lights new beams'],
  'blades+laser': ['Lighthouse', 'Blades throw beams from what they cut. Beams leave blades spinning'],
  'laser+wave': ['Sun drum', 'The beam beats out shock waves. Waves throw beams onward'],
  'blades+lightning': ['Dynamo', 'Blades spark lightning. Lightning leaves blades spinning'],
  'lightning+wave': ['Thunderclap', 'Lightning lands with a shock wave. Waves carry lightning'],
  'blades+wave': ['Whirlpool', 'Blades ring out as shock waves. Waves leave blades spinning'],
};
export const MERGES = Object.keys(FUSED).length;
export const pairKey = (a: WeaponId, b: WeaponId): string => [a, b].sort().join('+');
export const mergeName = (a: WeaponId, b: WeaponId): string => FUSED[pairKey(a, b)]![0];
export const mergeText = (a: WeaponId, b: WeaponId): string => FUSED[pairKey(a, b)]![1];
/** Everything there is to find out: each weapon's evolution, and each pair. */
export const SECRETS: readonly string[] = [...Object.keys(WEAPONS), ...Object.keys(FUSED)];

export type Card =
  | { sort: 'weapon'; id: WeaponId } | { sort: 'bonus'; id: BonusId } | { sort: 'power'; id: PowerId } | { sort: 'charm'; id: CharmId }
  | { sort: 'gold'; id: WeaponId } | { sort: 'merge'; id: WeaponId; with: WeaponId } | { sort: 'extra'; id: 'guns' | 'shield' };
