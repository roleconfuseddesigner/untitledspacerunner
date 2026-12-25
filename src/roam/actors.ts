import * as THREE from 'three/webgpu';
import { attribute, clamp, dot, float, mix, normalize, normalWorld, smoothstep, step, uniform, vec3 } from 'three/tsl';
import type { Shader } from '../render/look';
import { Carver, gemGeometry, newPose, Parts, type Pose } from '../render/parts';
import type { Vec3 } from '../sim/track';
import { type EnemyKind, type Roam } from './roam';
import type { Planet } from './planet';
import { bend, KEY } from './world';

/** Everything that fights or can be picked up flies this far off the ground. */
export const HOVER = 4;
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
  m.colorNode = mix(own, vec3(1.5, 1.35, 1.4), clamp(tint.a, 0, 1).mul(float(0.85)));
  return m;
}

const SHELL = 0x3a2146, PLATE = 0x6b3a60, HOT = 0xff3b52, RIM = 0xffa07c;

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
  const spitter = new Carver()
    .crystal([[-1.5, 0.5, 0.5], [-0.7, 1.5, 1.2], [0.6, 1.5, 1.3], [1.5, 0.5, 0.5]], lit(SHELL, 6))
    .crystal([[-1.9, 0.35, 0.35], [-1.3, 0.75, 0.7]], hot(0xff4fa0))
    .crystal([[-0.5, 0.7, 0.3, 0, 1.15], [0.6, 0.7, 0.3, 0, 1.25]], hot(0xff4fa0))
    .pair((c, s) => c.blade([s * 1.1, 0.2, 0], [s * 2.6, 1.8, 1.4], [0, 0, 1], 0.6, 0.18, lit(PLATE)));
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
  const warden = new Carver()
    .crystal([[-4, 7.5, 7.5], [-1, 9.5, 9.5], [2.5, 7, 7], [4, 4.5, 4.5]], { ...lit(SHELL, 8), rim: 0.3, place: ([x, y, z]) => [x, z, y] })
    .crystal([[3.8, 4, 4], [6, 3.4, 3.4], [8.4, 0, 0]], { ...hot(0xff3b52), sides: 8, place: ([x, y, z]) => [x, z, y] });
  for (let i = 0; i < 8; i++) {
    const a = i * 0.785, long = i % 2 ? 15 : 20;
    const at = (r: number, y: number): Vec3 => [Math.cos(a) * r, y, Math.sin(a) * r];
    warden.blade(at(7, -1), at(long, i % 2 ? 9 : 2), [-Math.sin(a), 0, Math.cos(a)], 3, 0.8, { ...lit(PLATE), rim: 0.28 });
    warden.blade(at(7, 1.2), at(long * 0.8, i % 2 ? 8 : 3.2), [-Math.sin(a), 0, Math.cos(a)], 0.6, 0.5, hot(0xff7a3c));
  }
  return Object.fromEntries(Object.entries({ skitter, dart, spitter, brood, weaver, crown, warden }).map(([k, c]) => [k, c.geometry()])) as Record<EnemyKind, THREE.BufferGeometry>;
}

/** Turned by `yaw`, then tipped and rolled. */
export function turned(out: Pose, x: number, y: number, z: number, yaw: number, pitch = 0, roll = 0): Pose {
  const e = scratch.makeRotationFromEuler(angles.set(pitch, -yaw, roll, 'YXZ')).elements;
  out.set([e[0]!, e[1]!, e[2]!, e[4]!, e[5]!, e[6]!, e[8]!, e[9]!, e[10]!, x, y, z]);
  return out;
}
const scratch = new THREE.Matrix4();
const angles = new THREE.Euler();

const ROOM: Record<EnemyKind, number> = { skitter: 130, dart: 80, spitter: 60, brood: 30, weaver: 80, crown: 16, warden: 1 };

/** Draws every enemy, moon, gem and ghost. */
export class Actors {
  private readonly enemies: Record<EnemyKind, Parts>;
  private readonly gems: Parts;
  private readonly moons: Parts;
  private readonly ghosts: Parts;
  private readonly pose = newPose();

  constructor(scene: THREE.Scene, private readonly planet: Planet) {
    const m = creature();
    const g = shapes();
    this.enemies = Object.fromEntries((Object.keys(g) as EnemyKind[]).map((k) => [k, new Parts(scene, ROOM[k], g[k], m)])) as Record<EnemyKind, Parts>;
    this.gems = new Parts(scene, 460, gemGeometry(), glowGem());
    this.moons = new Parts(scene, 6, new Carver().crystal([[-1, 0.3, 0.3], [-0.55, 0.85, 0.85], [0.45, 0.9, 0.9], [1, 0.3, 0.3]], { sides: 7, colour: 0xb9aee8, rim: 0.12, rimColour: 0xffffff }).geometry(), m);
    this.ghosts = new Parts(scene, 3, new Carver()
      .crystal([[-2.6, 0, 0], [0, 0.6, 0.4], [1.4, 0.5, 0.35]], { colour: 0xff9fe8, glow: true, rim: 0 })
      .pair((c, s) => c.blade([s * 0.4, 0, 0.2], [s * 2.6, 0, 1.6], [0, 0, 1], 0.8, 0.1, { colour: 0xff9fe8, glow: true, rim: 0 })).geometry(), m);
  }

  /** Height of the ground here, dropped by the planet's curve. */
  lift(x: number, z: number, gx: number, gz: number): number {
    return this.planet.height(x, z) + HOVER - bend(x - gx, z - gz);
  }

  update(g: Roam, time: number): void {
    const { pose } = this;
    for (const p of Object.values(this.enemies)) p.begin();
    for (const e of g.enemies) {
      const x = e.x - g.x, z = e.z - g.z;
      if (x * x + z * z > 250 * 250) continue;
      // They climb out of the ground.
      const up = Math.min(1, e.age / 0.6);
      let y = this.lift(e.x, e.z, g.x, g.z) - (1 - up) * 9;
      let yaw = Math.atan2(e.vx, -e.vz), pitch = 0, roll = 0;
      if (e.kind === 'weaver') yaw = time * 7 + e.id;
      else if (e.kind === 'crown' || e.kind === 'warden') yaw = e.aim;
      else if (e.kind === 'dart' && e.timer < 0 && e.timer > -0.65 && e.friend <= 0) {
        yaw = e.aim + Math.PI / 2;
        roll = Math.sin(time * 60) * 0.16;
      } else if (e.kind === 'brood') pitch = Math.sin(time * 3 + e.id) * 0.08;
      else roll = Math.sin(time * 5 + e.id) * 0.16;
      if (e.thrown > 0) {
        pitch = time * 14;
        roll = time * 9;
        y += 2;
      }
      const size = (e.elite ? 1.8 : 1) * (0.6 + up * 0.4) * (e.kind === 'warden' ? 1 : 1.22) * (1 + e.flash * 1.6);
      const colour = e.friend > 0 ? 0x9dff70 : e.frozen > 0 ? 0xbff4ff : e.burn > 0 ? 0xffb070 : e.elite ? 0xffe08a : 0xffffff;
      this.enemies[e.kind].add(turned(pose, x, y, z, yaw, pitch, roll), ZERO, size, size, size, colour, e.flash > 0 ? 1 : e.frozen > 0 ? 0.45 : 0);
    }
    for (const p of Object.values(this.enemies)) p.end();

    this.gems.begin();
    const gem = (wx: number, wz: number, colour: number, size: number, seed: number): void => {
      const x = wx - g.x, z = wz - g.z;
      this.gems.add(turned(pose, x, this.lift(wx, wz, g.x, g.z) - 1.2 + Math.sin(time * 4 + seed) * 0.4, z, time * 2.4 + seed), ZERO, size, size * 1.25, size, colour);
    };
    this.planet.ore.forEach((o, i) => {
      if (!g.hasOre(i)) return;
      const x = around(o.x - g.x), z = around(o.z - g.z);
      if (x * x + z * z < 210 * 210) gem(g.x + x, g.z + z, 0xffc04a, 1.9, i);
    });
    g.drops.forEach((s, i) => gem(s.x, s.z, s.kind === 'ore' ? 0xffc04a : s.kind === 'repair' ? 0xff7fa8 : 0x59ffb8, s.kind === 'shard' ? 1.05 + Math.min(0.8, s.value * 0.2) : 1.8, i * 0.7));
    for (const c of g.chests) {
      if (c.open) continue;
      const x = around(c.x - g.x), z = around(c.z - g.z);
      if (Math.hypot(x, z) < 250) gem(g.x + x, g.z + z, c.hollow ? 0xff9fe8 : 0xffe28a, 4.2, 0);
    }
    this.gems.end();

    this.moons.begin();
    for (const m of g.moons) this.moons.add(turned(pose, m.x - g.x, this.lift(m.x, m.z, g.x, g.z) + 0.5, m.z - g.z, time * 5), ZERO, 1.7, 1.7, 1.7, m.hot > 0 ? 0xff9a50 : 0xffffff, m.hot > 0 ? 0.4 : 0);
    this.moons.end();
    this.ghosts.begin();
    for (const h of g.ghosts) this.ghosts.add(turned(pose, h.x - g.x, this.lift(h.x, h.z, g.x, g.z), h.z - g.z, h.heading), ZERO, 1.5, 1.5, 1.5, 0x9a8a9a);
    this.ghosts.end();
  }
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

const around = (v: number): number => ((((v + 2048) % 4096) + 4096) % 4096) - 2048;
