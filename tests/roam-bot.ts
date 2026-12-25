import { CEILING, EXPOSED, RING, short } from '../src/roam/planet';
import { TURN, wormLink, WORM_LINKS, type Roam } from '../src/roam/roam';
import type { Rng } from '../src/sim/rng';

const LOOK = [0.12, 0.28, 0.46, 0.7, 1.05, 1.5];

/**
 * A test pilot that thinks about eight times a second and flies by turning. A
 * bold one hugs the stone and chases treasure. A timid one stays high, where
 * it is open. Both head home when they have had enough.
 */
export class RoamBot {
  private wait = 0;
  constructor(private readonly rng: Rng, private readonly bold: boolean, private readonly goHome = true, private readonly enough = 110) {}

  act(g: Roam): void {
    if (g.phase === 'choosing') return g.choose(Math.floor(this.rng.next() * g.offers.length));
    if (this.wait-- > 0) return;
    this.wait = 7;
    const v = g.speed, ahead = g.place(0, 160);
    let aim = { x: ahead.x, y: this.bold ? 26 : 84, s: ahead.s };
    if (this.goHome && g.time > this.enough) {
      // Line up from the south, or the ring is only a thin edge.
      const dx = short(RING.x - g.x), ds = short(RING.s - g.s), far = Math.hypot(dx, ds), side = ds > 0 ? -1 : 1;
      aim = far > 260 && Math.abs(dx) > Math.abs(ds) * 0.5 ? { x: g.x + dx, y: 60, s: g.s + ds + side * 220 } : { x: g.x + dx, y: RING.y, s: g.s + ds };
    } else if (this.bold) {
      let best = 0;
      const seen = new Set<number>();
      for (const d of [40, 120, 210, 300]) for (const a of [-1, 0, 1]) {
        const q = g.place(a * d * 0.7, d);
        for (const i of g.planet.prizeGrid.near(q.x, q.s)) {
          if (seen.has(i) || g.taken.has(i)) continue;
          seen.add(i);
          const p = g.planet.prizes[i]!, at = g.seen(p.x, p.s), t = Math.hypot(at.x, at.d) / v;
          if (t < 0.2 || t > 4.5) continue;
          // How much turn and climb it would take.
          const need = Math.max(Math.abs(Math.atan2(at.x, at.d)) / (0.55 * TURN * t), Math.abs(p.y - g.y) / (42 * t));
          const worth = (p.kind === 'core' || p.kind === 'echo' ? 9 : p.kind === 'ore' ? 2.5 : 1) * (1.05 - need) / (0.6 + t);
          if (need < 0.95 && worth > best) [best, aim] = [worth, { x: g.x + short(p.x - g.x), y: p.y, s: g.s + short(p.s - g.s) }];
        }
      }
    }
    let cost = Infinity, go = { x: 0, y: 0 };
    for (let i = 0; i < 17; i++) {
      const a = (i / 8) * Math.PI * 2, k = i === 16 ? 0 : i < 8 ? 1 : 0.5, way = { x: Math.cos(a) * k, y: Math.sin(a) * k };
      let c = 0, end = { x: 0, d: 0, y: g.y, heading: 0 };
      for (const t of LOOK) {
        // Where a steady turn would put the ship, seen from here.
        const h = way.x * TURN * t, x = Math.abs(h) < 0.01 ? 0 : (v / (way.x * TURN)) * (1 - Math.cos(h)), d = Math.abs(h) < 0.01 ? v * t : (v / (way.x * TURN)) * Math.sin(h);
        const y = g.y + way.y * 46 * Math.min(t, 0.8), w = 1.6 - t, at = g.place(x, d), gap = g.clearance(at.x, y, at.s);
        end = { x, d, y, heading: h };
        if (gap < 3) c += 90 * w;
        else if (gap < 5) c += (this.bold ? 2 : 7) * w;
        else if (this.bold && gap < 9) c -= 3 * w;
        if (y < 4) c += (4 - y) * 6 * w;
        if (y > CEILING || (y > EXPOSED && t < 0.8)) c += 9;
        for (const b of g.bullets) if (Math.hypot(b.x + b.vx * t - x, b.y + b.vy * t - y, b.d + b.vd * t + v * t - d) < 4) c += 34 * w;
        for (const e of g.enemies) if (e.friend <= 0 && e.latched < 0 && Math.hypot(e.x + e.vx * t - x, e.y + e.vy * t - y, e.d + (e.kind === 'turret' || e.kind === 'net' ? 0 : e.vd * t + v * t) - d) < 6) c += 30 * w;
        for (const r of g.rays) if (r.warn < t && Math.abs((r.across ? y : x) - r.at) < 5) c += 40 * w;
        for (const q of g.worms) for (let n = 0; n < WORM_LINKS; n += 3) {
          const p = wormLink({ ...q, t: q.t + t / 3.6 }, n);
          if (p && Math.hypot(p.x - at.x, p.y - y, p.s - at.s) < p.r + 5) c += 30 * w;
        }
      }
      const to = g.seen(aim.x, aim.s), dx = to.x - end.x, dd = to.d - end.d, off = Math.atan2(dx, dd) - end.heading;
      c += Math.abs(Math.atan2(Math.sin(off), Math.cos(off))) * 13 + Math.min(40, Math.abs(end.y - aim.y)) * 0.32 + Math.abs(way.x) * 0.5;
      if (c < cost) [cost, go] = [c, way];
    }
    // People are not this exact.
    g.steer({ x: go.x + this.rng.range(-0.12, 0.12), y: go.y + this.rng.range(-0.12, 0.12) });
    // A thumb slides for the last few metres, as well as turning.
    const near = g.seen(aim.x, aim.s), when = near.d / v;
    if (this.bold && when > 0.1 && when < 1.1 && Math.abs(near.x) < 22) {
      const dx = Math.max(-6, Math.min(6, near.x * 0.45)), to = g.place(dx, v * 0.15);
      if (g.clearance(to.x, g.y, to.s) > 3.2) g.drag(dx, Math.max(-4, Math.min(4, (aim.y - g.y) * 0.3)));
    }
    if ((cost > 80 && this.rng.next() < 0.5) || (g.latched > 0 && this.rng.next() < 0.12)) g.dodge(go.x || 1, go.y);
  }
}
