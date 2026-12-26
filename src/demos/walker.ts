import type * as THREE from 'three/webgpu';
import { Rng } from '../sim/rng';
import type { Vec3 } from '../sim/track';
import { GALLERY, RIG } from './march';
import { Mason } from './mason';

// The pieces of a machine of the Long March: a bell tower on two legs, high enough
// to fly under. Each piece is built round the joint it hangs from, in metres, with
// the way you fly along -z. `march.ts` says where the joints are, and nothing here
// is wider than what can hit you.

/** What a face is made of. The painter reads it from the second mark. */
export const PLATE = 0, IRON = 1, LAMP = 2, CLOTH = 3, BRASS = 4, MOSS = 5;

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

const TAU = Math.PI * 2;
/** Foot: the sole at nought. */
export function foot(): THREE.BufferGeometry {
  const m = new Smith(new Rng(61)), { w, l } = RIG.foot;
  for (const toe of [-1, 1]) {
    m.box([toe * w * 0.5, 3.4, -2], [w * 0.47, 3.4, l - 2], IRON, 0.9, 0.96);
    m.box([toe * w * 0.5, 9.4, -3], [w * 0.49, 3.4, l - 4], PLATE, toe > 0 ? 1.03 : 0.94, 0.76);
  }
  m.box([0, 5, l - 3], [w * 0.8, 5, 3], IRON, 1, 0.8);
  m.bar([-w, RIG.ankle, 0], [w, RIG.ankle, 0], 4.4, 4.4, IRON, { sides: 9 });
  for (const e of [-1, 1]) m.bar([e * w * 0.96, RIG.ankle, 0], [e * w * 1.06, RIG.ankle, 0], 3.2, 2.6, PLATE, { sides: 9 });
  return m.geometry();
}
/** Lower leg: from the ankle up to the knee. The mark of the house is on it. */
export function shin(): THREE.BufferGeometry {
  const m = new Smith(new Rng(62)), h = RIG.shin, r = RIG.r.shin;
  m.bar([0, 0, 0], [0, h, 0], 4, 4.4, IRON, { sides: 8 });
  for (const [a, b, ra, rb] of [[0.1, 0.42, 1.04, 0.86], [0.4, 0.68, 0.98, 0.84], [0.74, 0.92, 0.9, 0.8]] as const) {
    m.bar([0, h * a, 0], [0, h * b, 0], r * ra, r * rb, PLATE, { sides: 10, tone: m.rng.range(0.9, 1.06) });
    m.bar([0, h * b - 0.5, 0], [0, h * b + 0.5, 0], r * rb + 0.5, r * rb + 0.5, IRON, { sides: 10 });
  }
  for (const e of [-1, 1]) {
    m.bar([e * 3.4, h * 0.3, 6.6], [e * 2.4, h * 0.96, 5], 1.2, 1.2, IRON, { sides: 6, tone: 1.6 });
    m.box([e * 4.6, h * 0.71, 4.8], [0.5, 1.5, 0.5], LAMP);
    m.box([e * 6.6, h * 0.71, 0], [0.4, 1.3, 0.9], LAMP);
  }
  // The knee itself.
  m.bar([-7.4, h, 0], [7.4, h, 0], 5, 5, IRON, { sides: 10 });
  for (const e of [-1, 1]) m.bar([e * 7.2, h, 0], [e * 8.4, h, 0], 3.6, 3, BRASS, { sides: 10 });
  // A red wedge on the plate, on both sides you can see.
  for (const z of [-1, 1]) for (const e of [-1, 1]) m.face([e * 0.2, h * 0.17, z * r * 1.06], [e * 0.5, h * 0.36, z * r * 1.0], [e * 3.4, h * 0.36, z * r * 0.98], [0, h * 0.3, 0], 1, CLOTH);
  return m.geometry();
}
/** Upper leg: from the knee up to the hip. */
export function thigh(): THREE.BufferGeometry {
  const m = new Smith(new Rng(63)), h = RIG.thigh, r = RIG.r.thigh;
  m.bar([0, 0, 0], [0, h, 0], 4.6, 5.4, IRON, { sides: 8 });
  for (const [a, b, ra, rb] of [[0.14, 0.4, 0.94, 0.86], [0.38, 0.66, 0.98, 0.9], [0.64, 0.92, 1, 1.04]] as const) {
    m.bar([0, h * a, 0], [0, h * b, 0], r * ra, r * rb, PLATE, { sides: 10, tone: m.rng.range(0.88, 1.06) });
    m.bar([0, h * b - 0.5, 0], [0, h * b + 0.5, 0], r * rb + 0.4, r * rb + 0.4, IRON, { sides: 10 });
  }
  for (const e of [-1, 1]) m.bar([e * 5.4, h * 0.05, 6], [e * 5, h * 0.95, 6], 1.9, 2.4, IRON, { sides: 7, tone: 1.5 });
  return m.geometry();
}

/** Floors of the tower, by height over the hip and width. `gap` leaves out the front, for the bay. */
function tower(m: Smith, floors: readonly (readonly [y: number, r: number, stuff: number])[], K: number): void {
  const { rng } = m;
  m.turned(0, 0, floors.map(([y, r, stuff]) => [y, r * K, stuff] as const), 16);
  for (const [y, r, n] of [[24, 37.5, 20], [41.5, 34.5, 16], [56, 28.4, 12]] as const) for (let i = 0; i < n; i++) {
    const a = ((i + rng.range(-0.2, 0.2)) / n) * TAU, at = (k: number, h: number): Vec3 => [Math.cos(a) * r * K * k, y + h, Math.sin(a) * r * K * k];
    if (rng.next() < 0.36) m.bar(at(1.01, -1.8), at(1.01, 1.8), 1.1, 1.1, LAMP, { sides: 4 });
    else m.bar(at(1.03, -6), at(1.03, 6), 0.9, 0.9, rng.next() < 0.5 ? PLATE : IRON, { sides: 4, tone: 0.9 });
  }
  // Railings, masts and walkways, thin enough to say how big the rest is.
  for (const [y, r] of [[18, 44], [36, 43], [52, 39]] as const) {
    const n = 16, p = (i: number, h: number): Vec3 => [Math.cos((i / n) * TAU) * r * K, y + h, Math.sin((i / n) * TAU) * r * K];
    for (let i = 0; i < n; i++) {
      m.bar(p(i, 3.4), p(i + 1, 3.4), 0.28, 0.28, IRON, { sides: 3, ends: false });
      m.bar(p(i, -1), p(i, 3.4), 0.24, 0.24, IRON, { sides: 3, ends: false });
    }
  }
  for (const [x, z, y] of [[-12, -6, 84], [5, 3, 94], [13, 7, 78], [-4, 11, 76]] as const) m.bar([x, 58, z], [x, y, z], 0.9, 0.3, IRON, { sides: 4 });
  for (const side of [-1, 1]) {
    m.box([side * 38, 16, -6], [10, 0.8, 5], IRON);
    m.bar([side * 28, 6, -6], [side * 46, 15, -6], 0.8, 0.8, IRON, { sides: 4 });
  }
}
const FLOORS = [[8, 38, 0], [11, 42, PLATE], [18, 41, PLATE], [19, 37, IRON], [29, 36, IRON], [30, 41, PLATE], [36, 40, PLATE], [37, 34, IRON], [46, 33, IRON], [47, 37, PLATE], [52, 36, PLATE], [53, 28, IRON], [59, 27, IRON], [60, 30, PLATE], [64, 27, PLATE], [65, 14, IRON]] as const;

/** The tower and the belly you fly under. Nought is the height of the hips. */
export function body(): THREE.BufferGeometry {
  const m = new Smith(new Rng(64)), { rng } = m, K = 0.8;
  for (const e of [-1, 1]) m.bar([e * 4, 0, 0], [e * 21, 0, 0], 8.4, 8, IRON, { sides: 10 });
  m.bar([0, -3, 0], [0, 10, 0], 17, 31, IRON, { sides: 14 });
  // Under it: beams, walkways and hanging things, with a few lamps.
  for (let i = 0; i < 12; i++) m.box([rng.range(-19, 19), rng.range(-8, 0), rng.range(-20, 20)], [rng.range(1.2, 4), rng.range(1.5, 5), rng.range(2, 8)], IRON, rng.range(0.7, 1.5));
  for (const z of [-15, 4, 17]) m.box([0, -9, z], [22, 1.1, 1.3], IRON, 1.3);
  for (let i = 0; i < 14; i++) m.box([rng.range(-21, 21), -8 - rng.next() * 2.5, rng.range(-20, 20)], [rng.range(0.4, 1.3), 0.4, 0.3], LAMP);
  m.bell(-8, -23, -14, 1.05).bell(5, -20, -2, 0.8).bell(-3, -19, 12, 0.7);
  for (const [x, z, l] of [[-15, -13, 19], [13, -16, 15], [15, 9, 20], [-12, 12, 14]] as const) {
    // Chains: small links are enough to say how big it all is.
    for (let i = 0; i * 2.2 < l; i++) m.box([x, -5 - i * 2.2, z], i % 2 ? [0.7, 1.3, 0.22] : [0.22, 1.3, 0.7], IRON, 1.5);
  }
  tower(m, FLOORS, K);
  return m.banner(-19, 26, 32, 11, 38).banner(18, 14, 31, 7, 26).banner(0, 46, -31, 12, 34).geometry();
}

/** The leader: the same tower, but with a bay through its belly. The bay looks along -z. */
export function leader(): THREE.BufferGeometry {
  const m = new Smith(new Rng(65)), { rng } = m, { half, roof } = GALLERY, low = -9, top = low + roof, Z = -33;
  // Two great blocks either side of the bay, stepped back like the floors above.
  for (const e of [-1, 1]) {
    for (const [y0, y1, w, z] of [[low - 3, low + 8, 8, 30], [low + 8, low + 20, 9.5, 32], [low + 20, top + 3, 8.4, 31]] as const) {
      m.box([e * (half + 1 + w), (y0 + y1) / 2, 0], [w, (y1 - y0) / 2 - 0.6, z], PLATE, rng.range(0.9, 1.06), 0.96);
      m.box([e * (half + 0.4 + w), y1, 0], [w * 0.92, 0.9, z * 0.96], IRON);
    }
    for (let i = 0; i < 5; i++) m.box([e * (half + 6), low + 3 + i * 7, Z + 0.6], [0.6, 1.5, 0.6], LAMP);
    // Jambs, bent in at the top like the mouth of a forge.
    m.box([e * (half + 1.2), low + roof / 2 - 3, Z - 1], [1.6, roof / 2 - 3, 2.6], IRON, 1.5);
    m.bar([e * (half + 1.6), top - 7, Z - 1], [e * (half - 7), top + 1, Z - 1], 1.7, 1.7, IRON, { sides: 6, tone: 1.5 });
    m.bar([e * half, 0, 0], [e * (half + 7), 0, 0], 8.4, 8.4, IRON, { sides: 10 });
  }
  m.box([0, top + 2.4, 0], [half + 14, 2.4, 33], IRON, 1.3);
  m.box([0, low - 1.8, 0], [half + 3, 1.2, 33], IRON, 1.2);
  for (let i = -3; i <= 3; i++) m.box([i * 4.6, top + 0.2, Z - 0.6], [1.2, 0.5, 0.5], LAMP);
  m.box([0, top + 7, Z + 3], [half + 9, 2.2, 3.5], PLATE);
  tower(m, FLOORS.map(([y, r, stuff]) => [y + 24, r, stuff] as const), 0.8);
  // The horns it is known by, and a tall banner down its back.
  for (const e of [-1, 1]) {
    const N = 9, at = (i: number): Vec3 => { const a = -0.5 + (i / N) * 4.4, r = 19 - i * 0.9; return [e * (36 + 1.9 * i), 46 + Math.sin(a + 1.4) * r, -8 + Math.cos(a + 1.4) * r]; };
    for (let i = 0; i < N; i++) m.bar(at(i), at(i + 1), 5.4 - i * 0.54, 4.9 - i * 0.54, i % 2 ? PLATE : IRON, { sides: 7, tone: i % 2 ? 1.05 : 1.6 });
    for (let i = 0; i < 4; i++) m.box([e * (14 + (i % 2) * 12), 4 + i * 7, 32.4], [1.1, 1.9, 0.5], LAMP);
  }
  m.banner(-27, top + 6, 34, 12, 40).banner(27, top + 6, 34, 12, 32);
  return m.banner(-29, top + 10, -32, 9, 40).banner(29, top + 10, -32, 9, 34).geometry();
}
/** The heart: a wheel that burns. One metre across the middle of the rim. */
export function wheel(): THREE.BufferGeometry {
  const m = new Smith(new Rng(66)), N = 20, at = (i: number, r: number, z: number): Vec3 => [Math.cos((i / N) * TAU) * r, Math.sin((i / N) * TAU) * r, z];
  for (let i = 0; i < N; i++) for (const [p, q, r, s] of [[[0.84, 0.1], [1.06, 0.1], [1.06, 0.1], [0.84, 0.1]], [[1.06, 0.1], [1.06, -0.1], [1.06, -0.1], [1.06, 0.1]], [[0.84, -0.1], [0.84, 0.1], [0.84, 0.1], [0.84, -0.1]], [[1.06, -0.1], [0.84, -0.1], [0.84, -0.1], [1.06, -0.1]]] as [[number, number], [number, number], [number, number], [number, number]][]) {
    const heart = at(i + 0.5, 0.95, 0), a = at(i, ...p), b = at(i, ...q), c = at(i + 1, ...r), d = at(i + 1, ...s);
    m.face(a, b, c, heart, 1, 0);
    m.face(a, c, d, heart, 1, 0);
  }
  for (let i = 0; i < 8; i++) m.bar(at(i * N / 8, 0.16, 0), at(i * N / 8, 0.88, 0), 0.055, 0.045, 0, { sides: 4, ends: false });
  return m.bar([0, 0, -0.18], [0, 0, 0.18], 0.24, 0.24, 0, { sides: 10 }).geometry();
}
/** Metres of the way through that one piece of it covers. */
export const BAY = 26;
/** One length of the works inside, from the floor up, closed all round. */
export function bay(): THREE.BufferGeometry {
  const m = new Smith(new Rng(67)), { rng } = m, { half, roof } = GALLERY, W = half + 4.4, z = BAY / 2;
  for (const e of [-1, 1]) {
    m.box([e * (W + 1), roof / 2, 0], [1, roof / 2 + 5, z], IRON, 0.8);
    // Ribs, pipes, plates and lamps, all behind the line you can fly to.
    m.box([e * (half + 2.4), roof / 2, -z + 1.6], [2, roof / 2 + 3, 1.6], IRON, 1.7);
    m.box([e * (half + 3), roof / 2, 3], [1.2, roof / 2 + 3, 0.8], IRON, 1.3);
    for (const y of [7, 11, 27]) m.bar([e * (W - 1.4), y, -z], [e * (W - 1.4), y, z], 0.9, 0.9, y === 11 ? BRASS : IRON, { sides: 6, tone: 1.4, ends: false });
    for (let i = 0; i < 2; i++) m.box([e * (W - 0.6), rng.range(14, 24), -4 + i * 12], [0.6, rng.range(3, 5), rng.range(2.4, 4)], PLATE, 0.8);
    for (const y of [4, 18, 31]) m.box([e * (half + 0.6), y, -z + 3.4], [0.4, 1.3, 0.25], LAMP);
    m.bar([e * (half + 3), roof - 5, -z + 1.6], [e * (half - 6), roof + 1.6, -z + 1.6], 1.4, 1.4, IRON, { sides: 6, tone: 1.6 });
  }
  m.box([0, roof + 6, 0], [W + 2, 1, z], IRON, 0.7);
  m.box([0, roof + 2.4, -z + 1.6], [half + 4, 1.8, 1.6], IRON, 1.7);
  m.box([0, -3.4, 0], [W + 2, 1, z], IRON, 0.7);
  for (let i = -2; i <= 2; i++) {
    m.box([i * 7, -1.6, 0], [0.7, 0.8, z], IRON, 1.5);
    m.box([i * 7 + 2.4, roof + 4.6, 5], [1.6, 0.4, 0.5], LAMP);
  }
  m.box([0, -1.4, -z + 1.6], [half + 4, 1, 1.4], IRON, 1.6);
  return m.geometry();
}
/** One bar of the works, a metre each way from its middle. A ridge and lamps along it, so you see its edge in the dark. */
export function beam(): THREE.BufferGeometry {
  const m = new Smith(new Rng(68)).box([0, 0, 0], [1, 0.8, 1], IRON, 1.7).box([0, 0.86, 0], [1, 0.14, 1.06], PLATE).box([0, -0.86, 0], [1, 0.14, 1.06], PLATE, 0.8);
  for (const e of [-1, 1]) for (const x of [-0.72, -0.24, 0.24, 0.72]) m.box([x, 0, e * 1.03], [0.026, 0.4, 0.04], LAMP);
  return m.geometry();
}
/** The bell under the leader. Its clapper burns. */
export function clapper(): THREE.BufferGeometry { return new Smith(new Rng(69)).bell(0, 0, 0, 0.75).geometry(); }
