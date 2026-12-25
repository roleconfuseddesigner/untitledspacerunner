import type { Effect } from '../sim/combat';

/** Seconds between freezes, so a busy fight never stutters. */
const REST = 0.45;

/**
 * Freezes the rules for a few hundredths of a second on a big hit, while
 * sparks and glow keep moving. It is what makes a hit feel heavy.
 */
export class HitStop {
  private left = 0;
  private rest = 0;

  /** Call once a frame with what just happened. True means hold still. */
  frame(effects: readonly Effect[], dt: number): boolean {
    this.left = Math.max(0, this.left - dt);
    this.rest = Math.max(0, this.rest - dt);
    if (this.rest === 0) {
      const weight = Math.max(0, ...effects.map(weigh));
      if (weight > 0) {
        this.left = weight;
        this.rest = REST + weight;
      }
    }
    return this.left > 0;
  }

  reset(): void {
    this.left = this.rest = 0;
  }
}

function weigh({ kind, size }: Effect): number {
  if (kind === 'hurt') return 0.075;
  if (kind === 'nova') return 0.05;
  if (kind !== 'boom') return 0;
  return size >= 4 ? 0.12 : size >= 2 ? 0.045 : 0;
}
