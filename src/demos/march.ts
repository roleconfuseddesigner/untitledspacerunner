import { clamp, lerp, smoothstep } from '../sim/maths';
import { Rng } from '../sim/rng';
import type { Core } from './core';
import type { Block, Foe } from './flight';
import type { Boss, Realm } from './realm';

// The Long March. Bell towers on two legs walk your way, all to one beat, and you
// fly between their legs. Where a foot is depends only on the time, so the ring on
// the water, the warning, and what hits you are the same sum. Rules only.

/** Seconds from one footfall to the next. A foot stands for one beat and swings for one. */
export const BEAT = 1.4;
/** Metres a second they walk. */
const WALK = 9;
/** They set off when you are this near. */
const WAKE = 800;
/** Metres. The water lies far below the lowest you can fly. */
export const RIG = { water: -17, hip: 75, shin: 46, thigh: 46, ankle: 12, lift: 41, foot: { w: 8.5, l: 14, h: 14 }, r: { shin: 7.2, thigh: 7.8 } } as const;
type P3 = readonly [x: number, y: number, s: number];

/** One leg, from hip to sole, in metres of flight. `lift` is how far the sole is off the water. */
export interface Leg { hip: P3; knee: P3; ankle: P3; lift: number }
/** Two bars and a knee that always bends the way it faces. */
export function bend(hip: P3, x: number, s: number, lift: number, face: number): Leg {
  const ankle: P3 = [x, RIG.water + RIG.ankle + lift, s], d = [hip[0] - x, hip[1] - ankle[1], hip[2] - s] as const, l = Math.hypot(...d), { shin, thigh } = RIG;
  const at = clamp((l * l + shin * shin - thigh * thigh) / (2 * l), 0, l), out = Math.sqrt(Math.max(0, shin * shin - at * at)), n = d.map((v) => v / l) as [number, number, number];
  // Forward, less the part of it that runs along the leg.
  let f = [-face * n[2] * n[0], -face * n[2] * n[1], face * (1 - n[2] * n[2])] as [number, number, number];
  const fl = Math.hypot(...f) || 1;
  f = f.map((v) => v / fl) as [number, number, number];
  return { hip, ankle, lift, knee: [0, 1, 2].map((i) => ankle[i]! + n[i]! * at + f[i]! * out) as unknown as P3 };
}
const rod = (a: P3, b: P3, x: number, y: number, s: number): number => {
  const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]] as const, k = clamp(((x - a[0]) * d[0] + (y - a[1]) * d[1] + (s - a[2]) * d[2]) / (d[0] ** 2 + d[1] ** 2 + d[2] ** 2 || 1), 0, 1);
  return Math.hypot(a[0] + d[0] * k - x, a[1] + d[1] * k - y, a[2] + d[2] * k - s);
};
/** Room between a point and a leg. Below 0 is inside it. */
export function legGap(l: Leg, x: number, y: number, s: number): number {
  const { w, l: long, h } = RIG.foot, sole = RIG.water + l.lift;
  return Math.min(rod(l.ankle, l.knee, x, y, s) - RIG.r.shin, rod(l.knee, l.hip, x, y, s) - RIG.r.thigh, Math.hypot(Math.max(Math.abs(x - l.ankle[0]) - w, 0), Math.max(sole - y, y - sole - h, 0), Math.max(Math.abs(s - l.ankle[2]) - long, 0)));
}
/** Up fast, across, then down hard. */
const heave = (u: number): number => (u < 0.74 ? smoothstep(0, 0.42, u) : 1 - ((u - 0.74) / 0.26) ** 2);
const across = (u: number): number => smoothstep(0.04, 0.86, u);

/** Where a foot is, and where it comes down next. */
export interface Step { x: number; s: number; lift: number; /** From 0 to 1 while it swings, or -1 while it stands. */ swing: number; to: number }
export interface Walker {
  s0: number; x: number;
  /** From the middle to each foot. */
  wide: number;
  /** When it set off, on a beat. */
  since: number;
  /** The two things in your way. Their ends move with the feet. */
  legs: Block[];
}
const NEVER = Infinity, AWAY = -1e5;

export const bodyAt = (w: Walker, t: number): number => w.s0 + WALK * Math.max(0, t - w.since);
export function footAt(w: Walker, k: 0 | 1, t: number): Step {
  // It lands on every second beat, a little ahead of the body.
  const beat = t / BEAT, n = Math.floor((beat - k) / 2) * 2 + k, u = beat - n, at = (b: number): number => bodyAt(w, (b + 0.5) * BEAT), a = at(n), b = at(n + 2), x = w.x + (k ? 1 : -1) * w.wide;
  if (u < 1 || b - a < 1) return { x, s: a, lift: 0, swing: -1, to: a };
  return { x, s: lerp(a, b, across(u - 1)), lift: RIG.lift * heave(u - 1) * Math.min(1, (b - a) / (WALK * BEAT)), swing: u - 1, to: b };
}
export function legAt(w: Walker, k: 0 | 1, t: number): Leg {
  const f = footAt(w, k, t);
  return bend([w.x + (k ? 1 : -1) * w.wide * 0.62, RIG.hip, bodyAt(w, t)], f.x, f.s, f.lift, 1);
}

export class March implements Realm {
  walkers: Walker[] = [];
  /** Where the cliffs stand back, so there is room for them. */
  open: { from: number; to: number }[] = [];
  /** A fresh one each stretch, as you may fly straight on through the same land. */
  boss = new Bellwether();
  private lastBeat = -1;

  lay(g: Core): void {
    const rng = new Rng(Math.floor(g.rng.next() * 2 ** 32)), first = g.stage === 1, end = g.length * g.bossShare;
    this.walkers = [];
    this.boss = new Bellwether();
    this.open = [];
    let s = first ? 1290 : 620;
    while (s < end - 330) {
      // More of them at once, and sooner after each other, as the day goes on.
      const n = g.heat < 1.6 ? 1 : g.heat < 3.6 ? 1 + Math.round(rng.next()) : 2 + Math.round(rng.next()), step = 118;
      const cave = g.caves.find((c) => s - 90 < c.to && s + 230 + (n - 1) * step > c.from);
      if (cave) {
        s = cave.to + 100;
        continue;
      }
      let side = rng.next() < 0.5 ? -1 : 1;
      for (let i = 0; i < n; i++, side = -side) {
        // The first one you ever meet stands wide.
        const easy = first && !this.walkers.length, wide = easy ? 21 : rng.range(16.5, 20);
        this.walkers.push({ s0: s + i * step, x: easy ? 0 : side * rng.range(n > 1 ? 4 : 0, n > 1 ? 8 : 6), wide, since: NEVER, legs: [] });
      }
      this.open.push({ from: s - 50, to: s + (n - 1) * step + 150 });
      s += g.cruise * rng.range(20, 27) / (1 + g.heat * 0.09) + (n - 1) * step;
    }
    const boss = g.theirs ? end : Infinity;
    this.clear(g, boss);
    for (const w of this.walkers) w.legs = [0, 1].map((k) => this.leg(g, w, k as 0 | 1));
    if (g.theirs) this.boss.lay(g, new Rng(Math.floor(rng.next() * 2 ** 32)));
    this.place(g);
  }
  /** Nothing else stands in their way, or in the way of the boss. Things made of several stones go as a whole. */
  private clear(g: Core, boss: number): void {
    const kept: Block[] = [], taken = (b: Block): boolean => b.s1 > boss + 60 || this.open.some((o) => b.s1 > o.from - 30 && b.s0 < o.to + 30);
    for (let i = 0; i < g.blocks.length;) {
      let j = i + 1;
      while (j < g.blocks.length && Math.abs(g.blocks[j]!.s0 - g.blocks[j - 1]!.s0) < 34) j++;
      const group = g.blocks.slice(i, j);
      if (!group.some(taken)) kept.push(...group);
      i = j;
    }
    g.blocks = kept.map((b, id) => ({ ...b, id }));
    g.holes = g.holes.filter((h) => h.s < boss + 60 && !this.open.some((o) => h.s > o.from - 30 && h.s < o.to + 30));
    // What is worth having hangs between the legs.
    const xs = Array.from({ length: 25 }, (_, i) => i - 12);
    g.pickups = g.pickups.filter((p) => {
      const o = this.open.find((q) => p.s > q.from - 90 && p.s < q.to + 90);
      if (!o) return true;
      const y = clamp(p.y, 9, 30), tight = (x: number, s: number): number => Math.min(g.lane(x, y, s), ...this.walkers.filter((w) => w.s0 > s - 230 && w.s0 < s + 94).flatMap((w) => [0, 1].map((k) => legGap(legAt(w, k as 0 | 1, 0), x, y, w.s0))));
      // Where it was, or else a little before or after them.
      for (const s of [p.s, o.from - 60, o.from - 100, o.to + 100, o.to + 140]) {
        if (s !== p.s && g.pickups.some((q) => q !== p && Math.abs(q.s - s) < 90)) continue;
        const x = xs.reduce((a, b) => (tight(b, s) > tight(a, s) ? b : a));
        if (tight(x, s) < 4) continue;
        Object.assign(p, { x, y, s });
        return true;
      }
      return false;
    });
    g.pickups.sort((a, b) => a.s - b.s);
    g.seams = g.seams.filter((m) => !this.open.some((o) => m.s > o.from && m.s < o.to));
  }
  private leg(g: Core, w: Walker, k: 0 | 1): Block {
    const id = g.blocks.length, x = w.x + (k ? 1 : -1) * w.wide;
    // Where it will be when you get there, if you hold this speed.
    const own = (px: number, py: number, s: number): number => legGap(legAt(w, k, g.time + Math.max(0, s - g.s) / Math.max(40, g.speed)), px, py, s);
    const b: Block = { id, kind: 'leg', x0: x - 8.5, x1: x + 8.5, y0: 0, y1: 62, s0: w.s0 - 15, s1: w.s0 + 15, own };
    g.blocks.push(b);
    return b;
  }
  private place(g: Core): void {
    for (const w of this.walkers) if (w.since < NEVER) for (const k of [0, 1] as const) {
      const b = w.legs[k]!, v = Math.max(40, g.speed);
      let s = footAt(w, k, g.time).s;
      for (let i = 0; i < 2; i++) s = footAt(w, k, g.time + Math.max(0, s - g.s) / v).s;
      b.s0 = s - 15;
      b.s1 = s + 15;
    }
  }
  tick(g: Core, dt: number): void {
    const beat = Math.floor(g.time / BEAT), fell = beat !== this.lastBeat;
    for (const w of this.walkers) {
      if (w.since === NEVER) {
        if (w.s0 - g.s < WAKE) w.since = (beat + 1) * BEAT;
      } else if (fell && g.s < w.s0 + 260) {
        const k = (((beat % 2) + 2) % 2) as 0 | 1, f = footAt(w, k, g.time), d = f.s - g.s;
        if (g.time - w.since > BEAT * 1.5 && d > -30 && d < 460) stomp(g, f.x, d);
      }
    }
    this.lastBeat = beat;
    // Small foes step round a leg.
    for (const w of this.walkers) {
      const s = bodyAt(w, g.time), near = g.foes.filter((e) => e.kind !== 'titan' && Math.abs(g.s + e.d - s) < 46);
      if (near.length) for (const k of [0, 1] as const) {
        const l = legAt(w, k, g.time);
        for (const e of near) if (legGap(l, e.x, e.y, g.s + e.d) < e.r + 3) e.x += (e.x < l.ankle[0] ? -1 : 1) * 46 * dt;
      }
    }
    this.place(g);
    this.boss.after(g);
  }
  spawn(g: Core): boolean { return this.boss.stage !== 'away' && !!g.boss; }
  half(_g: Core, s: number, w: number): number { return this.boss.half(s, w); }
  roof(_g: Core, s: number): number | null { return this.boss.roof(s); }
}

/** A foot comes down: louder and wetter the nearer it is. */
const stomp = (g: Core, x: number, d: number, big = 1): void => g.fx('stomp', { x, y: RIG.water, d }, big * clamp(1.15 - Math.abs(d) / 420, 0.12, 1.1));

// ---- The boss ----

/** A bar across the works. Everything inside is made of these. Angles in radians, `beat` moves it up and down. */
export interface Bar { x: number; y: number; long: number; thick: number; turn: number; spin: number; beat: number; /** Turns about the middle of the gallery, not its own. */ hub?: boolean }
export interface Works { s: number; deep: number; bars: Bar[]; id: number; block?: Block }
export const GALLERY = { half: 17.5, roof: 37, middle: 18.5 } as const;
/** How the bars lie at a time. */
export const barAt = (b: Bar, t: number): { x: number; y: number; turn: number } => {
  const turn = b.turn + b.spin * t, move = b.beat ? b.beat * Math.sin((t / BEAT) * Math.PI) ** 2 : 0;
  return b.hub ? { x: Math.cos(turn) * b.long, y: GALLERY.middle + Math.sin(turn) * b.long, turn } : { x: b.x, y: b.y + move, turn };
};
const barGap = (b: Bar, x: number, y: number, t: number): number => {
  const p = barAt(b, t), c = Math.cos(p.turn), n = Math.sin(p.turn), u = (x - p.x) * c + (y - p.y) * n, v = (y - p.y) * c - (x - p.x) * n;
  return Math.hypot(Math.max(Math.abs(u) - b.long, 0), Math.max(Math.abs(v) - b.thick, 0));
};

type Stage = 'away' | 'turn' | 'pass' | 'vault' | 'kneel' | 'inside' | 'out';
const PASS = 6.2, VAULT = 1.9, FAR = 245, STRIDE = 1.1, REACH = 38, LAMPS = 3, PASSES = 4;
/** Seconds the heart lasts at the very least, and when it gives out by itself. */
const HEART = { least: 5, most: 13 } as const;
/** Share of its health behind each lamp. The rest is the heart. */
const LAMP = 0.15;

export class Bellwether implements Boss {
  readonly id = 'bellwether';
  readonly name = 'The Bellwether';
  /** The stretch grows by this many seconds of flight. */
  readonly needs = 64;
  stage: Stage = 'away';
  t = 0;
  /** The body: metres ahead, sideways, how far it is off its usual height, and which way it faces. 1 is towards you. */
  d = 0; x = 0; y = 0; turned = 0;
  broken = 0;
  passes = 0;
  /** This pass's lamp is out already. */
  private struck = false;
  /** Where the bay is, once it kneels, and where you come out. */
  mouth = AWAY; exit = AWAY;
  /** 0 is shut, 1 is open. */
  hatch = 0;
  works: Works[] = [];
  stumps: Block[] = [];
  private seed = 1;
  private feet = 0;
  private spat = 0;

  lay(g: Core, rng: Rng): void {
    this.seed = Math.floor(rng.next() * 1e6) + 1;
    for (const k of [0, 1] as const) {
      const id = g.blocks.length;
      g.blocks.push({ id, kind: 'leg', x0: -9, x1: 9, y0: 0, y1: 62, s0: AWAY, s1: AWAY, own: (x, y, s) => this.legRoom(g, k, x, y, s) });
      this.stumps.push(g.blocks.at(-1)!);
    }
    const makes = [this.low, this.wheel, this.posts, this.press, this.cross, this.high];
    for (let i = 0, last = -1; i < 18; i++) {
      let pick = i < 3 ? i : Math.floor(rng.next() * makes.length);
      if (pick === last) pick = (pick + 1) % makes.length;
      last = pick;
      const w: Works = { s: AWAY, deep: 4, bars: makes[pick]!(rng), id: g.blocks.length };
      this.works.push(w);
      g.blocks.push({ id: w.id, kind: 'works', x0: -18, x1: 18, y0: 0, y1: 62, s0: AWAY, s1: AWAY, own: (x, y, s) => {
        const t = g.time + Math.max(0, s - g.s) / Math.max(40, g.speed), along = Math.max(w.s - s, s - w.s - w.deep, 0);
        return Math.hypot(Math.min(...w.bars.map((b) => barGap(b, x, y, t))), along);
      } });
      w.block = g.blocks.at(-1)!;
    }
  }
  // Each leaves at least one gap you could drive a second ship through.
  private readonly bar = (x: number, y: number, long: number, thick: number, turn = 0, spin = 0, beat = 0, hub = false): Bar => ({ x, y, long, thick, turn, spin, beat, hub });
  private readonly low = (r: Rng): Bar[] => [this.bar(0, r.range(9, 14), 20, 2), this.bar(r.range(-8, 8), 3, 1.6, 8, 0)];
  private readonly high = (r: Rng): Bar[] => [this.bar(0, r.range(19, 24), 20, 2.2), this.bar(-r.range(6, 11), 32, 1.6, 10, 0)];
  private readonly posts = (r: Rng): Bar[] => { const x = r.range(6.5, 9); return [-1, 1].map((k) => this.bar(k * x + r.range(-2, 2), 18, 2, 20)); };
  private readonly wheel = (r: Rng): Bar[] => { const turn = r.range(0, 6), spin = (r.next() < 0.5 ? -1 : 1) * r.range(0.5, 0.95); return [0, 1, 2].map((i) => this.bar(0, 0, 10.5, 1.5, turn + (i * Math.PI * 2) / 3, spin, 0, true)); };
  private readonly press = (r: Rng): Bar[] => { const y = r.range(15, 22); return [this.bar(0, y + 20, 20, 9.5, 0, 0, -3.5), this.bar(0, y - 20, 20, 9.5, 0, 0, 3.5)]; };
  private readonly cross = (r: Rng): Bar[] => [this.bar(r.range(-3, 3), 18.5, 26, 1.8, r.range(0.6, 0.95)), this.bar(r.range(-3, 3), 18.5, 26, 1.8, -r.range(0.6, 0.95))];

  arrive(g: Core): void {
    if (!this.works.length) this.lay(g, new Rng(Math.floor(g.rng.next() * 2 ** 32)));
    const e = g.add('titan', 0, 30, this.id);
    e.max = e.hp *= 1.25;
    e.shut = true;
    this.go('turn');
    this.come(g, e, 0);
  }
  private go(stage: Stage): void {
    this.stage = stage;
    this.t = 0;
  }
  /** It stands far off with its back to you. Then it hears you. */
  come(g: Core, e: Foe, t: number): void {
    this.d = FAR + g.speed * 2.85 * (1 - t);
    this.turned = smoothstep(0.25, 0.9, t);
    this.y = -3 * Math.sin(Math.PI * smoothstep(0.86, 1, t));
    Object.assign(e, { x: 0, y: 34, d: this.d, shut: true, r: 5 });
  }
  /** How far ahead the body is, some time into a pass. It lets you look, then lets you come. */
  private lead(t: number): number { return FAR - (FAR + 32) * clamp(t / PASS, 0, 1.2) ** 1.55; }
  /** Which side each footfall leans to. Never so far in that the legs close. */
  private lean(n: number): number { return Math.abs(Math.sin((n + this.seed) * 78.233 + this.passes * 3.1) * 43758.5) % 1; }
  /** Where a foot is, `t` seconds into a pass. It runs backwards before you, one foot and then the other. */
  footfall(k: 0 | 1, t: number): Step {
    const beat = t / STRIDE, n = Math.floor((beat - k) / 2) * 2 + k, u = beat - n, x = (m: number): number => (k ? 1 : -1) * (16.5 + 5 * this.lean(m)), body = this.lead(t);
    if (u < 1) return { x: x(n), s: body + REACH * (1 - 2 * u), lift: 0, swing: -1, to: body };
    // Once it is behind you it stays there. Nothing ever comes at you from the back.
    if (this.lead((n + 1) * STRIDE) - REACH < 10) return { x: x(n), s: body - REACH, lift: 0, swing: -1, to: body };
    const v = u - 1, down = (n + 2) * STRIDE;
    return { x: lerp(x(n), x(n + 2), across(v)), s: body + REACH * (2 * across(v) - 1), lift: RIG.lift * heave(v), swing: v, to: this.lead(down) + REACH };
  }
  /** How far to the side a foot in the air comes down. */
  lands(k: 0 | 1): number { return this.footfall(k, (Math.floor((this.t / STRIDE - k) / 2) * 2 + k + 2.01) * STRIDE).x; }
  /** Both legs now, in metres ahead of you. */
  legs(): [Leg, Leg] {
    return [0, 1].map((n) => {
      const k = n as 0 | 1, side = k ? 1 : -1, hip = (out = 0): P3 => [this.x + side * lerp(11.5, 27.5, out), RIG.hip + this.y, this.d], face = 1 - 2 * this.turned;
      if (this.stage === 'pass') return bend(hip(), this.footfall(k, this.t).x, this.footfall(k, this.t).s, this.footfall(k, this.t).lift, face);
      if (this.stage === 'vault') {
        // Tucked in the air, reaching as it lands.
        const u = this.t / VAULT, tuck = Math.sin(Math.PI * clamp(u, 0, 1));
        return bend(hip(), side * 18, this.d + (this.broken >= LAMPS ? 0 : (k ? 1 : -1) * 16 * u), this.y + 26 * tuck, face);
      }
      const fold = this.stage === 'kneel' || this.stage === 'inside' ? smoothstep(0.1, 1, this.t + (this.stage === 'inside' ? 9 : 0)) : 0;
      return bend(hip(fold), side * lerp(18, 27, fold), this.d, 0, face);
    }) as [Leg, Leg];
  }
  private legRoom(g: Core, k: 0 | 1, x: number, y: number, s: number): number {
    if (this.stage !== 'pass') return Infinity;
    let t = this.t;
    // Not here yet: what matters is how it stands when you meet.
    if (s - g.s > 13) while (t < PASS + 0.6 && this.footfall(k, t).s > 0) t += 0.05;
    const f = this.footfall(k, t), at = t === this.t ? s - g.s : f.s, side = k ? 1 : -1;
    return legGap(bend([side * 11.5, RIG.hip, this.lead(t)], f.x, f.s, f.lift, -1), x, y, at);
  }

  move(g: Core, e: Foe, dt: number): void {
    this.t += dt;
    e.timer = 9;
    e.flash = Math.max(0, e.flash);
    const { t } = this;
    if (this.stage === 'turn') {
      this.stage = 'pass';
      this.t = 0;
      this.feet = 0;
      this.struck = false;
    } else if (this.stage === 'pass') this.pass(g, e, t);
    else if (this.stage === 'vault') this.vault(g, e, t);
    else if (this.stage === 'kneel') this.kneel(g, e, t);
    else if (this.stage === 'inside') this.inside(g, e, t, dt);
    e.d = Math.max(6, e.d);
  }
  /** Which knee burns now, or the bell between them. */
  get lamp(): P3 {
    if (this.broken >= 2) return [this.x + 6 * Math.sin(this.t * 1.7), 33 + this.y, this.d - 26];
    const { knee } = this.legs()[this.broken as 0 | 1];
    return [knee[0], Math.min(44, knee[1]), knee[2] - 9];
  }
  private pass(g: Core, e: Foe, t: number): void {
    this.d = this.lead(t);
    this.x = (this.footfall(0, t).x + this.footfall(1, t).x) / 2;
    this.y = -4 * Math.abs(Math.sin((t / STRIDE) * Math.PI));
    this.turned = 1;
    const beat = Math.floor(t / STRIDE);
    if (beat !== this.feet) {
      this.feet = beat;
      const k = ((beat % 2) as 0 | 1), f = this.footfall(k, t);
      stomp(g, f.x, f.s, 1.1);
      // Every footfall throws up a low spread, with room between.
      if (f.s > 95 && !this.struck) for (let i = -2; i <= 2; i++) if (i !== (beat % 3) - 1) this.spit(g, f.x, 6, f.s, i * 8.5, 0);
    }
    const [x, y, d] = this.lamp;
    Object.assign(e, { x, y, d, r: 5.4, shut: this.struck || d < 8 });
    e.least = this.struck ? undefined : e.max * (1 - LAMP * (this.broken + 1));
    if (t < PASS) return;
    this.passes++;
    // It tires, whether you hit it or not. Nobody is stuck here.
    if (!this.struck && PASSES - this.passes < LAMPS - this.broken) this.snuff(g, e);
    this.go('vault');
    g.fx('rubble', { x: 0, y: 30, d: 12 }, 1);
  }
  private snuff(g: Core, e: Foe): void {
    const [x, y, d] = this.lamp;
    e.hp = e.max * (1 - LAMP * (this.broken + 1));
    e.least = undefined;
    e.shut = this.struck = true;
    this.broken++;
    g.fx('snap', { x, y, d: Math.max(14, d) }, 6, 0xffb14a);
    g.bullets = [];
  }
  private vault(g: Core, e: Foe, t: number): void {
    const u = clamp(t / VAULT, 0, 1), last = this.broken >= LAMPS, far = last ? g.speed * 3.5 + 34 : FAR;
    this.d = lerp(this.lead(PASS), far, u * u * (3 - 2 * u));
    this.y = 88 * Math.sin(Math.PI * u) ** 0.8;
    this.x *= 0.95;
    Object.assign(e, { x: 0, y: 40, d: this.d, shut: true });
    if (u < 1) return;
    for (const k of [-1, 1]) stomp(g, k * 18, this.d, 1.5);
    g.fx('slam', { x: 0, y: -6, d: this.d }, 9, 0xd8a08a);
    this.y = 0;
    this.feet = 0;
    this.struck = false;
    if (!last) return this.go('pass');
    this.go('kneel');
    this.mouth = g.s + this.d - 34;
    this.exit = this.mouth + 9e4;
    const gap = Math.max(74, g.speed * 0.86);
    this.works.forEach((w, i) => {
      w.s = this.mouth + 95 + i * gap;
      Object.assign(w.block!, { s0: w.s, s1: w.s + w.deep });
      g.smashed.delete(w.id);
    });
    for (const p of g.pickups) if (p.s > this.mouth - 60) p.gone = true;
    g.seams = g.seams.filter((m) => m.s < this.mouth - 60);
  }
  private kneel(g: Core, e: Foe, t: number): void {
    this.d = this.mouth + 34 - g.s;
    this.y = KNEEL * smoothstep(0.1, 1, t);
    this.hatch = smoothstep(1, 1.9, t);
    if (t > 1 && !this.spat) {
      this.spat = 1;
      stomp(g, 0, this.d - 30, 1.5);
      g.fx('titan', { x: 0, y: GALLERY.middle, d: this.d - 34 }, 1, 0xff5a3a);
    }
    Object.assign(e, { x: 0, y: GALLERY.middle, d: this.d + 50, r: 7, shut: true });
    if (g.s > this.mouth) {
      this.go('inside');
      this.spat = 0;
      g.safe = Math.max(g.safe, 0.4);
    }
  }
  private inside(g: Core, e: Foe, t: number, dt: number): void {
    this.d = this.mouth + 34 - g.s;
    // The heart runs from you on its rail, and never quite gets away.
    e.d = lerp(e.d, 74 + 10 * Math.sin(t * 0.9), clamp(dt * 1.6, 0, 1));
    e.x = 8.5 * Math.sin(t * 0.95) * smoothstep(0, 2, t);
    e.y = GALLERY.middle + 7 * Math.sin(t * 1.37) * smoothstep(0, 2, t);
    e.shut = t < 0.4;
    const left = 1 - LAMP * LAMPS;
    e.least = t < HEART.least ? e.max * left * (1 - t / HEART.least) : undefined;
    if (t > HEART.most) e.hp -= (e.max * left * dt) / 1.5;
    if (Math.floor(t / 1.9) + 1 !== this.spat) {
      if (this.spat) for (let i = 0; i < 9; i++) if (i % 3 !== this.spat % 3) this.spit(g, e.x, e.y, e.d - 7, Math.cos(i * 0.698) * 9, Math.sin(i * 0.698) * 9);
      this.spat = Math.floor(t / 1.9) + 1;
    }
  }
  private spit(g: Core, x: number, y: number, d: number, ox: number, oy: number): void {
    const v = 78, t = d / v;
    g.bullets.push({ x, y, d, vx: (g.x + ox - x) / t, vy: (Math.max(3, g.y + oy) - y) / t, vd: -v, life: 3.4, near: false });
    g.fx('spit', { x, y, d }, 1);
  }
  /** After the fight of each step: is a lamp out, is it over, and where are its feet. */
  after(g: Core): void {
    const e = g.foes.find((o) => o.holds === this.id);
    if (e && this.stage === 'pass' && !this.struck && e.least !== undefined && e.hp <= e.least * 1.0001) this.snuff(g, e);
    if (this.stage !== 'away' && this.stage !== 'out' && (!e || (e.hp <= 0 && e.least === undefined && !e.shut)) && g.coming === 0) {
      // Out through its back, and into the light.
      this.exit = this.stage === 'inside' ? g.s + g.speed * 0.42 : AWAY;
      if (this.stage !== 'inside') this.mouth = AWAY;
      this.go('out');
      const word = g.words.find((w) => w.text === 'Titan down');
      if (word) word.text = `${this.name} falls`;
      g.safe = Math.max(g.safe, 2);
      for (const w of this.works) Object.assign(w.block!, { s0: AWAY, s1: AWAY });
      for (const k of [0, 1] as const) g.fx('slam', { x: k ? 9 : -9, y: 18, d: 40 }, 8, 0xffb14a);
    }
    if (this.stage === 'away') return;
    for (const k of [0, 1] as const) {
      const b = this.stumps[k]!, on = this.stage === 'pass', f = on ? this.footfall(k, this.t) : null;
      if (f && f.s > 60) g.smashed.delete(b.id);
      Object.assign(b, f ? { s0: g.s + f.s - 15, s1: g.s + f.s + 15, x0: f.x - 8.5, x1: f.x + 8.5 } : { s0: AWAY, s1: AWAY });
    }
  }
  /** The knees make a gate, and the gate leads into the bay. */
  half(s: number, w: number): number {
    if (this.mouth === AWAY) return w;
    return lerp(w, GALLERY.half, smoothstep(this.mouth - 85, this.mouth - 12, s) * (1 - smoothstep(this.exit, this.exit + 70, s)));
  }
  roof(s: number): number | null {
    if (this.mouth === AWAY || s < this.mouth - 45 || s > this.exit + 40) return null;
    return lerp(86, GALLERY.roof, smoothstep(this.mouth - 45, this.mouth - 5, s) * (1 - smoothstep(this.exit, this.exit + 40, s)));
  }
}
/** How far it sinks to put its bay on the water. */
export const KNEEL = -66;
