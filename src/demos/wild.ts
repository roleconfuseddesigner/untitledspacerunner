import type { Rng } from '../sim/rng';
import type { Block } from './flight';

// What stands in your way in the painted lands. Never a wall for its own sake:
// each one is something that belongs there, and each asks for a different move.
// Everything here is rules only. The drawing follows these shapes.

export type Thing = 'rock' | 'tree' | 'geyser' | 'fall' | 'bridge' | 'worm' | 'log' | 'island' | 'gate' | 'coil' | 'drum' | 'pylon' | 'strut' | 'leg' | 'works' | 'tower';
export const THINGS: Record<Thing, { name: string; /** Water and worms stay where they are when you hit them. */ breaks: boolean }> = {
  rock: { name: 'Rock', breaks: true }, tree: { name: 'A giant tree', breaks: true }, geyser: { name: 'A geyser', breaks: false }, fall: { name: 'A waterfall', breaks: false },
  bridge: { name: 'A bridge', breaks: true }, worm: { name: 'A void worm', breaks: false }, log: { name: 'A fallen tree', breaks: true }, island: { name: 'A floating rock', breaks: true }, gate: { name: 'An old gate', breaks: true },
  coil: { name: 'A copper coil', breaks: false }, drum: { name: 'A copper coil', breaks: false }, pylon: { name: 'An iron mast', breaks: false }, strut: { name: 'An iron leg', breaks: false },
  leg: { name: 'A giant’s foot', breaks: false }, works: { name: 'Its machinery', breaks: false }, tower: { name: 'A drowned tower', breaks: true },
};

/** A worm leaps out of the cloud on one side and dives back in on the other. */
export interface Worm { dir: 1 | -1; /** Metres up, at the top of its leap. */ top: number; /** How far along its leap the head is when you get there, from 0 to 1. */ lead: number; wide: number }
export const WORM = { r: 3.3, parts: 25, step: 0.0275, from: -20, run: 270 } as const;
/** Where one part of the worm is, when it is `d` metres ahead of you. `p` is how far along the leap it is. */
export function wormAt(w: Worm, d: number, i: number): { x: number; y: number; p: number; r: number; turn: number } {
  const p = w.lead - d / WORM.run - i * WORM.step, a = Math.PI * p, high = w.top - WORM.from;
  return {
    p, x: -w.dir * Math.cos(a) * w.wide, y: WORM.from + Math.sin(a) * high,
    // Thick in the middle, thin at the tail.
    r: WORM.r * (i > WORM.parts - 9 ? 0.3 + 0.7 * ((WORM.parts - i) / 9) : 1),
    turn: Math.atan2(Math.cos(a) * high, Math.sin(a) * w.wide * w.dir),
  };
}

/** Upright round things, and one that lies along the way. Exactly as round as they look. */
const UPRIGHT = new Set<Thing | undefined>(['coil', 'pylon', 'strut']);
/** Things the Standing Storm draws itself. */
export const METAL = new Set<Thing | undefined>(['coil', 'drum', 'pylon', 'strut']);

/** Room between a point and one thing. Below 0 is inside it. */
export function gapTo(b: Block, x: number, y: number, s: number): number {
  if (b.own) return b.own(x, y, s);
  const along = Math.max(b.s0 - s, s - b.s1, 0);
  if (b.worm) {
    let gap = Infinity;
    // It moves with your distance to it, so where it will be is never a guess.
    for (let i = 0; i < WORM.parts; i++) {
      const o = wormAt(b.worm, Math.max(-6, Math.min(6, (b.s0 + b.s1) / 2 - s)), i);
      if (o.p > 0 && o.p < 1) gap = Math.min(gap, Math.hypot(Math.hypot(o.x - x, o.y - y), along) - o.r);
    }
    return gap;
  }
  if (b.log) return Math.hypot((y - b.log.y - b.log.lean * x) * Math.cos(Math.atan(b.log.lean)), s - (b.s0 + b.s1) / 2) - b.log.r;
  const cx = (b.x0 + b.x1) / 2, r = (b.x1 - b.x0) / 2;
  if (UPRIGHT.has(b.kind)) return Math.hypot(Math.max(0, Math.hypot(x - cx, s - (b.s0 + b.s1) / 2) - r), Math.max(b.y0 - y, y - b.y1, 0));
  if (b.kind === 'drum') return Math.hypot(Math.max(0, Math.hypot(x - cx, y - (b.y0 + b.y1) / 2) - r), along);
  return Math.hypot(Math.max(b.x0 - x, x - b.x1, 0), Math.max(b.y0 - y, y - b.y1, 0), along);
}

type Scene = 'bridge' | 'worm' | 'geysers' | 'fall' | 'trees' | 'log' | 'islands' | 'gate' | 'headland' | 'ridge' | 'teeth' | 'coils' | 'drum' | 'pylons' | 'causeway' | 'archway' | 'spires' | 'street' | 'viaduct';
/** What each land deals. Every one comes up before any comes back. */
const DEALS: Scene[][] = [
  ['bridge', 'worm', 'geysers', 'fall', 'trees', 'log', 'islands', 'gate', 'headland', 'ridge'],
  ['geysers', 'islands', 'worm', 'geysers', 'headland', 'ridge', 'gate', 'islands', 'fall'],
  ['worm', 'trees', 'fall', 'log', 'geysers', 'trees', 'bridge', 'ridge', 'worm'],
  ['islands', 'gate', 'worm', 'bridge', 'islands', 'headland', 'log', 'geysers'],
  // The Drowned City, then the Standing Storm.
  ['causeway', 'archway', 'spires', 'street', 'viaduct', 'archway'],
  ['drum', 'coils', 'pylons', 'drum', 'gate', 'coils', 'pylons', 'bridge', 'coils', 'drum', 'ridge'],
];
/** The copper of the Standing Storm, in metres. */
export const COIL = { r: 5.6, low: 24, high: 34 } as const, DRUM = { r: 5.2, long: 62 } as const;
const CAVE: Scene[] = ['headland', 'ridge', 'teeth'];

export type Add = (kind: Thing, x0: number, x1: number, y0: number, y1: number, s: number, long: number, more?: Partial<Block>) => void;
export class Wild {
  private bag: Scene[];
  private last: Scene | '' = '';
  /** `first` opens with the easy, showy ones, so the first minute teaches without a word. */
  constructor(private readonly land: number, private readonly rng: Rng, first = false) { this.bag = first ? ['fall', 'bridge', 'worm', 'log', 'islands', 'headland', 'geysers'] : []; }
  /** Puts the next thing in your way at `s`. `w` is half the width there. */
  place(s: number, w: number, roof: number, cave: boolean, add: Add, hole: (x: number, y: number, s: number, r: number) => void): void {
    const { rng } = this, side = rng.next() < 0.5 ? -1 : 1, TALL = 62;
    let scene: Scene;
    const deep = { deep: true }, BED = -30;
    if (cave) scene = CAVE.filter((k) => k !== this.last)[Math.floor(rng.next() * (CAVE.includes(this.last as Scene) ? 2 : 3))]!;
    else {
      if (!this.bag.length) this.bag = DEALS[this.land % DEALS.length]!.map((k) => [rng.next(), k] as const).sort((a, b) => a[0] - b[0]).map(([, k]) => k);
      // Never the same twice running, even across two deals.
      const i = this.bag.findIndex((k) => k !== this.last);
      scene = this.bag.splice(Math.max(0, i), 1)[0]!;
    }
    this.last = scene;
    const across = (from: number, to: number): [number, number] => (side > 0 ? [from, to] : [-to, -from]);
    if (scene === 'causeway') {
      // A road just at the water. Hop over it, or slip under it between its piers.
      const y = rng.range(11, 14), off = rng.range(-5, 5);
      add('bridge', -w - 26, w + 26, y, y + 5.4, s, 8, deep);
      for (const k of [-0.55, 0.55]) add('bridge', off + k * w - 2.6, off + k * w + 2.6, BED, y, s + 1, 6, deep);
      if (rng.next() < 0.7) add('bridge', side * w * 0.3 - 3, side * w * 0.3 + 3, y + 5.4, y + rng.range(13, 20), s + 1, 6, deep);
    } else if (scene === 'archway') {
      // Half of the way through is under water.
      const r = rng.range(8.4, 9.6), x = rng.range(-w * 0.4, w * 0.4), y = 15, long = 8;
      for (const k of [-1, 1]) add('gate', x + k * (r + 3.2) - 3.2, x + k * (r + 3.2) + 3.2, BED, y + r, s, long, deep);
      add('gate', x - r - 9, x + r + 9, y + r, y + r + 5.4, s - 0.4, long + 0.8, deep);
      hole(x, y + 4.4, s + long / 2, r - 4);
    } else if (scene === 'spires') {
      // One sunk, one half drowned, one that still stands.
      const tops = [rng.range(5, 9), rng.range(22, 28), TALL].map((v) => [rng.next(), v] as const).sort((a, b) => a[0] - b[0]).map(([, v]) => v);
      for (const [i, k] of [-0.6, 0.04, 0.64].entries()) {
        const x = k * w + rng.range(-3, 3), r = rng.range(3, 4.2);
        add('tower', x - r, x + r, BED, tops[i]!, s + rng.range(0, 14), 8, deep);
      }
    } else if (scene === 'street') {
      // Sunken houses on both sides of a street, and a beam across it.
      const mid = rng.range(-6, 6), wide = rng.range(8.5, 10.5), top = rng.range(4, 8);
      add('tower', mid - wide - rng.range(10, 14), mid - wide, BED, top, s, 26, deep);
      add('tower', mid + wide, mid + wide + rng.range(10, 14), BED, rng.range(4, 8), s + rng.range(0, 8), 26, deep);
      add('bridge', mid - wide - 2, mid + wide + 2, 1.4, 5, s + 9, 5, deep);
      hole(mid, -4.6, s + 13, 5);
    } else if (scene === 'viaduct') {
      // High legs, a road above: through the arches, over the top, or along the bottom.
      const y = rng.range(24, 29), step = w * 0.66, off = rng.range(-0.5, 0.5) * step;
      add('bridge', -w - 26, w + 26, y, y + 6, s, 8, deep);
      for (const k of [-1, 0, 1]) add('bridge', off + k * step - 2.4, off + k * step + 2.4, BED, y, s + 1, 6, deep);
    } else if (scene === 'bridge') {
      // Duck under it, slip between its legs, or hop over.
      const y = rng.range(15, 25), leg = w * rng.range(0.46, 0.6), off = rng.range(-4, 4), long = 8;
      add('bridge', -w - 26, w + 26, y, y + 6.4, s, long);
      for (const k of [-1, 1]) {
        const x = off + k * leg;
        add('bridge', x - 2.6, x + 2.6, 0, y - 2.6, s + 1, long - 2);
        add('bridge', x - 5, x + 5, y - 2.6, y, s + 0.5, long - 1);
        if (rng.next() < 0.6) add('bridge', x - 2.4, x + 2.4, y + 6.4, y + rng.range(11, 17), s + 1, long - 2);
      }
    } else if (scene === 'worm') add('worm', -w - 30, w + 30, WORM.from, 46, s, 5, { worm: { dir: side, top: rng.range(19, 36), lead: rng.range(0.6, 0.98), wide: w + 9 } });
    else if (scene === 'geysers') {
      const n = w > 30 ? 4 : 3, open = Math.floor(rng.next() * (n + 1));
      // One place in the row stays quiet.
      for (let i = 0; i <= n; i++) if (i !== open) {
        const x = (-1 + (2 * (i + 0.5)) / (n + 1)) * w + rng.range(-2, 2);
        add('geyser', x - 3, x + 3, 0, TALL, s + rng.range(0, 14), 6);
      }
    } else if (scene === 'fall') {
      const [x0, x1] = across(rng.range(-5, 5), w + 8);
      add('fall', x0, x1, 0, TALL, s, 4);
    } else if (scene === 'trees') for (const k of [-0.62, 0, 0.62]) {
      const x = k * w + rng.range(-3.5, 3.5), r = rng.range(2.6, 3.9);
      add('tree', x - r, x + r, 0, TALL, s + rng.range(0, 16), 7);
    } else if (scene === 'log') {
      const y = rng.range(10, 26), lean = rng.range(0.05, 0.24) * side, r = rng.range(2.9, 3.7), far = Math.abs(lean) * w + r;
      add('log', -w - 14, w + 14, y - far, y + far, s, r * 2, { log: { y, lean, r } });
    } else if (scene === 'islands') for (const k of [-0.6, 0.05, 0.62]) {
      const x = k * w + rng.range(-3, 3), y = rng.range(12, 36), wide = rng.range(8, 11.5), at = s + rng.range(0, 18);
      add('island', x - wide, x + wide, y, y + 4.6, at, 12);
      add('island', x - wide * 0.55, x + wide * 0.55, y - rng.range(5, 8), y, at + 2, 8);
    } else if (scene === 'gate') {
      const r = 7.6, x = rng.range(-w * 0.4, w * 0.4), y = rng.range(14, 23), long = 7;
      for (const k of [-1, 1]) add('gate', x + k * (r + 2.9) - 2.9, x + k * (r + 2.9) + 2.9, 0, y + r, s, long);
      add('gate', x - r - 8, x + r + 8, y + r, y + r + 5.6, s - 0.4, long + 0.8);
      add('gate', x - r, x + r, 0, y - r, s + 0.6, long - 1.2);
      hole(x, y, s + long / 2, r);
    } else if (scene === 'coils') {
      // Two copper columns. Skim one, thread between, or go over.
      for (const k of [-1, 1]) {
        const x = k * w * rng.range(0.38, 0.5), r = COIL.r;
        add('coil', x - r, x + r, 0, rng.next() < 0.5 ? COIL.high : COIL.low, s + (k > 0 ? rng.range(0, 34) : 0), r * 2);
      }
    } else if (scene === 'drum') {
      // One long coil lying along the way, on two legs: the longest skim there is.
      const x = side * w * rng.range(0.18, 0.55), y = rng.range(16, 27), { r, long } = DRUM;
      add('drum', x - r, x + r, y - r, y + r, s, long);
      for (const at of [0.2, 0.8]) add('strut', x - 1.5, x + 1.5, 0, y - r + 0.4, s + long * at - 1.5, 3);
    } else if (scene === 'pylons') {
      const flip = rng.next() < 0.5 ? -1 : 1;
      // Two, with a wide way between them and outside them. A third only where there is room.
      for (const [i, k] of (w > 33 ? [-0.62, 0.04, 0.66] : [-0.42, 0.46]).entries()) {
        const x = flip * k * w + rng.range(-2, 2);
        add('pylon', x - 1.9, x + 1.9, 0, 66, s + i * 26, 3.8);
      }
    } else if (scene === 'headland') {
      const [x0, x1] = across(rng.range(-4, 6), w + 16);
      add('rock', x0, x1, 0, cave ? roof + 4 : TALL, s, rng.range(7, 13));
    } else if (scene === 'teeth') {
      const n = 4, from = -w - 6, wide = (2 * w + 12) / n;
      for (let i = 0; i < n; i++) add('rock', from + i * wide, from + (i + 1) * wide, rng.range(14, 23), roof + 6, s + rng.range(0, 5), 9);
    } else {
      // A broken ridge, high here and low there.
      const n = 5, from = -w - 6, wide = (2 * w + 12) / n, low = Math.floor(rng.next() * n);
      for (let i = 0; i < n; i++) add('rock', from + i * wide, from + (i + 1) * wide, 0, i === low ? rng.range(5, 8) : rng.range(10, cave ? 17 : 22), s + rng.range(0, 6), 10);
    }
  }
}
