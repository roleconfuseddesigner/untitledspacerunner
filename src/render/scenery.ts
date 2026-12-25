import { Rng, subSeed } from '../sim/rng';
import type { Route, Track } from '../sim/track';
import { boxOnFrame, boxUpright, type Box } from './boxes';

const SLOT = 26;

/**
 * Plain grey towers, slabs and arches beside the track. They have no effect
 * on play. They exist so that speed, height and banking can be felt.
 */
export class Scenery {
  private readonly slots = new Map<number, Box[]>();

  constructor(private readonly track: Track, private readonly seed: number) {}

  *between(from: number, to: number): Iterable<Box> {
    const first = Math.floor(from / SLOT);
    const last = Math.ceil(to / SLOT);
    for (const key of this.slots.keys()) if (key < first) this.slots.delete(key);
    for (let i = first; i <= last; i++) {
      let slot = this.slots.get(i);
      if (!slot) this.slots.set(i, (slot = this.build(i)));
      yield* slot;
    }
  }

  private build(i: number): Box[] {
    const rng = new Rng(subSeed(this.seed, 1000 + i));
    const s = i * SLOT;
    const apart = this.track.separation(s);
    const joined = apart === 0;
    const boxes: Box[] = [];
    for (const side of [-1, 1] as const) {
      // Beside a fork, build on the outer side of each route only.
      const route: Route = joined ? 0 : side;
      const f = this.track.frame(s, route);
      const near = rng.range(17, 30);
      const w = rng.range(5, 13);
      const top = rng.range(-14, 34);
      boxes.push(boxUpright(f, side * (near + w / 2), top - 70, w, 140, rng.range(6, 16)));
      const far = rng.range(55, 120);
      const fw = rng.range(14, 34);
      boxes.push(boxUpright(f, side * (far + fw / 2), rng.range(-90, -10), fw, rng.range(140, 260), rng.range(14, 30)));
      if (rng.next() < 0.35) {
        boxes.push(boxUpright(f, side * rng.range(22, 48), rng.range(18, 46), rng.range(6, 16), rng.range(3, 8), rng.range(6, 16)));
      }
    }
    if (i > 2 && i % 9 === 0 && joined) {
      const f = this.track.frame(s);
      for (const side of [-1, 1]) boxes.push(boxOnFrame(f, side * 19, -20, 4, 80, 5));
      boxes.push(boxOnFrame(f, 0, 21, 44, 5, 5));
    }
    // A great slab stands between the routes once they are well apart.
    if (apart > 90 && i % 2 === 0) {
      const f = this.track.frame(s, 0);
      boxes.push(boxUpright(f, 0, rng.range(-60, -25), rng.range(18, 34), rng.range(130, 190), 24));
    }
    return boxes;
  }
}
