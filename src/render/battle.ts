import type * as THREE from 'three/webgpu';
import type { Effect, PowerId, Shot } from '../sim/combat';
import { BEAM_WARN } from '../sim/combat';
import { LANE_X, LANE_Y } from '../sim/course';
import type { Game } from '../sim/game';
import { clamp } from '../sim/maths';
import type { Vec3 } from '../sim/track';
import { PATHS } from '../sim/upgrades';
import { Blasts } from './blasts';
import { Doors } from './doors';
import { Enemies } from './enemies';
import { Carver, joint, newPose, type Parts, QUAD } from './parts';
import { CRIMSON } from './ship';
import { Stage } from './stage';
import { Warden } from './warden';

/** One colour per meaning, so a glance is enough. */
export const COLOURS = {
  yours: 0xc9fbff,
  bolt: 0x74dcff,
  rocket: 0x7ff0ff,
  shard: 0x6dffc4,
  danger: 0xffc21a,
} as const;

/** Each power-up has its own shape too, so colour is never the only clue. */
const POWERS: Record<PowerId, number> = {
  overdrive: 0xa8ecff,
  bubble: 0xc9b4ff,
  magnet: 0x6dffc4,
  nova: 0xffb3dc,
  repair: 0xffffff,
  missiles: 0xa8ecff,
  bolts: 0xd6c8ff,
};
const POWER_SEEN = 250;

/** A tiny cousin of your ship: dark hull, crimson engine, pale-blue lights. */
const drone = (): Carver => new Carver()
  .crystal([[-1.05, 0, 0], [-0.15, 0.3, 0.22], [0.5, 0.26, 0.2]], { colour: 0x2a2130, rim: 0 })
  .crystal([[0.44, 0.11, 0.09], [0.55, 0.09, 0.07]], { sides: 6, colour: CRIMSON, glow: true, rim: 0 })
  .pair((c, k) => {
    c.blade([0.2 * k, 0.02, -0.1], [1.0 * k, 0.26, 0.62], [0, 0.3, 1], 0.3, 0.07, { colour: 0x4b3746, rim: 0 });
    c.blade([0.34 * k, 0.11, -0.1], [0.92 * k, 0.29, 0.5], [0, 0.3, 1], 0.06, 0.05, { colour: COLOURS.yours, glow: true, rim: 0 });
  });

/** Draws enemies, shots, power-ups, the boss and explosions from the rules' state. */
export class Battle {
  private readonly stage: Stage;
  private readonly blasts: Blasts;
  private readonly enemies: Enemies;
  private readonly warden: Warden;
  private readonly doors: Doors;
  private readonly drones: Parts;
  private readonly pose = newPose();
  private readonly part = newPose();
  private traceTime = 0;
  /** Where the ship has just been, newest first, for the Phase after-image. */
  private wake: { x: number; y: number }[] = [];
  /** Camera kick, 0 to 1, set by hits and big explosions. */
  shake = 0;

  constructor(scene: THREE.Scene) {
    this.stage = new Stage(scene);
    this.blasts = new Blasts(this.stage);
    this.enemies = new Enemies(this.stage, this.blasts);
    this.warden = new Warden(this.stage, this.blasts);
    this.doors = new Doors(this.stage);
    this.drones = this.stage.part(3, drone().geometry());
  }

  reset(): void {
    this.blasts.reset();
    this.warden.reset();
    this.wake = [];
    this.shake = 0;
  }

  draw(game: Game, s: number, x: number, y: number, origin: Vec3, dt: number): void {
    const { combat } = game;
    const { stage } = this;
    stage.begin(game.course.track, game.route, s, origin, game.time);

    for (const e of combat.enemies) this.enemies.draw(e, dt);
    this.enemies.settle();
    this.shake = Math.max(this.shake, this.warden.draw(combat, dt));
    this.drawShots(combat.shots, combat.has('overdrive'), dt);
    this.drawPickups(game);
    if (combat.power) this.drawPower(combat.power.kind, combat.power.s - s, combat.power.x, combat.power.y, game.time);
    this.doors.draw(combat.door, (combat.door?.s ?? 0) - s, game.time, dt);
    this.drawDrones(game, x, y);
    this.drawShipEffects(game, x, y, dt);
    if (combat.levels.ram > 0) this.drawRam(game, x, y);

    for (const fx of combat.effects) this.burst(fx, game.speed);
    combat.effects.length = 0;
    this.blasts.draw(dt);
    this.drawBeams(game);
    // Last of the flat things, so enemy shots always show on top of them.
    this.drawBullets(game);
    this.shake = Math.max(0, this.shake - dt * 3);
    stage.end();
  }

  private burst(fx: Effect, speed: number): void {
    if (fx.kind === 'hurt') this.shake = 1;
    if (fx.kind === 'nova' || (fx.kind === 'boom' && fx.size > 2)) this.shake = Math.max(this.shake, 0.6);
    if (fx.kind === 'smash') this.shake = Math.max(this.shake, fx.d < 20 ? 0.45 : 0.15);
    this.blasts.add(fx, speed);
  }

  private drawShots(shots: readonly Shot[], strong: boolean, dt: number): void {
    const { stage, pose } = this;
    this.traceTime -= dt;
    const trace = this.traceTime < 0;
    if (trace) this.traceTime = 0.028;
    const k = strong ? 1.6 : 1;
    for (const q of shots) {
      stage.at(pose, q.d, q.x, q.y);
      if (q.kind === 'rocket') {
        stage.bolts.add(pose, stage.origin, 0.62, 0.62, 2.1, COLOURS.rocket);
        if (trace) this.blasts.trace(q.d - 1.2, q.x, q.y, COLOURS.rocket);
      } else {
        const w = (q.kind === 'drone' ? 0.22 : 0.3) * k;
        stage.bolts.add(pose, stage.origin, w, w, (q.kind === 'drone' ? 4.5 : 8) * (strong ? 1.25 : 1), strong ? COLOURS.yours : COLOURS.bolt);
      }
    }
  }

  /** Yellow with a dark edge and a halo, so they show on any background. */
  private drawBullets(game: Game): void {
    const { stage, pose } = this;
    const size = 1.3 + 0.1 * Math.sin(game.time * 30);
    // Farthest first, so the nearest one is always whole.
    const order = [...game.combat.bullets].sort((a, b) => b.d - a.d);
    for (const b of order) stage.quads.add(stage.facing(pose, b.d, b.x, b.y), stage.origin, size, size, 1, COLOURS.danger, 1, QUAD.orb);
  }

  private drawPickups(game: Game): void {
    const { stage, pose } = this;
    for (const p of game.combat.pickups) {
      if (p.d <= -1) continue;
      stage.at(pose, p.d, p.x, p.y + 0.1 * Math.sin(game.time * 4 + p.d * 0.2));
      // Turned in step along a line of them, so the sparkle runs down it.
      stage.gems.add(joint(pose, pose, 0, 0, 0, 0.12, 0, game.time * 4.2 + p.d * 0.08), stage.origin, 0.62, 0.72, 0.62, COLOURS.shard);
    }
  }

  /** One big medal of light on the track. Fly into it, nothing to read. */
  private drawPower(kind: PowerId, d: number, x: number, y: number, time: number): void {
    if (d < -4 || d > POWER_SEEN) return;
    const { stage, pose, part } = this;
    const { origin } = stage;
    const colour = POWERS[kind];
    // Grows in as it comes into view, and never quite sits still. Drawn
    // larger when far away, so there is time to line up with it.
    const size = clamp((POWER_SEEN - d) / 40, 0, 1) * (1 + Math.max(0, d) / 140) * (1 + 0.05 * Math.sin(time * 5));
    stage.facing(pose, d, x, y + 0.15 * Math.sin(time * 2.2));
    stage.quads.add(pose, origin, 1.1 * size, 17, 1, colour, 0.42 + 0.1 * Math.sin(time * 5), QUAD.glow);
    stage.quads.add(pose, origin, 3.7 * size, 3.7 * size, 1, colour, 1, QUAD.badge);
    // The sign swings from side to side, so its shape is always clear.
    joint(pose, pose, 0, 0, 0.35, 0, 0, Math.sin(time * 1.7) * 0.6);
    const line = (x0: number, y0: number, x1: number, y1: number, thick: number, c = colour): void =>
      stage.line(pose, x0 * size, y0 * size, x1 * size, y1 * size, thick * size, c);
    if (kind === 'overdrive') {
      for (const n of [-1, 0, 1]) for (const k of [-1, 1]) line(k * 0.95, n * 0.72 - 0.62, 0, n * 0.72 + 0.1, 0.42);
    } else if (kind === 'bubble') {
      stage.quads.add(pose, origin, 1.5 * size, 1.5 * size, 1, colour, 1.4, QUAD.bubble);
      stage.gems.add(joint(part, pose, 0, 0, 0, 0, 0, time * 3), origin, 0.75 * size, 0.6 * size, 0.75 * size, colour);
    } else if (kind === 'magnet') {
      const bend = 6;
      for (let i = 0; i < bend; i++) {
        const a = Math.PI * (1 + i / bend), b = Math.PI * (1 + (i + 1) / bend);
        line(Math.cos(a) * 0.85, Math.sin(a) * 0.85 - 0.1, Math.cos(b) * 0.85, Math.sin(b) * 0.85 - 0.1, 0.6);
      }
      for (const k of [-1, 1]) {
        line(k * 0.85, -0.1, k * 0.85, 0.65, 0.6);
        line(k * 0.85, 0.8, k * 0.85, 1.15, 0.64, 0xffffff);
      }
    } else if (kind === 'nova') {
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2 + time * 0.8;
        const long = i % 2 ? 1.0 : 1.7;
        // A bolt is fat at its near end, so point that end at the middle.
        joint(part, pose, -Math.sin(a) * long * 0.52, Math.cos(a) * long * 0.52, 0, a, Math.PI / 2);
        stage.bolts.add(part, origin, 0.75 * size, 0.75 * size, long * size, colour);
      }
      stage.quads.add(joint(part, pose, 0, 0, 0.4), origin, 0.9 * size, 0.9 * size, 1, 0xffffff, 1, QUAD.glow);
    } else {
      for (const [x0, y0, x1, y1] of [[0, 1.5, 1.2, 0], [1.2, 0, 0, -1.5], [0, -1.5, -1.2, 0], [-1.2, 0, 0, 1.5]] as const) line(x0, y0, x1, y1, 0.26);
      line(-0.52, 0, 0.52, 0, 0.46);
      line(0, -0.52, 0, 0.52, 0.46);
    }
  }

  private drawDrones(game: Game, x: number, y: number): void {
    const { stage, pose } = this;
    for (const p of game.combat.dronePlaces(game.time)) {
      stage.at(pose, 0, x + p.x, y + p.y);
      joint(pose, pose, 0, 0, 0, p.x * -0.12);
      this.drones.add(pose, stage.origin, 1, 1, 1);
      stage.bolts.add(joint(pose, pose, 0, 0, 1.15), stage.origin, 0.17, 0.13, 1.3 + 0.2 * Math.sin(game.time * 40), CRIMSON);
    }
  }

  /** What is running on the ship right now: a shield, a charge, a slip. */
  private drawShipEffects(game: Game, x: number, y: number, dt: number): void {
    const { combat } = game;
    const { stage, pose, part } = this;
    const { origin } = stage;
    if (dt > 0) {
      this.wake.unshift({ x, y });
      this.wake.length = Math.min(this.wake.length, 10);
    }
    const bubble = combat.powers.find((p) => p.kind === 'bubble');
    // It flickers for the last second and a half, as fair warning.
    if (bubble && (bubble.left > 1.5 || Math.sin(bubble.left * 28) > -0.2)) {
      const size = 2.75 + 0.06 * Math.sin(game.time * 6);
      stage.quads.add(stage.facing(pose, 0, x, y + 0.05), origin, size, size, 1, POWERS.bubble, 1, QUAD.bubble);
    }
    if (combat.levels.focus > 0 && combat.focus > 0.02) {
      const f = combat.focus;
      const size = 0.3 + 0.6 * f + (f >= 1 ? 0.1 * Math.sin(game.time * 22) : 0);
      stage.quads.add(stage.facing(pose, 2.9, x, y), origin, size, size, 1, COLOURS.yours, 0.35 + 0.65 * f, QUAD.glow);
      stage.quads.add(pose, origin, size * 0.45, size * 0.45, 1, 0xffffff, f, QUAD.glow);
    }
    if (combat.phasing > 0) {
      // Pale outlines of the ship, left where it has just been.
      for (const back of [3, 6, 9]) {
        const w = this.wake[back];
        if (!w) continue;
        stage.at(pose, -0.3 - back * 0.05, w.x, w.y);
        const size = 1 - back * 0.06;
        for (const k of [-1, 1]) {
          joint(part, pose, k * 0.95 * size, -0.05, 0.2, 0, 0, k * 0.85);
          stage.bolts.add(part, origin, 0.2 * size, 0.12, 3 * size, COLOURS.yours);
        }
      }
    }
  }

  /**
   * Ram shows as a wedge of light on the nose when it is ready. Battering ram
   * is a bigger one in the Tank colour, which thins out while it recovers.
   */
  private drawRam(game: Game, x: number, y: number): void {
    const { combat } = game;
    const { stage, pose, part } = this;
    const everything = combat.fused('battering');
    if (combat.ramCooldown > 0 && !everything) return;
    const colour = everything ? PATHS.tank.colour : COLOURS.yours;
    const size = everything ? 1.45 : 1;
    const thick = 0.34 * clamp(1 - combat.ramCooldown, 0.25, 1) * (1 + 0.06 * Math.sin(game.time * 12));
    stage.at(pose, 3.4, x, y - 0.05);
    for (let i = 0; i < (everything ? 2 : 1); i++) {
      for (const k of [-1, 1]) {
        // Two swept edges meet at a point ahead of the nose.
        joint(part, pose, k * 0.62 * size, 0, 0.35 + i * 1.1, 0, 0, k * 0.62);
        stage.bolts.add(part, stage.origin, thick, thick, 2.5 * size, colour);
      }
    }
    joint(part, pose, 0, 0, -0.35 * size);
    stage.bolts.add(part, stage.origin, thick, thick, 1.5 * size, colour);
  }

  /** An outlined pane fills up as a warning. Solid yellow bars mean it hurts. */
  private drawBeams(game: Game): void {
    const { stage, pose } = this;
    const pane = 12;
    const step = 6;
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
          for (let d = 4; d < 70; d += step) {
            // Pulses race along it, so it reads as energy and not as a wall.
            const pulse = 1 + 0.16 * Math.sin(d * 0.9 + game.time * 45);
            for (const n of [-1, 0, 1]) {
              // A row is three beams side by side. A column is one with a
              // thin one above and below, so you can still see past it.
              const thick = (upright && n !== 0 ? 0.6 : 1.6) * pulse;
              stage.at(pose, d + step / 2, upright ? px : n * LANE_X, upright ? n * LANE_Y : py);
              stage.bars.add(pose, stage.origin, upright ? thick : thick * 1.5, upright ? thick : thick * 0.55, step * 1.01, COLOURS.danger, 0.4);
            }
          }
        }
        stage.at(pose, pane, px, py);
        const edge = live ? 0.42 : 0.2;
        const hw = w / 2, hh = h / 2;
        for (const k of [-1, 1]) {
          stage.line(pose, k * hw, -hh, k * hw, hh, edge, COLOURS.danger, 0.75);
          stage.line(pose, -hw, k * hh, hw, k * hh, edge, COLOURS.danger, 0.75);
        }
        stage.quads.add(pose, stage.origin, hw * (upright ? 1 : grow), hh * (upright ? grow : 1), 1, COLOURS.danger, live ? 1.2 : 1, QUAD.alarm);
      }
    }
  }
}
