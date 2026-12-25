import * as THREE from 'three/webgpu';
import { Rng } from '../sim/rng';
import type { Vec3 } from '../sim/track';
import { PALETTE } from './look';

// Every shape in the world, carved in code. Sizes are in metres. Each shape's
// zero is the point it is placed by: the main top of a cliff, the deck of a
// bridge, the middle of a gate. +z faces the player.

export type ShapeName =
  | 'mesa' | 'bluff' | 'island' | 'spires' | 'keep' | 'column' | 'arch' | 'ring' | 'bay' | 'shard' | 'banner' | 'fall';

export interface Shape {
  geometry: THREE.BufferGeometry;
  min: Vec3;
  max: Vec3;
}

type Tone = readonly [number, number, number];
type Outline = readonly (readonly [number, number])[];

/** A colour as a multiple of the rock colour, which is what the paint uses. */
function tone(hex: number, gain = 1): Tone {
  const c = new THREE.Color(hex);
  const rock = new THREE.Color(PALETTE.rock);
  return [(c.r / rock.r) * gain, (c.g / rock.g) * gain, (c.b / rock.b) * gain];
}

const ROCK: Tone = [1, 1, 1];
const WARM = tone(PALETTE.rockWarm, 0.92);
const RUIN = tone(PALETTE.ruin, 0.86);
const MOSS = tone(0x46604f, 1.2);
const LEAF = tone(0x34503f, 0.95);
/** Thin edges that catch the sun. They do the work of an ink line. */
const LIP = tone(0xb77a80);
const DARK: Tone = [0.5, 0.46, 0.62];

/** One slice of a stack of stone: its top and bottom, and how wide it is. */
type Layer = readonly [top: number, bottom: number, width: number];

interface Stone {
  sides?: number;
  /** 0 is a clean cut, 0.3 is badly chipped. */
  rough?: number;
  /** Turns the outline, in radians. */
  turn?: number;
  tone?: Tone;
  top?: Tone;
  lip?: number;
  /** How much of the bright edge has crumbled away, 0 to 1. */
  worn?: number;
  /** 0 is round, 1 is square. */
  square?: number;
  /** Cuts every other corner in, for deep upright cracks. */
  crack?: number;
}

/** Collects hard-edged triangles, each with its own flat colour. */
class Chisel {
  private readonly positions: number[] = [];
  private readonly colours: number[] = [];
  private readonly uvs: number[] = [];
  readonly rng: Rng;

  constructor(seed: number) {
    this.rng = new Rng(seed);
  }

  tri(a: Vec3, b: Vec3, c: Vec3, t: Tone): void {
    this.positions.push(...a, ...b, ...c);
    for (let i = 0; i < 3; i++) this.colours.push(...t);
  }

  quad(a: Vec3, b: Vec3, c: Vec3, d: Vec3, t: Tone): void {
    this.tri(a, b, c, t);
    this.tri(a, c, d, t);
  }

  /** The same colour, a little lighter or darker, so faces look hand cut. */
  vary(t: Tone, by = 0.13): Tone {
    const k = this.rng.range(1 - by, 1 + by);
    return [t[0] * k, t[1] * k, t[2] * k];
  }

  outline(x: number, z: number, rx: number, rz: number, { sides = 7, rough = 0.16, turn = 0, square = 0.6, crack = 0 }: Stone): Outline {
    return Array.from({ length: sides }, (_, i) => {
      const a = ((i + 0.5 + this.rng.range(-rough, rough)) / sides) * Math.PI * 2 + turn;
      const c = Math.cos(a), s = Math.sin(a);
      const r = (this.rng.range(1 - rough, 1) * (i % 2 ? 1 - crack : 1)) / Math.max(Math.abs(c), Math.abs(s)) ** square;
      return [x + c * r * rx * 0.86, z + s * r * rz * 0.86] as const;
    });
  }

  /** The band of faces between two outlines, one above the other. */
  skin(upper: Outline, top: number, lower: Outline, bottom: number, face: (side: number) => Tone): void {
    upper.forEach((p, i) => {
      const j = (i + 1) % upper.length;
      const q = upper[j]!, r = lower[j]!, o = lower[i]!;
      this.quad([p[0], top, p[1]], [q[0], top, q[1]], [r[0], bottom, r[1]], [o[0], bottom, o[1]], face(i));
    });
  }

  cap(ring: Outline, y: number, t: Tone, up = true): void {
    const at = (i: number): Vec3 => [ring[i]![0], y, ring[i]![1]];
    for (let i = 1; i < ring.length - 1; i++) {
      if (up) this.tri(at(0), at(i + 1), at(i), t);
      else this.tri(at(0), at(i), at(i + 1), t);
    }
  }

  /** Slabs of stone on top of each other. Wider ones make ledges and overhangs. */
  stack(x: number, z: number, rx: number, rz: number, layers: readonly Layer[], stone: Stone = {}): void {
    const { tone: base = ROCK, top = MOSS, lip = 0.9, worn = 0.3, crack = 0 } = stone;
    const shape = this.outline(x, z, rx, rz, stone);
    const grow = (k: number, wobble: number): Outline => shape.map(([px, pz]) => {
      const w = k * this.rng.range(1 - wobble, 1 + wobble);
      return [x + (px - x) * w, z + (pz - z) * w] as const;
    });
    layers.forEach(([from, to, width], i) => {
      const wall = grow(width, (stone.rough ?? 0.16) * 0.3);
      const inset = 1 - (lip * 0.8) / Math.min(rx, rz);
      const edge = wall.map(([px, pz]) => [x + (px - x) * inset, z + (pz - z) * inset] as const);
      const warmth = this.rng.range(0, 0.5);
      const strata: Tone = [0, 1, 2].map((n) => base[n]! + (WARM[n]! - 1) * base[n]! * warmth) as unknown as Tone;
      if (i === 0 || width > layers[i - 1]![2]) this.cap(edge, from, i === 0 ? this.vary(top, 0.08) : this.vary(strata));
      this.skin(edge, from, wall, from - lip, () => (this.rng.next() < worn + (i ? 0.35 : 0) ? this.vary(strata) : this.vary(LIP, 0.25)));
      // One side of each crack sits in shade, which gives the cliff its depth.
      this.skin(wall, from - lip, wall, to, (side) => this.vary(strata.map((v) => v * (side % 2 ? 1 + crack : 1 - crack * 2.2)) as unknown as Tone, 0.15));
      if (i < layers.length - 1 && width > layers[i + 1]![2]) this.cap(wall, to, DARK, false);
    });
  }

  /** Torn rock hanging under something: facets that close to a rough point. */
  root(x: number, z: number, rx: number, rz: number, rings: readonly (readonly [y: number, width: number])[], stone: Stone = {}): void {
    const shape = this.outline(x, z, rx, rz, stone);
    const drift = [this.rng.range(-0.12, 0.12) * rx, this.rng.range(-0.12, 0.12) * rz] as const;
    const cut = rings.map(([, width], n) => shape.map(([px, pz]) => {
      const w = width * this.rng.range(0.84, 1.1);
      return [x + (px - x) * w + drift[0] * n, z + (pz - z) * w + drift[1] * n] as const;
    }));
    for (let n = 0; n < rings.length - 1; n++) {
      this.skin(cut[n]!, rings[n]![0], cut[n + 1]!, rings[n + 1]![0], () => this.vary(ROCK, 0.2));
    }
    this.cap(cut[cut.length - 1]!, rings[rings.length - 1]![0], DARK, false);
  }

  /** A chipped lump that narrows to a point at each end. */
  gem(x: number, y: number, z: number, r: number, h: number, t: Tone, sides = 5, squash = 1, whole = true): void {
    const { rng } = this;
    const mid = this.outline(x, z, r, r * squash, { sides, rough: 0.22, turn: rng.range(0, 6), square: 0 });
    const high = mid.map(([px, pz]) => [x + (px - x) * 0.72, z + (pz - z) * 0.72] as const);
    const low = mid.map(([px, pz]) => [x + (px - x) * 0.62, z + (pz - z) * 0.62] as const);
    this.cap(high, y + h * 0.42, this.vary(t));
    this.skin(high, y + h * 0.42, mid, y + h * 0.12, () => this.vary(t));
    this.skin(mid, y + h * 0.12, low, y - h * 0.34, () => this.vary(t));
    if (!whole) return;
    const tip = [[x + rng.range(-0.2, 0.2) * r, z] as const];
    this.skin(low, y - h * 0.34, low.map(() => tip[0]!), y - h * 0.5, () => this.vary(t));
  }

  /** Low scrub on a flat top, so cliffs read as huge. */
  scrub(x: number, y: number, z: number, spread: number, count: number): void {
    for (let i = 0; i < count; i++) {
      const r = this.rng.range(1.1, 2.6);
      this.gem(x + this.rng.range(-spread, spread), y + r * 0.4, z + this.rng.range(-spread, spread), r, r * 1.5, LEAF, 5, 1, false);
    }
  }

  box(x: number, y: number, z: number, w: number, h: number, d: number, t: Tone): void {
    const ring: Outline = [[x + w / 2, z - d / 2], [x + w / 2, z + d / 2], [x - w / 2, z + d / 2], [x - w / 2, z - d / 2]];
    this.cap(ring, y + h / 2, t);
    this.skin(ring, y + h / 2, ring, y - h / 2, () => this.vary(t));
    this.cap(ring, y - h / 2, DARK, false);
  }

  /** A tall ruin that steps in as it climbs. */
  tower(x: number, z: number, r: number, top: number, bottom: number, tiers: number, stone: Stone = {}): void {
    const { rng } = this;
    const layers: Layer[] = [];
    let y = top;
    for (let i = 0; i < tiers; i++) {
      const next = i === tiers - 1 ? bottom : y - (top - bottom) * rng.range(0.1, 0.24);
      layers.push([y, next, 0.42 + (0.58 * i) / Math.max(1, tiers - 1)]);
      y = next;
    }
    this.stack(x, z, r, r, layers, { sides: 5, rough: 0.1, tone: RUIN, top: RUIN, lip: 0.6, ...stone });
  }

  sheet(width: number, drop: number, rows: number, z: (v: number) => number, t: (v: number) => Tone, tail = 0): void {
    for (let i = 0; i < rows; i++) {
      const a = i / rows, b = (i + 1) / rows;
      for (const side of [-1, 1]) {
        // The middle hangs lower than the corners, like a cut pennant.
        const l = side < 0 ? -width / 2 : 0, r = side < 0 ? 0 : width / 2;
        const y = (v: number, x: number): number => -v * drop + (v === 1 ? tail * (Math.abs(x) * 2 / width) : 0);
        const at = (v: number, x: number): Vec3 => [x, y(v, x), z(v)];
        this.quad(at(a, l), at(b, l), at(b, r), at(a, r), t((a + b) / 2));
        const u = (x: number): number => x / width + 0.5;
        this.uvs.push(u(l), a, u(l), b, u(r), b, u(l), a, u(r), b, u(r), a);
      }
    }
  }

  finish(): Shape {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.positions, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.colours, 3));
    const count = this.positions.length / 3;
    while (this.uvs.length < count * 2) this.uvs.push(0);
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uvs, 2));
    g.computeBoundingBox();
    const { min, max } = g.boundingBox!;
    return { geometry: g, min: min.toArray(), max: max.toArray() };
  }
}

/** Where water leaves the mesa, so a waterfall can be hung there. */
export const MESA_LIP = { x: 0, y: -0.3, z: 17.4 } as const;

/** A table cliff: cracked walls under thin slabs that jut out unevenly. */
function mesa(): Shape {
  const c = new Chisel(11);
  const wall = { sides: 12, crack: 0.13, rough: 0.12, square: 0.75, worn: 0.45 };
  const slab = { sides: 9, rough: 0.32, square: 0.6, lip: 0.7 };
  c.stack(0, 0, 25, 16, [[-3, -44, 0.97], [-44, -130, 1.07]], wall);
  c.stack(-1, 0, 24, 17, [[0, -3.4, 1.08]], slab);
  c.stack(-13, -5, 14, 11, [[5, 1.6, 1.06], [1.6, -4, 0.94]], slab);
  c.stack(-17, -8, 8, 7, [[11, 7.4, 1.08], [7.4, 2, 0.9]], { ...slab, sides: 7 });
  // Shoulders at other heights, so the outline steps down.
  c.stack(23, 3, 11, 13, [[-15, -18.5, 1.12], [-18.5, -60, 0.95], [-60, -130, 1.08]], { ...wall, sides: 10 });
  c.stack(-24, 9, 9, 9, [[-27, -30, 1.14], [-30, -76, 0.95], [-76, -130, 1.1]], { ...wall, sides: 10 });
  c.stack(27, 13, 6, 6, [[-41, -44, 1.16], [-44, -130, 1]], { ...wall, sides: 8 });
  // Ledges and fallen slabs stuck to the face.
  c.stack(13, 12, 9, 6, [[-10, -12.4, 1], [-12.4, -17, 0.6]], slab);
  c.stack(-13, 13, 7, 5, [[-19, -21.4, 1], [-21.4, -27, 0.55]], slab);
  c.stack(15, 15, 6, 4, [[-33, -35.6, 1], [-35.6, -42, 0.5]], slab);
  c.scrub(3, 0, 7, 11, 4);
  c.scrub(-17, 11, -8, 5, 3);
  c.scrub(24, -15, 4, 7, 3);
  c.scrub(-25, -27, 10, 5, 2);
  return c.finish();
}

/** A tall fractured stack with a broken roof hanging over one side. */
function bluff(): Shape {
  const c = new Chisel(23);
  const wall = { sides: 12, crack: 0.16, rough: 0.14, square: 0.6, worn: 0.45 };
  const slab = { sides: 9, rough: 0.36, square: 0.5, lip: 0.7 };
  c.stack(0, 0, 14, 12, [[-3, -58, 0.92], [-58, -170, 1.12]], wall);
  c.stack(4, -1, 17, 12, [[0, -3.2, 1.05], [-3.2, -8, 0.9]], slab);
  c.stack(6, -6, 9, 8, [[12, 8.5, 1.1], [8.5, -2, 0.88]], { ...slab, sides: 7 });
  c.stack(-13, 5, 8, 8, [[-31, -34, 1.14], [-34, -90, 0.94], [-90, -170, 1.1]], { ...wall, sides: 9 });
  c.stack(13, 7, 7, 7, [[-52, -55, 1.16], [-55, -170, 1]], { ...wall, sides: 9 });
  // The overhang: slabs that step outwards with nothing underneath.
  c.stack(-14, -1, 16, 10, [[3, 0, 1.06], [0, -5, 0.8]], slab);
  c.root(-12, -2, 11, 9, [[-5, 0.9], [-12, 0.6], [-22, 0.2]], { sides: 7 });
  c.stack(11, 5, 7, 6, [[-22, -24.6, 1.05], [-24.6, -31, 0.6]], slab);
  c.scrub(4, 0, 6, 6, 3);
  c.scrub(-17, 3, -2, 6, 4);
  c.scrub(6, 12, -6, 4, 2);
  return c.finish();
}

/** A floating island: flat and green above, torn rock below, a ruin on top. */
function island(): Shape {
  const c = new Chisel(37);
  const slab = { sides: 12, rough: 0.16, square: 0.25, lip: 0.8 };
  const torn = { sides: 12, rough: 0.2, square: 0.2, crack: 0.14 };
  c.stack(0, 0, 28, 19, [[0, -3.4, 1.05], [-3.4, -7, 0.96]], slab);
  c.root(1, 0, 27, 18, [[-7, 0.98], [-13, 0.86], [-23, 0.56], [-36, 0.27], [-52, 0.05]], torn);
  c.stack(-16, -2, 14, 12, [[4.4, 1, 1.06], [1, -2, 0.95]], { ...slab, sides: 9 });
  c.root(-17, 3, 13, 11, [[-3, 1], [-14, 0.8], [-26, 0.42], [-37, 0.08]], { ...torn, sides: 9 });
  c.root(16, -2, 12, 10, [[-6, 1], [-15, 0.74], [-27, 0.34], [-34, 0.06]], { ...torn, sides: 8 });
  c.tower(-14, -5, 4, 27, 3, 3);
  c.tower(-7, -8, 2.6, 15, 0, 2);
  c.tower(-20, -6, 2.4, 13, 3, 2);
  c.scrub(-17, 4.4, 4, 6, 4);
  c.scrub(12, 0, 3, 9, 6);
  return c.finish();
}

/** A far-off ruined skyline: slim towers on one base. */
function spires(): Shape {
  const c = new Chisel(53);
  const { rng } = c;
  const plan = [[0, 0, 5.4, 58], [-9, 3, 3.6, 30], [8, -2, 4, 38], [15, 3, 2.8, 12], [-16, -2, 3, 14], [4, 6, 2.6, 18], [-4, -6, 3, 42]] as const;
  for (const [x, z, r, top] of plan) {
    c.tower(x, z, r, top, -120, 5, { sides: 5, turn: rng.range(0, 6) });
    // A thin mast on the tallest ones.
    if (top > 28) c.stack(x + r * 0.1, z, r * 0.16, r * 0.16, [[top + r * 3.2, top - 1, 1]], { sides: 4, tone: RUIN, top: RUIN, lip: 0.15 });
  }
  c.stack(-1, 0, 21, 9, [[-24, -30, 1.05], [-30, -120, 0.94]], { sides: 9, tone: RUIN });
  return c.finish();
}

/** One great ruined tower with ribs, a split crown and dark slits. */
function keep(): Shape {
  const c = new Chisel(61);
  const cut = { sides: 8, rough: 0.04, tone: RUIN, top: RUIN, square: 0.55, lip: 0.7 };
  c.stack(0, 0, 9, 9, [[0, -5, 1.1], [-5, -34, 0.9], [-34, -39, 1.12], [-39, -84, 1], [-84, -90, 1.2], [-90, -170, 1.1]], cut);
  c.stack(-3.4, 1, 3.6, 5, [[16, 12, 1.1], [12, -1, 0.9]], { ...cut, sides: 5 });
  c.stack(4, -2, 3, 4.4, [[8, 5, 1.1], [5, -1, 0.9]], { ...cut, sides: 5 });
  c.stack(-4, -3, 1.4, 1.6, [[27, 14, 1]], { ...cut, sides: 4 });
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    const x = Math.cos(a) * 9.6, z = Math.sin(a) * 9.6;
    c.stack(x, z, 2.6, 2.6, [[-22 - i * 5, -25 - i * 5, 1.15], [-25 - i * 5, -170, 1]], { ...cut, sides: 5 });
  }
  for (const x of [-3.2, 0, 3.2]) {
    for (const [y, h] of [[-20, 18], [-60, 26]] as const) for (const z of [-1, 1]) c.box(x, y, z * (y < -40 ? 9 : 8.1), 1, h, 1.4, DARK);
  }
  return c.finish();
}

/** An old column with a wide head. The colonnades are made of these. */
function column(): Shape {
  const c = new Chisel(71);
  const cut = { sides: 8, rough: 0.03, tone: RUIN, top: RUIN, square: 0.2, lip: 0.35 };
  c.stack(0, 0, 3.4, 3.4, [[0, -2.4, 1.25], [-2.4, -4.6, 1.02], [-4.6, -40, 0.74], [-40, -42.5, 0.95], [-42.5, -120, 0.82]], cut);
  c.stack(0.6, -0.4, 2.4, 2.2, [[2.6, -0.2, 1]], { ...cut, sides: 6, rough: 0.2 });
  return c.finish();
}

/** Half the clear space inside a gate, in metres, at normal size. */
export const GATE_CLEAR = { x: 17, y: 18 } as const;

/**
 * Sweeps a stepped stone band along a line in the gate's own plane. `out` is
 * the outward direction at each point. The far side is never seen, so it is
 * left open.
 */
function band(c: Chisel, line: readonly (readonly [x: number, y: number, ox: number, oy: number])[], thick: number, deep: number): void {
  const rim = [[0, -deep * 0.7], [0, deep * 0.7], [thick * 0.22, deep * 0.7], [thick * 0.24, deep], [thick * 0.9, deep], [thick, deep * 0.8], [thick, -deep]] as const;
  for (let i = 0; i < line.length - 1; i++) {
    const stone = c.vary(RUIN, 0.1);
    for (let k = 0; k < rim.length - 1; k++) {
      const at = (p: (typeof line)[number], q: (typeof rim)[number]): Vec3 => [p[0] + p[2] * q[0], p[1] + p[3] * q[0], q[1]];
      const t = k === 0 ? WARM : k === 2 || k === 4 ? LIP : k === 1 ? DARK : stone;
      c.quad(at(line[i]!, rim[k]!), at(line[i]!, rim[k + 1]!), at(line[i + 1]!, rim[k + 1]!), at(line[i + 1]!, rim[k]!), c.vary(t, 0.07));
    }
  }
}

/** A great round arch on two legs that run down into the haze. */
function arch(): Shape {
  const c = new Chisel(83);
  const r = 22.5, y0 = 9;
  const line: [number, number, number, number][] = [[r, -90, 1, 0], [r, -40, 1, 0], [r, y0, 1, 0]];
  for (let i = 1; i < 16; i++) {
    const a = (i / 16) * Math.PI;
    line.push([Math.cos(a) * r, y0 + Math.sin(a) * r, Math.cos(a), Math.sin(a)]);
  }
  line.push([-r, y0, -1, 0], [-r, -40, -1, 0], [-r, -90, -1, 0]);
  band(c, line, 7.5, 4.2);
  for (const side of [-1, 1]) {
    c.box(side * (r + 4), y0 - 1, 0, 9.6, 3, 10, RUIN);
    c.box(side * (r + 4), -42, 0, 10.4, 5, 11, RUIN);
  }
  // Broken masonry left standing on the crown.
  c.stack(r + 3, 0, 5, 4, [[34, 31, 1.1], [31, 10, 0.95]], { sides: 5, tone: RUIN });
  c.stack(-r - 5, 0, 4, 4, [[24, 21, 1.1], [21, 8, 0.95]], { sides: 5, tone: RUIN });
  c.box(0, y0 + r + 4.5, 0, 6, 9, 10, RUIN);
  return c.finish();
}

/** A ring gate with a bite out of it. Huge ones frame whole stretches of sky. */
function ring(): Shape {
  const c = new Chisel(97);
  const r = 26.4, sides = 32;
  const line: [number, number, number, number][] = [];
  for (let i = 0; i <= sides - 4; i++) {
    const a = ((i + 5.5) / sides) * Math.PI * 2;
    line.push([Math.cos(a) * r, Math.sin(a) * r, Math.cos(a), Math.sin(a)]);
  }
  band(c, line, 6.2, 3.2);
  for (const n of [1, 9, 17, 25]) {
    const [x, y, ox, oy] = line[n]!;
    c.box(x + ox * 4.4, y + oy * 4.4, 0, 6.4, 6.4, 8, RUIN);
  }
  // Pieces of the missing part, still hanging in place.
  for (const [n, k] of [[2.4, 3.6], [3.7, 4.4]] as const) {
    const a = (n / sides) * Math.PI * 2;
    c.gem(Math.cos(a) * (r + k), Math.sin(a) * (r + k), 0, 1.9, 5, RUIN);
  }
  return c.finish();
}

/** One arch of a bridge, with the pier at its left end. Bays join in a row. */
export const BAY_LENGTH = 44;

function bay(): Shape {
  const c = new Chisel(101);
  const half = BAY_LENGTH / 2, open = half - 3, deep = 3.6, steps = 10;
  const curve = (i: number): readonly [number, number] => {
    const a = Math.PI * (i / steps);
    return [Math.cos(a) * open, -21 + Math.sin(a) * 16];
  };
  for (let i = 0; i < steps; i++) {
    const [x0, y0] = curve(i), [x1, y1] = curve(i + 1);
    for (const z of [deep, -deep]) {
      const face: [Vec3, Vec3, Vec3, Vec3] = [[x1, -3, z], [x1, y1, z], [x0, y0, z], [x0, -3, z]];
      if (z < 0) face.reverse();
      c.quad(...face, c.vary(RUIN, 0.08));
    }
    c.quad([x0, y0, deep], [x1, y1, deep], [x1, y1, -deep], [x0, y0, -deep], c.vary(WARM, 0.08));
  }
  c.box(0, -1.9, 0, BAY_LENGTH + 0.6, 2.4, 9.6, RUIN);
  for (const z of [-4.5, 4.5]) c.box(0, 0, z, BAY_LENGTH + 0.6, 1.5, 0.8, LIP);
  const cut = { sides: 6, rough: 0.05, tone: RUIN, top: RUIN, square: 0.7, lip: 0.5 };
  c.stack(-half, 0, 3.6, 5.4, [[-3, -20, 1], [-20, -24, 1.25], [-24, -120, 1]], cut);
  c.box(-half, 1.6, 0, 3, 4.6, 10.4, RUIN);
  return c.finish();
}

function shard(): Shape {
  const c = new Chisel(113);
  c.gem(0, 0, 0, 2.4, 10, ROCK, 6, 0.8);
  c.gem(1.5, -1, 0.6, 1.4, 6, ROCK, 5);
  return c.finish();
}

/** A long cloth on a dark pole. The shader makes it sway. */
export const BANNER_DROP = 30;

function banner(): Shape {
  const c = new Chisel(127);
  const cloth: Tone = [1, 1, 1];
  c.sheet(5, BANNER_DROP, 8, () => 0, (v) => (v < 0.13 ? [0.55, 0.5, 0.6] : c.vary(cloth, 0.05)), 3);
  c.box(0, 0.2, 0, 6.6, 0.7, 0.7, [0.2, 0.3, 0.6]);
  return c.finish();
}

export const FALL_DROP = 74;

/** A sheet of water that curls over the lip, then drops. */
function fall(): Shape {
  const c = new Chisel(131);
  c.sheet(15, FALL_DROP, 8, (v) => (v === 0 ? -1.6 : 0), () => [1, 1, 1]);
  return c.finish();
}

const MAKERS: Record<ShapeName, () => Shape> = { mesa, bluff, island, spires, keep, column, arch, ring, bay, shard, banner, fall };
const made = new Map<ShapeName, Shape>();

/** Each shape is carved once and shared by every run. */
export function shapeOf(name: ShapeName): Shape {
  let shape = made.get(name);
  if (!shape) made.set(name, (shape = MAKERS[name]()));
  return shape;
}
export const SHAPES = Object.keys(MAKERS) as ShapeName[];
