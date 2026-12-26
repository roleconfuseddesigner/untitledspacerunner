import type * as THREE from 'three/webgpu';
import { Rng } from '../sim/rng';
import type { Vec3 } from '../sim/track';
import { Mason } from './mason';

// One machine of the Long March: a bell tower on two legs, high enough to fly
// under. Built in metres, with the water at nought and the way through along z.
// It is only something to look at for now. The legs will walk later.

/** What a face is made of. The painter reads it from the second mark. */
export const PLATE = 0, IRON = 1, LAMP = 2, CLOTH = 3, BRASS = 4, MOSS = 5;
/** From the middle to the inside of a foot. */
export const STRIDE = 36;

export class Smith extends Mason {
  /** A many-sided bar from one point to another, a different thickness at each end. */
  bar(a: Vec3, b: Vec3, ra: number, rb: number, stuff: number, { sides = 8, deep = 1, tone = 1, ends = true } = {}): this {
    const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]] as const, l = Math.hypot(...d) || 1, n = d.map((k) => k / l) as unknown as Vec3;
    // Two directions across the bar. `deep` stretches it along the way you fly.
    const up: Vec3 = Math.abs(n[1]) > 0.8 ? [1, 0, 0] : [0, 1, 0];
    const u0: Vec3 = [up[1] * n[2] - up[2] * n[1], up[2] * n[0] - up[0] * n[2], up[0] * n[1] - up[1] * n[0]], ul = Math.hypot(...u0), u = u0.map((k) => k / ul) as Vec3;
    const v: Vec3 = [n[1] * u[2] - n[2] * u[1], n[2] * u[0] - n[0] * u[2], n[0] * u[1] - n[1] * u[0]], upright = Math.abs(n[1]) > 0.8;
    const ring = (p: Vec3, r: number): Vec3[] => Array.from({ length: sides }, (_, i) => {
      const t = ((i + 0.5) / sides) * Math.PI * 2, c = Math.cos(t) * r * (upright ? deep : 1), s = Math.sin(t) * r * (upright ? 1 : deep);
      return [p[0] + u[0] * c + v[0] * s, p[1] + u[1] * c + v[1] * s, p[2] + u[2] * c + v[2] * s];
    });
    const x = ring(a, ra), y = ring(b, rb), heart = a.map((k, i) => (k + b[i]!) / 2) as Vec3;
    for (let i = 0; i < sides; i++) {
      const j = (i + 1) % sides, own = tone * this.rng.range(0.86, 1.1);
      this.face(x[i]!, x[j]!, y[j]!, heart, own, stuff);
      this.face(x[i]!, y[j]!, y[i]!, heart, own, stuff);
    }
    if (ends) for (const e of [x, y]) for (let i = 1; i < sides - 1; i++) this.face(e[0]!, e[i]!, e[i + 1]!, heart, tone, stuff);
    return this;
  }
  /** A box by its middle and its half sizes. */
  box(m: Vec3, h: Vec3, stuff: number, tone = 1, top = 1): this {
    const c = (x: number, y: number, z: number): Vec3 => [m[0] + x * h[0] * (y > 0 ? top : 1), m[1] + y * h[1], m[2] + z * h[2] * (y > 0 ? top : 1)];
    const p = [c(-1, -1, -1), c(1, -1, -1), c(1, -1, 1), c(-1, -1, 1), c(-1, 1, -1), c(1, 1, -1), c(1, 1, 1), c(-1, 1, 1)];
    for (const [a, b, d, e] of [[0, 1, 2, 3], [4, 5, 6, 7], [0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7]] as const) {
      this.face(p[a]!, p[b]!, p[d]!, m, tone, stuff);
      this.face(p[a]!, p[d]!, p[e]!, m, tone, stuff);
    }
    return this;
  }
  /** Rings stacked on an upright line, each a height, a width and what it is made of up to there. */
  turned(x: number, z: number, rings: readonly (readonly [y: number, r: number, stuff: number])[], sides: number): this {
    for (let i = 1; i < rings.length; i++) {
      const [y0, r0] = rings[i - 1]!, [y1, r1, stuff] = rings[i]!;
      if (Math.abs(y1 - y0) < 0.01) continue;
      this.bar([x, y0, z], [x, y1, z], r0, r1, stuff, { sides, ends: true });
    }
    return this;
  }
  bell(x: number, y: number, z: number, k: number): this {
    this.bar([x, y + 9 * k, z], [x, y + 26 * k, z], 0.7, 0.7, IRON, { sides: 5 });
    return this.turned(x, z, [[y, 6 * k, 4], [y + 1.4 * k, 5.6 * k, BRASS], [y + 6 * k, 3.9 * k, BRASS], [y + 9 * k, 3.1 * k, BRASS], [y + 10.6 * k, 1.2 * k, BRASS]], 12);
  }
  /** Hanging cloth, torn at the foot. */
  banner(x: number, y: number, z: number, wide: number, long: number): this {
    const N = 7;
    for (let i = 0; i < N; i++) {
      const a = x + wide * (i / N - 0.5), b = x + wide * ((i + 1) / N - 0.5), sag = (k: number): number => Math.sin(k * 0.9 + x) * 0.9, end = y - long * this.rng.range(0.68, 1), mid = y - long * 0.62;
      for (const [p, q, r, s] of [[[a, y, z], [b, y, z], [b, mid, z + sag(i + 1)], [a, mid, z + sag(i)]], [[a, mid, z + sag(i)], [b, mid, z + sag(i + 1)], [b, end + this.rng.range(0, 3), z + 1.5], [a, end, z + 1.5]]] as [Vec3, Vec3, Vec3, Vec3][]) for (const side of [-9, 9]) {
        const heart: Vec3 = [x, y, z + side];
        this.face(p, q, r, heart, 1, CLOTH);
        this.face(p, r, s, heart, 1, CLOTH);
      }
    }
    return this;
  }
}

export function walker(): THREE.BufferGeometry {
  const m = new Smith(new Rng(61)), { rng } = m;
  for (const side of [-1, 1]) {
    // One foot a step ahead of the other.
    const z0 = side * 13, X = (x: number): number => side * x, foot = STRIDE + 13;
    for (const toe of [-1, 1]) {
      m.box([X(foot) + toe * 6.4, 3, z0 - 5], [6, 5, 17], IRON, 0.9, 0.96);
      m.box([X(foot) + toe * 6.4, 11, z0 - 3], [6.2, 4, 14.5], PLATE, rng.range(0.9, 1.05), 0.74);
    }
    m.box([X(foot), 6, z0 + 15], [10, 7, 6], IRON, 1, 0.8);
    m.bar([X(foot) - 13, 17, z0 + 1], [X(foot) + 13, 17, z0 + 1], 5.6, 5.6, IRON, { sides: 10 });
    for (const e of [-1, 1]) m.bar([X(foot) + e * 13, 17, z0 + 1], [X(foot) + e * 14.4, 17, z0 + 1], 4.2, 3.6, PLATE, { sides: 10 });
    const hip: Vec3 = [X(24), 92, side * 2], ankle: Vec3 = [X(foot), 14, z0 + 1];
    const on = (t: number, out = 0, along = 0): Vec3 => [ankle[0] + (hip[0] - ankle[0]) * t + X(out), ankle[1] + (hip[1] - ankle[1]) * t, ankle[2] + (hip[2] - ankle[2]) * t + along];
    m.bar(on(0), on(1), 6.4, 7.4, IRON, { sides: 8 });
    // Armour in overlapping sleeves, each a little wider at the foot than the one above.
    for (const [a, b, ra, rb] of [[0.08, 0.27, 13.4, 10.6], [0.25, 0.43, 12.2, 10.4], [0.5, 0.66, 11.8, 9.6], [0.64, 0.8, 11, 9.4], [0.78, 0.93, 11.6, 10.6]] as const) {
      m.bar(on(a), on(b), ra, rb, PLATE, { sides: 10, deep: 1.16, tone: rng.range(0.88, 1.06) });
      m.bar(on(b - 0.012), on(b + 0.012), rb + 0.7, rb + 0.7, IRON, { sides: 10, deep: 1.16 });
    }
    // The knee, and the pistons that lift it.
    m.bar(on(0.465, -12), on(0.465, 12), 6.2, 6.2, IRON, { sides: 10 });
    for (const e of [-1, 1]) {
      m.bar(on(0.2, 0, e * 15), on(0.62, 0, e * 14), 2.6, 2.6, IRON, { sides: 7, tone: 1.5 });
      m.bar(on(0.55, 0, e * 14.2), on(0.95, 0, e * 13), 3.6, 3.6, IRON, { sides: 7 });
      m.box(on(0.35, e * 9, -12.5), [0.7, 2.4, 0.5], LAMP);
    }
    m.bar([X(12), 92, 0], [X(37), 92, 0], 11, 9, IRON, { sides: 10 });
  }
  // The belly you fly under: dark iron, beams and hanging things, with a few lamps.
  m.bar([0, 88, 0], [0, 102, 0], 22, 38, IRON, { sides: 14, deep: 1.1 });
  for (let i = 0; i < 9; i++) m.box([rng.range(-22, 22), rng.range(82, 90), rng.range(-24, 24)], [rng.range(1.5, 5), rng.range(2, 6), rng.range(2, 9)], IRON, rng.range(0.7, 1.4));
  for (let i = 0; i < 10; i++) m.box([rng.range(-25, 25), 87.4, rng.range(-22, 22)], [rng.range(0.5, 1.6), 0.4, 0.3], LAMP);
  m.bell(-13, 60, -20, 1.5).bell(6, 69, -8, 1);
  for (const [x, z, l] of [[-19, -18, 26], [17, -22, 20], [20, 12, 30], [-15, 16, 18]] as const) m.bar([x, 92, z], [x, 92 - l, z], 0.55, 0.55, IRON, { sides: 4 });
  // The tower: galleries of worn plate with dark floors between, and lamps behind them.
  m.turned(0, 0, [[100, 38, 0], [103, 42, PLATE], [110, 41, PLATE], [111, 37, IRON], [121, 36, IRON], [122, 41, PLATE], [128, 40, PLATE], [129, 34, IRON], [138, 33, IRON], [139, 37, PLATE], [144, 36, PLATE], [145, 28, IRON], [151, 27, IRON], [152, 30, PLATE], [156, 29, PLATE], [157, 14, IRON]], 16);
  for (const [y, r, n] of [[116, 37.5, 22], [133.5, 34.5, 18], [148, 28.4, 14]] as const) for (let i = 0; i < n; i++) {
    const a = ((i + rng.range(-0.2, 0.2)) / n) * Math.PI * 2, at = (k: number, h: number): Vec3 => [Math.cos(a) * r * k, y + h, Math.sin(a) * r * k];
    if (rng.next() < 0.34) m.bar(at(1, -1.8), at(1, 1.8), 1.1, 1.1, LAMP, { sides: 4 });
    else m.bar(at(1.03, -6), at(1.03, 6), 0.9, 0.9, rng.next() < 0.5 ? PLATE : IRON, { sides: 4, tone: 0.9 });
  }
  // Railings, masts and walkways, thin enough to say how big the rest is.
  for (const [y, r] of [[110, 44], [128, 43], [144, 39]] as const) {
    const n = 18, p = (i: number, h: number): Vec3 => [Math.cos((i / n) * Math.PI * 2) * r, y + h, Math.sin((i / n) * Math.PI * 2) * r];
    for (let i = 0; i < n; i++) {
      m.bar(p(i, 3.4), p(i + 1, 3.4), 0.28, 0.28, IRON, { sides: 3, ends: false });
      m.bar(p(i, -1), p(i, 3.4), 0.24, 0.24, IRON, { sides: 3, ends: false });
    }
  }
  for (const [x, z, y] of [[-14, -8, 176], [6, 4, 186], [17, 9, 170], [-4, 15, 168]] as const) m.bar([x, 150, z], [x, y, z], 0.9, 0.3, IRON, { sides: 4 });
  for (const side of [-1, 1]) {
    m.box([side * 46, 108, -6], [12, 0.8, 5], IRON);
    m.bar([side * 36, 98, -6], [side * 56, 107, -6], 0.8, 0.8, IRON, { sides: 4 });
  }
  return m.banner(-26, 124, -39, 15, 46).banner(25, 106, -36, 9, 34).banner(0, 142, 38, 16, 40).geometry();
}
