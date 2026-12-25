import { along, CEILING, SIDE } from '../src/roam/planet';
import { wormLink, WORM_LINKS, type Roam } from '../src/roam/roam';
import type { Rng } from '../src/sim/rng';

/**
 * A test pilot that thinks about eight times a second. A bold one threads the
 * rock and chases treasure. A timid one stays high, where it is open.
 */
export class RoamBot {
  private wait = 0;
  constructor(private readonly rng: Rng, private readonly bold: boolean, private readonly goHome = true) {}

  act(g: Roam): void {
    if (g.phase === 'choosing') return g.choose(Math.floor(this.rng.next() * g.offers.length));
    if (this.wait-- > 0) return;
    this.wait = 7;
    const here = along(g.s), v = g.speed;
    let aim = { x: this.bold ? g.x : g.x * 0.9, y: this.bold ? 24 : 62 };
    if (this.bold) {
      let best = 0;
      for (const [i, p] of g.planet.prizes.entries()) {
        const t = (p.s - here) / v;
        if (t < 0.25 || t > 2.4 || g.taken.has(i)) continue;
        const need = Math.hypot((p.x - g.x) / 62, (p.y - g.y) / 46) / t;
        const worth = (p.kind === 'core' || p.kind === 'echo' ? 9 : p.kind === 'ore' ? 2.5 : 1) * (1.05 - need) / (0.6 + t);
        if (need < 0.95 && worth > best) [best, aim] = [worth, p];
      }
    }
    if (here > 10_600) aim = this.goHome ? { x: 0, y: 34 } : { x: 90, y: 40 };
    let cost = Infinity, go = { x: 0, y: 0 };
    for (let i = 0; i < 17; i++) {
      const a = (i / 8) * Math.PI * 2, k = i === 16 ? 0 : i < 8 ? 1 : 0.5;
      const way = { x: Math.cos(a) * k, y: Math.sin(a) * k };
      let c = 0;
      for (const t of [0.12, 0.28, 0.46, 0.66, 0.9]) {
        const x = g.x + way.x * 62 * t, y = g.y + way.y * 46 * t, w = 1.2 - t;
        const gap = g.clearance(x, y, g.s + v * t);
        if (gap < 2.4) c += 90 * w;
        else if (gap < 4) c += 6 * w;
        const low = g.planet.height(x, g.s + v * t) + 4;
        if (y < low) c += (low - y) * 5 * w;
        const top = g.planet.roof(x, g.s + v * t) - 4;
        if (y > top) c += (y - top) * 3 * w;
        if (y > CEILING || Math.abs(x) > SIDE) c += 9;
        for (const b of g.bullets) if (Math.hypot(b.x + b.vx * t - x, b.y + b.vy * t - y, b.d + b.vd * t) < 4) c += 34 * w;
        for (const e of g.enemies) if (e.friend <= 0 && e.latched < 0 && Math.hypot(e.x + e.vx * t - x, e.y + e.vy * t - y, e.d + (e.kind === 'turret' || e.kind === 'net' ? -v : e.vd) * t) < 6) c += 30 * w;
        for (const r of g.rays) if (r.warn < t && Math.abs((r.across ? y : x) - r.at) < 5) c += 40 * w;
        for (const q of g.worms) if (Math.abs(q.s - g.s - v * t) < v * 0.12) for (let n = 0; n < WORM_LINKS; n += 2) {
          const p = wormLink({ ...q, t: q.t + t / 3.6 }, n);
          if (p && Math.hypot(p.x - x, p.y - y) < p.r + 4) c += 30 * w;
        }
      }
      c += Math.hypot(g.x + way.x * 40 - aim.x, (g.y + way.y * 30 - aim.y) * 1.2) * 0.16;
      if (c < cost) [cost, go] = [c, way];
    }
    // People are not this exact.
    g.steer({ x: go.x + this.rng.range(-0.15, 0.15), y: go.y + this.rng.range(-0.15, 0.15) });
    if ((cost > 75 && this.rng.next() < 0.5) || (g.latched > 0 && this.rng.next() < 0.12)) g.dodge(go.x || 1, go.y);
  }
}
