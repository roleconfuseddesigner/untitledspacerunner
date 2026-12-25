/** How far the thumb slides for full speed, in pixels. */
const REACH = 42;
const FLICK = 30;

interface Sample { x: number; y: number; t: number }

/**
 * One thumb does everything. Slide anywhere to fly that way, flick to dodge.
 * A flick can come from a lift, or from a sharp jerk without letting go.
 */
export class Thumb {
  /** Where the thumb points, on screen. x is right, y is down. Null when lifted. */
  stick: { x: number; y: number } | null = null;
  private id: number | null = null;
  private origin = { x: 0, y: 0 };
  private samples: Sample[] = [];
  private began = 0;
  private flicked = -Infinity;
  private moved = 0;

  constructor(private readonly onFlick: (x: number, y: number) => void, private readonly onTap: (startedAt: number) => void) {}

  down(id: number, x: number, y: number, t: number): void {
    // A new touch takes over, so a lost lift can never jam the controls.
    this.id = id;
    this.origin = { x, y };
    this.samples = [{ x, y, t }];
    this.began = t;
    this.moved = 0;
    this.stick = null;
  }

  move(id: number, x: number, y: number, t: number): void {
    if (id !== this.id) return;
    this.track(x, y, t);
    let dx = x - this.origin.x, dy = y - this.origin.y;
    const far = Math.hypot(dx, dy);
    if (far > REACH) {
      // The centre follows the thumb, so turning back always answers at once.
      this.origin.x += (dx / far) * (far - REACH);
      this.origin.y += (dy / far) * (far - REACH);
      dx = (dx / far) * REACH;
      dy = (dy / far) * REACH;
    }
    if (far > 6) this.stick = { x: dx / REACH, y: dy / REACH };
    this.tryFlick(t, 60, 52, 1150);
  }

  up(id: number, x: number, y: number, t: number): void {
    if (id !== this.id) return;
    this.track(x, y, t);
    const first = this.samples[0]!;
    if (t - this.began < 220 && Math.hypot(x - first.x, y - first.y) >= FLICK) this.flick(x - first.x, y - first.y, t);
    else this.tryFlick(t, 60, FLICK, 620);
    if (this.moved < 12 && t - this.began < 400) this.onTap(this.began);
    this.reset();
  }

  reset(): void {
    this.id = null;
    this.stick = null;
  }

  private track(x: number, y: number, t: number): void {
    const first = this.samples[0]!;
    this.moved = Math.max(this.moved, Math.hypot(x - first.x, y - first.y));
    this.samples.push({ x, y, t });
    while (this.samples.length > 2 && t - this.samples[0]!.t > 220) this.samples.shift();
  }

  private tryFlick(t: number, windowMs: number, distance: number, speed: number): void {
    const from = this.samples.find((s) => t - s.t <= windowMs)!;
    const to = this.samples.at(-1)!;
    const dx = to.x - from.x, dy = to.y - from.y, far = Math.hypot(dx, dy);
    if (far >= distance && (far * 1000) / Math.max(16, to.t - from.t) >= speed) this.flick(dx, dy, t);
  }

  private flick(x: number, y: number, t: number): void {
    if (t - this.flicked < 260) return;
    this.flicked = t;
    this.onFlick(x, y);
  }
}
