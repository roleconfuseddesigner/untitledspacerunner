import * as THREE from 'three/webgpu';
import type { Effect, Enemy } from '../sim/combat';
import { BEAM_WARN, WARN_SECONDS } from '../sim/combat';
import { LANE_X, LANE_Y } from '../sim/course';
import type { Game } from '../sim/game';
import { clamp } from '../sim/maths';
import { Rng } from '../sim/rng';
import type { Frame, Vec3 } from '../sim/track';
import { BoxBatch, boxOnFrame, type Box } from './boxes';

/** One colour per meaning, so a glance is enough. */
export const COLOURS = {
  yours: 0xc9fbff,
  rocket: 0x7ff0ff,
  shard: 0x6dffc4,
  danger: 0xffc21a,
  enemy: 0x3a2340,
  enemyLight: 0x6b3f63,
  eye: 0xff5a3c,
  gate: 0xffffff,
  fusion: 0xffd75e,
  dust: 0xf4f2ee,
} as const;

interface Bit {
  d: number;
  x: number;
  y: number;
  vd: number;
  vx: number;
  vy: number;
  size: number;
  life: number;
  full: number;
  colour: number;
}

/** Draws enemies, shots, gates, the boss and explosions from the rules' state. */
export class Battle {
  private readonly solids = new BoxBatch(220, new THREE.MeshLambertMaterial({ color: 0xffffff }), true);
  private readonly gems = new BoxBatch(150, new THREE.MeshBasicMaterial({ color: 0xffffff }), true, new THREE.OctahedronGeometry(0.62));
  private readonly glows = new BoxBatch(520, new THREE.MeshBasicMaterial({ color: 0xffffff }), true);
  private readonly sheets = new BoxBatch(24, new THREE.MeshBasicMaterial({
    color: 0xffffff, transparent: true, opacity: 0.3, depthWrite: false, fog: false,
  }), true);
  private readonly rng = new Rng(5);
  private bits: Bit[] = [];
  private frames = new Map<number, Frame>();
  /** Camera kick, 0 to 1, set by hits and big explosions. */
  shake = 0;

  constructor(scene: THREE.Scene) {
    this.sheets.mesh.renderOrder = 1;
    scene.add(this.solids.mesh, this.gems.mesh, this.glows.mesh, this.sheets.mesh);
  }

  reset(): void {
    this.bits = [];
    this.shake = 0;
  }

  draw(game: Game, s: number, x: number, y: number, origin: Vec3, dt: number): void {
    const { combat } = game;
    const { track } = game.course;
    this.frames.clear();
    // Things a metre or two apart can share a frame. It saves a lot of maths.
    const at = (d: number): Frame => {
      const key = Math.round(d / 2);
      let f = this.frames.get(key);
      if (!f) this.frames.set(key, (f = track.frame(s + key * 2, game.route)));
      return f;
    };
    const place = (d: number, px: number, py: number, w: number, h: number, l: number): Box => {
      const f = at(d);
      const b = boxOnFrame(f, px, py, w, h, l);
      const rest = d - Math.round(d / 2) * 2;
      for (let i = 0; i < 3; i++) b[9 + i]! += f.forward[i]! * rest;
      return b;
    };
    for (const b of [this.solids, this.gems, this.glows, this.sheets]) b.begin();

    for (const e of combat.enemies) this.drawEnemy(e, game, place, origin);
    if (combat.boss) this.drawBoss(game, place, origin);

    for (const q of combat.shots) {
      const rocket = q.kind === 'rocket';
      const size = rocket ? 0.3 : q.kind === 'drone' ? 0.12 : 0.17;
      this.glows.add(place(q.d, q.x, q.y, size, size, rocket ? 1.6 : 4.2), origin, rocket ? COLOURS.rocket : COLOURS.yours);
    }
    for (const b of combat.bullets) {
      const pulse = 1.35 + 0.25 * Math.sin(game.time * 30);
      this.gems.add(place(b.d, b.x, b.y, pulse, pulse, pulse), origin, COLOURS.danger);
      this.glows.add(place(b.d, b.x, b.y, 0.5, 0.5, 0.5), origin, 0xffffff);
    }
    for (const p of combat.pickups) if (p.d > -1) this.gems.add(place(p.d, p.x, p.y, 0.5, 0.8, 0.5), origin, COLOURS.shard);

    this.drawBeams(game, place, origin);
    this.drawGate(game, s, track, origin);
    for (const p of combat.dronePlaces(game.time)) {
      this.solids.add(place(0, x + p.x, y + p.y, 0.5, 0.28, 0.8), origin, 0x33343f);
      this.glows.add(place(-0.45, x + p.x, y + p.y, 0.26, 0.16, 0.1), origin, COLOURS.yours);
    }
    if (combat.levels.ram > 0) this.drawRam(game, x, y, place, origin);

    for (const fx of combat.effects) this.burst(fx);
    combat.effects.length = 0;
    this.drawBits(dt, place, origin);
    this.shake = Math.max(0, this.shake - dt * 3);
    for (const b of [this.solids, this.gems, this.glows, this.sheets]) b.end();
  }

  private drawEnemy(e: Enemy, game: Game, place: Place, origin: Vec3): void {
    // Small ships are drawn larger than their hit boxes, to read on a phone.
    const k = e.kind === 'swarm' ? 1.35 : e.kind === 'shooter' ? 1.45 : e.kind === 'armoured' ? 1.15 : 1;
    const hit = e.flash > 0;
    const body = hit ? 0xffffff : COLOURS.enemy;
    const light = hit ? 0xffffff : COLOURS.enemyLight;
    const solid = (dx: number, dy: number, w: number, h: number, l: number, c: number, dz = 0): void =>
      this.solids.add(place(e.d + dz * k, e.x + dx * k, e.y + dy * k, w * k, h * k, l * k), origin, c);
    const glow = (dx: number, dy: number, w: number, h: number, l: number, c: number, dz = 0): void =>
      this.glows.add(place(e.d + dz * k, e.x + dx * k, e.y + dy * k, w * k, h * k, l * k), origin, c);
    // The eye turns yellow just before it fires.
    const warning = e.charge < WARN_SECONDS;
    const eye = warning ? COLOURS.danger : COLOURS.eye;
    const swell = warning ? 1.7 : 1;
    if (e.kind === 'swarm') {
      this.gems.add(place(e.d, e.x, e.y, 1.9 * k, 1.5 * k, 3 * k), origin, body);
      solid(-1, 0, 1.3, 0.16, 0.9, light, 0.5);
      solid(1, 0, 1.3, 0.16, 0.9, light, 0.5);
      glow(0, 0, 0.45, 0.45, 0.3, COLOURS.eye, -1.5);
    } else if (e.kind === 'shooter') {
      solid(0, 0, 1.7, 1.3, 2, body);
      solid(-1.6, 0.35, 1.7, 0.3, 1.1, light);
      solid(1.6, 0.35, 1.7, 0.3, 1.1, light);
      solid(0, -0.9, 0.35, 0.9, 1, light);
      glow(0, 0, 0.75 * swell, 0.75 * swell, 0.3, eye, -1.1);
    } else if (e.kind === 'armoured') {
      const left = e.hp / e.maxHp;
      solid(0, 0, 3.2, 3.4, 2.4, body);
      if (left > 0.6) solid(-1.35, 0, 1.2, 4.4, 1, light, -1.3);
      if (left > 0.3) solid(1.35, 0, 1.2, 4.4, 1, light, -1.3);
      solid(0, 2.2, 1.3, 1.1, 1.5, light);
      for (const n of [-1, 0, 1]) glow(0, n * 1.05, 0.7 * swell, 0.5 * swell, 0.3, eye, -1.4);
    } else if (e.kind === 'pod') {
      const side = Math.sign(e.homeX);
      solid(0, 0, 2.6, 6.5, 3, body);
      solid(side * 1.5, 2.6, 2.2, 1, 2, light);
      solid(side * 1.5, -2.6, 2.2, 1, 2, light);
      glow(0, 0, 1.1, 3.4 * clamp(e.hp / e.maxHp, 0.08, 1), 0.3, COLOURS.eye, -1.7);
    } else {
      solid(0, 0, 3.6, 3.6, 3, body);
      if (e.shut) for (const n of [-1, 1]) solid(0, n * 0.95, 3.9, 1.8, 0.6, light, -1.8);
      else {
        const size = 1.7 + 0.25 * Math.sin(game.time * 9);
        glow(0, 0, size, size, 0.4, COLOURS.eye, -1.8);
        glow(0, 0, size * 0.45, size * 0.45, 0.5, 0xffffff, -1.95);
      }
    }
  }

  /** The Warden's frame: a slow ring of slabs with long spikes. */
  private drawBoss(game: Game, place: Place, origin: Vec3): void {
    const b = game.combat.boss!;
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2 + b.age * 0.35;
      const r = 13;
      this.solids.add(place(b.d + 5, b.x + Math.cos(a) * r, b.y + Math.sin(a) * r, 2.6, 2.6, 2.6), origin, i % 2 ? COLOURS.enemy : COLOURS.enemyLight);
    }
    for (const [dx, dy, w, h] of [[0, 9, 1.6, 9], [0, -9, 1.6, 9], [-10, 0, 9, 1.2], [10, 0, 9, 1.2]] as const) {
      this.solids.add(place(b.d + 3, b.x + dx, b.y + dy, w, h, 2), origin, COLOURS.enemy);
    }
    if (b.age < 3 || b.dying > 0) this.solids.add(place(b.d, b.x, b.y, 4.5, 4.5, 3), origin, COLOURS.enemyLight);
  }

  /** An outlined pane fills up as a warning. Solid yellow bars mean it hurts. */
  private drawBeams(game: Game, place: Place, origin: Vec3): void {
    const pane = 12;
    const length = 12;
    for (const b of game.combat.beams) {
      const live = b.warn <= 0;
      const grow = live ? 1 : clamp(1 - b.warn / BEAM_WARN, 0.1, 1);
      const upright = b.axis === 'x';
      const w = upright ? LANE_X * 0.92 : LANE_X * 3;
      const h = upright ? LANE_Y * 3 : LANE_Y * 0.92;
      for (const lane of b.lanes) {
        const px = upright ? lane * LANE_X : 0;
        const py = upright ? 0 : lane * LANE_Y;
        if (live) {
          for (let d = 4; d < 70; d += length) {
            this.glows.add(place(d + length / 2, px, py, upright ? w * 0.4 : w, upright ? h * 0.12 : h * 0.22, length), origin, COLOURS.danger);
          }
        }
        const edge = live ? 0.3 : 0.14;
        for (const k of [-1, 1]) {
          this.glows.add(place(pane, px + (k * w) / 2, py, edge, h, 0.1), origin, COLOURS.danger);
          this.glows.add(place(pane, px, py + (k * h) / 2, w, edge, 0.1), origin, COLOURS.danger);
        }
        this.sheets.add(place(pane, px, py, w * (upright ? 1 : grow), h * (upright ? grow : 1), 0.1), origin, COLOURS.danger);
      }
    }
  }

  private drawGate(game: Game, s: number, track: Game['course']['track'], origin: Vec3): void {
    const gate = game.combat.gate;
    if (!gate) return;
    const f = track.frame(gate.s, game.route);
    const near = clamp(1 - (gate.s - s) / 420, 0, 1);
    const tall = LANE_Y * 3 + 1;
    for (const c of [-1, 0, 1]) {
      const on = game.column === c;
      const colour = gate.fusions[c + 1] ? COLOURS.fusion : COLOURS.gate;
      const thick = on ? 0.5 : 0.22;
      const w = LANE_X * 0.94;
      for (const k of [-1, 1]) {
        this.glows.add(boxOnFrame(f, c * LANE_X + (k * w) / 2, 0, thick, tall, thick), origin, colour);
        this.glows.add(boxOnFrame(f, c * LANE_X, (k * tall) / 2, w, thick, thick), origin, colour);
      }
      if (on && near > 0) this.sheets.add(boxOnFrame(f, c * LANE_X, 0, w, tall, 0.1), origin, colour);
    }
  }

  /** Ram shows as a wedge on the nose, bright when it is ready. */
  private drawRam(game: Game, x: number, y: number, place: Place, origin: Vec3): void {
    const { combat } = game;
    const everything = combat.fused('battering') && game.boost > 0.4;
    const ready = combat.ramCooldown <= 0;
    if (!ready && !everything) return;
    const colour = everything ? COLOURS.fusion : COLOURS.yours;
    const size = everything ? 1.5 : 1;
    for (const k of [-1, 1]) {
      this.glows.add(place(3.1, x + k * 0.75 * size, y - 0.1, 0.12, 0.7 * size, 0.9), origin, colour);
      this.glows.add(place(3.6, x + k * 0.35 * size, y - 0.1, 0.5, 0.1, 0.4), origin, colour);
    }
  }

  private burst(fx: Effect): void {
    const r = this.rng;
    const spec = {
      boom: { n: 9, colour: [0xffffff, COLOURS.danger, COLOURS.eye, COLOURS.enemyLight], speed: 13, size: 0.75, life: 0.55 },
      smash: { n: 14, colour: [0xffb68f, COLOURS.dust, 0xd98d6a], speed: 16, size: 1, life: 0.7 },
      hurt: { n: 12, colour: [COLOURS.danger, 0xffffff], speed: 12, size: 0.35, life: 0.45 },
      spark: { n: 2, colour: [COLOURS.yours], speed: 7, size: 0.24, life: 0.18 },
      clang: { n: 1, colour: [0xb9bccb], speed: 9, size: 0.25, life: 0.2 },
      collect: { n: 3, colour: [COLOURS.shard], speed: 6, size: 0.22, life: 0.3 },
    }[fx.kind];
    if (fx.kind === 'hurt') this.shake = 1;
    if (fx.kind === 'boom' && fx.size > 2) this.shake = Math.max(this.shake, 0.6);
    if (fx.kind === 'smash') this.shake = Math.max(this.shake, fx.d < 20 ? 0.45 : 0.15);
    const n = Math.round(spec.n * Math.max(1, fx.size * 0.8));
    for (let i = 0; i < n && this.bits.length < 260; i++) {
      const v = spec.speed * Math.sqrt(Math.max(1, fx.size));
      const life = spec.life * r.range(0.6, 1.2);
      this.bits.push({
        d: fx.d, x: fx.x, y: fx.y, vd: r.range(-v, v), vx: r.range(-v, v), vy: r.range(-v, v),
        size: spec.size * r.range(0.6, 1.3) * Math.max(1, fx.size * 0.7), life, full: life, colour: r.pick(spec.colour),
      });
    }
  }

  private drawBits(dt: number, place: Place, origin: Vec3): void {
    for (const b of this.bits) {
      b.life -= dt;
      b.d += b.vd * dt;
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      const size = b.size * clamp(b.life / b.full, 0, 1);
      if (b.d > -7) this.glows.add(place(b.d, b.x, b.y, size, size, size), origin, b.colour);
    }
    this.bits = this.bits.filter((b) => b.life > 0);
  }
}

type Place = (d: number, x: number, y: number, w: number, h: number, l: number) => Box;
