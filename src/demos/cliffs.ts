import type { Rng } from '../sim/rng';
import type { Block } from './flight';

// The rules know boxes. This grows real rock round each one: split columns,
// ledges, stone teeth, giant trees. Wherever you can fly, the rock covers its
// box completely and never sticks out by more than `SPARE`, so what you see is
// what you hit. Above and below your reach it may go wild.

/** A corner: sideways, up and along the route, then how light it is, how green, and metres to the open edge. */
export type Corner = [x: number, y: number, s: number, tone: number, grow: number, rim: number];
/** The most the rock may stand proud of its box, in metres. */
export const SPARE = 1.6;
/** The band you can reach. */
export const REACH = { low: 2, high: 49 } as const;
const DEEP = -24, FAR = 9;

const slim = (b: Block): boolean => b.x1 - b.x0 < 9 && b.y1 > 28;

/** Can you fly here? Only an edge you could clip gets a bright line. */
const opener = (b: Block, near: readonly Block[], half: number): ((x: number, y: number) => boolean) => {
  const others = near.filter((o) => o !== b && !o.worm && !o.log && o.s0 < b.s1 && o.s1 > b.s0);
  return (x, y) => Math.abs(x) < half + 1 && y > (b.deep ? -13 : REACH.low) && y < REACH.high && !others.some((o) => x > o.x0 && x < o.x1 && y > o.y0 && y < o.y1);
};

/** Every triangle of one stone, three corners at a time. `half` is where the cliffs start. */
export function growRock(b: Block, near: readonly Block[], half: number, rng: Rng): Corner[] {
  const out: Corner[] = [], long = b.s1 - b.s0, thin = slim(b), trunk = b.kind === 'tree';
  const others = near.filter((o) => o !== b && !o.worm && !o.log && o.s0 < b.s1 && o.s1 > b.s0), open = opener(b, near, half);
  const hangs = b.y0 > 0, tall = b.y1 > REACH.high;

  // Side by side columns. Wide ones where the cliffs hide them anyway.
  const cuts = [b.x0];
  if (thin) cuts.push(b.x1);
  else while (cuts.at(-1)! < b.x1 - 0.1) {
    const at = cuts.at(-1)!, step = Math.abs(at) > half + 4 ? 13 : rng.range(4.6, 8.4), rest = b.x1 - at;
    cuts.push(rest < step * 1.5 ? b.x1 : at + step);
  }
  for (let i = 1; i < cuts.length; i++) {
    const x0 = cuts[i - 1]!, x1 = cuts[i]!, wide = x1 - x0, first = i === 1, last = i === cuts.length - 1, mid = (x0 + x1) / 2;
    const tone = trunk ? rng.range(0.5, 0.62) : rng.range(0.86, 1.2), face = rng.range(-0.9, 1.3), slant = rng.range(-0.7, 0.7), side = Math.min(long * 0.5, 2.6);
    // The outline from above: across the front from left to right, then back.
    const plan: [number, number][] = thin
      ? [[0, long * 0.5], [0.14, long * 0.16], [0.5, -0.5], [0.86, long * 0.16], [1, long * 0.5], [0.8, long], [0.2, long]]
      : [[0, side], [0.17 + rng.next() * 0.1, face + slant], [0.73 + rng.next() * 0.1, face - slant], [1, side], [1, long], [0, long]];
    const outer = Math.abs(mid) / half, crest = tall ? 51 + rng.range(0, 9) + Math.max(0, outer - 0.4) * 15 : 0;

    // Rings from the bottom up: height, how far each stands proud, and how much is left of it (1 is all).
    const rings: { y: number; bulge: number; keep: number }[] = [];
    const from = hangs ? b.y0 - rng.range(0.05, 0.3) : DEEP, to = tall ? Math.max(REACH.high + 1, from + 4) : b.y1 + rng.range(0.05, 0.3);
    if (hangs) rings.push({ y: from - rng.range(0.4, SPARE - 0.35), bulge: 0, keep: rng.range(0.4, 0.75) });
    rings.push({ y: from, bulge: hangs ? 0.35 : trunk ? 4.4 : 3, keep: 1 });
    if (trunk) rings.push({ y: -6, bulge: 3, keep: 1 }, { y: -1, bulge: 1.3, keep: 1 }, { y: 6, bulge: 0.5, keep: 1 }, { y: 18, bulge: 0.2, keep: 1 }, { y: 33, bulge: 0.3, keep: 1 });
    else for (let y = Math.max(from + 3.5, -11 + rng.range(0, 5)); y < to - 3.5; y += rng.range(5.5, 11.5)) {
      const lip = rng.range(0.7, 1.35);
      rings.push({ y: y - 1.5, bulge: 0.12 + rng.next() * 0.3, keep: 1 }, { y, bulge: lip, keep: 1 }, { y: y + 1.1, bulge: 0.2 + rng.next() * 0.35, keep: 1 });
    }
    rings.push({ y: to, bulge: trunk ? 0.7 : 0.4, keep: 1 });
    if (tall) rings.push({ y: Math.max(to + 1.5, crest - 3), bulge: trunk ? 1.6 : 0.2, keep: trunk ? 1 : 0.92 }, { y: Math.max(to + 3, crest), bulge: trunk ? 2.6 : 0.5, keep: trunk ? 1 : 0.8 });
    else rings.push({ y: to + rng.range(0.4, SPARE - 0.35), bulge: 0, keep: rng.range(0.5, 0.85) });
    // Next to a hole, the bright line starts and stops exactly where the hole does.
    for (const o of others) for (const y of [o.y0 - 0.2, o.y0 + 0.2, o.y1 - 0.2, o.y1 + 0.2]) {
      const k = rings.findIndex((r) => r.y > y);
      if (k > 0 && y > from + 0.3 && y < to - 0.3) {
        const p = rings[k - 1]!, q = rings[k]!, t = (y - p.y) / (q.y - p.y);
        rings.splice(k, 0, { y, bulge: p.bulge + (q.bulge - p.bulge) * t, keep: 1 });
      }
    }

    const wobble = plan.map(() => rng.range(0.55, 1)), end = rings.length - 1;
    const topOpen = !tall && open(mid, b.y1 + SPARE + 0.4), lowOpen = hangs && open(mid, b.y0 - SPARE - 0.4);
    const at = rings.map((r, j) => plan.map(([u, z], n): Corner => {
      const px = mid + (u - 0.5) * wide * r.keep, way = u < 0.5 ? -1 : u > 0.5 ? 1 : 0, sticks = r.bulge * (thin || r.y < 0 ? 1 : wobble[n]!) * (Math.abs(u - 0.5) > 0.4 ? 1 : 0.4);
      // Neighbours overlap a little, so there is never a crack to see through.
      const x = px + way * Math.max(sticks, r.keep === 1 && Math.abs(u - 0.5) === 0.5 ? 0.06 : 0);
      const y = r.y + (j === end && tall ? (roll(n * 7.1 + b.id * 3.3 + i) - 0.5) * 3 : 0);
      let rim = FAR;
      const behind = Math.max(0, z - (thin ? long * 0.5 : side)) * 2, ofLeft = u * wide + behind, ofRight = (1 - u) * wide + behind;
      if ((first || thin) && r.keep === 1 && open(b.x0 - SPARE - 0.3, r.y)) rim = Math.min(rim, ofLeft);
      if ((last || thin) && r.keep === 1 && open(b.x1 + SPARE + 0.3, r.y)) rim = Math.min(rim, ofRight);
      if (topOpen) rim = Math.min(rim, (rings[end]!.y - r.y) * 1 + (z > side ? 3 : 0));
      if (lowOpen) rim = Math.min(rim, r.y - rings[0]!.y + (z > side ? 3 : 0));
      const bulgy = z < side ? -r.bulge * 0.8 * wobble[n]! : 0;
      return [x, y, b.s0 + z + bulgy + (r.keep < 1 && z < side ? 0.7 : 0), tone * (0.9 + 0.2 * roll(j * 3.1 + n * 1.7 + b.id)), trunk ? 0 : 1, Math.max(0, rim)];
    }));
    const quad = (a: Corner, c: Corner, d: Corner, e: Corner): void => { out.push(a, c, d, a, d, e); };
    for (let j = 1; j <= end; j++) for (let n = 0; n < plan.length; n++) {
      const m = (n + 1) % plan.length, u = plan[n]![0], v = plan[m]![0];
      // Never seen: the back, and the sides that touch the next column.
      if (plan[n]![1] >= long && plan[m]![1] >= long) continue;
      const covered = rings[j]!.y < to + 0.01 && rings[j - 1]!.y > from - 0.01;
      if (!thin && covered && ((u === 1 && v === 1 && !last) || (u === 0 && v === 0 && !first))) continue;
      quad(at[j - 1]![n]!, at[j - 1]![m]!, at[j]![m]!, at[j]![n]!);
    }
    const lid = at[end]!, foot = at[0]!;
    for (let n = 1; n < plan.length - 1; n++) {
      out.push(lid[0]!, lid[n]!, lid[n + 1]!);
      if (hangs) out.push(foot[0]!, foot[n + 1]!, foot[n]!);
    }
  }
  return out;
}

/** Cut stone, laid in courses: what is left of the old city. It fills its box exactly. */
export function layStone(b: Block, near: readonly Block[], half: number, rng: Rng): Corner[] {
  const out: Corner[] = [], open = opener(b, near, half), up = b.y0 > (b.deep ? DEEP : 0), y0 = up ? b.y0 : DEEP, D = 1.2;
  const rim = (x: number, y: number): number => Math.max(0, Math.min(open(b.x0 - D, y) ? x - b.x0 : FAR, open(b.x1 + D, y) ? b.x1 - x : FAR, open(x, b.y1 + D) ? b.y1 - y : FAR, up && open(x, y0 - D) ? y - y0 : FAR));
  const quad = (a: Corner, c: Corner, d: Corner, e: Corner): void => { out.push(a, c, d, a, d, e); };
  const rows = Math.max(1, Math.round((b.y1 - y0) / 2.7)), high = (b.y1 - y0) / rows, wide = b.x1 - b.x0;
  const lay = (x0: number, x1: number, ya: number, yb: number, proud: number, tone: number): void => {
    const bevel = 0.24, at = (x: number, y: number, z: number): Corner => [x, y, b.s0 + z, tone, 0, rim(x, y)];
    const o = [at(x0, ya, 0), at(x1, ya, 0), at(x1, yb, 0), at(x0, yb, 0)] as const, i = [at(x0 + bevel, ya + bevel, -proud), at(x1 - bevel, ya + bevel, -proud), at(x1 - bevel, yb - bevel, -proud), at(x0 + bevel, yb - bevel, -proud)] as const;
    // A stone as wide as its pier has two bright edges, and must stay stone between them.
    const xm = (x0 + x1) / 2, low = at(xm, ya + bevel, -proud), top = at(xm, yb - bevel, -proud), lowOut = at(xm, ya, 0), topOut = at(xm, yb, 0);
    quad(i[0], low, top, i[3]);
    quad(low, i[1], i[2], top);
    quad(o[0], lowOut, low, i[0]);
    quad(lowOut, o[1], i[1], low);
    quad(o[1], o[2], i[2], i[1]);
    quad(o[2], topOut, top, i[2]);
    quad(topOut, o[3], i[3], top);
    quad(o[3], o[0], i[0], i[3]);
  };
  for (let j = 0; j < rows; j++) {
    const ya = y0 + j * high, n = Math.max(1, Math.round(wide / 4.2)), step = wide / n;
    // Every other course starts half a stone in, as a mason would lay it.
    const cuts = [b.x0, ...Array.from({ length: n }, (_, i) => b.x0 + (i + (j % 2 ? 0.5 : 1)) * step).filter((x) => x < b.x1 - 0.6), b.x1];
    for (let i = 1; i < cuts.length; i++) lay(cuts[i - 1]!, cuts[i]!, ya, ya + high, rng.range(0.1, 0.6), rng.range(0.72, 1.16));
  }
  const side = (a: [number, number], c: [number, number], tone: number): void => {
    // The bright line wraps round the corner, then the side falls into shade.
    const at = ([x, y]: [number, number], s: number, r: number): Corner => [x, y, s, tone, y === b.y1 ? 1 : 0, r];
    quad(at(a, b.s0, rim(...a)), at(a, b.s1, FAR), at(c, b.s1, FAR), at(c, b.s0, rim(...c)));
  };
  const steps = Math.max(1, Math.ceil(wide / 9));
  side([b.x1, y0], [b.x1, b.y1], 0.8);
  side([b.x0, b.y1], [b.x0, y0], 0.8);
  for (let i = 0; i < steps; i++) {
    const p = b.x0 + (wide * i) / steps, q = b.x0 + (wide * (i + 1)) / steps;
    side([q, b.y1], [p, b.y1], 1);
    if (up) side([p, y0], [q, y0], 0.6);
  }
  // Broken teeth along the top of anything long.
  if (wide > 14 && b.y1 < REACH.high) for (let x = b.x0 + 1; x < b.x1 - 3; x += 4.6) {
    if (rng.next() < 0.3) continue;
    const top = b.y1 + rng.range(0.6, SPARE - 0.1), tone = rng.range(0.8, 1.1), at = (px: number, y: number, s: number): Corner => [px, y, s, tone, 1, open(x, b.y1 + 2) ? top - y : FAR];
    for (const s of [b.s0 + 0.1, b.s1 - 1.2]) {
      const p = [at(x, b.y1, s), at(x + 2.6, b.y1, s), at(x + 2.6, top, s), at(x, top, s), at(x, b.y1, s + 1.1), at(x + 2.6, b.y1, s + 1.1), at(x + 2.6, top, s + 1.1), at(x, top, s + 1.1)] as const;
      quad(p[0], p[1], p[2], p[3]);
      quad(p[1], p[5], p[6], p[2]);
      quad(p[4], p[0], p[3], p[7]);
      quad(p[3], p[2], [...p[6].slice(0, 5), FAR] as unknown as Corner, [...p[7].slice(0, 5), FAR] as unknown as Corner);
    }
  }
  return out;
}

/** A fallen trunk, from cliff to cliff. */
export function layLog(b: Block, rng: Rng): Corner[] {
  const out: Corner[] = [], { y, lean, r } = b.log!, SIDES = 8, mid = (b.s0 + b.s1) / 2, n = Math.ceil((b.x1 - b.x0) / 5);
  const rings = Array.from({ length: n + 1 }, (_, j) => {
    const x = b.x0 + ((b.x1 - b.x0) * j) / n, k = r * rng.range(1.08, 1.24);
    return Array.from({ length: SIDES }, (_, i): Corner => {
      const a = (i / SIDES) * Math.PI * 2;
      return [x, y + lean * x + Math.sin(a) * k, mid - Math.cos(a) * k, 0.5 + 0.16 * roll(i * 3 + j), 0.8, (1 - Math.abs(Math.sin(a))) * r];
    });
  });
  for (let j = 1; j <= n; j++) for (let i = 0; i < SIDES; i++) {
    const k = (i + 1) % SIDES, p = rings[j - 1]!, q = rings[j]!;
    out.push(p[i]!, q[i]!, q[k]!, p[i]!, q[k]!, p[k]!);
  }
  return out;
}

function roll(n: number): number {
  const v = Math.sin(n * 57.31) * 21753.5453;
  return v - Math.floor(v);
}
