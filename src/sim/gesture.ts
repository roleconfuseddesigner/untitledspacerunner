import type { ControlMode, Tuning } from './tuning';

/** Everything a thumb can mean. y and dy are positive upwards. */
export type GestureEvent =
  | { type: 'flick'; dx: number; dy: number }
  | { type: 'steer'; dx: number; dy: number }
  | { type: 'tap'; startedAt: number }
  | { type: 'swipeEnd'; startedAt: number };

export interface Screen {
  height: number;
  /** Height of the iPhone Home gesture strip, or 0 if there isn't one. */
  homeArea: number;
}

interface Sample {
  x: number;
  y: number;
  t: number;
}

interface Touch {
  start: Sample;
  samples: Sample[];
  flicked: boolean;
  furthest: number;
}

const TAP_TRAVEL = 12;
const TAP_MS = 400;
const FLICK_WINDOW_MS = 200;
const DASH_WINDOW_MS = 90;

/** Turns raw touches into flicks, steering and taps. Times are in ms. */
export class GestureReader {
  private readonly touches = new Map<number, Touch>();
  private steering: number | null = null;

  constructor(
    private readonly settings: () => { mode: ControlMode; tuning: Tuning },
    private readonly emit: (e: GestureEvent) => void,
  ) {}

  down(id: number, x: number, y: number, t: number, screen: Screen): boolean {
    // Leave the Home gesture to iOS. Everywhere else on screen is fair game.
    if (screen.homeArea > 0 && y >= screen.height - screen.homeArea) return false;
    const start = { x, y, t };
    this.touches.set(id, { start, samples: [start], flicked: false, furthest: 0 });
    this.steering ??= id;
    return true;
  }

  move(id: number, x: number, y: number, t: number): void {
    const touch = this.touches.get(id);
    if (!touch) return;
    const last = touch.samples[touch.samples.length - 1]!;
    this.track(touch, x, y, t);
    const { mode, tuning } = this.settings();
    if (mode === 'drag') {
      if (this.steering === id && (x !== last.x || y !== last.y)) {
        this.emit({ type: 'steer', dx: x - last.x, dy: last.y - y });
      }
      return;
    }
    this.tryFlick(touch, tuning);
  }

  up(id: number, x: number, y: number, t: number): void {
    const touch = this.touches.get(id);
    if (!touch) return;
    this.move(id, x, y, t);
    const { mode, tuning } = this.settings();
    if (mode === 'drag') this.tryDash(touch, t, tuning);
    this.forget(id);
    const startedAt = touch.start.t;
    if (touch.furthest <= TAP_TRAVEL && t - startedAt <= TAP_MS) this.emit({ type: 'tap', startedAt });
    else if (touch.furthest > TAP_TRAVEL) this.emit({ type: 'swipeEnd', startedAt });
  }

  /** iOS took the touch over, so it means nothing. */
  cancel(id: number): void {
    this.forget(id);
  }

  reset(): void {
    this.touches.clear();
    this.steering = null;
  }

  private forget(id: number): void {
    this.touches.delete(id);
    if (this.steering === id) this.steering = null;
  }

  private track(touch: Touch, x: number, y: number, t: number): void {
    touch.samples.push({ x, y, t });
    touch.furthest = Math.max(touch.furthest, Math.hypot(x - touch.start.x, y - touch.start.y));
    while (touch.samples.length > 2 && t - touch.samples[0]!.t > FLICK_WINDOW_MS) touch.samples.shift();
  }

  /** Fires while the thumb is still moving. One flick per touch. */
  private tryFlick(touch: Touch, tuning: Tuning): void {
    if (touch.flicked) return;
    const now = touch.samples[touch.samples.length - 1]!;
    const from = touch.samples.find((p) => now.t - p.t <= FLICK_WINDOW_MS)!;
    const dx = now.x - from.x;
    const dy = from.y - now.y;
    if (Math.max(Math.abs(dx), Math.abs(dy)) < tuning.flickDistance) return;
    touch.flicked = true;
    this.emit({ type: 'flick', dx, dy });
  }

  /** In Drag, a dash is letting go while the thumb is still moving fast. */
  private tryDash(touch: Touch, t: number, tuning: Tuning): void {
    const recent = touch.samples.filter((p) => t - p.t <= DASH_WINDOW_MS);
    const from = recent[0]!;
    const to = recent[recent.length - 1]!;
    const dx = to.x - from.x;
    const dy = from.y - to.y;
    const travel = Math.hypot(dx, dy);
    const seconds = Math.max(0.016, (to.t - from.t) / 1000);
    if (travel >= tuning.flickDistance * 0.75 && travel / seconds >= tuning.dashFlickSpeed) {
      this.emit({ type: 'flick', dx, dy });
    }
  }
}
