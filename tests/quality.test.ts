import { describe, expect, it } from 'vitest';
import { Quality } from '../src/render/quality';

/** Runs frames whose length depends on the sharpness, and says where it ends. */
const settle = (length: (scale: number) => number, frames = 2000): number => {
  const q = new Quality();
  for (let i = 0; i < frames; i++) q.frame(length(q.scale));
  return q.scale;
};

describe('keeping it smooth', () => {
  it('stays sharp when the phone keeps up', () => expect(settle(() => 16.7)).toBe(1));

  it('lowers sharpness until it is smooth, and no further', () => {
    expect(settle((s) => Math.max(16.7, 24 * s * s))).toBeCloseTo(0.86);
  });

  it('goes back to sharp when a drop does not help, as in Low Power Mode', () => {
    expect(settle(() => 33.3)).toBe(1);
  });

  it('ignores single hiccups and time spent away', () => {
    const q = new Quality();
    for (let i = 0; i < 2000; i++) q.frame(i % 10 === 0 ? 60 : i % 400 === 1 ? 5000 : 16.7);
    expect(q.scale).toBe(1);
  });
});
