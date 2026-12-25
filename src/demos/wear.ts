import { clamp } from '../sim/maths';
import { Flight, SHIP, TRAITS, type Foe, type Limb, type Readout, type Spot, type Trait, type Traits } from './flight';

// Demo 2. Every weapon is attached to something trying to kill you. Shoot it
// off, fly into it, and it bolts on where you caught it. Parts are shapes made
// of cells, and touching parts share their powers.

export const CELL = 1.15;
const WIDE = 5, HIGH = 3;
type Gun = { every: number; damage: number; homing?: boolean; pellets?: number };
export interface PartKind { name: string; cells: readonly (readonly [number, number])[]; colour: number; trait?: Trait; gun?: Gun; plate?: boolean }
export const KINDS: Record<string, PartKind> = {
  cannon: { name: 'Cannon', cells: [[0, 0], [1, 0], [2, 0]], colour: 0xffd9a0, gun: { every: 0.75, damage: 34 } },
  gatling: { name: 'Gatling', cells: [[0, 0], [1, 0]], colour: 0xffb870, gun: { every: 0.11, damage: 5 } },
  rockets: { name: 'Rockets', cells: [[0, 0], [1, 0], [0, 1], [1, 1]], colour: 0xff9a8a, gun: { every: 1.1, damage: 15, homing: true, pellets: 3 } },
  scatter: { name: 'Scattergun', cells: [[0, 0], [1, 0], [0, 1]], colour: 0xffe0c0, gun: { every: 0.7, damage: 7, pellets: 6 } },
  fire: { name: 'Fire tank', cells: [[0, 0], [0, 1]], colour: TRAITS.fire.colour, trait: 'fire' },
  frost: { name: 'Frost horn', cells: [[0, 0]], colour: TRAITS.frost.colour, trait: 'frost' },
  bolt: { name: 'Bolt coil', cells: [[0, 0], [1, 0], [1, 1]], colour: TRAITS.bolt.colour, trait: 'bolt' },
  bomb: { name: 'Bomb rack', cells: [[0, 0], [0, 1], [0, 2]], colour: TRAITS.bomb.colour, trait: 'bomb' },
  plate: { name: 'Armour plate', cells: [[0, 0], [1, 0], [2, 0], [3, 0]], colour: 0xb9c0d8, plate: true },
};
const DEAL = ['gatling', 'fire', 'cannon', 'bolt', 'plate', 'scatter', 'frost', 'rockets', 'bomb'];

export interface Bolted { id: number; kind: string; cells: [number, number][]; reload: number; traits: Traits; strength: number; age: number }
export interface Adrift extends Spot { kind: string; left: number; vx: number; vy: number; spin: number }

const near = (a: readonly number[], b: readonly number[]): boolean => Math.abs(a[0]! - b[0]!) + Math.abs(a[1]! - b[1]!) === 1;

export class Wear extends Flight {
  readonly length = 6600;
  readonly hints = ['Kill something and its weapon breaks off', 'Fly into it. It bolts on where you touch it', 'Touching parts share their powers', 'You get wider. Double tap drops the outer part as a bomb'];
  parts: Bolted[] = [];
  adrift: Adrift[] = [];
  brought = new Set<string>();
  protected tough = 2;
  private dealt = 1;
  private ids = 1;

  protected begin(): void {
    this.parts = [];
    this.adrift = [];
    this.brought = new Set();
    this.dealt = 1;
    this.gun = { damage: 6, every: 0.14 };
    this.bolt('gatling', 1, 0);
  }
  protected spawn(wave: number): void {
    const deal = (): string => DEAL[this.dealt++ % DEAL.length]!;
    if (wave % 3 === 2) this.flock('mite', 5 + Math.floor(this.done * 7));
    else {
      this.flock(wave % 3 ? 'ram' : 'gunner', 1, deal());
      if (wave > 1) this.flock('gunner', 1, deal());
      if (this.done > 0.3) this.flock('ram', 1 + Math.floor(this.done * 3));
    }
  }
  protected killed(e: Foe): void {
    if (!e.holds) return;
    this.adrift.push({ x: clamp(e.x, -20, 20), y: clamp(e.y, 7, 36), d: e.d, kind: e.holds, left: 6, vx: 0, vy: 0, spin: this.rng.range(0, 6) });
  }

  private taken(x: number, y: number): boolean {
    return (x === 0 && y === 0) || this.parts.some((p) => p.cells.some((c) => c[0] === x && c[1] === y));
  }
  /** The free place nearest to where it touched you, in any of its four turns. */
  fit(kind: string, dx: number, dy: number): [number, number][] | null {
    let best: [number, number][] | null = null, cost = Infinity;
    const n = Math.hypot(dx, dy) || 1, tx = (dx / n) * 1.6, ty = (dy / n) * 1.6, all: (readonly number[])[] = [[0, 0], ...this.parts.flatMap((p) => p.cells)];
    for (let turn = 0; turn < 4; turn++) {
      const shape = KINDS[kind]!.cells.map(([x, y]) => (turn === 0 ? [x, y] : turn === 1 ? [-y, x] : turn === 2 ? [-x, -y] : [y, -x]) as [number, number]);
      for (let x = -WIDE; x <= WIDE; x++) for (let y = -HIGH; y <= HIGH; y++) {
        const cells = shape.map(([a, b]) => [a + x, b + y] as [number, number]);
        if (cells.some(([a, b]) => Math.abs(a) > WIDE || Math.abs(b) > HIGH || this.taken(a, b))) continue;
        // Never right above the cockpit: you need to see where you are going.
        if (cells.some(([a, b]) => a === 0 && b > 1) || !cells.some((c) => all.some((o) => near(c, o)))) continue;
        const mx = cells.reduce((t, c) => t + c[0], 0) / cells.length, my = cells.reduce((t, c) => t + c[1], 0) / cells.length;
        const c = Math.hypot(mx - tx, (my - ty) * 1.3) + Math.hypot(mx, my) * 0.4;
        if (c < cost) [best, cost] = [cells, c];
      }
    }
    return best;
  }
  bolt(kind: string, dx: number, dy: number): boolean {
    const cells = this.fit(kind, dx, dy);
    if (!cells) return false;
    this.parts.push({ id: this.ids++, kind, cells, reload: 0.2, traits: {}, strength: KINDS[kind]!.plate ? 3 : 1, age: 0 });
    this.brought.add(kind);
    this.wire();
    return true;
  }
  /** Touching parts share powers. Two guns that touch fire faster. */
  private wire(): void {
    for (const p of this.parts) {
      const own = KINDS[p.kind]!;
      p.traits = own.trait ? { [own.trait]: true } : {};
      for (const o of this.touching(p)) {
        const t = KINDS[o.kind]!.trait;
        if (t) p.traits[t] = true;
      }
    }
  }
  touching(p: Bolted): Bolted[] { return this.parts.filter((o) => o !== p && o.cells.some((a) => p.cells.some((b) => near(a, b)))); }

  protected limbs(): Limb[] {
    return this.parts.flatMap((p) => p.cells.map(([x, y]) => ({ x: this.x + x * CELL, y: this.y + y * CELL, d: 0, r: 0.42, id: p.id })));
  }
  protected limbHit(id: number, by: string): void {
    const p = this.parts.find((o) => o.id === id);
    if (!p) return;
    if (--p.strength > 0) {
      this.say('Armour held', true);
      return;
    }
    this.lose(p);
    this.say(`${by} knocked off your ${KINDS[p.kind]!.name.toLowerCase()}`);
  }
  /** Anything left hanging in the air goes too. */
  private lose(p: Bolted): Bolted[] {
    this.parts = this.parts.filter((o) => o !== p);
    const held: (readonly number[])[] = [[0, 0]], stay = new Set<Bolted>();
    for (let again = true; again;) {
      again = false;
      for (const o of this.parts) if (!stay.has(o) && o.cells.some((c) => held.some((h) => near(c, h)))) {
        stay.add(o);
        held.push(...o.cells);
        again = true;
      }
    }
    const gone = [p, ...this.parts.filter((o) => !stay.has(o))];
    this.parts = this.parts.filter((o) => stay.has(o));
    for (const o of gone) this.fx('off', { x: this.x + o.cells[0]![0] * CELL, y: this.y + o.cells[0]![1] * CELL, d: 0 }, 1, KINDS[o.kind]!.colour);
    this.wire();
    return gone;
  }
  private outer(): Bolted | undefined {
    const far = (p: Bolted): number => Math.max(...p.cells.map((c) => Math.hypot(c[0], c[1])));
    return [...this.parts].sort((a, b) => far(b) - far(a))[0];
  }
  protected struck(by: string): void {
    const p = this.outer();
    if (!p) return this.die();
    for (const o of this.lose(p)) this.say(`${by} knocked off your ${KINDS[o.kind]!.name.toLowerCase()}`);
  }
  protected doubled(): boolean {
    const p = this.outer();
    if (!p) return false;
    const gone = this.lose(p), t = this.nearest(this.me, 100), at = t ? { x: t.x, y: t.y, d: t.d } : { x: this.x, y: this.y, d: 45 };
    this.effects.push({ kind: 'throw', ...this.me, size: 1, to: at });
    this.blast(at, 16, 60 * gone.reduce((n, o) => n + o.cells.length, 0), p.traits);
    this.safe = Math.max(this.safe, 0.5);
    this.say(`${KINDS[p.kind]!.name} thrown`, true);
    return true;
  }

  protected tick(dt: number): void {
    for (const a of this.adrift) {
      a.left -= dt;
      a.spin += dt * 5;
      // It hangs in front of you for a moment, then drops past.
      const to = a.left > 2.2 ? 17 : -20;
      a.d += clamp((to - a.d) * 2.4, -80, 30) * dt;
      const dx = this.x - a.x, dy = this.y - a.y, away = Math.hypot(dx, dy), reach = this.rolling > 0 ? 9 : 5.5 + this.parts.length * 0.35;
      if (away < reach && a.d < 40 && a.d > -3) {
        a.left = -1;
        const kind = KINDS[a.kind]!;
        if (this.bolt(a.kind, -dx, -dy)) {
          const p = this.parts.at(-1)!, with_ = this.touching(p), powers = Object.keys(p.traits) as Trait[];
          this.fx('join', this.me, 1, kind.colour);
          this.say(with_.length && powers.length ? `${kind.name} on ${with_.map((o) => KINDS[o.kind]!.name.toLowerCase()).slice(0, 2).join(' and ')}` : `${kind.name} bolted on`, true);
        } else this.say('No room. Throw something off first');
      }
    }
    this.adrift = this.adrift.filter((a) => a.left > 0 && a.d > -16);
    for (const p of this.parts) {
      p.age += dt;
      const { gun, trait, colour } = KINDS[p.kind]!, g: Gun | undefined = gun ?? (trait ? { every: 0.6, damage: 7 } : undefined);
      if (!g || (p.reload -= dt) > 0) continue;
      const faster = 1 - 0.18 * Math.min(3, this.touching(p).filter((o) => KINDS[o.kind]!.gun).length);
      p.reload = g.every * faster;
      const [cx, cy] = p.cells[0]!, from = { x: this.x + cx * CELL, y: this.y + cy * CELL, d: 1.5 }, power = Object.keys(p.traits)[0] as Trait | undefined;
      for (let i = 0; i < (g.pellets ?? 1); i++) this.shoot(from, g.damage, p.traits, power ? TRAITS[power].colour : colour, g.homing, g.homing ? 14 : g.pellets ? 7 : 0);
    }
  }

  /** How far you stick out, for the picture and the tests. */
  get width(): number { return SHIP * 2 + CELL * (Math.max(0, ...this.parts.flatMap((p) => p.cells.map((c) => c[0]))) - Math.min(0, ...this.parts.flatMap((p) => p.cells.map((c) => c[0])))); }
  readout(): Readout { return { lives: 0, most: 0, big: `${this.width.toFixed(1)} m`, small: 'wide', timer: 0, target: 0 }; }
  ending(): string {
    return this.phase === 'won' ? (this.parts.length ? `The town can now build: ${[...new Set(this.parts.map((p) => KINDS[p.kind]!.name.toLowerCase()))].join(', ')}` : 'You came home with nothing on') : `${this.lastHit} got you with nothing left to knock off`;
  }
}
