import * as THREE from 'three/webgpu';
import { abs, attribute, dot, float, Fn, fract, length, max, mix, normalView, normalWorld, normalize, positionGeometry, positionView, smoothstep, vec3 } from 'three/tsl';
import { joint, newPose, Parts, type Pose } from '../render/parts';
import type { Shader } from '../render/look';
import { CARD, light, STREAK } from '../roam/fire';
import { clamp, smoothstep as smooth } from '../sim/maths';
import type { Vec3 } from '../sim/track';
import type { Core } from './core';
import { barAt, bodyAt, footAt, GALLERY, legAt, March, RIG, type Leg } from './march';
import type { RealmView, Stage } from './realmview';
import { BAY, bay, beam, body, clapper, foot, leader, shin, thigh, wheel } from './walker';

// How the Long March looks: every joint sits where the rules say it is.

const ZERO: Vec3 = [0, 0, 0], SEEN = 940, HOT = 0xff4a1e, FOAM = light(0xd8b8b4, 0.9), EMBER = light(0xff7a30, 2.4);
const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const unit = (a: Vec3): Vec3 => { const n = Math.hypot(...a) || 1; return [a[0] / n, a[1] / n, a[2] / n]; };
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/** The ring on the water. `tint` is its colour, and how far along the footfall is. Below 0 it is only foam. */
function ringLook(): THREE.Material {
  const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide }), tint: Shader = attribute('tint', 'vec4');
  const r = length((positionGeometry as Shader).xz) as Shader, k = tint.w as Shader, line = (at: Shader | number, wide: number): Shader => smoothstep(wide, 0, abs(r.sub(at))) as Shader;
  m.colorNode = tint.rgb.mul(mix(k.mul(1.4).add(1.7), float(1), smoothstep(0, -0.01, k)));
  // A steady edge, and a second ring that closes on it. When they meet, it lands.
  const warn = line(0.62, 0.075).add(line(mix(float(0.98), float(0.62), k), 0.03).mul(0.9)).add(smoothstep(0.62, 0.1, r).mul(k.mul(0.42).add(0.12))) as Shader;
  m.opacityNode = mix(warn.mul(k.mul(0.5).add(0.5)), line(0.66, 0.13).mul(0.4), smoothstep(0, -0.01, k)).clamp(0, 1);
  m.userData.pen = 'glow';
  return m;
}
/** The heart and the lamps: hot in the middle, darker where they turn away. `tint.w` is a flash of white. */
function heartLook(): THREE.Material {
  const m = new THREE.MeshBasicNodeMaterial({ fog: false }), tint: Shader = attribute('tint', 'vec4');
  m.colorNode = Fn(() => {
    const face = abs(dot(normalize(normalView), normalize((positionView as Shader).negate()))) as Shader;
    return mix(tint.rgb.mul(mix(float(0.75), float(2.4), smoothstep(0.3, 0.9, face))), vec3(3, 2.6, 2.2), tint.w);
  })();
  m.userData.pen = 'glow';
  return m;
}
/** Where there is no painter: the same marks in flat colour. */
function plainLook(): THREE.Material {
  const m = new THREE.MeshBasicNodeMaterial({ fog: false }), mark: Shader = attribute('mark', 'vec2'), tint: Shader = attribute('tint', 'vec4'), is = (k: number): Shader => smoothstep(0.5, 0.4, abs(mark.y.sub(k))) as Shader;
  const lit = max(dot(normalize(normalWorld), normalize(vec3(-0.4, 0.7, 0.6))), 0.12) as Shader;
  const paint = mix(mix(mix(vec3(0.36, 0.28, 0.26), vec3(0.05, 0.04, 0.06), is(1)), vec3(0.4, 0.05, 0.05), is(3)), vec3(0.3, 0.16, 0.06), is(4)).mul(lit).mul(fract(mark.x.mul(0.5)).add(0.5)) as Shader;
  m.colorNode = mix(mix(paint, vec3(2, 0.9, 0.3), is(2)), vec3(0.9, 0.1, 0.06), tint.w.mul(0.6));
  return m;
}

interface Bit { x: number; y: number; d: number; vx: number; vy: number; vd: number; turn: number; spin: number; w: number; h: number }

export class MarchView implements RealmView {
  private readonly parts: Record<'foot' | 'shin' | 'thigh' | 'body' | 'leader' | 'bay' | 'beam' | 'bell' | 'wheel' | 'lamp' | 'ring', Parts>;
  private readonly a: Pose = newPose();
  private readonly b: Pose = newPose();
  private on = true;
  private wrecks: Bit[] = [];
  private stage = '';

  constructor(private readonly at: Stage) {
    const { scene, route } = at, iron = route.painter?.ironLook(true) ?? plainLook(), heart = heartLook(), ring = new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2), of = (g: THREE.BufferGeometry, n: number, m = iron): Parts => new Parts(scene, n, g, m);
    this.parts = {
      foot: of(foot(), 14), shin: of(shin(), 14), thigh: of(thigh(), 14), body: of(body(), 7), leader: of(leader(), 1), bay: of(bay(), 18), beam: of(beam(), 60), bell: of(clapper(), 1),
      wheel: of(wheel(), 1, heart), lamp: of(new THREE.IcosahedronGeometry(1, 2), 8, heart), ring: of(ring, 20, ringLook()),
    };
    this.parts.ring.mesh.renderOrder = 2;
  }
  show(on: boolean): void {
    this.on = on;
    if (!on) for (const p of Object.values(this.parts)) p.mesh.visible = false;
  }
  reset(): void {
    this.wrecks = [];
    this.stage = '';
  }
  /** A bar of the machine between two joints, on a route that bends. */
  private limb(part: 'shin' | 'thigh', from: readonly number[], to: readonly number[], long: number, turned: boolean, hot: number): void {
    const { route } = this.at, p = route.spot(from[2]!, from[0]!, from[1]!), q = route.spot(to[2]!, to[0]!, to[1]!), d = sub(q, p), up = unit(d);
    route.pose(this.a, from[2]!, 0, 0);
    const k = turned ? -1 : 1, right: Vec3 = [this.a[0]! * k, this.a[1]! * k, this.a[2]! * k], back = unit(cross(right, up)), side = cross(up, back);
    this.b.set([...side, ...up, ...back, ...p]);
    this.parts[part].add(this.b, ZERO, 1, Math.hypot(...d) / long, 1, 0xffffff, hot);
  }
  /** `s` in a leg is metres along the route. */
  private leg(l: Leg, turned: boolean, hot: number, tip = 0): void {
    const { a, b } = this;
    this.limb('shin', l.ankle, l.knee, RIG.shin, turned, hot);
    this.limb('thigh', l.knee, l.hip, RIG.thigh, turned, hot);
    this.at.route.pose(a, l.ankle[2], l.ankle[0], RIG.water + l.lift);
    this.parts.foot.add(joint(b, a, 0, 0, 0, 0, tip, turned ? Math.PI : 0), ZERO, 1, 1, 1, 0xffffff, hot);
  }
  private ring(x: number, s: number, k: number, size = 25): void {
    this.at.route.pose(this.a, s, x, RIG.water + 0.7);
    this.parts.ring.add(this.a, ZERO, size, 1, size, k < 0 ? 0xf0d8d0 : HOT, k);
  }

  update(g: Core, dt: number, time: number): void {
    const m = g.realm;
    if (!this.on) return;
    if (!(m instanceof March)) {
      for (const p of Object.values(this.parts)) p.mesh.visible = false;
      return;
    }
    const { parts, a, b } = this, { route } = this.at, hotId = g.ahead?.id ?? -1, glow = 0.55 + 0.3 * Math.sin(time * 16), t = g.time;
    for (const p of Object.values(parts)) p.begin();
    this.splash(g);

    for (const w of m.walkers) {
      const s = bodyAt(w, t), d = s - g.s;
      if (d < -110 || d > SEEN) continue;
      for (const k of [0, 1] as const) {
        const f = footAt(w, k, t);
        this.leg(legAt(w, k, t), false, w.legs[k]?.id === hotId ? glow : 0, f.swing < 0 ? 0 : -0.3 * Math.sin(Math.PI * f.swing));
        if (d < 520) this.ring(f.x, f.swing < 0 ? f.s : f.to, f.swing < 0 ? -1 : f.swing);
      }
      // It leans over the foot that stands.
      const sway = Math.cos((t / 1.4) * Math.PI) * 0.03;
      route.pose(a, s, w.x, RIG.hip);
      parts.body.add(joint(b, a, 0, 0, 0, sway), ZERO, 1, 1, 1, 0xffffff, 0);
    }
    this.boss(g, m, dt, time, glow, hotId);
    for (const p of Object.values(parts)) {
      p.end();
      p.mesh.visible = p.mesh.count > 0;
    }
  }

  private boss(g: Core, m: March, dt: number, time: number, glow: number, hotId: number): void {
    const { parts, a, b } = this, { route, sparks } = this.at, { boss } = m, e = g.foes.find((o) => o.holds === boss.id);
    if (boss.stage === 'out' && this.stage === 'inside') this.shatter();
    this.stage = boss.stage;
    this.debris(g, dt);
    if (boss.stage === 'away') return;
    const inside = boss.stage === 'inside' || boss.stage === 'out';
    // Seen from the front until you are through the door.
    if (!inside || g.s < boss.mouth + 90) {
      const s = g.s + boss.d, yaw = boss.turned * Math.PI;
      const sway = boss.stage === 'pass' ? Math.cos((boss.t / 1.1) * Math.PI) * 0.05 : 0;
      route.pose(a, s, boss.x, RIG.hip + boss.y);
      parts.leader.add(joint(b, a, 0, 0, 0, sway, 0, yaw), ZERO, 1, 1, 1);
      if (boss.stage !== 'out') boss.legs().forEach((l, k) => {
        const on = (p: readonly number[]): [number, number, number] => [p[0]!, p[1]!, p[2]! + g.s], block = boss.stumps[k]!.id;
        this.leg({ hip: on(l.hip), knee: on(l.knee), ankle: on(l.ankle), lift: l.lift }, boss.turned > 0.5, block === hotId ? glow : 0);
        if (boss.stage !== 'pass' || l.ankle[2] < -20) return;
        const f = boss.footfall(k as 0 | 1, boss.t);
        this.ring(f.swing < 0 ? f.x : boss.lands(k as 0 | 1), g.s + (f.swing < 0 ? f.s : f.to), f.swing, 27);
      });
      // What still burns on it. The one to shoot is bright.
      if (boss.stage === 'pass' || boss.stage === 'vault') {
        const legs = boss.legs();
        for (const k of [0, 1] as const) if (boss.broken <= k) {
          const p = legs[k].knee, live = boss.broken === k && !!e && !e.shut;
          this.lamp(g, p[0], Math.min(44, p[1]), p[2] - 9, live, e?.flash ?? 0, time);
        }
        if (boss.broken < 3) {
          const live = boss.broken === 2 && !!e && !e.shut, x = boss.x + 6 * Math.sin(boss.t * 1.7), y = 33 + boss.y, top = RIG.hip + boss.y - 12, d = boss.d - 26;
          route.pose(a, g.s + d, (x + boss.x) / 2, (y + top) / 2);
          parts.beam.add(joint(b, a, 0, 0, 0, Math.atan2(top - y, boss.x - x)), ZERO, Math.hypot(top - y, boss.x - x) / 2, 0.5, 0.5);
          route.pose(a, g.s + d, x, y);
          parts.bell.add(joint(b, a, 0, 5, 0, Math.cos(boss.t * 1.7) * 0.2), ZERO, 1, 1, 1);
          this.lamp(g, x, y, d - 1, live, live ? e!.flash : 0, time);
        }
      }
    }
    if (boss.stage !== 'inside' && boss.stage !== 'out') {
      const y = RIG.hip + boss.y - 9 + GALLERY.roof / 2, face = boss.turned > 0.5 ? -1 : 1, last = boss.broken >= 3 && boss.stage !== 'pass';
      // Its heart looks out at you from the bay the whole time, until it shuts the doors on it. Then it opens them for you.
      if (!last) this.wheel(g, dt, boss.x, y, boss.d + face * 24, 10, time * 0.7, 0);
      const shut = boss.stage === 'vault' ? smooth(0, 0.6, boss.t) : 1 - boss.hatch;
      if (last && shut > 0) for (const k of [-1, 1]) {
        route.pose(a, g.s + boss.d - 35, boss.x + k * GALLERY.half * (1.5 - shut), y);
        parts.beam.add(a, ZERO, GALLERY.half / 2, GALLERY.roof / 2, 0.8);
      }
    }
    if (boss.mouth < 0) return;
    // The works: as far as you can see, or as far as it goes.
    const first = Math.max(0, Math.floor((g.s - 40 - boss.mouth) / BAY));
    if (g.s < boss.exit + 40) for (let i = first; i < first + 17; i++) {
      const s = boss.mouth + (i + 0.5) * BAY;
      if (s + BAY / 2 > boss.exit + 6 || (!inside && i > 5)) break;
      route.pose(a, s, 0, 0);
      parts.bay.add(a, ZERO, 1, 1, 1);
    }
    if (boss.stage !== 'out') {
      // It ends in the dark, until you make your own way out.
      const end = boss.mouth + (first + (inside ? 17 : 6)) * BAY;
      route.pose(a, end, 0, GALLERY.roof / 2);
      parts.beam.add(a, ZERO, GALLERY.half + 7, GALLERY.roof / 2 + 9, 1);
      for (const w of boss.works) {
        const d = w.s - g.s;
        if (d < -20 || d > 330) continue;
        for (const bar of w.bars) {
          const p = barAt(bar, g.time);
          route.pose(a, w.s + w.deep / 2, p.x, p.y);
          parts.beam.add(joint(b, a, 0, 0, 0, p.turn), ZERO, bar.long, bar.thick, w.deep / 2, 0xffffff, w.id === hotId ? glow : 0);
        }
      }
    }
    if (e && (boss.stage === 'kneel' || boss.stage === 'inside')) {
      this.wheel(g, dt, e.x, e.y, e.d, 7 * (1 + 0.06 * Math.sin(time * 9)), time * (e.shut ? 0.5 : 1.8), clamp(e.flash * 0.3, 0, 0.35));
      if (dt > 0) {
        // It comes apart as you shoot it.
        const hurt = 1 - e.hp / (e.max * 0.55);
        if (Math.random() < dt * (6 + hurt * 34)) sparks.spray(e.x + (Math.random() - 0.5) * 8, e.y + (Math.random() - 0.5) * 8, g.s + e.d, 3, 22, EMBER, g.speed * 0.8, 0.4);
      }
    }
  }
  private wheel(g: Core, dt: number, x: number, y: number, d: number, size: number, turn: number, flash: number): void {
    if (d < 2) return;
    this.at.route.pose(this.a, g.s + d, x, y);
    this.parts.wheel.add(joint(this.b, this.a, 0, 0, 0, turn), ZERO, size, size, size, HOT, flash);
    if (dt > 0) this.at.sparks.bit(CARD.glow, x, y, g.s + d - 3, 0.06, size * 2.2, size * 2, light(0xff3a1c, 0.7), g.speed);
  }
  private lamp(g: Core, x: number, y: number, d: number, live: boolean, flash: number, time: number): void {
    const { route, sparks } = this.at;
    if (d < 1) return;
    route.pose(this.a, g.s + d, x, y);
    const k = live ? 3.9 + 0.35 * Math.sin(time * 11) : 2.4;
    this.parts.lamp.add(this.a, ZERO, k, k, k, live ? 0xff5a1e : 0x6a2a18, live ? clamp(flash * 0.5, 0, 0.7) : 0);
    if (live) sparks.bit(CARD.glow, x, y, g.s + d, 0.05, 11, 10, light(0xff4a1c, 0.8), 0);
  }

  /** Water thrown up where a foot comes down. */
  private splash(g: Core): void {
    const { sparks } = this.at;
    for (const f of g.effects) {
      if (f.kind !== 'stomp') continue;
      const s = g.s + f.d, { x, y } = f, k = f.size, any = (): number => Math.random() - 0.5;
      for (let i = 0; i < 9; i++) {
        const turn = (i / 9) * Math.PI * 2, c = Math.cos(turn), n = Math.sin(turn);
        sparks.bit(CARD.mist, x + c * 11, y + 3, s + n * 15, 0.75 + Math.random() * 0.4, 4, 9 + 5 * k, [0.62, 0.44, 0.44], n * 12, c * 15, 11 + 15 * Math.random());
      }
      sparks.bit(CARD.ring, x, y + 2, s, 0.5, 9, 30, FOAM);
      for (let i = 0; i < 12; i++) sparks.bit(STREAK.hot, x + any() * 22, y + 2, s + any() * 26, 0.5 + Math.random() * 0.3, 0.34, 0, i % 3 ? FOAM : EMBER, any() * 30, any() * 40, 26 + Math.random() * 34, true);
      sparks.shake = Math.max(sparks.shake, 0.72 * k);
    }
  }

  /** Its back bursts, and the pieces fly with you into the light. */
  private shatter(): void {
    const any = (): number => Math.random() - 0.5;
    this.wrecks = Array.from({ length: 22 }, (_, i) => {
      const turn = (i / 22) * Math.PI * 2, c = Math.cos(turn), n = Math.sin(turn);
      return { x: c * 15, y: GALLERY.middle + n * 13, d: 34 + Math.random() * 30, vx: c * (26 + 20 * Math.random()), vy: n * 24 + 9, vd: 30 + 40 * Math.random(), turn: turn, spin: any() * 9, w: 2 + Math.random() * 5, h: 0.8 + Math.random() * 1.8 };
    });
    this.at.sparks.shake = 1.3;
    this.at.sparks.flash = Math.max(this.at.sparks.flash, 0.5);
  }
  private debris(g: Core, dt: number): void {
    for (const o of this.wrecks) {
      o.x += o.vx * dt;
      o.y += o.vy * dt;
      o.d += o.vd * dt;
      o.vy -= 34 * dt;
      o.vd -= 46 * dt;
      o.turn += o.spin * dt;
      this.at.route.pose(this.a, g.s + o.d, o.x, o.y);
      this.parts.beam.add(joint(this.b, this.a, 0, 0, 0, o.turn, o.turn * 0.7), ZERO, o.w, o.h, 1.2);
      if (dt > 0 && Math.random() < dt * 5) this.at.sparks.bit(CARD.fire, o.x, o.y, g.s + o.d, 0.4, 2, 5, [1, 1, 1], g.speed * 0.9);
    }
    this.wrecks = this.wrecks.filter((o) => o.d > 3 && o.y > -30 && o.d < 260);
  }
}
