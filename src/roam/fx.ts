import * as THREE from 'three/webgpu';
import { attribute, cameraProjectionMatrix, cameraViewMatrix, Fn, float, If, length, positionGeometry, smoothstep, texture, varying, vec2, vec3, vec4 } from 'three/tsl';
import type { Shader } from '../render/look';
import { noiseTexture } from '../render/noise';
import type { Vec3 } from '../sim/track';
import { CARD, Fire, light, STREAK, type Light } from './fire';
import { Grid, RING, short, TOWER, type Planet } from './planet';
import type { Roam } from './roam';
import { FAR } from './world';

/** Marks painted on the ground. */
const MARK = { shadow: 0, ring: 1 } as const;
const MARKS = 120;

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
      const grain: Shader = texture(noiseTexture(), at.mul(0.2).add(style.y));
      const out: Shader = vec4(0, 0, 0, 0).toVar();
      If(style.x.lessThan(0.5), () => {
        out.assign(vec4(vec3(0.03, 0.01, 0.07).mul(tint.a) as Shader, smoothstep(1, 0.75, r).mul(tint.a)));
      }).Else(() => {
        const edge = smoothstep(0.9, 0.93, r).mul(smoothstep(1, 0.96, r)) as Shader;
        const a = edge.add(smoothstep(1, 0.98, r).mul(grain.r).mul(0.3)).mul(tint.a) as Shader;
        out.assign(vec4(tint.rgb.mul(a), a.mul(0.5)));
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

/** One thing that flies apart, burns out or fades. */
interface Bit {
  kind: 'fire' | 'smoke' | 'glow' | 'star' | 'ring' | 'spark' | 'bolt';
  /** Sideways and height from the ship, and z metres behind it, all turning with it. */
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  age: number; life: number; from: number; to: number; colour: Light; power: number; seed: number; drag: number;
  /** How much of your speed it keeps. At 1 it flies along with you. */
  carry: number;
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
  /** The black and white frame of a truly big hit. */
  ink = 0;
  private readonly fire: Fire;
  private readonly ground: Ground;
  private bits: Bit[] = [];
  private seed = 0;
  private heading = 0;
  private lines: { a: number; r: number; z: number }[] = [];

  constructor(scene: THREE.Scene, private readonly planet: Planet) {
    this.ground = new Ground(scene);
    this.fire = new Fire(scene);
    for (let i = 0; i < 34; i++) this.lines.push({ a: this.any() * 6.283, r: 9 + this.any() * 26, z: -this.any() * 240 });
  }

  reset(): void {
    this.bits.length = 0;
    this.heading = NaN;
    this.ink = this.flash = this.shake = 0;
  }

  private any(): number { return (this.seed = (this.seed * 16807 + 11) % 2147483647) / 2147483647; }

  private bit(kind: Bit['kind'], at: Vec3, life: number, from: number, to: number, colour: Light, power = 1, v: Vec3 = [0, 0, 0], drag = 2, carry = 0.72): void {
    if (this.bits.length >= MAX_BITS) return;
    this.bits.push({ kind, x: at[0], y: at[1], z: at[2], vx: v[0], vy: v[1], vz: v[2], age: 0, life, from, to, colour, power, seed: this.any() * 10, drag, carry });
  }

  private spray(at: Vec3, n: number, speed: number, colour: Light, size = 0.3, life = 0.45, carry = 0.72): void {
    for (let i = 0; i < n; i++) {
      const a = this.any() * 6.283, up = this.any() * 2 - 1, flat = Math.sqrt(1 - up * up), s = speed * (0.45 + this.any() * 0.75);
      this.bit('spark', at, life * (0.6 + this.any() * 0.7), size, 0.02, colour, 1, [Math.cos(a) * flat * s, up * s, Math.sin(a) * flat * s], 3.2, carry);
    }
  }

  private explode(at: Vec3, size: number, colour: Light = C.orange): void {
    const busy = this.bits.length > 260;
    for (let i = 0; i < (busy ? 1 : 3); i++) {
      const a = this.any() * 6.283, s = size * 2.4;
      this.bit('fire', at, 0.42 + size * 0.035 + this.any() * 0.15, size * 0.8, size * 1.75, C.fire, 1, [Math.cos(a) * s, Math.sin(a) * s, 0], 3);
    }
    if (!busy) this.bit('smoke', at, 0.8 + size * 0.05, size * 0.9, size * 2, [0.9, 0.8, 1], 0.4, [0, 4, 0]);
    this.bit('glow', at, 0.24, size * 3, size * 3.8, colour, 0.34);
    this.bit('star', at, 0.13, size * 3.2, size * 4, C.white, 0.9);
    this.spray(at, busy ? 3 : 5 + Math.floor(size * 1.5), 34 + size * 8, colour, 0.22 + size * 0.03);
  }

  /** Turns news from the rules into light. */
  private hear(g: Roam): void {
    for (const e of g.effects) {
      const at: Vec3 = [e.x, e.y, -e.d];
      const close = Math.max(0, 1 - Math.hypot(e.x, e.y - g.y, e.d) / 110);
      const jolt = (by: number): void => { this.shake = Math.max(this.shake, by); };
      switch (e.kind) {
        case 'boom':
          this.explode(at, 1.5 + e.size * 1.05);
          jolt(close * Math.min(0.6, e.size * 0.12));
          if (e.size > 3) this.bit('ring', at, 0.5, 2, e.size * 5, C.orange, 0.8);
          if (e.size > 9) {
            this.flash = this.ink = 1;
            for (let i = 0; i < 6; i++) this.explode([e.x + (this.any() - 0.5) * 34, e.y + (this.any() - 0.5) * 30, -e.d], 9, C.gold);
            jolt(1);
          }
          break;
        case 'burst':
          this.explode(at, Math.min(6, 1.5 + e.size * 0.24), C.gold);
          this.bit('ring', at, 0.36, e.size * 0.3, e.size * 1.2, C.gold, 0.9);
          jolt(close * 0.35);
          break;
        case 'meteor':
          this.explode(at, 6, C.red);
          this.bit('ring', at, 0.45, 4, 21, C.orange, 1.1);
          this.spray(at, 12, 70, C.gold, 0.5, 0.6);
          jolt(0.25 + close * 0.4);
          break;
        case 'spark': this.bit('star', at, 0.09, 1.7 * e.size + 1.4, 3, C.cream, 0.8, [0, 0, 0], 2, 1); this.spray(at, 2, 40, C.cream, 0.18, 0.25); break;
        case 'gun': this.bit('glow', [e.x, e.y, -4], 0.05, 1.7, 1, C.cream, 0.4, [0, 0, 0], 2, 1); break;
        case 'hurt':
          this.explode(at, 3, C.red);
          this.bit('ring', at, 0.4, 3, 22, C.red, 1, [0, 0, 0], 2, 1);
          this.ink = Math.max(this.ink, 0.8);
          jolt(1);
          break;
        case 'skim':
          // Sparks torn off the rock.
          this.spray(at, 2 + Math.floor(e.size * 4), 30, e.size > 0.6 ? C.gold : C.orange, 0.16 + e.size * 0.12, 0.35, 0.35);
          if (e.size > 0.55) this.bit('glow', at, 0.08, 3.5 * e.size, 2, C.orange, 0.5);
          jolt(e.size * 0.16);
          break;
        case 'smash':
          this.explode(at, 4.5, C.gold);
          this.spray(at, 26, 90, C.white, 0.42, 0.6, 0.9);
          this.bit('ring', at, 0.3, 4, 26, C.white, 1, [0, 0, 0], 2, 1);
          this.ink = Math.max(this.ink, 0.65);
          jolt(0.75);
          break;
        case 'ram': this.explode(at, 3.5, C.gold); this.bit('ring', at, 0.25, 3, 16, C.gold, 1, [0, 0, 0], 2, 1); jolt(0.4); break;
        case 'drive':
          this.flash = 0.8;
          this.ink = 0.7;
          for (let i = 0; i < 3; i++) this.bit('ring', at, 0.35 + i * 0.16, 2, 26 + i * 16, i === 1 ? C.white : C.gold, 1.2, [0, 0, 0], 2, 1);
          this.spray(at, 26, 80, C.gold, 0.4, 0.6, 1);
          jolt(0.8);
          break;
        case 'latch': this.bit('star', at, 0.18, 4, 6, C.red, 1, [0, 0, 0], 2, 1); this.spray(at, 6, 30, C.red, 0.2, 0.3, 1); jolt(0.35); break;
        case 'shake': this.bit('star', at, 0.16, 3, 5, C.gold, 1, [0, 0, 0], 2, 1); this.spray(at, 7, 60, C.gold, 0.26, 0.4, 1); break;
        case 'charge': this.bit('star', at, 0.3, 9, 12, C.red, 1, [0, 0, 0], 2, 1); break;
        case 'close': this.bit('star', at, 0.16, 5, 8, C.ice, 0.9, [0, 0, 0], 2, 0.8); break;
        case 'collect': this.bit('glow', at, 0.16, 1.4, 3, e.size > 2 ? C.gold : C.green, 0.45, [0, 0, 0], 2, 1); break;
        case 'ore': this.bit('star', at, 0.24, 3, 5, C.gold, 0.9, [0, 0, 0], 2, 1); this.spray(at, 5, 26, C.gold, 0.24, 0.4, 1); break;
        case 'arc':
          if (e.to) {
            const b = this.bits.length;
            this.bit('bolt', at, 0.2, 0.6, 0.1, C.blue, 1, [e.to.x, e.to.y, -e.to.d], 0, 1);
            if (this.bits.length > b) this.bit('star', [e.to.x, e.to.y, -e.to.d], 0.14, 4, 5, C.blue, 0.8, [0, 0, 0], 2, 1);
          }
          break;
        case 'roll': this.bit('ring', at, 0.25, 1.5, 8, C.red, 0.7, [0, 0, 0], 2, 0.9); this.spray(at, 8, 34, C.red, 0.22, 0.35, 0.9); break;
        case 'steal': this.bit('star', at, 0.2, 3.4, 4.6, C.pink, 1, [0, 0, 0], 2, 1); break;
        case 'level':
        case 'rise':
        case 'shatter': {
          const c = e.kind === 'shatter' ? C.ice : C.green;
          this.bit('ring', at, 0.5, 2, e.kind === 'level' ? 24 : 9, c, 0.9, [0, 0, 0], 2, 0.95);
          this.spray(at, 10, 45, c, 0.35, 0.5);
          break;
        }
        case 'spit': this.bit('glow', at, 0.14, 4, 5.5, C.red, 0.5, [0, 0, 0], 2, 1); break;
        case 'topple': this.explode(at, 5, C.orange); this.bit('smoke', at, 1.6, 7, 17, [0.9, 0.8, 1], 0.7, [0, 8, 0], 2, 0); jolt(0.3); break;
        case 'worm': for (let i = 0; i < 4; i++) this.bit('smoke', [e.x + (i - 1.5) * 5, 2, -e.d], 1.3, 5, 13, [1.3, 1.1, 1.3], 0.75, [0, 22, 0], 1.5, 0); this.spray(at, 16, 70, C.ice, 0.5, 0.9, 0); jolt(0.35); break;
        case 'ray': this.flash = Math.max(this.flash, 0.2); jolt(0.5); break;
        case 'core':
        case 'wake':
        case 'lap': {
          const c = e.kind === 'wake' ? C.red : C.gold;
          this.flash = Math.max(this.flash, 0.5);
          this.bit('ring', at, 0.9, 4, 70, c, 1.2, [0, 0, 0], 2, 1);
          this.spray(at, 24, 60, c, 0.5, 0.9, 1);
          jolt(0.6);
        }
      }
    }
    g.effects.length = 0;
  }

  update(g: Roam, now: number, dt: number): void {
    const { fire, ground } = this;
    this.shake = Math.max(0, this.shake - dt * 2.6);
    this.flash = Math.max(0, this.flash - dt * 3.5);
    this.ink = Math.max(0, this.ink - dt * 6);
    this.hear(g);
    fire.begin();
    ground.begin();
    const c = Math.cos(g.heading), n = Math.sin(g.heading);
    /** From the ship's measure to the drawn world, which doesn't turn. */
    const on = (x: number, y: number, d: number): Vec3 => [x * c + d * n, y, x * n - d * c];
    this.follow(g, dt);
    const under = this.planet.floor(g.x, g.y, g.s);

    // Shadows say how high you are.
    const high = g.y - under;
    ground.put(MARK.shadow, on(0, under + 0.4, 0), 2.6 + high * 0.05, C.white, Math.max(0.2, 0.65 - high * 0.008));
    if (high < 9 && under <= 0.01 && dt > 0) {
      // Skimming the water throws up two walls of spray.
      for (const side of [-1, 1]) this.bit('smoke', [side * 2, 0.6, 3], 0.4, 1, 3.4, [1.7, 1.6, 1.8], 0.4, [side * 13, 12, 0], 2, 0);
    }
    for (const e of g.enemies) {
      if (e.elite) fire.card(CARD.glow, on(e.x, e.y, e.d), 9, C.gold, 0.25);
      if (e.kind === 'warden') {
        const at = on(e.x, e.y, e.d);
        this.eye(at, now);
      }
      // A charge shows its line, and the spot it is coming for.
      if (e.kind === 'rammer' && e.mode === 'aim' && e.friend <= 0) {
        const k = Math.max(0, e.timer / 0.62), to = on(e.aim.x, e.aim.y, 3);
        fire.streak(STREAK.hot, on(e.x, e.y, e.d), to, 0.3, 0.12, C.red, 0.55 - k * 0.3);
        fire.card(CARD.ring, to, 3 + k * 9, C.red, 1.1, 0.8);
      }
      if (e.kind === 'rammer' && e.mode === 'charge') fire.streak(STREAK.hot, on(e.x - e.vx * 0.12, e.y - e.vy * 0.12, e.d - e.vd * 0.12), on(e.x, e.y, e.d), 0.3, 2, C.red, 0.9);
      if (e.kind === 'leech' && e.latched < 0 && e.thrown <= 0) fire.streak(STREAK.hot, on(e.x - e.vx * 0.05, e.y - e.vy * 0.05, e.d + 5), on(e.x, e.y, e.d), 0.1, 0.8, C.red, 0.6);
      if (e.burn > 0 && this.any() < dt * 14) this.bit('fire', [e.x, e.y + 1, -e.d], 0.4, 1.5, 0.9, C.fire, 1, [0, 9, 14], 2, 1);
    }
    for (const w of g.wells) {
      const k = Math.min(1, w.life * 2, (2.45 - w.life) * 5), at = on(w.x, w.y, w.d);
      fire.card(CARD.smoke, at, 6 * k, [0.12, 0.05, 0.3], 0.9, 0, 2, now * 5);
      fire.card(CARD.ring, at, 7.4 * k, C.white, 0.9, 0.6, 3, now * 6);
      fire.card(CARD.glow, at, w.r * 0.8 * k, C.violet, 0.34);
      for (let i = 0; i < 9; i++) {
        const a = i * 0.698 + now * 5, q = 1 - ((now * 1.6 + i * 0.37) % 1), r = 5 + q * w.r * 0.8;
        const p = (b: number, l: number): Vec3 => [at[0] + Math.cos(b) * l * k, at[1] + Math.sin(b) * l * k, at[2]];
        fire.streak(STREAK.hot, p(a - 0.5, r + 3), p(a, r), 0.1, 0.45, C.violet, 1 - q * 0.6);
      }
    }
    for (const m of g.meteors) {
      const at = on(m.x, m.y, m.d), k = Math.max(0, m.in) / 0.5;
      const p: Vec3 = [at[0] + k * 30, at[1] + k * 85, at[2] - k * 26];
      fire.streak(STREAK.hot, [p[0] + 14, p[1] + 42, p[2] - 12], p, 0.6, 3.4, C.orange, 1);
      fire.card(CARD.fire, p, 5.5, C.fire, 1, 0.1, m.x, now * 3);
    }
    for (const r of g.rays) this.ray(g, r, on);
    // Where a worm will come up, and where it will land.
    for (const w of g.worms) if (w.t < 0.25) ground.put(MARK.ring, [w.from.x - g.x, 0.4, g.s - w.from.s], 9 + 4 * Math.sin(now * 12), C.red, 0.8);

    // Enemy shots: always the same red comet with a white heart.
    for (const b of g.bullets) {
      const at = on(b.x, b.y, b.d), v = Math.hypot(b.vx, b.vy, b.vd) || 1, long = 5;
      const back = on(b.x - (b.vx / v) * long, b.y - (b.vy / v) * long, b.d - (b.vd / v) * long);
      fire.streak(STREAK.comet, back, at, 0.8, 1.55, C.red, 1, b.vx);
    }
    // Yours are thin and pale, or in the colour of the part that made them.
    for (const s of g.shots) {
      const at = on(s.x, s.y, s.d), v = Math.hypot(s.vx, s.vy, s.vd) || 1, long = s.kind === 'gun' ? 13 : 6;
      const colour = s.kind === 'heart' ? C.green : s.kind === 'splinter' ? C.ice : s.kind === 'stolen' ? C.pink : s.kind === 'spark' ? C.orange : g.drive > 0 ? C.gold : g.build.frost > 0 ? C.ice : C.cream;
      const tail = on(s.x - (s.vx / v) * long, s.y - (s.vy / v) * long, Math.max(1.5, s.d - (s.vd / v) * long));
      fire.streak(STREAK.hot, tail, at, 0.1, s.kind === 'gun' ? 0.42 : 0.7, colour, s.kind === 'gun' ? 0.9 : 0.6);
    }
    for (const m of g.moons) if (m.hot > 0) fire.card(CARD.fire, on(m.x, m.y, m.d), 2.6, C.fire, 1, 0.2, m.x);
    if (g.build.thief > 0 && g.rolling > 0) fire.card(CARD.ring, [0, g.y, 0], 8 + g.build.thief * 5, C.pink, 0.7, 0.3);
    if (g.drive > 0) {
      // A cone of burning air ahead of the ship.
      const beat = 0.8 + 0.2 * Math.sin(now * 40);
      for (let i = 0; i < 7; i++) {
        const a = i * 0.898 + now * 9;
        fire.streak(STREAK.hot, on(Math.cos(a) * 4.4, g.y + Math.sin(a) * 3.4, -6), on(Math.cos(a) * 0.7, g.y + Math.sin(a) * 0.6, 6.5), 0.05, 0.5 * beat, i % 2 ? C.gold : C.orange, 0.32);
      }
      fire.card(CARD.glow, on(0, g.y, -2), 6 * beat, C.orange, 0.1);
    }
    this.blazes(g, now, n, c);
    this.prizes(g, now, n, c);
    this.wind(g, dt, on);
    this.play(g, dt, on);
    fire.end();
    ground.end();
  }

  /** A sheet of light from the Warden. Thin and pale first, then it burns. */
  private ray(g: Roam, r: Roam['rays'][number], on: (x: number, y: number, d: number) => Vec3): void {
    const boss = g.enemies.find((e) => e.kind === 'warden');
    const eye: Vec3 = boss ? on(boss.x, boss.y, boss.d - 10) : on(0, g.y + 70, 150);
    const hot = r.warn <= 0;
    const at = (k: number): Vec3 => (r.across ? on(k * 70, r.at, 4) : on(r.at, g.y + k * 60, 4));
    const wide = hot ? 2.7 * Math.min(1, r.life * 6) : 0.22;
    this.fire.streak(STREAK.hot, at(-1), at(1), wide, wide, C.red, hot ? 0.34 : 0.6);
    this.fire.streak(STREAK.hot, at(1), at(-1), wide, wide, C.red, hot ? 0.2 : 0.6);
    for (const k of [-0.8, 0, 0.8]) this.fire.streak(STREAK.hot, eye, at(k), hot ? 0.5 : 0.1, hot ? 0.7 : 0.08, C.red, hot ? 0.1 : 0.25);
    if (hot) this.fire.card(CARD.star, eye, 20, C.red, 0.7);
  }

  /** Bits hang in the ship's measure, so they swing round when it turns. */
  private follow(g: Roam, dt: number): void {
    const turn = Number.isNaN(this.heading) ? 0 : g.heading - this.heading, c = Math.cos(turn), n = Math.sin(turn), slide = g.vx * dt;
    this.heading = g.heading;
    for (const b of this.bits) {
      const x = b.x - slide, { z, vx, vz } = b;
      b.x = x * c + z * n;
      b.z = z * c - x * n;
      if (b.kind === 'bolt') continue;
      b.vx = vx * c + vz * n;
      b.vz = vz * c - vx * n;
    }
  }

  /** The burning eye. You can find it from anywhere on the map. */
  private eye(at: Vec3, now: number): void {
    this.fire.card(CARD.glow, at, 46, C.red, 0.12 + 0.03 * Math.sin(now * 3));
    this.fire.card(CARD.glow, at, 15, C.orange, 0.3);
    this.fire.card(CARD.star, at, 26 + Math.sin(now * 2) * 2, C.orange, 0.5);
  }

  /** Wrecks that burn all day, with thick smoke leaning on the wind. */
  private blazes(g: Roam, now: number, n: number, c: number): void {
    const near = this.planet.blazes.map((b, i) => ({ b, i, x: short(b.x - g.x), z: -short(b.s - g.s) })).filter(({ x, z }) => x * n - z * c > -10 && Math.hypot(x, z) < 620)
      .sort((a, b) => Math.hypot(b.x, b.z) - Math.hypot(a.x, a.z)).slice(-15);
    for (const { b, i, x, z } of near) {
      const far = Math.min(1, (620 - Math.hypot(x, z)) / 120), lens = far * Math.min(1, Math.hypot(x, z) / 40);
      for (let k = 0; k < 4; k++) {
        const t = (now * 0.16 + k / 4 + i * 0.37) % 1, seed = k * 2.3 + i;
        this.fire.card(CARD.smoke, [x + t * b.size * 1.9 + Math.sin(seed) * b.size * 0.4, b.y + b.size * (0.8 + t * 3), z], b.size * (0.75 + t * 1.1), [0.62, 0.42, 0.55], 0.85 * lens * Math.sin(t * 3.14) ** 0.6, 0.25 + t * 0.6, seed, seed);
      }
      for (let k = 0; k < 3; k++) {
        const t = (now * 0.42 + k / 3 + i * 0.61) % 1, seed = k * 1.7 + i;
        this.fire.card(CARD.fire, [x + Math.sin(seed * 3) * b.size * 0.55, b.y + b.size * (0.25 + t * 1.1), z], b.size * (0.62 + t * 0.4), C.fire, lens, 0.08 + t * 0.8, seed, seed);
      }
      this.fire.card(CARD.glow, [x, b.y + b.size * 0.7, z], b.size * 3.6, C.orange, 0.13 * far);
    }
    // Low cloud gathers round the feet of far cliffs.
    for (const [i, b] of this.planet.bodies.entries()) {
      const x = short(b.x - g.x), z = -short(b.s - g.s), d = Math.hypot(x, z);
      if (d < 190 || d > 760 || x * n - z * c < d * 0.5) continue;
      const far = Math.min(1, (760 - d) / 160, (d - 190) / 90), px = -z / d, pz = x / d;
      for (const k of [-1, 0, 1]) {
        const seed = i * 1.7 + k, across = k * b.r * 0.85 + Math.sin(now * 0.05 + seed) * 6;
        this.fire.card(CARD.mist, [x - (x / d) * b.r * 1.25 + px * across, 5 + Math.sin(seed * 5) * 4, z - (z / d) * b.r * 1.25 + pz * across], b.r * (0.42 + 0.14 * Math.sin(seed * 3)), C.fire, 0.75 * far, 0.35, seed, seed);
      }
    }
    // Water throws up mist where it lands.
    const falls = this.planet.falls.map((f, i) => ({ f, i, x: short(f.x + f.nx * 5 - g.x), z: -short(f.s + f.ns * 5 - g.s) })).filter(({ x, z }) => x * n - z * c > 4 && Math.hypot(x, z) < 480)
      .sort((a, b) => Math.hypot(b.x, b.z) - Math.hypot(a.x, a.z)).slice(-18);
    for (const { f, i, x, z } of falls) {
      const far = Math.min(1, (480 - Math.hypot(x, z)) / 120) * Math.min(1, Math.hypot(x, z) / 60);
      for (let k = 0; k < 4; k++) {
        const t = (now * 0.13 + k / 4 + i * 0.37) % 1, seed = k * 2.1 + i, side = Math.sin(seed * 2.7) * f.wide * (0.6 + t * 1.3);
        this.fire.card(CARD.mist, [x - f.ns * side + f.nx * t * 9, 1 + f.wide * (0.1 + t * 0.55), z - f.nx * side - f.ns * t * 9], f.wide * (0.75 + t * 1.15), C.fire, 0.7 * far * Math.sin(t * 3.14) ** 0.7, 0.3 + t * 0.55, seed, seed);
      }
    }
    if (g.asleep) this.eye([short(TOWER.x - g.x), TOWER.y, -short(TOWER.s - g.s)], now);
  }

  /** The best things shine from far away, so the risk is always a choice. */
  private prizes(g: Roam, now: number, n: number, c: number): void {
    const { prizes, prizeGrid } = this.planet, p0 = Math.floor(g.x / Grid.cell), q0 = Math.floor(g.s / Grid.cell);
    for (let q = -5; q <= 5; q++) for (let p = -5; p <= 5; p++) for (const i of prizeGrid.at(p0 + p, q0 + q)) {
      const k = prizes[i]!;
      if ((k.kind !== 'core' && k.kind !== 'echo') || g.taken.has(i)) continue;
      const x = short(k.x - g.x), z = -short(k.s - g.s), d = Math.hypot(x, z);
      if (d > 620 || x * n - z * c < 0) continue;
      const at: Vec3 = [x, k.y, z], light = k.kind === 'echo' ? C.pink : C.white, near = Math.min(1, (620 - d) / 120);
      this.fire.card(CARD.star, at, 9 + d * 0.035 + Math.sin(now * 5), light, 0.9 * near, 0, 1, now * 0.5);
      this.fire.streak(STREAK.hot, [x, k.y + 150, z], at, 0.4, 0.9 + d * 0.002, light, 0.32 * near);
    }
    const x = short(RING.x - g.x), z = -short(RING.s - g.s);
    if (Math.hypot(x, z) < FAR && x * n - z * c > 0) {
      const at: Vec3 = [x, RING.y, z];
      this.fire.card(CARD.glow, at, RING.r * 1.5, C.gold, 0.2);
      this.fire.card(CARD.ring, at, RING.r * (1.05 - ((now * 0.6) % 1) * 0.9), C.gold, 0.5, 0.6, 2);
      this.fire.streak(STREAK.hot, [x, RING.y + 260, z], at, 1, 3, C.gold, 0.3);
    }
  }

  /** Air rushing past. Faster flight, longer lines. */
  private wind(g: Roam, dt: number, on: (x: number, y: number, d: number) => Vec3): void {
    const fast = Math.max(0, (g.speed - 60) / 80);
    for (const l of this.lines) {
      l.z += g.speed * 1.25 * dt;
      if (l.z > 12) Object.assign(l, { z: -170 - this.any() * 110, a: this.any() * 6.283, r: 9 + this.any() * 26 });
      const x = Math.cos(l.a) * l.r, y = g.y + Math.sin(l.a) * l.r;
      if (y < 1) continue;
      const tail = l.z - 9 - fast * 22;
      this.fire.streak(STREAK.hot, on(x, y, -tail), on(x, y, -l.z), 0.02, 0.07, g.drive > 0 ? C.gold : C.cream, Math.min(0.5, 0.12 + fast * 0.3) * Math.min(1, (170 + l.z) / 60 + 0.1));
    }
  }

  private play(g: Roam, dt: number, on: (x: number, y: number, d: number) => Vec3): void {
    this.bits = this.bits.filter((b) => (b.age += dt) < b.life && b.z < 14);
    for (const b of this.bits) {
      const t = b.age / b.life, size = b.from + (b.to - b.from) * (1 - (1 - t) ** 2);
      b.z += g.speed * (1 - b.carry) * dt;
      const at = on(b.x, b.y, -b.z);
      if (b.kind === 'bolt') {
        // Lightning redraws itself every frame, so it crackles.
        const end = on(b.vx, b.vy, -b.vz);
        let from = at;
        for (let i = 1; i <= 4; i++) {
          const k = i / 4, wild = i < 4 ? 4 : 0;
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
      // Fade what is about to hit the lens, so nothing blinds you.
      const lens = Math.min(1, Math.max(0, (2 - b.z) / 16 + 0.12));
      if (b.kind === 'spark') this.fire.streak(STREAK.hot, on(b.x - b.vx * 0.045, b.y - b.vy * 0.045, -b.z + (b.vz + g.speed * (1 - b.carry)) * 0.045), at, 0.05, size + 0.1, b.colour, 1 - t);
      else if (b.kind === 'fire') this.fire.card(CARD.fire, at, size, b.colour, b.power * lens, t, b.seed, b.seed);
      else if (b.kind === 'smoke') this.fire.card(CARD.smoke, at, size, b.colour, b.power * lens, t, b.seed, b.seed);
      else if (b.kind === 'ring') this.fire.card(CARD.ring, at, size, b.colour, b.power * (1 - t), t, b.seed);
      else this.fire.card(b.kind === 'glow' ? CARD.glow : CARD.star, at, size, b.colour, b.power * (1 - t) * (b.carry < 1 ? lens : 1), 0, b.seed, b.kind === 'star' ? b.seed : 0);
    }
  }
}
