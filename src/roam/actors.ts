import * as THREE from 'three/webgpu';
import { attribute, clamp, dot, float, mix, normalize, normalWorld, smoothstep, step, uniform, vec3 } from 'three/tsl';
import type { Shader } from '../render/look';
import { Carver, gemGeometry, newPose, Parts } from '../render/parts';
import type { Vec3 } from '../sim/track';
import { type EnemyKind, type Roam } from './roam';
import { Grid, short, TOWER } from './planet';
import { KEY, turned } from './world';

const ZERO: Vec3 = [0, 0, 0];

/** Hard light, a hot outline, glowing parts and a white flash when hit. */
export function creature(glow = 3.2): THREE.Material {
  const m = new THREE.MeshBasicNodeMaterial({ fog: false });
  const look: Shader = attribute('look', 'vec4');
  const tint: Shader = attribute('tint', 'vec4');
  const lit = dot(normalize(normalWorld), uniform(KEY) as Shader) as Shader;
  const base = look.rgb.mul(tint.rgb) as Shader;
  const body = mix(base.mul(vec3(0.62, 0.5, 0.95)), base.mul(vec3(2, 1.6, 1.6)), smoothstep(0.24, 0.3, lit));
  const own = mix(mix(body, look.rgb.mul(1.1), step(0.5, look.a)), look.rgb.mul(tint.rgb).mul(glow), step(1.5, look.a)) as Shader;
  m.colorNode = mix(own, vec3(1.5, 1.35, 1.4), clamp(tint.a, 0, 1).mul(float(0.7)));
  return m;
}

const SHELL = 0x2b2140, PLATE = 0x4a3a60, HOT = 0xff3b48, RIM = 0xd98f98;

function shapes(): Record<EnemyKind, THREE.BufferGeometry> {
  const lit = (colour = SHELL, sides = 4) => ({ colour, sides, rim: 0.09, rimColour: RIM });
  const hot = (colour = HOT) => ({ colour, glow: true, rim: 0, sides: 4 });
  const skitter = new Carver()
    .crystal([[-1.5, 0, 0], [-0.4, 0.75, 0.5], [0.7, 0.55, 0.45], [1.2, 0, 0]], lit())
    .crystal([[-1, 0.12, 0.12, 0, 0.35], [-0.3, 0.42, 0.3, 0, 0.42], [0.5, 0.1, 0.1, 0, 0.5]], hot())
    .pair((c, s) => {
      c.blade([s * 0.4, 0, -0.2], [s * 1.7, 0.2, -1.1], [0, 0, 1], 0.28, 0.12, lit(PLATE));
      c.blade([s * 0.4, 0, 0.3], [s * 1.8, 0.2, 1.2], [0, 0, 1], 0.28, 0.12, lit(PLATE));
    });
  const dart = new Carver()
    .crystal([[-3, 0, 0], [-0.8, 0.55, 0.45], [1, 0.75, 0.5], [1.7, 0.3, 0.3]], lit())
    .crystal([[-2.2, 0, 0, 0, 0.35], [-0.6, 0.2, 0.25, 0, 0.45], [1.2, 0.3, 0.2, 0, 0.45]], hot(0xff7a3c))
    .pair((c, s) => c.blade([s * 0.5, 0, 0.2], [s * 2.6, 0.1, 2.2], [0, 0, 1], 0.7, 0.14, lit(PLATE)));
  // A dark faceted eye with four hooked fins. It never blinks.
  const spitter = new Carver()
    .crystal([[-1.35, 0.75, 0.7], [-0.75, 1.4, 1.2], [0.5, 1.5, 1.3], [1.5, 0.5, 0.5]], lit(SHELL, 6))
    .crystal([[-1.42, 0.62, 0.58], [-1.34, 0.66, 0.62]], hot(0xff5a48))
    .crystal([[-1.62, 0.2, 0.2], [-1.4, 0.4, 0.38]], { ...hot(0xffc0a0), sides: 6 })
    .pair((c, s) => {
      c.blade([s * 1.1, 0.5, 0.1], [s * 2.9, 0.9, 0.9], [0, 0, 1], 0.6, 0.2, lit(PLATE));
      c.blade([s * 1, -0.5, 0.1], [s * 2.1, -1.9, 0.5], [0, 0, 1], 0.42, 0.18, lit(PLATE));
      c.blade([s * 0.5, 0.9, 0.3], [s * 0.8, 2.1, 1.1], [0, 0, 1], 0.36, 0.14, lit(PLATE));
    });
  const brood = new Carver().crystal([[-3, 1, 0.8], [-1.6, 3, 2.2], [0.8, 3.6, 2.8], [2.8, 2, 1.6], [3.8, 0.3, 0.3]], { ...lit(SHELL, 7), rim: 0.14 });
  for (let i = 0; i < 5; i++) {
    const a = i * 1.257;
    brood.crystal([[-0.9, 0.1, 0.1], [0, 0.95, 0.5], [0.9, 0.1, 0.1]], { ...hot(0xffa03c), sides: 5, place: ([x, y, z]) => [Math.cos(a) * 1.9 + x, 2.2 + y, Math.sin(a) * 1.7 + z] });
  }
  brood.pair((c, s) => c.blade([s * 2.6, 0, -1], [s * 4.4, 0.4, -4], [0, 0, 1], 0.8, 0.3, lit(PLATE)));
  const weaver = new Carver().crystal([[-0.35, 0.8, 0.8], [0.45, 0.8, 0.8]], { ...lit(SHELL, 6), place: ([x, y, z]) => [x, z, y] });
  for (let i = 0; i < 3; i++) {
    const a = i * 2.094;
    weaver.blade([Math.cos(a) * 0.4, 0, Math.sin(a) * 0.4], [Math.cos(a) * 2.7, 0, Math.sin(a) * 2.7], [-Math.sin(a), 0, Math.cos(a)], 0.65, 0.16, lit(PLATE));
  }
  weaver.crystal([[0.3, 0.55, 0.55], [0.7, 0.3, 0.3]], { ...hot(0xd45cff), sides: 6, place: ([x, y, z]) => [x, z, y] });
  const crown = new Carver().crystal([[-5, 2.4, 2.4], [-1, 1.6, 1.6], [1, 2.2, 2.2]], { ...lit(SHELL, 6), place: ([x, y, z]) => [x, z, y] });
  for (let i = 0; i < 6; i++) {
    const a = i * 1.047;
    crown.blade([Math.cos(a) * 1.9, 0, Math.sin(a) * 1.9], [Math.cos(a) * 4.2, 3.6, Math.sin(a) * 4.2], [-Math.sin(a), 0, Math.cos(a)], 0.95, 0.25, lit(PLATE));
  }
  crown.crystal([[0.8, 1.5, 1.5], [2.6, 0.9, 0.9], [3.6, 0, 0]], { ...hot(0xff4fa0), sides: 6, place: ([x, y, z]) => [x, z, y] });
  // The Warden faces you: a burning eye in a black stone flower, long arms, a crown, and roots torn out of its tower.
  const warden = new Carver()
    .crystal([[-5, 9.5, 10], [-1.2, 8.8, 9.4], [2.4, 6.6, 7], [3, 5, 5.2]], { ...lit(SHELL, 9), rim: 0.22 })
    .crystal([[2.6, 5.4, 5.6], [3.5, 5, 5.2]], { ...lit(PLATE, 14), rim: 0.2 })
    .crystal([[3.2, 4.3, 4.3], [3.7, 4.2, 4.2]], { ...hot(0xff5a3c), sides: 16 })
    .crystal([[3.5, 3.5, 3.5], [3.9, 3.4, 3.4]], { colour: 0x24122c, sides: 16, rim: 0 })
    .crystal([[3.7, 2.7, 2.7], [4.1, 2.6, 2.6]], { ...hot(0xff8a4c), sides: 16 })
    .crystal([[3.9, 1.5, 1.5], [4.6, 0.9, 0.9]], { ...hot(0xffe0b0), sides: 12 });
  const spike = (a: number, from: number, to: number, wide: number, deep: number, colour = PLATE): void => {
    warden.blade([Math.cos(a) * from, Math.sin(a) * from, 0], [Math.cos(a) * to, Math.sin(a) * to, deep], [-Math.sin(a), Math.cos(a), 0], wide, wide * 0.42, { ...lit(colour), rim: 0.16 });
  };
  for (const side of [0, Math.PI]) for (const [a, to, wide] of [[0.06, 25, 2.5], [-0.2, 21, 2], [0.34, 15, 1.9], [-0.46, 17, 1.8]] as const) spike(side ? Math.PI - a : a, 6.5, to, wide, -1);
  for (const [a, to, wide] of [[1.57, 24, 2.6], [1.3, 18, 2.2], [1.86, 19, 2.1], [1.02, 14, 1.9], [2.14, 13.5, 1.9]] as const) spike(a, 6, to, wide, -3, SHELL);
  for (const [x, to, wide] of [[0, -31, 3.2], [-4, -23, 2.7], [4.2, -25, 2.6], [-7.4, -15, 2.1], [7.6, -17, 2.2]] as const) warden.blade([x, -5, -1], [x * 0.8, to, -2], [1, 0, 0], wide, wide * 0.6, { ...lit(SHELL), rim: 0.16 });
  for (const x of [-1.9, 0.6, 2.4]) warden.blade([x, -8, 1.1], [x * 0.7, -21 + Math.abs(x), -0.4], [1, 0, 0], 0.32, 0.3, hot(0xff6a48));
  return Object.fromEntries(Object.entries({ leech: skitter, rammer: dart, spitter, brood, net: weaver, turret: crown, warden }).map(([k, c]) => [k, c.geometry()])) as Record<EnemyKind, THREE.BufferGeometry>;
}

const ROOM: Record<EnemyKind, number> = { leech: 90, rammer: 40, spitter: 40, brood: 14, net: 60, turret: 20, warden: 1 };
const SIZE: Record<EnemyKind, number> = { leech: 1.85, rammer: 2, spitter: 1.95, brood: 1.75, net: 1.5, turret: 1.3, warden: 2.4 };

/** Draws every enemy, moon, gem and ghost. */
export class Actors {
  private readonly enemies: Record<EnemyKind, Parts>;
  private readonly gems: Parts;
  private readonly moons: Parts;
  private readonly ghosts: Parts;
  private readonly halo: Parts;
  private readonly pose = newPose();

  constructor(scene: THREE.Scene) {
    const m = creature();
    this.halo = new Parts(scene, 2, halo(), m);
    const g = shapes();
    this.enemies = Object.fromEntries((Object.keys(g) as EnemyKind[]).map((k) => [k, new Parts(scene, ROOM[k], g[k], m)])) as Record<EnemyKind, Parts>;
    this.gems = new Parts(scene, 460, gemGeometry(), glowGem());
    this.moons = new Parts(scene, 6, new Carver().crystal([[-1, 0.3, 0.3], [-0.55, 0.85, 0.85], [0.45, 0.9, 0.9], [1, 0.3, 0.3]], { sides: 7, colour: 0xb9aee8, rim: 0.12, rimColour: 0xffffff }).geometry(), m);
    this.ghosts = new Parts(scene, 3, new Carver()
      .crystal([[-2.6, 0, 0], [0, 0.6, 0.4], [1.4, 0.5, 0.35]], { colour: 0xff9fe8, glow: true, rim: 0 })
      .pair((c, s) => c.blade([s * 0.4, 0, 0.2], [s * 2.6, 0, 1.6], [0, 0, 1], 0.8, 0.1, { colour: 0xff9fe8, glow: true, rim: 0 })).geometry(), m);
  }

  update(g: Roam, time: number): void {
    const { pose } = this, c = Math.cos(g.heading), n = Math.sin(g.heading);
    /** From the ship's measure to the drawn world, which doesn't turn. */
    const at = (x: number, d: number): [number, number] => [x * c + d * n, x * n - d * c];
    for (const p of Object.values(this.enemies)) p.begin();
    this.halo.begin();
    const rings = (x: number, y: number, z: number, yaw: number): void => {
      this.halo.add(turned(pose, x, y, z, yaw, 1.2 + Math.sin(time * 0.4) * 0.08, time * 0.16), ZERO, 78, 78, 78);
      this.halo.add(turned(pose, x, y, z, yaw + 0.5, -0.45 + Math.sin(time * 0.3) * 0.1, -time * 0.22), ZERO, 54, 54, 54);
    };
    // Asleep on its tower, seen from far away.
    const home = { x: short(TOWER.x - g.x), z: -short(TOWER.s - g.s) };
    if (g.asleep) {
      const yaw = Math.atan2(home.x, -home.z);
      this.enemies.warden.add(turned(pose, home.x, TOWER.y, home.z, yaw), ZERO, SIZE.warden, SIZE.warden, SIZE.warden, 0xffffff);
      rings(home.x, TOWER.y, home.z, yaw);
    }
    for (const e of g.enemies) {
      const { x } = e, [ex, ez] = at(e.x, e.d);
      let yaw = Math.PI - x * 0.006, pitch = 0, roll = clampTo(e.vx * 0.014, 0.8);
      if (e.kind === 'warden') {
        yaw = Math.atan2(x, e.d) * 0.7;
        roll = Math.sin(time * 0.6) * 0.1;
        rings(ex, e.y, ez, g.heading + yaw);
      } else if (e.kind === 'net') {
        // Built facing up, so tip it towards you.
        yaw = 0;
        pitch = Math.PI / 2;
        roll = 0;
      } else if (e.kind === 'turret') yaw = time + e.id;
      else if (e.kind === 'rammer' && e.mode !== 'hold') roll = e.mode === 'aim' ? Math.sin(time * 60) * 0.2 : time * 16;
      else if (e.latched >= 0) {
        yaw = Math.atan2(-x, 1);
        roll = Math.sin(time * 40 + e.id) * 0.3;
      }
      if (e.thrown > 0) {
        pitch = time * 14;
        roll = time * 9;
      }
      // They grow a little as they arrive, so none pop into view.
      const size = SIZE[e.kind] * (e.elite ? 1.8 : 1) * Math.min(1, 0.3 + e.age * 1.4) * (1 + e.flash * (e.kind === 'warden' ? 0.06 : 0.5)) * (e.latched >= 0 ? 0.42 : 1);
      const colour = e.friend > 0 ? 0x9dff70 : e.frozen > 0 ? 0xbff4ff : e.burn > 0 ? 0xffb070 : e.elite ? 0xffe08a : 0xffffff;
      this.enemies[e.kind].add(turned(pose, ex, e.y, ez, g.heading + yaw, pitch, roll), ZERO, size, size, size, colour, e.flash > 0 ? (e.kind === 'warden' ? 0.1 : 1) : e.frozen > 0 ? 0.45 : 0);
    }
    for (const p of Object.values(this.enemies)) p.end();
    this.halo.end();

    this.gems.begin();
    const gem = (x: number, y: number, z: number, colour: number, size: number, seed: number): void => {
      this.gems.add(turned(pose, x, y + Math.sin(time * 4 + seed) * 0.3, z, time * 2.8 + seed), ZERO, size, size * 1.3, size, colour);
    };
    g.drops.forEach((s, i) => gem(...triple(at(s.x, s.d), s.y), s.kind === 'ore' ? 0xffc04a : s.kind === 'repair' ? 0xff7fa8 : 0x59ffb8, s.kind === 'shard' ? 1 : 1.7, i * 0.7));
    const { prizes, prizeGrid } = g.planet, p0 = Math.floor(g.x / Grid.cell), q0 = Math.floor(g.s / Grid.cell);
    for (let q = -4; q <= 4; q++) for (let p = -4; p <= 4; p++) for (const i of prizeGrid.at(p0 + p, q0 + q)) {
      if (g.taken.has(i)) continue;
      const k = prizes[i]!, x = short(k.x - g.x), z = -short(k.s - g.s), away = Math.hypot(x, z);
      // Not the ones behind you.
      if (away > 420 || x * n - z * c < -12) continue;
      // Far gems grow in gently.
      const grow = Math.min(1, (420 - away) / 60);
      gem(x, k.y, z, k.kind === 'ore' ? 0xffc04a : k.kind === 'shard' ? 0x59ffb8 : k.kind === 'echo' ? 0xff9fe8 : 0xffffff, (k.kind === 'shard' ? 1.15 : k.kind === 'ore' ? 1.7 : 3.4) * grow, i * 0.4);
    }
    this.gems.end();

    this.moons.begin();
    for (const m of g.moons) this.moons.add(turned(pose, ...triple(at(m.x, m.d), m.y), time * 5), ZERO, 0.85, 0.85, 0.85, m.hot > 0 ? 0xff9a50 : 0x8f86b8, m.hot > 0 ? 0.4 : 0);
    this.moons.end();
    this.ghosts.begin();
    for (const h of g.ghosts) this.ghosts.add(turned(pose, ...triple(at(h.x, 3), h.y), g.heading), ZERO, 1.2, 1.2, 1.2, 0x9a8a9a);
    this.ghosts.end();
  }
}

const clampTo = (v: number, most: number): number => Math.max(-most, Math.min(most, v));
const triple = ([x, z]: [number, number], y: number): Vec3 => [x, y, z];

/** One vast broken band that turns round the Warden, lit along its inner edge. */
function halo(): THREE.BufferGeometry {
  const c = new Carver();
  for (const [from, to] of [[0, 2.5], [2.75, 4.4], [4.7, 6]] as const) {
    const N = 26, along = Array.from({ length: N }, (_, i) => from + ((to - from) * i) / (N - 1));
    const place = (r: number) => ([x, y, a]: Vec3): Vec3 => [Math.cos(a) * (r + x), Math.sin(a) * (r + x), y];
    c.crystal(along.map((a) => [a, 0.028, 0.085] as const), { sides: 4, colour: 0x54406a, rim: 0.006, rimColour: 0xd98f98, place: place(1) });
    c.crystal(along.map((a) => [a, 0.006, 0.03] as const), { sides: 4, colour: 0xff5a50, glow: true, rim: 0, place: place(0.972) });
  }
  return c.geometry();
}

/** Shards and ore: faceted, bright enough to glow a little. */
function glowGem(): THREE.Material {
  const m = new THREE.MeshBasicNodeMaterial({ fog: false });
  const look: Shader = attribute('look', 'vec4');
  const tint: Shader = attribute('tint', 'vec4');
  const face = look.rgb.mul(tint.rgb) as Shader;
  m.colorNode = mix(face.mul(1.9).add(smoothstep(1.2, 1.5, look.r).mul(0.5)), tint.rgb.mul(0.16), step(0.5, look.a));
  return m;
}
