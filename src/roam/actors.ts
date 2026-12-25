import * as THREE from 'three/webgpu';
import { attribute, clamp, dot, float, mix, normalize, normalWorld, smoothstep, step, uniform, vec3 } from 'three/tsl';
import type { Shader } from '../render/look';
import { Carver, gemGeometry, newPose, Parts } from '../render/parts';
import type { Vec3 } from '../sim/track';
import { type EnemyKind, type Roam } from './roam';
import { along } from './planet';
import { bend, KEY, turned, veer } from './world';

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
  return Object.fromEntries(Object.entries({ leech: skitter, rammer: dart, spitter, brood, net: weaver, turret: crown, warden }).map(([k, c]) => [k, c.geometry()])) as Record<EnemyKind, THREE.BufferGeometry>;
}

const ROOM: Record<EnemyKind, number> = { leech: 90, rammer: 40, spitter: 40, brood: 14, net: 60, turret: 20, warden: 1 };
const SIZE: Record<EnemyKind, number> = { leech: 1.85, rammer: 2, spitter: 1.95, brood: 1.75, net: 1.5, turret: 1.3, warden: 1.45 };

/** Draws every enemy, moon, gem and ghost. */
export class Actors {
  private readonly enemies: Record<EnemyKind, Parts>;
  private readonly gems: Parts;
  private readonly moons: Parts;
  private readonly ghosts: Parts;
  private readonly pose = newPose();

  constructor(scene: THREE.Scene) {
    const m = creature();
    const g = shapes();
    this.enemies = Object.fromEntries((Object.keys(g) as EnemyKind[]).map((k) => [k, new Parts(scene, ROOM[k], g[k], m)])) as Record<EnemyKind, Parts>;
    this.gems = new Parts(scene, 460, gemGeometry(), glowGem());
    this.moons = new Parts(scene, 6, new Carver().crystal([[-1, 0.3, 0.3], [-0.55, 0.85, 0.85], [0.45, 0.9, 0.9], [1, 0.3, 0.3]], { sides: 7, colour: 0xb9aee8, rim: 0.12, rimColour: 0xffffff }).geometry(), m);
    this.ghosts = new Parts(scene, 3, new Carver()
      .crystal([[-2.6, 0, 0], [0, 0.6, 0.4], [1.4, 0.5, 0.35]], { colour: 0xff9fe8, glow: true, rim: 0 })
      .pair((c, s) => c.blade([s * 0.4, 0, 0.2], [s * 2.6, 0, 1.6], [0, 0, 1], 0.8, 0.1, { colour: 0xff9fe8, glow: true, rim: 0 })).geometry(), m);
  }

  update(g: Roam, time: number): void {
    const { pose } = this;
    for (const p of Object.values(this.enemies)) p.begin();
    for (const e of g.enemies) {
      const x = e.x - g.x, z = -e.d;
      let yaw = Math.PI - x * 0.006, pitch = 0, roll = clampTo(e.vx * 0.014, 0.8);
      if (e.kind === 'net' || e.kind === 'warden') {
        // These are built facing up, so tip them towards you.
        yaw = 0;
        pitch = Math.PI / 2;
        roll = e.kind === 'net' ? 0 : Math.sin(time * 0.6) * 0.12;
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
      const size = SIZE[e.kind] * (e.elite ? 1.8 : 1) * Math.min(1, 0.3 + e.age * 1.4) * (1 + e.flash * (e.kind === 'warden' ? 0.2 : 1.6)) * (e.latched >= 0 ? 0.42 : 1);
      const colour = e.friend > 0 ? 0x9dff70 : e.frozen > 0 ? 0xbff4ff : e.burn > 0 ? 0xffb070 : e.elite ? 0xffe08a : 0xffffff;
      this.enemies[e.kind].add(turned(pose, x + veer(z), e.y - bend(x, z), z, yaw, pitch, roll), ZERO, size, size, size, colour, e.flash > 0 ? (e.kind === 'warden' ? 0.1 : 1) : e.frozen > 0 ? 0.45 : 0);
    }
    for (const p of Object.values(this.enemies)) p.end();

    this.gems.begin();
    const gem = (wx: number, y: number, d: number, colour: number, size: number, seed: number): void => {
      const x = wx - g.x;
      this.gems.add(turned(pose, x + veer(-d), y - bend(x, -d) + Math.sin(time * 4 + seed) * 0.3, -d, time * 2.8 + seed), ZERO, size, size * 1.3, size, colour);
    };
    g.drops.forEach((s, i) => gem(s.x, s.y, s.d, s.kind === 'ore' ? 0xffc04a : s.kind === 'repair' ? 0xff7fa8 : 0x59ffb8, s.kind === 'shard' ? 1 : 1.7, i * 0.7));
    const { prizes } = g.planet, here = along(g.s);
    for (let i = firstAfter(prizes, here - 5); i < prizes.length; i++) {
      const p = prizes[i]!, d = p.s - here;
      if (d > 420) break;
      if (g.taken.has(i)) continue;
      // Far gems grow in gently.
      const grow = Math.min(1, (420 - d) / 60);
      gem(p.x, p.y, d, p.kind === 'ore' ? 0xffc04a : p.kind === 'shard' ? 0x59ffb8 : p.kind === 'echo' ? 0xff9fe8 : 0xffffff, (p.kind === 'shard' ? 1.15 : p.kind === 'ore' ? 1.7 : 3.4) * grow, p.s * 0.1);
    }
    this.gems.end();

    this.moons.begin();
    for (const m of g.moons) this.moons.add(turned(pose, m.x - g.x, m.y, -m.d, time * 5), ZERO, 0.85, 0.85, 0.85, m.hot > 0 ? 0xff9a50 : 0x8f86b8, m.hot > 0 ? 0.4 : 0);
    this.moons.end();
    this.ghosts.begin();
    for (const h of g.ghosts) this.ghosts.add(turned(pose, h.x - g.x, h.y, -3, 0), ZERO, 1.2, 1.2, 1.2, 0x9a8a9a);
    this.ghosts.end();
  }
}

const clampTo = (v: number, most: number): number => Math.max(-most, Math.min(most, v));
function firstAfter(list: readonly { s: number }[], s: number): number {
  let a = 0, b = list.length;
  while (a < b) {
    const m = (a + b) >> 1;
    if (list[m]!.s < s) a = m + 1;
    else b = m;
  }
  return a;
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
