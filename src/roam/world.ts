import * as THREE from 'three/webgpu';
import {
  abs, attribute, cameraPosition, clamp, color, cos, cross, Discard, dot, float, Fn, fract, max, mix, normalize, normalWorld, positionGeometry,
  positionWorld, screenCoordinate, select, sin, smoothstep, step, texture, time, uniform, varying, vec2, vec3, vec4,
} from 'three/tsl';
import type { Shader } from '../render/look';
import { noiseTexture } from '../render/noise';
import { Carver, newPose, Parts, type Pose } from '../render/parts';
import type { Vec3 } from '../sim/track';
import { dome, FAR, inAir, key, origin, Panorama, water } from './heavens';
import { CUTS, Grid, RING, short, SIZE, type Cut, type Planet, type Point } from './planet';
import { wormLink, WORM_LINKS, type Roam } from './roam';
import { stoneTexture } from './stone';

// The ship is always at the middle of the drawn world: x is east of it, -z is
// north, and y is true height. The camera turns. The world does not.
export { FAR, KEY } from './heavens';

/** Where the ship is drawn, so rock can open up in front of it. */
export const shipAt = uniform(new THREE.Vector3());
const speckle = (): Shader => fract(dot(screenCoordinate.xy.floor(), vec2(0.7549, 0.5698)) as Shader);
/** Nothing may hide the ship from you. */
const window = (): void => {
  const toShip = shipAt.sub(cameraPosition) as Shader, here = positionWorld.sub(cameraPosition) as Shader;
  const k = clamp(dot(here, toShip).div(dot(toShip, toShip)), 0, 0.9) as Shader;
  Discard(here.sub(toShip.mul(k)).length().lessThan(speckle().mul(3).add(2.6)));
};

/**
 * Painted stone: tall broken columns under thin flat layers. Near black where
 * the light can't reach, slate violet where it can, and a warm line along every
 * edge that breaks off. `side` is 1 on walls and 0 on flat tops.
 */
const stone = (uv: Shader, n: Shader, rim: Shader, seed: Shader, side: Shader = float(1), plain = false): Shader => {
  const flip = vec2(uv.y, uv.x) as Shader;
  const near: Shader = texture(stoneTexture(), mix(uv, uv.mul(vec2(1.25, 0.42)), side).add(seed));
  const far: Shader = texture(stoneTexture(), uv.mul(vec2(0.31, 0.13)).add(seed));
  // Fine lines: hanging down on walls, lying flat in the layers near a ledge.
  const grain: Shader = plain ? far : texture(stoneTexture(), uv.mul(vec2(0.55, 0.3))), layer: Shader = plain ? near : texture(stoneTexture(), flip.mul(vec2(0.5, 0.35)).add(seed));
  const away = positionWorld.sub(cameraPosition).length() as Shader, detail = smoothstep(560, 60, away).mul(0.7).add(0.3) as Shader;
  const lit = dot(n, key) as Shader, top = float(1).sub(side) as Shader;
  const ledge = smoothstep(0.2, 0.9, rim).mul(side) as Shader;
  const marks = near.r.sub(0.5).mul(0.7).add(far.r.sub(0.5).mul(0.6)).add(mix(grain.a, layer.a, ledge).sub(0.5).mul(0.8)) as Shader;
  const light = lit.add(marks.mul(0.75)) as Shader;
  let paint = mix(color(0x1b182c), color(0x322b45), smoothstep(-0.62, -0.42, light)) as Shader;
  paint = mix(paint, color(0x3a3049), smoothstep(0, 0.16, light));
  paint = mix(paint, color(0x504160), smoothstep(0.5, 0.64, light));
  paint = mix(paint, mix(color(0x3f3552), color(0x776381), smoothstep(0.36, 0.66, near.r.mul(0.5).add(layer.a.mul(0.5)))), top.mul(smoothstep(0, 0.4, n.y)).mul(0.85));
  // Close up, a finer brush.
  const close: Shader = plain ? near : texture(stoneTexture(), uv.mul(vec2(3.7, 1.9)).add(seed));
  if (!plain) paint = paint.mul(close.r.sub(0.5).mul(1.1).add(close.g.mul(0.8)).sub(close.b.mul(0.5)).mul(smoothstep(150, 20, away)).add(1));
  paint = mix(paint, color(0x100d1c), near.b.max(far.b.mul(0.55)).mul(0.66).mul(detail));
  const catches = near.g.mul(0.5).mul(detail).add(far.g.mul(0.42)).mul(lit.mul(0.5).add(0.6)) as Shader;
  paint = mix(paint, color(0xb98a9c), clamp(catches, 0, 1).mul(0.5));
  // Pink light comes up off the mist and catches the lower walls.
  const low = smoothstep(46, 0, abs(positionWorld.y)).mul(side) as Shader;
  paint = mix(paint, color(0xa9708f), low.mul(smoothstep(0.35, 0.75, grain.a.mul(0.6).add(near.r.mul(0.4)))).mul(0.4));
  return mix(paint, color(0xf4b9b0), smoothstep(0.88, 1, rim.add(grain.a.sub(0.5).mul(0.08))).mul(smoothstep(-0.8, 0.3, lit)).mul(0.66));
};

// ---- Cut stone ----

/** Turns one cut into flat faces. `skin` is metres round, height, and how close to a broken edge. */
function carve(cut: Cut): { place: number[]; normal: number[]; skin: number[] } {
  const place: number[] = [], normal: number[] = [], skin: number[] = [];
  const sides = cut[0]!.r.length;
  const corner = (j: number, i: number): Vec3 => {
    const a = ((i % sides) / sides) * Math.PI * 2, r = cut[j]!.r[i % sides]!;
    return [Math.cos(a) * r, cut[j]!.t, -Math.sin(a) * r];
  };
  const face = (p: Vec3[], uv: [number, number, number][]): void => {
    const [a, b, c] = p as [Vec3, Vec3, Vec3];
    const u = b.map((v, i) => v - a[i]!), w = c.map((v, i) => v - a[i]!);
    const n = [u[1]! * w[2]! - u[2]! * w[1]!, u[2]! * w[0]! - u[0]! * w[2]!, u[0]! * w[1]! - u[1]! * w[0]!];
    const l = Math.hypot(...n);
    if (l < 1e-7) return;
    p.forEach((q, i) => {
      place.push(...q);
      normal.push(...n.map((v) => v / l));
      skin.push(...uv[i]!);
    });
  };
  for (let j = 1; j < cut.length; j++) {
    // A storey that sticks out over the next one has a broken lip.
    const mean = (k: number): number => cut[k]!.r.reduce((t, v) => t + v, 0) / sides;
    const lip = j === cut.length - 1 || mean(j) > mean(Math.min(cut.length - 1, j + 1)) + 0.02 ? 1 : 0;
    let round = 0;
    for (let i = 0; i < sides; i++) {
      const a = corner(j - 1, i), b = corner(j - 1, i + 1), c = corner(j, i + 1), d = corner(j, i), wide = Math.hypot(d[0] - c[0], d[2] - c[2]);
      const A: [number, number, number] = [round, a[1], 0], B: typeof A = [round + wide, a[1], 0], C: typeof A = [round + wide, c[1], lip], D: typeof A = [round, c[1], lip];
      face([a, b, c], [A, B, C]);
      face([a, c, d], [A, C, D]);
      round += wide;
    }
  }
  const top = cut.length - 1;
  for (const [j, up] of [[top, true], [0, false]] as const) for (let i = 0; i < sides; i++) {
    const a = corner(j, i), b = corner(j, i + 1), m: Vec3 = [0, cut[j]!.t, 0];
    const flat = (p: Vec3, rim: number): [number, number, number] => [p[0], p[2], rim];
    face(up ? [a, b, m] : [b, a, m], up ? [flat(a, 1), flat(b, 1), flat(m, 0)] : [flat(b, 0), flat(a, 0), flat(m, 0)]);
  }
  return { place, normal, skin };
}

const ROOM = [90, 90, 90, 130, 130, 40, 40, 130, 130, 120, 120];

/** Every stone of one cut, and its mirror image under the water. */
class Stones {
  private readonly geometry = new THREE.InstancedBufferGeometry();
  private readonly mirror = new THREE.InstancedBufferGeometry();
  private readonly rows: THREE.InstancedBufferAttribute[] = [];
  private readonly mirrorRows: THREE.InstancedBufferAttribute[] = [];
  private readonly meshes: THREE.Mesh[];
  private count = 0;
  private mirrored = 0;

  constructor(scene: THREE.Scene, cut: Cut, private readonly max: number, material: THREE.Material, below: THREE.Material) {
    const { place, normal, skin } = carve(cut);
    for (const [g, rows] of [[this.geometry, this.rows], [this.mirror, this.mirrorRows]] as const) {
      g.setAttribute('position', new THREE.Float32BufferAttribute(place, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
      g.setAttribute('skin', new THREE.Float32BufferAttribute(skin, 3));
      for (const name of ['spot', 'build']) {
        const row = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4).setUsage(THREE.DynamicDrawUsage) as THREE.InstancedBufferAttribute;
        g.setAttribute(name, row);
        rows.push(row);
      }
      g.instanceCount = 0;
    }
    this.meshes = [new THREE.Mesh(this.geometry, material), new THREE.Mesh(this.mirror, below)];
    this.meshes[1]!.renderOrder = 3;
    for (const m of this.meshes) {
      m.frustumCulled = false;
      scene.add(m);
    }
  }
  begin(): void { this.count = this.mirrored = 0; }
  add(x: number, low: number, z: number, turn: number, r: number, tall: number, seed: number, mirror: boolean, dark: number): void {
    if (this.count < this.max) this.put(this.rows, this.count++, x, low, z, turn, r, tall, seed, dark);
    if (mirror && this.mirrored < this.max) this.put(this.mirrorRows, this.mirrored++, x, low, z, turn, r, tall, seed, dark);
  }
  private put(rows: THREE.InstancedBufferAttribute[], n: number, ...v: number[]): void {
    (rows[0]!.array as Float32Array).set(v.slice(0, 4), n * 4);
    (rows[1]!.array as Float32Array).set([v[4]!, v[5]!, v[6]!, v[7]!], n * 4);
  }
  end(): void {
    for (const [i, g, n, rows] of [[0, this.geometry, this.count, this.rows], [1, this.mirror, this.mirrored, this.mirrorRows]] as const) {
      g.instanceCount = n;
      this.meshes[i]!.visible = n > 0;
      if (n > 0) for (const r of rows) r.needsUpdate = true;
    }
  }
}

function stoneMaterial(below: boolean): THREE.Material {
  const m = new THREE.MeshBasicNodeMaterial({ fog: false, side: below ? THREE.BackSide : THREE.FrontSide });
  const spot: Shader = attribute('spot', 'vec4'), build: Shader = attribute('build', 'vec4'), skin: Shader = attribute('skin', 'vec3');
  const p = positionGeometry as Shader, c = cos(spot.w) as Shader, s = sin(spot.w) as Shader;
  const around = (v: Shader): Shader => vec3(v.x.mul(c).add(v.z.mul(s)), v.y, v.z.mul(c).sub(v.x.mul(s)));
  const at = around(vec3(p.x.mul(build.x), p.y.mul(build.y), p.z.mul(build.x))).add(spot.xyz) as Shader;
  m.positionNode = below ? vec3(at.x, max(at.y, 0).negate(), at.z) : at;
  const own: Shader = attribute('normal', 'vec3');
  const n0 = varying(around(normalize(vec3(own.x.div(build.x), own.y.div(build.y), own.z.div(build.x))))) as Shader;
  const flat = step(0.9, abs(own.y)) as Shader;
  // Paint is laid on in metres, so big stones have more of it, not bigger marks.
  const uv = varying(select(flat.greaterThan(0.5), skin.xy.mul(build.x).div(46), vec2(skin.x.mul(build.x).div(46), skin.y.mul(build.y).div(58))).add(vec2(build.z.mul(7), build.z.mul(3)))) as Shader;
  const rim = varying(skin.z) as Shader, seed = varying(build.z) as Shader, side = varying(float(1).sub(flat)) as Shader, dark = varying(build.w) as Shader;
  m.colorNode = Fn(() => {
    if (!below) window();
    return inAir(stone(uv, normalize(n0), rim, seed, side, below).mul(dark.oneMinus()));
  })();
  return m;
}

// ---- Beams ----

const LOOK = { rock: 0, tower: 1, hull: 2 } as const;
const MAX_BEAMS = 260;

/** Bridges, rings and pillars, in one draw call. What you see is what you hit. */
class Beams {
  private readonly geometry = new THREE.InstancedBufferGeometry();
  private readonly rows: THREE.InstancedBufferAttribute[];

  constructor(scene: THREE.Scene) {
    const SIDES = 6, RINGS = [0, 0, 0.3, 0.33, 0.67, 0.7, 1, 1], FAT = [0.02, 1, 1, 0.86, 0.86, 1, 1, 0.02];
    const place: number[] = [], index: number[] = [];
    for (const [j, t] of RINGS.entries()) for (let i = 0; i <= SIDES; i++) {
      place.push((i / SIDES) * Math.PI * 2, t, FAT[j]!);
      if (j && i) {
        const a = j * (SIDES + 1) + i, b = a - SIDES - 1;
        index.push(b - 1, b, a, b - 1, a, a - 1);
      }
    }
    this.geometry.setAttribute('position', new THREE.Float32BufferAttribute(place, 3));
    this.geometry.setIndex(index);
    this.rows = ['endA', 'endB', 'skin'].map((name) => {
      const row = new THREE.InstancedBufferAttribute(new Float32Array(MAX_BEAMS * 4), 4).setUsage(THREE.DynamicDrawUsage) as THREE.InstancedBufferAttribute;
      this.geometry.setAttribute(name, row);
      return row;
    });
    for (const below of [false, true]) {
      const mesh = new THREE.Mesh(this.geometry, this.material(below));
      mesh.frustumCulled = false;
      if (below) mesh.renderOrder = 3;
      scene.add(mesh);
    }
  }

  private material(below: boolean): THREE.Material {
    const m = new THREE.MeshBasicNodeMaterial({ fog: false, side: THREE.DoubleSide });
    const a: Shader = attribute('endA', 'vec4'), b: Shader = attribute('endB', 'vec4'), own: Shader = attribute('skin', 'vec4');
    const p = positionGeometry as Shader;
    const line = b.xyz.sub(a.xyz) as Shader, way = normalize(line) as Shader;
    const u = normalize(cross(way, select(abs(way.y).greaterThan(0.9), vec3(1, 0, 0), vec3(0, 1, 0)))) as Shader, v = cross(way, u) as Shader;
    const out = u.mul(cos(p.x)).add(v.mul(sin(p.x))) as Shader;
    const at = mix(a.xyz, b.xyz, p.y).add(out.mul(mix(a.w, b.w, p.y).mul(p.z))) as Shader;
    m.positionNode = below ? vec3(at.x, max(at.y, 0).negate(), at.z) : at;
    const n0 = varying(out) as Shader, skin = varying(own) as Shader;
    const spot = varying(vec2(p.x.div(6.2832), p.y.mul(line.length()))) as Shader;
    m.colorNode = Fn(() => {
      if (!below) window();
      const n = normalize(n0) as Shader;
      const uv = vec2(spot.x.mul(0.9).add(skin.y), spot.y.div(58)) as Shader;
      let paint = stone(uv, n, float(0), skin.y, float(1), below) as Shader;
      // Old metal: a hot seam still runs along the bridges and rings.
      const seam = smoothstep(0.03, 0.015, abs(fract(spot.x.mul(2)).sub(0.5))).mul(step(0.35, fract(spot.y.mul(0.06).add(skin.y)))) as Shader;
      paint = mix(paint, color(0xff5a5c).mul(1.7), seam.mul(step(1.5, skin.x)).mul(0.85));
      return inAir(paint);
    })();
    return m;
  }

  update(g: Roam, chunks: readonly number[]): void {
    const { planet, falling, smashed } = g;
    const [a, b, c] = this.rows.map((r) => r.array as Float32Array) as [Float32Array, Float32Array, Float32Array];
    let count = 0;
    const seen = new Set<number>();
    for (const q of chunks) for (const i of planet.beamGrid.at(q & 1023, q >> 10)) {
      if (seen.has(i) || smashed.has(-1 - i) || count >= MAX_BEAMS) continue;
      seen.add(i);
      const m = planet.beams[i]!;
      let end: Point = m.b;
      const fall = falling.get(i);
      if (fall !== undefined) {
        const tall = m.b.y - m.a.y, turn = Math.min(1, fall) ** 2 * 1.36 * m.falls;
        end = { x: m.a.x + Math.sin(turn) * tall, y: m.a.y + Math.cos(turn) * tall, s: m.b.s };
      }
      const x = short(m.a.x - g.x), z = -short(m.a.s - g.s), k = count++ * 4;
      a.set([x, m.a.y, z, m.ra], k);
      b.set([x + end.x - m.a.x, end.y, z - (end.s - m.a.s), m.rb], k);
      c.set([LOOK[m.look], (i * 0.618) % 1, 0, 0], k);
    }
    this.geometry.instanceCount = count;
    for (const r of this.rows) r.needsUpdate = true;
  }
}

// ---- Falling water ----

const MAX_FALLS = 60;
class Falls {
  private readonly geometry = new THREE.InstancedBufferGeometry();
  private readonly mesh: THREE.Mesh;
  private readonly rows = ['spot', 'build'].map((name) => {
    const row = new THREE.InstancedBufferAttribute(new Float32Array(MAX_FALLS * 4), 4).setUsage(THREE.DynamicDrawUsage) as THREE.InstancedBufferAttribute;
    this.geometry.setAttribute(name, row);
    return row;
  });

  constructor(scene: THREE.Scene) {
    const place: number[] = [], index: number[] = [], N = 7;
    for (let j = 0; j <= N; j++) for (let i = 0; i <= 2; i++) {
      place.push(i - 1, j / N, 0);
      if (j && i) {
        const a = j * 3 + i;
        index.push(a - 4, a - 3, a, a - 4, a, a - 1);
      }
    }
    this.geometry.setAttribute('position', new THREE.Float32BufferAttribute(place, 3));
    this.geometry.setIndex(index);
    const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide });
    const spot: Shader = attribute('spot', 'vec4'), build: Shader = attribute('build', 'vec4'), p = positionGeometry as Shader;
    // Leaps out from the edge, then drops, bowed so it has a body.
    const out = p.y.pow(0.45).mul(4.5).add(float(1).sub(p.x.mul(p.x)).mul(1.4)) as Shader, wide = build.z.mul(p.y.mul(0.35).add(1)) as Shader;
    m.positionNode = vec3(spot.x.add(build.x.mul(out)).sub(build.y.mul(p.x).mul(wide)), spot.y.mul(float(1).sub(p.y)), spot.z.add(build.y.mul(out)).add(build.x.mul(p.x).mul(wide)));
    const at = varying(vec3(p.x, p.y, spot.y)) as Shader, seed = varying(build.w) as Shader;
    m.colorNode = Fn(() => {
      const drop = at.y.mul(at.z) as Shader;
      const fine: Shader = texture(stoneTexture(), vec2(at.x.mul(0.13).add(seed), drop.mul(0.0035).sub(time.mul(0.34)))), broad: Shader = texture(noiseTexture(), vec2(at.x.mul(0.19).add(seed), drop.mul(0.006).sub(time.mul(0.21))));
      const rope = smoothstep(0.34, 0.66, fine.a.mul(0.65).add(broad.r.mul(0.42))) as Shader;
      const paint = mix(color(0x8f8fc4), color(0xf6eaf4), rope) as Shader;
      const side = smoothstep(1, 0.55, abs(at.x).add(broad.r.sub(0.5).mul(0.5))) as Shader;
      // It breaks into spray near the bottom.
      const spray = smoothstep(26, 0, at.z.sub(drop)) as Shader;
      const a = side.mul(rope.mul(0.5).add(0.45)).mul(smoothstep(0, 0.03, at.y)).mul(float(1).sub(spray.mul(0.55))) as Shader;
      return vec4(inAir(paint), a);
    })();
    this.mesh = new THREE.Mesh(this.geometry, m);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -1;
    scene.add(this.mesh);
  }

  update(g: Roam, inView: (x: number, z: number, r: number) => boolean): void {
    let n = 0;
    const [a, b] = this.rows.map((r) => r.array as Float32Array) as [Float32Array, Float32Array];
    for (const [i, f] of g.planet.falls.entries()) {
      const x = short(f.x - g.x), z = -short(f.s - g.s);
      if (n >= MAX_FALLS || !inView(x, z, 20) || Math.hypot(x, z) > 900) continue;
      a.set([x, f.y, z, 0], n * 4);
      b.set([f.nx, -f.ns, f.wide, (i * 0.618) % 1], n * 4);
      n++;
    }
    this.geometry.instanceCount = n;
    this.mesh.visible = n > 0;
    for (const r of this.rows) r.needsUpdate = true;
  }
}

/** Shading for carved things: the same light and air as the stone. */
function carved(): THREE.Material {
  const m = new THREE.MeshBasicNodeMaterial({ fog: false });
  const look: Shader = attribute('look', 'vec4'), tint: Shader = attribute('tint', 'vec4');
  m.colorNode = Fn(() => {
    const lit = dot(normalize(normalWorld), key) as Shader, base = look.rgb.mul(tint.rgb) as Shader;
    const grain: Shader = texture(stoneTexture(), positionWorld.xy.add(positionWorld.z).mul(0.03));
    const bands = smoothstep(0, 0.08, lit.add(grain.r.sub(0.5).mul(0.4))).mul(0.6).add(smoothstep(0.5, 0.58, lit).mul(0.4));
    const body = mix(base.mul(vec3(0.42, 0.36, 0.7)), base.mul(vec3(1.35, 1.08, 1.1)), bands) as Shader;
    return mix(inAir(mix(body, look.rgb, step(0.5, look.a))), base.mul(2.8), step(1.5, look.a));
  })();
  return m;
}

/** Turned right by `yaw`, then tipped and rolled. */
export function turned(out: Pose, x: number, y: number, z: number, yaw: number, pitch = 0, roll = 0): Pose {
  const e = scratch.makeRotationFromEuler(angles.set(pitch, -yaw, roll, 'YXZ')).elements;
  out.set([e[0]!, e[1]!, e[2]!, e[4]!, e[5]!, e[6]!, e[8]!, e[9]!, e[10]!, x, y, z]);
  return out;
}
const scratch = new THREE.Matrix4();
const angles = new THREE.Euler();
const ZERO: Vec3 = [0, 0, 0];

/** The way home: a broken ring of the same old stone, with a gold heart. */
function gate(): THREE.BufferGeometry {
  const c = new Carver();
  const arc = (from: number, to: number, r: number, wide: number, colour: number, glow: boolean): void => {
    const n = 10;
    c.crystal(Array.from({ length: n }, (_, i) => [from + ((to - from) * i) / (n - 1), wide, wide * 1.4] as const), {
      sides: 6, colour, glow, rim: glow ? 0 : 0.25, rimColour: 0xe8a7a8, place: ([x, y, a]) => [Math.cos(a) * (r + x), Math.sin(a) * (r + x), y],
    });
  };
  for (let i = 0; i < 3; i++) {
    arc(i * 2.094 + 0.12, i * 2.094 + 1.97, RING.r + 5, 2.6, 0x4d4169, false);
    arc(i * 2.094 + 0.2, i * 2.094 + 1.9, RING.r + 1.6, 0.4, 0xffc45c, true);
  }
  return c.geometry();
}

function wormParts(): { link: THREE.BufferGeometry; head: THREE.BufferGeometry } {
  const shell = { sides: 7, colour: 0x35294a, rim: 0.05, rimColour: 0xd98f9a }, hot = { sides: 7, colour: 0xff4a4a, glow: true, rim: 0 };
  const link = new Carver().crystal([[-0.62, 0.62, 0.62], [-0.3, 1, 1], [0.35, 0.9, 0.9], [0.6, 0.6, 0.6]], shell).crystal([[0.42, 0.88, 0.88], [0.56, 0.86, 0.86]], hot);
  const head = new Carver().crystal([[-0.5, 0.72, 0.72], [-0.1, 1.05, 1.05], [0.6, 0.95, 0.95], [1, 0.6, 0.6]], shell).crystal([[-0.75, 0.12, 0.12], [-0.45, 0.6, 0.6]], hot);
  for (let i = 0; i < 6; i++) {
    const a = i * 1.047;
    head.blade([Math.cos(a) * 0.85, Math.sin(a) * 0.85, -0.3], [Math.cos(a) * 0.45, Math.sin(a) * 0.45, -1.7], [-Math.sin(a), Math.cos(a), 0], 0.36, 0.16, { colour: 0x8d7a9c, rim: 0.05, rimColour: 0xe8a7a8 });
  }
  return { link: link.geometry(), head: head.geometry() };
}

const CHIP = 26;

export class World {
  private readonly stones: Stones[];
  private readonly beams: Beams;
  private readonly falls: Falls;
  private readonly chips: Parts;
  private readonly links: Parts;
  private readonly heads: Parts;
  private readonly gate: Parts;
  private readonly panorama = new Panorama();
  private readonly sky = dome(this.panorama);
  private readonly water: THREE.Mesh;
  private readonly pose = newPose();

  constructor(scene: THREE.Scene, renderer: THREE.WebGPURenderer, private readonly planet: Planet) {
    this.panorama.paint(renderer);
    this.water = water();
    scene.add(this.sky, this.water);
    const above = stoneMaterial(false), below = stoneMaterial(true);
    this.stones = CUTS.map((c, i) => new Stones(scene, c, ROOM[i]!, above, below));
    this.beams = new Beams(scene);
    this.falls = new Falls(scene);
    const m = carved(), worm = wormParts();
    this.chips = new Parts(scene, 160, new Carver().crystal([[-1, 0.1, 0.1], [-0.2, 0.5, 0.4], [0.6, 0.35, 0.45], [1, 0, 0]], { sides: 5, colour: 0x2a2340, rim: 0 }).geometry(), m);
    this.links = new Parts(scene, WORM_LINKS * 5, worm.link, m);
    this.heads = new Parts(scene, 5, worm.head, m);
    this.gate = new Parts(scene, 1, gate(), m);
  }

  update(g: Roam, camera: THREE.PerspectiveCamera, now: number): void {
    const { planet, pose } = this, eye = camera.position;
    this.sky.position.copy(eye);
    this.water.position.set(eye.x, 0, eye.z);
    // The noise repeats, so this may too, and small numbers stay exact.
    origin.value.set(((g.x % SIZE) + SIZE) % SIZE, ((g.s % SIZE) + SIZE) % SIZE);

    // Only what the camera can see.
    const e = camera.matrixWorld.elements, fx = -e[8]!, fz = -e[10]!, fl = Math.hypot(fx, fz) || 1, ax = fx / fl, az = fz / fl;
    const half = Math.atan(Math.tan((camera.fov * Math.PI) / 360) * Math.max(camera.aspect, 0.6) * 1.35), cs = Math.cos(half), sn = Math.sin(half);
    const inView = (x: number, z: number, r: number): boolean => {
      const dx = x - eye.x, dz = z - eye.z, along = dx * ax + dz * az, side = Math.abs(dx * az - dz * ax);
      return along > -r && side * cs - along * sn < r;
    };
    const p0 = Math.floor(g.x / Grid.cell), q0 = Math.floor(g.s / Grid.cell), reach = Math.ceil(FAR / Grid.cell), n = Grid.across;
    const chunks: number[] = [];
    for (let q = -reach; q <= reach; q++) for (let p = -reach; p <= reach; p++) {
      const x = (p0 + p + 0.5) * Grid.cell - g.x, z = -((q0 + q + 0.5) * Grid.cell - g.s);
      if (Math.hypot(x, z) < FAR + 90 && inView(x, z, 95)) chunks.push((((p0 + p) % n) + n) % n | ((((q0 + q) % n) + n) % n) << 10);
    }

    for (const s of this.stones) s.begin();
    const seen = new Set<number>(), found: { i: number; x: number; z: number; away: number }[] = [];
    for (const q of chunks) for (const i of planet.rockGrid.at(q & 1023, q >> 10)) {
      if (seen.has(i)) continue;
      seen.add(i);
      const k = planet.rocks[i]!;
      if (k.loose && g.smashed.has(i)) continue;
      const x = short(k.x - g.x), z = -short(k.s - g.s), away = Math.hypot(x, z);
      if (away > (k.loose ? 420 : k.high - k.low < 24 ? 640 : FAR) || !inView(x, z, k.r * 1.7)) continue;
      found.push({ i, x, z, away });
    }
    // Nearest first, so what is hidden costs nothing.
    found.sort((a, b) => a.away - b.away);
    for (const { i, x, z, away } of found) {
      const k = planet.rocks[i]!;
      // Splinters turn slowly in the air, but never past what you can hit.
      const sway = k.loose ? Math.sin(now * 0.5 + i) * 0.5 : 0;
      this.stones[k.cut]!.add(x, k.low + sway, z, k.turn, k.r, k.high - k.low, (i * 0.618) % 1, away < 520 && (!k.loose || away < 160), k.loose ? 0.4 : 0);
    }
    for (const s of this.stones) s.end();
    this.beams.update(g, chunks);
    this.falls.update(g, inView);

    // Dust and chips in the air make speed visible.
    this.chips.begin();
    const i0 = Math.round(g.x / CHIP), j0 = Math.round(g.s / CHIP);
    for (let j = -7; j <= 7; j++) for (let i = -7; i <= 7; i++) {
      const r = scatter(((i0 + i) % 4096), ((j0 + j) % 4096));
      const x = (i0 + i + r) * CHIP - g.x, z = g.s - (j0 + j + ((r * 57) % 1)) * CHIP;
      if (!inView(x, z, 2)) continue;
      const size = Math.min(1, (185 - Math.hypot(x, z)) / 40) * (0.16 + ((r * 13) % 1) ** 3 * 0.6);
      if (size > 0) this.chips.add(turned(pose, x, 3 + ((r * 131) % 1) * 90, z, r * 40 + now * 0.4, r * 9 + now * 0.3), ZERO, size, size, size);
    }
    this.chips.end();

    this.links.begin();
    this.heads.begin();
    for (const w of g.worms) {
      const dx = w.to.x - w.from.x, ds = w.to.s - w.from.s, run = Math.hypot(dx, ds);
      for (let i = 0; i < WORM_LINKS; i++) {
        const p = wormLink(w, i);
        if (!p) continue;
        // Each link points along the arc it is flying.
        const t = w.t * 1.35 - 0.12 - i * 0.034, slope = Math.atan2(Math.cos(t * Math.PI) * Math.PI * w.top, run);
        (i ? this.links : this.heads).add(turned(pose, p.x - g.x, p.y, g.s - p.s, Math.atan2(dx, ds), slope, now * 0.7), ZERO, p.r, p.r, p.r);
      }
    }
    this.links.end();
    this.heads.end();

    this.gate.begin();
    const hx = short(RING.x - g.x), hz = -short(RING.s - g.s);
    if (Math.hypot(hx, hz) < FAR) this.gate.add(turned(pose, hx, RING.y, hz, 0, 0, now * 0.12), ZERO, 1, 1, 1);
    this.gate.end();
  }
}

const scatter = (a: number, b: number): number => {
  let h = Math.imul(a, 374761393) ^ Math.imul(b, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
