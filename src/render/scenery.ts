import { clamp } from '../sim/maths';
import { Rng, subSeed } from '../sim/rng';
import type { Frame, Route, Track, Vec3 } from '../sim/track';
import { boxOnFrame, placeUpright, tipBox, type Box } from './boxes';
import { BAY_LENGTH, MESA_LIP, shapeOf, type ShapeName } from './shapes';

/** Nothing solid stands closer than this to any route, measured sideways. */
export const KEEP_OUT = 17;
/** A little extra, because the track is checked at points, not everywhere. */
const MARGIN = 0.8;
const CHECK_STEP = 4;

export type Character = 'canyon' | 'islands' | 'city' | 'viaducts';
const CHARACTERS: readonly Character[] = ['canyon', 'islands', 'city', 'viaducts'];

export interface Piece {
  shape: ShapeName;
  box: Box;
  tint: number;
  /** The part of the track it stands beside. */
  from: number;
  to: number;
  /** How far it drifts up and down, in metres. */
  bob: number;
}

export interface Stretch {
  start: number;
  end: number;
  character: Character;
  pieces: Piece[];
}

/** A point on a route, seen from above: world x and z. */
type Spot = readonly [x: number, z: number];

interface Placing {
  scale?: number | Vec3;
  /** Turn from facing the player, in radians. */
  yaw?: number;
  tint?: number;
}

/** Slight shifts in the stone, from cool to rusty. White leaves it as is. */
const STONE = [0xffffff, 0xf2e6ff, 0xffe9e2, 0xe2dcff, 0xffdcd2] as const;
const CLOTH = [0xffffff, 0xffd8d8, 0xffc4cc] as const;

/** How far past the view the next stretch is started, and must be finished. */
const START_EARLY = 340;
const FINISH_EARLY = 150;
/** Pieces placed per frame, so a new stretch never causes a stutter. */
const PER_FRAME = 2;

/**
 * The world beside the track. It is only for show and never affects play. Each
 * stretch has its own character, built bit by bit before it comes into view.
 */
export class Scenery {
  private stretches: Stretch[] = [];
  private builder: Builder | null = null;
  private built = 0;
  private bag: Character[] = [];
  private last: Character | null = null;
  private readonly plan = new Map<number, readonly Spot[]>();

  constructor(private readonly track: Track, private readonly seed: number) {}

  *between(from: number, to: number): Iterable<Piece> {
    for (const stretch of this.stretchesBetween(from, to)) {
      for (const p of stretch.pieces) if (p.to > from && p.from < to) yield p;
    }
  }

  /** Pieces can reach past the ends of their stretch, so near ones count too. */
  stretchesBetween(from: number, to: number): readonly Stretch[] {
    while (this.stretches.length === 0 || this.stretches[this.stretches.length - 1]!.end < to + START_EARLY) this.grow();
    const next = this.stretches[this.stretches.length - 1]!;
    this.builder!.work(next.start < to + FINISH_EARLY ? Infinity : PER_FRAME);
    while (this.stretches[0]!.end < from - 400) this.stretches.shift();
    return this.stretches;
  }

  private grow(): void {
    const rng = new Rng(subSeed(this.seed, 1000 + this.built++));
    const start = this.stretches[this.stretches.length - 1]?.end ?? -40;
    // Every four stretches use all four characters, and none repeats at once.
    if (this.bag.length === 0) this.bag = [...CHARACTERS];
    const options = this.bag.filter((c) => c !== this.last);
    const character = rng.pick(options.length ? options : this.bag);
    this.bag.splice(this.bag.indexOf(character), 1);
    this.last = character;
    const stretch: Stretch = { start, end: start + rng.range(620, 960), character, pieces: [] };
    this.builder?.work(Infinity);
    this.builder = new Builder(this.track, rng, stretch, this.plan);
    this.stretches.push(stretch);
    for (const i of this.plan.keys()) if (i * CHECK_STEP < start - 700) this.plan.delete(i);
  }
}

/** Fills one stretch, a few pieces at a time. */
class Builder {
  private readonly jobs: (() => void)[] = [];
  private done = 0;

  constructor(
    private readonly track: Track, private readonly rng: Rng, private readonly stretch: Stretch,
    /** Route centres already worked out, shared between stretches. */
    private readonly plan: Map<number, readonly Spot[]>,
  ) {
    this.skyline();
    this[stretch.character]();
    this.divide();
  }

  work(count: number): void {
    for (; count > 0 && this.done < this.jobs.length; count--) this.jobs[this.done++]!();
  }

  // The four characters.

  /** High walls on both sides, water, and arches cut through. */
  private canyon(): void {
    const { rng } = this;
    for (const side of [-1, 1] as const) {
      this.along(34, 62, (s) => {
        const tall = rng.next() < 0.42;
        if (tall) this.beside('bluff', s, side, rng.range(18, 27), rng.range(18, 66), { scale: this.size(0.8, 1.15), yaw: rng.range(-0.9, 0.9) });
        else this.cliff(s, side, rng.range(18, 26), rng.range(-26, 18), rng.range(0.6, 1), 0.5);
      }, side * 15);
      this.along(66, 104, (s) => this.cliff(s, side, rng.range(48, 66), rng.range(10, 62), rng.range(1, 1.5), 0.65));
    }
    this.along(190, 300, (s) => this.gate('arch', s));
    this.shards(26, 0.7);
    this.along(150, 260, (s) => this.beside('island', s, rng.pick([-1, 1]), rng.range(26, 44), rng.range(58, 96), { scale: rng.range(0.5, 0.8), yaw: rng.range(-1, 1) }));
  }

  /** Open sky: floating islands above and below, rings, and little else. */
  private islands(): void {
    const { rng } = this;
    this.along(44, 78, (s) => {
      const side = rng.pick([-1, 1] as const);
      const big = rng.next() < 0.45;
      this.beside('island', s, side, rng.range(18, 34), big ? rng.range(22, 60) : rng.range(-34, 6), { scale: big ? rng.range(0.9, 1.35) : rng.range(0.42, 0.75), yaw: rng.range(-1.2, 1.2) });
    });
    this.along(70, 120, (s) => this.beside('island', s, rng.pick([-1, 1]), rng.range(60, 90), rng.range(-30, 90), { scale: rng.range(1.2, 2), yaw: rng.range(-1, 1) }));
    this.along(170, 280, (s) => this.gate('ring', s));
    this.shards(13, 1);
  }

  /** A drowned city: colonnades, keeps and banners. */
  private city(): void {
    const { rng } = this;
    this.along(210, 300, (s) => {
      // Columns march in step for a while, then stop.
      const count = Math.floor(rng.range(4, 8));
      const top = rng.range(8, 30);
      const sides = rng.pick([[-1, 1], [-1, 1], [1], [-1]] as const);
      for (let i = 0; i < count; i++) {
        for (const side of sides) {
          const broken = rng.next() < 0.25 ? rng.range(-26, -8) : 0;
          const p = this.beside('column', s + i * 25, side, 18, top + broken, { scale: [1.1, 1, 1.1] });
          if (p && !broken && i % 2 === 0) this.banner(p, s + i * 25, 0, -5, 5.2, rng.range(0.7, 1));
        }
      }
    });
    for (const side of [-1, 1] as const) {
      this.along(62, 118, (s) => {
        const p = this.beside('keep', s, side, rng.range(20, 38), rng.range(10, 74), { scale: rng.range(0.75, 1.1), yaw: rng.range(-0.4, 0.4) });
        if (p && rng.next() < 0.6) this.banner(p, s, 0, -42, 11.4, rng.range(1, 1.5));
      }, side * 20);
      this.along(70, 110, (s) => this.beside('spires', s, side, rng.range(44, 64), rng.range(-34, 6), { scale: rng.range(0.7, 1), yaw: rng.range(-1.5, 1.5) }));
    }
    this.along(230, 340, (s) => (rng.next() < 0.5 ? this.gate('arch', s) : this.crossing(s)));
    this.shards(34, 0.6);
  }

  /** Long bridges on tall piers, running beside and over the track. */
  private viaducts(): void {
    const { rng } = this;
    this.along(230, 340, (s) => this.crossing(s), 0, 60);
    this.along(260, 380, (s) => this.runAlong(s, rng.pick([-1, 1]), rng.range(20, 38), rng.range(-22, 10)));
    for (const side of [-1, 1] as const) {
      this.along(95, 160, (s) => this.cliff(s, side, rng.range(24, 50), rng.range(-30, 22), rng.range(0.7, 1.15), 0.7));
      this.along(130, 210, (s) => this.beside('spires', s, side, rng.range(36, 60), rng.range(-40, 0), { scale: rng.range(0.7, 1.1), yaw: rng.range(-1.5, 1.5) }));
    }
    this.shards(24, 0.8);
  }

  /** Far shapes that every stretch shares, half lost in the haze. */
  private skyline(): void {
    const { rng } = this;
    const c = this.stretch.character;
    for (const side of [-1, 1] as const) {
      this.along(60, 105, (s) => {
        const x = rng.range(82, 128);
        const yaw = rng.range(-1.5, 1.5);
        const pick = rng.next();
        if (c === 'canyon' && pick < 0.55) this.beside('mesa', s, side, x, rng.range(20, 90), { scale: rng.range(1.5, 2.1), yaw });
        else if (pick < 0.3) this.beside('keep', s, side, x, rng.range(40, 110), { scale: rng.range(1.2, 1.7), yaw });
        else if (pick < 0.8) this.beside('spires', s, side, x, rng.range(-30, 34), { scale: rng.range(1.1, 1.7), yaw });
        else this.beside('island', s, side, x, rng.range(30, 110), { scale: rng.range(1.4, 2.2), yaw });
      }, side * 25);
    }
    // One colossal ring now and then. The whole flight path fits inside it.
    if (rng.next() < (c === 'islands' ? 0.9 : 0.4)) {
      this.jobs.push(() => this.gate('ring', rng.range(this.stretch.start + 260, this.stretch.end - 80), rng.range(3.2, 4.2)));
    }
  }

  /** Between the two routes of a fork stands something worth flying around. */
  private divide(): void {
    const { rng } = this;
    this.along(58, 96, (s) => {
      const room = this.track.separation(s) / 2 - KEEP_OUT - 2;
      if (room < 14) return;
      const shape = rng.pick(['bluff', 'mesa', 'island', 'keep', 'spires'] as const);
      const { min, max } = shapeOf(shape);
      const wide = Math.max(max[0], -min[0], max[2], -min[2]);
      this.add(shape, this.track.frame(s, 0), 0, rng.range(-24, 44), { scale: clamp(room / wide, 0.4, 1.5), yaw: rng.range(-0.4, 0.4) }, s);
    });
  }

  // Ways of placing things.

  /** Lines up `make` along the stretch at uneven gaps. */
  private along(min: number, max: number, make: (s: number) => void, shift = 0, first = 0): void {
    const { start, end } = this.stretch;
    for (let s = start + first + shift + this.rng.range(0, min); s < end; s += this.rng.range(min, max)) this.jobs.push(() => make(s));
  }

  private size(min: number, max: number): Vec3 {
    const { rng } = this;
    const k = rng.range(min, max);
    return [k * rng.range(0.85, 1.2), k * rng.range(0.9, 1.1), k * rng.range(0.85, 1.2)];
  }

  private route(s: number, side: -1 | 1): Route {
    return this.track.separation(s) === 0 ? 0 : side;
  }

  /**
   * Stands a shape beside the track, on the outside of a fork. `x` is the
   * gap from the centre line to its nearest edge. If a bend brings the track
   * too close, the piece moves out, and if that fails it is left out.
   */
  private beside(shape: ShapeName, s: number, side: -1 | 1, x: number, y: number, placing: Placing = {}): Piece | null {
    const { min, max } = shapeOf(shape);
    const k = scaleOf(placing);
    const yaw = placing.yaw ?? 0;
    const c = Math.cos(yaw), q = Math.sin(yaw);
    // How far the turned shape reaches back towards the track.
    let reach = Infinity;
    for (const px of [min[0], max[0]]) for (const pz of [min[2], max[2]]) reach = Math.min(reach, side * (px * k[0] * c - pz * k[2] * q));
    const f = this.track.frame(s, this.route(s, side));
    for (let push = 0; push < 5; push++) {
      const p = this.add(shape, f, side * (x + push * 9 - reach), y, placing, s);
      if (p) return p;
    }
    return null;
  }

  private add(shape: ShapeName, f: Frame, x: number, y: number, placing: Placing, s: number): Piece | null {
    const box = placeUpright(f, x, y, placing.yaw ?? 0, scaleOf(placing));
    return this.isClear(shape, box, s) ? this.keepPiece(shape, box, s, placing.tint) : null;
  }

  private keepPiece(shape: ShapeName, box: Box, s: number, tint: number = this.rng.pick(STONE), bob = 0): Piece {
    const { radius } = footprint(shape, box);
    const piece: Piece = { shape, box, tint, from: s - radius, to: s + radius, bob };
    this.stretch.pieces.push(piece);
    return piece;
  }

  /** A table cliff, sometimes with water falling off its front. */
  private cliff(s: number, side: -1 | 1, x: number, y: number, k: number, wet: number): void {
    const { rng } = this;
    const falls = rng.next() < wet;
    const yaw = falls ? rng.range(-0.1, 0.4) * side : rng.range(-1.4, 1.4);
    const scale: Vec3 = [k * rng.range(0.9, 1.15), k, k];
    const p = this.beside('mesa', s, side, x, y, { scale, yaw });
    if (!p || !falls) return;
    const wide = rng.range(0.7, 1.25);
    this.hang(p, s, wide, rng.range(0.8, 1.1));
  }

  private hang(cliff: Piece, s: number, wide: number, long: number): void {
    const b = cliff.box;
    const { x, y, z } = MESA_LIP;
    const at = [0, 1, 2].map((n) => b[9 + n]! + b[n]! * x + b[3 + n]! * y + b[6 + n]! * z) as Vec3;
    const box = Float64Array.of(
      b[0]! * wide, b[1]!, b[2]! * wide, 0, b[4]! * long, 0, b[6]!, b[7]!, b[8]!, ...at,
    );
    if (this.isClear('fall', box, s)) this.keepPiece('fall', box, s, 0xffffff);
  }

  /** Hangs a cloth on the front of something, `x`, `y`, `z` from its middle. */
  private banner(on: Piece, s: number, x: number, y: number, z: number, k: number): void {
    const b = on.box;
    const box = Float64Array.from(b);
    for (const o of [0, 3, 6]) {
      const n = k / Math.hypot(b[o]!, b[o + 1]!, b[o + 2]!);
      for (let i = o; i < o + 3; i++) box[i]! *= n;
    }
    for (let i = 0; i < 3; i++) box[9 + i]! += b[i]! * x + b[3 + i]! * y + b[6 + i]! * z;
    this.keepPiece('banner', box, s, this.rng.pick(CLOTH));
  }

  /** Broken rock hanging in the air. The small near ones sell the speed. */
  private shards(gap: number, most: number): void {
    const { rng } = this;
    this.along(gap * 0.5, gap * 1.5, (s) => {
      const near = rng.next() < 0.5;
      const k = near ? rng.range(0.25, 0.6) * most : rng.range(0.7, 2.4) * most;
      const side = rng.pick([-1, 1] as const);
      const f = this.track.frame(s, this.route(s, side));
      const x = near ? rng.range(21, 30) : rng.range(32, 90);
      const box = tipBox(placeUpright(f, side * x, near ? rng.range(-26, 26) : rng.range(-30, 90), rng.range(0, 6), [k, k, k]), rng.range(-0.5, 0.5), rng.range(-0.5, 0.5));
      if (this.isClear('shard', box, s)) this.keepPiece('shard', box, s, undefined, rng.range(0.4, 1.4));
    });
  }

  // Things the track flies through.

  /** Gates stand square to the track, so the clear space inside is exact. */
  private gate(shape: 'arch' | 'ring', s: number, k = 1): void {
    if (s < 90) return;
    const apart = this.track.separation(s);
    const wide = shapeOf(shape).max[0] * k;
    // Too close to where the routes part or meet.
    if (apart > 0 && apart < wide + KEEP_OUT + 14) return;
    if (apart > 0 && k > 1) return;
    if (k > 1 && this.track.separation(s + 90) + this.track.separation(s - 90) > 0) return;
    for (const route of apart > 0 ? ([-1, 1] as const) : ([0] as const)) {
      if (route !== 0 && this.rng.next() < 0.4) continue;
      const f = this.track.frame(s, route);
      const deep = k > 1 ? k * 0.7 : 1;
      const p = this.keepPiece(shape, boxOnFrame(f, 0, 0, k, k, deep), s);
      if (shape === 'arch' && this.rng.next() < 0.6) for (const x of [-26.2, 26.2]) this.banner(p, s, x, 1, 5.4, 1);
    }
  }

  /** A bridge high over the track. Only where the track is joined and level. */
  private crossing(s: number): void {
    const { rng, track } = this;
    for (let n = 0; n < 6 && Math.abs(track.bank(s, 0)) > 0.16; n++) s += 14;
    if (s < 120 || Math.abs(track.bank(s, 0)) > 0.16 || track.separation(s - 60) + track.separation(s + 60) > 0) return;
    const f = track.frame(s);
    const k = 1.42;
    const deck = rng.range(48, 56);
    const yaw = rng.range(-0.28, 0.28);
    const tint = rng.pick(STONE);
    const middle = placeUpright(f, 0, deck, yaw, [k, k, 1.1]);
    this.keepPiece('bay', middle, s, tint);
    const bend = rng.range(0.03, 0.12) * rng.pick([-1, 1]);
    for (const way of [-1, 1] as const) this.chain(middle, way, Math.floor(rng.range(3, 7)), bend, s, tint);
  }

  /** A bridge that keeps the track company for a while, then breaks off. */
  private runAlong(s: number, side: -1 | 1, x: number, y: number): void {
    const { rng } = this;
    const f = this.track.frame(s, this.route(s, side));
    const k = rng.range(0.8, 1.15);
    const yaw = -Math.PI / 2 + side * rng.range(-0.02, 0.16);
    const first = placeUpright(f, side * (x + 6), y, yaw, [k, k, k]);
    if (!this.isClear('bay', first, s)) return;
    const tint = rng.pick(STONE);
    this.keepPiece('bay', first, s, tint);
    this.chain(first, 1, Math.floor(rng.range(5, 9)), rng.range(-0.07, 0.07), s, tint);
  }

  /** Adds bays end to end along a curve, stopping short of the track. */
  private chain(first: Box, way: -1 | 1, count: number, bend: number, s: number, tint: number): void {
    let b = first;
    for (let i = 0; i < count; i++) {
      const c = Math.cos(bend), q = Math.sin(bend) * way;
      const next = Float64Array.from(b);
      for (const o of [0, 6]) {
        next[o] = b[o]! * c - b[o + 2]! * q;
        next[o + 2] = b[o]! * q + b[o + 2]! * c;
      }
      for (const n of [9, 11]) next[n] = b[n]! + (way * BAY_LENGTH * (b[n - 9]! + next[n - 9]!)) / 2;
      const near = this.nearestTo(next, s);
      if (!this.isClear('bay', next, near)) return;
      this.keepPiece('bay', next, near, tint);
      b = next;
    }
  }

  /** How far along the track is level with this piece. */
  private nearestTo(box: Box, around: number): number {
    let best = around;
    let least = Infinity;
    for (let s = around - 420; s < around + 420; s += CHECK_STEP * 3) {
      const [x, z] = this.centres(s)[0]!;
      const d = Math.hypot(x - box[9]!, z - box[11]!);
      if (d < least) {
        least = d;
        best = s;
      }
    }
    return best;
  }

  /** Where the routes are at s, seen from above. */
  private centres(s: number): readonly Spot[] {
    const i = Math.round(s / CHECK_STEP);
    let spots = this.plan.get(i);
    if (!spots) {
      const at = i * CHECK_STEP;
      const routes: Route[] = this.track.separation(at) > 0 ? [0, -1, 1] : [0];
      spots = routes.map((r) => {
        const { pos } = this.track.frame(at, r);
        return [pos[0], pos[2]] as const;
      });
      this.plan.set(i, spots);
    }
    return spots;
  }

  /**
   * True if the shape's whole footprint, seen from above, stays out of the way
   * of every route it could possibly reach, not only the one it stands beside.
   */
  private isClear(shape: ShapeName, box: Box, s: number): boolean {
    const { min, max } = shapeOf(shape);
    const { x, z, radius } = footprint(shape, box);
    const need = KEEP_OUT + MARGIN;
    const upright = box[3] === 0 && box[5] === 0;
    const kx = Math.hypot(box[0]!, box[2]!), kz = Math.hypot(box[6]!, box[8]!);
    const [ox, oz] = this.centres(s)[0]!;
    const range = (Math.hypot(x - ox, z - oz) + radius + need) * 1.3;
    for (let at = s - range; at <= s + range; at += CHECK_STEP) {
      const spots = this.centres(at);
      // Beside a fork the middle line is empty, so only the routes count.
      for (let i = spots.length > 1 ? 1 : 0; i < spots.length; i++) {
        const [px, pz] = spots[i]!;
        const far = Math.hypot(px - x, pz - z);
        if (far > radius + need) continue;
        if (!upright) return false;
        const dx = px - box[9]!, dz = pz - box[11]!;
        const u = (dx * box[0]! + dz * box[2]!) / kx, v = (dx * box[6]! + dz * box[8]!) / kz;
        const gapU = Math.max(min[0] * kx - u, u - max[0] * kx, 0);
        const gapV = Math.max(min[2] * kz - v, v - max[2] * kz, 0);
        if (Math.hypot(gapU, gapV) < need) return false;
      }
    }
    return true;
  }
}

/** The circle that holds a piece, seen from above. */
function footprint(shape: ShapeName, box: Box): { x: number; z: number; radius: number } {
  const { min, max } = shapeOf(shape);
  const mid = [0, 1, 2].map((i) => (min[i]! + max[i]!) / 2);
  // Tipped pieces also spread by part of their height.
  const reach = [0, 1, 2].map((i) => ((max[i]! - min[i]!) / 2) * Math.hypot(box[i * 3]!, box[i * 3 + 2]!));
  const across = (n: 0 | 2): number => box[9 + n]! + mid[0]! * box[n]! + mid[1]! * box[3 + n]! + mid[2]! * box[6 + n]!;
  return { x: across(0), z: across(2), radius: Math.hypot(reach[0]!, reach[2]!) + reach[1]! };
}

function scaleOf({ scale = 1 }: Placing): Vec3 {
  return typeof scale === 'number' ? [scale, scale, scale] : scale;
}
