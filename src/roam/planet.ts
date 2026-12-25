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

export type Place = 'coast' | 'canyon' | 'bones' | 'city' | 'sea' | 'lair' | 'home';
export const PLACES: readonly { id: Place; name: string; from: number; to: number }[] = [
  { id: 'coast', name: 'The Shallows', from: 0, to: 800 },
  { id: 'canyon', name: 'Knife Canyon', from: 800, to: 3300 },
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
export interface Beam { a: Point; b: Point; ra: number; rb: number; look: 'bone' | 'rock' | 'tower' | 'hull'; /** Which way it topples as you come near. */ falls: number }
export interface Prize extends Point { kind: 'shard' | 'ore' | 'core' | 'echo' }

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
/** The middle of each river through the canyon. They cross, so you can change your mind. */
export const river = (i: number, s: number): number =>
  [-165, 0, 170][i]! + Math.sin(s * TURN * 11 + i * 2.1) * 62 + Math.sin(s * TURN * 27 + i * 4) * 22;
const riverWidth = (i: number, s: number): number => 13 + noise(i * 900, s, 240, 5) * 17;
/** The backbone that each row of ribs follows. */
export const spine = (i: number, s: number): number => [-150, 10, 160][i]! + Math.sin(s * TURN * 9 + i * 1.7) * 55 + Math.sin(s * TURN * 31 + i) * 14;

const within = (s: number, from: number, to: number, ease: number): number => smoothstep(from - ease, from, s) * (1 - smoothstep(to, to + ease, s));

export class Planet {
  readonly heights = new Float32Array(COLS * ROWS);
  readonly beams: Beam[] = [];
  readonly prizes: Prize[] = [];
  private readonly chunks: number[][] = Array.from({ length: LAP / 100 }, () => []);
  private readonly rng = new Rng(77);

  constructor() {
    for (let j = 0; j < ROWS; j++) for (let i = 0; i < COLS; i++) this.heights[j * COLS + i] = this.shape(i * CELL - EDGE, j * CELL);
    this.canyon();
    this.bones();
    this.city();
    this.sea();
    this.lair();
    // Coins of the sea: a first easy line, so everyone learns that shards matter.
    for (let i = 0; i < 16; i++) this.put('shard', Math.sin(i * 0.35) * 22, 13 + Math.sin(i * 0.5) * 5, 260 + i * 22);
    this.beams.forEach((b, i) => {
      const from = Math.min(b.a.s, b.b.s) - 14, to = Math.max(b.a.s, b.b.s) + 14;
      for (let c = Math.floor(from / 100); c <= Math.floor(to / 100); c++) this.chunks[((c % 120) + 120) % 120]!.push(i);
    });
  }

  private shape(x: number, s: number): number {
    const mid = noise(x, s, 120, 2), small = noise(x, s, 40, 3), wide = noise(x, s, 400, 1);
    let h = (wide - 0.52) * 26 + (mid - 0.5) * 9 + (small - 0.5) * 3;
    const canyon = within(s, 1000, 3150, 190);
    if (canyon > 0) {
      let wall = 1;
      for (let i = 0; i < 3; i++) {
        const w = riverWidth(i, s);
        wall = Math.min(wall, smoothstep(w, w + 15, Math.abs(x - river(i, s))));
      }
      h = lerp(h, lerp(-6, 50 + mid * 19 + small * 5, wall), canyon);
    }
    const bones = within(s, 3400, 5300, 150);
    h = lerp(h, 3 + mid * 9 + Math.sin(x * 0.045 + s * 0.012 + wide * 6) * 3.5, bones);
    h = lerp(h, -3 + smoothstep(0.55, 0.8, mid) * 8, within(s, 5500, 7500, 150));
    h = lerp(h, -9 + smoothstep(0.7, 0.9, mid) * 14, within(s, 7650, 9000, 140));
    h = lerp(h, 1 + Math.max(0, Math.abs(x) - 120) * 0.22 + mid * 5, within(s, 9200, 11200, 160));
    // The range that closes the world in, on both sides.
    const range = smoothstep(SIDE - 30, EDGE - 10, Math.abs(x));
    return h + range * (70 + mid * 75);
  }

  /** Height of the solid ground, or the water if that is higher. */
  height(x: number, s: number): number {
    const u = clamp((x + EDGE) / CELL, 0, COLS - 1.001), v = along(s) / CELL;
    const i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j, k = ((j + 1) % ROWS) * COLS;
    const h = this.heights;
    return Math.max(0, lerp(lerp(h[j * COLS + i]!, h[j * COLS + i + 1]!, a), lerp(h[k + i]!, h[k + i + 1]!, a), b));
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

  private canyon(): void {
    const r = this.rng;
    for (let i = 0; i < 3; i++) {
      for (let s = 1080 + i * 50; s < 3080; s += r.range(95, 165)) {
        const x = river(i, s), w = riverWidth(i, s) + 14, y = r.range(8, 40);
        // Fallen stone across the river, high or low, or a needle in the middle.
        if (r.next() < 0.66) this.beam('rock', { x: x - w, y: y + r.range(-8, 8), s: s + r.range(-9, 9) }, { x: x + w, y: y + r.range(-8, 8), s: s + r.range(-9, 9) }, r.range(2.5, 4.6), r.range(2.5, 4));
        else this.beam('rock', { x: x + r.range(-6, 6), y: -8, s }, { x: x + r.range(-8, 8), y: r.range(30, 55), s: s + r.range(-6, 6) }, 5, 1.4);
      }
      // Shards lie against the walls. That is the lesson of the canyon.
      for (let s = 1050; s < 3100; s += 15) {
        const side = Math.sin(s * 0.011 + i * 2) > 0 ? 1 : -1;
        if (Math.abs(Math.sin(s * 0.011 + i * 2)) < 0.35) continue;
        this.put(s % 60 < 15 ? 'ore' : 'shard', river(i, s) + side * (riverWidth(i, s) - 1.5), 13 + Math.sin(s * 0.02 + i) * 7, s);
      }
    }
    this.tunnel((s) => river(0, s), 20, 2250, 7, 12, 'core');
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
