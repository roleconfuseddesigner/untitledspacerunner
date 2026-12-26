import * as THREE from 'three/webgpu';
import { Rng } from '../sim/rng';
import type { Vec3 } from '../sim/track';
import { Flight } from './flight';
import type { BuildingId } from './town';
import { TOWN } from './town';
import { PAD } from './voyage';

// The city, as a place you fly through. One mesh, shaped along the route: x is
// sideways, y is up, s is forwards. The more you have built, the more people
// have moved in, and the higher it stands. Nothing here reaches into where you fly.

type Tone = readonly [r: number, g: number, b: number];
const tone = (hex: number): Tone => {
  const { r, g, b } = new THREE.Color(hex);
  return [r, g, b];
};
const PALE = tone(0xd9b8a8), ROSE = tone(0xb5837c), WINE = tone(0x7d3b40), ROOF = tone(0x8f2f31), DARK = tone(0x4a3340), IRON = tone(0x37303f), GOLD = tone(0xd9a860), LEAF = tone(0x8d2a2c);

interface Look { colour?: Tone; /** Share of windows with someone home. */ lit?: number; /** Its own light, from 0 to 1. */ glow?: number }
type P = readonly [x: number, y: number, s: number];

class Works {
  readonly position: number[] = [];
  readonly normal: number[] = [];
  readonly own: number[] = [];
  readonly win: number[] = [];
  /** Which building the next faces belong to. 0 is the city itself. */
  part = 0;
  constructor(readonly rng: Rng, private readonly spot: (s: number, x: number, y: number) => Vec3) {}

  quad(a: P, b: P, c: P, d: P, heart: P, { colour = PALE, lit = 0, glow = 0 }: Look, u0 = 0, u1 = 0, shade = 1): void {
    const w = [a, b, c, d].map(([x, y, s]) => this.spot(s, x, y)) as [Vec3, Vec3, Vec3, Vec3], h = this.spot(heart[2], heart[0], heart[1]);
    const e = w[1].map((v, i) => v - w[0][i]!) as Vec3, f = w[3].map((v, i) => v - w[0][i]!) as Vec3, g = w[2].map((v, i) => v - w[0][i]!) as Vec3;
    let n: Vec3 = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]];
    if (Math.hypot(...n) < 1e-6) n = [e[1] * g[2] - e[2] * g[1], e[2] * g[0] - e[0] * g[2], e[0] * g[1] - e[1] * g[0]];
    if (Math.hypot(...n) < 1e-6) n = [g[1] * f[2] - g[2] * f[1], g[2] * f[0] - g[0] * f[2], g[0] * f[1] - g[1] * f[0]];
    const long = Math.hypot(...n) || 1, mid = [0, 1, 2].map((i) => (w[0][i]! + w[2][i]!) / 2 - h[i]!), out = n[0] * mid[0]! + n[1] * mid[1]! + n[2] * mid[2]! >= 0 ? 1 : -1;
    const at = [0, 1, 2, 3], us = [u0, u1, u1, u0], ys = [a[1], b[1], c[1], d[1]];
    for (const i of out > 0 ? [at[0]!, at[1]!, at[2]!, at[0]!, at[2]!, at[3]!] : [at[0]!, at[2]!, at[1]!, at[0]!, at[3]!, at[2]!]) {
      this.position.push(...w[i]!);
      this.normal.push(...n.map((v) => (v / long) * out));
      this.own.push(colour[0] * shade, colour[1] * shade, colour[2] * shade, glow);
      this.win.push(us[i]!, ys[i]!, lit, this.part);
    }
  }
  /** Stacked slices: the height and width of each, from the bottom up. */
  tower(x: number, s: number, r: number, slices: readonly (readonly [y: number, wide: number])[], look: Look = {}, { sides = 6, turn = this.rng.range(0, 6), flat = 1, cap = look } = {}): void {
    const shade = this.rng.range(0.84, 1.12), rings = slices.map(([y, wide]) => Array.from({ length: sides }, (_, i): P => {
      const a = turn + (i / sides) * Math.PI * 2;
      return [x + Math.cos(a) * r * wide, y, s + Math.sin(a) * r * wide * flat];
    })), side = 2 * r * Math.sin(Math.PI / sides);
    for (let j = 1; j < rings.length; j++) {
      const p = rings[j - 1]!, q = rings[j]!, heart: P = [x, (slices[j - 1]![0] + slices[j]![0]) / 2, s];
      // Windows only where a wall stands more or less upright.
      const wall = Math.abs(slices[j]![1] - slices[j - 1]![1]) * r < (slices[j]![0] - slices[j - 1]![0]) * 0.4 && slices[j]![0] - slices[j - 1]![0] > 3;
      for (let i = 0; i < sides; i++) {
        const n = (i + 1) % sides;
        this.quad(p[i]!, p[n]!, q[n]!, q[i]!, heart, wall ? look : { ...look, lit: 0 }, i * side + x, (i + 1) * side + x, shade * (0.93 + 0.12 * ((i * 7) % 3)));
      }
    }
    const top = rings.at(-1)!, y = slices.at(-1)![0];
    if (slices.at(-1)![1] > 0.02) for (let i = 1; i < sides - 1; i += 2) this.quad(top[0]!, top[i]!, top[i + 1]!, top[Math.min(sides - 1, i + 2)]!, [x, y - 50, s], { ...cap, lit: 0 }, 0, 0, shade);
  }
  /** A block between two corners. */
  box(x0: number, x1: number, y0: number, y1: number, s0: number, s1: number, look: Look = {}): void {
    const heart: P = [(x0 + x1) / 2, (y0 + y1) / 2, (s0 + s1) / 2], c = (x: number, y: number, s: number): P => [x, y, s], bare = { ...look, lit: 0 };
    this.quad(c(x0, y0, s0), c(x1, y0, s0), c(x1, y1, s0), c(x0, y1, s0), heart, look, x0, x1);
    this.quad(c(x0, y0, s1), c(x1, y0, s1), c(x1, y1, s1), c(x0, y1, s1), heart, look, x0, x1);
    this.quad(c(x0, y0, s0), c(x0, y0, s1), c(x0, y1, s1), c(x0, y1, s0), heart, look, s0, s1, 0.9);
    this.quad(c(x1, y0, s0), c(x1, y0, s1), c(x1, y1, s1), c(x1, y1, s0), heart, look, s0, s1, 0.9);
    this.quad(c(x0, y1, s0), c(x1, y1, s0), c(x1, y1, s1), c(x0, y1, s1), heart, bare);
    this.quad(c(x0, y0, s0), c(x1, y0, s0), c(x1, y0, s1), c(x0, y0, s1), heart, bare);
  }
  /** A band bent round a circle that faces you: an arch, or a whole ring. */
  hoop(x: number, y: number, s: number, r: number, thick: number, deep: number, from: number, to: number, look: Look, n = 28): void {
    const at = (a: number, k: number, d: number): P => [x + Math.cos(a) * k, y + Math.sin(a) * k, s + d];
    for (let i = 0; i < n; i++) {
      const a = from + ((to - from) * i) / n, b = from + ((to - from) * (i + 1)) / n, m = (a + b) / 2, heart = at(m, r + thick / 2, 0), shade = i % 2 ? 1 : 0.93;
      for (const d of [-deep, deep]) this.quad(at(a, r, d), at(b, r, d), at(b, r + thick, d), at(a, r + thick, d), heart, look, 0, 0, shade);
      for (const k of [r, r + thick]) this.quad(at(a, k, -deep), at(b, k, -deep), at(b, k, deep), at(a, k, deep), heart, look, 0, 0, shade);
    }
  }
  geometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.position, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.normal, 3));
    g.setAttribute('own', new THREE.Float32BufferAttribute(this.own, 4));
    g.setAttribute('win', new THREE.Float32BufferAttribute(this.win, 4));
    return g;
  }
}

/** The way through is this wide here. No caves near home. */
const half = (s: number): number => Flight.prototype.half.call({ inCave: () => 0 } as unknown as Flight, s);
/** How high each building stands, so it can rise out of the ground. */
export const HEIGHT: Record<BuildingId, number> = { storm: 96, lookout: 78, bell: 74, smith: 52, observatory: 56, wall: 40, dock: 172 };
/** Where the lights on it are: one lamp each, kept by the picture. */
export const BEACON: Record<BuildingId, readonly [s: number, x: number, y: number]> = { storm: [196, -45, 92], lookout: [236, 47, 66], bell: [150, -49, 52], smith: [138, 50, 14], observatory: [248, -66, 34], wall: [372, 0, 30], dock: [306, 0, 118] };
export const partOf = (id: BuildingId): number => TOWN.findIndex((b) => b.id === id) + 1;

export function buildCity(built: readonly BuildingId[], spot: (s: number, x: number, y: number) => Vec3): THREE.BufferGeometry {
  const o = new Works(new Rng(404), spot), { rng } = o, n = built.length, has = (id: BuildingId): boolean => built.includes(id), rank = n >= 6 ? 2 : n >= 3 ? 1 : 0;

  // ---- The pad ----
  o.tower(0, 0, PAD.r, [[-40, 0.5], [-9, 0.62], [PAD.y - 3.4, 0.86], [PAD.y - 1.2, 1], [PAD.y - 0.5, 1.05], [PAD.y, 1.05]], { colour: ROSE }, { sides: 20, turn: 0, cap: { colour: PALE } });
  o.tower(0, 0, PAD.r * 0.62, [[PAD.y, 1], [PAD.y + 0.06, 0.985]], { colour: GOLD }, { sides: 28, turn: 0, cap: { colour: ROSE } });
  o.tower(0, 0, PAD.r * 0.56, [[PAD.y + 0.05, 1], [PAD.y + 0.09, 0.99]], { colour: PALE }, { sides: 28, turn: 0, cap: { colour: PALE } });
  // A low kerb at the back, broken where the bridge comes in, and four lamps.
  for (let i = 0; i < 26; i++) {
    const a = (i / 26) * Math.PI * 2 + 0.12, x = Math.cos(a) * PAD.r, s = Math.sin(a) * PAD.r;
    if (s < 1 || (a > 2.5 && a < 3.2)) continue;
    o.tower(x, s, 0.42, [[PAD.y, 1], [PAD.y + 0.7, 0.9], [PAD.y + 0.7, 1.15], [PAD.y + 0.9, 1.1]], { colour: ROSE }, { sides: 4, turn: a });
  }
  for (const [x, s] of [[-8.6, 4.4], [8.7, 4], [5.2, 8.6]] as const) {
    o.tower(x, s, 0.14, [[PAD.y, 1.6], [PAD.y + 0.5, 1], [PAD.y + 3.6, 0.8]], { colour: IRON }, { sides: 5 });
    o.tower(x, s, 0.3, [[PAD.y + 3.6, 0.6], [PAD.y + 3.9, 1], [PAD.y + 4.3, 0.7]], { colour: tone(0xffc070), glow: 0.95 }, { sides: 6 });
  }
  // Crates, barrels and a tool bench. Someone works here.
  for (const [x, s, w, h] of [[-6.4, 5.4, 1.1, 1], [-5.2, 6.4, 0.9, 0.8], [-6.2, 5.6, 0.7, 1.7], [6.3, 2.2, 1, 0.9], [6.7, 3.6, 0.8, 1.3]] as const) o.box(x - w / 2, x + w / 2, PAD.y, PAD.y + h, s - w / 2, s + w / 2, { colour: rng.next() < 0.5 ? WINE : DARK });
  // The bridge to the city, on the left.
  for (let i = 0; i < 9; i++) o.box(-9 - (i + 1) * 3.1, -9 - i * 3.1, PAD.y - 1.1 - i * 0.7, PAD.y - 0.25 - i * 0.7, 3 + i * 0.7, 6.4 + i * 0.7, { colour: i % 2 ? ROSE : PALE });

  // ---- Homes ----
  // Every plot has its own number, so what stands stays where it is as more move in.
  for (let i = 0; i < 96; i++) {
    const own = new Rng(900 + i * 37), side = i % 2 ? 1 : -1, s = 40 + own.range(0, 400), row = own.next(), x = side * (half(s) + 7 + row * 44), turn = own.range(0, 6), near = Math.exp(-(((s - 290) / 130) ** 2));
    const order = own.next(), wide = own.range(4.2, 7.5), kind = own.next(), tall = own.range(9, 17) * (1 + n * (0.06 + 0.42 * near * own.next()));
    if (order > 0.14 + n * 0.125 || x * side > 88) continue;
    if (TOWN.some((b) => Math.hypot(BEACON[b.id][0] - s, BEACON[b.id][1] - x) < 13)) continue;
    const lit = 0.24 + n * 0.035, wall = kind < 0.4 ? PALE : kind < 0.75 ? ROSE : tone(0xa3767e);
    if (tall < 26) {
      o.tower(x, s, wide, [[-6, 1.04], [tall, 1], [tall, 1.16], [tall + 0.7, 1.16], [tall + wide * 0.62, 0.16]], { colour: wall, lit }, { sides: 4, turn, cap: { colour: ROOF } });
      if (kind > 0.6) o.box(x - 0.6, x + 0.6, tall, tall + wide * 0.8, s - 0.6, s + 0.6, { colour: DARK });
    } else {
      // The tall ones step in as they climb, with a ledge at each step.
      const a = tall * 0.5, b = tall * 0.8;
      o.tower(x, s, wide * 1.05, [[-6, 1.05], [a, 1], [a, 1.14], [a + 1, 1.14], [a + 1, 0.8], [b, 0.76], [b, 0.9], [b + 0.9, 0.9], [b + 0.9, 0.5], [tall, 0.42], [tall + 9, 0.02]], { colour: wall, lit: lit + 0.08 }, { sides: 6, turn, cap: { colour: ROOF } });
    }
  }
  // What was here before: broken walls, wherever nobody has built yet.
  for (let i = 0; i < 26 - n * 3; i++) {
    const own = new Rng(5000 + i * 13), side = i % 2 ? 1 : -1, s = 52 + own.range(0, 370), x = side * (half(s) + 5 + own.range(0, 30)), h = own.range(4, 13);
    for (let k = 0; k < 4; k++) o.box(x + k * 2.2 * -side, x + (k + 1) * 2.2 * -side, -5, h * [1, 0.72, 0.85, 0.3][k]! * own.range(0.8, 1.15), s, s + 1.5, { colour: DARK });
  }

  // ---- The heart of it: two old pylons, and what grows between them ----
  const S = 306, X = half(S) + 5;
  for (const side of [-1, 1]) {
    const whole = rank > 0, y = whole ? 104 : side < 0 ? 66 : 47;
    o.tower(side * X, S, 11, [[-20, 1.2], [18, 1.02], [18, 1.18], [21, 1.18], [21, 0.92], [48, 0.8], [48, 0.95], [51, 0.95], ...(whole ? [[51, 0.7], [84, 0.52], [84, 0.66], [87, 0.66], [87, 0.4], [y, 0.24], [y + 22, 0.01]] as const : [[51, 0.7], [y, 0.62]] as const)], { colour: whole ? PALE : ROSE, lit: whole ? 0.42 : 0.05 }, { sides: 8, turn: 0.39 });
    // Broken off, with the old iron still showing.
    if (!whole) for (const k of [-1, 0, 1.4]) o.tower(side * X + k * 3.2, S + k, 1.2, [[y - 3, 1.6], [y + 8 - Math.abs(k) * 4, 0.6], [y + 13 - Math.abs(k) * 6, 0.05]], { colour: IRON }, { sides: 4 });
    if (rank > 1) o.tower(side * (X + 24), S + 22, 9, [[-10, 1.1], [62, 0.85], [62, 1.02], [65, 1.02], [65, 0.6], [118, 0.32], [118, 0.44], [121, 0.4], [146, 0.01]], { colour: ROSE, lit: 0.46 }, { sides: 6, turn: 0.2 });
  }
  if (rank > 0) {
    // An arch over the street, well above the highest you can fly, with a hall on it.
    o.hoop(0, 38, S, X - 7, 7, 6, 0.42, Math.PI - 0.42, { colour: PALE }, 22);
    o.box(-X + 6, X - 6, 70, 76, S - 7, S + 7, { colour: ROSE });
    o.tower(0, S, 17, [[76, 1.1], [79, 1.1], [79, 0.96], [96, 0.9], [96, 1.02], [98, 1.02]], { colour: PALE, lit: 0.5 }, { sides: 10, turn: 0.31, cap: { colour: ROOF } });
    // A garden under glass, and a drop of water on each side of it.
    o.tower(0, S, 14, [[98, 1], [104, 0.92], [109, 0.72], [112.5, 0.42], [114, 0.02]], { colour: tone(0xbfe0dc), glow: 0.3 }, { sides: 14, turn: 0 });
    for (let k = 0; k < 9; k++) o.tower(Math.cos(k * 2.1) * 9, S - 5 + Math.sin(k * 2.1) * 6, rng.range(1.6, 3), [[98, 0.5], [100, 1], [102.5, 0.8], [104, 0.1]], { colour: LEAF }, { sides: 5 });
  }
  if (rank > 1) o.tower(0, S + 3, 7, [[98, 1.1], [128, 0.74], [128, 0.92], [131, 0.92], [131, 0.5], [160, 0.26], [160, 0.36], [162, 0.3], [196, 0.01]], { colour: PALE, lit: 0.5 }, { sides: 8, turn: 0.2 });

  // ---- What you had built ----
  const at = (id: BuildingId, make: (s: number, x: number, side: number, c: Tone) => void): void => {
    if (!has(id)) return;
    o.part = partOf(id);
    const [s, x] = BEACON[id];
    make(s, x, Math.sign(x) || 1, tone(TOWN[o.part - 1]!.colour));
    o.part = 0;
  };
  at('storm', (s, x, _side, c) => {
    o.tower(x, s, 7, [[-8, 1.3], [10, 1], [10, 1.2], [12, 1.2], [12, 0.74], [58, 0.42], [58, 0.7], [60, 0.7], [60, 0.3], [84, 0.16], [98, 0.02]], { colour: DARK, lit: 0.3 }, { sides: 6, turn: 0.2 });
    for (const [y, r] of [[66, 5.4], [73, 4.3], [80, 3.3]] as const) o.tower(x, s, r, [[y, 0.9], [y + 0.7, 1], [y + 1.4, 0.9]], { colour: c, glow: 0.9 }, { sides: 12 });
  });
  at('lookout', (s, x, _side, c) => {
    o.tower(x, s, 5.6, [[-8, 1.3], [16, 0.9], [52, 0.66], [56, 1.5], [59, 2.3], [61, 2.4], [61, 2.1], [66, 2], [66, 2.3], [67.4, 2.3], [76, 0.3], [80, 0.02]], { colour: PALE, lit: 0.55 }, { sides: 12, turn: 0 });
    o.tower(x, s, 5.6 * 2.05, [[62, 1.02], [65, 1]], { colour: c, glow: 0.8 }, { sides: 12, turn: 0 });
  });
  at('bell', (s, x, _side, c) => {
    for (const k of [-1, 1]) o.tower(x + k * 7, s, 3.6, [[-8, 1.3], [44, 0.9], [44, 1.2], [46, 1.2], [46, 0.8], [58, 0.7], [70, 0.02]], { colour: ROSE, lit: 0.3 }, { sides: 4, turn: 0.785, cap: { colour: ROOF } });
    o.hoop(x, 44, s, 5.4, 2.6, 2.4, 0, Math.PI, { colour: PALE }, 12);
    o.tower(x, s, 3, [[34, 1.15], [35, 1], [39, 0.72], [42, 0.4], [43, 0.1]], { colour: GOLD, glow: 0.3 }, { sides: 12 });
    o.tower(x, s, 0.8, [[33, 0.6], [34.6, 1]], { colour: c, glow: 1 }, { sides: 6 });
  });
  at('smith', (s, x, side, c) => {
    o.box(x - 11, x + 11, -8, 17, s - 11, s + 11, { colour: DARK, lit: 0.12 });
    o.box(x - 12, x + 12, 17, 19, s - 12, s + 12, { colour: WINE });
    // The mouth of the furnace looks out over the street.
    o.box(x - side * 11.4, x - side * 10.6, 1, 11, s - 5, s + 5, { colour: c, glow: 1 });
    o.box(x - 6, x + 3, 1, 9, s - 11.4, s - 10.8, { colour: c, glow: 1 });
    for (const [dx, h] of [[-5, 50], [2, 42], [8, 34]] as const) o.tower(x + dx, s + 4, 2.7, [[17, 1.3], [h, 0.8], [h, 1.1], [h + 2, 1.1]], { colour: IRON }, { sides: 8, cap: { colour: c, glow: 0.9 } });
  });
  at('observatory', (s, x, _side, c) => {
    o.tower(x, s, 21, [[-8, 1.05], [14, 1], [14, 1.08], [16, 1.08]], { colour: PALE, lit: 0.42 }, { sides: 16, turn: 0 });
    o.tower(x, s, 18.4, [[16, 1], [25, 0.96], [33, 0.82], [40, 0.58], [44, 0.32], [45.6, 0.02]], { colour: tone(0x9cc4d8), glow: 0.24 }, { sides: 18, turn: 0 });
    for (let k = 0; k < 3; k++) o.hoop(x, 16, s, 18.6, 0.8, 0.5, 0.05 + k * 0.02, Math.PI - 0.05, { colour: c, glow: 0.5 }, 18);
    o.tower(x, s, 2.2, [[42, 1], [56, 0.7]], { colour: GOLD }, { sides: 8 });
  });
  at('wall', (s, _x, _side, c) => {
    for (const side of [-1, 1]) for (let k = 0; k < 6; k++) {
      const x = side * (half(s) + 9 + k * 13), high = 30 + (k % 2) * 7;
      o.box(x - 6.6, x + 6.6, -8, high, s + k * 5 - 4, s + k * 5 + 4, { colour: k % 2 ? ROSE : PALE, lit: k % 2 ? 0.25 : 0 });
      if (k % 2) o.box(x - 1.6, x + 1.6, high + 1, high + 3, s + k * 5 - 1.6, s + k * 5 + 1.6, { colour: c, glow: 0.9 });
    }
  });
  at('dock', (s, _x, _side, c) => {
    // A ring of light over everything, with ships' berths round it.
    o.hoop(0, 118, s, 50, 4.4, 2.4, 0, Math.PI * 2, { colour: PALE }, 44);
    o.hoop(0, 118, s, 49, 0.9, 1, 0, Math.PI * 2, { colour: tone(0xaadcff), glow: 1 }, 44);
    for (let k = 0; k < 8; k++) {
      const a = k * 0.785 + 0.39, x = Math.cos(a) * 57, y = 118 + Math.sin(a) * 57;
      o.box(x - 3, x + 3, y - 1.3, y + 1.3, s - 3, s + 3, { colour: k % 2 ? GOLD : ROSE });
      o.box(x - 1, x + 1, y - 0.5, y + 0.5, s - 3.6, s - 2.8, { colour: c, glow: 1 });
    }
  });
  return o.geometry();
}
