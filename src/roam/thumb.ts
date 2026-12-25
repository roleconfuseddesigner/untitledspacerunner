/** Hold the thumb this far to one side, in pixels, and the ship starts to glide that way. */
const REST = 30;
/** Full glide. Beyond it the centre follows, so coming back always answers at once. */
const REACH = 88;
const FLICK = 30;

interface Sample { x: number; y: number; t: number }

/**
 * One thumb does everything. The ship moves with a slide and stops with it.
 * Holding far to one side keeps it turning. Letting go at speed is a roll, and
 * nothing else is, so a fast slide never rolls by accident.
 */
export class Thumb {
  /** The glide, -1 to 1 sideways. Height always stays where you leave it. Null when lifted. */
  stick: { x: number; y: number } | null = null;
  private id: number | null = null;
  private origin = 0;
  private samples: Sample[] = [];
  private began = 0;
  private flicked = -Infinity;
  private moved = 0;

  constructor(
    private readonly onFlick: (x: number, y: number) => void,
    private readonly onTap: (startedAt: number) => void,
    private readonly onDrag: (dx: number, dy: number, speed: number) => void = () => undefined,
  ) {}

  down(id: number, x: number, y: number, t: number): void {
    // A new touch takes over, so a lost lift can never jam the controls.
    this.id = id;
    this.origin = x;
    this.samples = [{ x, y, t }];
    this.began = t;
    this.moved = 0;
    this.stick = null;
  }

  move(id: number, x: number, y: number, t: number): void {
    if (id !== this.id) return;
    const last = this.samples.at(-1)!;
    this.track(x, y, t);
    const from = this.samples.find((s) => t - s.t <= 50)!;
    if (x !== last.x || y !== last.y) this.onDrag(x - last.x, y - last.y, (Math.hypot(x - from.x, y - from.y) * 1000) / Math.max(16, t - from.t));
    const dx = x - this.origin, far = Math.abs(dx);
    if (far > REACH) this.origin = x - Math.sign(dx) * REACH;
    this.stick = { x: Math.sign(dx) * Math.min(1, Math.max(0, far - REST) / (REACH - REST)) ** 1.25, y: 0 };
  }

  up(id: number, x: number, y: number, t: number): void {
    if (id !== this.id) return;
    this.move(id, x, y, t);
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
