import * as THREE from 'three/webgpu';
import { abs, atan, attribute, cameraPosition, cross, dot, float, Fn, fract, length, max, mix, normalize, normalWorld, positionGeometry, positionLocal, positionView, positionWorld, smoothstep, step, texture, time, uniform, uv, vec2, vec3, vec4 } from 'three/tsl';
import { band, ink } from '../render/ink';
import type { Shader } from '../render/look';
import { noiseTexture } from '../render/noise';
import { newPose } from '../render/parts';
import { CARD, light } from '../roam/fire';
import { stoneTexture } from '../roam/stone';
import { Rng } from '../sim/rng';
import type { Vec3 } from '../sim/track';
import { type Canyon, Crowd, SEA } from './canyon';
import { type Core, DRUMS } from './core';
import type { RealmView, Stage } from './realmview';
import { FIELD, Storm, STRIKE } from './storm';
import { IRON, PLATE, Smith } from './walker';
import { COIL, DRUM } from './wild';

// The Standing Storm as a picture: one huge standing swirl with a pale green
// gap low on the horizon, dark iron on both sides, and copper you want to touch.
// It draws what `storm.ts` decides and never changes it.

/** What a face is made of, on top of the walker's own. Copper is wound: along the height, or along the way. */
const LAMP = 2, CLOTH = 3, COPPER = 4, WOUND = 5, JEWEL = 6;
const VOLT = light(0x9fb4ff, 2.6), WHITE = light(0xe6ecff, 3.2), AMBER = light(0xffa050, 1.6);
const v3 = (r: number, g: number, b: number): Shader => vec3(r, g, b) as Shader;

// ---- Shapes ----

/** One copper column: windings between heavy plate collars, on an iron foot. */
function coil(high: number): THREE.BufferGeometry {
  const m = new Smith(new Rng(high)), { r } = COIL, k = (high - 4) / 2;
  m.turned(0, 0, [[SEA - 4, r * 0.86, 0], [-2, r * 0.8, IRON], [-1, r, IRON], [1.6, r, PLATE], [2, r * 0.9, IRON]], 14);
  for (const y of [2, 2 + k]) m.turned(0, 0, [[y, r * 0.86, 0], [y + 1, r * 0.95, COPPER], [y + k - 3, r * 0.95, COPPER], [y + k - 2, r * 0.86, COPPER], [y + k - 1.9, r, 0], [y + k, r, PLATE]], 18);
  m.turned(0, 0, [[high - 2, r, 0], [high - 0.5, r, PLATE], [high, r * 0.7, IRON]], 14);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2, at = (y: number): Vec3 => [Math.cos(a) * r * 0.97, y, Math.sin(a) * r * 0.97];
    m.bar(at(1), at(high - 1), 0.32, 0.32, IRON, { sides: 4 });
  }
  return m.geometry();
}
/** A long coil lying along the way, its middle at nought. */
function drum(): THREE.BufferGeometry {
  const m = new Smith(new Rng(8)), { r, long } = DRUM, h = long / 2, n = 4, k = (long - 3) / n;
  for (let i = 0; i < n; i++) {
    const z = -h + 1.5 + i * k;
    m.bar([0, 0, z + 1], [0, 0, z + k - 1], r * 0.93, r * 0.93, WOUND, { sides: 18 });
  }
  for (let i = 0; i <= n; i++) {
    const z = -h + 1.5 + i * k;
    m.bar([0, 0, z - 1.4], [0, 0, z + 1.4], r, r, PLATE, { sides: 14, tone: m.rng.range(0.85, 1.05) });
  }
  for (const a of [0.8, 2.3, 3.9, 5.5]) m.bar([Math.cos(a) * r * 0.95, Math.sin(a) * r * 0.95, -h + 1], [Math.cos(a) * r * 0.95, Math.sin(a) * r * 0.95, h - 1], 0.3, 0.3, IRON, { sides: 4 });
  for (const z of [-h, h]) m.bar([0, 0, z - Math.sign(z) * 0.2], [0, 0, z], r * 0.45, r * 0.4, IRON, { sides: 8 });
  return m.geometry();
}
/** The legs a drum stands on. One unit wide and high, stretched to fit. */
function strut(): THREE.BufferGeometry {
  const m = new Smith(new Rng(9));
  return m.box([0, 0.5, 0], [1, 0.5, 1], IRON, 1).box([0, 0.97, 0], [1.6, 0.03, 1.5], PLATE).geometry();
}
/** An iron mast with a copper crown, taller than you can fly. */
function pylon(): THREE.BufferGeometry {
  const m = new Smith(new Rng(12)), R = 1.75;
  for (const [x, z] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) m.bar([x * R, SEA - 3, z * R], [x * R * 0.7, 60, z * R * 0.7], 0.42, 0.34, IRON, { sides: 4 });
  m.bar([0, SEA, 0], [0, 62, 0], 0.7, 0.5, IRON, { sides: 6 });
  for (let y = -8; y < 58; y += 8) {
    const a = R * (1 - (y + 20) * 0.0037), b = R * (1 - (y + 28) * 0.0037);
    for (const z of [-1, 1]) m.bar([-a, y, z * a], [b, y + 8, z * b], 0.2, 0.2, IRON, { sides: 3, ends: false });
    for (const x of [-1, 1]) m.bar([x * a, y, -a], [x * b, y + 8, b], 0.2, 0.2, IRON, { sides: 3, ends: false });
    m.box([0, y, 0], [a + 0.2, 0.35, a + 0.2], y % 24 === 0 ? PLATE : IRON);
  }
  m.turned(0, 0, [[57, 1.4, 0], [58, 3, PLATE], [59.4, 3, PLATE], [60, 2.4, COPPER], [64.5, 2.4, COPPER], [65, 3, PLATE], [66, 2.6, PLATE], [78, 0.2, IRON]], 12);
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    m.bar([Math.cos(a) * 2.8, 65, Math.sin(a) * 2.8], [Math.cos(a) * 6, 73, Math.sin(a) * 6], 0.4, 0.12, IRON, { sides: 4 });
  }
  return m.geometry();
}
/** The edge of the way: broken scaffolding, dense enough that you never doubt it is a wall. Inside is -x. */
const PANEL = 26;
function scaffold(seed: number): THREE.BufferGeometry {
  const m = new Smith(new Rng(seed)), { rng } = m, h = PANEL / 2;
  for (const z of [-h, 0]) m.bar([1, SEA - 3, z], [rng.range(0.4, 2.4), rng.range(42, 60), z + rng.range(-1, 1)], 1.5, 1.1, IRON, { sides: 4 });
  for (const y of [-3, 9, 21, 33, 45]) {
    const drop = rng.next() < 0.3 ? rng.range(-5, 3) : 0;
    m.box([1.2, y, 0], [0.8, 0.9, h + 0.3], IRON, rng.range(0.8, 1.3));
    if (drop && y > 0) m.bar([0.6, y, -h], [1.6, y + drop * 1.6, h * 0.8], 0.6, 0.5, IRON, { sides: 4 });
  }
  for (const [z, y] of [[-h, 9], [0, 21], [-h, 33], [0, -3]] as const) m.bar([1.4, y, z], [1.4, y + 12, z + h], 0.45, 0.45, IRON, { sides: 4, ends: false });
  // Plates that still hold.
  for (let i = 0; i < 5; i++) m.box([0.6 + rng.range(0, 0.5), [3, 15, 27, 39, 3][i]! + rng.range(-1, 1), rng.range(-h + 5, h - 5)], [0.4, rng.range(3, 5.4), rng.range(2.6, 5.4)], rng.next() < 0.7 ? IRON : PLATE, rng.range(0.35, 0.8));
  // A broken quay at the foot, and beams that fell in the water outside the way.
  m.box([7, SEA + 5, 0], [7, 6, h], IRON, 0.8, 0.9);
  for (let i = 0; i < 3; i++) m.bar([rng.range(4, 10), rng.range(-14, 0), rng.range(-h, h)], [rng.range(1, 14), rng.range(4, 22), rng.range(-h, h)], 1, 0.8, IRON, { sides: 4 });
  if (rng.next() < 0.7) m.box([0.4, 45.6, rng.range(-6, 6)], [0.4, 0.5, 0.5], LAMP);
  return m.geometry();
}
/** A great bent gantry. Its arm reaches over the way, above anything you can fly to. */
function gantry(): THREE.BufferGeometry {
  const m = new Smith(new Rng(23)), { rng } = m;
  for (const [x, z, lean] of [[9, -7, -3], [9, 7, -3], [22, -7, -8], [22, 7, -8]] as const) {
    m.bar([x, SEA - 4, z], [x + lean, 86, z], 3, 2, IRON, { sides: 4 });
    m.box([x + lean * 0.4, 28, z + Math.sign(z) * 0.6], [3.2, 9, 2.6], PLATE, rng.range(0.7, 0.95), 0.94);
  }
  for (let y = -6; y < 80; y += 17) for (const z of [-7, 7]) {
    m.bar([8, y, z], [20, y + 17, z], 0.9, 0.9, IRON, { sides: 4, ends: false });
    m.box([14, y, z], [8, 1, 1], IRON);
  }
  // The arm: an arch that never got to the other side.
  const N = 11, at = (t: number, up = 0): Vec3 => [16 - t * 66, 78 + up + Math.sin(t * 2.3) * 17 - t * 6, 0];
  for (let i = 0; i < N; i++) for (const z of [-4.5, 4.5]) {
    const a = at(i / N), b = at((i + 1) / N), c = at(i / N, -7 + i * 0.35), d = at((i + 1) / N, -7 + (i + 1) * 0.35), p = (q: Vec3): Vec3 => [q[0], q[1], z];
    m.bar(p(a), p(b), 1.3, 1.3, IRON, { sides: 4, ends: i === N - 1 });
    m.bar(p(c), p(d), 0.9, 0.9, IRON, { sides: 4, ends: i === N - 1 });
    m.bar(p(c), p(b), 0.45, 0.45, IRON, { sides: 3, ends: false });
    m.bar([a[0], a[1], z], [a[0], a[1] + 3.6, z], 0.3, 0.3, IRON, { sides: 3 });
    if (z > 0) m.box([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2 - 1.5, 0], [2.6, 0.5, 4.5], i % 4 === 1 ? PLATE : IRON, 0.8);
  }
  // Loose cable, hanging in long loops.
  for (const [x0, y0, x1, y1, sag, z] of [[12, 84, -16, 88, 20, 5], [-16, 88, -44, 76, 15, -5], [20, 70, 6, 44, 9, 8]] as const) for (let i = 0; i < 8; i++) {
    const q = (t: number): Vec3 => [x0 + (x1 - x0) * t, y0 + (y1 - y0) * t - Math.sin(t * Math.PI) * sag, z];
    m.bar(q(i / 8), q((i + 1) / 8), 0.32, 0.32, IRON, { sides: 3, ends: false });
  }
  for (const [x, y, z] of [[7, 46, 9.6], [7, 12, 9.6], [19, 62, 9.6], [-20, 86, 5]] as const) m.box([x, y, z], [0.7, 0.9, 0.4], LAMP);
  return m.banner(-6, 80, 6.4, 13, 40).banner(12, 56, 10, 9, 28).geometry();
}

/** The mask. In metres, its middle at nought, facing back along the way. */
function mask(): THREE.BufferGeometry {
  const m = new Smith(new Rng(77)), { rng } = m, Z = 8;
  // The face: a long shield, folded down the middle.
  const edge: readonly (readonly [number, number])[] = [[0, 9.4], [2.6, 8.8], [4.6, 7], [5.6, 4], [5.4, 0.6], [4.4, -3], [2.6, -7], [0, -11]];
  const heart: Vec3 = [0, 0, -4], ridge = (y: number): Vec3 => [0, y, Z + 3.4 - Math.abs(y + 1) * 0.16];
  for (const side of [-1, 1]) for (let i = 1; i < edge.length; i++) {
    const a = edge[i - 1]!, b = edge[i]!, p: Vec3 = [a[0] * side, a[1], Z - a[0] * 0.55], q: Vec3 = [b[0] * side, b[1], Z - b[0] * 0.55];
    m.face(p, q, ridge(b[1]), heart, 1.12, PLATE);
    m.face(p, ridge(b[1]), ridge(a[1]), heart, 1.12, PLATE);
    m.face([p[0], p[1], p[2]], [q[0], q[1], q[2]], [q[0] * 0.9, q[1], 0], heart, 0.7, IRON);
    m.face([p[0], p[1], p[2]], [q[0] * 0.9, q[1], 0], [p[0] * 0.9, p[1], 0], heart, 0.7, IRON);
  }
  for (const side of [-1, 1]) {
    const X = (x: number): number => x * side;
    // Closed eyes, and three red strokes on each cheek.
    m.bar([X(1.3), -1.7, Z + 3], [X(4.2), -0.1, Z + 0.7], 0.34, 0.12, IRON, { sides: 5 });
    for (const [x0, y0, x1, y1] of [[2.2, 3.2, 4.8, 5.6], [2.8, 1.8, 5, 3.4], [2, -3.6, 4.2, -2.4]] as const) m.bar([X(x0), y0, Z + 2.2], [X(x1), y1, Z + 0.4 - (x1 - 4.2) * 0.4], 0.3, 0.1, CLOTH, { sides: 4 });
    // Shoulders of worn plate, out to the horn.
    m.bar([X(4.6), 3.2, 3.4], [X(11), 1.6, 3], 2.7, 2.2, PLATE, { sides: 6, deep: 0.8 });
    m.bar([X(11), 1.6, 3], [X(19), 3.4, 1], 2.3, 1.2, PLATE, { sides: 6, deep: 0.8, tone: 0.92 });
    m.bar([X(16), 2.4, 0], [X(26), 3.6, 0], 1.2, 0.25, IRON, { sides: 4 });
    m.box([X(10), -1.2, -1], [8.4, 2.4, 5], IRON, 0.9, 0.85);
    // The horn: plate outside, copper inside, open at the top.
    const N = 13, c: readonly [number, number] = [14.6, 11.4], ring = (t: number, r: number): Vec3 => [X(c[0] + Math.sin(-2.5 + t * 4.7) * -r), c[1] - Math.cos(-2.5 + t * 4.7) * -r, -1.5];
    for (let i = 0; i < N; i++) {
      const a = i / N, b = (i + 1) / N, thick = (t: number): number => 2.5 * (1 - t) ** 0.6 + 0.5;
      m.bar(ring(a, 9.8), ring(b, 9.8), thick(a), thick(b), PLATE, { sides: 6, tone: rng.range(0.82, 1.08), ends: i % 3 === 0 || i === N - 1 });
      if (i % 2) m.bar(ring(a, 11.4), ring(b, 11.9), thick(a) * 0.55, thick(b) * 0.3, IRON, { sides: 4 });
      if (i > 0 && i < 8) m.bar(ring(a, 7.6), ring(b, 7.6), 1.3, 1.3, COPPER, { sides: 6, ends: false });
    }
    // The coils it hides behind the shoulders.
    m.turned(X(9.4), -4, [[2, 3, 0], [2.6, 4.3, COPPER], [7, 4.3, COPPER], [7.6, 3, COPPER], [8.4, 1, IRON]], 14);
    for (const [x, y] of [[6.4, 16], [8.2, 13], [10.8, 12]] as const) m.bar([X(x), 5, -3], [X(x), y, -3], 0.34, 0.1, IRON, { sides: 4 });
    // What hangs from it, longest in the middle.
    for (let i = 0; i < 11; i++) {
      const x = 2.4 + i * 2.05 + rng.range(-0.4, 0.4), long = (5 + 15 * (1 - i / 11) ** 1.5) * rng.range(0.65, 1.15), z = rng.range(-5, 3);
      m.bar([X(x), -1, z], [X(x), -3 - long * 0.6, z], 1, 0.8, IRON, { sides: 4, tone: rng.range(0.8, 1.3) });
      m.bar([X(x), -3 - long * 0.6, z], [X(x), -3 - long, z], 0.46, 0.08, IRON, { sides: 4 });
    }
    m.banner(X(8.2), -0.6, 5.6, 3.6, 12);
  }
  m.turned(0, -3, [[-26, 0.1, 0], [-15, 1.5, IRON], [-9, 3.2, IRON], [2, 5, IRON], [8, 4, IRON], [12, 2.4, IRON], [18, 0.9, IRON], [26, 0.1, IRON]], 8);
  // The jewel in its brow, in an iron ring.
  m.bar([0, 5, Z + 1.6], [0, 5, Z + 3], 2.7, 2.4, IRON, { sides: 14 });
  m.bar([0, 5, Z + 2.8], [0, 5, Z + 4], 1.9, 1, JEWEL, { sides: 12 });
  return m.geometry();
}

/** Drops, each a thin card. The shader puts them round the camera. */
function drops(n: number): THREE.InstancedBufferGeometry {
  const g = new THREE.InstancedBufferGeometry(), rng = new Rng(5);
  g.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0], 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  g.setAttribute('seed', new THREE.InstancedBufferAttribute(Float32Array.from({ length: n * 3 }, () => rng.next()), 3));
  g.instanceCount = n;
  return g;
}
/** Two pictures of the strike columns: rows of numbers written fresh each time. */
const MARKS = 12, BOX = new THREE.Vector3(64, 46, 90), GAP = 0.55;

export class StormView implements RealmView {
  private readonly group = new THREE.Group();
  private readonly painter: Canyon;
  private readonly coils: readonly [Crowd, Crowd];
  private readonly drums: Crowd;
  private readonly struts: Crowd;
  private readonly pylons: Crowd;
  private readonly walls: readonly [Crowd, Crowd];
  private readonly gantries: Crowd;
  private readonly round: Crowd;
  private readonly long: Crowd;
  private readonly glints: Crowd;
  private readonly all: Crowd[];
  private readonly marks: THREE.InstancedMesh;
  private readonly own = new THREE.InstancedBufferAttribute(new Float32Array(MARKS * 4), 4);
  private readonly rain: THREE.Mesh;
  private readonly sky: THREE.Mesh;
  private readonly boss: THREE.Mesh;
  private readonly bank: THREE.InstancedMesh;
  private readonly still = matchMedia('(prefers-reduced-motion: reduce)');
  /** Which copper you draw from, and how hard. */
  private readonly live = uniform(new THREE.Vector2(-1, 0));
  private readonly shift = uniform(new THREE.Vector3());
  private readonly rush = uniform(new THREE.Vector3(0, -1, 0));
  /** Light in the clouds: how much, and where in the sky. */
  private readonly sheet = uniform(0);
  private readonly sheetAt = uniform(new THREE.Vector3(0.3, 0.4, -1));
  /** How much of the mask you see, how open it is, and how bright the cloud behind it is. */
  private readonly seen = uniform(0);
  private readonly bare = uniform(0);
  private readonly flare = uniform(0);
  private readonly cover = uniform(0);
  private flashAt = -9;
  private boltIn = 3;
  private shown = -1e9;
  private titans = 0;
  private falling = 0;
  private last = { x: 0, y: 26, s: 0 };
  private readonly pose = newPose();
  private readonly none = new Set<number>();
  private seed = 7;

  constructor(private readonly stage: Stage) {
    const { scene, route } = stage, rail = this.metal(true), iron = this.metal(false), field = this.fieldLook();
    this.painter = route.painter!;
    const crowd = (g: THREE.BufferGeometry, m: THREE.Material, most: number, see: number, order = 0): Crowd => new Crowd(this.group as unknown as THREE.Scene, g, m, most, see, order);
    this.coils = [crowd(coil(COIL.low), rail, 20, 900), crowd(coil(COIL.high), rail, 20, 900)];
    this.drums = crowd(drum(), rail, 6, 760);
    this.struts = crowd(strut(), rail, 12, 760);
    this.pylons = crowd(pylon(), rail, 14, 760);
    this.walls = [crowd(scaffold(3), iron, 34, 620), crowd(scaffold(6), iron, 34, 620)];
    this.gantries = crowd(gantry(), iron, 9, 1000);
    this.round = crowd(new THREE.CylinderGeometry(1, 1, 1, 26, 1, true).translate(0, 0.5, 0), field, 14, 300, 4);
    this.long = crowd(new THREE.CylinderGeometry(1, 1, 1, 26, 1, true).rotateX(Math.PI / 2), field, 5, 330, 4);
    this.glints = crowd(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), this.glintLook(), 40, 520, 3);
    this.all = [...this.coils, this.drums, this.struts, this.pylons, ...this.walls, this.gantries, this.round, this.long, this.glints];

    const column = new THREE.CylinderGeometry(1, 1, 1, 24, 1, true).translate(0, 0.5, 0);
    column.setAttribute('own', this.own.setUsage(THREE.DynamicDrawUsage));
    this.marks = new THREE.InstancedMesh(column, this.markLook(), MARKS);
    this.marks.renderOrder = 5;
    this.rain = new THREE.Mesh(drops(150), this.rainLook());
    this.rain.renderOrder = 6;
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(990, 40, 24), this.skyLook());
    this.sky.renderOrder = 3;
    this.boss = new THREE.Mesh(mask(), this.metal(false, true));
    const card = new THREE.PlaneGeometry(1, 1);
    card.setAttribute('own', new THREE.InstancedBufferAttribute(Float32Array.from([0, 0.2, 0, 0, 1, 0.7, 0, 0]), 4));
    this.bank = new THREE.InstancedMesh(card, this.bankLook(), 2);
    this.bank.renderOrder = 4;
    for (const o of [this.marks, this.rain, this.sky, this.boss, this.bank]) o.frustumCulled = false;
    this.boss.visible = this.bank.visible = false;
    this.group.add(this.marks, this.rain, this.sky, this.boss, this.bank);
    this.group.visible = false;
    scene.add(this.group);
    if (stage.drawn) ink(this.group);
  }

  // ---- Looks ----

  /** Iron, plate, cloth, lamps and wound copper. Things you can hit turn red when they stand on your line. */
  private metal(solid: boolean, boss = false): THREE.NodeMaterial {
    const painter = this.stage.route.painter!, m = new THREE.MeshBasicNodeMaterial({ fog: false }), mark: Shader = attribute('mark', 'vec2');
    m.colorNode = Fn(() => {
      const n = normalize(normalWorld) as Shader, p = positionWorld as Shader, away = length(p.sub(cameraPosition)) as Shader, is = (k: number): Shader => step(abs(mark.y.sub(k)), 0.5) as Shader;
      const side = normalize(vec2(n.z, n.x.negate()).add(vec2(1e-4, 0))) as Shader, flat = step(0.72, abs(n.y)) as Shader, q = positionGeometry as Shader;
      const at = (boss ? mix(q.xy, q.xz, flat).mul(2.2) : mix(vec2(dot(p.xz, side), p.y), p.xz, flat)) as Shader, big: Shader = texture(stoneTexture(), at.div(30)), fine: Shader = texture(stoneTexture(), at.div(11).add(0.4));
      // Cold light from the eye of the storm, high on the right.
      const facing = dot(n, normalize(vec3(0.5, 0.62, boss ? 0.6 : 0.24))).add(big.r.sub(0.5).mul(0.34)) as Shader, near = (boss ? float(1) : smoothstep(420, 60, away)) as Shader;
      const wear = max(smoothstep(0.7, 0.74, fine.b).mul(0.5), smoothstep(0.6, 0.7, big.b).mul(0.5)).mul(near).mul(-1).add(1) as Shader;
      const rust = smoothstep(0.55, 0.62, fine.a.mul(0.5).add(big.a.mul(0.5))).mul(near) as Shader;
      const iron = mix(band(band(v3(0.007, 0.006, 0.014), v3(0.022, 0.018, 0.036), facing, 0.04), v3(0.062, 0.052, 0.088), facing, 0.42), v3(0.075, 0.028, 0.018), rust.mul(0.5)).mul(wear) as Shader;
      const plate = mix(band(band(v3(0.026, 0.022, 0.036), v3(0.095, 0.075, 0.09), facing, 0.02), v3(0.25, 0.205, 0.21), facing, 0.34), v3(0.17, 0.06, 0.04), rust.mul(0.55)).mul(wear) as Shader;
      const cloth = band(v3(0.045, 0.007, 0.014), v3(0.17, 0.02, 0.028), facing.add(big.a.sub(0.5).mul(0.5)), 0.08) as Shader;
      // Windings: fine lines round the drum, with one long broken shine.
      const wound = mix(q.y, q.z, is(WOUND)) as Shader, line = abs(fract(wound.mul(boss ? 1.6 : 1.15)).sub(0.5)).mul(2) as Shader, around = mix(n.z, n.y, is(WOUND)) as Shader;
      const shine = smoothstep(0.13, 0.09, abs(around.sub(0.62)).add(fine.r.sub(0.5).mul(0.16)).add(fract(wound.mul(1.15).floor().mul(0.37)).mul(0.05))) as Shader;
      const copper = mix(mix(mix(v3(0.03, 0.009, 0.012), v3(0.1, 0.027, 0.016), smoothstep(-0.32, -0.28, around.add(fine.r.sub(0.5).mul(0.3)))), v3(0.25, 0.072, 0.028), smoothstep(0.16, 0.2, around.add(fine.r.sub(0.5).mul(0.3)))), v3(0.82, 0.33, 0.13), shine).mul(mix(float(1), smoothstep(0.1, 0.5, line).mul(0.72).add(0.28), near)) as Shader;
      const isCopper = max(is(COPPER), is(WOUND)) as Shader;
      let worn = mix(mix(mix(plate, iron, is(IRON)), cloth, is(CLOTH)), copper, isCopper).mul(mix(mark.x, float(1), max(is(CLOTH), isCopper))) as Shader;
      if (boss) {
        // In the dark it is only a shape. Its own lightning, or yours, shows the rest.
        const lit = mix(worn.mul(2.3), copper.mul(1.3).add(v3(0.4, 0.12, 0.035).mul(this.bare)), isCopper) as Shader;
        const shape = mix(v3(0.022, 0.02, 0.05), v3(0.004, 0.003, 0.012), this.flare.clamp(0, 1)) as Shader, jewel = mix(v3(0.16, 0.006, 0.014), v3(4.2, 0.32, 0.3), this.bare) as Shader;
        return mix(mix(shape, lit, this.seen), jewel, is(JEWEL).mul(max(this.seen, this.bare)));
      }
      if (solid) {
        const own: Shader = attribute('own', 'vec4'), hot = smoothstep(0.6, 0.4, own.x.sub(this.stage.route.warned).abs()).mul(this.stage.route.alarm) as Shader, on = smoothstep(0.6, 0.4, own.x.sub(this.live.x).abs()).mul(this.live.y) as Shader;
        worn = worn.add(mix(v3(0.02, 0.025, 0.06), v3(0.5, 0.3, 0.26), isCopper).mul(on));
        const rim = smoothstep(0.25, 0.75, abs(n.z).oneMinus()) as Shader;
        worn = mix(worn, mix(v3(0.3, 0.02, 0.02), v3(2.2, 0.22, 0.14), rim.mul(0.7)), hot);
      }
      return mix(painter.hazed(worn, 70, solid ? 980 : 760), v3(1.6, 0.72, 0.28), is(LAMP).mul(smoothstep(900, 100, away)));
    })();
    // Whatever passes the camera is cut clean, so it never hides the ship.
    m.opacityNode = step(7.2, positionView.z.negate());
    m.alphaTest = 0.5;
    return m;
  }
  /** The reach of the copper: thin lightning running over a clear shell. */
  private fieldLook(): THREE.Material {
    const m = new THREE.MeshBasicNodeMaterial({ fog: false, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending }), own: Shader = attribute('own', 'vec4');
    m.colorNode = Fn(() => {
      const at = uv() as Shader, run = (time as Shader).mul(9).floor().mul(0.137).add(own.y) as Shader, away = positionView.z.negate() as Shader;
      const n: Shader = texture(noiseTexture(), vec2(at.x.mul(2), at.y.mul(own.z)).add(vec2(run, run.mul(1.7)))), w: Shader = texture(noiseTexture(), vec2(at.x.mul(1), at.y.mul(own.z).mul(0.6)).sub(vec2(0, (time as Shader).mul(0.2))));
      const on = smoothstep(0.6, 0.4, own.x.sub(this.live.x).abs()).mul(this.live.y) as Shader, thin = away.mul(0.00016).add(0.012) as Shader;
      const vein = smoothstep(thin, thin.mul(0.3), abs(n.r.sub(0.5))).mul(smoothstep(0.42, 0.6, w.r.add(on.mul(0.16)))) as Shader;
      // Both ends of the shell are drawn as a line, so you see exactly how far it goes.
      const end = smoothstep(0.985, 0.995, abs(at.y.sub(0.5)).mul(2)).mul(0.5) as Shader;
      const ring = smoothstep(0.07, 0.03, abs(fract(at.y.mul(own.z).mul(7).sub((time as Shader).mul(0.55))).sub(0.5))).mul(smoothstep(0.4, 0.62, w.b.add(on.mul(0.2)))) as Shader;
      const light = vein.mul(on.mul(1.3).add(0.9)).add(end.mul(0.6)).add(ring.mul(on.mul(0.5).add(0.42))).add(w.b.mul(0.03)) as Shader;
      return vec4(vec3(0.5, 0.62, 1.5).mul(light), light.min(1).mul(smoothstep(14, 46, away)).mul(smoothstep(300, 190, away)));
    })();
    return m;
  }
  /** Where lightning is about to come down. Red hurts, and the blue round it fills you. */
  private markLook(): THREE.Material {
    const m = new THREE.MeshBasicNodeMaterial({ fog: false, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending }), own: Shader = attribute('own', 'vec4');
    m.colorNode = Fn(() => {
      const at = uv() as Shader, { x: brew, y: seed, z: blue } = own, away = positionView.z.negate() as Shader;
      const n: Shader = texture(noiseTexture(), vec2(at.x.mul(3).add(seed), at.y.mul(1.6).add((time as Shader).mul(1.2)))), foot = smoothstep(0.5, 0, at.y) as Shader;
      const lines = smoothstep(0.55, 0.62, n.r).mul(0.5).add(0.28) as Shader, rim = smoothstep(0.02, 0.008, at.y) as Shader;
      const red = lines.mul(foot.mul(0.6).add(0.4)).mul(brew.mul(0.75).add(0.25)).add(rim.mul(1.4)) as Shader;
      const vein = smoothstep(0.03, 0.01, abs(n.b.sub(0.5))).mul(0.4).mul(brew).add(rim) as Shader;
      const paint = mix(vec3(2.2, 0.16, 0.14).mul(red), vec3(0.5, 0.62, 1.6).mul(vein), blue) as Shader;
      return vec4(paint, mix(red.mul(0.8), vein.mul(0.6), blue).min(1).mul(smoothstep(5, 14, away)).mul(smoothstep(0, 0.12, brew)));
    })();
    return m;
  }
  /** Lamplight and copper, broken up on wet water. */
  private glintLook(): THREE.Material {
    const m = new THREE.MeshBasicNodeMaterial({ fog: false, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }), own: Shader = attribute('own', 'vec4');
    m.colorNode = Fn(() => {
      const at = uv() as Shader, n: Shader = texture(noiseTexture(), vec2(at.x.mul(0.22).add(own.y), at.y.mul(13).add((time as Shader).mul(0.16)))), away = length(positionWorld.sub(cameraPosition)) as Shader;
      const shape = smoothstep(0.46, 0.3, abs(at.x.sub(0.5)).add(n.b.sub(0.5).mul(0.9))).mul(smoothstep(0, 0.25, at.y)).mul(smoothstep(1, 0.7, at.y)) as Shader;
      const a = shape.mul(smoothstep(0.5, 0.56, n.r)).mul(smoothstep(520, 260, away)).mul(smoothstep(55, 170, away)).mul(own.z) as Shader;
      return vec4(vec3(0.95, 0.34, 0.13), a.mul(0.5));
    })();
    return m;
  }
  private rainLook(): THREE.Material {
    const m = new THREE.MeshBasicNodeMaterial({ fog: false, transparent: true, depthWrite: false, side: THREE.DoubleSide }), seed: Shader = attribute('seed', 'vec3'), c: Shader = positionGeometry;
    const box = vec3(BOX.x, BOX.y, BOX.z), from = cameraPosition.add(fract(seed.add(this.shift)).sub(0.5).mul(box)) as Shader, dir = normalize(this.rush) as Shader;
    const across = normalize(cross(dir, from.sub(cameraPosition))) as Shader;
    m.positionNode = from.add(this.rush.mul(c.y)).add(across.mul(c.x.mul(0.035)));
    m.colorNode = Fn(() => vec4(0.66, 0.68, 0.98, smoothstep(3, 12, positionView.z.negate()).mul(smoothstep(46, 26, positionView.z.negate())).mul(0.34)))();
    return m;
  }
  /** One storm that never moves on: arms of cloud wound round a cold bright eye, and a pale gap under it all. */
  private skyLook(): THREE.Material {
    const m = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide, fog: false, depthWrite: false });
    m.userData.pen = 'glow';
    m.colorNode = Fn(() => {
      const d = normalize(positionLocal) as Shader, eye = normalize(vec3(0.42, 0.6, -1)) as Shader, right = normalize(cross(vec3(0, 1, 0), eye.negate())) as Shader, up = cross(eye.negate(), right).negate() as Shader;
      // Seen from under it, the swirl is wider than it is tall.
      const x = dot(d, right) as Shader, y = dot(d, up).mul(1.25) as Shader, ahead = dot(d, eye) as Shader, r = length(vec2(x, y)).add(max(ahead.negate(), 0)).max(0.012) as Shader, turn = (atan as Shader)(y, x).div(Math.PI * 2) as Shader, wind = r.log2() as Shader;
      const at = (n: number, twist: number, out: number, drift: number): Shader => vec2(turn.mul(n).add(wind.mul(twist)).add((time as Shader).mul(drift)), wind.mul(out)) as Shader;
      const slow = this.stage.drawn ? 1 : 1.5, tex = (v: Shader, l: number): Shader => texture(noiseTexture(), v, float(l * slow)) as Shader;
      const arms = tex(at(2, 0.62, 0.17, 0.004), 1), torn = tex(at(5, 1.5, 0.5, 0.009), 0.5), wisps = tex(at(9, 3, 0.8, 0.013), 0);
      // Far from the eye the arms are drawn out wide, so torn cloud breaks them up there.
      const rough = tex(vec2(x, y).mul(1.35).add(arms.g.mul(0.12)) as Shader, 0) as Shader;
      const h = arms.r.mul(0.58).add(torn.r.mul(0.3)).add(wisps.r.mul(0.14)).add(rough.r.sub(0.46).mul(0.62).mul(smoothstep(0.35, 1, r))) as Shader;
      // Four flat tones, from the dark lanes to the lit lips of the arms.
      let paint = band(band(v3(0.012, 0.01, 0.036), v3(0.036, 0.033, 0.098), h, 0.4), v3(0.092, 0.08, 0.2), h, 0.52) as Shader;
      paint = mix(paint, v3(0.24, 0.2, 0.4), smoothstep(0.615, 0.63, h).mul(0.8));
      const lip = smoothstep(0.028, 0.012, abs(arms.r.mul(0.7).add(torn.b.mul(0.34)).sub(0.56))).mul(smoothstep(0.95, 0.1, r)) as Shader;
      paint = mix(paint, v3(0.42, 0.42, 0.78), lip.mul(0.55));
      paint = paint.add(v3(0.15, 0.17, 0.44).mul(smoothstep(0.42, 0, r).pow(2.2)).mul(h.mul(1.5).add(0.25))).add(v3(0.8, 0.95, 1.35).mul(smoothstep(0.06, 0.004, r.add(torn.r.sub(0.5).mul(0.06)))));
      // Sheet lightning inside the cloud, in one place at a time.
      paint = paint.add(v3(0.42, 0.44, 0.85).mul(this.sheet).mul(smoothstep(0.86, 1, dot(d, normalize(this.sheetAt)))).mul(h.mul(1.6)));
      // The gap: pale green, with flat bars of cloud across it.
      const low = d.y as Shader, head = max(d.z.negate(), 0) as Shader, bars: Shader = texture(noiseTexture(), vec2(d.x.mul(0.7), low.mul(5.5)));
      const gap = smoothstep(0.24, 0.03, low.add(bars.r.sub(0.5).mul(0.12))).mul(smoothstep(0.35, 0.98, head)) as Shader;
      const pale = mix(v3(0.2, 0.25, 0.27), mix(v3(0.42, 0.5, 0.27), v3(1.05, 1.08, 0.6), smoothstep(0.985, 1, head)), smoothstep(0.15, 0.01, low)) as Shader;
      paint = mix(paint, pale, gap.mul(smoothstep(0.66, 0.62, bars.r.add(low.mul(1.5))).mul(0.35).add(0.65)));
      // Into the haze the water ends in.
      return mix(paint, mix(this.painter.tint.haze, this.painter.tint.glow, smoothstep(0.7, 1, head).mul(0.75)), smoothstep(0.03, -0.02, low));
    })();
    return m;
  }
  /** The cloud it hides in: one bank behind it that lights up, one in front that thins out. */
  private bankLook(): THREE.Material {
    const m = new THREE.MeshBasicNodeMaterial({ fog: false, transparent: true, depthWrite: false }), own: Shader = attribute('own', 'vec4');
    m.colorNode = Fn(() => {
      const at = uv() as Shader, q = at.sub(0.5) as Shader, t = (time as Shader).mul(0.012) as Shader, front = own.x as Shader;
      const a: Shader = texture(noiseTexture(), q.mul(vec2(0.62, 0.42)).add(own.y).add(vec2(t, 0))), b: Shader = texture(noiseTexture(), q.mul(vec2(1.6, 1.1)).add(own.y.add(0.3)).sub(vec2(t.mul(2), 0)));
      const h = a.r.mul(0.65).add(b.r.mul(0.35)) as Shader, soft = smoothstep(0.5, 0.18, length(q.mul(vec2(1, 1.02))).add(h.sub(0.5).mul(-0.42))) as Shader;
      const tone = band(band(v3(0.02, 0.018, 0.055), v3(0.05, 0.045, 0.13), h, 0.42), v3(0.12, 0.105, 0.25), h, 0.56) as Shader;
      const behind = smoothstep(0.5, 0, length(q.mul(vec2(1.2, 1.5)))) as Shader;
      const lit = tone.add(v3(0.55, 0.6, 1.15).mul(this.flare).mul(behind).mul(h.add(0.35))) as Shader;
      const shut = soft.mul(this.cover).mul(smoothstep(0.32, 0.55, h.add(this.cover.mul(0.35)))) as Shader;
      const paint = mix(lit, tone.add(v3(0.1, 0.11, 0.24).mul(this.flare)), front) as Shader, back = soft.mul(max(this.cover, this.flare.min(1) as Shader).mul(0.92)) as Shader;
      return vec4(paint, mix(back, shut, front));
    })();
    return m;
  }

  // ---- Every stretch ----

  show(on: boolean): void { this.group.visible = on; }
  reset(g: Core): void {
    for (const c of this.all) c.clear();
    const rng = new Rng(g.leg * 131 + 17), { route } = this.stage, at = (s: number, x: number, y: number): Float64Array => route.pose(new Float64Array(12), s, x, y) as Float64Array, end = g.length + 900;
    const edge = (s: number): number => Math.max(...[-13, 0, 13].map((d) => g.half(s + d)));
    for (const b of g.blocks) {
      const s = (b.s0 + b.s1) / 2, x = (b.x0 + b.x1) / 2, r = (b.x1 - b.x0) / 2, own = [b.id, rng.next(), 0, 0] as [number, number, number, number], turn = Math.floor(rng.next() * 4) * (Math.PI / 2);
      if (b.kind === 'coil') {
        this.coils[b.y1 > COIL.low + 1 ? 1 : 0].add(s, at(s, x, 0), [0, 0, 0], turn, [1, 1, 1], own);
        const high = b.y1 + FIELD * 0.7 + 8, wide = r + FIELD;
        this.round.add(s, at(s, x, -8), [0, 0, 0], 0, [wide, high, wide], [b.id, rng.next(), high / 60, 0]);
        this.glints.add(s, at(s, x, SEA + 0.4), [0, 0, 30], 0, [6, 1, 80], [0, rng.next(), 1, 0]);
      } else if (b.kind === 'drum') {
        this.drums.add(s, at(s, x, (b.y0 + b.y1) / 2), [0, 0, 0], 0, [1, 1, 1], own);
        const wide = r + FIELD;
        this.long.add(s, at(s, x, (b.y0 + b.y1) / 2), [0, 0, 0], 0, [wide, wide, DRUM.long + FIELD], [b.id, rng.next(), 1.1, 0]);
        this.glints.add(s, at(s, x, SEA + 0.4), [0, 0, 10], 0, [7, 1, 110], [0, rng.next(), 1, 0]);
      } else if (b.kind === 'strut') this.struts.add(s, at(s, x, SEA - 2), [0, 0, 0], 0, [r, b.y1 - SEA + 2, r], own);
      else if (b.kind === 'pylon') {
        this.pylons.add(s, at(s, x, 0), [0, 0, 0], turn, [1, 1, 1], own);
        this.glints.add(s, at(s, x, SEA + 0.4), [0, 0, 26], 0, [3, 1, 60], [0, rng.next(), 0.6, 0]);
      }
    }
    for (const side of [-1, 1]) {
      const turn = side > 0 ? 0 : Math.PI;
      for (let s = -60; s < end; s += PANEL) this.walls[rng.next() < 0.5 ? 0 : 1].add(s, at(s, side * (edge(s) + 0.4), rng.range(-3, 3)), [0, 0, 0], turn, [1, 1, 1]);
      // Dead coils as big as towers, behind the edge. No field, so nothing to go looking for.
      for (let s = side > 0 ? 130 : 20; s < end; s += rng.range(120, 210)) {
        const k = rng.range(1.7, 2.6);
        this.coils[rng.next() < 0.5 ? 0 : 1].add(s, at(s, side * (edge(s) + 12 + COIL.r * k), 0), [0, 0, 0], rng.range(0, 6), [k, k * rng.range(0.9, 1.15), k], [-9, 0, 0, 0]);
      }
      for (let s = side > 0 ? 60 : 175; s < end; s += rng.range(190, 290)) {
        const k = rng.range(0.92, 1.25);
        this.gantries.add(s, at(s, side * (edge(s) + 4), 0), [0, 0, 0], turn + rng.range(-0.16, 0.16), [k, k, k]);
        this.glints.add(s, at(s, side * (edge(s) - 5), SEA + 0.4), [0, 0, 22], 0, [3.4, 1, 70], [0, rng.next(), 0.8, 0]);
      }
    }
    for (const c of this.all) c.sort();
    this.shown = -1e9;
    this.titans = g.titans;
    this.falling = this.sheet.value = this.flare.value = 0;
  }

  private any(): number { return (this.seed = (this.seed * 16807 + 11) % 2147483647) / 2147483647; }
  /** Light in the clouds. Never more than two a second, and soft. */
  private glow(time: number, much: number, way?: THREE.Vector3): boolean {
    if (time - this.flashAt < GAP) return false;
    this.flashAt = time;
    this.sheet.value = Math.max(this.sheet.value, much * (this.still.matches ? 0.25 : 1));
    if (way) this.sheetAt.value.copy(way);
    return true;
  }

  update(g: Core, dt: number, time: number): void {
    const { realm } = g, { route, sparks, camera } = this.stage;
    if (!(realm instanceof Storm)) return;
    if (Math.abs(g.s - this.shown) > 12) {
      this.shown = g.s;
      for (const c of this.all) c.show(g.s, this.none);
    }
    this.sky.position.copy(camera.position);
    // Rain falls through the world, so your own speed is what makes it rush.
    const fall = time * 44, h = Math.sin(route.turn(g.s)), c = Math.cos(route.turn(g.s)), one = (v: number): number => v - Math.floor(v), p = camera.position, blow = 0.032;
    this.shift.value.set(one((time * 7 - p.x) / BOX.x), one((-fall - p.y) / BOX.y), one(-p.z / BOX.z));
    this.rush.value.set((7 - h * g.speed) * blow, -44 * blow, c * g.speed * blow);
    this.rain.visible = !this.still.matches || g.phase === 'running';
    this.sheet.value *= Math.exp(-dt * 3.2);

    // The ship: arcs crawl over it, more the fuller it is. That is the only gauge there is.
    const { charge, from } = realm, k = 1 - Math.exp(-dt * 9);
    this.live.value.x = from ? from.block.id : this.live.value.x;
    this.live.value.y += ((from ? 0.45 + from.near * 0.55 : 0) - this.live.value.y) * k;
    if (g.phase === 'running' && dt > 0) {
      const spot = (): Vec3 => [g.x + (this.any() - 0.5) * 5, g.y + (this.any() - 0.5) * 1.1 + 0.2, (this.any() - 0.5) * 2.4];
      for (let i = 0; i < Math.round(charge * 4 + (charge > 0.05 ? 0.6 : 0)); i++) sparks.arc(spot(), spot(), 0.32 + charge * 0.24, 0.07, VOLT);
      if (charge > 0.25) for (const side of [-1, 1]) if (this.any() < charge) sparks.arc([g.x + side * 0.85, g.y, -1.4], [g.x + side * 0.95, g.y - 0.2, -4 - charge * 5], 0.24 + charge * 0.16, 0.05, VOLT);
      if (charge >= 1) sparks.bit(CARD.glow, g.x, g.y, g.s - 0.5, 0.06, 4.4, 4, light(0x9fb4ff, 0.7), g.speed);
      if (from && this.any() < 0.35 + from.near * 0.5) {
        const { block: b } = from, cx = (b.x0 + b.x1) / 2, r = (b.x1 - b.x0) / 2, upright = b.kind === 'coil', d = Math.max(b.s0 - g.s, Math.min(b.s1 - g.s, (this.any() - 0.2) * 12)), cy = upright ? Math.min(b.y1 - 2, Math.max(4, g.y + (this.any() - 0.5) * 8)) : (b.y0 + b.y1) / 2;
        const ox = g.x - cx, oy = upright ? 0 : g.y - cy, l = Math.hypot(ox, oy) || 1, side = Math.sign(cx - g.x) || 1;
        sparks.arc([cx + (ox / l) * r, cy + (oy / l) * r, upright ? (b.s0 + b.s1) / 2 - g.s : d], [g.x + side * 2.1, g.y + 0.1, 0], 0.55 + from.near * 0.6, 0.06, this.any() < 0.4 ? WHITE : VOLT);
      }
    }

    // Strikes: red where it lands, blue where it fills you, and sparks at the crown above.
    const at = this.marks.instanceMatrix, m = new THREE.Matrix4();
    let n = 0;
    for (const o of realm.strikes) {
      if (o.done || o.brew <= 0) continue;
      for (const blue of [0, 1]) if (n < MARKS) {
        const r = blue ? STRIKE.blue : STRIKE.red;
        m.makeScale(r, blue ? 46 : 64, r).setPosition(...route.spot(o.s, o.x, blue ? 1.5 : 0));
        this.marks.setMatrixAt(n, m);
        this.own.setXYZW(n++, o.brew, o.id * 0.37, blue, 0);
      }
      if (dt > 0 && this.any() < o.brew * 0.6) sparks.arc([o.x + (this.any() - 0.5) * 16, 66 + this.any() * 26, o.s - g.s], [o.x, o.mast ? 66 : 52, o.s - g.s], 0.9, 0.06, VOLT);
    }
    this.marks.count = n;
    this.marks.visible = n > 0;
    at.needsUpdate = this.own.needsUpdate = true;

    for (const e of g.effects) if (e.kind === 'strike') {
      // The bolt itself is thin. The light it throws is soft, and only as often as is safe.
      for (let i = 0; i < 3; i++) sparks.arc([e.x + (i - 1) * 9, 150, e.d + 22], [e.x, e.y, e.d + 1], i === 1 ? 3 : 1.4, 0.16, i === 1 ? WHITE : VOLT);
      if (e.y > 30) sparks.arc([e.x, 66, e.d + 1], [e.x, -8, e.d + 1], 1.6, 0.14, VOLT);
      sparks.spray(e.x, Math.max(2, e.y), g.s + e.d, 16, 26, VOLT, g.speed * 0.5, 0.45);
      sparks.shake = Math.max(sparks.shake, 0.42);
      if (this.glow(time, 0.8) && !this.still.matches) sparks.flash = Math.max(sparks.flash, 0.1);
    } else if (e.kind === 'crack' && e.size === 6 && this.glow(time, 0.3)) this.flare.value = 1;
    if (dt > 0 && (this.boltIn -= dt) <= 0) {
      this.boltIn = 2.4 + this.any() * 3.6;
      const x = (this.any() - 0.5) * 520, d = 620 + this.any() * 160;
      if (this.glow(time, 0.9, new THREE.Vector3(x / 700 + h, 0.32, -1))) {
        const mid: Vec3 = [x + (this.any() - 0.5) * 80, 130, d];
        sparks.arc([x, 270, d], mid, 9, 0.16, VOLT);
        sparks.arc(mid, [mid[0] + (this.any() - 0.5) * 70, 6, d], 7, 0.16, VOLT);
      }
    }
    this.thunderhead(g, realm, dt, time);
  }

  private thunderhead(g: Core, realm: Storm, dt: number, time: number): void {
    const { boss: b } = realm, { route, sparks } = this.stage, e = g.foes.find((o) => o.holds === b.id), k = 1 - Math.exp(-dt * 8);
    if (g.titans > this.titans) {
      this.titans = g.titans;
      if (this.boss.visible) this.falling = 2.6;
    }
    if (e) this.last = { x: e.x, y: e.y, s: g.s + e.d };
    else if (this.falling > 0) {
      // Beaten, it goes dark and slides down out of the cloud into the water.
      this.falling = Math.max(0, this.falling - dt);
      this.last.y -= dt * (2.6 - this.falling) * 22;
      this.last.s += dt * g.speed * 0.8;
      if (dt > 0 && this.any() < 0.5) sparks.bit(CARD.fire, this.last.x + (this.any() - 0.5) * 34, this.last.y + (this.any() - 0.5) * 14, this.last.s - 8, 0.5, 2, 6, [1, 1, 1], g.speed * 0.8);
    }
    const on = !!e || this.falling > 0;
    this.bank.visible = on;
    if (!on) {
      this.boss.visible = false;
      this.seen.value = this.flare.value = this.bare.value = 0;
      this.cover.value = 1;
      return;
    }
    let see = this.falling > 0 && !e ? 0.55 : 0, bare = 0, cover = this.falling > 0 && !e ? 0.2 : 1;
    if (e && g.coming > 0) {
      // It comes with the drums: a shape in the cloud, nearer each time.
      for (const t of [DRUMS[0]!, DRUMS[2]!, DRUMS[4]!, DRUMS.at(-1)!]) if (g.coming >= t && g.coming - dt < t && this.glow(time, 0.5)) this.flare.value = 0.95;
      cover = 0.85;
    } else if (e) {
      see = b.open > 0 ? 1 : Math.min(0.8, b.lit * 1.6);
      bare = b.open > 0 ? 0.75 + 0.25 * Math.sin(time * 9) : b.brew * 0.5;
      cover = b.open > 0 ? 0 : b.lit > 0 ? 0.35 : 1;
      if (b.lit > 1.2 && this.flare.value < 0.4 && this.glow(time, 0.4)) this.flare.value = 0.9;
      // Before it fires, its horns crackle through the cloud, so you know where to look.
      if (dt > 0 && b.brew > 0 && this.any() < b.brew * 0.75) for (const side of [-1, 1]) sparks.arc([e.x + side * 15, e.y + 20, e.d], [e.x + side * (8 + this.any() * 12), e.y + 3 + this.any() * 8, e.d + 1], 1.7, 0.06, VOLT);
      if (dt > 0 && b.open > 0) {
        sparks.bit(CARD.glow, e.x, e.y + 5, g.s + e.d - 13, 0.05, 5, 4.4, light(0xff2a38, 1.4), g.speed);
        if (this.any() < 0.4) sparks.arc([e.x - 9, e.y + 6, e.d + 3], [e.x + 9, e.y + 6, e.d + 3], 1.4, 0.06, AMBER);
      }
    }
    const to = (u: { value: number }, v: number, q = k): void => { u.value += (v - u.value) * q; };
    if (e) this.flare.value = Math.max(b.open > 0 ? 0.34 : 0, this.flare.value * Math.exp(-dt * 2.6));
    to(this.seen, see, see > this.seen.value ? Math.min(1, k * 2.2) : k);
    to(this.bare, bare, Math.min(1, k * 2));
    to(this.cover, cover, k * 0.6);
    // In full dark it isn't drawn at all, or its outline would show through the cloud.
    this.boss.visible = this.seen.value > 0.06 || this.flare.value > 0.12;
    const { x, y, s } = this.last, pose = route.pose(this.pose, s, x, y) as Float64Array, lean = e ? Math.max(-0.3, Math.min(0.3, -e.vx * 0.02)) : 0.35 * (1 - this.falling / 2.6), w = new THREE.Matrix4().set(pose[0]!, 0, pose[6]!, pose[9]!, 0, 1, 0, pose[10]!, pose[2]!, 0, pose[8]!, pose[11]!, 0, 0, 0, 1);
    this.boss.matrixAutoUpdate = false;
    this.boss.matrix.copy(w).multiply(new THREE.Matrix4().makeRotationZ(lean + Math.sin(time * 0.8) * 0.03));
    if (e && e.flash > 0 && b.open > 0) this.boss.matrix.multiply(new THREE.Matrix4().makeTranslation((this.any() - 0.5) * 0.7, (this.any() - 0.5) * 0.5, -0.6));
    const place = new THREE.Matrix4(), grow = new THREE.Vector3(150, 96, 1);
    this.bank.setMatrixAt(0, place.copy(w).multiply(new THREE.Matrix4().makeTranslation(0, 4, -24)).scale(grow));
    this.bank.setMatrixAt(1, place.copy(w).multiply(new THREE.Matrix4().makeTranslation(0, 1, 17)).scale(grow.set(96, 72, 1)));
    this.bank.instanceMatrix.needsUpdate = true;
  }
}
