import { clamp, lerp } from '../sim/maths';
import { Rng } from '../sim/rng';

// The Rift: one open map, mirror-still water with cut stone standing in it.
// It joins up at every edge, so you can fly any way for as long as you like.

/** Metres across the map, both ways. */
export const SIZE = 4096;
export const CEILING = 150;
/** Above this you are out of cover and everything can see you. */
export const EXPOSED = 100;

/** x is east, s is north, y is up. */
export interface Point { x: number; y: number; s: number }
/** The short way round between two places on a map that joins up. */
export const short = (d: number): number => d - SIZE * Math.round(d / SIZE);

/** The way home, and the tower in the middle where the Warden sleeps. */
export const RING = { x: 0, y: 44, s: -1180, r: 27 } as const;
export const TOWER = { x: 0, y: 132, s: 0 } as const;
export const START = { x: 0, y: 30, s: -900 } as const;

// ---- Stone ----

/** One outline of a stone: how high up it is, and how far out each corner reaches. */
interface Level { t: number; r: readonly number[] }
/** A shape cut once and used many times. The picture and the rules share it. */
export type Cut = readonly Level[];

const block = (seed: number, sides: number, long: number, levels: readonly (readonly [t: number, r: number, again?: boolean])[], rough: number): Cut => {
  const rng = new Rng(seed);
  // Corners jut in and out like broken columns. Each new storey breaks differently.
  const storey = (): number[] => Array.from({ length: sides }, () => 1 + rng.range(-1, 1) * rough);
  let jut = storey();
  const lean = rng.range(0, 3);
  return levels.map(([t, r, again]) => {
    if (again) jut = jut.map((v, i) => v * 0.55 + storey()[i]! * 0.45);
    return { t, r: jut.map((v, i) => {
      const a = (i / sides) * Math.PI * 2 + lean;
      return (r * v) / Math.hypot(Math.cos(a) / long, Math.sin(a) * long);
    }) };
  });
};

const MESA: readonly (readonly [number, number, boolean?])[] = [[0, 1.16], [0.07, 1.03], [0.33, 0.99], [0.34, 1.07], [0.39, 1.05], [0.4, 0.9, true], [0.62, 0.88], [0.8, 0.92, true], [0.81, 1.06], [0.86, 1.04], [0.87, 0.95], [0.92, 0.96, true], [0.93, 1.1], [1, 1.05]];
const SLAB: typeof MESA = [[0, 1.1], [0.42, 0.98], [0.44, 1.07], [0.54, 1.04], [0.56, 0.86, true], [0.76, 0.9], [0.78, 1.1], [1, 1.02]];
const ISLE: typeof MESA = [[0, 0.04], [0.2, 0.2], [0.38, 0.42, true], [0.42, 0.52], [0.62, 0.74, true], [0.68, 0.88], [0.86, 0.98], [0.89, 1.05], [1, 1]];
export const CUTS: readonly Cut[] = [
  block(3, 13, 1.2, MESA, 0.2), block(8, 12, 1.32, MESA, 0.22), block(21, 14, 1.08, MESA, 0.19),
  block(5, 11, 1.25, SLAB, 0.24), block(34, 10, 1.12, SLAB, 0.24),
  block(13, 14, 1.2, ISLE, 0.13), block(55, 13, 1.05, ISLE, 0.15),
  // Long dark splinters that hang in the air.
  block(2, 6, 1.12, [[0, 0.1], [0.16, 0.62], [0.55, 1, true], [0.82, 0.8], [1, 0.22]], 0.16), block(9, 6, 1.2, [[0, 0.3], [0.2, 0.9], [0.62, 0.95, true], [0.9, 0.5], [1, 0.05]], 0.2),
  // Towers that step in as they rise.
  block(17, 8, 1, [[0, 1.12], [0.3, 1], [0.32, 0.8], [0.56, 0.76], [0.57, 0.88], [0.62, 0.86], [0.63, 0.56], [0.82, 0.5], [0.83, 0.3], [1, 0.03]], 0.05),
  block(28, 7, 1.1, [[0, 1.1], [0.45, 0.92], [0.46, 1.04], [0.51, 1.02], [0.52, 0.66], [0.78, 0.58], [0.79, 0.68], [0.83, 0.66], [0.84, 0.34], [1, 0.02]], 0.07),
];
const KIND = { mesa: [0, 1, 2], slab: [3, 4], isle: [5, 6], shard: [7, 8], spire: [9, 10] } as const;

export interface Rock { x: number; s: number; low: number; high: number; r: number; turn: number; cut: number; /** Small enough to smash, and to hurt. */ loose: boolean }
export interface Contact { gap: number; /** Which way is out. */ nx: number; ny: number; ns: number }

/** Exactly the shape that is drawn: flat faces between straight corners. */
export function touch(k: Rock, x: number, y: number, s: number): Contact {
  const dx = short(x - k.x), ds = short(s - k.s), dist = Math.hypot(dx, ds) || 0.001;
  const over = y - k.high, under = k.low - y, tall = Math.max(over, under);
  if (dist > k.r * 1.75 + 40 || tall > 40) return { gap: Math.max(dist - k.r * 1.75, tall, 20), nx: dx / dist, ny: 0, ns: ds / dist };
  const cut = CUTS[k.cut]!, sides = cut[0]!.r.length;
  const t = clamp((y - k.low) / (k.high - k.low), 0, 1);
  let j = 1;
  while (j < cut.length - 1 && cut[j]!.t < t) j++;
  const a = cut[j - 1]!, b = cut[j]!, up = clamp((t - a.t) / (b.t - a.t), 0, 1);
  const angle = Math.atan2(ds, dx) - k.turn, step = (Math.PI * 2) / sides, u = (((angle / step) % sides) + sides) % sides, i = Math.floor(u), n = (i + 1) % sides;
  const p = lerp(a.r[i]!, b.r[i]!, up) * k.r, q = lerp(a.r[n]!, b.r[n]!, up) * k.r;
  // The straight edge between two corners, measured square to its face.
  const ex = Math.cos(step) * q - p, es = Math.sin(step) * q, el = Math.hypot(ex, es) || 1, f = (u - i) * step;
  const nx0 = es / el, ns0 = -ex / el;
  const aside = (Math.cos(f) * dist - p) * nx0 + Math.sin(f) * dist * ns0;
  const face = k.turn + i * step, c = Math.cos(face), w = Math.sin(face);
  const nx = nx0 * c - ns0 * w, ns = nx0 * w + ns0 * c;
  if (aside > 0 && tall > 0) {
    const gap = Math.hypot(aside, tall);
    return { gap, nx: (nx * aside) / gap, ny: ((over > 0 ? 1 : -1) * tall) / gap, ns: (ns * aside) / gap };
  }
  return aside > tall ? { gap: aside, nx, ny: 0, ns } : { gap: tall, nx: 0, ny: over > under ? 1 : -1, ns: 0 };
}

// ---- Everything round ----

/** Bridges, rings and pillars: round beams between two points. */
export interface Beam { a: Point; b: Point; ra: number; rb: number; look: 'rock' | 'tower' | 'hull'; /** Which way it topples as you come near. */ falls: number }
export interface Prize extends Point { kind: 'shard' | 'ore' | 'core' | 'echo' }
export interface Fall extends Point { /** Which way the water leaps out. */ nx: number; ns: number; wide: number }
export interface Blaze extends Point { size: number }

/** Room between a point and a beam's skin, and the closest place on its middle line. */
export function gapTo(a: Point, b: Point, ra: number, rb: number, x: number, y: number, s: number): { gap: number; x: number; y: number; s: number } {
  const vx = b.x - a.x, vy = b.y - a.y, vs = b.s - a.s;
  const dx = short(x - a.x), dy = y - a.y, ds = short(s - a.s);
  // Measured to the side of the line, then past its ends, because ends are flat.
  const long = Math.hypot(vx, vy, vs), raw = (dx * vx + dy * vy + ds * vs) / (long * long), t = clamp(raw, 0, 1);
  const aside = Math.hypot(dx - vx * raw, dy - vy * raw, ds - vs * raw) - lerp(ra, rb, t), past = Math.abs(raw - t) * long;
  return { gap: past > 0 ? Math.hypot(past, Math.max(0, aside)) : aside, x: a.x + vx * t, y: a.y + vy * t, s: a.s + vs * t };
}

/** Finds what is near a place without looking at the whole map. */
export class Grid {
  static readonly cell = 128;
  static readonly across = SIZE / Grid.cell;
  private readonly cells: number[][] = Array.from({ length: Grid.across ** 2 }, () => []);
  add(i: number, x: number, s: number, reach: number): void {
    const lo = (v: number): number => Math.floor((v - reach) / Grid.cell), hi = (v: number): number => Math.floor((v + reach) / Grid.cell);
    for (let q = lo(s); q <= hi(s); q++) for (let p = lo(x); p <= hi(x); p++) {
      const c = this.at(p, q) as number[];
      if (!c.includes(i)) c.push(i);
    }
  }
  at(p: number, q: number): readonly number[] {
    const n = Grid.across;
    return this.cells[(((q % n) + n) % n) * n + (((p % n) + n) % n)]!;
  }
  near(x: number, s: number): readonly number[] { return this.at(Math.floor(x / Grid.cell), Math.floor(s / Grid.cell)); }
}

export class Planet {
  readonly rocks: Rock[] = [];
  readonly beams: Beam[] = [];
  readonly prizes: Prize[] = [];
  readonly falls: Fall[] = [];
  readonly blazes: Blaze[] = [];
  readonly rockGrid = new Grid();
  readonly beamGrid = new Grid();
  readonly prizeGrid = new Grid();
  private readonly rng = new Rng(77);
  /** The great stones everything else leans on. */
  readonly bodies: Rock[] = [];

  constructor() {
    this.tower();
    this.gorge();
    this.scatter();
    this.air();
    this.bridges();
    this.rings();
    this.trails();
    this.wrecks();
    this.settle();
  }

  // ---- Asking about the land ----

  /** Stones that could touch this place. */
  near(x: number, s: number, each: (k: Rock, index: number) => void): void {
    for (const i of this.rockGrid.near(x, s)) each(this.rocks[i]!, i);
  }
  /** Inside solid stone. Rock is cover: shots break on it. */
  solid(x: number, y: number, s: number): boolean {
    if (y < 0) return true;
    for (const i of this.rockGrid.near(x, s)) {
      const k = this.rocks[i]!;
      if (y > k.low && y < k.high && touch(k, x, y, s).gap < 0) return true;
    }
    return false;
  }
  /** The first flat top or water under this height. */
  floor(x: number, y: number, s: number): number {
    let best = 0;
    for (const i of this.rockGrid.near(x, s)) {
      const k = this.rocks[i]!;
      if (!k.loose && k.high > best && k.high < y + 3 && touch(k, x, k.high - 0.2, s).gap < 0.3) best = k.high;
    }
    return best;
  }

  // ---- Building it ----

  private rock(kind: keyof typeof KIND, x: number, s: number, low: number, high: number, r: number, turn = this.rng.range(0, 6.28)): Rock {
    const list = KIND[kind], loose = kind === 'shard';
    const k: Rock = { x, s, low, high, r, turn, cut: list[Math.floor(this.rng.next() * list.length)]!, loose };
    this.rockGrid.add(this.rocks.length, x, s, r * 1.75 + 14);
    this.rocks.push(k);
    return k;
  }
  private beam(look: Beam['look'], a: Point, b: Point, ra: number, rb = ra, falls = 0): void {
    const reach = Math.max(Math.abs(a.x - b.x), Math.abs(a.s - b.s), falls ? b.y - a.y : 0) / (falls ? 1 : 2) + Math.max(ra, rb) + 14;
    this.beamGrid.add(this.beams.length, (a.x + b.x) / 2, (a.s + b.s) / 2, reach);
    this.beams.push({ look, a, b, ra, rb, falls });
  }
  private put(kind: Prize['kind'], x: number, y: number, s: number): void { this.prizes.push({ kind, x, y, s }); }

  /** How far out this stone reaches in one direction at one height. */
  private reach(k: Rock, angle: number, y: number): number {
    let r = k.r * 1.7;
    for (let i = 0; i < 24; i++) r -= Math.max(0.05, touch(k, k.x + Math.cos(angle) * r, y, k.s + Math.sin(angle) * r).gap * 0.8);
    return r;
  }

  /** A great stone with broken storeys round its feet and blocks on its back. */
  private mass(x: number, s: number, r: number, high: number): Rock {
    const { rng } = this, k = this.rock('mesa', x, s, -8, high, r);
    this.bodies.push(k);
    for (let i = 0, n = 2 + Math.floor(rng.next() * 3); i < n; i++) {
      const a = rng.range(0, 6.28), q = r * rng.range(0.3, 0.55), out = r * rng.range(0.82, 1.02);
      this.rock('slab', x + Math.cos(a) * out, s + Math.sin(a) * out, -8, high * rng.range(0.18, 0.72), q);
    }
    if (rng.next() < 0.62) {
      const a = rng.range(0, 6.28), q = r * rng.range(0.34, 0.6);
      this.rock('slab', x + Math.cos(a) * r * 0.32, s + Math.sin(a) * r * 0.32, high - 4, high + rng.range(9, 26), q);
    }
    if (rng.next() < 0.55) for (let i = 0; i < 3; i++) {
      const a = rng.range(0, 6.28), tall = rng.range(18, 62);
      this.rock('spire', x + Math.cos(a) * r * 0.55, s + Math.sin(a) * r * 0.55, high - 4, high + tall, 3 + tall * 0.1);
    }
    return k;
  }

  private water(k: Rock, angle: number, wide: number): void {
    const r = this.reach(k, angle, k.high - 0.5);
    this.falls.push({ x: k.x + Math.cos(angle) * (r - 0.5), y: k.high + 0.3, s: k.s + Math.sin(angle) * (r - 0.5), nx: Math.cos(angle), ns: Math.sin(angle), wide });
  }

  /** The Warden's seat: one huge column with a crown of spikes behind it. */
  private tower(): void {
    this.rock('mesa', 0, 14, -8, 15, 62, 0.4);
    this.rock('mesa', 0, 10, 8, 98, 23, 1.1);
    for (const [x, s, low, high, r] of [[-22, 40, 20, 236, 17], [12, 46, 20, 288, 20], [38, 38, 20, 204, 14], [-34, 20, 8, 84, 9], [38, 14, 8, 70, 8], [-22, -12, 8, 52, 6], [26, -16, 8, 44, 6]] as const) this.rock('spire', x, s, low, high, r);
  }

  /** The way in: a wide river of still water between two broken cliffs, straight to the tower. */
  private gorge(): void {
    const { rng } = this;
    for (const side of [-1, 1]) {
      let s = -960;
      while (s < -250) {
        const r = rng.range(48, 74), near = 62 + 16 * Math.sin(s * 0.013 + side) + (s > -420 ? 24 : 0);
        const k = this.mass(side * (near + r * 1.12), s + r, r, (side < 0 ? 62 : 48) + rng.range(-14, 26));
        this.water(k, side < 0 ? rng.range(-0.55, 0.3) : Math.PI + rng.range(-0.3, 0.55), rng.range(7, 13));
        s += r * rng.range(2, 2.45);
      }
    }
    // Low broken shelves to weave between, and a first easy line of shards.
    for (const [x, s, high, r] of [[-38, -700, 7, 13], [34, -590, 9, 15], [-26, -470, 6, 11], [44, -390, 12, 15]] as const) this.rock('slab', x, s, -6, high, r);
    for (let i = 0; i < 24; i++) this.put(i % 8 === 7 ? 'ore' : 'shard', Math.sin(i * 0.4) * 15, 21 + Math.sin(i * 0.6) * 7, -800 + i * 20);
  }

  /** The rest of the map: great stones, never closer than you can fly between. */
  private scatter(): void {
    const { rng } = this;
    for (let tries = 0; tries < 2600; tries++) {
      const x = rng.range(0, SIZE), s = rng.range(0, SIZE), big = rng.next() < 0.3, r = big ? rng.range(80, 122) : rng.range(36, 74);
      const from = (px: number, ps: number): number => Math.hypot(short(x - px), short(s - ps));
      if (from(TOWER.x, TOWER.s) < 260 + r || from(RING.x, RING.s) < 170 + r) continue;
      if (Math.abs(short(x)) < 62 + r * 1.4 && short(s) < 0 && short(s) > -1150) continue;
      const tight = rng.next() < 0.4 ? 26 : 62;
      if (this.bodies.some((b) => from(b.x, b.s) < (r + b.r) * 1.42 + tight)) continue;
      const k = this.mass(x, s, r, big ? rng.range(58, 128) : rng.range(26, 82));
      if (k.high > 34) for (let i = 0, n = Math.floor(rng.next() * 2.6); i < n; i++) this.water(k, rng.range(0, 6.28), rng.range(5, 8) + r * 0.05);
      // Shards lie against the walls. The closer you fly, the more you get.
      for (let line = 0; line < 2; line++) {
        const a0 = rng.range(0, 6.28), way = rng.next() < 0.5 ? 1 : -1, n = 10 + Math.floor(rng.next() * 10), y0 = rng.range(12, Math.min(56, k.high * 0.8)), climb = rng.range(-0.4, 1.2);
        for (let i = 0; i < n; i++) {
          const y = Math.max(9, y0 + i * climb + Math.sin(i * 0.5) * 5), a = a0 + (way * i * 13) / (r * 1.2), out = this.reach(k, a, y) + 4.6;
          this.put(i % 5 === 4 ? 'ore' : 'shard', k.x + Math.cos(a) * out, y, k.s + Math.sin(a) * out);
        }
      }
    }
  }

  /** Long winding lines of shards through the open channels. Follow one and it leads you somewhere. */
  private trails(): void {
    const { rng } = this;
    for (let t = 0; t < 95; t++) {
      let x = rng.range(0, SIZE), s = rng.range(0, SIZE), h = rng.range(0, 6.28), y = rng.range(16, 60), bend = 0;
      for (let i = 0; i < 26; i++) {
        bend = lerp(bend, rng.range(-1, 1), 0.3);
        const look = (a: number): number => this.solid(x + Math.sin(h + a) * 46, y, s + Math.cos(h + a) * 46) ? 1 : 0;
        h += clamp(bend * 0.1 + (look(0.45) || look(0) ? -0.2 : 0) + (look(-0.45) ? 0.2 : 0), -0.2, 0.2);
        x += Math.sin(h) * 14;
        s += Math.cos(h) * 14;
        y = clamp(y + rng.range(-2.4, 2.4), 11, 74);
        this.put(i % 9 === 8 ? 'ore' : 'shard', x, y, s);
      }
    }
  }

  /** Floating islands, and dark splinters hanging in the channels. */
  private air(): void {
    const { rng } = this;
    const open = (x: number, s: number): boolean => Math.hypot(short(x), short(s)) > 190 && Math.hypot(short(x - RING.x), short(s - RING.s)) > 120 && !(Math.abs(short(x)) < 46 && short(s) < 0 && short(s) > -1150);
    for (let i = 0; i < 130; i++) {
      const x = rng.range(0, SIZE), s = rng.range(0, SIZE), r = rng.range(15, 46), high = rng.range(62, 138), low = high - r * rng.range(1.1, 1.9);
      if (!open(x, s) || low < 20 || this.bodies.some((b) => b.high > low - 14 && Math.hypot(short(x - b.x), short(s - b.s)) < (r + b.r) * 1.3)) continue;
      const k = this.rock('isle', x, s, low, high, r);
      if (rng.next() < 0.6) for (let n = 0; n < 2; n++) {
        const tall = r * rng.range(0.5, 1.3);
        this.rock('spire', x + rng.range(-0.4, 0.4) * r, s + rng.range(-0.4, 0.4) * r, high - 2, high + tall, 1.5 + tall * 0.12);
      }
      if (r > 24) this.water(k, rng.range(0, 6.28), r * 0.13);
      // The richest line runs along the underside, close to the rock.
      const a = rng.range(0, 6.28);
      for (let n = -2; n <= 2; n++) this.put(n === 0 ? 'ore' : 'shard', x + Math.cos(a) * n * 11, low - 5 + Math.abs(n) * r * 0.1, s + Math.sin(a) * n * 11);
    }
    for (let i = 0; i < 210; i++) {
      const x = rng.range(0, SIZE), s = rng.range(0, SIZE), y = rng.range(16, 98);
      for (let n = 0, m = 1 + Math.floor(rng.next() * 3); n < m; n++) {
        const px = x + rng.range(-24, 24), ps = s + rng.range(-24, 24), tall = rng.range(7, 30), low = y + rng.range(-12, 12);
        if (open(px, ps) && low > 5) this.rock('shard', px, ps, low, low + tall, tall * rng.range(0.16, 0.27));
      }
    }
    // A few frame the way in, high enough to fly under.
    for (const [x, s, low, tall] of [[-44, -745, 58, 34], [30, -660, 70, 22], [-20, -560, 78, 18], [52, -500, 52, 28], [-50, -380, 60, 30], [16, -330, 84, 20]] as const) this.rock('shard', x, s, low, low + tall, tall * 0.24);
    // Pillars that come down as you reach them.
    for (let i = 0; i < 90; i++) {
      const x = rng.range(0, SIZE), s = rng.range(0, SIZE), tall = rng.range(58, 104);
      if (!open(x, s) || this.solid(x, 4, s) || this.solid(x + 8, 4, s) || this.solid(x - 8, 4, s)) continue;
      this.beam('tower', { x, y: -6, s }, { x, y: tall, s }, tall * 0.075, tall * 0.055, rng.next() < 0.5 ? -1 : 1);
    }
  }

  /** Old roads from stone to stone. Fly over, or under. */
  private bridges(): void {
    const { rng, bodies } = this;
    for (const [i, a] of bodies.entries()) for (const b of bodies.slice(i + 1)) {
      const dx = short(b.x - a.x), ds = short(b.s - a.s), d = Math.hypot(dx, ds);
      if (d > (a.r + b.r) * 1.2 + 90 || rng.next() < 0.6 || (Math.abs(a.x) < 160 && a.s < 0)) continue;
      const y = Math.min(a.high, b.high) * rng.range(0.5, 0.85), from = { x: a.x + (dx / d) * a.r * 0.8, y, s: a.s + (ds / d) * a.r * 0.8 }, to = { x: a.x + dx - (dx / d) * b.r * 0.8, y: y + rng.range(-5, 5), s: a.s + ds - (ds / d) * b.r * 0.8 };
      if (y < 18) continue;
      this.beam('hull', from, to, 2.6, 2.6);
      const mid = { x: (from.x + to.x) / 2, s: (from.s + to.s) / 2 }, nx = -ds / d, ns = dx / d;
      for (let n = -2; n <= 2; n++) this.put(n === 0 ? 'ore' : 'shard', mid.x + nx * n * 11, y - 6.5, mid.s + ns * n * 11);
    }
  }

  /** Broken rings, half sunk, big enough to fly through. The best things hang in them. */
  private rings(): void {
    const { rng } = this;
    let made = 0;
    for (let tries = 0; tries < 900 && made < 22; tries++) {
      const x = rng.range(0, SIZE), s = rng.range(0, SIZE), r = rng.range(17, 44), turn = rng.range(0, 6.28), cx = Math.cos(turn), cs = Math.sin(turn);
      const clear = [-1.2, -0.6, 0, 0.6, 1.2].every((k) => !this.solid(x + cx * r * k, 5, s + cs * r * k) && !this.solid(x - cs * 30 * k, 12, s + cx * 30 * k));
      if (!clear || Math.hypot(short(x), short(s)) < 260 || Math.hypot(short(x - RING.x), short(s - RING.s)) < 200) continue;
      const y = r * rng.range(0.3, 0.75), from = rng.range(0, 6.28), n = 11, gap = rng.range(0.6, 1.5);
      const at = (i: number): Point => {
        const a = from + (i / n) * (6.283 - gap);
        return { x: x + Math.cos(a) * r * cx, y: y + Math.sin(a) * r, s: s + Math.cos(a) * r * cs };
      };
      for (let i = 0; i < n; i++) if (Math.max(at(i).y, at(i + 1).y) > -4) this.beam('hull', at(i), at(i + 1), 1.6 + r * 0.05);
      const mid = Math.max(9, y);
      if (made < 9) this.put('core', x, mid, s);
      else this.put('ore', x, mid, s);
      for (const k of [-3, -2, -1, 1, 2, 3]) this.put('shard', x - cs * k * 12, mid, s + cx * k * 12);
      made++;
    }
    // The fixed secret. Same place every time, in the dark under one island.
    const isle = this.rocks.find((k) => (k.cut === KIND.isle[0] || k.cut === KIND.isle[1]) && k.low > 24 && k.r > 28);
    if (isle) this.put('echo', isle.x, isle.low - 6, isle.s);
  }

  /** Something fell here not long ago, and it still burns. */
  private wrecks(): void {
    const { rng } = this;
    for (const k of this.bodies) {
      for (let i = 0, n = Math.floor(rng.next() * 2.7); i < n; i++) {
        const a = rng.range(0, 6.28), out = this.reach(k, a, k.high - 0.5) * rng.range(0.8, 0.95), x = k.x + Math.cos(a) * out, s = k.s + Math.sin(a) * out;
        this.blazes.push({ x, y: this.floor(x, 300, s), s, size: rng.range(5, 11) });
      }
    }
    for (const [x, s, size] of [[-32, -22, 9], [40, -26, 11], [58, 30, 8]] as const) this.blazes.push({ x, y: 14, s, size });
  }

  /** Room between a place and the nearest solid thing. */
  room(x: number, y: number, s: number): number {
    let best = y;
    for (const i of this.rockGrid.near(x, s)) best = Math.min(best, touch(this.rocks[i]!, x, y, s).gap);
    for (const i of this.beamGrid.near(x, s)) {
      const b = this.beams[i]!;
      best = Math.min(best, gapTo(b.a, b.b, b.ra, b.rb, x, y, s).gap);
    }
    return best;
  }

  /** Keeps only treasure that can be reached. */
  private settle(): void {
    const free = this.prizes.filter((p) => this.room(p.x, p.y, p.s) > (p.kind === 'shard' || p.kind === 'ore' ? 2.2 : 3));
    this.prizes.splice(0, this.prizes.length, ...free);
    this.prizes.forEach((p, i) => this.prizeGrid.add(i, p.x, p.s, 0));
  }
}
