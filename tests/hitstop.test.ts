import { expect, it } from 'vitest';
import { HitStop } from '../src/render/hitstop';

const boom = (size: number) => [{ kind: 'boom' as const, d: 0, x: 0, y: 0, size }];

it('freezes briefly on a big hit, ignores small ones, and never twice in a row', () => {
  const h = new HitStop();
  expect(h.frame(boom(1), 1 / 60)).toBe(false);
  expect(h.frame(boom(2), 1 / 60)).toBe(true);
  let held = 0;
  // A big hit every single frame for two seconds.
  for (let i = 0; i < 120; i++) if (h.frame(boom(5), 1 / 60)) held++;
  expect(held / 60).toBeGreaterThan(0.1);
  expect(held / 60).toBeLessThan(0.6);
});
