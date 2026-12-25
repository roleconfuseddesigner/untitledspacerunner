/** Sharpness steps, as a share of the best this screen can show. */
const STEPS = [1, 0.86, 0.74, 0.64] as const;
const WINDOW = 90;
/** Slower than about 52 frames a second counts as struggling. */
const SLOW_MS = 19.2;
/** A drop must win back at least this much, or sharpness wasn't the problem. */
const WORTH_IT = 0.92;

/**
 * Trades a little sharpness for smoothness when the phone struggles. If that
 * doesn't help (Low Power Mode caps every game at 30), it goes back to sharp
 * and stops trying.
 */
export class Quality {
  private level = 0;
  private times: number[] = [];
  private before = 0;
  private settled = false;

  get scale(): number {
    return STEPS[this.level]!;
  }

  /** Give it every frame's length. Returns true when the scale has changed. */
  frame(ms: number): boolean {
    // Long gaps are the app being away, not slow drawing.
    if (this.settled || ms <= 0 || ms > 95) return false;
    this.times.push(ms);
    if (this.times.length < WINDOW) return false;
    // The middle value ignores single hiccups.
    const typical = this.times.sort((a, b) => a - b)[WINDOW / 2]!;
    this.times = [];
    if (this.before > 0 && typical > this.before * WORTH_IT) {
      this.level--;
      this.settled = true;
      return true;
    }
    this.before = 0;
    if (typical <= SLOW_MS || this.level === STEPS.length - 1) return false;
    this.before = typical;
    this.level++;
    return true;
  }
}
