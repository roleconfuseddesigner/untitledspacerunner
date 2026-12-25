import * as THREE from 'three/webgpu';
import {
  abs, atan, attribute, cameraPosition, clamp, color, Discard, dot, exp, float, Fn, fract, max, mix, normalize, normalWorld, positionGeometry,
  positionLocal, positionWorld, screenCoordinate, sin, smoothstep, step, texture, time, uniform, varying, vec2, vec3,
} from 'three/tsl';
import { skyColour, skySun, type Shader } from '../render/look';
import { noiseTexture } from '../render/noise';
import { Carver, newPose, Parts, type Pose } from '../render/parts';
import type { Vec3 } from '../sim/track';
import { Rng } from '../sim/rng';
import { CELLS, HOLLOW, nearestCopy, wrap, WORLD, type Planet, type Spot } from './planet';

/** How small the planet feels. Smaller numbers curve it more. */
const CURVE = 1 / 1500;
/** How far things sink below the horizon at this distance from you. */
export const bend = (x: number, z: number): number => (x * x + z * z) * CURVE;
const CELL = WORLD / CELLS;
const HALF = 38;
const SIDE = HALF * 2 + 1;
const NEAR = 170;
const FAR = 296;

export const KEY = new THREE.Vector3(-0.62, 0.66, -0.42).normalize();
const key: Shader = uniform(KEY);
/** Where the ship is drawn, so rocks can open up in front of it. */
export const shipAt = uniform(new THREE.Vector3());

/** The curved ground hides the usual horizon, so the sky starts lower. */
const skyAt = (direction: Shader): Shader => skyColour(normalize(direction).add(vec3(0, 0.27, 0)));

const hazed = (paint: Shader): Shader => {
  const to = positionWorld.sub(cameraPosition) as Shader;
  const away = positionWorld.xz.length() as Shader;
  return mix(paint, skyAt(to), smoothstep(NEAR, FAR, away).pow(1.3));
};

// ---- Ground and water ----

/** One sheet that follows you. Below zero it is painted as water. */
class Land {
  readonly mesh: THREE.Mesh;
  private readonly position = new THREE.BufferAttribute(new Float32Array(SIDE * SIDE * 3), 3);
  private readonly normal = new THREE.BufferAttribute(new Float32Array(SIDE * SIDE * 3), 3);
  private readonly shift = uniform(new THREE.Vector2());
  private readonly base = uniform(new THREE.Vector2());
  private at = { i: NaN, j: NaN };

  constructor(private readonly planet: Planet) {
    const g = new THREE.BufferGeometry();
    const index: number[] = [];
    for (let j = 0; j < SIDE - 1; j++) {
      for (let i = 0; i < SIDE - 1; i++) {
        // The corners are past the haze, so leave them out.
        if (Math.hypot(i - HALF, j - HALF) > HALF + 1) continue;
        const a = j * SIDE + i;
        index.push(a, a + SIDE, a + 1, a + 1, a + SIDE, a + SIDE + 1);
      }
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
    const flat = p.xz.add(this.shift) as Shader;
    m.positionNode = vec3(flat.x, max(p.y, 0).sub(dot(flat, flat).mul(CURVE)), flat.y);
    const h = varying(p.y) as Shader;
    const map = varying(p.xz.add(this.base)) as Shader;
    m.colorNode = Fn(() => {
      const noise = noiseTexture();
      const wide: Shader = texture(noise, map.div(1024));
      const mid: Shader = texture(noise, map.div(128));
      const fine: Shader = texture(noise, map.div(32));
      const n = normalize(normalWorld) as Shader;
      const slope = float(1).sub(n.y) as Shader;

      // Three lands, each with its own colour, meeting along ragged borders.
      const where = wide.r.add(mid.r.sub(0.5).mul(0.16)) as Shader;
      const moss = smoothstep(0.5, 0.53, where);
      const salt = smoothstep(0.42, 0.39, where);
      const ground = mix(mix(color(0xb4687a), color(0x3f7d80), moss), color(0xa59bd0), salt) as Shader;
      const shadeOf = mix(mix(color(0x5b2f5c), color(0x223f5e), moss), color(0x524a8c), salt) as Shader;
      // Light falls in flat steps, with ragged edges, like a painted cel.
      const lit = dot(n, key).add(mid.b.sub(0.5).mul(0.24)).add(fine.r.sub(0.5).mul(0.1)) as Shader;
      const bright = smoothstep(0.5, 0.53, lit).mul(0.72).add(smoothstep(0.7, 0.73, lit).mul(0.28));
      let land = mix(shadeOf, ground, bright) as Shader;
      const drift = smoothstep(0.6, 0.63, mid.r.mul(0.6).add(fine.b.mul(0.4)));
      land = land.mul(mix(float(1), float(1.17), drift));
      // Steep sides are bare rock, in layers.
      const steep = smoothstep(0.2, 0.24, slope.add(fine.r.sub(0.5).mul(0.08)));
      const layer = step(0.5, fract(h.mul(0.21).add(mid.r.mul(1.2)))) as Shader;
      const cliff = mix(mix(color(0x3b2348), color(0x4b2d54), layer), mix(color(0x8b4f63), color(0xa4616a), layer), smoothstep(0.2, 0.26, lit));
      land = mix(land, cliff, steep);
      land = mix(land, color(0x2a183a), smoothstep(0.03, 0.0, abs(slope.sub(0.22))).mul(0.45));

      // Water: pale at the edge, dark further out, with foam that breathes.
      const depth = h.negate() as Shader;
      const tide = sin(time.mul(1.1).add(mid.r.mul(9))).mul(0.16) as Shader;
      const sea = mix(color(0x5fa5b8), color(0x33447f), smoothstep(0.4, 8, depth.add(mid.r.mul(2)))) as Shader;
      const ripple: Shader = texture(noise, map.div(64).add(vec2(time.mul(0.012), time.mul(0.007))));
      const glint = smoothstep(0.09, 0.03, ripple.g).mul(smoothstep(0.45, 0.62, mid.r));
      let water = sea.add(color(0xc9b6e8).mul(glint.mul(0.3))) as Shader;
      const foam = max(smoothstep(0.42, 0.34, depth.add(tide)), smoothstep(0.1, 0.05, abs(depth.sub(1.25).add(tide.mul(2)).add(fine.r.sub(0.5)))).mul(0.6));
      water = mix(water, color(0xe9dcf2).mul(0.86), foam);
      const beach = smoothstep(1.3, 0.9, h.add(fine.r.sub(0.5)));
      land = mix(land, color(0xe0a99c).mul(0.8), beach.mul(float(1).sub(steep)));
      return hazed(mix(land, water, step(h, 0)));
    })();
    return m;
  }

  update(x: number, z: number): void {
    const i0 = Math.round(x / CELL), j0 = Math.round(z / CELL);
    this.shift.value.set(i0 * CELL - x, j0 * CELL - z);
    if (i0 === this.at.i && j0 === this.at.j) return;
    this.at = { i: i0, j: j0 };
    this.base.value.set(wrap(i0 * CELL), wrap(j0 * CELL));
    const { heights } = this.planet;
    const at = (i: number, j: number): number => heights[(((j % CELLS) + CELLS) % CELLS) * CELLS + (((i % CELLS) + CELLS) % CELLS)]!;
    const p = this.position.array as Float32Array, n = this.normal.array as Float32Array;
    for (let j = 0, k = 0; j < SIDE; j++) {
      for (let i = 0; i < SIDE; i++, k += 3) {
        const a = i0 + i - HALF, b = j0 + j - HALF;
        p[k] = (i - HALF) * CELL;
        p[k + 1] = at(a, b);
        p[k + 2] = (j - HALF) * CELL;
        const dx = at(a - 1, b) - at(a + 1, b), dz = at(a, b - 1) - at(a, b + 1), l = Math.hypot(dx, dz, CELL * 2);
        n[k] = dx / l;
        n[k + 1] = (CELL * 2) / l;
        n[k + 2] = dz / l;
      }
    }
    this.position.needsUpdate = this.normal.needsUpdate = true;
  }
}

// ---- Rocks and landmarks ----

/** Cel shading for carved things. They open up when they stand in your way. */
function stone(): THREE.Material {
  const m = new THREE.MeshBasicNodeMaterial({ fog: false });
  const look: Shader = attribute('look', 'vec4');
  const tint: Shader = attribute('tint', 'vec4');
  m.colorNode = Fn(() => {
    const toShip = shipAt.sub(cameraPosition) as Shader;
    const here = positionWorld.sub(cameraPosition) as Shader;
    const along = clamp(dot(here, toShip).div(dot(toShip, toShip)), 0, 0.93) as Shader;
    const off = here.sub(toShip.mul(along)).length() as Shader;
    const cell = fract(dot(screenCoordinate.xy.floor(), vec2(0.7549, 0.5698)) as Shader) as Shader;
    Discard(off.lessThan(cell.mul(10).add(11)));

    const lit = dot(normalize(normalWorld), key) as Shader;
    const grain: Shader = texture(noiseTexture(), vec2(positionGeometry.x.add(positionGeometry.z).mul(0.16), positionGeometry.y.mul(0.5)));
    const layer = step(0.5, fract(positionGeometry.y.mul(5).add(grain.r.mul(1.6)))).mul(0.14).add(0.93) as Shader;
    const base = look.rgb.mul(tint.rgb).mul(layer) as Shader;
    const bands = smoothstep(0.1, 0.13, lit.add(grain.r.sub(0.5).mul(0.3))).mul(0.65).add(smoothstep(0.55, 0.58, lit).mul(0.35));
    const body = mix(base.mul(vec3(0.42, 0.34, 0.72)), base.mul(vec3(1.25, 1.02, 0.98)), bands) as Shader;
    // A thin outline, darker than anything it surrounds.
    const drawn = mix(body, color(0x24142f), step(0.5, look.a)) as Shader;
    const glow = look.rgb.mul(tint.rgb).mul(3.2) as Shader;
    return hazed(mix(drawn, glow, step(1.5, look.a)));
  })();
  return m;
}

const upright = ([x, y, z]: Vec3): Vec3 => [x, z, y];

/** Four kinds of rock, one unit wide and one unit tall. */
function rocks(): THREE.BufferGeometry[] {
  const c = { sides: 7, colour: 0xffffff, rim: 0.035, rimColour: 0x24142f, place: upright };
  const wobble = (seed: number, shape: readonly (readonly [number, number])[]): THREE.BufferGeometry => {
    const r = new Rng(seed);
    return new Carver().crystal(shape.map(([z, w]) => [z, w, w * r.range(0.8, 1.05), r.range(-0.08, 0.08), r.range(-0.08, 0.08)] as const), c).geometry();
  };
  return [
    wobble(3, [[-0.3, 1.1], [0.1, 0.95], [0.4, 0.72], [0.72, 0.62], [0.94, 0.36], [1, 0.1]]),
    wobble(8, [[-0.3, 1], [0.08, 0.98], [0.3, 0.7], [0.62, 0.6], [0.66, 0.86], [0.86, 0.94], [0.92, 0.8]]),
    wobble(5, [[-0.3, 1.1], [0.05, 1], [0.24, 0.92], [0.27, 0.7], [0.52, 0.64], [0.55, 0.45], [0.93, 0.34], [1, 0.16]]),
    wobble(9, [[-0.3, 1.05], [0.2, 0.9], [0.5, 1], [0.6, 0.94], [0.68, 0.55]]),
  ];
}

const HULKS: { at: Spot; kind: 'ring' | 'ribs' | 'monolith'; turn: number; size: number }[] = [
  { at: { x: 210, z: -330 }, kind: 'ring', turn: 0.5, size: 1 },
  { at: { x: -420, z: -260 }, kind: 'ribs', turn: 1.1, size: 1 },
  { at: { x: 520, z: 240 }, kind: 'monolith', turn: 0.2, size: 1 },
  { at: { x: -260, z: 520 }, kind: 'ring', turn: 2.1, size: 0.75 },
  { at: { x: 760, z: -520 }, kind: 'ribs', turn: 0.3, size: 1.25 },
  { at: { x: -880, z: 180 }, kind: 'monolith', turn: 1.9, size: 1.35 },
  { at: { x: 180, z: -1050 }, kind: 'ring', turn: 1.4, size: 1.5 },
  { at: { x: -700, z: -1250 }, kind: 'ribs', turn: 2.6, size: 1.4 },
  { at: { x: 1350, z: 420 }, kind: 'ring', turn: 0.1, size: 1.25 },
  { at: { x: -1500, z: 700 }, kind: 'monolith', turn: 0.8, size: 1.7 },
  { at: { x: 300, z: 1500 }, kind: 'ribs', turn: 1.7, size: 1.5 },
  { at: { x: 1000, z: 1300 }, kind: 'monolith', turn: 2.4, size: 1.3 },
];

/** Things built by someone, long ago. Far too big to be useful. */
function hulks(): Record<'ring' | 'ribs' | 'monolith' | 'base', THREE.BufferGeometry> {
  const BONE = 0xd8c3cf, METAL = 0x5d4b78, LIGHT = 0xffb070;
  const ring = new Carver();
  const R = 46;
  const arc = (from: number, to: number, wide: number, colour: number, glow = false, out = 0): void => {
    const n = 9;
    ring.crystal(Array.from({ length: n }, (_, i) => [from + ((to - from) * i) / (n - 1), wide, wide * 1.5] as const), {
      sides: 4, colour, glow, rim: glow ? 0 : 0.5, rimColour: 0x24142f,
      place: ([x, y, a]) => [Math.cos(a) * (R + out + x), Math.sin(a) * (R + out + x) + 8, y],
    });
  };
  arc(-0.5, 1.9, 4.6, METAL);
  arc(2.15, 3.75, 4.6, METAL);
  arc(-0.4, 1.8, 0.7, LIGHT, true, -5.2);
  arc(2.2, 3.6, 0.7, LIGHT, true, -5.2);

  const ribs = new Carver();
  for (let i = 0; i < 7; i++) {
    const z = (i - 3) * 13, tall = 34 - Math.abs(i - 3) * 5;
    ribs.pair((c, side) => c.crystal([[0, 2.6, 2], [0.35, 2.3, 1.8], [0.7, 1.7, 1.4], [1, 0.2, 0.2]], {
      sides: 5, colour: BONE, rim: 0.35, rimColour: 0x24142f,
      place: ([x, y, t]) => [side * (tall * 0.62 * Math.cos(t * 1.75) + x + 3), tall * Math.sin(t * 1.75) - 3 + x * 0.4, z + y + t * 5],
    }));
  }
  ribs.crystal([[-48, 0.5, 0.5], [-30, 2.6, 2], [0, 3.6, 3], [32, 2.4, 2], [50, 0.4, 0.4]], { sides: 6, colour: BONE, rim: 0.4, rimColour: 0x24142f });

  const monolith = new Carver();
  for (const [x, y, z, w, h] of [[0, 34, 0, 9, 26], [17, 22, 6, 4.5, 11], [-15, 27, -7, 5, 14], [6, 60, -4, 3.5, 8]] as const) {
    monolith.crystal([[y - h, 0.4, 0.4, x, z], [y - h * 0.5, w * 0.8, w * 0.6, x, z], [y + h * 0.7, w, w * 0.7, x, z], [y + h, w * 0.5, w * 0.4, x, z]], { sides: 4, colour: 0x6d5a94, rim: 0.4, rimColour: 0x24142f, place: upright });
    monolith.crystal([[y - h * 0.4, w * 1.02, 0.35, x, z], [y + h * 0.6, w * 1.04, 0.35, x, z]], { sides: 4, colour: 0x86d8ff, glow: true, rim: 0, place: upright });
  }

  // Home: a lit landing pad under two fins.
  const base = new Carver();
  base.crystal([[-6, 27, 27], [0.6, 27, 27], [1.2, 24, 24]], { sides: 10, colour: 0x4b3c66, rim: 0.4, rimColour: 0x24142f, place: upright });
  base.crystal([[1.2, 17, 17], [1.5, 17, 17]], { sides: 10, colour: 0xffc27a, glow: true, rim: 0, place: upright });
  base.crystal([[1.3, 15.6, 15.6], [1.8, 15.6, 15.6]], { sides: 10, colour: 0x372a50, rim: 0, place: upright });
  base.pair((c, s) => {
    c.blade([s * 25, 0, 2], [s * 14, 40, 16], [0, 0, 1], 8, 1.6, { colour: 0x7b5f92, rim: 0.4, rimColour: 0x24142f });
    c.blade([s * 25.6, 6, -4], [s * 17, 31, 9], [0, 0, 1], 0.7, 0.6, { colour: 0xff5a5a, glow: true, rim: 0 });
  });
  base.crystal([[0, 5, 5, 0, 23], [9, 5.4, 5.4, 0, 23], [12, 2.5, 2.5, 0, 23]], { sides: 8, colour: 0x8a6fa0, rim: 0.35, rimColour: 0x24142f, place: upright });
  return { ring: ring.geometry(), ribs: ribs.geometry(), monolith: monolith.geometry(), base: base.geometry() };
}

/** Grass on the moss, reeds on the sand: small things make speed visible. */
function tuft(): THREE.BufferGeometry {
  const c = new Carver();
  for (let i = 0; i < 5; i++) {
    const a = i * 1.26, l = 1.1 + (i % 3) * 0.5;
    c.blade([Math.cos(a) * 0.3, -0.4, Math.sin(a) * 0.3], [Math.cos(a) * l * 0.8, l * 1.5, Math.sin(a) * l * 0.8], [-Math.sin(a), 0, Math.cos(a)], 0.26, 0.05, { colour: 0xffffff, rim: 0 });
  }
  return c.geometry();
}

/** Turned about the upright axis only, which is all the scenery needs. */
export function stand(out: Pose, x: number, y: number, z: number, yaw: number): Pose {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  out.set([c, 0, -s, 0, 1, 0, s, 0, c, x, y, z]);
  return out;
}

const ZERO: Vec3 = [0, 0, 0];
const scatterCell = 16;

export class World {
  private readonly land: Land;
  private readonly rocks: Parts[];
  private readonly tufts: Parts;
  private readonly hulk: Record<'ring' | 'ribs' | 'monolith' | 'base', Parts>;
  private readonly dome: THREE.Mesh;
  private readonly pose = newPose();

  constructor(scene: THREE.Scene, private readonly planet: Planet) {
    skySun.value.set(0.16, 0.2, -1).normalize();
    this.land = new Land(planet);
    scene.add(this.land.mesh);
    const m = stone();
    this.rocks = rocks().map((g) => new Parts(scene, 40, g, m));
    this.tufts = new Parts(scene, 420, tuft(), m);
    const h = hulks();
    this.hulk = { ring: new Parts(scene, 3, h.ring, m), ribs: new Parts(scene, 3, h.ribs, m), monolith: new Parts(scene, 3, h.monolith, m), base: new Parts(scene, 1, h.base, m) };
    this.dome = new THREE.Mesh(new THREE.SphereGeometry(900, 32, 24), this.heavens());
    this.dome.frustumCulled = false;
    this.dome.renderOrder = -10;
    scene.add(this.dome);
  }

  /** A low sun, a moon with a ring, and thin cloud. All near the horizon, where you look. */
  private heavens(): THREE.Material {
    const m = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide, fog: false, depthWrite: false, depthTest: false });
    m.colorNode = Fn(() => {
      const d = normalize(positionLocal) as Shader;
      let sky = skyAt(positionWorld.sub(cameraPosition));
      const noise = noiseTexture();
      const around = atan(d.x, d.z.negate()) as Shader;
      const streak: Shader = texture(noise, vec2(around.div(6.2832).mul(2), d.y.mul(1.7)));
      sky = mix(sky, color(0xffb6a4), smoothstep(0.55, 0.6, streak.r).mul(smoothstep(-0.34, -0.12, d.y)).mul(0.3));
      const disc = (at: THREE.Vector3, size: number): Shader => d.sub(vec3(at.clone().normalize())).length().div(size);
      const sun = disc(new THREE.Vector3(0.16, -0.05, -1), 0.05);
      sky = mix(sky.add(color(0xff9f70).mul(exp(sun.mul(-0.55)).mul(0.8))), vec3(2.6, 1.9, 1.15), smoothstep(1.04, 1, sun));
      const moonAt = new THREE.Vector3(-0.55, -0.03, -1).normalize();
      const moon = disc(moonAt, 0.2);
      const face = d.sub(vec3(moonAt)).div(0.2) as Shader;
      const crater: Shader = texture(noise, face.xy.mul(0.22).add(0.2));
      const day = smoothstep(-0.1, 0.0, dot(face, vec3(0.75, 0.5, 0.3)).add(crater.r.sub(0.5).mul(0.25)));
      const surface = mix(color(0x6a5d9d), mix(color(0xe6c6d4), color(0xc99db8), smoothstep(0.5, 0.54, crater.r)), day);
      sky = mix(sky, surface, smoothstep(1.01, 0.99, moon).mul(0.92));
      const tilt = vec2(face.x.mul(0.94).add(face.y.mul(0.34)), face.y.mul(0.94).sub(face.x.mul(0.34))) as Shader;
      const ring = vec2(tilt.x, tilt.y.mul(4.6)).length() as Shader;
      const band = smoothstep(1.32, 1.36, ring).mul(smoothstep(1.98, 1.94, ring)).mul(float(1).sub(smoothstep(0.02, 0, abs(ring.sub(1.68))))) as Shader;
      const behind = smoothstep(1.01, 0.99, moon).mul(step(0, tilt.y)) as Shader;
      sky = mix(sky, color(0xf3d2d8).mul(0.95), band.mul(float(1).sub(behind)).mul(0.75));
      const small = disc(new THREE.Vector3(1, 0.02, 0.35), 0.07);
      sky = mix(sky, color(0xb9a8e6), smoothstep(1.03, 0.97, small).mul(0.85));
      const star: Shader = texture(noise, vec2(around.mul(3.1), d.y.mul(9)));
      return sky.add(vec3(1, 0.95, 1).mul(smoothstep(0.985, 1, star.a).mul(smoothstep(0, 0.4, d.y))));
    })();
    return m;
  }

  update(x: number, z: number, camera: THREE.Vector3): void {
    this.dome.position.copy(camera);
    this.land.update(x, z);
    const { planet, pose } = this;
    for (const r of this.rocks) r.begin();
    for (const k of planet.rocks) {
      const dx = wrap(k.x - x), dz = wrap(k.z - z);
      if (dx * dx + dz * dz > 320 * 320) continue;
      const wide = k.r * 1.04;
      this.rocks[Math.floor(k.look * 4) % 4]!.add(stand(pose, dx, planet.ground(k.x, k.z) - 2 - bend(dx, dz), dz, k.look * 40), ZERO, wide, k.h, wide, k.look * 7 % 1 > 0.5 ? 0xa8677c : 0x8a6a94);
    }
    for (const r of this.rocks) r.end();

    for (const h of Object.values(this.hulk)) h.begin();
    const huge = (kind: keyof World['hulk'], at: Spot, turn: number, size: number): void => {
      const p = nearestCopy(at, { x, z });
      const dx = p.x - x, dz = p.z - z;
      if (Math.hypot(dx, dz) < 380) this.hulk[kind].add(stand(pose, dx, planet.height(at.x, at.z) - bend(dx, dz), dz, turn), ZERO, size, size, size);
    };
    for (const h of HULKS) huge(h.kind, h.at, h.turn, h.size);
    huge('base', { x: 0, z: 0 }, 0, 1);
    huge('ribs', HOLLOW, 0.9, 0.42);
    for (const h of Object.values(this.hulk)) h.end();

    this.tufts.begin();
    const ci = Math.round(x / scatterCell), cj = Math.round(z / scatterCell);
    for (let j = -10; j <= 10; j++) {
      for (let i = -10; i <= 10; i++) {
        const a = ((ci + i) % 256 + 256) % 256, b = ((cj + j) % 256 + 256) % 256;
        const r = fractal(a, b);
        const wx = (ci + i + r) * scatterCell, wz = (cj + j + ((r * 57) % 1)) * scatterCell;
        const y = planet.ground(wx, wz);
        if (y < 1.4 || r < 0.25) continue;
        const dx = wx - x, dz = wz - z, d = Math.hypot(dx, dz);
        // They grow as you come near, so none ever pop into view.
        const size = Math.min(1, (160 - d) / 30) * (0.7 + ((r * 13) % 1) * 1.1);
        if (size > 0) this.tufts.add(stand(pose, dx, y - bend(dx, dz), dz, r * 40), ZERO, size, size, size, r > 0.7 ? 0xd98a94 : r > 0.5 ? 0x5fa39a : 0x9a7fb8);
      }
    }
    this.tufts.end();
  }
}

const fractal = (a: number, b: number): number => {
  let h = Math.imul(a, 374761393) ^ Math.imul(b, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
