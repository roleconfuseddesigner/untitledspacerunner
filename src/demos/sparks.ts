import type * as THREE from 'three/webgpu';
import type { Vec3 } from '../sim/track';
import { CARD, Fire, light, STREAK, type Light } from '../roam/fire';
import type { Flight } from './flight';
import type { Route } from './route';

// Everything that burns, glows or bursts. Bits live on the route, so they
// follow its bends.

interface Bit { kind: number; streak: boolean; x: number; y: number; s: number; vx: number; vy: number; vs: number; age: number; life: number; from: number; to: number; colour: Light; seed: number }
const HOT = light(0xff7a30, 3), CREAM = light(0xffe6b0, 2.6), RED = light(0xff2a48, 3.4), ICE = light(0xaef0ff, 3), GOLD = light(0xffc04a, 3), WHITE = light(0xfff2e0, 3);
const BOLT = light(0xfff0a0, 3);
const ORE = light(0x8ff0e4, 2.2);

export class Sparks {
  shake = 0;
  /** Seconds left of a black and white frame. */
  ink = 0;
  flash = 0;
  private readonly fire: Fire;
  private bits: Bit[] = [];
  private bolts: { a: Vec3; b: Vec3; left: number; size: number; colour: Light }[] = [];
  private rays: { a: Vec3; b: Vec3; left: number; size: number; colour: Light }[] = [];
  private seed = 5;
  constructor(scene: THREE.Scene, private readonly route: Route) { this.fire = new Fire(scene); }
  reset(): void {
    this.bits = [];
    this.bolts = [];
    this.rays = [];
    this.shake = this.flash = this.ink = 0;
  }
  private any(): number { return (this.seed = (this.seed * 16807 + 11) % 2147483647) / 2147483647; }

  bit(kind: number, x: number, y: number, s: number, life: number, from: number, to: number, colour: Light, vs = 0, vx = 0, vy = 0, streak = false): void {
    if (this.bits.length < 420) this.bits.push({ kind, streak, x, y, s, vx, vy, vs, age: 0, life, from, to, colour, seed: this.any() * 10 });
  }
  /** A jagged bolt between two places, each as x, y and metres ahead of you. */
  arc(a: Vec3, b: Vec3, size: number, left: number, colour: Light): void { if (this.bolts.length < 34) this.bolts.push({ a, b, size, left, colour }); }
  spray(x: number, y: number, s: number, n: number, speed: number, colour: Light, carry: number, life = 0.5): void {
    for (let i = 0; i < n; i++) {
      const a = this.any() * 6.283, up = this.any() * 2 - 1, f = Math.sqrt(1 - up * up), v = speed * (0.4 + this.any());
      this.bit(STREAK.hot, x, y, s, life * (0.6 + this.any()), 0.3, 0, colour, Math.sin(a) * f * v + carry, Math.cos(a) * f * v, up * v, true);
    }
  }
  private boom(x: number, y: number, s: number, size: number, carry: number, colour = HOT, near = false): void {
    // Right on top of you, only sparks. Fire there would hide your own ship.
    if (near) return this.spray(x, y, s, 16, 26, colour, carry);
    this.bit(CARD.glow, x, y, s, 0.16, size * 4, size * 2, colour, carry);
    for (let i = 0; i < 3; i++) {
      const a = this.any() * 6.283;
      this.bit(CARD.fire, x + Math.cos(a) * size * 0.5, y + Math.sin(a) * size * 0.5, s, 0.4 + this.any() * 0.25, size * 0.9, size * 2, [1, 1, 1], carry, Math.cos(a) * size * 2, Math.sin(a) * size * 2);
    }
    this.bit(CARD.smoke, x, y, s, 0.8, size, size * 2.4, [0.32, 0.24, 0.36], carry * 0.8);
    this.bit(CARD.ring, x, y, s, 0.35, size, size * 4, colour, carry);
    this.spray(x, y, s, Math.min(26, 5 + size * 3), 12 + size * 5, colour, carry);
  }

  private hear(g: Flight): void {
    const fly = g.speed * 0.72;
    for (const e of g.effects) {
      const s = g.s + e.d, c = e.colour === undefined ? null : light(e.colour, 3), { x, y } = e;
      if (e.kind === 'boom') {
        this.boom(x, y, s, e.size, fly, HOT, e.d < 16 && e.size < 8);
        this.shake = Math.min(1.3, this.shake + e.size * 0.075);
        if (e.size > 8) {
          this.flash = 1;
          this.ink = 0.09;
        }
      } else if (e.kind === 'blast' || e.kind === 'crush' || e.kind === 'slam') {
        this.boom(x, y, s, e.kind === 'slam' ? 5 : Math.max(2, e.size * 0.8), fly, c ?? GOLD, e.d < 16);
        this.shake = Math.min(1.35, this.shake + (e.size > 6 ? 1.2 : 0.22));
      } else if (e.kind === 'smash') {
        this.spray(x, y, s, 30, 34, CREAM, g.speed * 0.7, 0.6);
        this.bit(CARD.ring, x, y, s, 0.3, 2, 14, CREAM, g.speed);
        this.shake = 1;
      } else if (e.kind === 'hurt') {
        this.bit(CARD.ring, x, y, s, 0.3, 1, 7, RED, g.speed);
        this.spray(x, y, s, 12, 26, RED, g.speed);
        // A lost shield is the hardest knock there is.
        this.shake = Math.max(this.shake, e.size * 1.9);
        this.flash = Math.max(this.flash, e.size * 0.3);
        if (e.size === 1) this.ink = 0.07;
        if (e.size === 1) for (let i = 0; i < 2; i++) this.bit(CARD.ring, x, y, s, 0.4 + i * 0.15, 2, 20 + i * 16, RED, g.speed);
      } else if (e.kind === 'hit') {
        this.bit(CARD.star, x + this.any() * 2 - 1, y + this.any() * 2 - 1, s - 1.5, 0.1, 1.6, 0.4, CREAM, g.speed);
        this.spray(x, y, s, 2, 16, CREAM, g.speed, 0.25);
      } else if (e.kind === 'ember') this.bit(CARD.fire, x + (this.any() - 0.5) * e.size, y + (this.any() - 0.5) * e.size, s, 0.35, e.size * 0.5, e.size, [1, 1, 1], g.speed * 0.9, 0, 5);
      else if (e.kind === 'freeze' || e.kind === 'crack') {
        this.bit(CARD.ring, x, y, s, 0.3, 1, e.size * 2.6, ICE, g.speed);
        this.spray(x, y, s, e.kind === 'crack' ? 18 : 7, 20, ICE, g.speed);
      } else if (e.kind === 'arc' && e.to) {
        this.bolts.push({ a: [x, y, e.d], b: [e.to.x, e.to.y, e.to.d], left: 0.14, size: e.size, colour: c ?? BOLT });
        this.bit(CARD.glow, e.to.x, e.to.y, g.s + e.to.d, 0.12, 4, 2, c ?? light(0xffe14d, 2), g.speed);
      } else if (e.kind === 'throw' && e.to) this.bolts.push({ a: [x, y, 0], b: [e.to.x, e.to.y, e.to.d], left: 0.2, size: 3, colour: BOLT });
      else if (e.kind === 'join' || e.kind === 'off') {
        this.bit(CARD.ring, x, y, s, 0.45, 1, e.kind === 'join' ? 9 : 3, c ?? WHITE, g.speed);
        this.spray(x, y, s, 14, 18, c ?? WHITE, g.speed);
        if (e.kind === 'join') this.flash = Math.max(this.flash, 0.25);
        // Something turned gold, or two became one.
        if (e.size > 2) {
          for (let i = 0; i < 4; i++) this.bit(CARD.ring, x, y, s + 3, 0.5 + i * 0.1, 2, 22 + i * 12, i % 2 ? c ?? WHITE : WHITE, g.speed + 30 + i * 40);
          this.spray(x, y, s + 4, 50, 50, c ?? WHITE, g.speed + 30, 0.7);
          this.flash = 0.8;
          this.shake = 1;
        }
      } else if (e.kind === 'ready' || e.kind === 'mend') {
        // A breath in, and out again.
        this.bit(CARD.ring, x, y, s, 0.3, 8, 1.4, c ?? WHITE, g.speed);
        this.bit(CARD.ring, x, y, s, 0.55, 1.4, 9, c ?? WHITE, g.speed);
        this.bit(CARD.glow, x, y, s - 1, 0.5, 9, 3, c ?? WHITE, g.speed);
        this.spray(x, y, s, 16, 15, c ?? WHITE, g.speed, 0.5);
      } else if (e.kind === 'chip') {
        this.spray(x, y, s, 7 + e.size * 7, 22, ORE, g.speed * 0.3, 0.5);
        this.bit(CARD.ring, x, y, s, 0.3, 1, 2 + e.size * 2.4, ORE, 0);
      } else if (e.kind === 'gem') {
        this.bit(CARD.star, x, y, s + 1, 0.22, 2.6, 0.5, ORE, g.speed);
      } else if (e.kind === 'relic') {
        this.bit(CARD.ring, x, y, s + 1, 0.55, 1, 11, c ?? GOLD, g.speed + 8);
        this.spray(x, y, s, 26, 24, c ?? GOLD, g.speed, 0.7);
        this.flash = Math.max(this.flash, 0.4);
      } else if (e.kind === 'crumble') {
        this.boom(x, y, s, 4.5, 0, GOLD, e.d < 22);
        for (let i = 0; i < 4; i++) this.bit(CARD.smoke, x + (this.any() - 0.5) * 12, y + (this.any() - 0.5) * 9, s, 0.9, 5, 13, [0.42, 0.26, 0.28], 0, (this.any() - 0.5) * 9, -8 - this.any() * 14);
        this.shake = Math.min(1.1, this.shake + 0.34);
      } else if (e.kind === 'rubble') this.bit(CARD.smoke, x + (this.any() - 0.5) * 26, y + (this.any() - 0.5) * 12, s, 1.1, 6, 16, [0.5, 0.32, 0.34], 0, (this.any() - 0.5) * 8, -10);
      else if (e.kind === 'surge') {
        for (let i = 0; i < 3; i++) this.bit(CARD.ring, x, y, s + 2, 0.45 + i * 0.1, 2, 16 + i * 10, c ?? GOLD, g.speed + 20 + i * 45);
        this.spray(x, y, s + 2, 44, 40, c ?? GOLD, g.speed + 25, 0.7);
        this.flash = 0.5;
        this.shake = Math.max(this.shake, 0.7);
      } else if (e.kind === 'power') {
        for (let i = 0; i < 3; i++) this.bit(CARD.ring, x, y, s + 2, 0.45 + i * 0.12, 2, 26 + i * 16, c ?? WHITE, g.speed + 30 + i * 60);
        this.spray(x, y, s + 3, 40, 46, c ?? WHITE, g.speed + 30, 0.6);
        this.flash = 0.5;
        this.shake = 0.8;
      } else if (e.kind === 'cash') {
        for (let i = 0; i < 4; i++) this.bit(CARD.ring, x, y, s + 3, 0.5 + i * 0.1, 2, 26 + i * 12, i % 2 ? GOLD : WHITE, g.speed + 60 + i * 55);
        this.spray(x, y, s + 4, 60, 60, GOLD, g.speed + 60, 0.7);
        this.flash = 0.9;
        this.shake = 1;
      } else if (e.kind === 'snap') {
        // A piece as big as your ship comes off.
        this.boom(x, y, s, 6, fly, c ?? GOLD, false);
        this.spray(x, y, s, 46, 48, c ?? GOLD, fly, 0.9);
        for (let i = 0; i < 3; i++) this.bit(CARD.ring, x, y, s, 0.4 + i * 0.12, 3, 26 + i * 16, i % 2 ? WHITE : c ?? GOLD, fly);
        this.shake = 1.3;
        this.ink = 0.08;
      } else if (e.kind === 'drum') this.shake = Math.max(this.shake, 0.45 + e.size * 0.35);
      else if (e.kind === 'rune' || e.kind === 'shout' || e.kind === 'titan') {
        this.bit(CARD.ring, x, y, s, 0.6, 3, 34, c ?? WHITE, g.speed * 0.9);
        this.spray(x, y, s, 30, 34, c ?? WHITE, g.speed * 0.9, 0.7);
        this.flash = Math.max(this.flash, 0.45);
        if (e.kind === 'titan') {
          this.shake = Math.max(this.shake, 1.35);
          this.ink = 0.08;
        }
      } else if (e.kind === 'wake') {
        this.bit(CARD.glow, x, y, s, 0.6, 9, 3, c ?? WHITE);
        this.spray(x, y, s, 12, 14, c ?? WHITE, 0, 0.8);
      } else if (e.kind === 'count') {
        this.bit(CARD.ring, x, y, s, 0.3, 3, 6 + e.size * 1.6, c ?? WHITE);
        this.spray(x, y, s, 5 + e.size * 3, 14 + e.size * 4, c ?? WHITE, 0, 0.45);
      } else if (e.kind === 'grab') {
        this.bit(CARD.ring, x, y, s, 0.35, 2, 6 + e.size * 2, c ?? WHITE, g.speed);
        this.bit(CARD.glow, x, y, s, 0.18, 2 + e.size * 0.8, 1, c ?? WHITE, g.speed);
        this.spray(x, y, s, 8 + e.size * 9, 16 + e.size * 7, c ?? WHITE, g.speed, 0.6);
        this.flash = Math.max(this.flash, e.size * 0.07);
        this.shake = Math.max(this.shake, e.size * 0.13);
      } else if (e.kind === 'beam' && e.to) {
        this.rays.push({ a: [x, y, e.d], b: [e.to.x, e.to.y, e.to.d], left: 0.22, size: 0.4 + e.size * 0.12, colour: c ?? WHITE });
      } else if (e.kind === 'burst') {
        this.bit(CARD.ring, x, y, s, 0.35, 2, e.size * 2, c ?? WHITE, fly);
        this.bit(CARD.glow, x, y, s, 0.18, e.size, 2, c ?? WHITE, fly);
      } else if (e.kind === 'stage') {
        for (let i = 0; i < 4; i++) this.bit(CARD.ring, x, y, s + 6, 0.6 + i * 0.12, 3, 40 + i * 14, i % 2 ? RED : GOLD, g.speed + 40 + i * 50);
        this.flash = 1;
      } else if (e.kind === 'trick') this.bit(CARD.star, x, y, s + 2, 0.3, 3.4, 0.6, GOLD, g.speed);
      else if (e.kind === 'loop' || e.kind === 'roll' || e.kind === 'tight') this.bit(CARD.ring, x, y, s, 0.3, 1.5, 6, CREAM, g.speed * 0.8);
      else if (e.kind === 'spit' || e.kind === 'muzzle') this.bit(CARD.glow, x, y, s - 2, 0.14, 3.6, 1, e.kind === 'spit' ? RED : GOLD, g.speed);
      else if (e.kind === 'scrape') this.spray(x, y, s, 3 * e.size, 18, HOT, g.speed * 0.6, 0.4);
    }
  }

  update(g: Flight, dt: number, extra: (fire: Fire, at: (x: number, y: number, d: number) => Vec3) => void): void {
    const { fire, route } = this, at = (x: number, y: number, d: number): Vec3 => route.spot(g.s + d, x, y);
    this.hear(g);
    this.shake = Math.max(0, this.shake - dt * 2.4);
    this.flash = Math.max(0, this.flash - dt * 3.4);
    this.ink = Math.max(0, this.ink - dt);
    fire.begin();
    if (g.phase === 'running' && this.any() < 0.7) this.bit(STREAK.soft, (this.any() - 0.5) * 50, 3 + this.any() * 40, g.s + 190, 2.6, 0.07, 0.07, light(0xffe8dc, 0.5), 0, 0, 0, true);
    for (const b of this.bits) {
      b.age += dt;
      const t = Math.min(1, b.age / b.life), drag = Math.exp(-dt * 2);
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.s += b.vs * dt;
      b.vx *= drag;
      b.vy *= drag;
      const p = route.spot(b.s, b.x, b.y), size = b.from + (b.to - b.from) * (1 - (1 - t) ** 2);
      if (!b.streak) fire.card(b.kind, p, size, b.colour, 1 - t * t, t, b.seed, b.seed);
      else {
        const far = b.kind === STREAK.soft ? 9 : 0, back = 0.045;
        fire.streak(b.kind, route.spot(b.s - (b.vs - g.speed) * back + far, b.x - b.vx * back, b.y - b.vy * back), p, 0.02, Math.max(0.03, b.from * (1 - t)), b.colour, 1 - t);
      }
    }
    this.bits = this.bits.filter((b) => b.age < b.life);
    for (const b of this.bolts) {
      b.left -= dt;
      let last = at(...b.a);
      for (let i = 1; i <= 6; i++) {
        const k = i / 6, j = i < 6 ? 1.6 * b.size : 0, p = at(b.a[0] + (b.b[0] - b.a[0]) * k + (this.any() - 0.5) * j, b.a[1] + (b.b[1] - b.a[1]) * k + (this.any() - 0.5) * j, b.a[2] + (b.b[2] - b.a[2]) * k);
        fire.streak(STREAK.hot, last, p, 0.16 * b.size, 0.16 * b.size, b.colour, 1);
        last = p;
      }
    }
    this.bolts = this.bolts.filter((b) => b.left > 0);
    for (const r of this.rays) {
      r.left -= dt;
      const w = r.size * Math.max(0, r.left / 0.22);
      fire.streak(STREAK.hot, at(...r.a), at(...r.b), w, w, r.colour, 1);
      fire.streak(STREAK.soft, at(...r.a), at(...r.b), w * 4, w * 4, r.colour, 0.35);
    }
    this.rays = this.rays.filter((r) => r.left > 0);
    for (const p of g.shots) {
      const v = Math.hypot(p.vx, p.vy, p.vd) || 1, long = p.homing ? 3.5 : 5.5;
      fire.streak(STREAK.hot, at(p.x - (p.vx / v) * long, p.y - (p.vy / v) * long, p.d - (p.vd / v) * long), at(p.x, p.y, p.d), 0.03, p.damage > 20 ? 0.42 : 0.2, light(p.colour, 2.6), 1);
    }
    // Glows add up, so many shots glow less each. The solid red shot never fades.
    const glow = 0.8 * Math.min(1, 7 / Math.max(1, g.bullets.length));
    for (const b of g.bullets) if (b.d > -3) fire.card(CARD.glow, at(b.x, b.y, b.d), 2.1, RED, glow);
    // A charge shows its line before it comes.
    for (const e of g.foes) if (e.mode === 'aim') {
      const p = at(e.aim.x, e.aim.y, 3), k = 0.5 + 0.5 * Math.sin(g.time * 30);
      fire.streak(STREAK.hot, at(e.x, e.y, e.d - e.r), p, 0.1, 0.16, RED, 0.5 + k * 0.5);
      fire.card(CARD.ring, p, 2.4 + e.timer * 5, RED, 1);
    }
    extra(fire, at);
    fire.end();
  }
}
