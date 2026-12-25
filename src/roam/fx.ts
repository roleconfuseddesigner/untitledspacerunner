import * as THREE from 'three/webgpu';
import { abs, attribute, atan, cameraProjectionMatrix, cameraViewMatrix, Fn, float, If, length, positionGeometry, sin, smoothstep, texture, time, varying, vec2, vec3, vec4 } from 'three/tsl';
import type { Shader } from '../render/look';
import { noiseTexture } from '../render/noise';
import type { Vec3 } from '../sim/track';
import { CARD, Fire, light, STREAK, type Light } from './fire';
import { LAIR, nearestCopy, type Planet, type Spot } from './planet';
import { HOVER } from './actors';
import { HOMING_SECONDS, KINDS, type Roam } from './roam';
import { bend } from './world';

/** Marks painted on the ground. */
const MARK = { shadow: 0, ring: 1, well: 2, scorch: 3, line: 4 } as const;
const MARKS = 420;

/** Flat marks that lie on the ground, in one draw call. */
class Ground {
  private readonly geometry = new THREE.InstancedBufferGeometry();
  private readonly mesh: THREE.Mesh;
  private readonly rows = ['place', 'glow', 'style'].map((name) => {
    const row = new THREE.InstancedBufferAttribute(new Float32Array(MARKS * 4), 4).setUsage(THREE.DynamicDrawUsage) as THREE.InstancedBufferAttribute;
    this.geometry.setAttribute(name, row);
    return row;
  });
  private count = 0;

  constructor(scene: THREE.Scene) {
    this.geometry.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, -1, 1, 0, -1, 1, 0, 1, -1, 0, 1], 3));
    this.geometry.setIndex([0, 2, 1, 0, 3, 2]);
    const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide });
    m.blending = THREE.CustomBlending;
    m.blendSrc = THREE.OneFactor;
    m.blendDst = THREE.OneMinusSrcAlphaFactor;
    const place: Shader = attribute('place', 'vec4');
    const style: Shader = varying(attribute('style', 'vec4'));
    const tint: Shader = varying(attribute('glow', 'vec4'));
    const p: Shader = positionGeometry.xz;
    const own: Shader = attribute('style', 'vec4');
    m.vertexNode = Fn(() => {
      const c = own.z.cos() as Shader, s = own.z.sin() as Shader;
      const q = vec2(p.x.mul(own.w), p.y) as Shader;
      const flat = vec2(q.x.mul(c).sub(q.y.mul(s)), q.x.mul(s).add(q.y.mul(c))).mul(place.w) as Shader;
      const seen = cameraViewMatrix.mul(vec4(place.x.add(flat.x), place.y, place.z.add(flat.y), 1)) as Shader;
      // Drawn as if a little nearer, so uneven ground never cuts into it.
      return cameraProjectionMatrix.mul(vec4(seen.xyz.mul(float(1).sub(float(7).div(length(seen.xyz)))), 1));
    })();
    const at: Shader = varying(p);
    m.colorNode = Fn(() => {
      const r = length(at) as Shader;
      const angle = atan(at.y, at.x) as Shader;
      const grain: Shader = texture(noiseTexture(), at.mul(0.2).add(style.y));
      const out: Shader = vec4(0, 0, 0, 0).toVar();
      If(style.x.lessThan(0.5), () => {
        out.assign(vec4(vec3(0.03, 0.01, 0.07).mul(tint.a) as Shader, smoothstep(1, 0.75, r).mul(tint.a)));
      }).ElseIf(style.x.lessThan(1.5), () => {
        const edge = smoothstep(0.92, 0.94, r).mul(smoothstep(1, 0.96, r)) as Shader;
        const fill = smoothstep(1, 0.98, r).mul(0.16) as Shader;
        const a = edge.add(fill).mul(tint.a);
        out.assign(vec4(tint.rgb.mul(a), a.mul(0.5)));
      }).ElseIf(style.x.lessThan(2.5), () => {
        // A dark throat with light spiralling into it.
        const swirl = sin(angle.mul(3).add(r.mul(13)).add(time.mul(9))).mul(0.5).add(0.5) as Shader;
        const arm = smoothstep(0.62, 0.8, swirl.mul(grain.r.add(0.65))).mul(smoothstep(1, 0.55, r)).mul(smoothstep(0.12, 0.3, r)) as Shader;
        const rim = smoothstep(0.05, 0, abs(r.sub(0.16))) as Shader;
        const dark = smoothstep(1, 0.1, r).mul(0.62) as Shader;
        out.assign(vec4(tint.rgb.mul(arm.mul(0.13).add(rim.mul(0.3))).mul(tint.a), dark.mul(tint.a)));
      }).ElseIf(style.x.lessThan(3.5), () => {
        const lick = smoothstep(0.95, 0.5, r.add(grain.r.sub(0.5).mul(0.7))) as Shader;
        out.assign(vec4(tint.rgb.mul(lick.mul(grain.b.add(0.4))).mul(tint.a), lick.mul(0.55).mul(tint.a)));
      }).Else(() => {
        const a = smoothstep(1, 0.7, abs(at.x)).mul(tint.a) as Shader;
        out.assign(vec4(tint.rgb.mul(a), a.mul(0.6)));
      });
      return out;
    })();
    this.mesh = new THREE.Mesh(this.geometry, m);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 0;
    scene.add(this.mesh);
  }

  begin(): void { this.count = 0; }

  put(kind: number, at: Vec3, size: number, c: Light, power: number, seed = 0, turn = 0, narrow = 1): void {
    if (this.count >= MARKS) return;
    const i = this.count++ * 4;
    const [a, b, d] = this.rows.map((r) => r.array as Float32Array) as [Float32Array, Float32Array, Float32Array];
    a.set([at[0], at[1], at[2], size], i);
    b.set([c[0], c[1], c[2], power], i);
    d.set([kind, seed, turn, narrow], i);
  }

  end(): void {
    this.geometry.instanceCount = this.count;
    for (const r of this.rows) r.needsUpdate = true;
  }
}

/** One thing that flies apart, burns out or fades. World metres. */
interface Bit {
  kind: 'fire' | 'smoke' | 'glow' | 'star' | 'ring' | 'spark' | 'bolt';
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  age: number; life: number; from: number; to: number; colour: Light; power: number; seed: number; drag: number;
}

const C = {
  white: light(0xfff2e0, 3), fire: [1, 1, 1] as Light, orange: light(0xff7a30, 3), gold: light(0xffc04a, 3), green: light(0x59ffb8, 2.4), pink: light(0xff6fd0, 3),
  violet: light(0x8a6bff, 3), ice: light(0xaef0ff, 3), blue: light(0x6fc8ff, 4), red: light(0xff2a48, 3.4), cream: light(0xffe6b0, 2.6),
};
const MAX_BITS = 420;

/** All the light, fire and marks. Watches the rules and never changes them. */
export class Fx {
  shake = 0;
  flash = 0;
  private readonly fire: Fire;
  private readonly ground: Ground;
  private bits: Bit[] = [];
  private seed = 0;

  constructor(scene: THREE.Scene, private readonly planet: Planet) {
    this.ground = new Ground(scene);
    this.fire = new Fire(scene);
  }

  reset(): void { this.bits.length = 0; }

  private any(): number { return (this.seed = (this.seed * 16807 + 11) % 2147483647) / 2147483647; }

  private bit(kind: Bit['kind'], at: Vec3, life: number, from: number, to: number, colour: Light, power = 1, v: Vec3 = [0, 0, 0], drag = 2): void {
    if (this.bits.length >= MAX_BITS) return;
    this.bits.push({ kind, x: at[0], y: at[1], z: at[2], vx: v[0], vy: v[1], vz: v[2], age: 0, life, from, to, colour, power, seed: this.any() * 10, drag });
  }

  private spray(at: Vec3, n: number, speed: number, colour: Light, size = 0.3, life = 0.45): void {
    for (let i = 0; i < n; i++) {
      const a = this.any() * 6.283, up = this.any() * 0.8, s = speed * (0.45 + this.any() * 0.75);
      this.bit('spark', at, life * (0.6 + this.any() * 0.7), size, 0.02, colour, 1, [Math.cos(a) * s, up * s, Math.sin(a) * s], 3.2);
    }
  }

  private explode(at: Vec3, size: number, colour: Light = C.orange): void {
    const busy = this.bits.length > 260;
    for (let i = 0; i < (busy ? 1 : 3); i++) {
      const a = this.any() * 6.283, s = size * 2.2;
      this.bit('fire', at, 0.42 + size * 0.035 + this.any() * 0.15, size * 0.8, size * 1.75, C.fire, 1, [Math.cos(a) * s, size * 1.4, Math.sin(a) * s], 3);
    }
    if (!busy) this.bit('smoke', at, 0.9 + size * 0.05, size * 0.9, size * 2, [0.9, 0.8, 1], 0.4, [0, 4, 0]);
    this.bit('glow', at, 0.24, size * 3, size * 3.8, colour, 0.3);
    this.bit('star', at, 0.13, size * 3, size * 3.8, C.white, 0.9);
    this.spray(at, busy ? 3 : 5 + Math.floor(size * 1.5), 30 + size * 7, colour, 0.22 + size * 0.03);
  }

  /** Turns news from the rules into light. */
  private hear(g: Roam): void {
    for (const e of g.effects) {
      const y = this.planet.height(e.x, e.z) + HOVER;
      const at: Vec3 = [e.x, y, e.z];
      const close = Math.max(0, 1 - Math.hypot(e.x - g.x, e.z - g.z) / 90);
      switch (e.kind) {
        case 'boom':
          this.explode(at, 1.4 + e.size * 0.95);
          if (e.size > 3) {
            this.bit('ring', at, 0.5, 2, e.size * 5, C.orange, 0.8);
            this.shake = Math.max(this.shake, close * Math.min(1, e.size * 0.12));
            if (e.size > 9) this.flash = 1;
          }
          break;
        case 'burst':
          // Big enough to feel, small enough to see past.
          this.explode(at, Math.min(6, 1.5 + e.size * 0.22), C.gold);
          this.bit('ring', at, 0.36, e.size * 0.3, e.size * 1.2, C.gold, 0.9);
          this.shake = Math.max(this.shake, close * 0.3);
          break;
        case 'meteor':
          this.explode(at, 5, C.red);
          this.bit('ring', at, 0.45, 4, 19, C.orange, 1.1);
          this.spray(at, 10, 60, C.gold, 0.5, 0.6);
          this.shake = Math.max(this.shake, close * 0.55);
          break;
        case 'spark': this.bit('star', at, 0.09, 1.7 * e.size + 1, 2.4, C.cream, 0.8); this.spray(at, 2, 34, C.cream, 0.18, 0.25); break;
        case 'gun': this.bit('glow', at, 0.06, 2.6, 1.6, C.cream, 0.45); break;
        case 'hurt':
          this.explode(at, 3.4, C.red);
          this.bit('ring', at, 0.4, 3, 20, C.red, 1);
          this.shake = 1;
          break;
        case 'collect': this.bit('glow', at, 0.18, 1.6, 3.4, C.green, 0.5); break;
        case 'ore': this.bit('star', at, 0.24, 3, 5, C.gold, 0.9); this.spray(at, 5, 26, C.gold, 0.24, 0.4); break;
        case 'arc':
          if (e.to) {
            const b = this.bits.length;
            this.bit('bolt', at, 0.2, 0.55, 0.1, C.blue, 1, [e.to.x, this.planet.height(e.to.x, e.to.z) + HOVER, e.to.z]);
            if (this.bits.length > b) this.bit('star', [e.to.x, y, e.to.z], 0.14, 3, 3.6, C.blue, 0.8);
          }
          break;
        case 'roll': this.bit('ring', at, 0.3, 2, 9, C.red, 0.7); this.spray(at, 6, 30, C.red, 0.26, 0.35); break;
        case 'steal': this.bit('star', at, 0.2, 3.4, 4.6, C.pink, 1); break;
        case 'level':
        case 'rise':
        case 'shatter': {
          const c = e.kind === 'shatter' ? C.ice : C.green;
          this.bit('ring', at, 0.5, 2, e.kind === 'level' ? 26 : 9, c, 0.9);
          this.bit('star', at, 0.25, 5, 7, c, 0.9);
          this.spray(at, 10, 45, c, 0.35, 0.5);
          break;
        }
        case 'spit': this.bit('glow', at, 0.14, 2.6, 3.6, C.red, 0.5); break;
        case 'chest':
        case 'home':
        case 'wake':
          this.flash = Math.max(this.flash, e.kind === 'home' ? 0.15 : 0.45);
          this.shake = Math.max(this.shake, 0.6);
          this.bit('ring', at, 0.9, 4, 60, e.kind === 'wake' ? C.red : C.gold, 1.2);
          this.spray(at, 24, 60, e.kind === 'wake' ? C.red : C.gold, 0.5, 0.9);
      }
    }
    g.effects.length = 0;
  }

  update(g: Roam, now: number, dt: number): void {
    const { fire, ground } = this;
    this.shake = Math.max(0, this.shake - dt * 2.6);
    this.flash = Math.max(0, this.flash - dt * 3.5);
    this.hear(g);
    fire.begin();
    ground.begin();
    const near = (x: number, z: number, far = 210): boolean => Math.abs(x - g.x) < far && Math.abs(z - g.z) < far;
    const on = (x: number, z: number, up: number): Vec3 => [x - g.x, this.planet.height(x, z) + up - bend(x - g.x, z - g.z), z - g.z];

    // Shadows say exactly where everything stands.
    ground.put(MARK.shadow, on(g.x, g.z, 0.3), 3.4, C.white, 0.5);
    // A thin ring, so you never lose yourself in the light show.
    if (g.phase !== 'dead') ground.put(MARK.ring, on(g.x, g.z, 0.5), 5.4, C.cream, 0.3);
    for (const e of g.enemies) {
      if (!near(e.x, e.z, 150)) continue;
      ground.put(MARK.shadow, on(e.x, e.z, 0.3), KINDS[e.kind].r * (e.elite ? 2 : 1.3), C.white, 0.42);
      // A dart shows its line before it charges.
      if (e.kind === 'dart' && e.friend <= 0 && e.timer < 0 && e.timer > -0.65) {
        const long = 34;
        ground.put(MARK.line, on(e.x + Math.cos(e.aim) * long, e.z + Math.sin(e.aim) * long, 1), long, C.red, 0.06 + 0.22 * (-e.timer / 0.65), 0, e.aim - Math.PI / 2, 0.02);
      }
      if (e.burn > 0 && this.any() < dt * 14) this.bit('fire', [e.x, this.planet.height(e.x, e.z) + HOVER + 1, e.z], 0.4, 1.3, 0.8, C.fire, 1, [0, 9, 0]);
      if (e.elite) fire.card(CARD.glow, on(e.x, e.z, HOVER), 9, C.gold, 0.22);
    }
    for (const w of g.wells) {
      const k = Math.min(1, w.life * 2, (3 - w.life) * 5);
      ground.put(MARK.well, on(w.x, w.z, 0.6), w.r * k, C.violet, 1, w.x % 1);
    }
    for (const m of g.meteors) {
      const at = on(m.x, m.z, 0.8), k = Math.max(0, m.in) / 0.75;
      ground.put(MARK.ring, at, 15, C.orange, 0.55);
      const p: Vec3 = [at[0] + k * 34, at[1] + k * 120, at[2] - k * 26];
      fire.streak(STREAK.hot, [p[0] + 12, p[1] + 42, p[2] - 9], p, 0.6, 3, C.orange, 1);
      fire.card(CARD.fire, p, 5, C.fire, 1, 0.1, m.x, now * 3);
    }
    let flames = 0;
    for (let i = g.fires.length - 1; i >= 0; i--) {
      const f = g.fires[i]!;
      if (!near(f.x, f.z, 130)) continue;
      const k = Math.min(1, f.life / 0.7, (f.full - f.life) * 9);
      ground.put(MARK.scorch, on(f.x, f.z, 0.5), f.r * 1.3, C.orange, k * 0.22, f.x % 1);
      if (++flames > 85) continue;
      const beat = (now * 1.7 + f.x) % 1;
      fire.card(CARD.fire, on(f.x, f.z, 1.6 + beat * 2), f.r * (0.85 - beat * 0.2), [0.8, 0.7, 0.7], k, 0.36 + beat * 0.45, f.z, f.x);
    }

    // Enemy shots: always the same red comet with a white heart.
    for (const b of g.bullets) {
      if (!near(b.x, b.z, 170)) continue;
      const at = on(b.x, b.z, HOVER), v = Math.hypot(b.vx, b.vz);
      const back: Vec3 = [at[0] - (b.vx / v) * 3.4, at[1], at[2] - (b.vz / v) * 3.4];
      fire.streak(STREAK.comet, back, at, 0.9, 1.9, C.red, 1, b.vx);
    }
    // Yours are thin and pale, or in the colour of the part that made them.
    for (const s of g.shots) {
      if (!near(s.x, s.z, 170)) continue;
      const at = on(s.x, s.z, HOVER), v = Math.hypot(s.vx, s.vz) || 1, long = s.kind === 'gun' ? 7 : 4.5;
      const colour = s.kind === 'heart' ? C.green : s.kind === 'splinter' ? C.ice : s.kind === 'stolen' ? C.pink : g.build.frost > 0 ? C.ice : C.cream;
      fire.streak(STREAK.hot, [at[0] - (s.vx / v) * long, at[1], at[2] - (s.vz / v) * long], at, 0.12, s.kind === 'gun' ? 0.62 : 0.8, colour, s.kind === 'gun' ? 0.8 : 0.42);
    }
    for (const m of g.moons) if (m.hot > 0) fire.card(CARD.fire, on(m.x, m.z, HOVER + 0.5), 3, C.fire, 1, 0.2, m.x);
    if (g.build.thief > 0 && g.rolling > 0) fire.card(CARD.ring, on(g.x, g.z, HOVER), 7 + g.build.thief * 5, C.pink, 0.7, 0.3);

    this.beacons(g, on, now);
    this.play(g, dt);
    fire.end();
    ground.end();
  }

  /** Tall lights mark places worth the trip. */
  private beacons(g: Roam, on: (x: number, z: number, up: number) => Vec3, now: number): void {
    const beam = (p: Spot, colour: Light, wide: number, tall = 130): void => {
      const c = nearestCopy(p, g);
      const d = Math.hypot(c.x - g.x, c.z - g.z);
      if (d > 285) return;
      const at = on(c.x, c.z, 0), power = 0.5 * Math.min(1, (285 - d) / 60) * (0.85 + 0.15 * Math.sin(now * 3));
      this.fire.streak(STREAK.hot, [at[0], at[1] + tall, at[2]], at, wide * 0.4, wide, colour, power);
      this.fire.card(CARD.glow, [at[0], at[1] + 5, at[2]], wide * 6, colour, power * 0.5);
    };
    beam({ x: 0, z: 0 }, C.gold, 1.6);
    for (const c of g.chests) if (!c.open) beam(c, c.hollow ? C.pink : C.gold, 1.2, 100);
    if (!g.wardenDown) beam(LAIR, C.red, 2.6, 200);
    if (g.homing > 0) {
      const k = 1 - g.homing / HOMING_SECONDS, at = on(g.x, g.z, 0);
      this.fire.streak(STREAK.hot, [at[0], at[1] + 220, at[2]], at, 0.5 + k * 2, 1 + k * 4, C.gold, 0.3 + k * 0.6);
      this.ground.put(MARK.ring, on(g.x, g.z, 0.8), 24 * (1.05 - k), C.gold, 0.9);
    }
  }

  private play(g: Roam, dt: number): void {
    this.bits = this.bits.filter((b) => (b.age += dt) < b.life);
    for (const b of this.bits) {
      const t = b.age / b.life, size = b.from + (b.to - b.from) * (1 - (1 - t) ** 2);
      const at: Vec3 = [b.x - g.x, b.y - bend(b.x - g.x, b.z - g.z), b.z - g.z];
      if (b.kind === 'bolt') {
        // Lightning redraws itself every frame, so it crackles.
        const end: Vec3 = [b.vx - g.x, b.vy - bend(b.vx - g.x, b.vz - g.z), b.vz - g.z];
        let from = at;
        for (let i = 1; i <= 4; i++) {
          const k = i / 4, wild = i < 4 ? 3.4 : 0;
          const to = at.map((v, n) => v + (end[n]! - v) * k + (this.any() - 0.5) * wild) as Vec3;
          this.fire.streak(STREAK.hot, from, to, size + 0.15, size + 0.2, b.colour, 1 - t);
          from = to;
        }
        continue;
      }
      const slow = Math.exp(-b.drag * dt);
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.z += b.vz * dt;
      b.vx *= slow;
      b.vy = b.vy * slow - (b.kind === 'spark' ? 34 * dt : 0);
      b.vz *= slow;
      if (b.kind === 'spark') this.fire.streak(STREAK.hot, [at[0] - b.vx * 0.045, at[1] - b.vy * 0.045, at[2] - b.vz * 0.045], at, 0.05, size + 0.12, b.colour, 1 - t);
      else if (b.kind === 'fire') this.fire.card(CARD.fire, at, size, b.colour, b.power, t, b.seed, b.seed);
      else if (b.kind === 'smoke') this.fire.card(CARD.smoke, at, size, b.colour, b.power, t, b.seed, b.seed);
      else if (b.kind === 'ring') this.fire.card(CARD.ring, at, size, b.colour, b.power * (1 - t), t, b.seed);
      else this.fire.card(b.kind === 'glow' ? CARD.glow : CARD.star, at, size, b.colour, b.power * (1 - t), 0, b.seed, b.kind === 'star' ? b.seed : 0);
    }
  }
}
