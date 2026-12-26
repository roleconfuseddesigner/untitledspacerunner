import { gapTo, THINGS, Wild } from './wild';
import { approach, clamp } from '../sim/maths';
import { Rng } from '../sim/rng';
import { Flight, type Block, type Foe, type FoeKind, type Option, type Readout, type Spot } from './flight';
import { PLAIN, strikesFor, VOWS, wholeSet, type Slot, type SetId, type Worn } from './frames';
import type { BuildingId } from './town';
import type { FolkId } from './folk';
import { DROWNED, type Realm, realmOf, STORM } from './realm';
import { HOMEWARD, LIMP, NEAR } from './voyage';
import { BATTERY, BONUS_SLOTS, BONUSES, type BonusId, type Card, type CharmId, CHARMS, COPIES, EVOLVED, GOLD, LENS, MAGNET, mergeName, mergeText, NOVA, pairKey, PLATING, POWDER, POWER_REST, type PowerId, POWERS, RAM, RUSH, SEEKER, SLOTS, SLOW, TOP, type WeaponId, WEAPONS } from './cards';

// The new core. Shoot a prize to make its number go up, then grab it before it's
// gone. What you grab is yours for the whole run. Enemies grow with the clock and
// never with you, so getting stronger is always worth it. After each titan the way
// opens: straight on is richer and harder, and a turn saves your light. The sun is
// the clock. It sets after ten minutes, and if you are still flying, you go home.

/** Seconds of daylight. The last minute is the wildest. */
export const DAY = 600;
export const LAST_LIGHT = DAY - 60;
/** Metres of town you fly out over, and home through. */
export const TOWN_LONG = 420;
/** The most a prize can count up to. */
export const MOST = 5;
/** Where the titan waits, as a share of the stretch. */
const BOSS = 0.615;
const CAVES: readonly number[] = [0.17, 0.42];
/** When the drums beat, in seconds. On the last one it is here. */
export const DRUMS: readonly number[] = [0, 0.7, 1.4, 1.85, 2.2, 2.45, 2.85];
/** How high a number climbs once Kit is home. */
export const MORE = 7;
const CHARM_IDS = Object.keys(CHARMS) as CharmId[], STONES = new Set(Object.values(THINGS).map((t) => t.name));
/** Metres in the first stretch. Later ones grow with your speed. */
const FIRST = 9200;
/** Metres to the first stone, once you leave the town. */
const OPENING = TOWN_LONG + 200;
/** Damage for one step up at the start. Later ones take more, so your guns must keep up. */
const STEP_UP = 30;
/** Firepower at the start. Everything you fire scales with it. */
export const START = 100;
/** How far ahead the ways part, once the titan is gone. */
/** After a titan falls, its core has time to fly to you before any card appears. */
const HAUL = 2.1;
const PARTING = 470;
/** How wide the way into another land is. */
export const TURN = 12;
/** How close to its middle a shot has to pass to count a prize up. */
const CATCH = 4.2;
/** Metres of kindness in your aim. */
const KIND = 1;
/** Seconds of flying you always get between two cards. */
const BREATH = 5;

const IDS = Object.keys(WEAPONS) as WeaponId[], BONUS_IDS = Object.keys(BONUSES) as BonusId[], POWER_IDS = Object.keys(POWERS) as PowerId[];
/** Two merged weapons share a place, and each sets the other off. One link each way. */
export interface Link { from: WeaponId; to: WeaponId; rest: number }
/** Seconds before the same link can go off again. */
const LINK_REST = 0.32;
export type PickupKind = 'guns' | 'double' | 'light' | 'shield';
export const PICKUPS: Record<PickupKind, { name: string; colour: number }> = {
  guns: { name: 'Firepower', colour: 0xffb14a }, double: { name: 'Firepower', colour: 0xff5ad0 }, light: { name: 'Light', colour: 0xfff0a0 }, shield: { name: 'Shield', colour: 0x7ab8ff },
};
const DEAL: PickupKind[] = ['guns', 'light', 'guns', 'guns', 'shield', 'guns', 'light', 'guns'];

/** Lands you can turn off into. Each looks different and favours one kind of enemy. */
export const LANDS = [
  { name: 'The Long March', likes: null, colour: 0xff8ad0 }, { name: 'Ice fields', likes: 'gunner', colour: 0x8ae6ff },
  { name: 'Green valley', likes: 'mite', colour: 0x9dff9a }, { name: 'Gold dunes', likes: 'ram', colour: 0xffd25a },
  { name: 'The Drowned City', likes: null, colour: 0x4ae0d0 }, { name: 'The Standing Storm', likes: null, colour: 0x9a9cff },
] as const;
export interface Turn { x: number; y: number; land: number; /** Not a world: the way back to the city. */ home?: boolean }
/**
 * Who counts as home when nobody says: enough for every card and power, and
 * nobody who changes how a run is counted. Tests and the bots fly like this.
 */
const ALL_CARDS: readonly FolkId[] = ['ines', 'seven', 'odile', 'brask', 'mirele', 'pell', 'teo', 'wren', 'aune', 'dov'];
/** What a rumour sends you to look for, sealed like a cage. */
export type FindId = 'beacon' | 'pylon';
export interface Lead { kind: 'gateway' | FindId; land: number; /** How likely it is to turn up in this run, from 0 to 1. */ odds: number }
/** Seconds a cage hangs in front of you before it is carried off. */
const CAGED = 11;
/** 1234 becomes 1.2k, so a number is never more than four characters long. */
export const short = (n: number): string => {
  const units = ['', 'k', 'm', 'b', 't'];
  let i = 0, v = n;
  while (v >= 999.5 && i < units.length - 1) {
    v /= 1000;
    i++;
  }
  return `${i && v < 10 ? Math.max(1, Math.floor(v * 10 + 1e-6) / 10) : Math.round(v)}${units[i]}`;
};
export interface Pickup { id: number; kind: PickupKind; x: number; y: number; s: number; count: number; filled: number; pop: number; gone: boolean }
/** Ore in the cliff. Shoot it, and each piece that comes loose flies to you. */
export interface Seam { id: number; s: number; x: number; y: number; side: 1 | -1; left: number; filled: number; pop: number }
export const SEAM = { pieces: 4, reach: 5 } as const;
/** Something you won, on its way to you. It is already yours: this is only the flight. */
export interface Drop { kind: 'ore' | 'core'; x: number; y: number; d: number; vx: number; vy: number; vd: number; age: number; wait: number }
/** Seconds your guns break stone, once a streak of kills sets them alight. */
export const SURGE = 5;

export interface Ring { x: number; y: number; d: number; wait: number; hit: number[]; wide: number }

export class Core extends Flight {
  length = FIRST;
  readonly hints = ['Shoot a number to make it grow', 'Then fly into it', 'Flick sideways to roll through shots', 'When the ship flares, double tap'];
  titanAt = BOSS;
  protected caveAt = CAVES;
  protected giant = 0.72;
  protected tough = 0;
  /** Stretches flown. */
  stage = 1;
  /** Stretches straight on since your last turn. */
  deep = 1;
  turns = 0;
  land = 0;
  firepower = START;
  /** Light on board. A turn saves it. Losing costs half. */
  carried = 0;
  saved = 0;
  /** Where the ways part, and what lies left and right. Straight on is always open. */
  parting: { s: number; ways: Turn[] } | null = null;
  /** A harder sky pays more. 0 is day, 1 evening, 2 night. */
  sky = 0;
  /** Worlds whose own boss does not stir yet. */
  still: readonly number[] = [];
  /** The world you start in. */
  origin = 0;
  /** Chargers stay away until you have flown a little. */
  rams = true;
  /** Whoever is held in each world, if anyone, and how many may come home in one run. */
  cages: Partial<Record<number, FolkId>> = {};
  comes = 1;
  /** The rumour you follow, if it needs something to turn up. */
  lead: Lead | null = null;
  /** Set free in this run. They are safe from that moment. */
  rescued: FolkId[] = [];
  /** Worlds whose own boss went down in this run, and what the rumour led you to. */
  felled: number[] = [];
  finds: FindId[] = [];
  /** You went through the gate nobody had mapped. */
  gated = false;
  /** Where the next cage waits, in metres along this stretch. */
  private cage: { s: number; holds: FolkId | FindId } | null = null;
  private caged = new Set<string>();
  /** Someone flies beside you until the first titan. */
  escort: Spot | null = null;
  private escortIn = 0;
  /** You turned for home before sunset. */
  early = false;
  /** The sun is down and you are on your way back. */
  homeward = false;
  /** You are on your way back because you hit something. */
  wrecked = false;
  /** Seconds left of the calm after a turn. */
  private lull = 0;
  titans = 0;
  /** Won this run. Yours for good, even if you crash. */
  loot = { cores: 0 };
  seams: Seam[] = [];
  drops: Drop[] = [];
  /** How close a run of kills is to setting your guns alight, and how long they burn. */
  streak = 0;
  surge = 0;
  private surgeRest = 0;
  private breakIn = 0;
  /** Seconds left of firing faster after a near miss. */
  private edge = 0;
  /** The ship you built, and the vows you have already kept. Kept by whoever owns the game. */
  worn: Worn = PLAIN;
  feats: readonly CharmId[] = [];
  /** Vows kept in this run, and how far along the rest are. */
  proved: CharmId[] = [];
  deeds: Record<CharmId, number> = { magpie: 0, comet: 0, twins: 0, spite: 0, daredevil: 0, stand: 0 };
  private hitBy = new Set<string>();
  private ploughed = false;
  private risen = 0;
  /** New cards you can still strike out of the deck in this run. */
  strikes = 0;
  /** Everything you have ever evolved or fused, and what is new in this run. Until then a card won't say what comes out. */
  known: readonly string[] = [];
  found: string[] = [];
  private struckOut = new Set<string>();
  private dealt: { title: string; hand: Card[]; hidden: Card | null } = { title: '', hand: [], hidden: null };
  /** Seconds since a titan was first seen, or 0. It ends when it is here. */
  coming = 0;
  metres = 0;
  /** What is different about the world you are in. */
  realm: Realm | null = null;
  /** Worlds you can turn off to. Kept by whoever owns the game. Unset, all three. */
  opened: readonly number[] | null = null;
  /** Who has come home. Kept by whoever owns the game. Unset, everything is unlocked. */
  freed: readonly FolkId[] | null = null;
  /** The world whose own boss you are after. There, it comes at the end of the very first stretch. */
  hunt: number | null = null;
  links: Link[] = [];
  /** Blades left spinning where something was hit. */
  whirls: (Spot & { left: number })[] = [];
  /** Only for the picture of the city: which of its old buildings stand. The rules never look at it. */
  town: readonly BuildingId[] = [];
  weapons: { id: WeaponId; n: number; gold?: boolean }[] = [];
  bonuses: { id: BonusId | CharmId; n: number }[] = [];
  /** What a double tap does, once you have picked one. */
  special: { id: PowerId; n: number } | null = null;
  /** Seconds left of the two powers that last. */
  rush = 0;
  slow = 0;
  /** Seconds since you were last hurt, for plating. */
  private mend = 0;
  pickups: Pickup[] = [];
  level = 0;
  /** Progress to the next card. What you shoot down fills it. */
  power = 0;
  ready = 1;
  rings: Ring[] = [];
  drones: Spot[] = [];
  beam = 0;
  /** Where and what the last hit was, for a moment. */
  blame: (Spot & { by: string; left: number }) | null = null;
  highest = 1;
  /** Once the titan falls, a breath before the end. */
  private over = 0;
  private breath = 0;
  private reload: Record<WeaponId, number> = { rockets: 0, drones: 0, laser: 0, lightning: 0, blades: 0, wave: 0 };

  /** Stones sit further apart as you fly faster, but not by as much. So it still gets harder. */
  verge(s: number): number {
    if (!this.homeward && this.stage !== 1) return 0;
    return 46 * clamp((s < 0 ? s + 250 : TOWN_LONG + 40 - s) / 90, 0, 1);
  }
  /** The painted lands put living things in your way instead of stones. */
  wild = false;
  protected wilds(): Wild | null { return this.wild ? new Wild(this.land, this.rng, this.opening) : null; }
  private opening = false;
  protected spread(_s: number): number { return (this.wild ? 1.55 : 1.3) * (this.pacing / 78) ** 0.62; }
  /** Its own boss waits at the end of this stretch, instead of a titan. */
  get theirs(): boolean { return !!this.realm?.boss && this.due; }
  /** The end of this stretch is the big one, for this world. */
  get due(): boolean { return !this.still.includes(this.land) && (this.hunt === this.land || this.deep % 2 === 0); }
  floor(s: number): number { return this.homeward ? 0 : this.realm?.floor?.(this, s) ?? 0; }
  roof(s: number): number { return (this.homeward ? null : this.realm?.roof?.(this, s)) ?? super.roof(s); }
  half(s: number): number { const w = super.half(s); return (this.homeward ? null : this.realm?.half?.(this, s, w)) ?? w; }
  /** Where the titan waits, as a share of this stretch. */
  get bossShare(): number { return this.titanAt; }
  /** How long this stretch is. A world's own boss gets the room it needs. */
  private measure(metres: number): void {
    const at = metres * BOSS, needs = this.theirs ? this.realm!.boss!.needs ?? 0 : 0;
    this.length = needs ? Math.max(metres, Math.round(at + needs * this.pacing * (this.time < 60 ? 1.35 : 1.12) + PARTING + 60)) : metres;
    const k = metres / this.length;
    this.titanAt = BOSS * k;
    this.caveAt = (this.realm?.caves ?? CAVES).map((c) => c * k);
  }
  protected steered(e: Foe, dt: number): boolean {
    const boss = this.realm?.boss;
    if (!boss || e.holds !== boss.id) return false;
    if (this.coming <= 0) boss.move(this, e, dt);
    return true;
  }
  protected sees(e: Foe): boolean { return !(e.kind === 'jailer' && e.holds) && (this.realm?.sees?.(this, e) ?? true); }
  protected get reach(): number { return this.land === DROWNED && this.with('ondra') ? 1 : this.realm?.reach?.(this) ?? 1; }
  /** Whether this person is home, so what they bring is yours. */
  with(id: FolkId): boolean { return (this.freed ?? ALL_CARDS).includes(id); }
  get slots(): number { return SLOTS + (this.with('ysolde') ? 1 : 0); }
  /** The most a prize can count up to. */
  get limit(): number { return this.with('kit') ? MORE : MOST; }
  /** Whether you wear this piece, and which whole set you wear, if you do. */
  wears(set: SetId, slot: Slot): boolean { return this.worn[slot] === set; }
  get whole(): SetId | null { return wholeSet(this.worn); }
  protected get rollRest(): number { return super.rollRest * (this.wears('kestrel', 'engine') ? 0.5 : 1); }
  get most(): number { return 3 + (this.wears('bastion', 'hull') ? 1 : 0); }
  /** How far the sun has gone, from 0 at the start to 1 at sunset. */
  get day(): number { return Math.min(1, this.time / DAY); }
  get lastLight(): boolean { return this.time >= LAST_LIGHT && !this.homeward; }
  // Enemies follow the clock. Nothing here looks at how strong you are.
  get heat(): number { return this.time / 75 + (this.deep - 1) * 0.6 + (this.lastLight ? 0.4 : 0) + this.sky * 0.45; }
  /** What light is worth here. Every step straight on adds one more. */
  get rate(): number { return this.deep * (1 + this.sky); }
  /** How many times stronger than at the start your guns are. */
  get might(): number { return this.firepower / START; }
  /** Metres a second. It only ever goes up, until you glide home. */
  protected get swift(): number { return this.homeward ? 112 : this.pacing * (this.slow > 0 ? 0.55 : 1); }
  private get pacing(): number { return 78 + 128 * (this.time / DAY) ** 0.85 + (this.lastLight ? 15 : 0); }
  /** Everything ready for a run from this seed, with you still on the pad. */
  board(seed: number): void {
    this.start(seed);
    this.phase = 'ready';
  }
  /** Out of the city, and it is yours. */
  away(): void { if (this.phase === 'ready') this.phase = 'running'; }
  /** Metres a second when you leave the city. */
  get cruise(): number { return this.pacing; }
  protected get calm(): number { return this.slow > 0 ? 0.35 : 1; }
  protected get haste(): number { return (this.realm?.haste?.(this) ?? 1) * (1 + (BATTERY[this.bonus('battery') - 1] ?? 0)) * (this.rush > 0 ? 3 : 1) * (this.hull === 1 && this.bonus('stand') ? 2 : 1) * (this.edge > 0 ? 1.35 : 1); }
  /** A quick flip on the spot. */
  get loopTime(): number { return 0.42; }
  protected get swarm(): number { return (1 + this.heat * 0.42) * (this.lull > 0 ? 0.6 : 1) * (this.lastLight ? 1.4 : 1); }
  protected get crowd(): number { return Math.min(74, 12 + this.swarm * 6); }
  protected get sting(): number { return 62 + this.heat * 8; }
  /** How sturdy they are, counted in what your guns do now. So x2 firepower is exactly twice as strong. */
  private get grit(): number { return ((1 + this.heat * 0.5) * 2.6 ** this.heat) / this.might; }
  private harden(): void {
    const quick = (this.lull > 0 ? 1.4 : 1) / (1 + this.heat * 0.2);
    this.pace = [this.swift, 0];
    this.rhythm = [3.7 * quick, 3.7 * quick];
  }
  add(kind: FoeKind, x: number, y: number, holds = ''): Foe {
    const e = super.add(kind, x, y, holds);
    if (kind === 'titan') e.r = 13;
    // The first titan is there to be beaten.
    e.max = e.hp *= this.grit * (kind === 'titan' && this.stage === 1 ? 0.75 : 1);
    return e;
  }
  /** Your guns grew, so everything alive is that much weaker to you. */
  private strengthen(to: number): void {
    const k = this.firepower / to;
    this.firepower = to;
    for (const e of this.foes) {
      e.hp *= k;
      e.max *= k;
    }
  }
  get done(): number { return clamp(this.s / (this.length * this.titanAt), 0, 1); }
  get need(): number { return 4 + this.level * 3.4; }
  /** Light you bring home: all you saved, and half of what was still on board. Home by sunset, and it's all of it, twice. */
  get haul(): number { return Math.floor(this.homeward && !this.wrecked ? (this.saved + this.carried) * (this.early ? 1 : 2) : this.saved + this.carried / 2); }
  /** One shield left. */
  get last(): boolean { return this.hull === 1 && !this.homeward; }
  get boss(): Foe | undefined { return this.foes.find((e) => e.kind === 'titan'); }
  count(id: WeaponId): number { return this.weapons.find((w) => w.id === id)?.n ?? 0; }
  bonus(id: BonusId | CharmId): number { return this.bonuses.find((b) => b.id === id)?.n ?? 0; }
  gold(id: WeaponId): boolean { return !!this.weapons.find((w) => w.id === id)?.gold; }
  tint(id: WeaponId): number { return this.gold(id) ? GOLD : WEAPONS[id].colour; }
  /** What it is merged with. */
  partner(id: WeaponId): WeaponId | null { return this.links.find((l) => l.from === id)?.to ?? null; }
  /** Places taken. A merged pair takes one. */
  get used(): number { return this.weapons.length - this.links.length / 2; }

  start(seed: number): void {
    this.clear = OPENING;
    this.length = FIRST;
    this.land = this.origin;
    this.time = 0;
    this.deep = 1;
    this.enter(this.land);
    this.measure(FIRST);
    this.opening = true;
    super.start(seed);
    this.opening = false;
  }
  private enter(land: number): void {
    this.realm = this.wild ? realmOf(land) : null;
  }
  protected begin(): void {
    this.hull = this.most;
    this.gun = { damage: this.wears('halberd', 'hull') ? 9.3 : 7, every: 0.12 };
    Object.assign(this, { stage: 1, deep: 1, turns: 0, homeward: false, early: false, gated: false, rescued: [], felled: [], finds: [], cage: null, caged: new Set(), escort: this.with('hollis') ? { ...this.me } : null, escortIn: 1, wrecked: false, lull: 0, firepower: START, carried: 0, saved: 0, parting: null, titans: 0, coming: 0, loot: { cores: 0 }, seams: [], drops: [], streak: 0, surge: 0, surgeRest: 0, breakIn: 0, edge: 0, proved: [], deeds: { magpie: 0, comet: 0, twins: 0, spite: 0, daredevil: 0, stand: 0 }, hitBy: new Set(), ploughed: false, risen: 0, strikes: !this.freed ? strikesFor(this.feats.length) : this.with('dov') ? Math.max(1, strikesFor(this.feats.length)) : 0, found: [], struckOut: new Set(), metres: 0, links: [], whirls: [], weapons: [], bonuses: [], special: null, rush: 0, slow: 0, mend: 0, pickups: [], level: 0, power: 0, ready: 1, rings: [], drones: [], beam: 0, blame: null, highest: 1, over: 0, breath: 0 });
    this.reload = { rockets: 0.4, drones: 0, laser: 0.6, lightning: 0.5, blades: 0, wave: 0 };
    this.harden();
    this.stock();
    this.realm?.lay?.(this);
    this.hang();
  }
  /** The Reliquary's wings: you choose your power before anything else happens. */
  private vowed(): void {
    if (this.special || !this.wears('reliquary', 'wings')) return;
    this.show('Choose your double tap', this.some(this.powers.map((id): Card => ({ sort: 'power', id })), 3));
  }
  private get powers(): PowerId[] { return POWER_IDS.filter((id) => (id !== 'rush' || this.with('pell')) && (id !== 'slow' || this.with('wren'))); }
  /** Puts the prizes out along this stretch. */
  private stock(): void {
    this.pickups = [];
    const rng = new Rng(Math.floor(this.rng.next() * 2 ** 32));
    // The first is dead ahead, so its number starts climbing by itself.
    this.pickups.push(this.prize(0, 'guns', 0, 18, this.stage === 1 ? TOWN_LONG + 60 : this.clear - 60));
    let i = 1;
    for (let s = this.stage === 1 ? TOWN_LONG + 520 : 700; s < this.length - 200; s += rng.range(430, 590) * Math.sqrt(this.pacing / 80), i++) {
      const kind = DEAL[(i - 1) % DEAL.length]!, hole = this.holes.find((h) => h.s > s - 140 && h.s < s + 200 && this.lane(h.x, h.y, h.s) > 3.4);
      // Threading a gap is worth a head start.
      const at = hole ?? this.nook(s, rng, 3.4);
      if (!at) continue;
      const p = this.prize(i, kind, at.x, at.y, at.s);
      if (hole) p.count = 2;
      // Once a stretch, through a gap late on: the big one.
      if (hole && s > this.length * this.titanAt * 0.45 && s < this.length * this.titanAt && !this.pickups.some((o) => o.kind === 'double')) Object.assign(p, { kind: 'double', count: 1 });
      this.pickups.push(p);
      if (hole) s = Math.max(s, hole.s);
    }
    this.seams = [];
    for (let s = this.stage === 1 ? TOWN_LONG + 260 : 420, n = 0; s < this.length * this.titanAt; n++) {
      // Always out by the wall, and never where a stone would hide it or catch you on the way in.
      const side = rng.next() < 0.5 ? -1 : 1, x = side * (this.half(s) - 1), y = rng.range(9, 32);
      if (this.inCave(s) > 0 || this.lane(x - side * 3, y, s, 90, 40) < 1.8) {
        s += 26;
        continue;
      }
      this.seams.push({ id: n, s, x, y, side, left: SEAM.pieces, filled: 0, pop: 0 });
      s += rng.range(200, 380);
    }
  }
  /** The seam your gun is pointing at. */
  get mined(): Seam | null {
    return this.seams.find((m) => m.left > 0 && m.s - this.s > 5 && m.s - this.s < 150 && Math.hypot(m.x - this.x, m.y - this.y) < SEAM.reach) ?? null;
  }
  private dig(m: Seam, damage: number): void {
    m.filled += damage / (STEP_UP * (1 + this.heat * 0.12) * 0.62);
    while (m.filled >= 1 && m.left > 0) {
      m.filled--;
      m.left--;
      m.pop = 1;
      this.carried += this.rate * 2;
      const at = { x: m.x, y: m.y, d: m.s - this.s };
      this.fx('chip', at, m.left ? 1 : 2.4);
      for (let i = 0; i < Math.min(3, this.rate); i++) this.drop('ore', at, -m.side);
    }
  }
  private drop(kind: Drop['kind'], at: Spot, way = 0): void {
    if (this.drops.length > 40) return;
    const core = kind === 'core';
    this.drops.push({ kind, x: at.x, y: at.y, d: at.d, vx: way * this.rng.range(8, 20) + this.rng.range(-4, 4), vy: this.rng.range(core ? 8 : 4, 16), vd: core ? 10 : this.rng.range(-8, 14), age: 0, wait: core ? 0.9 : 0.3 });
  }
  /** Seams give when anything of yours hits them, and what comes loose finds its own way to you. */
  private mine(dt: number): void {
    for (const m of this.seams) {
      const d = m.s - this.s;
      if (m.left <= 0 || d < 0 || d > 180) continue;
      m.pop = Math.max(0, m.pop - dt * 5);
      for (const b of this.shots) if (b.life > 0 && b.d >= d && b.d - b.vd * dt < d + this.speed * dt && Math.hypot(b.x - m.x, b.y - m.y) < SEAM.reach) {
        b.life = 0;
        this.dig(m, b.damage);
      }
    }
    this.seams = this.seams.filter((m) => m.s > this.s - 30);
    for (const o of this.drops) {
      o.age += dt;
      const pull = Math.max(0, o.age - o.wait);
      if (!pull) {
        o.x += o.vx * dt;
        o.y += o.vy * dt;
        // Until it comes to you, it stays where it was won.
        o.d = Math.max(9, o.d + (o.vd - this.speed * 0.55) * dt);
        continue;
      }
      const k = approach(dt, Math.max(0.035, 0.34 - pull * 0.4));
      o.x += (this.x - o.x) * k;
      o.y += (this.y - o.y) * k;
      o.d += (0 - o.d) * k;
      if (Math.hypot(o.x - this.x, o.y - this.y, o.d) < 2.2 || pull > 1.4) {
        o.age = Infinity;
        this.fx(o.kind === 'core' ? 'relic' : 'gem', this.me, 1, o.kind === 'core' ? 0xffb45a : 0x8ff0e4);
      }
    }
    this.drops = this.drops.filter((o) => o.age < Infinity);
  }
  /** A run of kills sets your guns alight: they break stone, and one shield mends. */
  private blaze(dt: number): void {
    this.surge = Math.max(0, this.surge - dt);
    this.surgeRest = Math.max(0, this.surgeRest - dt);
    this.streak = Math.max(0, this.streak - dt * 0.06);
    if (this.surge <= 0) return;
    if ((this.breakIn -= dt) > 0) return;
    this.breakIn = 0.07;
    let next: Block | null = null;
    for (const b of this.blocks) {
      const away = b.s0 - this.s;
      if (away < 6 || away > 120 || (next && b.s0 > next.s0) || this.smashed.has(b.id) || b.cleared || !THINGS[b.kind ?? 'rock'].breaks) continue;
      if (gapTo(b, this.x, this.y, (b.s0 + b.s1) / 2) < 7) next = b;
    }
    if (!next) return;
    this.smashed.add(next.id);
    this.fx('crumble', { x: clamp(this.x, next.x0, next.x1), y: clamp(this.y, next.y0, next.y1), d: next.s0 - this.s }, 8);
  }
  private stoke(by: number): void {
    if (this.surge > 0 || this.surgeRest > 0 || this.homeward || !this.with('brask')) return;
    this.streak += by / (6.5 * this.swarm * (this.wears('halberd', 'engine') ? 0.67 : 1));
    if (this.streak < 1) return;
    this.streak = 0;
    this.surge = SURGE * (this.whole === 'halberd' ? 2 : 1);
    this.surgeRest = this.surge + 22;
    this.fx('surge', this.me, 1, 0xffa63a);
    if (this.hull < this.most) {
      this.hull++;
      this.fx('mend', this.me, 1, PICKUPS.shield.colour);
    }
  }
  private prize(id: number, kind: PickupKind, x: number, y: number, s: number): Pickup { return { id, kind, x, y, s, count: kind !== 'double' && this.bonus('twins') ? 2 : 1, filled: 0, pop: 0, gone: false }; }

  protected spawn(wave: number): void {
    if (this.parting || this.homeward || (this.stage === 1 && this.s < TOWN_LONG - 160)) return;
    const n = (k: number): number => Math.max(1, Math.round(k * this.swarm)), { likes } = LANDS[this.land]!;
    // The land you are in sends extra of what lives there.
    if (this.realm?.spawn?.(this, wave)) return;
    if (likes && wave % 3 === 2) this.flock(likes, n(likes === 'mite' ? 4 : 1.2));
    if (wave % 4 === 0) this.flock('mite', n(5));
    else if (wave % 4 === 1) this.flock('gunner', n(1.2));
    else if (wave % 4 === 2) this.flock('ram', n(1.2));
    else {
      this.flock('mite', n(4));
      this.flock(wave % 8 === 3 ? 'gunner' : 'ram', n(0.9));
    }
  }

  // ---- The one idea ----

  /** The prize your gun is pointing at. */
  get lined(): Pickup | null {
    let best: Pickup | null = null;
    for (const p of this.pickups) {
      const d = p.s - this.s;
      if (p.gone || p.count >= this.limit || d < 5 || d > 175 || Math.hypot(p.x - this.x, p.y - this.y) > CATCH) continue;
      if (!best || p.s < best.s) best = p;
    }
    return best;
  }
  /** Something your gun would hit right now, if you hold this line. */
  get onTarget(): Foe | null {
    let best: Foe | null = null;
    for (const e of this.foes) if (e.hp > 0 && e.d > 4 && e.d < 130 && (!best || e.d < best.d) && Math.hypot(e.x - this.x, e.y - this.y) < e.r + 0.9 + KIND) best = e;
    return best;
  }
  /** Barrels on your own gun. You see your firepower grow. */
  get barrels(): number { return Math.min(7, 1 + Math.floor(Math.log2(this.might) / 1.6)); }
  /** Straight ahead, always. Only the Seeker bonus bends it. */
  protected fire(): boolean {
    const p = this.lined, n = this.barrels, curve = SEEKER[this.bonus('seeker') - 1], pierce = LENS[this.bonus('lens') - 1] ?? 0;
    if (this.shots.length > 160 || (!p && !this.mined && this.surge <= 0 && !this.foes.some((e) => e.d < 150))) return false;
    for (let i = 0; i < n; i++) this.shots.push({
      x: this.x + (i - (n - 1) / 2) * 0.8, y: this.y, d: 2, vx: 0, vy: 0, vd: 270, damage: this.gun.damage / n, life: 0.62, colour: this.surge > 0 ? 0xffa63a : p ? PICKUPS[p.kind].colour : 0xffe6b0,
      hit: [], homing: !!curve && !p, ...curve, pierce, wide: KIND,
    });
    if (this.wears('halberd', 'wings')) for (const side of [-1, 1]) this.shots.push({ x: this.x + side * 5, y: this.y, d: 1, vx: 0, vy: 0, vd: 270, damage: this.gun.damage * 0.4, life: 0.6, colour: 0xff9a6a, hit: [], homing: false, pierce, wide: KIND });
    return true;
  }
  /** What one step of a firepower prize adds. It grows with the clock, so falling behind never locks you out. */
  get notch(): number {
    const raw = 10 * 1.75 ** (this.time / 75), size = 10 ** Math.floor(Math.log10(raw));
    return Math.round((raw / size) * 2) * (size / 2);
  }
  /** Exactly what you get. No small print. */
  worth(p: Pickup): string {
    if (p.kind === 'double') return `x${p.count >= MOST ? 3 : 2}`;
    if (p.kind === 'guns') return `+${short(p.count * this.notch)}`;
    if (p.kind === 'light') return `+${short(p.count * 6 * this.rate)}`;
    return p.count >= 4 ? '+2' : '+1';
  }
  private feed(p: Pickup, damage: number): void {
    if (p.count >= this.limit) return;
    p.filled += damage / (STEP_UP * (1 + this.heat * 0.12) * (0.7 + p.count * 0.2));
    if (p.filled < 1) return;
    p.filled = 0;
    p.count++;
    p.pop = 1;
    this.fx('count', { x: p.x, y: p.y, d: p.s - this.s }, p.count, PICKUPS[p.kind].colour);
  }
  private prizes(dt: number): void {
    // Down to your last shield, the next prize you haven't seen yet is a shield.
    const next = this.hull === 1 && !this.pickups.some((p) => !p.gone && p.kind === 'shield' && p.s < this.s + 1300) && this.pickups.find((p) => p.s > this.s + 230);
    if (next) next.kind = 'shield';
    for (const p of this.pickups) {
      const d = p.s - this.s;
      if (p.gone || d > 220) continue;
      p.pop = Math.max(0, p.pop - dt * 4);
      // Any shot that passes through it counts, whatever fired it.
      for (const b of this.shots) if (b.life > 0 && b.d >= d && b.d - b.vd * dt < d + this.speed * dt && Math.hypot(b.x - p.x, b.y - p.y) < CATCH) {
        b.life = 0;
        this.feed(p, b.damage);
      }
      const pull = MAGNET[this.bonus('magnet') - 1], off = Math.hypot(p.x - this.x, p.y - this.y);
      if (pull && d > 0 && d < 70 && off < pull.reach) {
        const k = approach(dt, pull.slow) * (1 - (off / pull.reach) ** 2);
        p.x += (this.x - p.x) * k;
        p.y += (this.y - p.y) * k;
      }
      if (Math.abs(d) < 3 && off < 4.8) this.take(p);
      if (d < -12) p.gone = true;
    }
  }
  private take(p: Pickup): void {
    p.gone = true;
    const n = p.count;
    this.highest = Math.max(this.highest, n);
    if (n >= MOST) this.deed('twins');
    this.fx('grab', this.me, n, PICKUPS[p.kind].colour);
    if (p.kind === 'guns') this.strengthen(this.firepower + n * this.notch);
    else if (p.kind === 'double') this.strengthen(this.firepower * (n >= MOST ? 3 : 2));
    else if (p.kind === 'light') this.carried += n * 6 * this.rate;
    else this.hull = Math.min(this.most, this.hull + (n >= 4 ? 2 : 1));
  }
  /** What you kill pays you straight away. Nothing is left lying about. */
  protected killed(e: Foe): void {
    if (e.kind === 'jailer' && e.holds) return this.open(e);
    this.power += e.kind === 'mite' ? 0.8 : 2;
    this.deed('magpie');
    this.stoke(e.kind === 'mite' ? 0.6 : e.kind === 'titan' ? 6 : 1);
    if (this.bonus('magpie') && this.deeds.magpie % 150 === 0 && this.hull < this.most) {
      this.hull++;
      this.fx('mend', this.me, 1, PICKUPS.shield.colour);
    }
    this.carried += (e.kind === 'titan' ? 30 : e.kind === 'mite' ? 0.15 : 0.4) * this.rate;
    const burst = POWDER[this.bonus('powder') - 1];
    if (burst && e.kind !== 'titan') this.blast(e, burst.wide, burst.damage, {}, e);
    if (e.kind !== 'titan') return;
    this.titans++;
    if (this.due && !this.felled.includes(this.land)) this.felled.push(this.land);
    this.escort = null;
    this.loot.cores++;
    this.drop('core', e);
    if (this.hull === 1) this.deed('stand');
    if (!this.foes.some((o) => o !== e && o.kind === 'titan' && o.hp > 0)) this.over = HAUL;
  }
  /** Whoever was inside is safe from this moment, whatever happens to you. */
  private open(e: Foe): void {
    if (e.holds === 'beacon' || e.holds === 'pylon') this.finds.push(e.holds);
    else this.rescued.push(e.holds as FolkId);
    this.fx('mend', this.me, 1, 0xffdf9a);
    this.drop('ore', e);
  }
  /** Decides whether a cage waits in this stretch, and where. It always comes long before the titan. */
  private hang(): void {
    this.cage = null;
    const { lead } = this, who = this.cages[this.land], s = this.stage === 1 ? this.rng.range(1500, 2500) : this.rng.range(700, 1500);
    const find = lead && lead.kind !== 'gateway' && lead.land === this.land && !this.caged.has(lead.kind) && this.rng.next() < lead.odds ? lead.kind : null, holds = find ?? who;
    if (!holds || this.caged.has(holds) || (!find && this.rescued.length >= this.comes)) return;
    this.cage = { s, holds };
  }
  private carry(): void {
    if (this.cage && this.s > this.cage.s && this.coming === 0 && !this.boss && this.inCave(this.s + 200) === 0) {
      const { holds } = this.cage, at = this.s + 58, e = this.add('jailer', this.rng.range(-9, 9), clamp(this.rng.range(17, 24), this.floor(at) + 7, this.roof(at) - 7), holds);
      // About a second of your own guns, whenever you meet it.
      e.hp = e.max = 62 * clamp(this.heat * 0.5 + 1, 1, 4) / Math.sqrt(this.might);
      e.r = 4.6;
      e.od = 58;
      this.caged.add(holds);
      this.cage = null;
      this.fx('cage', e, 1);
    }
    for (const e of this.foes) if (e.kind === 'jailer' && e.holds && e.age > CAGED) Object.assign(e, { od: 320, oy: 44 });
    if (this.foes.some((e) => e.kind === 'jailer' && e.d > 230 && e.age > CAGED)) this.foes = this.foes.filter((e) => e.kind !== 'jailer' || e.d <= 230);
  }
  /** Hollis, keeping up. */
  private follow(dt: number): void {
    const o = this.escort;
    if (!o) return;
    const k = approach(dt, 0.22), side = this.x > 8 ? -1 : 1;
    o.x += (this.x + side * 9 - o.x) * k;
    o.y += (this.y + 2.5 + Math.sin(this.time * 1.7) - o.y) * k;
    o.d += (5 - o.d) * k;
    if ((this.escortIn -= dt) > 0) return;
    this.escortIn = 0.34;
    this.shoot(o, 6, {}, 0xffd9a0, false, 0, 'escort');
  }
  /** Deep in, they come in pairs. */
  protected arrive(): void {
    this.coming = 0.001;
    // Everything small gets out of its way.
    for (const e of this.foes) if (e.kind !== 'jailer') Object.assign(e, { mode: 'charge', vx: Math.sign(e.x || 1) * 45, vy: 70, vd: 40, timer: 9 });
    this.bullets = [];
    if (this.theirs) return this.realm!.boss!.arrive(this);
    for (const side of this.heat < 3 ? [0] : [-1, 1]) {
      const e = this.add('titan', side * 13, 26);
      Object.assign(e, { timer: DRUMS.at(-1)! + 1.2 });
      this.climb(e, 0);
    }
  }
  /** It comes up behind the cliff, over the top, and down into your way. `t` runs from 0 to 1. */
  private climb(e: Foe, t: number): void {
    const side = Math.sign(e.ox) || (e.id % 2 ? 1 : -1), far = this.half(this.s + 200) + 34, up = clamp(t / 0.42, 0, 1), over = clamp((t - 0.56) / 0.44, 0, 1), k = over * over * (3 - 2 * over);
    e.x = side * far * (1 - k) + e.ox * k;
    // Hand over hand: it rises in heaves, and stops at the top to look at you.
    e.y = (-24 + 98 * (up - Math.sin(up * Math.PI * 4) / 26)) * (1 - k) + e.oy * k + Math.sin(k * Math.PI) * 12;
    e.d = 250 - 60 * up - 110 * k;
    e.vx = e.vy = e.vd = 0;
  }
  /** Without chargers, something that shoots comes instead. */
  flock(kind: FoeKind, n: number, holds = ''): void { super.flock(kind === 'ram' && !this.rams ? 'gunner' : kind, n, holds); }
  /** The worlds you can turn off to. */
  get lands(): readonly number[] { return this.opened ?? [0, DROWNED, STORM]; }
  /** The titan is gone, so the ways part. The stones make room, and nothing attacks. */
  private part(beaten: boolean): void {
    const s = this.s + PARTING, lands = this.lands.filter((i) => i !== this.land), first = Math.floor(this.rng.next() * lands.length);
    const x = Math.max(21, this.half(s) * 0.78), y = 20, side = this.rng.next() < 0.5 ? -1 : 1;
    // One way off for each other land you have opened, and never more than two.
    this.parting = { s, ways: Array.from({ length: Math.min(2, lands.length) }, (_, i) => ({ x: x * (i ? -side : side), y, land: lands[(first + i) % lands.length]! })) };
    const { lead } = this;
    if (lead?.kind === 'gateway' && !lands.includes(lead.land) && lead.land !== this.land && !this.caged.has('gateway') && this.rng.next() < lead.odds) {
      this.caged.add('gateway');
      this.parting.ways[1] = { x: -(this.parting.ways[0]?.x ?? x), y, land: lead.land };
      if (!this.parting.ways[0]) this.parting.ways.shift();
    }
    if (this.with('sabela')) this.parting.ways.push({ x: 0, y: 41, land: 0, home: true });
    for (const b of this.blocks) if (b.s1 > this.s + 60) {
      this.smashed.add(b.id);
      b.cleared = true;
    }
    for (const p of this.pickups) if (p.s > this.s) p.gone = true;
    for (const e of this.foes) this.fx('boom', e, e.r);
    this.foes = [];
    this.bullets = [];
    this.over = 0;
    if (!beaten) return;
    this.hull = Math.min(this.most, this.hull + 1);
    this.deal('From the titan');
  }
  /** Straight on, unless you flew through one of the turns. */
  private onto(way: Turn | null): void {
    if (way?.home) {
      this.early = true;
      return this.goHome();
    }
    if (way && this.lead?.kind === 'gateway' && way.land === this.lead.land) this.gated = true;
    this.stage++;
    if (way) {
      this.saved += Math.floor(this.carried);
      this.say(`${short(this.carried)} light saved`, true);
      this.carried = 0;
      this.deep = 1;
      this.turns++;
      this.land = way.land;
      this.enter(way.land);
      this.lull = 16;
    } else {
      this.deep++;
    }
    this.ploughed = false;
    this.surge = 0;
    this.parting = null;
    this.rings = [];
    this.whirls = [];
    this.s = 0;
    this.clear = 300;
    this.measure(Math.round(10400 * Math.sqrt(this.pacing / 100)));
    this.harden();
    this.onward();
    this.stock();
    this.realm?.lay?.(this);
    this.safe = 2.5;
    this.hang();
    this.effects.push({ kind: 'stage', ...this.me, size: this.stage });
    if (way && this.with('juno')) this.deal('Through the gate');
  }

  /** Sunset. Whatever is chasing you gives up, and the road leads home. */
  private goHome(): void {
    this.homeward = true;
    this.parting = null;
    this.over = 0;
    this.homestretch(HOMEWARD);
    this.safe = 99;
    this.effects.push({ kind: 'stage', ...this.me, size: 9 });
    this.say(this.early ? 'Homeward' : 'Sunset', true);
  }

  /** The last of the canyon, the city at the end of it, and nothing in the way. The pad is at 0. */
  private homestretch(s: number): void {
    Object.assign(this, { land: 0, realm: null, rings: [], whirls: [], drones: [], escort: null, cage: null, beam: 0, surge: 0, coming: 0, special: null, parting: null, blame: null });
    this.clear = this.length = 0;
    this.onward();
    this.s = s;
    this.blocks = [];
    this.holes = [];
    this.caves = [];
    this.pickups = [];
    this.seams = [];
    this.drops = [];
  }
  /** After a fall: out of the cloud, smoking, with home in sight. Whoever owns the game flies you in from here. */
  limp(): void {
    this.homeward = this.wrecked = true;
    this.phase = 'ready';
    this.homestretch(LIMP.s);
    Object.assign(this, { x: 0, y: LIMP.y, vx: 0, vy: 0, speed: 96, hull: 1 });
  }

  // ---- Cards ----

  private levelUp(): void {
    this.power -= this.need;
    this.breath = BREATH;
    this.level++;
    // The second card of a run gives your double tap something to do.
    if (this.level === 2 && !this.special) return this.show('Choose your double tap', this.some(this.powers.map((id): Card => ({ sort: 'power', id })), 3));
    this.deal('Choose an upgrade');
  }
  /** Which cards are in the deck at all. Some weapons, and the bonus that makes them evolve, come with a person. */
  private inDeck(id: WeaponId | BonusId): boolean {
    const by: Partial<Record<WeaponId | BonusId, FolkId>> = { blades: 'seven', magnet: 'seven', wave: 'mirele', plating: 'mirele', lightning: 'teo', battery: 'teo' }, who = by[id];
    return !who || this.with(who);
  }
  private some<T>(from: T[], n: number): T[] {
    const left = [...from], out: T[] = [];
    while (left.length && out.length < n) out.push(...left.splice(Math.floor(this.rng.next() * left.length), 1));
    return out;
  }
  /** Weapons that could fuse now: both at the top, and neither fused yet. */
  get mergeable(): [WeaponId, WeaponId][] {
    const grown = this.weapons.filter((w) => w.n >= TOP && !this.partner(w.id)), out: [WeaponId, WeaponId][] = [];
    grown.forEach((a, i) => grown.slice(i + 1).forEach((b) => out.push([a.id, b.id])));
    return out;
  }
  /** Weapons that could evolve now: at the top, with their bonus at the top too. Fusing is final, so never after that. */
  get golden(): WeaponId[] { return this.weapons.filter((w) => !w.gold && w.n >= TOP && !this.partner(w.id) && this.bonus(WEAPONS[w.id].bonus) >= TOP).map((w) => w.id); }
  /** Whether you have ever made this. A weapon's name stands for its evolution. */
  knows(what: string): boolean { return this.known.includes(what) || this.found.includes(what); }
  /** Every ordinary card that would do something for you now. A full ship is never offered more than it can hold. */
  get deck(): Card[] {
    const room = this.used < this.slots, space = this.bonuses.length < BONUS_SLOTS;
    return [
      ...IDS.filter((id) => (this.count(id) ? this.count(id) < TOP : room && this.inDeck(id))).map((id): Card => ({ sort: 'weapon', id })),
      ...BONUS_IDS.filter((id) => (this.bonus(id) ? this.bonus(id) < TOP : space && this.inDeck(id))).map((id): Card => ({ sort: 'bonus', id })),
      ...(space ? CHARM_IDS.filter((id) => !this.bonus(id) && (this.feats.includes(id) || this.proved.includes(id))).map((id): Card => ({ sort: 'charm', id })) : []),
      ...(this.special && this.special.n < TOP ? [{ sort: 'power', id: this.special.id } as Card] : []),
    ].filter((c) => !this.struckOut.has(c.id));
  }
  /** Deals a hand. What can evolve or fuse always shows, and one card always builds on what you have. */
  private deal(title: string): void {
    const hand: Card[] = this.golden.slice(0, 2).map((id) => ({ sort: 'gold', id })), { deck } = this;
    let size = 3;
    hand.push(...this.some(this.mergeable, Math.max(1, 2 - hand.length)).map(([a, b]): Card => ({ sort: 'merge', id: a, with: b })));
    const take = (from: Card[]): void => {
      const left = from.filter((c) => !hand.some((h) => h.sort === c.sort && h.id === c.id));
      if (hand.length < size && left.length) hand.push(left[Math.floor(this.rng.next() * left.length)]!);
    };
    const mine = (c: Card): boolean => (c.sort === 'weapon' ? this.count(c.id) > 0 : c.sort === 'bonus' && this.bonus(c.id) > 0);
    // The very first hand is all weapons, so the first minute already looks different.
    if (!this.weapons.length) while (hand.length < size && deck.some((c) => c.sort === 'weapon' && !hand.some((h) => h.id === c.id))) take(deck.filter((c) => c.sort === 'weapon'));
    take(deck.filter(mine));
    // Then one of each kind, if there is any.
    take(deck.filter((c) => c.sort === 'weapon'));
    take(deck.filter((c) => c.sort === 'bonus'));
    for (let i = hand.length; i < size; i++) take(deck);
    for (const id of ['guns', 'shield'] as const) if (hand.length < size && (id === 'guns' || this.hull < this.most)) hand.push({ sort: 'extra', id });
    // Cass deals one more, and won't say what it is.
    size = hand.length + 1;
    if (this.with('cass')) take(deck);
    this.show(title, hand, this.with('cass') && hand.length === size ? hand.at(-1)! : null);
  }
  private show(title: string, hand: Card[], hidden: Card | null = null): void {
    // Nothing to choose between is no reason to stop.
    if (hand.length < 2) return void (hand[0] && this.gain(hand[0]));
    this.dealt = { title, hand, hidden };
    this.ask({ title, note: '', style: 'cards', options: hand.map((c) => (c === hidden ? { name: 'Face down', text: 'Anything at all', colour: 0xd8b26a, icon: 'hidden', sort: 'Cass' } : this.face(c))), pick: (i) => this.gain(hand[i]!) });
  }
  /** How a card looks. */
  /** Only cards you don't have yet, and only if something can take its place. */
  canStrike(i: number): boolean {
    const c = this.dealt.hand[i];
    if (c && c === this.dealt.hidden) return false;
    return this.phase === 'choosing' && this.strikes > 0 && !!c && ((c.sort === 'weapon' && !this.count(c.id)) || ((c.sort === 'bonus' || c.sort === 'charm') && !this.bonus(c.id))) && this.spare.length > 0;
  }
  private get spare(): Card[] { return this.deck.filter((c) => !this.dealt.hand.some((h) => h.sort === c.sort && h.id === c.id)); }
  /** Takes a card out of the deck for the rest of the run, and deals another in its place. */
  strikeOut(i: number): boolean {
    if (!this.canStrike(i)) return false;
    const { title, hand, hidden } = this.dealt, next = [...hand], left = this.spare;
    this.strikes--;
    this.struckOut.add(hand[i]!.id);
    next[i] = left[Math.floor(this.rng.next() * left.length)]!;
    this.show(title, next, hidden);
    return true;
  }
  face(c: Card): Option {
    if (c.sort === 'charm') return { ...CHARMS[c.id], icon: c.id, sort: 'Rare', tag: '' };
    // It says what this very level gives you, and nothing else.
    const levels = (o: { name: string; adds: readonly [string, string, string]; colour: number }, n: number): Pick<Option, 'name' | 'text' | 'colour' | 'tag'> => ({ name: o.name, text: o.adds[n]!, colour: o.colour, tag: `${n + 1}` });
    if (c.sort === 'gold') {
      const w = WEAPONS[c.id], { bonus } = w, known = this.knows(c.id);
      return { name: known ? w.gold : 'Unknown', text: known ? `${w.goldText}. Hits twice as hard` : `${w.name} and ${BONUSES[bonus].name} are both full. Something new comes of it`, colour: GOLD, icon: c.id, sort: 'Evolve', gold: known, pair: { id: bonus, has: true } };
    }
    if (c.sort === 'merge') {
      const known = this.knows(pairKey(c.id, c.with));
      return { name: known ? mergeName(c.id, c.with) : 'Unknown', text: known ? `${mergeText(c.id, c.with)}. Final, and frees a slot` : `${WEAPONS[c.id].name} and ${WEAPONS[c.with].name} become one. Final, and frees a slot`, colour: 0xffffff, icon: c.id, sort: 'Fuse', pair: { id: c.with, has: true } };
    }
    if (c.sort === 'extra') return c.id === 'guns' ? { name: 'Firepower', text: `Adds ${short(this.notch * 4)} to your guns`, colour: PICKUPS.guns.colour, icon: 'guns', sort: 'Extra' } : { name: 'Repair', text: 'Mends one shield', colour: PICKUPS.shield.colour, icon: 'shield', sort: 'Extra' };
    if (c.sort === 'power') return { ...levels(POWERS[c.id], this.special?.n ?? 0), icon: c.id, sort: 'Double tap' };
    if (c.sort === 'bonus') {
      // Which weapon it belongs to is yours to find out.
      const for_ = IDS.find((id) => WEAPONS[id].bonus === c.id)!;
      return { ...levels(BONUSES[c.id], this.bonus(c.id)), icon: c.id, sort: 'Passive', ...(this.knows(for_) ? { pair: { id: for_, has: this.count(for_) > 0 } } : {}) };
    }
    const { bonus } = WEAPONS[c.id];
    return { ...levels(WEAPONS[c.id], this.count(c.id)), icon: c.id, sort: 'Weapon', ...(this.knows(c.id) ? { pair: { id: bonus, has: this.bonus(bonus) > 0 } } : {}) };
  }
  /** Something named hit something. Anything linked to it goes off there. */
  protected landed(by: string, e: Spot): void {
    if (by === 'rockets' && this.gold('rockets')) for (let i = 0; i < 2; i++) this.shoot({ x: e.x, y: e.y, d: e.d }, 9, { bomb: true }, GOLD, true, 30, 'spark');
    for (const l of this.links) {
      if (l.from !== by || l.rest > 0) continue;
      l.rest = LINK_REST * (this.with('marlow') ? 0.5 : 1);
      this.setOff(l.to, { x: e.x, y: e.y, d: e.d });
    }
  }
  private setOff(id: WeaponId, at: Spot): void {
    const n = this.shown(id), { colour } = WEAPONS[id];
    const close = (r: number): Foe[] => this.foes.filter((e) => e.hp > 0 && Math.hypot(e.x - at.x, e.y - at.y, e.d - at.d) < r + e.r);
    if (id === 'rockets') for (let i = 0; i <= n; i++) this.shoot(at, 13, { bomb: true }, colour, true, 26, id);
    else if (id === 'drones') {
      // A star of shots, one for each enemy near it.
      for (const e of close(60).slice(0, 2 + n)) {
        const away = Math.hypot(e.x - at.x, e.y - at.y, e.d - at.d) || 1, v = 200;
        this.shots.push({ ...at, vx: ((e.x - at.x) / away) * v, vy: ((e.y - at.y) / away) * v, vd: ((e.d - at.d) / away) * v || v, damage: 9, life: 0.4, colour, hit: [], homing: false, by: id });
      }
    } else if (id === 'laser') {
      this.effects.push({ kind: 'beam', ...at, size: n, colour, to: { ...at, d: at.d + 90 } });
      for (const e of this.foes) if (e.d > at.d - 4 && e.d < at.d + 90 && Math.hypot(e.x - at.x, e.y - at.y) < e.r + 2 + n * 0.5) this.hurtFoe(e, 12 + 8 * n, id);
    } else if (id === 'lightning') this.jump(at, 1 + n);
    else if (id === 'blades') {
      if (this.whirls.length < 8) this.whirls.push({ ...at, left: 0.8 + n * 0.25 });
    } else {
      this.effects.push({ kind: 'burst', ...at, size: 7 + n * 1.5, colour });
      for (const e of close(7 + n * 1.5)) this.hurtFoe(e, 14 + 6 * n, id);
      for (const b of this.bullets) if (Math.hypot(b.x - at.x, b.y - at.y, b.d - at.d) < 8 + n * 1.5) b.life = 0;
    }
  }
  private hurtFoe(e: Foe, damage: number, by: WeaponId): void {
    this.strike(e, damage);
    this.landed(by, e);
  }
  /** Lightning from a place, through `n` enemies. */
  private jump(start: Spot, n: number): void {
    let from = start;
    const done: number[] = [];
    for (let i = 0; i < n; i++) {
      const far = (e: Foe): number => Math.hypot(e.x - from.x, e.y - from.y, e.d - from.d);
      const to = this.foes.filter((e) => e.hp > 0 && e.d > 4 && e.d < 105 && !done.includes(e.id)).sort((a, b) => far(a) - far(b))[0];
      if (!to || (i > 0 && far(to) > 34)) break;
      this.effects.push({ kind: 'arc', ...from, size: 1.4, to: { x: to.x, y: to.y, d: to.d } });
      done.push(to.id);
      from = { x: to.x, y: to.y, d: to.d };
      this.hurtFoe(to, 17 * this.heft('lightning'), 'lightning');
    }
  }

  /** How many of a weapon you have, and how hard each one hits. */
  shown(id: WeaponId): number { return COPIES[id][this.count(id) - 1] ?? 0; }
  private heft(id: WeaponId): number { return this.gold(id) ? EVOLVED : 1; }
  private find(what: string): void { if (!this.knows(what)) this.found.push(what); }

  private gain(c: Card): void {
    let colour = 0xffffff, big = 1;
    if (c.sort === 'weapon') {
      const own = this.weapons.find((w) => w.id === c.id);
      if (own) own.n++;
      else if (this.used < this.slots) this.weapons.push({ id: c.id, n: 1 });
      colour = this.tint(c.id);
    } else if (c.sort === 'bonus') {
      const own = this.bonuses.find((b) => b.id === c.id);
      if (own) own.n++;
      else if (this.bonuses.length < BONUS_SLOTS) this.bonuses.push({ id: c.id, n: 1 });
      ({ colour } = BONUSES[c.id]);
    } else if (c.sort === 'charm') {
      if (this.bonuses.length < BONUS_SLOTS) this.bonuses.push({ id: c.id, n: 1 });
      if (c.id === 'twins') for (const p of this.pickups) if (p.kind !== 'double') p.count = Math.max(2, p.count);
      ({ colour } = CHARMS[c.id]);
      big = 4;
    } else if (c.sort === 'power') {
      if (this.special) this.special.n++;
      else {
        this.special = { id: c.id, n: 1 };
      }
      this.ready = 1;
      ({ colour } = POWERS[c.id]);
    } else if (c.sort === 'gold') {
      this.weapons.find((w) => w.id === c.id)!.gold = true;
      this.find(c.id);
      this.say(WEAPONS[c.id].gold, true);
      [colour, big] = [GOLD, 4];
    } else if (c.sort === 'merge') {
      this.links.push({ from: c.id, to: c.with, rest: 0 }, { from: c.with, to: c.id, rest: 0 });
      this.find(pairKey(c.id, c.with));
      this.say(mergeName(c.id, c.with), true);
      big = 4;
    } else if (c.id === 'guns') this.strengthen(this.firepower + this.notch * 4);
    else this.hull = Math.min(this.most, this.hull + 1);
    this.fx('join', this.me, big, colour);
  }

  // ---- You ----

  hurt(by: string, from: Spot): void {
    if (this.safe > 0 || this.phase !== 'running') return;
    if (this.wears('bastion', 'wings') && !this.ploughed && STONES.has(by)) {
      this.ploughed = true;
      this.safe = 1;
      return this.fx('mend', this.me, 1, 0xffc890);
    }
    super.hurt(by, from);
  }
  protected struck(by: string, from: Spot): void {
    this.hull--;
    this.hitBy.add(by);
    if (this.hitBy.size > this.deeds.spite) this.deed('spite');
    if (this.bonus('spite')) this.sweep(70, CHARMS.spite.colour);
    // Once for a full bastion, once for Bram.
    if (this.hull <= 0 && this.risen < (this.whole === 'bastion' ? 1 : 0) + (this.with('bram') ? 1 : 0)) {
      this.risen++;
      this.hull = 1;
      this.sweep(90, 0xff5a6e);
    }
    this.mend = 0;
    // Long enough to get clear, so one mistake never costs two shields.
    this.safe = this.wears('bastion', 'engine') ? 3.8 : 1.9;
    this.blame = { x: clamp(from.x, this.x - 4, this.x + 4), y: clamp(from.y, this.y - 4, this.y + 4), d: 0, by, left: 1.4 };
    if (this.hull <= 0) this.die();
  }
  protected doubled(): boolean {
    const { special } = this;
    if (!special || this.ready < 1 || this.homeward) return false;
    this.ready = 0;
    const { id, n } = special, { colour } = POWERS[id], twice = this.whole === 'reliquary' ? 2 : 1;
    this.fx('power', this.me, n, colour);
    if (this.wears('reliquary', 'engine')) this.bullets = [];
    if (id === 'ram') {
      this.boost = RAM[n - 1]! * twice;
      this.safe = Math.max(this.safe, this.boost + 0.2);
    } else if (id === 'nova') {
      this.sweep(NOVA[n - 1]! * twice, colour);
    } else if (id === 'rush') this.rush = RUSH[n - 1]! * twice;
    else this.slow = SLOW[n - 1]! * twice;
    return true;
  }
  /** Clears every shot and hits everything in sight. */
  private sweep(damage: number, colour: number): void {
    this.bullets = [];
    this.effects.push({ kind: 'burst', ...this.me, d: 26, size: 24, colour }, { kind: 'burst', ...this.me, d: 60, size: 34, colour });
    for (const e of this.foes) if (e.d < 135) this.strike(e, damage);
  }
  /** One more step towards keeping a vow. It counts from this moment on. */
  private deed(id: CharmId): void {
    if (!this.with('aune')) return;
    const f = VOWS.find((o) => o.id === id)!;
    if (++this.deeds[id] !== f.need || this.feats.includes(id)) return;
    this.proved.push(id);
  }
  protected trick(kind: string): void {
    this.realm?.trick?.(this, kind);
    if (kind === 'near') {
      this.deed('daredevil');
      if (this.wears('kestrel', 'hull')) this.edge = 2;
      if (this.bonus('daredevil')) this.ready = Math.min(1, this.ready + 0.12);
    }
    if (kind === 'roll') {
      this.deed('comet');
      if (this.bonus('comet')) this.blast({ ...this.me, d: 42 }, 13, 60);
      if (this.whole === 'kestrel' && this.slow <= 0) this.slow = 0.6;
      if (this.wears('kestrel', 'wings')) {
        const by = (o: Spot): boolean => o.d > -3 && o.d < 36 && Math.abs(o.x - this.x) < 17 && Math.abs(o.y - this.y) < 9;
        for (const e of this.foes) if (by(e)) this.strike(e, 45);
        for (const b of this.bullets) if (by(b)) b.life = 0;
        this.effects.push({ kind: 'burst', ...this.me, d: 8, size: 9, colour: 0xffc890 });
      }
    }
    if (kind !== 'roll' && kind !== 'loop') return;
    for (let i = 0; i < this.shown('wave'); i++) this.ripple(i * 0.13);
  }

  private ripple(wait: number): void { this.rings.push({ ...this.me, d: 3, wait, hit: [], wide: this.gold('wave') ? 22 : 15 }); }
  /** Armour that mends, if you go a while without a scratch. */
  get mending(): number { return PLATING[this.bonus('plating') - 1] ?? Infinity; }

  protected tick(dt: number): void {
    this.lull = Math.max(0, this.lull - dt);
    if (this.homeward) {
      if (this.s >= NEAR) this.phase = 'won';
      return;
    }
    const before = this.time - dt;
    if (this.time >= DAY) return this.goHome();
    if (before < LAST_LIGHT && this.time >= LAST_LIGHT) {
      this.say('Last light', true);
      this.effects.push({ kind: 'titan', ...this.me, d: 60, size: 1 });
    }
    this.harden();
    this.metres += this.speed * dt;
    this.rush = Math.max(0, this.rush - dt);
    this.slow = Math.max(0, this.slow - dt);
    this.edge = Math.max(0, this.edge - dt);
    if (this.special && !this.rush && !this.slow && !this.boost && this.ready < 1) {
      this.ready = Math.min(1, this.ready + (dt * (this.wears('reliquary', 'hull') ? 1.5 : 1)) / POWER_REST[this.special.n - 1]!);
      // The ship itself tells you, so you never have to look for it.
      if (this.ready >= 1) this.fx('ready', this.me, 1, POWERS[this.special.id].colour);
    }
    if (this.hull < this.most && (this.mend += dt) > this.mending) {
      this.mend = 0;
      this.hull++;
      this.fx('mend', this.me, 1, PICKUPS.shield.colour);
    }
    if (this.coming > 0) {
      const was = this.coming === 0.001 ? -1 : this.coming, last = DRUMS.at(-1)!;
      this.coming += dt;
      for (const t of DRUMS) if (t > was && t <= this.coming) this.fx(t === last ? 'titan' : 'drum', { x: this.x, y: this.y + 6, d: 60 }, 0.5 + t / last);
      this.foes = this.foes.filter((e) => e.kind === 'titan' || e.y < 75);
      for (const e of this.foes) if (e.kind === 'titan') {
        const at = Math.min(1, this.coming / last), { boss } = this.realm ?? {};
        if (boss && e.holds === boss.id) boss.come(this, e, at);
        else this.climb(e, at);
        // It is not here yet, so nothing can hurt it.
        e.hp = e.max;
        if (this.coming >= last) this.fx('slam', { x: e.x, y: e.y - 10, d: e.d }, 9, 0xd8a08a);
        else if (this.rng.next() < dt * 14) this.fx('rubble', { x: e.x, y: e.y - 8, d: e.d }, 1);
      }
      if (this.coming > last) this.coming = 0;
    }
    this.breath = Math.max(0, this.breath - dt);
    if (this.blame && (this.blame.left -= dt) <= 0) this.blame = null;
    this.carry();
    this.follow(dt);
    this.realm?.tick?.(this, dt);
    this.prizes(dt);
    this.mine(dt);
    this.blaze(dt);
    this.arms(dt);
    for (const l of this.links) l.rest = Math.max(0, l.rest - dt);
    const { parting } = this;
    if (parting) {
      if (this.s >= parting.s) this.onto(parting.ways.find((w) => Math.hypot(w.x - this.x, w.y - this.y) < TURN) ?? null);
    } else if ((this.over > 0 && (this.over -= dt) <= 0) || this.s > this.length - PARTING - 60) this.part(!this.boss);
    if (this.phase !== 'running' || this.parting || this.homeward) return;
    if (this.stage === 1 && !this.special && this.s > TOWN_LONG * 0.5) this.vowed();
    if (this.phase !== 'running') return;
    if (this.power >= this.need && this.breath <= 0 && this.over <= 0 && this.coming === 0) this.levelUp();
  }

  /** Every weapon does its own thing. Its number is how many of it there are. */
  private arms(dt: number): void {
    const due = (id: WeaponId, every: number): boolean => {
      if (!this.count(id) || (this.reload[id] -= dt) > 0) return false;
      this.reload[id] = every / this.haste;
      return true;
    };
    const { me } = this;
    if (due('rockets', 1.3)) for (let i = 0; i < this.shown('rockets'); i++) this.rocket(i);

    const n = this.shown('drones');
    while (this.drones.length < n) this.drones.push({ ...me });
    this.drones.length = n;
    this.drones.forEach((o, i) => {
      const k = approach(dt, 0.09), side = i % 2 ? 1 : -1, row = Math.floor(i / 2);
      const to = i === 4 ? { x: 0, y: 4.6 } : { x: side * (4 + row * 2.6), y: 1 + row * 1.8 + Math.sin(this.time * 3 + i) * 0.4 };
      o.x += (this.x + to.x - o.x) * k;
      o.y += (this.y + to.y - o.y) * k;
      o.d = 1;
    });
    if (due('drones', this.gold('drones') ? 0.15 : 0.3)) for (const o of this.drones) this.shoot(o, 5.5 * this.heft('drones'), {}, this.tint('drones'), this.gold('drones'), 0, 'drones');

    // The beam lasts a moment, so you can sweep it across things.
    if (due('laser', 2.1)) {
      this.beam = 0.75;
      this.fx('laser', me, 1);
    }
    if (this.gold('laser')) this.beam = Math.max(this.beam, 0.3);
    if (this.beam > 0) {
      this.beam -= dt;
      for (const x of this.beams) {
        for (const e of this.foes) if (e.d > 2 && e.d < 130 && Math.hypot(e.x - x, e.y - this.y) < e.r + 1.3) {
          e.hp -= 85 * this.heft('laser') * dt;
          e.flash = 1;
          this.landed('laser', e);
          if (this.rng.next() < dt * 20) this.fx('hit', e, 1);
        }
        for (const p of this.pickups) if (!p.gone && p.s > this.s && p.s < this.s + 130 && Math.hypot(p.x - x, p.y - this.y) < 4) this.feed(p, 60 * dt);
        for (const m of this.seams) if (m.left > 0 && m.s > this.s && m.s < this.s + 130 && Math.hypot(m.x - x, m.y - this.y) < SEAM.reach) this.dig(m, 60 * dt);
      }
    }
    if (due('lightning', 1)) for (let i = 0; i < (this.gold('lightning') ? 2 : 1); i++) this.jump({ ...me, d: 2 + i * 45 }, this.shown('lightning'));
    if (this.gold('wave') && due('wave', 1)) this.ripple(0);
    for (const w of this.whirls) w.left -= dt;
    this.whirls = this.whirls.filter((w) => w.left > 0);
    for (const b of [...this.blades, ...this.whirls]) {
      for (const e of this.foes) if (Math.hypot(e.x - b.x, e.y - b.y, e.d - b.d) < e.r + (this.gold('blades') ? 5.2 : 2.6)) {
        e.hp -= 95 * this.heft('blades') * dt;
        e.flash = 1;
        if (this.rng.next() < dt * 24) this.fx('hit', e, 1);
        this.landed('blades', e);
      }
      for (const o of this.bullets) if (o.life > 0 && Math.hypot(o.x - b.x, o.y - b.y, o.d - b.d) < (this.gold('blades') ? 6 : 3)) {
        o.life = 0;
        this.fx('hit', o, 1);
      }
    }
    for (const r of this.rings) {
      if ((r.wait -= dt) > 0) {
        Object.assign(r, me, { d: 3 });
        continue;
      }
      r.d += 150 * dt;
      for (const e of this.foes) if (!r.hit.includes(e.id) && Math.abs(e.d - r.d) < 4 && Math.hypot(e.x - r.x, e.y - r.y) < r.wide + e.r) {
        r.hit.push(e.id);
        this.hurtFoe(e, 34 * this.heft('wave'), 'wave');
      }
      for (const o of this.bullets) if (Math.abs(o.d - r.d) < 5 && Math.hypot(o.x - r.x, o.y - r.y) < r.wide) o.life = 0;
    }
    this.rings = this.rings.filter((r) => r.d < 95);
  }
  private rocket(i: number): boolean { return this.shoot({ x: this.x + (i % 2 ? 1.4 : -1.4), y: this.y - 0.3, d: 0 }, 17 * this.heft('rockets'), { bomb: true }, this.tint('rockets'), true, 26, 'rockets'); }
  /** Sideways places of the beams, fanned round your nose. */
  get beams(): number[] {
    const n = this.shown('laser');
    return Array.from({ length: n }, (_, i) => this.x + (i - (n - 1) / 2) * 3);
  }
  /** Blades circle you, swing out and close in on whatever is ahead, then come back. */
  get blades(): Spot[] {
    const n = this.shown('blades'), out = 0.5 - 0.5 * Math.cos(this.time * 2.4);
    return Array.from({ length: n }, (_, i) => {
      const a = this.time * 7 + (i / n) * Math.PI * 2, r = 4.6 - out * 2.2;
      return { x: this.x + Math.cos(a) * r, y: this.y + Math.sin(a) * r, d: 2 + out * 48 };
    });
  }

  /** The stone you will hit if you hold this line. */
  get ahead(): Block | null {
    let best: Block | null = null;
    for (const b of this.blocks) {
      const away = b.s0 - this.s;
      if (away < 0 || away > 150 || (best && b.s0 > best.s0) || this.smashed.has(b.id)) continue;
      if (gapTo(b, this.x, this.y, (b.s0 + b.s1) / 2) < 1.3) best = b;
    }
    return best;
  }

  readout(): Readout { return { lives: this.hull, most: this.most, big: '', small: '', timer: 0, target: 0 }; }
  ending(): string {
    const n = this.titans, t = `${Math.floor(this.time / 60)}:${String(Math.floor(this.time % 60)).padStart(2, '0')}`;
    return `${this.homeward && !this.wrecked ? (this.early ? 'Home early' : 'Home with the sun') : `${t} in the air`}${n ? `, ${n} ${n === 1 ? 'titan' : 'titans'} down` : ''}`;
  }
}
