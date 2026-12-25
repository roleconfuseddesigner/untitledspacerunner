import { describe, expect, it } from 'vitest';
import type { Vec3 } from '../src/sim/track';
import { Track, type Frame, type Route } from '../src/sim/track';
import { Course } from '../src/sim/course';
import { defaultTuning } from '../src/sim/tuning';
import { KEEP_OUT, Scenery, type Piece } from '../src/render/scenery';
import { GATE_CLEAR, shapeOf, SHAPES, type ShapeName } from '../src/render/shapes';
import { MOST } from '../src/render/world';

const LENGTH = 12_000;
const SEEDS = [1, 2, 3, 7, 42, 1234];
/** You fly through or under these. They may be closer, if the window is clear. */
const GATES: readonly ShapeName[] = ['arch', 'ring', 'bay', 'banner'];

type Spot = readonly [number, number];

/** Every corner of every triangle, straight from what is drawn. */
const corners = new Map<ShapeName, Vec3[]>();
for (const name of SHAPES) {
  const p = shapeOf(name).geometry.getAttribute('position');
  corners.set(name, Array.from({ length: p.count }, (_, i) => [p.getX(i), p.getY(i), p.getZ(i)] as Vec3));
}
const place = ({ box: b }: Piece, [x, y, z]: Vec3): Vec3 =>
  [0, 1, 2].map((i) => b[9 + i]! + b[i]! * x + b[3 + i]! * y + b[6 + i]! * z) as Vec3;

const routesAt = (t: Track, s: number): Route[] => (t.separation(s) > 0 ? [-1, 1] : [0]);

/** The outline of a set of points seen from above, as a convex shape. */
function hull(points: Spot[]): Spot[] {
  const sorted = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const half = (list: Spot[]): Spot[] => {
    const out: Spot[] = [];
    for (const p of list) {
      while (out.length > 1) {
        const [a, b] = [out[out.length - 2]!, out[out.length - 1]!];
        if ((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]) > 0) break;
        out.pop();
      }
      out.push(p);
    }
    return out.slice(0, -1);
  };
  return [...half(sorted), ...half(sorted.reverse())];
}

/** Distance from a point to a convex shape, or 0 inside it. */
function gap(shape: Spot[], [x, z]: Spot): number {
  let least = Infinity;
  let inside = true;
  shape.forEach((a, i) => {
    const b = shape[(i + 1) % shape.length]!;
    const [ex, ez] = [b[0] - a[0], b[1] - a[1]];
    if (ex * (z - a[1]) - ez * (x - a[0]) < 0) inside = false;
    const t = Math.max(0, Math.min(1, ((x - a[0]) * ex + (z - a[1]) * ez) / (ex * ex + ez * ez || 1)));
    least = Math.min(least, Math.hypot(x - a[0] - ex * t, z - a[1] - ez * t));
  });
  return inside ? 0 : least;
}

/** True if any part of a triangle is inside the box |x| < w, |y| < h, |z| < d. */
function enters(triangle: Vec3[], limits: Vec3): boolean {
  let poly = triangle;
  for (const axis of [0, 1, 2] as const) {
    for (const sign of [-1, 1]) {
      const inside = (p: Vec3): number => limits[axis] - sign * p[axis];
      poly = poly.flatMap((p, i) => {
        const q = poly[(i + 1) % poly.length]!;
        const [a, b] = [inside(p), inside(q)];
        const cut = p.map((v, n) => v + ((q[n]! - v) * a) / (a - b)) as Vec3;
        return [...(a > 0 ? [p] : []), ...(a > 0 !== b > 0 ? [cut] : [])];
      });
      if (poly.length === 0) return false;
    }
  }
  return true;
}

function inFrame(f: Frame, p: Vec3): Vec3 {
  const d = [p[0] - f.pos[0], p[1] - f.pos[1], p[2] - f.pos[2]] as const;
  return [f.right, f.up, f.forward].map((a) => a[0] * d[0] + a[1] * d[1] + a[2] * d[2]) as Vec3;
}

/** What gets in the way, if anything. */
function blocked(track: Track, piece: Piece): string | null {
  const points = corners.get(piece.shape)!.map((p) => place(piece, p));
  const outline = hull(points.map((p) => [p[0], p[2]] as const));
  const middle = (piece.from + piece.to) / 2;
  const gate = GATES.includes(piece.shape);
  let sideways = Infinity;
  let inWindow = Infinity;
  for (let s = Math.max(-40, middle - 420); s < middle + 420; s += 2) {
    for (const route of routesAt(track, s)) {
      const f = track.frame(s, route);
      const near = gap(outline, [f.pos[0], f.pos[2]]);
      sideways = Math.min(sideways, near);
      if (!gate || near > 32) continue;
      const local = points.map((p) => inFrame(f, p));
      for (let i = 0; i < local.length; i += 3) {
        const t = [local[i]!, local[i + 1]!, local[i + 2]!];
        if (t.every((p) => p[2] > 1.1) || t.every((p) => p[2] < -1.1)) continue;
        if (enters(t, [GATE_CLEAR.x, GATE_CLEAR.y, 1.1])) inWindow = Math.min(inWindow, s);
      }
    }
  }
  if (sideways >= KEEP_OUT || (gate && inWindow === Infinity)) return null;
  return `${piece.shape} is ${sideways.toFixed(1)} m away near ${middle.toFixed()} m`;
}

const world = (seed: number): { track: Track; scenery: Scenery } => {
  const { track } = new Course(seed, defaultTuning());
  return { track, scenery: new Scenery(track, seed) };
};

describe('the world beside the track', () => {
  it.each(SEEDS)('keeps every route clear for 12,000 m, seed %i', (seed) => {
    const { track, scenery } = world(seed);
    const pieces = new Set<Piece>();
    for (let s = 0; s < LENGTH; s += 400) for (const p of scenery.between(s, s + 460)) pieces.add(p);
    expect(pieces.size).toBeGreaterThan(400);
    expect([...pieces].map((p) => blocked(track, p)).filter(Boolean)).toEqual([]);
  }, 60_000);

  it('stays within the drawing budget everywhere', () => {
    const triangles = new Map(SHAPES.map((name) => [name, corners.get(name)!.length / 3]));
    let most = 0;
    const peak = new Map<ShapeName, number>();
    for (const seed of SEEDS) {
      const { scenery } = world(seed);
      for (let s = 0; s < LENGTH; s += 60) {
        const counts = new Map<ShapeName, number>();
        let total = 0;
        for (const p of scenery.between(s - 40, s + 460)) {
          counts.set(p.shape, (counts.get(p.shape) ?? 0) + 1);
          total += triangles.get(p.shape)!;
        }
        most = Math.max(most, total);
        for (const [name, n] of counts) peak.set(name, Math.max(peak.get(name) ?? 0, n));
      }
    }
    if (process.env.SHOW) console.log(most, Object.fromEntries(peak), Object.fromEntries(triangles));
    expect(SHAPES.length).toBeLessThanOrEqual(14);
    expect(most).toBeLessThan(90_000);
    for (const [name, n] of peak) expect(n, name).toBeLessThanOrEqual(MOST[name]);
  }, 60_000);

  it('gives each stretch its own character, and the same seed the same world', () => {
    const walk = (): string[] => {
      const { scenery } = world(5);
      const seen: string[] = [];
      for (let s = 0; s < LENGTH; s += 200) {
        for (const x of scenery.stretchesBetween(s, s + 460)) {
          // Ones further off are still being built.
          if (x.start > s + 460) continue;
          const key = `${x.character} ${x.start.toFixed()} ${x.pieces.length}`;
          if (!seen.includes(key)) seen.push(key);
        }
      }
      return seen;
    };
    const first = walk();
    expect(walk()).toEqual(first);
    const kinds = first.map((k) => k.split(' ')[0]);
    expect(new Set(kinds).size).toBe(4);
    kinds.forEach((k, i) => expect(k).not.toBe(kinds[i - 1]));
  });
});
