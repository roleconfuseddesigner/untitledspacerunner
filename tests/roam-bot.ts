import { KINDS, type Roam } from '../src/roam/roam';
import { nearestCopy, type Spot } from '../src/roam/planet';
import type { Rng } from '../src/sim/rng';

/** A test pilot: heads somewhere, bends away from danger, dodges late. */
export class RoamBot {
  private wait = 0;
  constructor(private readonly rng: Rng, private readonly skill = 1) {}

  act(g: Roam, goal: Spot): void {
    if (g.phase === 'choosing') return g.choose(Math.floor(this.rng.next() * g.offers.length));
    if (this.wait-- > 0) return;
    this.wait = 7; // about 120 ms between thoughts
    const to = nearestCopy(goal, g);
    let x = to.x - g.x, z = to.z - g.z;
    const n = Math.hypot(x, z) || 1;
    x /= n; z /= n;
    // Loot close by is worth a detour.
    let best = 70, want: Spot | null = null;
    for (const s of g.drops) { const d = Math.hypot(s.x - g.x, s.z - g.z) / (s.kind === 'shard' ? 1 : 2); if (d < best) { best = d; want = s; } }
    if (want) { const d = Math.hypot(want.x - g.x, want.z - g.z) || 1; x = x * 0.4 + (want.x - g.x) / d; z = z * 0.4 + (want.z - g.z) / d; }
    let near = Infinity, nx = 0, nz = 0;
    const avoid = (p: Spot, r: number, reach: number, w: number): void => {
      const dx = g.x - p.x, dz = g.z - p.z, d = Math.hypot(dx, dz) || 1;
      if (d - r > reach) return;
      const f = (w * (reach - d + r)) / reach;
      x += (dx / d) * f; z += (dz / d) * f;
      if (d - r < near) { near = d - r; nx = dx / d; nz = dz / d; }
    };
    for (const e of g.enemies) if (e.friend <= 0) avoid(e, KINDS[e.kind].r, 24, 1.1);
    for (const b of g.bullets) avoid({ x: b.x + b.vx * 0.2, z: b.z + b.vz * 0.2 }, 0.7, 13, 1);
    const rock = g.planet.rockAt(g.x + g.vx * 0.5, g.z + g.vz * 0.5, 3);
    if (rock) { const c = nearestCopy(rock, g); avoid(c, rock.r, 30, 2); near = Infinity; }
    const m = Math.hypot(x, z) || 1;
    g.steer({ x: x / m, z: z / m });
    if (near < 5 && this.rng.next() < 0.6 * this.skill) {
      // Out through the thinnest side.
      const s = this.rng.next() < 0.5 ? 1 : -1;
      g.dodge(nx * 0.4 - nz * s, nz * 0.4 + nx * s);
    }
  }
}
