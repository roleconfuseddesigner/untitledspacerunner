import { CARGO_SECONDS, WARN_SECONDS, type Enemy } from '../sim/combat';
import { clamp } from '../sim/maths';
import type { Blasts } from './blasts';
import { Carver, joint, newPose, type Parts, PLATE, QUAD, SHELL } from './parts';
import type { Stage } from './stage';

/** An enemy's eye, and anything else you should shoot. */
export const CORAL = 0xff5a3c;
const DANGER = 0xffc21a;

/** Green always means "collect this". */
const PRIZE = 0x6dffc4;
const RING_BARS = 28;

/** What the drawing remembers about each enemy, to give it weight. */
interface Memory {
  x: number;
  y: number;
  roll: number;
  spin: number;
  plates: number;
}

/** A small swept dart: a beak, two raised wings and two short fins. */
const dart = (): Carver => new Carver()
  .crystal([[-2.1, 0, 0], [-0.5, 0.62, 0.55], [0.7, 0.72, 0.62], [1.5, 0.46, 0.42]])
  .pair((c, k) => {
    c.blade([0.4 * k, 0.1, 0.3], [2.35 * k, 1.05, -1.7], [-0.45 * k, 0.8, 0.5], 0.42, 0.16, { colour: PLATE });
    c.blade([0.35 * k, -0.25, 0.2], [1.15 * k, -1.35, -1.1], [0.8 * k, 0.45, 0.2], 0.28, 0.14);
  });

/** A hovering gem with a hooded brow. Its blades are separate, so they turn. */
const sentinel = (): Carver => new Carver()
  .crystal([[-1.9, 0, 0], [-0.7, 1.45, 1.25], [0.5, 1.6, 1.35], [1.35, 1.0, 0.85]], { sides: 6 })
  .blade([0, 0.95, 0.9], [0, 2.7, -0.9], [1, 0, 0], 0.62, 0.3, { colour: PLATE })
  .pair((c, k) => c.blade([0.75 * k, 0.75, 1.0], [2.0 * k, 0.9, -0.2], [0, 1, 0.3], 0.3, 0.22, { colour: PLATE }));

/** A heavy block with horns. Hot seams show once its plates have gone. */
const hulk = (): Carver => {
  const c = new Carver()
    .crystal([[-2.2, 0.9, 1.1], [-1.1, 1.9, 2.2], [0.6, 1.95, 2.3], [1.35, 1.35, 1.75]], { sides: 8, colour: 0x3b1f38, rim: 0.1 })
    .blade([0, -1.9, 0.2], [0, -4.0, -0.9], [1, 0, 0], 0.7, 0.45, { rim: 0.1 });
  return c.pair((_, k) => {
    c.blade([1.1 * k, 1.7, 0.2], [1.75 * k, 4.0, -1.1], [1, 0, 0], 0.55, 0.4, { colour: SHELL, rim: 0.1 });
    c.blade([1.6 * k, 0, 0], [3.3 * k, -0.7, -1.3], [0, 1, 0], 0.7, 0.4, { colour: SHELL, rim: 0.1 });
    for (const n of [-1, 1]) c.blade([0.75 * k, 0.25 * n, 1.5], [1.45 * k, 1.7 * n, 1.02], [k, 0, 0], 0.13, 0.08, { colour: CORAL, glow: true, rim: 0 });
  });
};

/** One of four pale petals that close around a capsule's green heart. */
const petal = (): Carver => new Carver()
  .crystal([[-2.3, 0, 0, 0, -0.75], [-1, 0.5, 0.2, 0, 0], [0, 0.68, 0.24, 0, 0.2], [1, 0.5, 0.2, 0, 0], [2.3, 0, 0, 0, -0.75]], {
    colour: 0x9a8cc8, rim: 0.09, rimColour: 0xc9ffe9, place: ([x, y, z]) => [x, z, y],
  })
  .crystal([[-0.9, 0, 0], [0, 0.13, 0.1], [0.9, 0, 0]], { colour: PRIZE, glow: true, rim: 0, place: ([x, y, z]) => [x, z, y + 0.42] });

/** Dark shells around a hot eye. Everything here is drawn from the rules' state. */
export class Enemies {
  private readonly darts: Parts;
  private readonly sentinels: Parts;
  private readonly hulks: Parts;
  private readonly petals: Parts;
  private cargo: Enemy | null = null;
  private readonly memory = new WeakMap<Enemy, Memory>();
  private readonly body = newPose();
  private readonly limb = newPose();

  constructor(private readonly stage: Stage, private readonly blasts: Blasts) {
    this.darts = stage.part(40, dart().geometry());
    this.sentinels = stage.part(8, sentinel().geometry());
    this.hulks = stage.part(4, hulk().geometry());
    this.petals = stage.part(8, petal().geometry());
  }

  draw(e: Enemy, dt: number): void {
    let m = this.memory.get(e);
    if (!m) this.memory.set(e, (m = { x: e.x, y: e.y, roll: 0, spin: e.id, plates: 4 }));
    if (dt > 0) {
      // Lean into sideways moves.
      const lean = clamp(((e.x - m.x) / dt) * -0.05, -0.6, 0.6);
      m.roll += (lean - m.roll) * Math.min(1, dt * 9);
    }
    m.x = e.x;
    m.y = e.y;
    if (e.kind === 'swarm') this.drawDart(e);
    else if (e.kind === 'shooter') this.drawSentinel(e, m, dt);
    else if (e.kind === 'armoured') this.drawHulk(e, m);
    else if (e.kind === 'cargo') this.drawCargo(e, m);
  }

  /** Call once all are drawn. Cracked cargo bursts with treasure. */
  settle(): void {
    const c = this.cargo;
    if (!c || (c.hp > 0 && c.leaving < 1)) return;
    if (c.hp <= 0) this.blasts.treasure(c.d, c.x, c.y);
    this.cargo = null;
  }

  /** Not an enemy: pale, slow and glowing green. The ring is its time left. */
  private drawCargo(e: Enemy, m: Memory): void {
    const { stage, body, limb } = this;
    const { origin } = stage;
    if (e.hp > 0) this.cargo = e;
    const hurt = 1 - clamp(e.hp / e.maxHp, 0, 1);
    const flash = e.flash > 0 ? 1 : 0;
    joint(body, stage.at(body, e.d, e.x, e.y + 0.25 * Math.sin(e.age * 2)), 0, 0, 0, m.roll * 0.6);
    stage.quads.add(body, origin, 4.4, 4.4, 1, PRIZE, 0.5 + 0.35 * hurt, QUAD.glow);
    // Petals open wider with every hit, so you can see it giving way.
    const wide = 0.85 + 0.85 * hurt + flash * 0.12;
    for (let i = 0; i < 4; i++) {
      const a = e.age * 0.9 + (i * Math.PI) / 2;
      joint(limb, body, Math.sin(a) * wide, 0, Math.cos(a) * wide, 0, 0, a);
      joint(limb, limb, 0, 0, 0, 0, -0.3 * hurt);
      this.petals.add(limb, origin, 1, 0.95, 1, 0xffffff, flash);
    }
    joint(limb, body, 0, 0, 0, 0, 0, e.age * 3);
    const heart = 1.45 + 0.35 * hurt + 0.08 * Math.sin(e.age * 9);
    stage.gems.add(limb, origin, heart, heart * 1.1, heart, PRIZE);
    const left = clamp(1 - e.age / CARGO_SECONDS, 0, 1);
    // It blinks for the last two seconds.
    if (e.leaving > 0 || (e.age > CARGO_SECONDS - 2 && Math.sin(e.age * 22) < -0.3)) return;
    stage.facing(limb, e.d, e.x, e.y);
    const r = 3;
    for (let i = 0; i < Math.ceil(left * RING_BARS); i++) {
      // Drains clockwise from the top.
      const a = (i / RING_BARS) * Math.PI * 2, b = ((i + 0.86) / RING_BARS) * Math.PI * 2;
      stage.line(limb, -Math.sin(a) * r, Math.cos(a) * r, -Math.sin(b) * r, Math.cos(b) * r, 0.2, 0xd8fff0);
    }
  }

  private eye(x: number, y: number, z: number, size: number, colour: number): void {
    this.stage.quads.add(joint(this.limb, this.body, x, y, z), this.stage.origin, size, size, 1, colour, 1, QUAD.eye);
  }

  private drawDart(e: Enemy): void {
    const { stage } = this;
    // Its path is a wave, so bank and dive with the slope of that wave.
    const roll = -Math.cos(e.age * 2 + e.phase) * 0.55;
    const dive = Math.sin(e.age * 1.7 + e.phase) * 0.22;
    joint(this.body, stage.at(this.body, e.d, e.x, e.y), 0, 0, 0, roll, dive);
    // Shrinks away once past you, so it never blocks the camera.
    const k = clamp(1 + (e.d + 1) / 5, 0, 1);
    if (k === 0) return;
    this.darts.add(this.body, stage.origin, k, k, k, 0xffffff, e.flash > 0 ? 1 : 0);
    this.eye(0, 0, 1.62 * k, 0.78 * k, CORAL);
  }

  private drawSentinel(e: Enemy, m: Memory, dt: number): void {
    const { stage } = this;
    const flash = e.flash > 0 ? 1 : 0;
    // 0 at rest, 1 as it fires. Its eye turns yellow and its blades race.
    const ready = clamp(1 - e.charge / WARN_SECONDS, 0, 1);
    const warning = e.charge < WARN_SECONDS;
    m.spin += dt * (1.5 + ready * 11);
    joint(this.body, stage.at(this.body, e.d, e.x, e.y + Math.sin(e.age * 2.4 + e.id) * 0.18), 0, 0, 0, m.roll, 0.08 * Math.sin(e.age * 1.7));
    this.sentinels.add(this.body, stage.origin, 1, 1, 1, 0xffffff, flash);
    for (let i = 0; i < 4; i++) {
      const a = m.spin + (i * Math.PI) / 2;
      const r = 1.35 + ready * 0.35;
      joint(this.limb, this.body, -Math.sin(a) * r, Math.cos(a) * r, -0.5, a, -0.25 + ready * 0.4);
      stage.blades.add(this.limb, stage.origin, 0.46, 0.2, 0.5, 0xffffff, flash);
    }
    this.eye(0, 0, 1.5, 1.05 * (warning ? 1.35 + ready * 0.45 : 1), warning ? DANGER : CORAL);
  }

  private drawHulk(e: Enemy, m: Memory): void {
    const { stage } = this;
    const flash = e.flash > 0 ? 1 : 0;
    const warning = e.charge < WARN_SECONDS;
    const ready = clamp(1 - e.charge / WARN_SECONDS, 0, 1);
    joint(this.body, stage.at(this.body, e.d, e.x, e.y), 0, 0, 0, m.roll * 0.4, 0.05 * Math.sin(e.age * 1.3));
    this.hulks.add(this.body, stage.origin, 1, 1, 1, 0xffffff, flash);
    // One plate goes at each fifth of its health, so progress is easy to see.
    const plates = Math.min(4, Math.max(0, Math.ceil((e.hp / e.maxHp) * 5) - 1));
    const spots = [[-1, 1], [1, -1], [1, 1], [-1, -1]] as const;
    spots.forEach(([kx, ky], i) => {
      if (i < plates) {
        joint(this.limb, this.body, kx * 1.42, ky * 1.32, 1.25, kx * ky * -0.16, ky * -0.16, kx * 0.42);
        stage.plates.add(this.limb, stage.origin, 0.92, 1.42, 1.15, 0xffffff, flash);
      } else if (i < m.plates) this.blasts.breakOff(e.d - 1.5, e.x + kx * 1.4, e.y + ky * 1.3, kx, ky, 1.3);
    });
    m.plates = Math.min(m.plates, plates);
    const size = 0.72 * (warning ? 1.3 + ready * 0.4 : 1);
    for (const n of [-1, 0, 1]) this.eye(0, n * 1.2, 1.5 + (n === 0 ? 0.25 : 0), size, warning ? DANGER : CORAL);
  }
}
