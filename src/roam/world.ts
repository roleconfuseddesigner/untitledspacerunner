import * as THREE from 'three/webgpu';
import {
  abs, atan, attribute, cameraPosition, clamp, color, cos, cross, Discard, dot, exp, float, Fn, fract, max, mix, normalize, normalWorld, positionGeometry,
  positionLocal, positionWorld, screenCoordinate, select, sin, smoothstep, step, texture, time, uniform, varying, vec2, vec3,
} from 'three/tsl';
import { skyColour, skySun, type Shader } from '../render/look';
import { noiseTexture } from '../render/noise';
import { Carver, newPose, Parts, type Pose } from '../render/parts';
import type { Vec3 } from '../sim/track';
import { along, CELL, COLS, EDGE, LAP, RING, ROWS, type Planet, type Point } from './planet';
import { wormLink, WORM_LINKS, type Roam } from './roam';

// The ship is always at the middle of the drawn world: x is sideways from it,
// y is true height, and -z is ahead.

/** How small the planet feels. Smaller numbers curve it more. */
const CURVE = 1 / 6200;
/** How far things sink below the horizon at this distance from you. */
export const bend = (x: number, z: number): number => (x * x + z * z) * CURVE;
const NEAR = 230;
export const FAR = 640;
const BEHIND = 5;
const DEEP = Math.ceil(FAR / CELL) + BEHIND + 1;

export const KEY = new THREE.Vector3(-0.5, 0.62, 0.34).normalize();
const key: Shader = uniform(KEY);
/** Where the ship is drawn, so rock can open up in front of it. */
export const shipAt = uniform(new THREE.Vector3());

/** The curved ground lowers the horizon, so the sky starts lower. */
const skyAt = (direction: Shader): Shader => skyColour(normalize(direction).add(vec3(0, 0.1, 0)));
const hazed = (paint: Shader): Shader => mix(paint, skyAt(positionWorld.sub(cameraPosition)), smoothstep(NEAR, FAR - 20, positionWorld.xz.length()).pow(1.15));
const curved = (p: Shader): Shader => vec3(p.x, p.y.sub(dot(p.xz, p.xz).mul(CURVE)), p.z);
const speckle = (): Shader => fract(dot(screenCoordinate.xy.floor(), vec2(0.7549, 0.5698)) as Shader);

// ---- Ground and water ----

/** The land ahead of you, a row at a time. Below zero it is painted as water. */
class Land {
  readonly mesh: THREE.Mesh;
  private readonly position = new THREE.BufferAttribute(new Float32Array(COLS * DEEP * 3), 3);
  private readonly normal = new THREE.BufferAttribute(new Float32Array(COLS * DEEP * 3), 3);
  private readonly shift = uniform(new THREE.Vector2());
  private readonly base = uniform(0);
  private row = NaN;

  constructor(private readonly planet: Planet) {
    const g = new THREE.BufferGeometry();
    const index: number[] = [];
    for (let j = 0; j < DEEP - 1; j++) for (let i = 0; i < COLS - 1; i++) {
      const a = j * COLS + i;
      index.push(a, a + 1, a + COLS, a + 1, a + COLS + 1, a + COLS);
    }
    g.setAttribute('position', this.position.setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('normal', this.normal.setUsage(THREE.DynamicDrawUsage));
    g.setIndex(index);
    this.mesh = new THREE.Mesh(g, this.material());
    this.mesh.frustumCulled = false;
  }

  private material(): THREE.Material {
    const m = new THREE.MeshBasicNodeMaterial({ fog: false });
    const p = positionGeometry as Shader;
    m.positionNode = curved(vec3(p.x.sub(this.shift.x), max(p.y, 0), p.z.add(this.shift.y)));
    const h = varying(p.y) as Shader;
    const map = varying(vec2(p.x, this.base.sub(p.z))) as Shader;
    m.colorNode = Fn(() => {
      const noise = noiseTexture();
      const wide: Shader = texture(noise, map.div(1000));
      const mid: Shader = texture(noise, map.div(125));
      const fine: Shader = texture(noise, map.div(25));
      const n = normalize(normalWorld) as Shader;
      const slope = float(1).sub(n.y) as Shader;
      const s = map.y.mod(LAP).add(mid.r.sub(0.5).mul(180)) as Shader;
      const between = (from: number, to: number): Shader => smoothstep(from, from + 40, s).mul(smoothstep(to + 40, to, s));

      // Each stretch of the lap has its own ground.
      let light = mix(color(0x5aa39a), color(0xc08ab0), smoothstep(0.48, 0.52, wide.r)) as Shader;
      let dark = mix(color(0x234a68), color(0x573a74), smoothstep(0.48, 0.52, wide.r)) as Shader;
      const lay = (from: number, to: number, a: number, b: number): void => {
        const k = between(from, to);
        light = mix(light, color(a), k);
        dark = mix(dark, color(b), k);
      };
      lay(800, 3300, 0xc4604f, 0x5b2347);
      lay(3300, 5400, 0xc9b3d6, 0x5a4a8c);
      lay(5400, 7600, 0x4d7f8f, 0x1f2f58);
      lay(9100, 11300, 0x9c3f5c, 0x351a45);

      // Light falls in flat steps with ragged edges, like a painted cel.
      const lit = dot(n, key).add(mid.b.sub(0.5).mul(0.22)).add(fine.r.sub(0.5).mul(0.1)) as Shader;
      const bright = smoothstep(0.42, 0.45, lit).mul(0.7).add(smoothstep(0.66, 0.69, lit).mul(0.3));
      let land = mix(dark, light, bright) as Shader;
      land = land.mul(mix(float(1), float(1.16), smoothstep(0.6, 0.63, mid.r.mul(0.6).add(fine.b.mul(0.4)))));
      // Steep sides are bare rock, cut in bold layers that race past you.
      const steep = smoothstep(0.2, 0.25, slope.add(fine.r.sub(0.5).mul(0.08)));
      const layer = step(0.5, fract(h.mul(0.13).add(mid.r.mul(1.4)))) as Shader;
      const crack = smoothstep(0.16, 0.1, abs(fract(h.mul(0.13).add(mid.r.mul(1.4))).sub(0.5))) as Shader;
      const cliff = mix(mix(dark.mul(0.72), dark.mul(0.95), layer), mix(light.mul(0.72), light, layer), smoothstep(0.24, 0.3, lit)) as Shader;
      land = mix(land, mix(cliff, color(0x1c0f2a), crack.mul(0.55)), steep);

      // Water: pale at the edge, dark further out, with foam that breathes.
      const depth = h.negate() as Shader;
      const tide = sin(time.mul(1.1).add(mid.r.mul(9))).mul(0.2) as Shader;
      const sea = mix(color(0x55b3bd), color(0x263a86), smoothstep(0.4, 7, depth.add(mid.r.mul(2)))) as Shader;
      const ripple: Shader = texture(noise, map.div(31.25).add(vec2(time.mul(0.012), time.mul(0.007))));
      let water = sea.add(color(0xffc7b0).mul(smoothstep(0.12, 0.04, ripple.g).mul(smoothstep(0.45, 0.62, mid.r)).mul(0.28))) as Shader;
      const foam = max(smoothstep(0.6, 0.45, depth.add(tide)), smoothstep(0.16, 0.08, abs(depth.sub(1.7).add(tide.mul(2)).add(fine.r.sub(0.5)))).mul(0.6));
      water = mix(water, color(0xe9dcf2).mul(0.9), foam);
      return hazed(mix(land, water, step(h, 0)));
    })();
    return m;
  }

  update(g: Roam): void {
    const row = Math.floor(g.s / CELL);
    this.shift.value.set(g.x, g.s - row * CELL);
    if (row === this.row) return;
    this.row = row;
    this.base.value = (row % ROWS) * CELL;
    const { heights } = this.planet;
    const p = this.position.array as Float32Array, n = this.normal.array as Float32Array;
    for (let j = 0, k = 0; j < DEEP; j++) {
      const r = row + j - BEHIND, line = (q: number): number => (((q % ROWS) + ROWS) % ROWS) * COLS;
      const here = line(r), back = line(r - 1), on = line(r + 1);
      for (let i = 0; i < COLS; i++, k += 3) {
        p[k] = i * CELL - EDGE;
        p[k + 1] = heights[here + i]!;
        p[k + 2] = -(j - BEHIND) * CELL;
        const dx = heights[here + Math.max(0, i - 1)]! - heights[here + Math.min(COLS - 1, i + 1)]!, dz = heights[on + i]! - heights[back + i]!;
        const l = Math.hypot(dx, dz, CELL * 2);
        n[k] = dx / l;
        n[k + 1] = (CELL * 2) / l;
        n[k + 2] = dz / l;
      }
    }
    this.position.needsUpdate = this.normal.needsUpdate = true;
  }
}

// ---- Everything solid ----

const LOOK = { bone: 0, rock: 1, tower: 2, hull: 3 } as const;
const MAX_BEAMS = 760;

/** Tapered beams between two points, all in one draw call. What you see is what you hit. */
class Beams {
  private readonly geometry = new THREE.InstancedBufferGeometry();
  private readonly rows: THREE.InstancedBufferAttribute[];

  constructor(scene: THREE.Scene) {
    const SIDES = 8, RINGS = [-0.02, 0, 0.35, 0.7, 1, 1.02];
    const place: number[] = [], index: number[] = [];
    for (const [j, t] of RINGS.entries()) for (let i = 0; i <= SIDES; i++) {
      place.push((i / SIDES) * Math.PI * 2, t, j === 0 || j === RINGS.length - 1 ? 0.05 : 1);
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
    const mesh = new THREE.Mesh(this.geometry, this.material());
    mesh.frustumCulled = false;
    scene.add(mesh);
  }

  private material(): THREE.Material {
    const m = new THREE.MeshBasicNodeMaterial({ fog: false, side: THREE.DoubleSide });
    const a: Shader = attribute('endA', 'vec4'), b: Shader = attribute('endB', 'vec4'), own: Shader = attribute('skin', 'vec4');
    const p = positionGeometry as Shader;
    const line = b.xyz.sub(a.xyz) as Shader;
    const way = normalize(line) as Shader;
    const u = normalize(cross(way, select(abs(way.y).greaterThan(0.9), vec3(1, 0, 0), vec3(0, 1, 0)))) as Shader;
    const v = cross(way, u) as Shader;
    const out = u.mul(cos(p.x)).add(v.mul(sin(p.x))) as Shader;
    // Rock is knobbly, but never thicker than what you can hit.
    const rough = float(1).sub(sin(p.x.mul(3).add(own.y).add(p.y.mul(9))).mul(0.5).add(0.5).mul(step(0.5, own.x)).mul(step(own.x, 1.5)).mul(0.22)) as Shader;
    m.positionNode = curved(mix(a.xyz, b.xyz, p.y).add(out.mul(mix(a.w, b.w, clamp(p.y, 0, 1)).mul(p.z).mul(rough))));
    const n0 = varying(out) as Shader, skin = varying(own) as Shader;
    const spot = varying(vec2(p.x.div(6.2832), p.y.mul(line.length()))) as Shader;
    m.colorNode = Fn(() => {
      const toShip = shipAt.sub(cameraPosition) as Shader;
      const here = positionWorld.sub(cameraPosition) as Shader;
      const k = clamp(dot(here, toShip).div(dot(toShip, toShip)), 0, 0.9) as Shader;
      Discard(here.sub(toShip.mul(k)).length().lessThan(speckle().mul(3).add(2.6)));

      const n = normalize(n0) as Shader;
      const grain: Shader = texture(noiseTexture(), vec2(spot.x.mul(0.5).add(skin.y), spot.y.mul(0.012)));
      const lit = dot(n, key).add(grain.r.sub(0.5).mul(0.35)) as Shader;
      const bands = smoothstep(-0.02, 0.02, lit).mul(0.6).add(smoothstep(0.5, 0.54, lit).mul(0.4)) as Shader;
      const is = (id: number): Shader => step(abs(skin.x.sub(id)), 0.5);
      const light = color(0xf3e2d8).mul(is(0)).add(color(0xa8584f).mul(is(1))).add(color(0x5f6f98).mul(is(2))).add(color(0x7d6a94).mul(is(3))) as Shader;
      const dark = color(0x7a5f9c).mul(is(0)).add(color(0x43204a).mul(is(1))).add(color(0x232a52).mul(is(2))).add(color(0x2e2148).mul(is(3))) as Shader;
      let paint = mix(dark, light, bands) as Shader;
      const layer = step(0.5, fract(spot.y.mul(0.12).add(grain.r.mul(1.5)))) as Shader;
      paint = paint.mul(mix(float(1), layer.mul(0.2).add(0.86), is(0).add(is(1))));
      // Rows of lights still burn in the towers. The wrecks have one hot seam.
      const cell = vec2(spot.x.mul(16), spot.y.mul(0.42)) as Shader;
      const lamp: Shader = texture(noiseTexture(), cell.floor().mul(0.0173).add(skin.y.mul(0.13)));
      const pane = step(0.22, fract(cell.x)).mul(step(0.45, fract(cell.y))).mul(step(0.62, lamp.r)) as Shader;
      const glass = mix(color(0xffa05c), color(0x6fe0ff), step(0.5, fract(lamp.g.mul(7)))) as Shader;
      paint = mix(paint, glass.mul(1.5), pane.mul(is(2)));
      // An ink line where the surface turns away from you.
      const face = abs(dot(n, normalize(here))) as Shader;
      paint = mix(color(0x140a20), paint, smoothstep(0.16, 0.26, face));
      paint = mix(paint, color(0xff9a48).mul(1.7), smoothstep(0.045, 0.03, abs(spot.x.sub(0.5))).mul(is(3)));
      return hazed(paint);
    })();
    return m;
  }

  update(g: Roam): void {
    const { planet, falling, smashed } = g;
    const [a, b, c] = this.rows.map((r) => r.array as Float32Array) as [Float32Array, Float32Array, Float32Array];
    const lap0 = Math.floor(g.s / LAP) * LAP;
    let count = 0;
    const first = Math.floor(g.s / 100) - 1;
    const seen = new Set<number>();
    for (let q = first; q <= first + Math.ceil(FAR / 100) + 1; q++) for (const i of planet.chunk(q)) {
      if (seen.has(i) || count >= MAX_BEAMS) continue;
      seen.add(i);
      if (smashed.has(i) && planet.beams[i]!.a.s + lap0 < g.s + 400) continue;
      const m = planet.beams[i]!;
      const near = Math.min(...[-1, 0, 1].map((l) => m.a.s + lap0 + l * LAP - g.s).filter((d) => d > -60));
      let end: Point = m.b;
      const fall = falling.get(i);
      if (fall !== undefined) {
        const tall = m.b.y - m.a.y, turn = Math.min(1, fall) ** 2 * 1.36 * m.falls;
        end = { x: m.a.x + Math.sin(turn) * tall, y: m.a.y + Math.cos(turn) * tall, s: m.b.s };
      }
      const k = count++ * 4;
      a.set([m.a.x - g.x, m.a.y, -near, m.ra], k);
      b.set([end.x - g.x, end.y, -(near + end.s - m.a.s), m.rb], k);
      c.set([LOOK[m.look], (i * 0.618) % 1, 0, 0], k);
    }
    this.geometry.instanceCount = count;
    for (const r of this.rows) r.needsUpdate = true;
  }
}

/** Cel shading for carved things. */
function carved(): THREE.Material {
  const m = new THREE.MeshBasicNodeMaterial({ fog: false });
  const look: Shader = attribute('look', 'vec4');
  const tint: Shader = attribute('tint', 'vec4');
  m.colorNode = Fn(() => {
    const lit = dot(normalize(normalWorld), key) as Shader;
    const base = look.rgb.mul(tint.rgb) as Shader;
    const bands = smoothstep(0, 0.04, lit).mul(0.65).add(smoothstep(0.5, 0.54, lit).mul(0.35));
    const body = mix(base.mul(vec3(0.42, 0.34, 0.72)), base.mul(vec3(1.25, 1.02, 0.98)), bands) as Shader;
    return hazed(mix(mix(body, color(0x170c24), step(0.5, look.a)), base.mul(2.8), step(1.5, look.a)));
  })();
  return m;
}

/** Turned by `yaw`, then tipped and rolled. */
export function turned(out: Pose, x: number, y: number, z: number, yaw: number, pitch = 0, roll = 0): Pose {
  const e = scratch.makeRotationFromEuler(angles.set(pitch, -yaw, roll, 'YXZ')).elements;
  out.set([e[0]!, e[1]!, e[2]!, e[4]!, e[5]!, e[6]!, e[8]!, e[9]!, e[10]!, x, y, z]);
  return out;
}
const scratch = new THREE.Matrix4();
const angles = new THREE.Euler();
const ZERO: Vec3 = [0, 0, 0];

/** Small things on the ground are what make speed visible. */
function tuft(): THREE.BufferGeometry {
  const c = new Carver();
  for (let i = 0; i < 5; i++) {
    const a = i * 1.26, l = 1.1 + (i % 3) * 0.5;
    c.blade([Math.cos(a) * 0.3, -0.4, Math.sin(a) * 0.3], [Math.cos(a) * l * 0.8, l * 1.8, Math.sin(a) * l * 0.8], [-Math.sin(a), 0, Math.cos(a)], 0.3, 0.06, { colour: 0xffffff, rim: 0 });
  }
  return c.geometry();
}

/** The way home: a broken gold ring, big enough to be sure of. */
function gate(): THREE.BufferGeometry {
  const c = new Carver();
  const arc = (from: number, to: number, r: number, wide: number, colour: number, glow: boolean): void => {
    const n = 14;
    c.crystal(Array.from({ length: n }, (_, i) => [from + ((to - from) * i) / (n - 1), wide, wide * 1.4] as const), {
      sides: 6, colour, glow, rim: glow ? 0 : 0.4, rimColour: 0x170c24, place: ([x, y, a]) => [Math.cos(a) * (r + x), Math.sin(a) * (r + x), y],
    });
  };
  for (let i = 0; i < 3; i++) {
    arc(i * 2.094 + 0.12, i * 2.094 + 1.97, RING.r + 5, 2.6, 0x8c78ac, false);
    arc(i * 2.094 + 0.2, i * 2.094 + 1.9, RING.r + 1.6, 0.55, 0xffc45c, true);
  }
  return c.geometry();
}

function wormParts(): { link: THREE.BufferGeometry; head: THREE.BufferGeometry } {
  const shell = { sides: 9, colour: 0x5a2f6e, rim: 0.06, rimColour: 0xffa07c };
  const link = new Carver()
    .crystal([[-0.62, 0.62, 0.62], [-0.3, 1, 1], [0.35, 0.9, 0.9], [0.6, 0.6, 0.6]], shell)
    .crystal([[0.42, 0.88, 0.88], [0.56, 0.86, 0.86]], { sides: 9, colour: 0xff5a3c, glow: true, rim: 0 });
  const head = new Carver()
    .crystal([[-0.5, 0.72, 0.72], [-0.1, 1.05, 1.05], [0.6, 0.95, 0.95], [1, 0.6, 0.6]], shell)
    .crystal([[-0.75, 0.12, 0.12], [-0.45, 0.6, 0.6]], { sides: 9, colour: 0xff5a3c, glow: true, rim: 0 });
  for (let i = 0; i < 6; i++) {
    const a = i * 1.047;
    head.blade([Math.cos(a) * 0.85, Math.sin(a) * 0.85, -0.3], [Math.cos(a) * 0.45, Math.sin(a) * 0.45, -1.7], [-Math.sin(a), Math.cos(a), 0], 0.36, 0.16, { colour: 0xf3e2d8, rim: 0.05, rimColour: 0x170c24 });
  }
  return { link: link.geometry(), head: head.geometry() };
}

const TUFT = 14;

export class World {
  private readonly land: Land;
  private readonly beams: Beams;
  private readonly tufts: Parts;
  private readonly links: Parts;
  private readonly heads: Parts;
  private readonly gate: Parts;
  private readonly dome: THREE.Mesh;
  private readonly pose = newPose();

  constructor(scene: THREE.Scene, private readonly planet: Planet) {
    skySun.value.set(0.13, 0.2, -1).normalize();
    this.land = new Land(planet);
    scene.add(this.land.mesh);
    this.beams = new Beams(scene);
    const m = carved();
    const worm = wormParts();
    this.tufts = new Parts(scene, 460, tuft(), m);
    this.links = new Parts(scene, WORM_LINKS * 5, worm.link, m);
    this.heads = new Parts(scene, 5, worm.head, m);
    this.gate = new Parts(scene, 1, gate(), m);
    this.dome = new THREE.Mesh(new THREE.SphereGeometry(900, 32, 24), this.heavens());
    this.dome.frustumCulled = false;
    this.dome.renderOrder = -10;
    scene.add(this.dome);
  }

  /** A low sun, a huge ringed moon and thin cloud. */
  private heavens(): THREE.Material {
    const m = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide, fog: false, depthWrite: false, depthTest: false });
    m.colorNode = Fn(() => {
      const d = normalize(positionLocal) as Shader;
      let sky = skyAt(positionWorld.sub(cameraPosition));
      const noise = noiseTexture();
      const around = atan(d.x, d.z.negate()) as Shader;
      const star: Shader = texture(noise, vec2(around.mul(3.1), d.y.mul(9)));
      sky = sky.add(vec3(1, 0.95, 1).mul(smoothstep(0.93, 1, star.a).mul(smoothstep(0.1, 0.5, d.y)).mul(1.4)));
      const disc = (at: THREE.Vector3, size: number): Shader => d.sub(vec3(at.clone().normalize())).length().div(size);
      const sun = disc(new THREE.Vector3(0.13, 0.045, -1), 0.062);
      sky = mix(sky.add(color(0xff9f70).mul(exp(sun.mul(-0.5)).mul(0.9))), vec3(2.8, 2, 1.2), smoothstep(1.04, 1, sun));
      const moonAt = new THREE.Vector3(-0.2, 0.42, -1).normalize();
      const SIZE = 0.24;
      const moon = disc(moonAt, SIZE);
      const face = d.sub(vec3(moonAt)).div(SIZE) as Shader;
      const crater: Shader = texture(noise, face.xy.mul(0.22).add(0.2));
      const day = smoothstep(-0.1, 0, dot(face, vec3(0.6, -0.65, 0.2)).add(crater.r.sub(0.5).mul(0.25)));
      const surface = mix(color(0x4a4588), mix(color(0xf0c6cf), color(0xc48fb4), smoothstep(0.5, 0.54, crater.r)), day);
      sky = mix(sky, surface, smoothstep(1.01, 0.99, moon).mul(0.95));
      const tilt = vec2(face.x.mul(0.9).add(face.y.mul(0.43)), face.y.mul(0.9).sub(face.x.mul(0.43))) as Shader;
      const ring = vec2(tilt.x, tilt.y.mul(4.6)).length() as Shader;
      const band = smoothstep(1.32, 1.36, ring).mul(smoothstep(1.98, 1.94, ring)).mul(float(1).sub(smoothstep(0.02, 0, abs(ring.sub(1.68))))) as Shader;
      sky = mix(sky, color(0xf3d2d8), band.mul(float(1).sub(smoothstep(1.01, 0.99, moon).mul(step(0, tilt.y)))).mul(0.8));
      // Long clouds with hard, painted edges, lit from below.
      const low: Shader = texture(noise, vec2(around.div(6.2832).mul(3), d.y.mul(2.4).add(0.3)));
      const cloud = smoothstep(0.52, 0.55, low.r).mul(smoothstep(-0.05, 0.05, d.y)).mul(smoothstep(0.42, 0.16, d.y)) as Shader;
      const under = smoothstep(0.58, 0.62, low.r) as Shader;
      return mix(sky, mix(color(0xffb79a), color(0x9a6a9c), under), cloud.mul(0.6));
    })();
    return m;
  }

  update(g: Roam, camera: THREE.Vector3, now: number): void {
    this.dome.position.copy(camera);
    this.land.update(g);
    this.beams.update(g);
    const { planet, pose } = this;

    this.tufts.begin();
    const j0 = Math.floor(g.s / TUFT), i0 = Math.round(g.x / TUFT);
    for (let j = -1; j < 15; j++) for (let i = -11; i <= 11; i++) {
      const r = scatter(i0 + i, along((j0 + j) * TUFT));
      if (r < 0.3) continue;
      const x = (i0 + i + r) * TUFT, s = (j0 + j + ((r * 57) % 1)) * TUFT;
      const y = planet.height(x, s);
      if (y < 0.6 || Math.abs(planet.height(x + 4, s) - y) > 2.6) continue;
      const dx = x - g.x, dz = g.s - s, size = Math.min(1, (200 + dz) / 40) * (0.7 + ((r * 13) % 1) * 1.2);
      if (size > 0) this.tufts.add(turned(pose, dx, y - bend(dx, dz), dz, r * 40), ZERO, size, size, size, r > 0.75 ? 0xff9a94 : r > 0.52 ? 0x6fc4b8 : 0xa98fd0);
    }
    this.tufts.end();

    this.links.begin();
    this.heads.begin();
    for (const w of g.worms) {
      const z = g.s - w.s;
      for (let i = 0; i < WORM_LINKS; i++) {
        const p = wormLink(w, i);
        if (!p) continue;
        // Each link points along the arc it is flying.
        const t = w.t * 1.35 - 0.12 - i * 0.034;
        const slope = Math.atan2(Math.cos(t * Math.PI) * Math.PI * w.top, Math.abs(w.to - w.from)), right = w.to > w.from ? 1 : -1;
        const x = p.x - g.x;
        (i ? this.links : this.heads).add(turned(pose, x, p.y - bend(x, z), z, (right * Math.PI) / 2, slope, now * 0.7), ZERO, p.r, p.r, p.r);
      }
    }
    this.links.end();
    this.heads.end();

    this.gate.begin();
    const home = LAP - along(g.s);
    if (home < FAR) this.gate.add(turned(pose, -g.x, RING.y - bend(g.x, home), -home, 0, 0, now * 0.35), ZERO, 1, 1, 1);
    this.gate.end();
  }
}

const scatter = (a: number, b: number): number => {
  let h = Math.imul(a, 374761393) ^ Math.imul(b, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
