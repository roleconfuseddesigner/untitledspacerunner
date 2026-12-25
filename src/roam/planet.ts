import { clamp, lerp, smoothstep } from '../sim/maths';
import { Rng } from '../sim/rng';

/** Metres once round the planet. Every lap passes the same places. */
export const LAP = 12_000;
export const CELL = 8;
export const COLS = 97;
export const ROWS = LAP / CELL;
export const EDGE = ((COLS - 1) / 2) * CELL;
/** Mountains stand beyond this, and the sky closes above. */
export const SIDE = 285;
export const CEILING = 96;
/** Above this you are out of cover and everything can see you. */
export const EXPOSED = 66;

export type Place = 'coast' | 'canyon' | 'hollow' | 'bones' | 'city' | 'sea' | 'lair' | 'home';
export const PLACES: readonly { id: Place; name: string; from: number; to: number }[] = [
  { id: 'coast', name: 'The Shallows', from: 0, to: 800 },
  { id: 'canyon', name: 'Knife Canyon', from: 800, to: 2450 },
  { id: 'hollow', name: 'The Hollow', from: 2450, to: 3300 },
  { id: 'bones', name: 'The Boneyard', from: 3300, to: 5400 },
  { id: 'city', name: 'Fallen City', from: 5400, to: 7600 },
  { id: 'sea', name: 'Worm Sea', from: 7600, to: 9100 },
  { id: 'lair', name: 'The Warden', from: 9100, to: 11300 },
  { id: 'home', name: 'Home', from: 11300, to: LAP },
];
export const along = (s: number): number => ((s % LAP) + LAP) % LAP;
export const placeAt = (s: number): (typeof PLACES)[number] => PLACES.find((p) => along(s) < p.to)!;

export interface Point { x: number; y: number; s: number }
/**
 * Everything solid is a round beam between two points. One shape for bones,
 * towers and arches means one fair rule for hitting and skimming them all.
 */
export interface Beam { a: Point; b: Point; ra: number; rb: number; look: 'bone' | 'rock' | 'tower' | 'hull' | 'leaf' | 'crystal' | 'fall'; /** Which way it topples as you come near. */ falls: number }
export interface Prize extends Point { kind: 'shard' | 'ore' | 'core' | 'echo' }

/** Room between a point and a beam's skin, and the closest place on its middle line. */
export function gapTo(a: Point, b: Point, ra: number, rb: number, x: number, y: number, s: number): { gap: number; x: number; y: number } {
  const vx = b.x - a.x, vy = b.y - a.y, vs = b.s - a.s;
  // Laps join up, so measure the short way round.
  const ds = along(s - a.s + LAP / 2) - LAP / 2;
  // Measured to the side of the line, then past its ends, because ends are flat.
  const long = Math.hypot(vx, vy, vs), raw = ((x - a.x) * vx + (y - a.y) * vy + ds * vs) / (long * long), t = clamp(raw, 0, 1);
  const aside = Math.hypot(x - a.x - vx * raw, y - a.y - vy * raw, ds - vs * raw) - lerp(ra, rb, t), past = Math.abs(raw - t) * long;
  return { gap: past > 0 ? Math.hypot(past, Math.max(0, aside)) : aside, x: a.x + vx * t, y: a.y + vy * t };
}

export const RING = { y: 34, r: 25 } as const;

const hash = (x: number, y: number, k: number): number => {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(k, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
/** Smooth noise that joins up after a lap. `size` must divide the lap. */
export function noise(x: number, s: number, size: number, k: number): number {
  const u = x / size + 64, v = along(s) / size, n = LAP / size;
  const i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j;
  const p = a * a * (3 - 2 * a), q = b * b * (3 - 2 * b);
  const at = (m: number, l: number): number => hash(i + m, (j + l) % n, k);
  return lerp(lerp(at(0, 0), at(1, 0), p), lerp(at(0, 1), at(1, 1), p), q);
}

const TURN = (Math.PI * 2) / LAP;

/**
 * The whole world climbs, dives and winds, and you fly along with it. The rules
 * never notice: heights and sides are measured from this path, and only the
 * drawing bends. Each wave is metres, turns per lap, and where it starts.
 */
export const CLIMB = [[58, 5, 0.4], [17, 14, 2]] as const;
export const WIND = [[95, 4, 1], [34, 11, 0.3]] as const;
const waves = (list: typeof CLIMB | typeof WIND, s: number): number => list.reduce((t, [m, n, p]) => t + m * Math.sin(s * TURN * n + p), 0);
export const climb = (s: number): number => waves(CLIMB, s);
export const wind = (s: number): number => waves(WIND, s);
/** The highest a cavern roof is drawn. From here up it is open sky. */
export const OPEN = 126;
/** Flat steps with steep sides: how rock really wears down. */
const steps = (v: number, n: number): number => {
  const k = clamp(v, 0, 0.999) * n, i = Math.floor(k);
  return (i + smoothstep(0.52, 0.95, k - i)) / n;
};
/** The middle of each river through the canyon. They cross, so you can change your mind. */
export const river = (i: number, s: number): number =>
  [-165, 0, 170][i]! + Math.sin(s * TURN * 11 + i * 2.1) * 62 + Math.sin(s * TURN * 27 + i * 4) * 9;
/** Three ways through the dark. */
export const passage = (i: number, s: number): number => [-120, 6, 130][i]! + Math.sin(s * 0.011 + i) * 30;
const riverWidth = (i: number, s: number): number => 13 + noise(i * 900, s, 240, 5) * 17;
/** The backbone that each row of ribs follows. */
export const spine = (i: number, s: number): number => [-150, 10, 160][i]! + Math.sin(s * TURN * 9 + i * 1.7) * 55 + Math.sin(s * TURN * 31 + i) * 14;

const within = (s: number, from: number, to: number, ease: number): number => smoothstep(from - ease, from, s) * (1 - smoothstep(to, to + ease, s));

export class Planet {
  readonly heights = new Float32Array(COLS * ROWS);
  /** The underside of the rock above you. `OPEN` or more means sky. */
  readonly roofs = new Float32Array(COLS * ROWS).fill(OPEN + 4);
  readonly beams: Beam[] = [];
  readonly prizes: Prize[] = [];
  private readonly chunks: number[][] = Array.from({ length: LAP / 100 }, () => []);
  private readonly rng = new Rng(77);

  constructor() {
    for (let j = 0; j < ROWS; j++) for (let i = 0; i < COLS; i++) this.heights[j * COLS + i] = this.shape(i * CELL - EDGE, j * CELL);
    for (let j = 2400 / CELL; j <= 3352 / CELL; j++) for (let i = 0; i < COLS; i++) this.roofs[j * COLS + i] = this.vault(i * CELL - EDGE, j * CELL);
    this.shallows();
    this.canyon();
    this.hollow();
    this.bones();
    this.city();
    this.sea();
    this.lair();
    // Coins of the sea: a first easy line, so everyone learns that shards matter.
    for (let i = 0; i < 16; i++) this.put('shard', Math.sin(i * 0.35) * 22, 13 + Math.sin(i * 0.5) * 5, 260 + i * 22);
    this.settle();
    this.beams.forEach((b, i) => {
      const from = Math.min(b.a.s, b.b.s) - 14, to = Math.max(b.a.s, b.b.s) + 14;
      for (let c = Math.floor(from / 100); c <= Math.floor(to / 100); c++) this.chunks[((c % 120) + 120) % 120]!.push(i);
    });
  }

  private shape(x: number, s: number): number {
    const mid = noise(x, s, 120, 2), small = noise(x, s, 40, 3), wide = noise(x, s, 400, 1);
    let h = (wide - 0.52) * 26 + (mid - 0.5) * 9 + (small - 0.5) * 3;
    // Headlands and sea stacks, in steps, with water winding between them.
    const coast = 1 - smoothstep(700, 900, s) + smoothstep(11_500, 11_900, s);
    if (coast > 0) {
      const lane = smoothstep(26, 80, Math.abs(x)) * smoothstep(120, 330, s) * (1 - smoothstep(11_000, 11_400, s));
      h = lerp(h, -7 + steps((noise(x, s, 200, 11) - 0.44) / 0.42, 4) * 66 * lane + mid * 6, coast);
    }
    const canyon = within(s, 1000, 2380, 190);
    if (canyon > 0) {
      let wall = 1;
      for (let i = 0; i < 3; i++) {
        const w = riverWidth(i, s);
        wall = Math.min(wall, smoothstep(w, w + 15, Math.abs(x - river(i, s))));
      }
      h = lerp(h, lerp(-6, 30 + steps(mid * 0.7 + noise(x, s, 240, 12) * 0.5, 3) * 58 + small * 5, wall), canyon);
    }
    const bones = within(s, 3400, 5300, 150);
    if (bones > 0) {
      // Long ridges and a sunken gorge. The beasts lie in the valleys between.
      let clear = 1;
      for (let i = 0; i < 3; i++) clear = Math.min(clear, smoothstep(24, 58, Math.abs(x - spine(i, s))));
      const ridge = 1 - Math.abs(2 * noise(x, s, 300, 13) - 1), gorge = smoothstep(34, 14, Math.abs(x - spine(1, s) - 82 - Math.sin(s * 0.01) * 14));
      h = lerp(h, 3 + mid * 9 + Math.sin(x * 0.045 + s * 0.012 + wide * 6) * 3.5 + steps((ridge - 0.45) / 0.55, 4) * 62 * clear - gorge * 26, bones);
    }
    const city = within(s, 5500, 7500, 150);
    if (city > 0) {
      // Streets on terraces, one above another, cut by the drowned avenue.
      const street = smoothstep(16, 46, Math.abs(x - Math.sin(s * 0.004) * 70));
      h = lerp(h, -5 + steps((noise(x, s, 240, 14) - 0.3) / 0.55, 4) * 46 * street + smoothstep(0.55, 0.8, mid) * 4, city);
    }
    h = lerp(h, -11 + steps((noise(x, s, 150, 15) - 0.6) / 0.36, 4) * 62 + mid * 5, within(s, 7650, 9000, 140));
    // A crater: the Warden's arena, ringed by terraces.
    h = lerp(h, -4 + steps((Math.abs(x) - 105 + (mid - 0.5) * 60) / 190, 4) * 88 + mid * 7, within(s, 9200, 11200, 160));
    const hollow = within(s, 2520, 3240, 90);
    if (hollow > 0) {
      // Black lakes, and walls that rise all the way to the roof.
      const n = noise(x, s, 120, 16) * 0.65 + noise(x, s, 240, 17) * 0.35;
      let clear = 1;
      for (let i = 0; i < 3; i++) clear = Math.min(clear, smoothstep(15, 44, Math.abs(x - passage(i, s))));
      h = lerp(h, -7 + (steps((n - 0.42) / 0.2, 2) * 17 + smoothstep(0.56, 0.68, n) * 80) * clear, hollow);
    }
    // The range that closes the world in, on both sides.
    const range = smoothstep(SIDE - 30, EDGE - 10, Math.abs(x));
    return h + range * (70 + mid * 75);
  }

  /** Height of the solid ground, or the water if that is higher. */
  height(x: number, s: number): number {
    return Math.max(0, this.sample(this.heights, x, s));
  }

  private sample(h: Float32Array, x: number, s: number): number {
    const u = clamp((x + EDGE) / CELL, 0, COLS - 1.001), v = along(s) / CELL;
    const i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j, k = ((j + 1) % ROWS) * COLS;
    return lerp(lerp(h[j * COLS + i]!, h[j * COLS + i + 1]!, a), lerp(h[k + i]!, h[k + i + 1]!, a), b);
  }

  private vault(x: number, s: number): number {
    const inside = within(s, 2460, 3290, 22);
    if (inside <= 0) return OPEN + 4;
    const hang = Math.max(0, noise(x, s, 40, 18) - 0.62) * 46;
    let r = 58 + (noise(x, s, 120, 19) - 0.5) * 34 - hang - (Math.abs(x) / SIDE) ** 2 * 12;
    // Shafts where the roof fell in, and daylight comes down.
    r = lerp(r, OPEN + 4, smoothstep(0.69, 0.75, noise(x, s, 100, 20)));
    return lerp(OPEN + 4, r, inside);
  }

  /** How high you can go here before you meet rock. */
  roof(x: number, s: number): number {
    const at = along(s);
    if (at < 2392 || at > 3350) return OPEN + 4;
    return this.sample(this.roofs, x, s);
  }

  private beam(look: Beam['look'], a: Point, b: Point, ra: number, rb = ra, falls = 0): void {
    this.beams.push({ look, a, b, ra, rb, falls });
  }
  private put(kind: Prize['kind'], x: number, y: number, s: number): void {
    this.prizes.push({ kind, x, y, s });
  }

  /** A curved row of beams through these points. */
  private curve(look: Beam['look'], points: Point[], ra: number, rb: number): void {
    for (let i = 1; i < points.length; i++) {
      const n = points.length - 1;
      this.beam(look, points[i - 1]!, points[i]!, lerp(ra, rb, (i - 1) / n), lerp(ra, rb, i / n));
    }
  }

  private arch(look: Beam['look'], x: number, y: number, s: number, wide: number, tall: number, r: number, lean = 0): void {
    this.curve(look, Array.from({ length: 7 }, (_, i) => {
      const a = (i / 6) * Math.PI;
      return { x: x + Math.cos(a) * wide, y: y + Math.sin(a) * tall, s: s + Math.sin(a) * lean };
    }), r, r);
  }

  /** A tunnel of hoops with the best thing in it. Tight, and worth it. */
  private tunnel(x: (s: number) => number, y: number, from: number, hoops: number, r: number, prize: Prize['kind']): void {
    for (let i = 0; i < hoops; i++) {
      const s = from + i * 26, cx = x(s);
      const ring = Array.from({ length: 9 }, (_, k) => ({ x: cx + Math.cos((k / 8) * 6.283) * r, y: y + Math.sin((k / 8) * 6.283) * r, s }));
      this.curve('hull', ring, 1.7, 1.7);
      this.put('shard', cx, y, s + 13);
      if (i % 2) this.put('ore', cx + r * 0.5, y - r * 0.45, s + 7);
    }
    const s = from + hoops * 26;
    this.put(prize, x(s), y, s);
  }

  /** Lowers the ground until there is room to fly at this height. */
  private carve(x: number, y: number, s: number, r: number): void {
    const reach = Math.ceil((r + 30) / CELL), ci = Math.round((x + EDGE) / CELL), cj = Math.round(s / CELL);
    for (let j = -reach; j <= reach; j++) for (let i = -reach; i <= reach; i++) {
      const q = ci + i;
      if (q < 0 || q >= COLS) continue;
      const k = ((((cj + j) % ROWS) + ROWS) % ROWS) * COLS + q;
      const away = Math.hypot(q * CELL - EDGE - x, (cj + j) * CELL - s);
      this.heights[k] = Math.min(this.heights[k]!, y - r + Math.max(0, away - r - 4) * 2.6);
    }
  }

  /** Makes sure every prize can be reached, whatever the land does. */
  private settle(): void {
    for (const p of this.prizes) if (p.kind === 'core' || p.kind === 'echo') this.carve(p.x, p.y, p.s, 10);
    for (const p of this.prizes) {
      p.y = Math.max(p.y, this.height(p.x, p.s) + 6);
      const top = this.roof(p.x, p.s) - 6;
      if (p.y > top) p.y = top;
    }
    const free = this.prizes.filter((p) => !this.beams.some((b) => b.look !== 'fall' && Math.abs(b.a.s - p.s) < 60 && gapTo(b.a, b.b, b.ra, b.rb, p.x, p.y, p.s).gap < 1));
    this.prizes.splice(0, this.prizes.length, ...free);
  }

  /** A trunk and three wide tiers of leaves, taller than a tower block. */
  private tree(x: number, s: number, tall: number): void {
    const y = this.height(x, s);
    this.beam('rock', { x, y: y - 5, s }, { x: x + 3, y: y + tall * 0.9, s }, tall * 0.06, tall * 0.03);
    for (const [at, wide] of [[0.5, 0.36], [0.7, 0.28], [0.88, 0.18]] as const) this.beam('leaf', { x: x + at * 3, y: y + tall * at, s }, { x: x + at * 3, y: y + tall * (at + 0.17), s }, tall * wide, tall * wide * 0.25);
  }

  /** A rock that hangs in the air, green on top, with water falling off its side. */
  private island(x: number, y: number, s: number, wide: number): void {
    this.beam('rock', { x: x + wide * 0.2, y: y - wide * 1.5, s }, { x, y, s }, 1.5, wide);
    this.beam('rock', { x: x - wide * 0.5, y: y - wide * 0.8, s: s + 4 }, { x: x - wide * 0.4, y: y - 1, s: s + 4 }, 1, wide * 0.5);
    this.beam('fall', { x: x + wide * 0.7, y: -2, s: s - wide * 0.6 }, { x: x + wide * 0.7, y: y - 0.5, s: s - wide * 0.6 }, 2.6, 1.3);
    if (wide > 12) for (const [a, b] of [[-0.35, 0.1], [0.3, -0.3]] as const) {
      this.beam('rock', { x: x + a * wide, y: y - 1, s: s + b * wide }, { x: x + a * wide, y: y + wide * 0.7, s: s + b * wide }, 0.9, 0.5);
      this.beam('leaf', { x: x + a * wide, y: y + wide * 0.45, s: s + b * wide }, { x: x + a * wide, y: y + wide, s: s + b * wide }, wide * 0.32, 0.4);
    }
  }

  private shallows(): void {
    const r = this.rng;
    for (let k = 0; k < 34; k++) {
      const x = r.range(-SIDE, SIDE), s = r.range(330, 960);
      if (Math.abs(x) > 24 && this.height(x, s) > 1) this.tree(x, s, r.range(38, 74));
    }
    for (let k = 0; k < 14; k++) {
      const x = r.range(-SIDE, SIDE), s = r.range(300, 900);
      if (Math.abs(x) > 30) this.beam('rock', { x, y: -8, s }, { x: x + r.range(-6, 6), y: r.range(26, 60), s }, r.range(8, 14), r.range(4, 9));
    }
    this.arch('rock', 0, -4, 640, 34, 44, 6);
    this.arch('rock', 60, -4, 760, 26, 40, 5);
  }

  private hollow(): void {
    const r = this.rng;
    for (let k = 0; k < 64; k++) {
      const x = r.range(-SIDE + 20, SIDE - 20), s = r.range(2490, 3270), low = this.height(x, s), high = this.roof(x, s);
      if (high > OPEN || high - low < 24) continue;
      const kind = Math.min(...[0, 1, 2].map((i) => Math.abs(x - passage(i, s)))) < 13 ? 0.35 : r.next();
      // Columns, hanging teeth, and crystals that light the dark.
      if (kind < 0.24) this.beam('rock', { x, y: low - 4, s }, { x: x + r.range(-8, 8), y: high + 5, s: s + r.range(-5, 5) }, r.range(3.5, 6), r.range(4, 7));
      else if (kind < 0.42) this.beam('rock', { x, y: high + 4, s }, { x, y: high - r.range(12, 26), s }, r.range(4, 7), 0.5);
      else {
        const n = 3 + Math.floor(r.next() * 3);
        for (let i = 0; i < n; i++) this.beam('crystal', { x, y: low - 2, s }, { x: x + r.range(-13, 13), y: low + r.range(9, 25), s: s + r.range(-9, 9) }, r.range(1.4, 2.8), 0.3);
        this.put(r.next() < 0.3 ? 'ore' : 'shard', x + 8, low + 15, s);
        this.put('shard', x + 9, low + 14, s + 13);
      }
    }
    for (let i = 0; i < 3; i++) for (let s = 2500; s < 3260; s += 19) this.put(s % 95 < 19 ? 'ore' : 'shard', passage(i, s), 16 + Math.sin(s * 0.021 + i) * 8, s);
    this.put('core', -58, 14, 2790);
    this.put('core', 190, 16, 3080);
  }

  private canyon(): void {
    const r = this.rng;
    for (let i = 0; i < 3; i++) {
      for (let s = 1080 + i * 50; s < 2400; s += r.range(95, 165)) {
        const x = river(i, s), w = riverWidth(i, s) + 14, y = r.range(8, 40);
        // Fallen stone across the river, high or low, or a needle in the middle.
        if (r.next() < 0.66) this.beam('rock', { x: x - w, y: y + r.range(-8, 8), s: s + r.range(-9, 9) }, { x: x + w, y: y + r.range(-8, 8), s: s + r.range(-9, 9) }, r.range(2.5, 4.6), r.range(2.5, 4));
        else this.beam('rock', { x: x + r.range(-6, 6), y: -8, s }, { x: x + r.range(-8, 8), y: r.range(30, 55), s: s + r.range(-6, 6) }, 5, 1.4);
      }
      // Shards lie against the walls. That is the lesson of the canyon.
      for (let s = 1050; s < 2430; s += 15) {
        const side = Math.sin(s * 0.011 + i * 2) > 0 ? 1 : -1;
        if (Math.abs(Math.sin(s * 0.011 + i * 2)) < 0.35) continue;
        this.put(s % 60 < 15 ? 'ore' : 'shard', river(i, s) + side * (riverWidth(i, s) - 1.5), 13 + Math.sin(s * 0.02 + i) * 7, s);
      }
    }
    this.tunnel((s) => river(0, s), 20, 1900, 7, 12, 'core');
    this.put('core', river(2, 1700), 9, 1700);
    this.arch('rock', river(2, 1700), 0, 1700, 9, 17, 2.4);
  }

  private bones(): void {
    const r = this.rng;
    for (let i = 0; i < 3; i++) {
      let n = 0;
      for (let s = 3420 + i * 15; s < 5330; s += 44, n++) {
        // Each beast tapers to a tail, and there are gaps between them.
        const body = (n % 14) / 14;
        if (body > 0.86) continue;
        const size = lerp(1.25, 0.62, body), x = spine(i, s), y = this.height(x, s) - 3;
        const wide = 19 * size, tall = 33 * size;
        for (const side of [1, -1]) {
          this.curve('bone', [0, 0.3, 0.62, 0.92].map((t) => ({ x: x + side * wide * Math.cos(t * 1.5) * (1 + t * 0.12), y: y + tall * Math.sin(t * 1.62), s: s + t * 13 })), 2.6 * size, 1.1);
        }
        this.beam('bone', { x, y: y + 1, s: s - 3 }, { x: spine(i, s + 40), y: y + 1, s: s + 37 }, 3.4 * size, 2.9 * size);
        this.put(n % 7 === 3 ? 'ore' : 'shard', x, y + 12 * size, s + 6);
        this.put('shard', x + Math.sin(n * 0.8) * wide * 0.55, y + 14 * size, s + 28);
      }
    }
    for (let k = 0; k < 46; k++) {
      const x = r.range(-SIDE, SIDE), s = r.range(3450, 5300);
      this.beam('bone', { x, y: -4, s }, { x: x + r.range(-16, 16), y: r.range(24, 62), s: s + r.range(-14, 14) }, r.range(3, 5.5), 0.8);
    }
    this.tunnel((s) => spine(1, s), 19, 4860, 5, 10.5, 'core');
  }

  private city(): void {
    const r = this.rng;
    const tops: Point[] = [];
    for (let s = 5480; s < 7520; s += 46) {
      for (let x = -SIDE + 15; x < SIDE; x += 44) {
        if (r.next() > 0.52) continue;
        const at = { x: x + r.range(-13, 13), s: s + r.range(-15, 15) };
        // An avenue runs through, wide enough to breathe.
        if (Math.abs(at.x - Math.sin(at.s * 0.004) * 70) < 13) continue;
        const tall = r.range(28, 118), wide = r.range(4.5, 8.5);
        const falls = tall > 58 && r.next() < 0.36 ? (at.x > Math.sin(at.s * 0.004) * 70 ? -1 : 1) : 0;
        this.beam('tower', { ...at, y: -9 }, { ...at, y: tall }, wide, wide * 0.72, falls);
        if (!falls) tops.push({ ...at, y: tall });
      }
    }
    for (const a of tops) {
      const b = tops.find((t) => t !== a && Math.abs(t.s - a.s) < 26 && t.x > a.x && t.x - a.x < 62);
      if (!b || r.next() < 0.45) continue;
      const y = Math.min(a.y, b.y) * r.range(0.3, 0.85);
      this.beam('tower', { ...a, y }, { ...b, y: y + r.range(-5, 5) }, 2.3);
      this.put('shard', (a.x + b.x) / 2, y - 5, (a.s + b.s) / 2);
      this.put('shard', (a.x + b.x) / 2, y - 5, (a.s + b.s) / 2 + 12);
      if (r.next() < 0.4) this.put('ore', (a.x + b.x) / 2, y + 5, (a.s + b.s) / 2);
    }
    this.tunnel((s) => 128 + Math.sin(s * 0.012) * 9, 24, 6350, 8, 11, 'core');
    this.tunnel((s) => -150 + Math.sin(s * 0.01) * 12, 15, 7020, 6, 10, 'core');
  }

  private sea(): void {
    const r = this.rng;
    for (let k = 0; k < 44; k++) {
      const x = r.range(-SIDE, SIDE), s = r.range(7700, 9050), wide = r.range(12, 24);
      this.arch('rock', x, -6, s, wide, wide * r.range(1.3, 2.1), r.range(3, 4.8), r.range(-12, 12));
      for (let i = -2; i <= 2; i++) this.put(i === 0 ? 'ore' : 'shard', x, 9, s + i * 12);
    }
    for (let k = 0; k < 20; k++) {
      const x = r.range(-SIDE + 25, SIDE - 25), s = r.range(7640, 9040), y = r.range(36, 74), wide = r.range(9, 23);
      this.island(x, y, s, wide);
      // The richest line runs along the underside, close to the rock.
      for (let i = 0; i < 5; i++) this.put(i === 2 ? 'ore' : 'shard', x + wide * 0.75, Math.max(9, y - wide * 1.1), s - 24 + i * 12);
    }
    this.put('core', 40, 17, 8230);
    // The fixed secret. Same place every lap, far out by the cliffs, barely a ship wide.
    this.tunnel((s) => -252 + Math.sin(s * 0.02) * 4, 11, 8420, 6, 7.5, 'echo');
  }

  private lair(): void {
    for (let k = 0; k < 18; k++) {
      const s = 9350 + k * 108, side = k % 2 ? 1 : -1, x = side * (72 + ((k * 37) % 50));
      this.beam('rock', { x, y: -5, s }, { x: x - side * 24, y: 58 + ((k * 23) % 30), s: s + 12 }, 8, 1.6);
      this.put('shard', x - side * 26, 26, s + 4);
      this.put('ore', x - side * 24, 34, s + 10);
    }
  }

  /** Beams near this point along the lap. */
  near(s: number, each: (b: Beam, index: number) => void): void {
    for (const i of this.chunks[Math.floor(along(s) / 100)]!) each(this.beams[i]!, i);
  }
  chunk(c: number): readonly number[] { return this.chunks[((c % 120) + 120) % 120]!; }
}
