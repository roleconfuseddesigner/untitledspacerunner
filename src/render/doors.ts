import { DOOR_MAX, type Door } from '../sim/combat';
import { LANE_X, LANE_Y } from '../sim/course';
import { approach, clamp, lerp } from '../sim/maths';
import { joint, newPose, QUAD } from './parts';
import type { Stage } from './stage';

const COLOUR = { missiles: 0xa8ecff, bolts: 0xd6c8ff } as const;
const BEST = 0xffd75e;
const PLUM = 0x2a0f26;
const HALF_X = (LANE_X * 0.94) / 2;
const HALF_Y = (LANE_Y * 3) / 2;
const CORNER = 0.8;

/** Each number as one or two pen strokes, about two metres tall. */
const DIGITS: Record<number, readonly (readonly (readonly [number, number])[])[]> = {
  2: [[[-0.6, 0.6], [-0.25, 1], [0.3, 1], [0.6, 0.65], [0.55, 0.2], [-0.6, -1], [0.65, -1]]],
  3: [[[-0.6, 1], [0.6, 1], [0, 0.2], [0.5, 0], [0.62, -0.5], [0.25, -1], [-0.3, -1], [-0.62, -0.7]]],
  4: [[[0.3, -1], [0.3, 1], [-0.7, -0.4], [0.75, -0.4]]],
  5: [[[0.6, 1], [-0.5, 1], [-0.55, 0.12], [0.2, 0.18], [0.62, -0.2], [0.6, -0.65], [0.2, -1], [-0.6, -0.95]]],
};
const TIMES = [[[-0.35, -0.35], [0.35, 0.35]], [[-0.35, 0.35], [0.35, -0.35]]] as const;

/** A gate with a number on it. Shoot it to raise the number, then fly in. */
export class Doors {
  private readonly pose = newPose();
  private readonly part = newPose();
  private door: Door | null = null;
  private count = 0;
  private level = 0;
  /** 1 as the number rises, easing back to 0. */
  private pop = 0;

  constructor(private readonly stage: Stage) {}

  draw(door: Door | null, d: number, time: number, dt: number): void {
    if (door !== this.door) {
      this.door = door;
      this.count = door?.count ?? 0;
      this.level = 0;
      this.pop = 0;
    }
    if (!door || d < -3) return;
    if (door.count > this.count) {
      this.count = door.count;
      this.level = 0;
      this.pop = 1;
    }
    this.pop = Math.max(0, this.pop - dt * 3.2);
    const best = door.count >= DOOR_MAX;
    this.level += ((best ? 1 : door.fill) - this.level) * approach(dt, 0.05);

    const { stage, pose, part } = this;
    const { origin } = stage;
    const colour = best ? BEST : COLOUR[door.kind];
    const kick = this.pop ** 2;
    stage.at(pose, d, door.lane * LANE_X, 0);
    // A bright frame with cut corners, open in the middle like a clasp.
    const thick = 0.24 + 0.26 * kick + clamp(d / 500, 0, 0.35);
    for (const k of [-1, 1]) {
      stage.line(pose, k * HALF_X, -HALF_Y + CORNER, k * HALF_X, HALF_Y - CORNER, thick, colour);
      for (const n of [-1, 1]) {
        stage.line(pose, k * HALF_X, n * (HALF_Y - CORNER), k * (HALF_X - CORNER), n * HALF_Y, thick, colour);
        stage.line(pose, k * (HALF_X - CORNER), n * HALF_Y, k * 0.4, n * HALF_Y, thick, colour);
      }
    }
    // Dark glass, so the number stands out against a bright sky.
    stage.quads.add(joint(part, pose, 0, 0, -0.3), origin, HALF_X, HALF_Y, 1, PLUM, 0.55, QUAD.solid);
    stage.quads.add(pose, origin, HALF_X, HALF_Y, 1, colour, 0.75 + 0.25 * kick, QUAD.pane);
    // The light rises inside it as your shots land.
    if (this.level > 0.01) {
      const tall = HALF_Y * this.level;
      stage.quads.add(joint(part, pose, 0, tall - HALF_Y, 0), origin, HALF_X, tall, 1, colour, 0.26, QUAD.solid);
      if (!best) stage.line(pose, -HALF_X, 2 * tall - HALF_Y, HALF_X, 2 * tall - HALF_Y, 0.2, colour);
    }

    // Far away the number outgrows the gate, so it can be read in good time.
    const beat = 1 + 0.04 * Math.sin(time * 6) + 0.5 * kick;
    const size = 1.5 * (1 + clamp(d - 25, 0, 200) / 58) * beat;
    joint(part, pose, 0, 1.1, 0.5);
    const pen = 0.52 * size;
    const stroke = (points: readonly (readonly [number, number])[], x: number, y: number): void => {
      for (let i = 1; i < points.length; i++) {
        const a = points[i - 1]!, b = points[i]!;
        stage.line(part, (a[0] + x) * size, (a[1] + y) * size, (b[0] + x) * size, (b[1] + y) * size, pen, colour);
      }
    };
    for (const line of TIMES) stroke(line, -0.85, -0.45);
    for (const line of DIGITS[door.count] ?? []) stroke(line, 0.5, 0);
    this.sign(door, d, colour, time);
  }

  /** What it fires: one fat rocket with fins, or three bolts side by side. */
  private sign(door: Door, d: number, colour: number, time: number): void {
    const { stage, pose, part } = this;
    const { origin } = stage;
    const size = lerp(1, 1.5, clamp(d / 120, 0, 1));
    const y = -3.5 + 0.12 * Math.sin(time * 4);
    if (door.kind === 'missiles') {
      joint(part, pose, 0, y, 0.4, 0, -Math.PI / 2);
      stage.bolts.add(part, origin, 1.05 * size, 0.8 * size, 2.5 * size, colour);
      for (const k of [-1, 1]) stage.line(pose, k * 0.25 * size, y - 0.3 * size, k * 0.75 * size, y - 0.95 * size, 0.24 * size, colour);
    } else {
      for (const k of [-1, 0, 1]) {
        joint(part, pose, k * 0.75 * size, y + (k === 0 ? 0.25 : 0) * size, 0.4, 0, -Math.PI / 2);
        stage.bolts.add(part, origin, 0.55 * size, 0.5 * size, 2 * size, colour);
      }
    }
  }
}
