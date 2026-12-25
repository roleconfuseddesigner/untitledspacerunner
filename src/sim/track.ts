import { Rng, subSeed } from './rng';
import { clamp, smoothstep } from './maths';

export type Vec3 = [number, number, number];
/** 0 is the shared track, -1 the left route, 1 the right route. */
export type Route = -1 | 0 | 1;

export interface Fork {
  start: number;
  end: number;
}

export interface Frame {
  pos: Vec3;
  forward: Vec3;
  right: Vec3;
  up: Vec3;
}

const STEP = 2;
const FORK_SIDE = 60;
const FORK_HEIGHT = 16;
const BANK = 85;

/**
 * The invisible track: a smooth 3D curve. Everything in the game is placed by
 * "how far along" (s) and "how far off centre" (x, y), and only turned into
 * world positions here.
 */
export class Track {
  private readonly yawPhase: [number, number];
  private readonly pitchPhase: [number, number];
  private readonly points: Vec3[] = [[0, 0, 0]];

  constructor(seed: number, readonly fork: Fork) {
    const rng = new Rng(subSeed(seed, 1));
    this.yawPhase = [rng.range(0, 6.28), rng.range(0, 6.28)];
    this.pitchPhase = [rng.range(0, 6.28), rng.range(0, 6.28)];
  }

  /** Heading of the shared track in radians. Positive turns right. */
  yaw(s: number): number {
    const ease = smoothstep(0, 350, s);
    return ease * (0.45 * Math.sin(s * 0.0042 + this.yawPhase[0]) + 0.12 * Math.sin(s * 0.0105 + this.yawPhase[1]));
  }

  /** Slope of the shared track in radians. Negative is a dive. */
  pitch(s: number): number {
    const ease = smoothstep(0, 250, s);
    return ease * (0.2 * Math.sin(s * 0.007 + this.pitchPhase[0]) + 0.1 * Math.sin(s * 0.0146 + this.pitchPhase[1]));
  }

  /** How far apart the routes are at s: 0 joined, 1 fully separate. */
  split(s: number): number {
    const { start, end } = this.fork;
    const ease = (end - start) * 0.45;
    return smoothstep(start, start + ease, s) * (1 - smoothstep(end - ease, end, s));
  }

  /** Gap in metres between the two route centres. */
  separation(s: number): number {
    return 2 * FORK_SIDE * this.split(s);
  }

  /** Bank angle in radians. Positive leans right, into a right turn. */
  bank(s: number, route: Route): number {
    const d = 6;
    const turn = (this.heading(s + d, route) - this.heading(s - d, route)) / (2 * d);
    return clamp(turn * BANK, -0.6, 0.6);
  }

  private heading(s: number, route: Route): number {
    return this.yaw(s) + (route === 0 ? 0 : Math.atan(route * FORK_SIDE * this.splitSlope(s)));
  }

  private splitSlope(s: number): number {
    return (this.split(s + 1) - this.split(s - 1)) / 2;
  }

  private base(s: number): Vec3 {
    if (s <= 0) return [0, 0, -s];
    const i = Math.floor(s / STEP);
    while (this.points.length < i + 2) {
      const n = this.points.length - 1;
      const p = this.points[n]!;
      const mid = (n + 0.5) * STEP;
      const yaw = this.yaw(mid);
      const pitch = this.pitch(mid);
      this.points.push([
        p[0] + Math.sin(yaw) * Math.cos(pitch) * STEP,
        p[1] + Math.sin(pitch) * STEP,
        p[2] - Math.cos(yaw) * Math.cos(pitch) * STEP,
      ]);
    }
    const a = this.points[i]!;
    const b = this.points[i + 1]!;
    const t = s / STEP - i;
    return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  }

  /** World frame at s. `bankScale` lets the camera lean less than the track. */
  frame(s: number, route: Route = 0, bankScale = 1): Frame {
    const pos = this.base(s);
    const split = route === 0 ? 0 : this.split(s);
    if (split > 0) {
      const y0 = this.yaw(s);
      pos[0] += Math.cos(y0) * route * FORK_SIDE * split;
      pos[1] += route * FORK_HEIGHT * split;
      pos[2] += Math.sin(y0) * route * FORK_SIDE * split;
    }
    const yaw = this.heading(s, route);
    const pitch = this.pitch(s) + (route === 0 ? 0 : Math.atan(route * FORK_HEIGHT * this.splitSlope(s)));
    const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
    const forward: Vec3 = [sy * cp, sp, -cy * cp];
    const right0: Vec3 = [cy, 0, sy];
    const up0: Vec3 = [-sy * sp, cp, cy * sp];
    const roll = this.bank(s, route) * bankScale;
    const cr = Math.cos(roll), sr = Math.sin(roll);
    const mix = (a: Vec3, ka: number, b: Vec3, kb: number): Vec3 =>
      [a[0] * ka + b[0] * kb, a[1] * ka + b[1] * kb, a[2] * ka + b[2] * kb];
    return { pos, forward, right: mix(right0, cr, up0, -sr), up: mix(up0, cr, right0, sr) };
  }
}

export function placeOnFrame(f: Frame, x: number, y: number, z = 0): Vec3 {
  return [
    f.pos[0] + f.right[0] * x + f.up[0] * y + f.forward[0] * z,
    f.pos[1] + f.right[1] * x + f.up[1] * y + f.forward[1] * z,
    f.pos[2] + f.right[2] * x + f.up[2] * y + f.forward[2] * z,
  ];
}
