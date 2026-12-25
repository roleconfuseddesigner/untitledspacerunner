import { approach, clamp } from '../sim/maths';
import { Rng } from '../sim/rng';
import { Flight, type Block, type Foe, type FoeKind, type Readout, type Spot } from './flight';
import type { BuildingId } from './town';

// The new core. Shoot a prize to make its number go up, then grab it before it's
// gone. What you grab is yours for the whole run, and the swarm grows to meet it.
// After each titan the way opens: straight on is richer and harder, and a turn
// saves your light and starts calmer in a new land. Nothing here levels off.

/** The most a prize can count up to. */
export const MOST = 5;
/** Drawn copies of one weapon. Past this, each one simply hits harder. */
export const SHOWN = 5;
export const SLOTS = 4;
/** Where the titan waits, in metres. */
const BOSS = 6400;
/** Damage for one step up at the start. Later ones take more, so your guns must keep up. */
const STEP_UP = 30;
/** Firepower at the start. Everything you fire scales with it. */
export const START = 100;
/** How far ahead the ways part, once the titan is gone. */
const PARTING = 470;
/** Seconds of flying you always get between two cards. */
const BREATH = 5;

export type WeaponId = 'rockets' | 'drones' | 'laser' | 'lightning' | 'blades' | 'wave';
export const WEAPONS: Record<WeaponId, { name: string; text: string; colour: number; when: string; then: string }> = {
  rockets: { name: 'Rockets', text: 'Chase enemies and explode', colour: 0xff8a4a, when: 'Rocket hits', then: 'launch more rockets' },
  drones: { name: 'Drone', text: 'Flies beside you and shoots', colour: 0x7dffb0, when: 'Drone shots', then: 'burst into drone fire' },
  laser: { name: 'Laser', text: 'Burns everything straight ahead', colour: 0xff6ad0, when: 'Laser burns', then: 'fire a laser onward' },
  lightning: { name: 'Lightning', text: 'Jumps from enemy to enemy', colour: 0xffe14d, when: 'Lightning strikes', then: 'set off lightning' },
  blades: { name: 'Blade', text: 'Spins out and cuts shots', colour: 0x9fe8ff, when: 'Blade cuts', then: 'leave a blade spinning' },
  wave: { name: 'Shock wave', text: 'Every flick sends one out', colour: 0xb8a0ff, when: 'Shock waves', then: 'burst in a shock wave' },
};
const IDS = Object.keys(WEAPONS) as WeaponId[];
/** When one weapon hits, another goes off right there. One rule, thirty links. */
export interface Link { from: WeaponId; to: WeaponId; rest: number }
/** Seconds before the same link can go off again. */
const LINK_REST = 0.32;
export const linkText = (l: { from: WeaponId; to: WeaponId }): string => `${WEAPONS[l.from].when} ${WEAPONS[l.to].then}`;

export type PickupKind = 'guns' | 'double' | 'light' | 'shield';
export const PICKUPS: Record<PickupKind, { name: string; colour: number }> = {
  guns: { name: 'Firepower', colour: 0xffb14a }, double: { name: 'Firepower', colour: 0xff5ad0 }, light: { name: 'Light', colour: 0xfff0a0 }, shield: { name: 'Shield', colour: 0x7ab8ff },
};
const DEAL: PickupKind[] = ['guns', 'light', 'guns', 'guns', 'shield', 'guns', 'light', 'guns'];

/** Lands you can turn off into. Each looks different and favours one kind of enemy. */
export const LANDS = [
  { name: 'Dusk canyon', likes: null, colour: 0xff8ad0 }, { name: 'Ice fields', likes: 'gunner', colour: 0x8ae6ff },
  { name: 'Green valley', likes: 'mite', colour: 0x9dff9a }, { name: 'Gold dunes', likes: 'ram', colour: 0xffd25a },
] as const;
export interface Turn { x: number; y: number; land: number }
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
export interface Ring { x: number; y: number; d: number; wait: number; hit: number[] }

export class Core extends Flight {
  readonly length = 10400;
  readonly hints = ['Line up. Your gun counts it up', 'Fly into it before it passes', 'Red stone is in your way', 'Double tap to boost through it'];
  protected titanAt = BOSS / this.length;
  protected caveAt = [0.17, 0.42];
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
  parting: { s: number; ways: [Turn, Turn] } | null = null;
  /** Extra firepower to start with, from the ship upgrades. */
  headStart = 0;
  titans = 0;
  metres = 0;
  links: Link[] = [];
  /** Blades left spinning where something was hit. */
  whirls: (Spot & { left: number })[] = [];
  /** The town behind you. Kept by whoever owns the game. */
  town: readonly BuildingId[] = [];
  weapons: { id: WeaponId; n: number }[] = [];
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
  protected spread(_s: number): number { return 1.3 * (this.swift / 78) ** 0.55; }
  has(b: BuildingId): boolean { return this.town.includes(b); }
  get slots(): number { return SLOTS + (this.has('dock') ? 1 : 0); }
  get most(): number { return this.has('wall') ? 4 : 3; }
  // Everything below climbs with the heat and never levels off. That is the promise.
  /** Straight on adds a whole step. A turn drops you back, but each land starts a little hotter. */
  get heat(): number { return this.deep - 1 + this.turns * (0.85 + this.turns * 0.035) + this.done; }
  /** How many times stronger than at the start your guns are. */
  get might(): number { return this.firepower / START; }
  /** What light is worth here. It doubles with every step straight on. */
  get rate(): number { return 2 ** (this.deep - 1); }
  /** Metres a second. It keeps rising for as long as anyone could last. */
  protected get swift(): number { return 80 + 120 * (1 - Math.exp(-this.heat / 7)); }
  /** The swarm answers your firepower, in numbers first. */
  protected get swarm(): number { return 1 + Math.log2(this.might) * 0.2 + this.heat * 0.22; }
  protected get crowd(): number { return Math.min(74, 12 + this.swarm * 5); }
  protected get sting(): number { return 58 + this.heat * 9; }
  /** How sturdy they are, counted in what your guns do now. More firepower always helps, but never for free. */
  private get grit(): number { return (1 + this.heat * 0.5) * 2.15 ** this.heat * this.might ** -0.3; }
  private harden(): void {
    const quick = 1 / (1 + this.heat * 0.22);
    this.pace = [this.swift, 0];
    this.rhythm = [3.7 * quick, 3.7 * quick];
  }
  protected add(kind: FoeKind, x: number, y: number, holds = ''): Foe {
    const e = super.add(kind, x, y, holds);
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
  get done(): number { return clamp(this.s / BOSS, 0, 1); }
  get need(): number { return 5 + this.level * 3.6; }
  /** Light you bring home: all you saved, and half of what was still on board. */
  get haul(): number { return Math.floor(this.saved + this.carried / 2); }
  get boss(): Foe | undefined { return this.foes.find((e) => e.kind === 'titan'); }
  count(id: WeaponId): number { return this.weapons.find((w) => w.id === id)?.n ?? 0; }

  protected begin(): void {
    this.hull = this.most;
    this.gun = { damage: 7, every: 0.12 };
    Object.assign(this, { stage: 1, deep: 1, turns: 0, land: 0, firepower: START + this.headStart, carried: 0, saved: 0, parting: null, titans: 0, metres: 0, links: [], whirls: [], weapons: [], pickups: [], level: 0, power: 0, ready: 1, rings: [], drones: [], beam: 0, blame: null, highest: 1, over: 0, breath: 0 });
    this.reload = { rockets: 0.4, drones: 0, laser: 0.6, lightning: 0.5, blades: 0, wave: 0 };
    this.harden();
    this.stock();
    // What the town gives you comes before the first stone.
    if (this.has('lookout')) this.power = this.need;
  }
  /** Puts the prizes out along this stretch. */
  private stock(): void {
    this.pickups = [];
    const rng = new Rng(Math.floor(this.rng.next() * 2 ** 32));
    // The first is dead ahead, so its number starts climbing by itself.
    this.pickups.push(this.prize(0, 'guns', 0, 18, 290));
    let i = 1;
    for (let s = 760; s < this.length - 200; s += rng.range(430, 590) * Math.sqrt(this.swift / 80), i++) {
      const kind = DEAL[(i - 1) % DEAL.length]!, hole = this.holes.find((h) => h.s > s - 140 && h.s < s + 200);
      // Threading a gap is worth a head start.
      const at = hole ?? this.nook(s, rng, 3.4);
      const p = this.prize(i, kind, at.x, at.y, at.s);
      if (hole) p.count = 2;
      // Once a stretch, through a gap late on: the big one.
      if (hole && s > BOSS * 0.45 && s < BOSS && !this.pickups.some((o) => o.kind === 'double')) Object.assign(p, { kind: 'double', count: 1 });
      this.pickups.push(p);
      if (hole) s = Math.max(s, hole.s);
    }
  }
  private prize(id: number, kind: PickupKind, x: number, y: number, s: number): Pickup { return { id, kind, x, y, s, count: 1, filled: 0, pop: 0, gone: false }; }

  protected spawn(wave: number): void {
    if (this.parting) return;
    const n = (k: number): number => Math.max(1, Math.round(k * this.swarm)), { likes } = LANDS[this.land]!;
    // The land you are in sends extra of what lives there.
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

  /** The prize you are lined up with. */
  get lined(): Pickup | null {
    let best: Pickup | null = null;
    for (const p of this.pickups) {
      const d = p.s - this.s;
      if (p.gone || p.count >= MOST || d < 5 || d > 175 || Math.hypot(p.x - this.x, p.y - this.y) > 6.5) continue;
      if (!best || p.s < best.s) best = p;
    }
    return best;
  }
  /** Barrels on your own gun. You see your firepower grow. */
  get barrels(): number { return Math.min(7, 1 + Math.floor(Math.log2(this.might) / 1.6)); }
  protected fire(): boolean {
    const p = this.lined, n = this.barrels, each = this.gun.damage / n;
    let fired = false;
    for (let i = 0; i < n; i++) {
      const x = this.x + (i - (n - 1) / 2) * 0.8;
      if (!p) {
        fired = this.shoot({ x, y: this.y, d: 2 }, each, {}, 0xffe6b0) || fired;
        continue;
      }
      const d = p.s - this.s - 2, v = 280, t = d / (v + this.speed);
      this.shots.push({ x, y: this.y, d: 2, vx: (p.x + (x - this.x) * 0.5 - x) / t, vy: (p.y - this.y) / t, vd: v, damage: each, life: 0.6, colour: PICKUPS[p.kind].colour, hit: [], homing: false });
      fired = true;
    }
    return fired;
  }
  /** What one step of a firepower prize adds. It keeps pace, so the last one matters as much as the first. */
  get notch(): number {
    const raw = Math.max(10, this.firepower * 0.035), size = 10 ** Math.max(1, Math.floor(Math.log10(raw)));
    return Math.max(10, Math.round((raw / size) * 2) * (size / 2));
  }
  /** Exactly what you get. No small print. */
  worth(p: Pickup): string {
    if (p.kind === 'double') return `x${p.count >= MOST ? 3 : 2}`;
    if (p.kind === 'guns') return `+${short(p.count * this.notch)}`;
    if (p.kind === 'light') return `+${short(p.count * 6 * this.rate)}`;
    return p.count >= 4 ? '+2' : '+1';
  }
  private feed(p: Pickup, damage: number): void {
    if (p.count >= MOST) return;
    p.filled += damage / (STEP_UP * (1 + this.heat * 0.35) * (0.7 + p.count * 0.2));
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
      for (const b of this.shots) if (b.life > 0 && b.d >= d && b.d - b.vd * dt < d + this.speed * dt && Math.hypot(b.x - p.x, b.y - p.y) < 3.4) {
        b.life = 0;
        this.feed(p, b.damage);
      }
      if (Math.abs(d) < 3 && Math.hypot(p.x - this.x, p.y - this.y) < 4.8) this.take(p);
      if (d < -12) p.gone = true;
    }
  }
  private take(p: Pickup): void {
    p.gone = true;
    const n = p.count;
    this.highest = Math.max(this.highest, n);
    this.fx('grab', this.me, n, PICKUPS[p.kind].colour);
    this.say(`${PICKUPS[p.kind].name} ${this.worth(p)}`, true);
    if (p.kind === 'guns') this.strengthen(this.firepower + n * this.notch);
    else if (p.kind === 'double') this.strengthen(this.firepower * (n >= MOST ? 3 : 2));
    else if (p.kind === 'light') this.carried += n * 6 * this.rate;
    else this.hull = Math.min(this.most, this.hull + (n >= 4 ? 2 : 1));
  }
  /** What you kill pays you straight away. Nothing is left lying about. */
  protected killed(e: Foe): void {
    this.power += e.kind === 'mite' ? 0.8 : 2;
    this.carried += (e.kind === 'titan' ? 30 : e.kind === 'mite' ? 0.15 : 0.4) * this.rate;
    if (e.kind !== 'titan') return;
    this.titans++;
    if (!this.foes.some((o) => o !== e && o.kind === 'titan' && o.hp > 0)) this.over = 1.2;
  }
  /** Deep in, they come in pairs. */
  protected arrive(): void {
    if (this.heat < 3) return super.arrive();
    for (const side of [-1, 1]) this.add('titan', side * 13, 26);
  }
  /** The titan is gone, so the ways part. The stones make room, and nothing attacks. */
  private part(beaten: boolean): void {
    const s = this.s + PARTING, lands = LANDS.map((_, i) => i).filter((i) => i !== this.land), first = Math.floor(this.rng.next() * lands.length);
    const x = this.half(s) * 0.62, y = 18;
    this.parting = { s, ways: [{ x: -x, y, land: lands[first]! }, { x, y, land: lands[(first + 1) % lands.length]! }] };
    for (const b of this.blocks) if (b.s1 > this.s + 60) this.smashed.add(b.id);
    for (const p of this.pickups) if (p.s > this.s) p.gone = true;
    for (const e of this.foes) this.fx('boom', e, e.r);
    this.foes = [];
    this.bullets = [];
    this.over = 0;
    if (!beaten) return this.say('It got away');
    this.hull = Math.min(this.most, this.hull + 1);
    this.offerLink('Titan down');
  }
  /** Straight on, unless you flew through one of the turns. */
  private onto(way: Turn | null): void {
    this.stage++;
    if (way) {
      this.saved += Math.floor(this.carried);
      this.say(`${short(this.carried)} light saved`, true);
      this.carried = 0;
      this.deep = 1;
      this.turns++;
      this.land = way.land;
    } else {
      this.deep++;
      this.say(`Deeper. Light x${this.rate}`, true);
    }
    this.parting = null;
    this.rings = [];
    this.whirls = [];
    this.s = 0;
    this.harden();
    this.onward();
    this.stock();
    this.safe = 2.5;
    this.effects.push({ kind: 'stage', ...this.me, size: this.stage });
  }

  // ---- Cards ----

  private levelUp(): void {
    this.power -= this.need;
    this.breath = BREATH;
    this.level++;
    // Every fourth card links two weapons you already have.
    if (this.level % 4 === 0 && this.offerLink('Link two weapons')) return;
    const deck = IDS.filter((id) => (id !== 'lightning' || this.has('storm')) && (id !== 'wave' || this.has('bell')));
    const open = deck, hand: WeaponId[] = [], size = this.has('observatory') ? 4 : 3;
    // One card always builds on what you have, so a plan is never out of reach.
    const mine = open.filter((id) => this.count(id) > 0);
    const draw = (from: WeaponId[]): void => {
      const left = from.filter((id) => !hand.includes(id));
      if (left.length) hand.push(left[Math.floor(this.rng.next() * left.length)]!);
    };
    if (mine.length) draw(mine);
    for (let i = 0; i < 8 && hand.length < size; i++) draw(open);
    if (!hand.length) return void this.offerLink('Link two weapons');
    this.ask({
      title: 'Pick one', note: '', style: 'cards',
      options: hand.map((id) => ({ ...WEAPONS[id], icon: id, tag: this.count(id) ? `x${this.count(id) + 1}` : 'New' })),
      pick: (i) => this.gain(hand[i]!),
    });
  }
  private offerLink(title: string): boolean {
    const free: { from: WeaponId; to: WeaponId }[] = [];
    for (const a of this.weapons) for (const b of this.weapons) if (!this.links.some((l) => l.from === a.id && l.to === b.id) && a !== b) free.push({ from: a.id, to: b.id });
    // One card is not a choice.
    if (free.length < 2) return false;
    const hand: typeof free = [];
    while (free.length && hand.length < 3) hand.push(...free.splice(Math.floor(this.rng.next() * free.length), 1));
    this.ask({
      title, note: 'One sets off the other.', style: 'cards',
      options: hand.map((l) => ({ name: linkText(l), text: '', colour: WEAPONS[l.to].colour, icon: l.from, tag: `>${l.to}` })),
      pick: (i) => {
        this.links.push({ ...hand[i]!, rest: 0 });
        this.fx('join', this.me, 1, WEAPONS[hand[i]!.to].colour);
      },
    });
    return true;
  }
  /** Something named hit something. Anything linked to it goes off there. */
  protected landed(by: string, e: Spot): void {
    for (const l of this.links) {
      if (l.from !== by || l.rest > 0) continue;
      l.rest = LINK_REST;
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

  /** How many of a weapon you see, and how much harder each hits past that. */
  shown(id: WeaponId): number { return Math.min(SHOWN, this.count(id)); }
  private heft(id: WeaponId): number { return this.count(id) ? this.count(id) / this.shown(id) : 1; }

  private gain(id: WeaponId): void {
    const own = this.weapons.find((w) => w.id === id);
    if (own) own.n++;
    else if (this.weapons.length < this.slots) this.weapons.push({ id, n: 1 });
    else {
      this.ask({
        title: `Make room for ${WEAPONS[id].name}`, note: 'Which one goes?', style: 'cards',
        options: this.weapons.map((w) => ({ name: WEAPONS[w.id].name, text: '', colour: WEAPONS[w.id].colour, icon: w.id, tag: `x${w.n}` })),
        // It takes over the old number less one, so a late swap is a real choice.
        pick: (i) => {
          const old = this.weapons[i]!.id;
          // Its links pass to the newcomer, so a swap never breaks a plan.
          for (const l of this.links) {
            if (l.from === old) l.from = id;
            if (l.to === old) l.to = id;
          }
          this.links = this.links.filter((l, k) => l.from !== l.to && this.links.findIndex((o) => o.from === l.from && o.to === l.to) === k);
          this.weapons[i] = { id, n: Math.max(1, this.weapons[i]!.n - 1) };
          this.fx('join', this.me, 1, WEAPONS[id].colour);
        },
      });
      return;
    }
    this.fx('join', this.me, 1, WEAPONS[id].colour);
  }

  // ---- You ----

  protected struck(by: string, from: Spot): void {
    this.hull--;
    this.blame = { x: clamp(from.x, this.x - 4, this.x + 4), y: clamp(from.y, this.y - 4, this.y + 4), d: 0, by, left: 1.4 };
    if (this.hull <= 0) this.die();
  }
  protected doubled(): boolean {
    if (this.ready < 1) return false;
    this.ready = 0;
    this.boost = 0.8;
    this.safe = Math.max(this.safe, 1);
    this.fx('roll', this.me, 1);
    this.trick('boost');
    return true;
  }
  protected trick(kind: string): void {
    if (kind !== 'roll' && kind !== 'loop' && kind !== 'boost') return;
    for (let i = 0; i < this.shown('wave'); i++) this.rings.push({ ...this.me, d: 3, wait: i * 0.13, hit: [] });
  }

  protected tick(dt: number): void {
    this.harden();
    this.metres += this.speed * dt;
    this.ready = Math.min(1, this.ready + dt / 7);
    this.breath = Math.max(0, this.breath - dt);
    if (this.blame && (this.blame.left -= dt) <= 0) this.blame = null;
    this.prizes(dt);
    this.arms(dt);
    for (const l of this.links) l.rest = Math.max(0, l.rest - dt);
    const { parting } = this;
    if (parting) {
      if (this.s >= parting.s) this.onto(parting.ways.find((w) => Math.hypot(w.x - this.x, (w.y - this.y) * 0.7) < 9.5) ?? null);
    } else if ((this.over > 0 && (this.over -= dt) <= 0) || this.s > this.length - PARTING - 60) this.part(!this.boss);
    if (this.phase !== 'running' || this.parting) return;
    if (this.has('smith') && this.weapons.length === 2 && !this.links.length) this.offerLink('From the smithy');
    else if (this.power >= this.need && this.breath <= 0 && this.over <= 0) this.levelUp();
  }

  /** Every weapon does its own thing. Its number is how many of it there are. */
  private arms(dt: number): void {
    const due = (id: WeaponId, every: number): boolean => {
      if (!this.count(id) || (this.reload[id] -= dt) > 0) return false;
      this.reload[id] = every;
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
    if (due('drones', 0.3)) for (const o of this.drones) this.shoot(o, 5.5 * this.heft('drones'), {}, WEAPONS.drones.colour, false, 0, 'drones');

    // The beam lasts a moment, so you can sweep it across things.
    if (due('laser', 2.1)) {
      this.beam = 0.75;
      this.fx('laser', me, 1);
    }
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
      }
    }
    if (due('lightning', 1)) this.jump({ ...me, d: 2 }, this.shown('lightning') + 1);
    for (const w of this.whirls) w.left -= dt;
    this.whirls = this.whirls.filter((w) => w.left > 0);
    for (const b of [...this.blades, ...this.whirls]) {
      for (const e of this.foes) if (Math.hypot(e.x - b.x, e.y - b.y, e.d - b.d) < e.r + 2.6) {
        e.hp -= 95 * this.heft('blades') * dt;
        e.flash = 1;
        if (this.rng.next() < dt * 24) this.fx('hit', e, 1);
        this.landed('blades', e);
      }
      for (const o of this.bullets) if (o.life > 0 && Math.hypot(o.x - b.x, o.y - b.y, o.d - b.d) < 3) {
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
      for (const e of this.foes) if (!r.hit.includes(e.id) && Math.abs(e.d - r.d) < 4 && Math.hypot(e.x - r.x, e.y - r.y) < 15 + e.r) {
        r.hit.push(e.id);
        this.hurtFoe(e, 34 * this.heft('wave'), 'wave');
      }
      for (const o of this.bullets) if (Math.abs(o.d - r.d) < 5 && Math.hypot(o.x - r.x, o.y - r.y) < 15) o.life = 0;
    }
    this.rings = this.rings.filter((r) => r.d < 95);
  }
  private rocket(i: number): boolean { return this.shoot({ x: this.x + (i % 2 ? 1.4 : -1.4), y: this.y - 0.3, d: 0 }, 17 * this.heft('rockets'), { bomb: true }, WEAPONS.rockets.colour, true, 26, 'rockets'); }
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
      if (this.x > b.x0 - 1.3 && this.x < b.x1 + 1.3 && this.y > b.y0 - 1.3 && this.y < b.y1 + 1.3) best = b;
    }
    return best;
  }

  readout(): Readout { return { lives: this.hull, most: this.most, big: '', small: '', timer: 0, target: 0 }; }
  ending(): string {
    const t = `${Math.floor(this.time / 60)}:${String(Math.floor(this.time % 60)).padStart(2, '0')}`, n = this.titans;
    return `${this.lastHit} got you after ${t}${n ? `. ${n} ${n === 1 ? 'titan' : 'titans'} down` : ''}`;
  }
}
