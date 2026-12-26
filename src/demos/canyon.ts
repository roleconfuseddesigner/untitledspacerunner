import * as THREE from 'three/webgpu';
import { abs, attribute, cameraPosition, clamp, dot, float, Fn, fract, If, length, max, mix, normalGeometry, normalize, normalView, normalWorld, positionGeometry, positionLocal, positionView, positionWorld, screenCoordinate, sin, smoothstep, step, texture, time, uniform, uv, vec2, vec3, vec4 } from 'three/tsl';
import { band } from '../render/ink';
import type { Shader } from '../render/look';
import { noiseTexture } from '../render/noise';
import type { Pose } from '../render/parts';
import { stoneTexture } from '../roam/stone';
import { Rng } from '../sim/rng';
import type { Vec3 } from '../sim/track';
import { SURFACE } from './drowned';
import type { Flight } from './flight';
import { leaves, mist, skyline } from './paint';
import { Mason, roll } from './mason';
import { DROWNED } from './realm';
import type { Mood } from './route';
import type { Realm } from './realm';

// The painted look. The same route, dressed: dark rock up close, three layers
// of haze, no ground, old arches overhead and leaves on every ledge. Nothing
// here can be hit, and nothing here reaches into where you fly. What you can
// hit is carved, pale and bright-edged, and is drawn by the route itself.

/** The colours of one painted land. */
export interface Palette {
  zenith: number; high: number; haze: number; glow: number; sun: number;
  dark: number; rock: number; edge: number; leaf: number; bloom: number; cloud: number; shade: number;
  /** Carved stone: the only thing you can hit. */
  carved: number;
}
export const PALETTES: Palette[] = [
  // The red canyon.
  { zenith: 0x7f6d92, high: 0xc796a4, haze: 0xc78f98, glow: 0xfdbb9e, sun: 0xffe9cc, dark: 0x170b17, rock: 0x6b3733, edge: 0xff9f7c, leaf: 0x4c0a18, bloom: 0xb83a30, cloud: 0xf2c4bc, shade: 0x96687c, carved: 0xc9a59c },
  // Rough first colours for the rest.
  { zenith: 0x24407a, high: 0x5f92bf, haze: 0x7fb0cf, glow: 0xd6f0ff, sun: 0xf4fbff, dark: 0x0e1a34, rock: 0x3c5f8c, edge: 0xc8eaff, leaf: 0x2c3a86, bloom: 0x8fa6f0, cloud: 0xdceffa, shade: 0x6b91b4, carved: 0x93a9bd },
  { zenith: 0x0f4a5c, high: 0x3b9aa0, haze: 0x4fa9a8, glow: 0xb8f4dc, sun: 0xf0ffe8, dark: 0x08202a, rock: 0x25605f, edge: 0x9cf0d8, leaf: 0x52205e, bloom: 0xd05a9c, cloud: 0xb4e8dc, shade: 0x4a8f94, carved: 0x86aaa6 },
  { zenith: 0x2c1c52, high: 0x6c4690, haze: 0x8a5ea6, glow: 0xffc0c8, sun: 0xffe6d8, dark: 0x150b26, rock: 0x4c3064, edge: 0xe0a4f0, leaf: 0x7a2c18, bloom: 0xff9a4a, cloud: 0xd8b0dc, shade: 0x6d4a8c, carved: 0x9d8cae },
  // The Drowned City and the Standing Storm.
  { zenith: 0x4a5c94, high: 0x9a8cb4, haze: 0xc79aa8, glow: 0xffc0ae, sun: 0xfff0dc, dark: 0x0a1c26, rock: 0x4c6070, edge: 0xffb090, leaf: 0x5a0c1c, bloom: 0xd8443c, cloud: 0xf2c8c4, shade: 0x1c5a68, carved: 0xc8bcae },
  { zenith: 0x1c1c44, high: 0x4a4a86, haze: 0x5e5a90, glow: 0xb8c49a, sun: 0xe4ecc0, dark: 0x0c0a18, rock: 0x4a4458, edge: 0xb8a8ff, leaf: 0x3a1024, bloom: 0x7c2434, cloud: 0x8a88b8, shade: 0x24224a, carved: 0xa8a0b0 },
];
/**
 * The same lands in the drawn look. Here `rock` is stone in the sun and `dark`
 * is stone in the shade, both seen as flat colour, so they are far lighter.
 */
export const DRAWN: Palette[] = [
  { zenith: 0x3d3557, high: 0x7d6484, haze: 0xa9788a, glow: 0xe8a184, sun: 0xffdfb8, dark: 0x1a121d, rock: 0x9a7468, edge: 0xffa45c, leaf: 0x4a1220, bloom: 0xa8302e, cloud: 0xd9aeb0, shade: 0x2a2233, carved: 0xd6c2b2 },
  { zenith: 0x232f4c, high: 0x51708e, haze: 0x7c9db2, glow: 0xd3dcd8, sun: 0xf6f2e4, dark: 0x0e1622, rock: 0x6d8494, edge: 0xffc48a, leaf: 0x1e2848, bloom: 0x4e62a4, cloud: 0xc3d3dc, shade: 0x1a2636, carved: 0xcfd6d6 },
  { zenith: 0x17333c, high: 0x477a78, haze: 0x779c8c, glow: 0xdcd8a4, sun: 0xfaf4d0, dark: 0x0b1a1c, rock: 0x68796a, edge: 0xffcf7c, leaf: 0x3a1636, bloom: 0x96406c, cloud: 0xc0d2c0, shade: 0x142a2e, carved: 0xd4d0bc },
  { zenith: 0x2c2244, high: 0x6c4c74, haze: 0xa2767c, glow: 0xecb070, sun: 0xffe2b0, dark: 0x170f1c, rock: 0x967450, edge: 0xffb050, leaf: 0x54220e, bloom: 0xb8602a, cloud: 0xd4b0a8, shade: 0x2a1f30, carved: 0xd8c6ac },
  { zenith: 0x33406a, high: 0x7a7498, haze: 0xa88a9c, glow: 0xeeb09a, sun: 0xffe6cc, dark: 0x0c1a24, rock: 0x86888c, edge: 0xffb47c, leaf: 0x4a1220, bloom: 0xb4362f, cloud: 0xdcb8b8, shade: 0x123c48, carved: 0xd6cab8 },
  { zenith: 0x14142e, high: 0x3a3a64, haze: 0x565480, glow: 0xaab088, sun: 0xdce4b4, dark: 0x0c0a16, rock: 0x625a6c, edge: 0xa89cff, leaf: 0x2c0e1c, bloom: 0x701f2c, cloud: 0x7a78a4, shade: 0x181630, carved: 0x7c7484 },
];
const DRAWN_DUSK: Palette = { zenith: 0x110e20, high: 0x3a2a48, haze: 0x5e3c50, glow: 0xd8693c, sun: 0xffa868, dark: 0x0a070e, rock: 0x4e3a40, edge: 0xff8a40, leaf: 0x260a16, bloom: 0x6e1c24, cloud: 0x8c6070, shade: 0x140f1c, carved: 0xa8948e };
const DUSK: Palette = { zenith: 0x100c2c, high: 0x3a2456, haze: 0x5c3456, glow: 0xff7a4c, sun: 0xff9a60, dark: 0x0c0716, rock: 0x4a2636, edge: 0xff8858, leaf: 0x3c0818, bloom: 0x9a2434, cloud: 0xa8687c, shade: 0x3e264c, carved: 0x8c7088 };
/** The plain colours the route's own stones and lights use. */
export const moodOf = (p: Palette): Mood => ({ sky: p.high, high: p.zenith, sun: p.sun, near: p.haze, rock: p.carved, dark: p.dark, floor: p.shade, glint: p.sun });

// ---- Shapes ----

/** A cliff of split columns that steps down towards the way through (-x). */
function crag(seed: number, tall: number): THREE.BufferGeometry {
  const m = new Mason(new Rng(seed)), { rng } = m;
  const spots = [[7, -11], [8, 1], [7, 12], [-1, -13], [0, -3], [-1, 9], [-8, -8], [-9, 4], [-7, 14]] as const;
  for (const [x, z] of spots) {
    const back = (x + 9) / 17, h = tall * (0.34 + 0.6 * back) * rng.range(0.72, 1.14), r = rng.range(6, 8.6), ledge = rng.range(0.4, 0.66);
    m.column(x + rng.range(-1, 1), z, r, [[-34, 1.2], [h * ledge - 1.6, 0.94], [h * ledge, 1.12], [h * ledge + 1.4, 0.9], [h - 2.6, 0.93], [h - 1.9, 1.13], [h, 1.05]], { sides: 5 + Math.floor(rng.next() * 3) });
  }
  return m.geometry();
}
/** A slab on a torn root, for ledges that hang out over the way, and islands in the air. */
function shelf(): THREE.BufferGeometry {
  const m = new Mason(new Rng(77));
  m.column(0, 0, 13, [[-19, 0.1], [-11, 0.42], [-5, 0.72], [-2.6, 0.86], [-2, 1.04], [0, 1]], { sides: 9, flat: 1.25, rough: 0.2 });
  m.column(6, 4, 7, [[-13, 0.2], [-5, 0.7], [1.4, 0.94], [2, 1.1], [3.4, 1]], { sides: 7 });
  m.column(5, -8, 5, [[-9, 0.3], [-2, 0.8], [1, 1.1], [2, 1]], { sides: 6 });
  return m.geometry();
}
/** A ruined tower of the old city. */
function spire(): THREE.BufferGeometry {
  const m = new Mason(new Rng(31)), cut = { sides: 6, rough: 0.07, grow: 0.2 };
  m.column(0, 0, 9, [[-20, 1.2], [28, 1], [29, 1.16], [32, 1.16], [33, 0.9], [62, 0.78], [63, 0.92], [66, 0.9], [67, 0.6], [92, 0.46], [93, 0.56], [95, 0.5], [118, 0.06]], cut);
  m.column(-8, 3, 5, [[-20, 1.1], [44, 0.9], [45, 1.1], [47, 1], [58, 0.1]], cut);
  m.column(7, -5, 5.4, [[-20, 1.1], [30, 0.95], [31, 1.12], [33, 1.05], [52, 0.6], [53, 0.75], [55, 0.7]], cut);
  m.column(6, 8, 4, [[-20, 1.1], [20, 1], [21, 1.2], [23, 1.1]], cut);
  return m.geometry();
}
/** A great arch. One unit is half its width, and it stands one unit high above its springing. */
function arch(): THREE.BufferGeometry {
  const m = new Mason(new Rng(13)), N = 18, block = (corners: Vec3[], heart: Vec3, tone: number): void => {
    for (const [a, b, c, d] of [[0, 1, 2, 3], [4, 5, 6, 7], [0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7]] as const) {
      m.face(corners[a]!, corners[b]!, corners[c]!, heart, tone, 0.7);
      m.face(corners[a]!, corners[c]!, corners[d]!, heart, tone, 0.7);
    }
  };
  const band = (from: number, to: number, deep: number): void => {
    for (let i = 0; i < N; i++) {
      const gap = 0, a0 = Math.PI * (i / N + gap), a1 = Math.PI * ((i + 1) / N - gap), out = to * (i % 3 === 1 ? 1.03 : 1);
      const at = (a: number, r: number, z: number): Vec3 => [Math.cos(a) * r, Math.sin(a) * r, z], mid = (a0 + a1) / 2;
      block([at(a0, from, deep), at(a0, out, deep), at(a1, out, deep), at(a1, from, deep), at(a0, from, -deep), at(a0, out, -deep), at(a1, out, -deep), at(a1, from, -deep)], [Math.cos(mid) * (from + out) * 0.5, Math.sin(mid) * (from + out) * 0.5, 0], 0.8 + 0.4 * roll(i + from * 9));
    }
  };
  band(1, 1.13, 0.075);
  band(1.1, 1.2, 0.11);
  for (const side of [-1, 1]) for (const [y0, y1, w] of [[-1.6, -0.5, 0.15], [-0.52, -0.46, 0.19], [-0.46, -0.02, 0.14], [-0.04, 0.04, 0.18]] as const) {
    const x = side * 1.09, c = (sx: number, y: number, sz: number): Vec3 => [x + sx * w, y, sz * w * 0.9];
    block([c(-1, y0, 1), c(1, y0, 1), c(1, y1, 1), c(-1, y1, 1), c(-1, y0, -1), c(1, y0, -1), c(1, y1, -1), c(-1, y1, -1)], [x, (y0 + y1) / 2, 0], 0.95);
  }
  return m.geometry();
}
/** What is left of a stone ring, one unit from its middle. It frames the way into another land. */
export function brokenRing(): THREE.BufferGeometry {
  const m = new Mason(new Rng(29)), N = 18;
  for (let i = 0; i < N; i++) {
    if (i === 3 || i === 10 || i === 11) continue;
    const a0 = (Math.PI * 2 * (i + 0.06)) / N, a1 = (Math.PI * 2 * (i + 0.94)) / N, big = i % 3 === 0, from = 1.02 + 0.03 * roll(i), to = big ? 1.3 : 1.19, deep = big ? 0.15 : 0.1, mid = (a0 + a1) / 2;
    const at = (a: number, r: number, z: number): Vec3 => [Math.cos(a) * r, Math.sin(a) * r, z], c = [at(a0, from, deep), at(a0, to, deep), at(a1, to, deep), at(a1, from, deep), at(a0, from, -deep), at(a0, to, -deep), at(a1, to, -deep), at(a1, from, -deep)];
    for (const [p, q, s, t] of [[0, 1, 2, 3], [4, 5, 6, 7], [0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7]] as const) {
      m.face(c[p]!, c[q]!, c[s]!, at(mid, (from + to) / 2, 0), 0.8 + 0.4 * roll(i * 3), 0.5);
      m.face(c[p]!, c[s]!, c[t]!, at(mid, (from + to) / 2, 0), 0.8 + 0.4 * roll(i * 3), 0.5);
    }
  }
  return m.geometry();
}
function boulder(): THREE.BufferGeometry {
  return new Mason(new Rng(5)).column(0, 0, 1, [[-1, 0.25], [-0.5, 0.85], [0.15, 1], [0.7, 0.7], [1, 0.25]], { sides: 7, rough: 0.3 }).geometry();
}
function trunk(): THREE.BufferGeometry {
  const m = new Mason(new Rng(3)), limb = (a: Vec3, b: Vec3, ra: number, rb: number): void => {
    const ring = (p: Vec3, r: number): Vec3[] => [0, 1, 2, 3].map((i) => [p[0] + Math.cos(i * 1.571) * r, p[1], p[2] + Math.sin(i * 1.571) * r]);
    const x = ring(a, ra), y = ring(b, rb), heart = a.map((k, i) => (k + b[i]!) / 2) as Vec3;
    for (let i = 0; i < 4; i++) {
      m.face(x[i]!, x[(i + 1) % 4]!, y[(i + 1) % 4]!, heart, 0.5, 0);
      m.face(x[i]!, y[(i + 1) % 4]!, y[i]!, heart, 0.5, 0);
    }
  };
  limb([0, -1, 0], [-0.8, 3, 0], 0.62, 0.42);
  limb([-0.8, 3, 0], [-0.2, 6.4, 0.2], 0.42, 0.26);
  limb([-0.8, 3, 0], [-4.2, 5.8, 0.4], 0.3, 0.14);
  limb([-0.5, 4.8, 0], [2.6, 7.4, -0.3], 0.24, 0.1);
  return m.geometry();
}

// ---- Drawing many ----

interface Spot { s: number; /** The stone it grows on, if that can be smashed. */ on: number; m: number[]; own: [number, number, number, number] }
/** Many copies of one thing along the route. Only the stretch ahead of you is sent to be drawn. */
export class Crowd {
  readonly mesh: THREE.InstancedMesh;
  private readonly own: THREE.InstancedBufferAttribute;
  private spots: Spot[] = [];
  constructor(scene: THREE.Scene, geometry: THREE.BufferGeometry, material: THREE.Material, private readonly most: number, private readonly see: number, order = 0) {
    this.own = new THREE.InstancedBufferAttribute(new Float32Array(most * 4), 4).setUsage(THREE.DynamicDrawUsage) as THREE.InstancedBufferAttribute;
    geometry.setAttribute('own', this.own);
    this.mesh = new THREE.InstancedMesh(geometry, material, most);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = order;
    scene.add(this.mesh);
  }
  clear(): void { this.spots = []; }
  add(s: number, pose: Pose, [x, y, z]: Vec3, turn: number, [w, h, l]: Vec3, own: Spot['own'] = [0, 0, 0, 0], tip = 0, on = -1): void {
    // Turned on the spot, then stretched, then moved along the route's own axes.
    const c = Math.cos(turn), n = Math.sin(turn), ct = Math.cos(tip), st = Math.sin(tip), ax: Vec3 = [pose[0]!, 0, pose[2]!], az: Vec3 = [pose[6]!, 0, pose[8]!];
    const across = [ax[0] * c + az[0] * n, 0, ax[2] * c + az[2] * n], along = [az[0] * c - ax[0] * n, 0, az[2] * c - ax[2] * n];
    this.spots.push({ s, on, own, m: [across[0]! * ct * w, st * w, across[2]! * ct * w, 0, -across[0]! * st * h, ct * h, -across[2]! * st * h, 0, along[0]! * l, 0, along[2]! * l, 0, pose[9]! + ax[0] * x + az[0] * z, pose[10]! + y, pose[11]! + ax[2] * x + az[2] * z, 1] });
  }
  sort(): void { this.spots.sort((a, b) => a.s - b.s); }
  show(from: number, gone: ReadonlySet<number>): void {
    const m = this.mesh.instanceMatrix.array as Float32Array, o = this.own.array as Float32Array;
    let n = 0;
    for (const p of this.spots) {
      if (p.s < from - 45 || gone.has(p.on)) continue;
      if (p.s > from + this.see || n >= this.most) break;
      m.set(p.m, n * 16);
      o.set(p.own, n++ * 4);
    }
    this.mesh.count = n;
    this.mesh.visible = n > 0;
    this.mesh.instanceMatrix.needsUpdate = this.own.needsUpdate = true;
  }
}

/** Two flat cards share this: a card stands on its foot and faces you. */
function card(): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(1, 1);
  g.translate(0, 0.5, 0);
  return g;
}

/** A column of water: wide where it leaves the cloud, and breaking open at the top, above your reach. */
function plume(): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(1, 1, 1, 14, 24, true).translate(0, 0.5, 0), p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i), k = 1.03 + 0.05 * Math.sin(y * 31) + Math.max(0, y - 0.87) * 11 + Math.max(0, 0.2 - y) * 4;
    p.setX(i, p.getX(i) * k);
    p.setZ(i, p.getZ(i) * k);
  }
  return g;
}

const CLEAR = 700;
/** The cloud sea lies well below the lowest you can fly, so the drop is real. */
export const SEA = -17;
/** The height of the water in the drowned land. */
const WATER = SURFACE;

export class Canyon {
  /** Every colour in the picture, so a land or an hour can change without a new shader. */
  readonly tint = Object.fromEntries((Object.keys(DUSK) as (keyof Palette)[]).map((k) => [k, uniform(new THREE.Color())])) as unknown as Record<keyof Palette, Shader>;
  private readonly sunAt = uniform(new THREE.Vector3(0, 0.2, -1));
  private readonly key = uniform(new THREE.Vector3(-0.62, 0.62, 0.2).normalize());
  /** A drowned land: how much of it there is (0 or 1), how far your eye is under water, and how dark it is down there. */
  readonly water = { wet: uniform(0), deep: uniform(0), dark: uniform(0) };
  private readonly rock: THREE.Material;
  /** How far along the route you are, for things that wake as you come. */
  private readonly along = uniform(0);
  private readonly geyser: Crowd;
  private readonly curtain: Crowd;
  private readonly crags: Crowd[];
  private readonly reach: number[];
  private readonly shelf: Crowd;
  private readonly spire: Crowd;
  private readonly arch: Crowd;
  private readonly boulder: Crowd;
  private readonly trunk: Crowd;
  private readonly terrace: Crowd;
  private readonly sunk: Crowd;
  private readonly leaf: Crowd;
  private readonly fall: Crowd;
  private readonly mist: Crowd;
  private readonly around = new THREE.Group();
  private readonly sea: THREE.Mesh;
  /** The Standing Storm brings its own sky, and has no cliffs or leaves. */
  private bare = false;
  private palette = PALETTES[0]!;
  private shown = -1e9;
  private gone = 0;

  constructor(scene: THREE.Scene, warned: Shader, alarm: Shader, private readonly drawn = false) {
    this.rock = this.rockLook();
    this.geyser = new Crowd(scene, plume(), this.waterLook(warned, alarm, true), 16, 560);
    this.curtain = new Crowd(scene, new THREE.PlaneGeometry(1, 1, 10, 6).translate(0, 0.5, 0), this.waterLook(warned, alarm, false), 6, 700);
    const shapes = [crag(1, 30), crag(8, 44), crag(15, 60)];
    this.reach = shapes.map((g) => -g.boundingBox!.min.x);
    this.crags = shapes.map((g) => new Crowd(scene, g, this.rock, 46, CLEAR));
    this.shelf = new Crowd(scene, shelf(), this.rock, 30, 560);
    this.spire = new Crowd(scene, spire(), this.rock, 30, 900);
    this.arch = new Crowd(scene, arch(), this.rock, 8, 1000);
    this.boulder = new Crowd(scene, boulder(), this.rock, 60, 480);
    this.trunk = new Crowd(scene, trunk(), this.rock, 60, 380);
    // Bare and dark: a red top would say danger, and you can't reach these.
    this.terrace = new Crowd(scene, new Mason(new Rng(41)).column(0, 0, 13.5, [[-34, 0.7], [-9, 0.92], [-3, 0.9], [-2.4, 1.04], [0, 1]], { sides: 8, rough: 0.1 }).geometry(), this.rock, 60, 460);
    this.sunk = new Crowd(scene, new Mason(new Rng(43)).column(0, 0, 13.5, [[-24, 0.8], [-6, 1], [-1.6, 0.86], [0, 0.5]], { sides: 7, rough: 0.2, grow: 0 }).geometry(), this.rock, 60, 380);
    this.leaf = new Crowd(scene, card(), this.leafLook(), 620, 520);
    this.fall = new Crowd(scene, card(), this.fallLook(), 14, 520, 1);
    this.mist = new Crowd(scene, card(), this.mistLook(), 40, 420, 2);
    this.sea = new THREE.Mesh(new THREE.PlaneGeometry(2100, 2100).rotateX(-Math.PI / 2), this.seaLook());
    this.sea.frustumCulled = false;
    this.sea.renderOrder = 2;
    const sky = new THREE.Mesh(new THREE.SphereGeometry(1000, 32, 20), this.skyLook()), far = new THREE.Mesh(new THREE.CylinderGeometry(940, 940, 470, 48, 1, true), this.farLook());
    far.position.y = 175;
    for (const [i, m] of [sky, far].entries()) {
      m.frustumCulled = false;
      // Last, so nothing is painted twice behind a cliff.
      m.renderOrder = i ? -2 : 3;
      this.around.add(m);
    }
    scene.add(this.around, this.sea);
  }

  // ---- Looks ----

  /** The colour of the air, which is what everything far away becomes. */
  air(way: Shader): Shader {
    const flat = normalize(vec3(way.x, 0.0001, way.z)) as Shader, sun = normalize(vec3(this.sunAt.x, 0.0001, this.sunAt.z)) as Shader;
    const seen = mix(this.tint.haze, this.tint.glow, max(dot(flat, sun), 0).pow(6).mul(0.75)).toVar() as Shader;
    // Worked out only while your eye is under water, so no other land pays for it.
    If(this.water.deep.greaterThan(0), () => { seen.assign(mix(seen, this.murk(way), this.water.deep)); });
    return seen;
  }
  /** What the water itself looks like that way: light from above and ahead, until the dark closes in. */
  murk(way: Shader): Shader {
    const d = normalize(way) as Shader, ahead = max(dot(normalize(vec3(d.x, 0.0001, d.z)), normalize(vec3(this.sunAt.x, 0.0001, this.sunAt.z))), 0).pow(4) as Shader;
    const lit = smoothstep(-0.55, 0.7, d.y).mul(0.6).add(ahead.mul(0.5)) as Shader;
    return mix(mix(vec3(0.004, 0.038, 0.056), vec3(0.05, 0.3, 0.32), lit), vec3(0.002, 0.012, 0.022), this.water.dark.mul(0.9)) as Shader;
  }
  /** What water does to anything it touches: foam where it meets the surface, a net of light below, and distance swallowed. */
  private drowned(dry: Shader): Shader {
    const paint = dry.toVar() as Shader;
    If(this.water.wet.greaterThan(0.5), () => { paint.assign(this.soaked(paint)); });
    return paint;
  }
  private soaked(paint: Shader): Shader {
    const p = positionWorld as Shader, to = p.sub(cameraPosition) as Shader, away = length(to) as Shader, { deep, dark } = this.water, n = normalize(normalWorld) as Shader, t = time as Shader;
    const wave = p.x.mul(0.31).add(t.mul(1.3)).sin().add(p.z.mul(0.23).sub(t).sin()).mul(0.3) as Shader, under = smoothstep(0.1, -0.1, p.y.sub(WATER).sub(wave)) as Shader;
    const net = p.x.mul(0.37).add(p.y.mul(0.2)).add(t).sin().add(p.z.mul(0.33).sub(t.mul(0.8)).sin()).add(p.x.add(p.z).mul(0.21).add(p.y.mul(0.3)).add(t.mul(0.6)).sin()) as Shader;
    const light = smoothstep(0.3, 0.12, net.abs()).mul(n.y.mul(0.4).add(0.6)).mul(smoothstep(170, 30, away)).mul(float(1).sub(dark)).mul(smoothstep(-24, WATER, p.y)) as Shader;
    const soaked = paint.mul(vec3(0.42, 0.82, 0.86)).mul(dark.mul(-0.55).add(1)).add(vec3(0.1, 0.36, 0.34).mul(light).mul(0.5)) as Shader;
    // Far things go first. Seen from above, deep things go too.
    const gone = mix(smoothstep(0, 24, float(WATER).sub(p.y)).mul(0.8), smoothstep(14, mix(float(300), float(150), dark), away).pow(0.75), deep) as Shader;
    const foam = smoothstep(0.75, 0.5, p.y.sub(WATER).sub(wave).sub(0.2).abs()).mul(smoothstep(420, 60, away)) as Shader, damp = smoothstep(4.5, 3.6, p.y.sub(WATER).sub(wave.mul(2))).mul(0.42) as Shader;
    const wetted = mix(mix(paint, paint.mul(0.5), damp), mix(soaked, this.murk(to), gone), under) as Shader;
    return mix(wetted, this.tint.cloud, foam.mul(0.9)) as Shader;
  }
  /** Haze by distance, and thicker the lower you look: the canyon has no floor, only cloud. */
  hazed(dry: Shader, near = 48, far = CLEAR): Shader {
    const paint = this.drowned(dry) as Shader;
    const to = positionWorld.sub(cameraPosition) as Shader, away = length(to) as Shader;
    // Drawn, the haze is what tells near from far, so it starts sooner.
    const deep = (this.drawn ? smoothstep(near * 0.7, far, away).pow(0.72).mul(0.95) : smoothstep(near, far, away).pow(0.8)) as Shader, sunk = smoothstep(4, SEA, positionWorld.y).mul(float(1).sub(this.water.wet)) as Shader, low = sunk.mul(sunk).mul(smoothstep(10, 150, away).mul(0.6).add(0.4)).mul(this.drawn ? smoothstep(60, 420, away).mul(0.8) : 1) as Shader;
    return mix(paint, mix(this.air(to), this.tint.cloud, low.mul(0.3)), clamp(max(deep, low), 0, 1)) as Shader;
  }
  private rockLook(): THREE.Material {
    const m = new THREE.MeshBasicNodeMaterial({ fog: false });
    m.colorNode = Fn(() => this.hazed(this.stoneColour()))();
    return m;
  }
  private stoneColour(): Shader {
      const { dark, rock, edge, leaf, bloom, haze } = this.tint, mark: Shader = attribute('mark', 'vec2'), n = normalize(normalWorld) as Shader, p = positionWorld as Shader;
      const flat = step(0.72, abs(n.y)) as Shader, side = normalize(vec2(n.z, n.x.negate()).add(vec2(1e-4, 0))) as Shader;
      const at = mix(vec2(dot(p.xz, side).div(30), p.y.div(40)), p.xz.div(34), flat) as Shader;
      const big: Shader = texture(stoneTexture(), at), fine: Shader = texture(stoneTexture(), at.mul(3.3).add(0.37));
      if (this.drawn) {
        const away = length(p.sub(cameraPosition)) as Shader, pen = away.mul(0.0016).add(0.02) as Shader;
        // Shade, a narrow half tone, then light: each cut clean, along the broken plates.
        const facing = dot(n, this.key).add(big.r.sub(0.5).mul(0.42)).add(fine.r.sub(0.5).mul(0.2)) as Shader, half = mix(dark, rock, 0.42) as Shader;
        const lit = band(band(mix(dark, haze, 0.05) as Shader, half, facing, 0.02), rock, facing, 0.3) as Shader;
        // Worn plates: no two quite alike, chipped along their edges, with streaks running down from the ledges.
        const plate = big.r.mul(0.6).add(fine.r.mul(0.4)).mul(5).floor().div(5).mul(0.5).add(0.76) as Shader, chip = smoothstep(0.5, 0.56, fine.b) as Shader, crack = smoothstep(0.62, 0.7, big.b) as Shader;
        const run: Shader = texture(stoneTexture(), vec2(dot(p.xz, side).div(9), p.y.div(130))), rust = smoothstep(0.6, 0.72, run.a).mul(float(1).sub(flat)) as Shader;
        const layer = p.y.add(dot(p.xz, side).mul(0.09).sin().mul(1.3)).add(big.a.mul(1.6)).div(4.6) as Shader, off = abs(fract(layer).sub(0.5)).mul(4.6) as Shader, stroke = smoothstep(pen.mul(1.6), pen, off).mul(float(1).sub(flat)) as Shader;
        const seen = smoothstep(420, 70, away) as Shader;
        let stone = lit.mul(mix(float(1), plate, seen)).mul(mark.x.sub(1).mul(0.4).add(1)) as Shader;
        stone = stone.mul(max(max(chip.mul(0.5), crack.mul(0.62)), max(rust.mul(0.26), stroke.mul(0.5))).mul(seen).mul(-1).add(1)) as Shader;
        // The low sun catches the upper lip of every plate.
        stone = stone.add(edge.mul(smoothstep(0.3, 0.42, big.g.add(fine.g.mul(0.5)))).mul(smoothstep(0, 0.3, facing)).mul(seen).mul(0.2)) as Shader;
        const grown = smoothstep(0.6, 0.62, n.y.mul(mark.y).add(big.r.sub(0.5).mul(0.5)).add(fine.r.sub(0.5).mul(0.25))) as Shader;
        return mix(stone, band(leaf, bloom, fine.a.mul(0.5).add(big.r.mul(0.5)), 0.5), grown) as Shader;
      }
      const tone = big.r.mul(0.62).add(fine.r.mul(0.38)) as Shader, lit = dot(n, this.key) as Shader;
      const sunny = smoothstep(0.02, 0.62, lit.add(tone.sub(0.45).mul(0.7))) as Shader;
      let paint = mix(dark.mul(tone.mul(1.5).add(0.55)), rock.mul(tone.mul(1.25).add(0.45)), sunny).mul(mark.x) as Shader;
      // The dry brush: broken plates catch the sun on their upper edge.
      paint = paint.add(edge.mul(big.g.mul(0.5).add(fine.g.mul(0.22))).mul(smoothstep(-0.35, 0.5, lit)).mul(0.75));
      paint = paint.mul(float(1).sub(big.b.mul(0.5)).sub(fine.b.mul(0.18)));
      // Cool light from the open sky, so shade is never just black.
      paint = paint.add(haze.mul(smoothstep(-1, 1, n.y).mul(0.07).add(0.022)));
      const grown = smoothstep(0.5, 0.74, n.y.mul(mark.y).add(tone.sub(0.5).mul(0.35))) as Shader;
      return mix(paint, mix(leaf, bloom, smoothstep(0.3, 0.75, fine.a.mul(0.6).add(tone.mul(0.5)))).mul(0.8), grown) as Shader;
  }
  /** Worn machines: pale plate, dark iron, lamps, cloth and brass. The second mark says which. With `warns` it is drawn by `Parts`, whose extra number turns one red when it stands on your line. */
  ironLook(warns = false): THREE.Material {
    const m = new THREE.MeshBasicNodeMaterial({ fog: false });
    m.colorNode = Fn(() => {
      const { dark, haze, carved, edge, bloom, leaf, sun } = this.tint, mark: Shader = attribute('mark', 'vec2'), n = normalize(normalWorld) as Shader, p = positionGeometry as Shader, own = normalGeometry as Shader, away = length((positionWorld as Shader).sub(cameraPosition)) as Shader;
      // Painted on in the machine's own metres, so nothing slides when it moves.
      const is = (k: number): Shader => step(abs(mark.y.sub(k)), 0.5) as Shader, side = normalize(vec2(own.z, own.x.negate()).add(vec2(1e-4, 0))) as Shader, flat = step(0.72, abs(own.y)) as Shader;
      const at = mix(vec2(dot(p.xz, side), p.y), p.xz, flat) as Shader, big: Shader = texture(stoneTexture(), at.div(34)), fine: Shader = texture(stoneTexture(), at.div(13).add(0.4)), run: Shader = texture(stoneTexture(), vec2(at.x.div(11), at.y.div(120)));
      const facing = dot(n, this.key).add(big.r.sub(0.5).mul(0.34)) as Shader, seen = smoothstep(520, 90, away) as Shader;
      // Riveted sheets, laid like brick.
      const size = mix(vec2(17, 12.5), vec2(9, 60), is(1)) as Shader, sheet = at.div(size) as Shader, row = sheet.y.floor() as Shader, cell = fract(vec2(sheet.x.add(row.mul(0.37)), sheet.y)) as Shader, pen = away.mul(0.0014).add(0.03) as Shader;
      const gap = vec2(0.5).sub(abs(cell.sub(0.5))).mul(size) as Shader, seam = smoothstep(pen.mul(1.7), pen, gap.x.min(gap.y)) as Shader, luck = fract(sin(dot(vec2(sheet.x.add(row.mul(0.37)).floor(), row), vec2(12.99, 78.23)) as Shader).mul(43758.5)) as Shader;
      const wear = max(max(smoothstep(0.72, 0.76, fine.b).mul(0.55), seam.mul(0.55)), smoothstep(0.6, 0.72, run.a).mul(mix(float(0.24), float(0.08), is(1)))) as Shader, clean = wear.mul(seen).mul(-1).add(1) as Shader;
      const bone = carved.mul(0.72) as Shader, plate = band(band(mix(dark, bone, 0.12) as Shader, bone.mul(0.42) as Shader, facing, 0.02), bone, facing, 0.26).mul(mix(float(1), luck.mul(0.3).add(0.8), seen)).mul(clean) as Shader;
      const iron = band(mix(dark.mul(0.5), haze, 0.025) as Shader, mix(dark, vec3(0.42, 0.4, 0.46), 0.13) as Shader, facing, 0.24).mul(clean) as Shader;
      const cloth = band(leaf, bloom, facing.add(big.a.sub(0.5).mul(0.5)), 0.08) as Shader, brass = band(band(vec3(0.02, 0.011, 0.012), vec3(0.085, 0.043, 0.026), facing.add(fine.a.sub(0.5).mul(0.3)), 0.02), vec3(0.27, 0.13, 0.055), facing.add(fine.a.sub(0.5).mul(0.4)), 0.5).add(edge.mul(smoothstep(0.6, 0.7, facing)).mul(0.4)) as Shader;
      const worn = mix(mix(mix(plate, iron, is(1)), cloth, is(3)), brass, is(4)).mul(mix(mark.x, float(1), is(3))) as Shader;
      const lamps = mix(edge, sun, 0.12).mul(1.25) as Shader;
      const aged = mix(worn, band(vec3(0.012, 0.035, 0.036), vec3(0.075, 0.17, 0.145), facing.add(fine.r.sub(0.5).mul(0.3)), 0.24).mul(clean), is(5)) as Shader;
      const shown = warns ? mix(aged, aged.mul(vec3(0.8, 0.16, 0.13)).add(vec3(0.34, 0.03, 0.02)), (attribute('tint', 'vec4') as Shader).w) as Shader : aged;
      return mix(this.hazed(shown, 70, 1150), lamps, is(2).mul(smoothstep(1100, 200, away).mul(0.8).add(0.2)));
    })();
    return m;
  }
  /** A model that wears a painting: three flat tones over it, the shade between its parts, and the land's haze. */
  paintedLook(map: THREE.Texture): THREE.Material {
    const m = new THREE.MeshBasicNodeMaterial({ fog: false });
    m.colorNode = Fn(() => {
      const skin: Shader = attribute('skin', 'vec3'), plate = (texture(map, skin.xy) as Shader).rgb as Shader, facing = dot(normalize(normalWorld), this.key) as Shader;
      const tone = mix(vec3(0.34, 0.27, 0.4), mix(vec3(0.66, 0.57, 0.63), vec3(1.12, 0.98, 0.9), smoothstep(0.36, 0.42, facing)), smoothstep(-0.06, 0, facing)) as Shader;
      return this.hazed(plate.mul(tone).mul(skin.z.mul(0.72).add(0.28)) as Shader, 70, 1150);
    })();
    return m;
  }
  private leafLook(): THREE.Material {
    const m = new THREE.MeshBasicNodeMaterial({ fog: false, side: THREE.DoubleSide }), own: Shader = attribute('own', 'vec4');
    // Leaves stir. The higher on the card, the more.
    const swing = (time as Shader).mul(1.7).add(own.z.mul(40)).sin().mul(0.022) as Shader;
    m.positionNode = (positionLocal as Shader).add(vec3(swing.mul(uv().y), 0, 0));
    // Drawn leaves are simple clumps: a softer copy of the picture, cut clean.
    const at = uv().mul(0.5).add(own.xy), paint: Shader = this.drawn ? (texture(leaves(), at) as Shader).bias(2) : texture(leaves(), at);
    const { leaf, bloom, edge } = this.tint;
    // One flat surface each, or every leaf would get its own outline.
    m.userData.pen = 0.2;
    m.colorNode = this.drawn ? Fn(() => this.hazed(band(leaf.mul(0.5) as Shader, band(leaf, mix(bloom, edge, own.w.mul(0.12)) as Shader, paint.r, 0.62), paint.r, 0.3), 40, 760))() : Fn(() => this.hazed(mix(leaf.mul(0.55), mix(leaf, bloom, smoothstep(0.32, 0.8, paint.r)), smoothstep(0.06, 0.4, paint.r)).mul(own.w.mul(0.5).add(0.75)).add(edge.mul(smoothstep(0.76, 1, paint.r).mul(0.3))), 40, 760))();
    m.opacityNode = paint.a;
    m.alphaTest = 0.42;
    return m;
  }
  private fallLook(): THREE.Material {
    const m = new THREE.MeshBasicNodeMaterial({ fog: false, transparent: true, depthWrite: false, side: THREE.DoubleSide }), own: Shader = attribute('own', 'vec4');
    m.colorNode = Fn(() => {
      const at = uv() as Shader, drop = float(1).sub(at.y).pow(0.8) as Shader;
      const rope: Shader = texture(stoneTexture(), vec2(at.x.mul(0.16).add(own.z), drop.mul(0.13).sub(time.mul(0.3)))), broad: Shader = texture(noiseTexture(), vec2(at.x.mul(0.3).add(own.z), drop.mul(0.3).sub(time.mul(0.24))));
      const cut = this.drawn ? [0.5, 0.53] as const : [0.34, 0.68] as const, white = smoothstep(cut[0], cut[1], rope.a.mul(0.6).add(broad.r.mul(0.45))) as Shader, side = smoothstep(1, 0.6, abs(at.x.sub(0.5)).mul(2).add(broad.r.sub(0.5).mul(0.5))) as Shader;
      return vec4(this.hazed(mix(this.tint.shade, this.tint.cloud.mul(1.06), white)), side.mul(white.mul(0.5).add(0.42)).mul(smoothstep(0, 0.12, at.y)).mul(smoothstep(12, 45, length(positionWorld.sub(cameraPosition)))));
    })();
    return m;
  }
  private mistLook(): THREE.Material {
    const m = new THREE.MeshBasicNodeMaterial({ fog: false, transparent: true, depthWrite: false, side: THREE.DoubleSide }), own: Shader = attribute('own', 'vec4');
    m.positionNode = (positionLocal as Shader).add(vec3((time as Shader).mul(0.13).add(own.z.mul(9)).sin().mul(0.09), 0, 0));
    m.colorNode = Fn(() => {
      const paint: Shader = texture(mist(), uv()), away = length(positionWorld.sub(cameraPosition)) as Shader;
      const tone = mix(this.tint.shade, this.tint.cloud, smoothstep(0.25, 0.8, paint.r)) as Shader;
      // Gone before it reaches you, so it never blinds you.
      // Over water it has to end softly, or the surface cuts it off in a straight line.
      const rest = this.drawn ? smoothstep(SEA + 0.5, SEA + 9, positionWorld.y).mul(0.6) : float(1);
      return vec4(mix(tone, this.air(positionWorld.sub(cameraPosition)), smoothstep(60, 420, away).mul(0.7)), paint.a.mul(own.w).mul(rest).mul(smoothstep(24, 80, away)));
    })();
    return m;
  }
  private seaLook(): THREE.Material {
    const m = new THREE.MeshBasicNodeMaterial({ fog: false });
    m.userData.pen = 0.9;
    m.colorNode = Fn(() => {
      const p = positionWorld.xz as Shader, to = positionWorld.sub(cameraPosition) as Shader, away = length(to) as Shader, drift = vec2(time.mul(0.004), time.mul(0.0024)) as Shader;
      const at = p.div(330).add(drift) as Shader, small = p.div(96).sub(drift.mul(1.7)) as Shader;
      const heap = (o: number): Shader => (texture(noiseTexture(), at.add(o)) as Shader).r.mul(0.66).add((texture(noiseTexture(), small.add(o * 2.2)) as Shader).r.mul(0.34)) as Shader;
      const h = heap(0), lit = h.sub(heap(0.012)).mul(6).add(0.5) as Shader;
      if (this.drawn) {
        // Dark water. It holds the sky far off, and close by it is nearly black, so the ship and its fire stand out.
        const look = to.div(away) as Shader, graze = float(1).sub(look.y.negate()).clamp(0, 1).pow(3.2) as Shader;
        const ripple: Shader = texture(noiseTexture(), vec2(p.x.div(26), p.y.div(190)).add(drift.mul(5))), swell: Shader = texture(noiseTexture(), vec2(p.x.div(120), p.y.div(420)).sub(drift.mul(2)));
        let paint = mix(mix(this.tint.shade, this.tint.high, 0.1), mix(this.tint.high, this.air(to), 0.55).mul(0.8), graze.mul(0.9).add(ripple.r.sub(0.5).mul(0.3)).clamp(0, 1)) as Shader;
        // Long broken reflections of the light ahead.
        const shine = smoothstep(0.57, 0.6, ripple.r.mul(0.7).add(swell.b.mul(0.36))) as Shader;
        paint = mix(paint, mix(this.tint.haze, this.tint.glow, swell.r), shine.mul(smoothstep(0.35, 0.75, graze)).mul(0.5));
        // Foam, torn into streaks along the way you fly.
        const foam: Shader = texture(stoneTexture(), vec2(p.x.div(150), p.y.div(480))), fleck = smoothstep(0.6, 0.7, foam.a.mul(0.5).add(swell.r.mul(0.5)).add(ripple.r.mul(0.08))) as Shader;
        paint = mix(paint, this.tint.cloud.mul(0.82), fleck.mul(0.42).mul(smoothstep(8, 60, away).mul(0.6).add(0.4)));
        return mix(paint, this.air(to), smoothstep(120, 720, away).pow(0.8));
      }
      const deep = mix(this.tint.shade.mul(0.7), mix(this.tint.shade, this.tint.haze, 0.5), smoothstep(0.2, 0.55, h)) as Shader;
      const paint = mix(deep, this.tint.cloud, smoothstep(0.24, 0.74, h.mul(0.62).add(lit.mul(0.42)))) as Shader;
      return mix(paint, this.air(to), smoothstep(40, 640, away).pow(0.8));
    })();
    return m;
  }
  private skyLook(): THREE.Material {
    const m = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide, fog: false, depthWrite: false });
    m.userData.pen = 'glow';
    m.colorNode = Fn(() => {
      const d = normalize(positionLocal) as Shader, sun = normalize(this.sunAt) as Shader, near = max(dot(d, sun), 0) as Shader, { high, zenith, glow, cloud } = this.tint;
      let paint = mix(this.air(d), mix(high, zenith, smoothstep(0.22, 0.8, d.y)), smoothstep(0, 0.4, d.y)) as Shader;
      paint = mix(paint, glow, near.pow(9).mul(0.6));
      // Thin painted cloud, drawn out along the horizon.
      const at = vec2(d.x.div(d.y.add(0.35)).mul(0.24), d.y.mul(1.05)) as Shader, streak: Shader = texture(noiseTexture(), at.add(vec2(time.mul(0.0008), 0)));
      const wisp = streak.r.mul(0.7).add(streak.b.mul(0.34)) as Shader, streaks = (this.drawn ? smoothstep(0.56, 0.575, wisp) : smoothstep(0.5, 0.74, wisp)).mul(smoothstep(0.04, 0.14, d.y)).mul(smoothstep(0.75, 0.3, d.y)) as Shader;
      paint = mix(paint, cloud, streaks.mul(near.pow(3).mul(0.4).add(0.3)));
      // The old moon stands over the city, day and night, with what is left of its rings.
      const moonAt = normalize(vec3(0.4, 0.4, -1)) as Shader, moon = max(dot(d, moonAt), 0) as Shader, sun0 = this.tint.sun.mul(1.5) as Shader, face: Shader = texture(noiseTexture(), d.xy.mul(2.6));
      const shine = smoothstep(-0.1, 0.13, d.x.sub(moonAt.x).negate().add(d.y.sub(moonAt.y).mul(0.5)).add(0.07)) as Shader;
      if (this.drawn) {
        // A small black sun behind the moon: one hard ring of light.
        const gap = moon.oneMinus().mul(2).sqrt() as Shader;
        paint = mix(paint, this.tint.zenith.mul(0.5), smoothstep(0.064, 0.0625, gap));
        return mix(mix(paint.add(glow.mul(smoothstep(0.2, 0.062, gap).pow(3).mul(step(0.0625, gap)).mul(0.55))), sun0, smoothstep(0.0035, 0.0015, gap.sub(0.064).abs()).mul(smoothstep(-0.05, 0.05, moonAt.x.sub(d.x).add(0.03)))), this.murk(d), this.water.deep);
      }
      paint = mix(paint, mix(high, cloud, face.r.mul(0.35).add(0.62)), smoothstep(0.98955, 0.98985, moon).mul(shine.mul(0.62).add(0.1)));
      const tilt = d.sub(moonAt) as Shader, across = tilt.x.mul(0.86).add(tilt.y.mul(0.5)) as Shader, up2 = tilt.y.mul(0.86).sub(tilt.x.mul(0.5)) as Shader, orbit = length(vec2(across, up2.mul(4.4))) as Shader;
      const band2 = smoothstep(0.235, 0.24, orbit).mul(smoothstep(0.275, 0.27, orbit)).add(smoothstep(0.285, 0.288, orbit).mul(smoothstep(0.3, 0.297, orbit)).mul(0.6)) as Shader;
      paint = mix(paint, cloud, band2.mul(0.34).mul(max(step(up2, 0), smoothstep(0.98985, 0.9895, moon))));
      const disc = smoothstep(0.9905, 0.9916, near) as Shader;
      return mix(paint.add(this.tint.sun.mul(near.pow(50).mul(0.16))), this.tint.sun.mul(1.12), disc);
    })();
    return m;
  }
  private farLook(): THREE.Material {
    const m = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide, fog: false, transparent: true, depthWrite: false });
    m.colorNode = Fn(() => {
      const paint: Shader = texture(skyline(), uv().mul(vec2(3, 1))), air = this.air(positionLocal) as Shader;
      return vec4(mix(air, mix(this.tint.high, this.tint.rock, 0.45).mul(0.62), paint.r.mul(0.95).mul(float(1).sub(this.water.deep))), paint.a.mul(smoothstep(0, 0.2, uv().y).mul(0.3).add(0.7)));
    })();
    return m;
  }

  // ---- Colour and light ----

  paint(p: Palette): void {
    this.palette = p;
    this.bare = p === DRAWN[5] || p === PALETTES[5];
    for (const o of this.around.children) o.visible = !this.bare;
    this.day(0);
  }
  day(k: number): void {
    const t = this.bare ? 0 : Math.max(0, Math.min(1, (k - 0.3) / 0.7)), dusk = t * t * (3 - 2 * t), to = new THREE.Color();
    for (const key of Object.keys(DUSK) as (keyof Palette)[]) ((this.tint[key] as unknown as { value: THREE.Color }).value).set(this.palette[key]).lerp(to.set((this.drawn ? DRAWN_DUSK : DUSK)[key]), dusk * 0.85);
    this.sunAt.value.y = 0.27 - 0.3 * k;
    this.lamps.value = 0.75 + k * 0.7;
  }

  // ---- Planting ----

  build(g: Flight, pose: (s: number, x: number, y: number) => Pose): void {
    const all = [...this.crags, this.shelf, this.spire, this.arch, this.boulder, this.trunk, this.leaf, this.fall, this.mist, this.terrace, this.sunk, this.geyser, this.curtain], end = g.length + 950;
    // Each layer has its own dice. By the city they always fall the same way, so you come home to the place you left.
    const town = g.verge(0) > 0, seed = town ? 5 : g.leg * 77 + 5;
    let layer = 0, rng = new Rng(seed);
    const from = (first: number): number => {
      rng = new Rng(seed + ++layer * 1009);
      return town ? -1060 : first;
    };
    for (const c of all) c.clear();
    const edge = (s: number, by = 16): number => Math.max(...[-by, 0, by].map((d) => g.half(s + d) + g.verge(s + d)));
    const cell = { a: [0, 0.5], b: [0.5, 0.5], bush: [0, 0], vine: [0.5, 0] } as const;
    const sprig = (s: number, at: Vec3, w: number, h: number, kind: keyof typeof cell, turn = 0, on = -1): void => this.leaf.add(s, pose(s, at[0], at[1]), [0, 0, at[2]], turn, [rng.next() < 0.5 ? w : -w, h, 1], [...cell[kind], rng.next(), rng.next()], 0, on);
    const tree = (s: number, x: number, y: number, k: number): void => {
      const way = x > 0 ? 1 : -1;
      this.trunk.add(s, pose(s, x, y), [0, 0, 0], way > 0 ? 0 : Math.PI, [k, k, k]);
      for (const [dx, dy, w, h] of [[-3.4, 4.2, 11, 6.4], [0.4, 5.2, 13, 8], [3, 6, 9, 5.6]] as const) sprig(s, [x + dx * k * way, y + dy * k - h * k * 0.25, rng.range(-1.4, 1.4) * k], w * k * rng.range(0.9, 1.25), h * k, rng.next() < 0.5 ? 'a' : 'b', rng.range(-0.3, 0.3));
    };
    // Where the land's own giants walk, the cliffs stand back.
    const room = (g as { realm?: Realm | null }).realm?.open ?? [], open = (s: number, by: number): boolean => room.some((o) => s > o.from - by + 40 && s < o.to + by - 40);
    // The drowned land has its own towers and streets. Only its trees and its arches grow here.
    const sunken = (g as { land?: number }).land === DROWNED && !town;
    this.water.wet.value = sunken ? 1 : 0;
    this.water.deep.value = this.water.dark.value = 0;
    this.sea.visible = !sunken;
    if (sunken) for (const side of [-1, 1]) for (let s = from(-20); s < end; s += rng.range(54, 92)) {
      // Islands of old garden, with coral trees on them.
      const x = side * (edge(s) + rng.range(12, 20)), y = SURFACE + rng.range(1.5, 7), k = rng.range(0.7, 1);
      this.terrace.add(s, pose(s, x, 0), [0, y, 0], rng.range(0, 6), [k, 1.3, k]);
      tree(s, x - side * 2, y, rng.range(1.5, 2.6));
      for (let i = 0; i < 3; i++) sprig(s, [x - side * rng.range(2, 9), y - 0.6, rng.range(-7, 7)], rng.range(6, 10), rng.range(3, 5), 'bush', rng.range(-0.4, 0.4));
      if (rng.next() < 0.6) sprig(s, [x - side * 11 * k, y - 9, rng.range(-3, 5)], 7, 9, 'vine', side * 0.5);
    }
    for (const side of sunken ? [] : [-1, 1]) {
      const turn = side > 0 ? 0 : Math.PI;
      // The near cliffs: dark, broken, and never quite touching where you fly.
      for (let s = from(-50); s < end; s += rng.range(23, 31)) {
        if (this.bare || g.inCave(s) > 0.02 || open(s, 96)) continue;
        const pick = Math.floor(rng.next() * 3), k = rng.range(0.85, 1.2), tall = rng.range(0.7, 1.25), x = side * (edge(s) + this.reach[pick]! * k + rng.range(0, 3)), top = [30, 44, 60][pick]! * tall;
        this.crags[pick]!.add(s, pose(s, x, 0), [0, 0, 0], turn + rng.range(-0.1, 0.1), [k, tall, k]);
        const lip = side * (edge(s) + 3.5);
        for (let i = 0; i < 4; i++) sprig(s, [lip + side * rng.range(0, 8), top * rng.range(0.22, 0.46), rng.range(-13, 13)], rng.range(5, 10), rng.range(3, 5.5), 'bush', rng.range(-0.4, 0.4));
        if (rng.next() < 0.5) sprig(s, [lip + side * rng.range(-1, 2), top * 0.3 - 11, rng.range(-10, 14)], rng.range(6, 10), 12, 'vine', side * 0.5);
        if (rng.next() < 0.55) tree(s, side * (edge(s) + rng.range(6, 14)), top * rng.range(0.36, 0.52), rng.range(0.9, 1.7));
        if (rng.next() < 0.13) {
          const h = top * rng.range(0.5, 0.75);
          this.fall.add(s, pose(s, side * (edge(s) + 5), 0), [0, SEA, 15], side * -0.35, [rng.range(7, 13), h - SEA, 1], [0, 0, rng.next(), 0]);
          this.mist.add(s, pose(s, side * (edge(s) - 1), SEA - 4), [0, 0, 17], 0, [36, 22, 1], [0, 0, rng.next(), 0.8]);
        }
      }
      // The next row back, taller and paler, seen through the gaps.
      for (let s = from(-20); s < end; s += rng.range(48, 74)) {
        if (this.bare || g.inCave(s) > 0.02 || open(s, 80)) continue;
        const pick = 1 + Math.floor(rng.next() * 2), k = rng.range(1.5, 2.2), x = side * (edge(s) + 46 + rng.range(0, 36));
        this.crags[pick]!.add(s, pose(s, x, 0), [0, 0, 0], turn + rng.range(-0.5, 0.5), [k, rng.range(1.5, 2.3), k]);
      }
      for (let s = from(40); s < end; s += rng.range(90, 150)) if (!this.bare) this.spire.add(s, pose(s, side * (edge(s) + rng.range(75, 210)), 0), [0, 0, 0], rng.range(0, 6), [1.2, rng.range(1, 1.7), 1.2]);
      // Ledges that hang out over the way, well above the highest you can fly.
      for (let s = from(130); s < end; s += rng.range(120, 210)) {
        if (this.drawn || g.inCave(s) > 0 || g.inCave(s + 30) > 0 || g.inCave(s - 30) > 0) continue;
        const y = rng.range(72, 86), x = side * (edge(s) + rng.range(-2, 5)), k = rng.range(0.9, 1.3);
        this.shelf.add(s, pose(s, x, y), [0, 0, 0], turn, [k * 1.3, k, k]);
        tree(s, x + side * -3, y, rng.range(1.2, 1.9));
        for (let i = 0; i < 4; i++) sprig(s, [x - side * rng.range(0, 13), y - 12.4, rng.range(-6, 10)], 9, 13, 'vine');
      }
      for (let s = from(60); s < end; s += rng.range(34, 60)) {
        if (this.drawn || g.inCave(s) > 0) continue;
        const big = rng.range(0.8, 3.4);
        this.boulder.add(s, pose(s, side * (edge(s) + rng.range(2, 40)), rng.range(56, 100)), [0, 0, 0], rng.range(0, 6), [big, big * rng.range(1, 1.7), big], [0, 0, 0, 0], rng.range(-0.5, 0.5));
      }
      for (let s = from(30); s < end; s += rng.range(26, 44)) if (g.inCave(s) === 0) this.mist.add(s, pose(s, side * (edge(s) + rng.range(-7, 12)), rng.range(-24, -14) - (this.drawn ? 8 : 0)), [0, 0, 0], 0, [rng.range(38, 72), rng.range(18, 34), 1], [0, 0, rng.next(), rng.range(0.45, 0.85)]);
    }
    rng = new Rng(seed + 77777);
    // Leaves on what you can hit, too. They soften the top and the underside, and never hide an edge.
    for (const b of g.blocks) {
      if (this.bare) break;
      const w = g.half(b.s0), from = Math.max(b.x0, -w), to = Math.min(b.x1, w), wide = to - from, some = (): number => from + wide * rng.next(), mid = (b.x0 + b.x1) / 2, { kind = 'rock' } = b;
      if (kind === 'geyser') {
        this.geyser.add(b.s0, pose((b.s0 + b.s1) / 2, mid, SEA), [0, 0, 0], rng.range(0, 6), [(b.x1 - b.x0) / 2, 76, (b.x1 - b.x0) / 2], [b.s0, rng.next(), b.id, 12], 0, b.id);
        this.mist.add(b.s0, pose(b.s0, mid, SEA - 5), [0, 0, 5], 0, [26, 20, 1], [0, 0, rng.next(), 0.9], 0, b.id);
      } else if (kind === 'fall') {
        this.curtain.add(b.s0, pose(b.s0, mid, SEA), [0, 0, 0], 0, [b.x1 - b.x0, 76, 1], [b.s0, rng.next(), b.id, b.x1 - b.x0], 0, b.id);
        for (let i = 0; i < 2; i++) this.mist.add(b.s0, pose(b.s0, b.x0 + (b.x1 - b.x0) * (i ? 0.75 : 0.25), SEA - 6), [0, 0, 6 + i * 3], 0, [44, 27, 1], [0, 0, rng.next(), 0.95], 0, b.id);
      } else if (kind === 'tree') {
        // The crown spreads above the highest you can fly.
        for (let i = 0; i < 5; i++) sprig(b.s0, [mid + (i - 2) * 6 + rng.range(-2, 2), 49 + rng.range(0, 5) - Math.abs(i - 2) * 1.2, rng.range(-3, 3)], rng.range(20, 28), rng.range(12, 16), i % 2 ? 'a' : 'b', 0, b.id);
        for (let i = 0; i < 2; i++) sprig(b.s0, [mid + rng.range(-9, 9), 40, 1], 8, 12, 'vine', 0, b.id);
      } else if (b.log) {
        const y = (x: number): number => b.log!.y + b.log!.lean * x;
        for (let i = 0; i < 5; i++) { const x = some(); sprig(b.s0 + 3, [x, y(x) - b.log.r - 3.2, 0], rng.range(6, 10), 4.6, 'vine', 0, b.id); }
        for (let i = 0; i < 5; i++) { const x = some(); sprig(b.s0 + 3, [x, y(x) + b.log.r * 0.7, 0], rng.range(6, 10), rng.range(2.4, 3.6), 'bush', 0, b.id); }
        for (const k of [-1, 1]) sprig(b.s0 + 3, [k * (w + 3), y(k * (w + 3)) - 3, -1], 24, 15, 'a', 0, b.id);
      } else if (b.y1 < 50) {
        // An island's lower half carries nothing. Its top is where the tree is.
        const top = !g.blocks.some((o) => o !== b && o.kind === kind && Math.abs(o.y0 - b.y1) < 0.01 && o.s0 < b.s1 && o.s1 > b.s0 && o.x1 > b.x0 && o.x0 < b.x1);
        const cut = kind === 'bridge' || kind === 'gate';
        if (top && wide > 4) for (let i = 0; i < Math.min(cut ? 3 : 6, 1 + wide / 11); i++) sprig(b.s0, [some(), b.y1 - 0.5, -rng.range(2, 4)], rng.range(5, 9), rng.range(2.2, 3.4), 'bush', 0, b.id);
        if (kind === 'island' && top) {
          const k = rng.range(0.9, 1.35), x = mid + rng.range(-3, 3);
          for (const [dx, dy, tw, th] of [[-4, 3.4, 12, 7], [1, 4.4, 15, 9], [4, 5, 10, 6]] as const) sprig(b.s0 + 5, [x + dx * k, b.y1 + dy * k - 1.5, dx * 0.2], tw * k, th * k, dx > 0 ? 'a' : 'b', 0, b.id);
          this.trunk.add(b.s0 + 5, pose(b.s0 + 5, x, b.y1), [0, 0, 0], 0, [k, k, k], [0, 0, 0, 0], 0, b.id);
        }
        if (b.y0 > 4) for (let i = 0; i < Math.min(cut ? 6 : 3, wide / 8); i++) sprig(b.s0, [some(), b.y0 - 2.6, 0.3], rng.range(4, 8), 3.6, 'vine', 0, b.id);
      }
    }
    // Sunken rock under your flight. It never comes near the lowest you can fly, and it makes speed easy to feel.
    for (let s = from(-30); s < end; s += rng.range(9, 17)) {
      if (this.drawn || sunken || g.inCave(s) > 0.02 || g.verge(s) > 4) continue;
      const w = g.half(s), x = rng.range(-w - 4, w + 4), out = Math.abs(x) / w, top = rng.range(-14, -8.5) + out * rng.range(1, 4), k = rng.range(0.25, 0.8);
      this.sunk.add(s, pose(s, x, 0), [0, top, 0], rng.range(0, 6), [k, 1, k * rng.range(0.8, 1.4)]);
    }
    // The old arches. You fly under every one.
    from(700);
    for (let s = town ? -860 : 700; s < end; s += rng.range(520, 860)) {
      // Not over the city: it has its own.
      if ((this.drawn && !sunken) || (town && s > -330 && s < 560)) continue;
      if ([-60, -20, 0, 20, 60].some((d) => g.inCave(s + d) > 0)) continue;
      const w = edge(s) + 10;
      this.arch.add(s, pose(s, 0, 74 - w * 0.6), [0, 0, 0], rng.range(-0.12, 0.12), [w, w * 0.72, w]);
    }
    for (const c of all) c.sort();
    this.shown = -1e9;
  }

  /** For a phone that struggles: the mist is the dearest thing in the picture, and the least missed. */
  thin(on: boolean): void { this.mist.mesh.layers.set(on ? 9 : 0); }
  update(s: number, eye: THREE.Vector3, gone: ReadonlySet<number>): void {
    this.around.position.copy(eye);
    this.sea.position.set(eye.x, SEA, eye.z);
    this.along.value = s;
    if (Math.abs(s - this.shown) < 12 && gone.size === this.gone) return;
    this.shown = s;
    this.gone = gone.size;
    for (const c of [...this.crags, this.shelf, this.spire, this.arch, this.boulder, this.trunk, this.leaf, this.fall, this.mist, this.terrace, this.sunk, this.geyser, this.curtain]) c.show(s, gone);
  }
  /**
   * What you can hit. It is the land's own rock, a little paler, with one thing
   * the scenery never has: sun along every edge you could clip. When it stands
   * on your line, all of it glows red.
   */
  hitLook(warned: Shader, alarm: Shader, back: number): THREE.NodeMaterial {
    const m = new THREE.MeshBasicNodeMaterial({ fog: false });
    m.colorNode = Fn(() => {
      const own: Shader = attribute('hit', 'vec2'), brush: Shader = texture(stoneTexture(), positionWorld.xy.add(positionWorld.z).div(9)), hot = smoothstep(0.6, 0.4, own.y.sub(warned).abs()).mul(alarm) as Shader;
      if (this.drawn) {
        // Bone plate over dark iron: nothing in the scenery is this pale, so this is what you dodge.
        const n = normalize(normalWorld) as Shader, at = positionWorld.xy.add(positionWorld.z).div(11) as Shader, big: Shader = texture(stoneTexture(), at), facing = dot(n, this.key).add(big.r.sub(0.5).mul(0.3)) as Shader;
        const bone = band(mix(this.tint.dark, this.tint.carved, 0.34) as Shader, this.tint.carved, facing, 0.12).mul(big.r.mul(4).floor().div(4).mul(0.3).add(0.8)) as Shader;
        const worn = bone.mul(max(smoothstep(0.66, 0.72, big.b).mul(0.5), smoothstep(0.62, 0.7, brush.a).mul(0.22)).mul(-1).add(1)) as Shader, rim = smoothstep(0.24, 0.2, own.x) as Shader;
        return this.hazed(mix(mix(worn, this.tint.sun, rim.mul(0.55)), mix(worn.mul(vec3(0.75, 0.13, 0.12)), vec3(2.6, 0.3, 0.16), rim), hot), 90, 1000);
      }
      const body = mix(this.stoneColour(), this.tint.carved, 0.16) as Shader, line = smoothstep(0.44, 0.12, own.x.add(brush.r.sub(0.5).mul(0.42))) as Shader;
      const red = mix(body.mul(vec3(1.1, 0.3, 0.34)).add(vec3(0.3, 0.004, 0.02)), vec3(3, 0.14, 0.2), line) as Shader;
      return this.hazed(mix(mix(body, mix(this.tint.edge, this.tint.sun, 0.62), line.mul(0.88)), red, hot), 80, 860);
    })();
    // Stone between you and the camera thins out, so it never hides the ship.
    // Drawn, it is cut clean instead: speckle would turn into dots of ink.
    m.opacityNode = this.drawn ? step(back * 0.6, positionView.z.negate()) : smoothstep(back * 0.3, back * 0.85, positionView.z.negate()).sub((fract(sin(dot(screenCoordinate.xy, vec2(12.99, 78.23)) as Shader).mul(43758.5)) as Shader).mul(0.98)).add(0.5);
    m.alphaTest = 0.5;
    return m;
  }
  /** Water you can hit: up in a geyser, or down in a fall. A geyser bursts as you come near. */
  waterLook(warned: Shader, alarm: Shader, up: boolean): THREE.NodeMaterial {
    const m = new THREE.MeshBasicNodeMaterial({ fog: false, side: up ? THREE.FrontSide : THREE.DoubleSide }), own: Shader = attribute('own', 'vec4'), at = uv() as Shader, p = positionLocal as Shader;
    const t = (time as Shader).mul(up ? 1.5 : 0.62), HIGH = 76;
    if (up) {
      // By now the point is already in the world, so it rises from the cloud, not from zero.
      const rise = mix(float(0.2), float(1), smoothstep(270, 150, own.x.sub(this.along))) as Shader;
      m.positionNode = vec3(p.x, p.y.sub(SEA).mul(rise).add(SEA), p.z);
    }
    m.colorNode = Fn(() => {
      const hot = smoothstep(0.6, 0.4, own.z.sub(warned).abs()).mul(alarm) as Shader, run = (up ? at.y.mul(HIGH / 46).sub(t) : at.y.mul(HIGH / 46).add(t)) as Shader, x = at.x.mul(own.w).add(own.y.mul(7)) as Shader;
      const rope: Shader = texture(stoneTexture(), vec2(x.mul(0.21), run.mul(0.34))), broad: Shader = texture(noiseTexture(), vec2(x.mul(0.12), run.mul(0.5)));
      const cut = this.drawn ? [0.48, 0.51] as const : [0.3, 0.7] as const, white = smoothstep(cut[0], cut[1], rope.a.mul(0.55).add(broad.r.mul(0.5))) as Shader;
      const rim = (up ? smoothstep(0.62, 0.22, abs(normalView.z)) : smoothstep(0.35, 0.12, float(0.5).sub(abs(at.x.sub(0.5))).mul(own.w))) as Shader;
      const { shade, haze, cloud, sun } = this.tint;
      const body = mix(mix(shade, haze, 0.35).mul(0.82), cloud.mul(1.05), white) as Shader;
      const red = mix(body.mul(vec3(1.05, 0.36, 0.4)).add(vec3(0.26, 0.004, 0.02)), vec3(3, 0.14, 0.2), rim) as Shader;
      return this.hazed(mix(mix(body, sun.mul(1.08), rim.mul(0.85)), red, hot), 90, 900);
    })();
    const tear: Shader = texture(noiseTexture(), vec2(at.x.mul(up ? 1 : 0.5).add(own.y), at.y.mul(1.4).add(up ? t.negate() : t)));
    const whole = (up ? smoothstep(1, 0.8, at.y.add(tear.r.sub(0.5).mul(0.3))).add(0.02) : float(1)) as Shader, speck = (fract(sin(dot(screenCoordinate.xy, vec2(12.99, 78.23)) as Shader).mul(43758.5)) as Shader).mul(0.98) as Shader;
    // Close to the camera it breaks into spray, so it never hides the ship.
    m.opacityNode = whole.mul(this.drawn ? step(11, positionView.z.negate()) : step(speck, smoothstep(5, 17, positionView.z.negate())));
    m.alphaTest = 0.4;
    return m;
  }
  /** How bright the city's windows are, and the one building that is going up: which, and how high it has got. */
  readonly lamps = uniform(1);
  readonly rising = { part: uniform(-1), high: uniform(0) };
  /** The city: worked stone, windows with someone home, and lights of its own. */
  cityLook(): THREE.NodeMaterial {
    const m = new THREE.MeshBasicNodeMaterial({ fog: false }), own: Shader = attribute('own', 'vec4'), win: Shader = attribute('win', 'vec4');
    const mine = smoothstep(0.6, 0.4, win.w.sub(this.rising.part).abs()) as Shader, under = this.rising.high.sub(positionWorld.y) as Shader;
    m.colorNode = Fn(() => {
      const n = normalize(normalWorld) as Shader, p = positionWorld as Shader, { edge, haze, sun } = this.tint, flat = step(0.72, abs(n.y)) as Shader;
      const at = mix(vec2(p.x.add(p.z).div(17), p.y.div(21)), p.xz.div(15), flat) as Shader, big: Shader = texture(stoneTexture(), at), fine: Shader = texture(stoneTexture(), at.mul(3.1).add(0.3));
      const grain = big.r.mul(0.6).add(fine.r.mul(0.4)) as Shader, lit = dot(n, this.key) as Shader, sunny = smoothstep(-0.05, 0.6, lit.add(grain.sub(0.45).mul(0.55))) as Shader;
      const drawn = own.rgb.mul(band(vec3(0.2, 0.16, 0.24), vec3(0.8, 0.66, 0.6), lit.add(grain.sub(0.45).mul(0.4)), 0.12)).mul(grain.mul(5).floor().div(5).mul(0.6).add(0.7)).mul(smoothstep(0.55, 0.62, fine.b).mul(-0.45).add(1)) as Shader;
      let paint = this.drawn ? drawn : own.rgb.mul(mix(mix(vec3(0.34, 0.25, 0.4), haze, 0.16) as Shader, mix(vec3(1.05), sun, 0.5) as Shader, sunny)).mul(grain.mul(0.7).add(0.66)) as Shader;
      if (!this.drawn) paint = paint.add(edge.mul(big.g.mul(0.3).add(fine.g.mul(0.16))).mul(smoothstep(-0.1, 0.6, lit)).mul(0.6)).mul(float(1).sub(big.b.mul(0.4)));
      // Windows: a few are lit, and the rest are dark glass.
      const room = win.xy.div(vec2(2.3, 3.3)) as Shader, id = room.floor() as Shader, f = fract(room) as Shader, luck = fract(sin(dot(id.add(win.w.mul(7)), vec2(12.99, 78.23)) as Shader).mul(43758.5)) as Shader;
      const pane = step(0.3, f.x).mul(step(f.x, 0.7)).mul(step(0.24, f.y)).mul(step(f.y, 0.76)).mul(step(0.01, win.z)) as Shader, home = step(luck, win.z).mul(pane) as Shader;
      paint = mix(paint, paint.mul(0.52), pane);
      const away = length(p.sub(cameraPosition)) as Shader, seen = this.hazed(paint, 60, 900) as Shader;
      const warm = vec3(1.5, 0.92, 0.5).mul(this.lamps).mul(home).mul(smoothstep(900, 120, away).mul(0.75).add(0.2)) as Shader;
      const own2 = mix(mix(own.rgb, vec3(1, 0.93, 0.85), 0.3).mul(1.15), seen, smoothstep(150, 1000, away).mul(0.55)) as Shader;
      return mix(seen.add(warm), own2, own.w).add(vec3(2.4, 1.5, 0.7).mul(smoothstep(3, 0, under)).mul(mine));
    })();
    m.opacityNode = mix(float(1), step(0, under), mine);
    m.alphaTest = 0.5;
    return m;
  }
  /** People, standing with the light behind them. The picture says where the light catches them. */
  personLook(picture: THREE.Texture): THREE.NodeMaterial {
    const m = new THREE.MeshBasicNodeMaterial({ fog: false, side: THREE.DoubleSide, transparent: true }), own: Shader = attribute('own', 'vec4');
    m.colorNode = Fn(() => {
      const paint: Shader = texture(picture, vec2((uv() as Shader).x.mul(own.y).add(own.x), (uv() as Shader).y)), { dark, shade, sun, glow } = this.tint;
      const body = mix(dark.mul(0.55), shade.mul(0.62), paint.g) as Shader;
      return vec4(body.add(mix(glow, sun, 0.5).mul(paint.r).mul(1.05)).add(vec3(1.7, 1.05, 0.5).mul(paint.b)), paint.a);
    })();
    m.alphaTest = 0.04;
    return m;
  }
  /** Cave walls are part of the route, so they borrow the rock. */
  get stone(): THREE.Material { return this.rock; }
}
