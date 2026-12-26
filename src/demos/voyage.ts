import { clamp, lerp } from '../sim/maths';
import type { Flight } from './flight';

// Everything between two runs, without a single cut. The ship stands on a pad at
// the start of the route, with the city in front of it. It lifts off through the
// city and out into the canyon. Coming home it flies the last stretch and sets
// down on the same stone. If you crash you fall into the cloud, and limp home out
// of it. These are only positions and times. Nothing here draws.

export type Stage = 'city' | 'launch' | 'run' | 'fall' | 'land';
/** The pad: the height of its top, and how wide it is. */
export const PAD = { y: 7, r: 9.5 } as const;
/** How high the ship sits on it, and which way it is turned. */
export const PARK = { y: PAD.y + 0.95, yaw: 0.62 } as const;
export const TIMES = { launch: 2.9, fall: 1.5, land: 4.6 } as const;
/** Where the last stretch home starts, after a full day and after a fall. */
export const HOMEWARD = -1040;
export const NEAR = -230;
export const LIMP = { s: -300, y: 60 } as const;

/** When the painted city gives way to the canyon on the way out, and back again on the way in. The haze is thickest then. */
export const TURN = { out: 1.95, home: 0.62 } as const;

const ease = (t: number): number => {
  const k = clamp(t, 0, 1);
  return k * k * (3 - 2 * k);
};
/** From one place and speed to another place at rest. */
const arrive = (from: number, speed: number, to: number, time: number, t: number): number => {
  const k = clamp(t / time, 0, 1), a = 2 * k ** 3 - 3 * k ** 2 + 1, b = k ** 3 - 2 * k ** 2 + k;
  return a * from + b * speed * time + (1 - a) * to;
};

export class Voyage {
  stage: Stage = 'city';
  t = 0;
  /** You hit something out there, so you come back smoking. */
  hurt = false;
  /** You come out of the cloud, so it starts white. */
  private veiled = false;
  /** Set for one step when the world should change under the cloud. */
  turned = false;
  private from = { s: 0, x: 0, y: 0, vs: 0, vx: 0, vy: 0 };

  private to(stage: Stage, g: Flight): void {
    this.stage = stage;
    this.t = 0;
    this.from = { s: g.s, x: g.x, y: g.y, vs: g.speed, vx: g.vx, vy: g.vy };
  }
  /** On the pad, at rest. */
  park(g: Flight): void {
    this.to('city', g);
    this.veiled = false;
    Object.assign(g, { s: 0, x: 0, y: PARK.y, vx: 0, vy: 0, speed: 0, safe: 0 });
  }
  launch(g: Flight): void {
    this.park(g);
    this.hurt = false;
    this.to('launch', g);
  }
  fall(g: Flight): void {
    this.hurt = this.veiled = true;
    this.to('fall', g);
  }
  /** Up into the cloud and home, in one piece. For when you have had enough. */
  leave(g: Flight): void {
    this.hurt = false;
    this.to('fall', g);
    this.veiled = true;
  }
  land(g: Flight): void {
    this.to('land', g);
    g.safe = 0;
  }
  /** For anyone who has seen it before. */
  hurry(): void { if (this.stage !== 'run' && this.stage !== 'city') this.t = Math.max(this.t, TIMES[this.stage] * 0.86); }

  /** Moves the ship. `cruise` is how fast a run starts. */
  step(g: Flight, dt: number, cruise: number): void {
    const { stage, from } = this;
    if (stage === 'run') return;
    this.t += dt;
    const { t } = this, was = { x: g.x, y: g.y };
    if (stage === 'city') g.y = PARK.y;
    else if (stage === 'launch') {
      g.speed = cruise * ease((t - 0.75) / (TIMES.launch - 0.75));
      g.s += g.speed * dt;
      g.y = lerp(PARK.y, PARK.y + 3.4, ease(t / 1)) + (18 - PARK.y - 3.4) * ease((t - 0.9) / (TIMES.launch - 0.9));
      if (t >= TIMES.launch) {
        g.y = 18;
        g.speed = cruise;
        this.stage = 'run';
      }
    } else if (stage === 'fall') {
      g.speed = from.vs * (1 - 0.6 * ease(t / TIMES.fall));
      g.s += g.speed * dt;
      g.x = from.x + from.vx * 0.3 * t;
      g.y = this.hurt ? Math.max(-16, from.y + 7 * t - 26 * t * t) : from.y + 14 * t * t;
      if (t >= TIMES.fall) this.turned = true;
    } else {
      // Over the edge of the pad with room to spare, then straight down.
      const over = PARK.y + 5, glide = TIMES.land * 0.8;
      g.s = arrive(from.s, from.vs, 0, glide, t);
      g.x = arrive(from.x, from.vx, 0, glide, t);
      g.y = arrive(from.y, from.vy, over, glide, t) - 5 * ease((t - glide * 0.82) / (TIMES.land - glide * 0.82));
      g.speed = Math.max(0, (arrive(from.s, from.vs, 0, glide, t + dt) - g.s) / dt);
      if (t >= TIMES.land) this.park(g);
    }
    if (dt > 0) {
      g.vx = (g.x - was.x) / dt;
      g.vy = (g.y - was.y) / dt;
    }
  }

  /** Whether you see the painted city, or fly. */
  get painted(): boolean {
    const { stage, t } = this;
    return stage === 'city' || (stage === 'launch' && t < TURN.out) || (stage === 'land' && (this.veiled || t >= TURN.home));
  }
  /** 0 looks at the city from the pad, 1 follows the ship. */
  get chase(): number {
    const { stage, t } = this;
    return stage === 'city' ? 0 : stage === 'launch' ? ease((t - 0.35) / (TIMES.launch - 0.45)) : stage === 'land' ? 1 - ease((t - TIMES.land * 0.3) / (TIMES.land * 0.62)) : 1;
  }
  /** How far the ship is turned from the way the route points. */
  get yaw(): number {
    const { stage, t } = this;
    return stage === 'city' ? PARK.yaw : stage === 'launch' ? PARK.yaw * (1 - ease((t - 0.2) / 1.1)) : stage === 'land' ? PARK.yaw * ease((t - TIMES.land * 0.6) / (TIMES.land * 0.36)) : 0;
  }
  /** Tumbling as it falls, and rocking as it limps in. */
  get roll(): number {
    const { stage, t } = this;
    if (stage === 'fall') return this.hurt ? t * t * 3.4 : 0;
    return stage === 'land' && this.hurt ? Math.sin(t * 5.2) * 0.26 * Math.exp(-t * 0.6) : 0;
  }
  /** Cloud over the glass. The world changes behind it. */
  get cloud(): number {
    const { stage, t } = this;
    if (stage === 'fall') return ease((t - 0.55) / (TIMES.fall - 0.65));
    if (stage === 'launch') return t < TURN.out ? ease((t - 1.35) / 0.55) : 1 - ease((t - TURN.out - 0.05) / 0.88);
    if (stage === 'land') return this.veiled ? 1 - ease(t / 1.1) : t < TURN.home ? ease(t / 0.56) : 1 - ease((t - TURN.home - 0.04) / 0.8);
    return 0;
  }
  /** Hot air on the stone, as it lifts and as it lands. */
  get wash(): number {
    const { stage, t } = this;
    return stage === 'launch' ? ease(t / 0.3) * (1 - ease((t - 0.9) / 0.7)) : stage === 'land' ? ease((t - TIMES.land * 0.68) / 0.6) * (1 - ease((t - TIMES.land + 0.25) / 0.25)) : 0;
  }
}
