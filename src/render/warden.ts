import type { Boss, Combat, Enemy } from '../sim/combat';
import { LANE_X } from '../sim/course';
import { clamp, easeOut, lerp, smoothstep } from '../sim/maths';
import type { Blasts } from './blasts';
import { CORAL } from './enemies';
import { Carver, joint, newPose, type Parts, PLATE, QUAD } from './parts';
import type { Stage } from './stage';

/** The rules place the arms and the core this far in front of the body. */
const FRONT = 3;
/** When the arms and the core come alive, in seconds after it appears. */
const AWAKE = 2.6;

/**
 * Great blades behind the body: angle from up, length, half width. They come
 * in groups, a crown, two wings and a keel, so the outline stays simple.
 */
const FAN = [
  [0, 29, 2.3], [0.2, 21, 1.6], [-0.2, 23, 1.6], [0.44, 14, 1.3], [-0.44, 15, 1.3],
  [1.3, 22, 1.8], [-1.3, 22, 1.8], [1.62, 16, 1.5], [-1.62, 16, 1.5],
  [2.88, 16, 1.4], [-2.88, 17, 1.4], [Math.PI, 27, 2.1],
] as const;

/** Thin broken rings: radius, roll, tip, turn, speed, where the pieces sit. */
const RINGS = [
  { r: 17, roll: 0.14, tip: 1.22, yaw: 0, speed: 0.2, arcs: [0, 1.62, 3.9] },
  { r: 15, roll: 0, tip: 0.12, yaw: 0.2, speed: -0.16, arcs: [0.3, 2.5, 4.2] },
  { r: 24, roll: -0.42, tip: -1.1, yaw: 0.1, speed: 0.1, arcs: [0, 2, 3.6] },
] as const;
/** How much of a turn each piece covers, in radians. */
const ARC = 1.45;

/** The body: a faceted knot of dark crystal with a deep socket for its eye. */
const hub = (): Carver => new Carver()
  .crystal([[-8, 1.6, 1.8], [-3.6, 5.6, 6.6], [-0.8, 6.3, 7.6], [1, 4.8, 5.6], [1.7, 3.5, 3.9]], { sides: 8, rim: 0.14 })
  .crystal([[1.2, 3.5, 3.9], [2.4, 3.1, 3.3], [2.9, 2.75, 2.9]], { sides: 8, colour: 0x1b0c20, rim: 0.12 })
  .blade([0, 4.6, 0.2], [0, 15, -1.6], [1, 0, 0], 1.9, 1.1, { colour: PLATE, rim: 0.13 })
  .blade([0, -4.8, 0.2], [0, -14.5, -1.6], [1, 0, 0], 1.7, 1, { colour: PLATE, rim: 0.13 })
  .pair((c, k) => {
    c.blade([2.6 * k, 5, 0], [5.6 * k, 12, -2.4], [1, -0.35 * k, 0], 1.1, 0.8, { rim: 0.13 });
    c.blade([2.6 * k, -5, 0], [5.2 * k, -11.5, -2.4], [1, 0.35 * k, 0], 1, 0.8, { rim: 0.13 });
    // Shoulders that carry the arms.
    c.blade([3.6 * k, 2.6, 0.2], [9.8 * k, 4.4, -1.8], [-0.2 * k, 1, 0], 1.1, 0.8, { colour: PLATE, rim: 0.13 });
    c.blade([3.6 * k, -2.6, 0.2], [9.8 * k, -4.4, -1.8], [0.2 * k, 1, 0], 1.1, 0.8, { colour: PLATE, rim: 0.13 });
  });

/** One arm: a pair of long hooks around a slot. The same either way up. */
const arm = (): Carver => {
  const c = new Carver()
    .crystal([[-4.1, 0.3, 0.3], [-3, 1.35, 1.1], [0, 1.75, 1.35], [3, 1.35, 1.1], [4.1, 0.3, 0.3]], { sides: 6, rim: 0.11, place: ([x, y, z]) => [x + 0.2, z, y] })
    .crystal([[-3, 0, 0], [-2.3, 0.72, 0.2], [2.3, 0.72, 0.2], [3, 0, 0]], { colour: 0x4d1026, glow: true, rim: 0.1, place: ([x, y, z]) => [x, z, y + 1.3] })
    .blade([1.5, 0, -0.2], [5.4, 0, -1.8], [0, 1, 0], 1.1, 0.7, { colour: PLATE, rim: 0.11 });
  for (const n of [-1, 1]) {
    c.blade([1.15, 2.3 * n, -0.1], [3.1, 8.6 * n, -1.6], [1, -0.3 * n, 0], 0.85, 0.6, { colour: PLATE, rim: 0.11 });
    c.blade([-0.1, 3.1 * n, 0.3], [-1.3, 6.2 * n, 1.1], [1, 0.3 * n, 0], 0.5, 0.42, { rim: 0.1 });
  }
  return c;
};

/** A slice of a ring one metre in radius. */
const arc = (): Carver => {
  const sections = Array.from({ length: 13 }, (_, i): readonly [number, number, number] => {
    const t = i / 12;
    const w = 0.006 + 0.022 * Math.sin(t * Math.PI) ** 0.5;
    return [t * ARC, w, w * 0.6];
  });
  return new Carver().crystal(sections, {
    colour: PLATE, rim: 0.005, place: ([x, y, z]) => [(1 + x) * Math.cos(z), (1 + x) * Math.sin(z), y],
  });
};

interface Arm {
  alive: boolean;
  /** Seconds since it broke off, or -1. */
  fall: number;
}
const whole = (): [Arm, Arm] => [{ alive: true, fall: -1 }, { alive: true, fall: -1 }];

/** The first boss: a colossal crystal with two arms and one great eye. */
export class Warden {
  private readonly hubs: Parts;
  private readonly arms: Parts;
  private readonly arcs: Parts;
  private readonly root = newPose();
  private readonly limb = newPose();
  private readonly tip = newPose();
  private boss: Boss | null = null;
  private open = 0;
  private sides = whole();
  private smoke = 0;
  private roared = false;

  constructor(private readonly stage: Stage, private readonly blasts: Blasts) {
    this.hubs = stage.part(1, hub().geometry());
    this.arms = stage.part(2, arm().geometry());
    this.arcs = stage.part(9, arc().geometry());
  }

  reset(): void {
    this.boss = null;
  }

  /** Returns how hard to kick the camera, 0 to 1. */
  draw(combat: Combat, dt: number): number {
    const b = combat.boss;
    if (!b) return this.finish();
    if (b !== this.boss) {
      this.boss = b;
      this.open = 0;
      this.roared = false;
      this.sides = whole();
    }
    let core: Enemy | undefined;
    const pods: [Enemy | undefined, Enemy | undefined] = [undefined, undefined];
    for (const e of combat.enemies) {
      if (e.kind === 'core') core = e;
      else if (e.kind === 'pod') pods[e.homeX < 0 ? 0 : 1] = e;
    }
    // Folded like a bud while it is far away. It opens as it arrives.
    const wake = easeOut((b.age - 1.1) / 1.9);
    const dead = b.dying > 0 ? clamp(1 - b.dying / 2, 0, 1) : 0;

    const { stage } = this;
    joint(this.root, stage.at(this.root, b.d, b.x, b.y), 0, 0, 0, Math.sin(b.age * 0.5) * 0.03 + dead * dead * 0.5, dead * 0.35);
    this.hubs.add(this.root, stage.origin, 1, 1, 1);
    this.drawFan(b, wake, dead);
    this.drawRings(b, wake, dead);
    this.drawArms(b, pods, dt, wake, dead);
    this.drawEye(b, core, dt, dead);

    if (this.roared || b.age < AWAKE) return 0;
    this.roared = true;
    return 0.55;
  }

  /** Behind the body, so it can never hide a shot. */
  private drawFan(b: Boss, wake: number, dead: number): void {
    const { stage } = this;
    FAN.forEach(([angle, long, wide], i) => {
      const rest = Math.abs(angle) > Math.PI / 2 ? Math.PI * Math.sign(angle) : 0;
      const breathe = Math.sin(b.age * 0.8 + i * 1.3) * 0.02;
      const a = lerp(lerp(rest, angle, 0.18), angle, wake) + breathe;
      // As it dies each blade drifts away and turns over.
      const gone = dead * dead;
      const out = 4 + gone * (12 + (i % 4) * 5);
      joint(this.limb, this.root, -Math.sin(a) * out, Math.cos(a) * out, -3 - (i % 3), a + gone * (i % 2 ? 0.9 : -0.8), -0.2 - dead * (i % 3) * 0.5);
      stage.blades.add(this.limb, stage.origin, wide, (long / 10) * (0.55 + 0.45 * wake), wide, 0xffffff, long > 18 ? -0.2 : -0.12);
    });
  }

  private drawRings(b: Boss, wake: number, dead: number): void {
    RINGS.forEach((ring, n) => {
      joint(this.limb, this.root, 0, 0, -4, ring.roll, ring.tip + Math.sin(b.age * 0.35 + n) * 0.05, ring.yaw);
      ring.arcs.forEach((start, i) => {
        const a = start + b.age * ring.speed;
        const gone = dead * dead;
        const out = gone * (10 + i * 5);
        const r = ring.r * (0.25 + 0.75 * wake);
        joint(this.tip, this.limb, Math.cos(a + ARC / 2) * out, Math.sin(a + ARC / 2) * out, 0, a, gone * (i - 2) * 0.6);
        this.arcs.add(this.tip, this.stage.origin, r, r, r, 0xffffff, -0.25 - n * 0.06);
      });
    });
  }

  private drawArms(b: Boss, pods: readonly (Enemy | undefined)[], dt: number, wake: number, dead: number): void {
    const { stage, blasts } = this;
    const { origin } = stage;
    this.sides.forEach((state, i) => {
      const side = i === 0 ? -1 : 1;
      const pod = pods[i];
      if (state.alive && !pod && (b.age > AWAKE + 0.3 || dead > 0)) {
        state.alive = false;
        state.fall = 0;
        for (const n of [-1, 1]) blasts.breakOff(b.d - FRONT, b.x + side * LANE_X, b.y + 2 * n, side, n, 1.6);
      }
      if (state.fall >= 0) state.fall += dt;
      const t = Math.max(0, state.fall);
      if (t > 1.5) return;
      if (pod) stage.at(this.limb, pod.d, pod.x, pod.y);
      else joint(this.limb, this.root, side * (LANE_X * lerp(0.55, 1, wake) + t * 9), 3 * t - 17 * t * t, FRONT - 6 * t);
      // Half a turn makes the same arm fit the other side.
      joint(this.limb, this.limb, 0, 0, 0, (side > 0 ? 0 : Math.PI) - side * 1.5 * t, 0.9 * t);
      const size = lerp(0.8, 1, wake);
      // They are hit many times a second, so the flash is pale, not blank.
      this.arms.add(this.limb, origin, size, size, size, 0xffffff, pod && pod.flash > 0 ? 0.6 : 0);
      if (!pod) return;
      // The bright part of the slot is its health. Empty means it breaks.
      const left = clamp(pod.hp / pod.maxHp, 0.06, 1);
      const beat = 1 + 0.08 * Math.sin(b.age * 7 + i * 2);
      joint(this.tip, this.limb, 0, 0, 1.55, 0, -Math.PI / 2);
      stage.bars.add(this.tip, origin, 1.35 * beat, 0.7, 4.9 * left, CORAL);
      joint(this.tip, this.limb, 0, 0, 1.75);
      stage.quads.add(this.tip, origin, 2.3 * beat, 1.6 + 2.9 * left, 1, CORAL, 0.55, QUAD.glow);
    });
    // Broken shoulders keep smoking.
    if ((this.smoke -= dt) > 0 || dead > 0) return;
    this.smoke = 0.13;
    this.sides.forEach((state, i) => {
      if (!state.alive) blasts.smoulder(b.d - 1.5, b.x + (i === 0 ? -1 : 1) * 5.6, b.y + 1.5, 0.75);
    });
  }

  private drawEye(b: Boss, core: Enemy | undefined, dt: number, dead: number): void {
    const { stage } = this;
    const { origin } = stage;
    const flash = core && core.flash > 0 ? 1 : 0;
    const want = (core && !core.shut) || dead > 0 ? 1 : 0;
    this.open += clamp(want - this.open, -dt * 3.2, dt * 3.2);
    const open = smoothstep(0, 1, this.open);
    if (open > 0.02) {
      const size = open * (1 + dead * 0.6 + (dead > 0 ? 0.12 * Math.sin(b.age * 60) : 0));
      joint(this.tip, this.root, 0, 0, FRONT + 0.15);
      stage.quads.add(this.tip, origin, 6.2 * size, 6.2 * size, 1, CORAL, 0.6, QUAD.glow);
      stage.quads.add(this.tip, origin, 3.35 * size, 3.35 * size, 1, flash || dead > 0.55 ? 0xffffff : CORAL, 1, QUAD.iris);
    }
    // Six shutters meet over the eye, then slide out and fold back.
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + 0.26 + open * 0.35;
      const r = lerp(1.45, 4.15, open) + dead * dead * (9 + i * 2);
      joint(this.tip, this.root, -Math.sin(a) * r, Math.cos(a) * r, FRONT + 0.5 - open * 0.4, a + dead * i, lerp(-0.12, 0.62, open) + dead * 2);
      stage.plates.add(this.tip, origin, 1.18, 1.5, 0.9, i % 2 ? 0xffffff : 0xd8c8e8, flash);
    }
  }

  /** The last flash, once the rules have let it go. */
  private finish(): number {
    const b = this.boss;
    if (!b) return 0;
    this.boss = null;
    for (const [dx, dy, size] of [[0, 0, 6], [-5, 4, 2.4], [5, 3, 2.4], [-3, -5, 2.4], [4, -4, 2.4]] as const) {
      this.blasts.add({ kind: 'boom', d: b.d, x: b.x + dx, y: b.y + dy, size }, 0);
    }
    return 1;
  }
}
