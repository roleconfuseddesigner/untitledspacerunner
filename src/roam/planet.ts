import { clamp, lerp, smoothstep } from '../sim/maths';
import { Rng } from '../sim/rng';

/** Metres round the planet each way. Fly far enough and you are back home. */
export const WORLD = 4096;
export const CELLS = 512;
const CELL = WORLD / CELLS;
/** The planet never changes between runs, so players can learn it. */
const PLANET_SEED = 41;

export interface Spot { x: number; z: number }
export interface Rock extends Spot { r: number; h: number; look: number }

export const HOME: Spot = { x: 0, z: 0 };
export const LAIR: Spot = { x: 1150, z: -1050 };
/** The fixed secret: a wreck inside a ring of rock with one way in. */
export const HOLLOW: Spot = { x: -1240, z: -620 };
const HOLLOW_RING = 62;

/** Folds a distance so it is always the short way round the planet. */
export const wrap = (v: number): number => ((((v + WORLD / 2) % WORLD) + WORLD) % WORLD) - WORLD / 2;
export const between = (a: Spot, b: Spot): number => Math.hypot(wrap(a.x - b.x), wrap(a.z - b.z));
/** The copy of a fixed place that is nearest to you. */
export const nearestCopy = (p: Spot, to: Spot): Spot => ({ x: to.x + wrap(p.x - to.x), z: to.z + wrap(p.z - to.z) });

const hash = (x: number, y: number, k: number): number => {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(k, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};

function noise(u: number, v: number, cells: number, k: number): number {
  const x = u * cells, y = v * cells, x0 = Math.floor(x), y0 = Math.floor(y);
  const a = x - x0, b = y - y0;
  const s = a * a * (3 - 2 * a), t = b * b * (3 - 2 * b);
  const at = (i: number, j: number): number => hash((x0 + i) % cells, (y0 + j) % cells, k);
  return lerp(lerp(at(0, 0), at(1, 0), s), lerp(at(0, 1), at(1, 1), s), t);
}

/** Ground height, water below zero, and every rock. */
export class Planet {
  readonly heights = new Float32Array(CELLS * CELLS);
  readonly rocks: Rock[] = [];
  readonly ore: Spot[] = [];
  private readonly grid = new Map<number, Rock[]>();

  constructor() {
    for (let j = 0; j < CELLS; j++) for (let i = 0; i < CELLS; i++) this.heights[j * CELLS + i] = this.shape(i, j);
    this.scatter();
  }

  private shape(i: number, j: number): number {
    const u = i / CELLS, v = j / CELLS;
    const p = { x: i * CELL, z: j * CELL };
    const wide = noise(u, v, 6, 1), mid = noise(u, v, 16, 2), small = noise(u, v, 48, 3);
    let h = (wide - 0.4) * 46 + (mid - 0.5) * 22 + (small - 0.5) * 7;
    // Shelves: flat steps with steep sides, as if cut by old seas.
    const shelf = Math.floor(h / 13) * 13 + smoothstep(0.62, 1, (h / 13) - Math.floor(h / 13)) * 13;
    h = lerp(h, shelf, smoothstep(0.35, 0.7, noise(u, v, 5, 9)));
    const flat = (at: Spot, inner: number, outer: number, level: number): void => {
      h = lerp(level, h, smoothstep(inner, outer, between(p, at)));
    };
    flat(HOME, 70, 190, 7);
    flat(LAIR, 130, 250, 3);
    flat(HOLLOW, 50, 130, 9);
    return clamp(h, -16, 60);
  }

  /** Height of the ground or the water's surface, whichever is higher. */
  height(x: number, z: number): number {
    return Math.max(0, this.ground(x, z));
  }

  ground(x: number, z: number): number {
    const u = (wrap(x) + WORLD) / CELL, v = (wrap(z) + WORLD) / CELL;
    const i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j;
    const at = (p: number, q: number): number => this.heights[((j + q) % CELLS) * CELLS + ((i + p) % CELLS)]!;
    return lerp(lerp(at(0, 0), at(1, 0), a), lerp(at(0, 1), at(1, 1), a), b);
  }

  private scatter(): void {
    const r = new Rng(PLANET_SEED);
    const clear = (p: Spot, by: number): boolean => between(p, HOME) > 95 + by && between(p, LAIR) > 125 + by && between(p, HOLLOW) > 95 + by;
    const add = (x: number, z: number, size: number, tall: number): void => {
      this.rocks.push({ x: wrap(x), z: wrap(z), r: size, h: tall, look: r.next() });
    };
    for (let n = 0; n < 150; n++) {
      const x = r.range(0, WORLD), z = r.range(0, WORLD);
      if (!clear({ x, z }, 60)) continue;
      const big = r.next();
      // Groups, with one giant among smaller ones, look like places.
      for (let k = 0, many = 2 + Math.floor(r.next() * 4); k < many; k++) {
        const size = k === 0 ? 6 + big * 11 : r.range(2.5, 7);
        add(x + (k ? r.range(-46, 46) : 0), z + (k ? r.range(-46, 46) : 0), size, size * r.range(1.8, 3.8));
      }
    }
    for (let k = 1; k < 18; k++) {
      const a = (k / 18) * Math.PI * 2 + 0.6;
      add(HOLLOW.x + Math.cos(a) * HOLLOW_RING, HOLLOW.z + Math.sin(a) * HOLLOW_RING, 12.5, r.range(20, 32));
    }
    for (let k = 0; k < 9; k++) {
      const a = (k / 9) * Math.PI * 2;
      add(LAIR.x + Math.cos(a) * 118, LAIR.z + Math.sin(a) * 118, 7, r.range(34, 52));
    }
    for (const rock of this.rocks) {
      const key = this.key(rock.x, rock.z);
      const list = this.grid.get(key);
      if (list) list.push(rock);
      else this.grid.set(key, [rock]);
    }
    // Ore sits in small veins. There is more of it far from home.
    for (let n = 0; n < 420; n++) {
      const x = r.range(-WORLD / 2, WORLD / 2), z = r.range(-WORLD / 2, WORLD / 2);
      const far = between({ x, z }, HOME) / 2000;
      if (r.next() > 0.12 + far * 0.6 || !clear({ x, z }, 0)) continue;
      const turn = r.range(0, 6.28);
      for (let k = 0; k < 3; k++) {
        const p = { x: wrap(x + Math.cos(turn) * k * 7), z: wrap(z + Math.sin(turn) * k * 7) };
        if (!this.rockAt(p.x, p.z, 3)) this.ore.push(p);
      }
    }
  }

  private key(x: number, z: number): number {
    const i = Math.floor((wrap(x) + WORLD / 2) / 64), j = Math.floor((wrap(z) + WORLD / 2) / 64);
    return ((j + 64) % 64) * 64 + ((i + 64) % 64);
  }

  /** The rock that a circle here would touch, or null. */
  rockAt(x: number, z: number, r: number): Rock | null {
    for (let j = -1; j <= 1; j++) {
      for (let i = -1; i <= 1; i++) {
        for (const k of this.grid.get(this.key(x + i * 64, z + j * 64)) ?? []) {
          if (Math.hypot(wrap(x - k.x), wrap(z - k.z)) < k.r + r) return k;
        }
      }
    }
    return null;
  }
}
