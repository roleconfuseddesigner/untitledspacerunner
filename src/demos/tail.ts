import { clamp } from '../sim/maths';
import { Flight, TRAITS, type Foe, type Limb, type Readout, type Spot, type Trait } from './flight';

// Demo 1. Free ships, and they join a tail behind you. Every ship also borrows
// the power of the one behind it, so the order is the build.

export const PLACES = 8;
const GAP = 3;
/** Seconds each ship copies your moves late. This is what makes the tail whip. */
const LAG = 0.075;
const ALL: Trait[] = ['fire', 'frost', 'bolt', 'bomb', 'wind'];
const PAIRS: Record<string, string> = {
  'fire+wind': 'Flamethrower', 'bolt+wind': 'Storm', 'frost+wind': 'Blizzard', 'bomb+wind': 'Cluster bombs', 'bolt+frost': 'Ice chain',
  'fire+frost': 'Shatter', 'bomb+fire': 'Firebomb', 'bolt+fire': 'Wildfire', 'bomb+frost': 'Frost mine', 'bolt+bomb': 'Shockwave',
};
/** Seconds between shots, and damage. */
const ARMS: Record<Trait, readonly [number, number]> = { fire: [0.5, 8], frost: [0.45, 6], bolt: [0.7, 11], bomb: [1.1, 16], wind: [0.55, 7] };

export const pairName = (a: Trait, b: Trait): string => (a === b ? `Twin ${TRAITS[a].name.toLowerCase()}` : PAIRS[[a, b].sort().join('+')]!);

export interface Mate extends Spot { trait: Trait; reload: number }
export interface Loose extends Spot { trait: Trait; left: number }

export class Tail extends Flight {
  readonly length = 6600;
  readonly hints = ['Free the caged ships', 'Flick up: your tail becomes a ring and crushes what it catches', 'Double tap: pull the tail in tight', 'Catch lost ships before they drift away'];
  mates: Mate[] = [];
  loose: Loose[] = [];
  tight = 0;
  /** The ring, thrown forward. */
  ring: (Spot & { r: number; age: number; hit: number[] }) | null = null;
  protected tough = 2.4;
  private past: { x: number; y: number }[] = [];

  protected begin(): void {
    this.past = [];
    this.loose = [];
    this.mates = [];
    this.ring = null;
    this.tight = 0;
    this.gun = { damage: 6, every: 0.16 };
    this.join(0, 'fire');
    this.join(1, 'bolt');
  }
  private join(at: number, trait: Trait): void {
    this.mates.splice(at, 0, { trait, reload: 0.3, ...this.me, d: -GAP });
  }

  protected spawn(wave: number): void {
    // A cage every other wave, until the tail is full.
    if (wave % 2 === 1 && this.mates.length + this.loose.length < PLACES) {
      const have = new Set(this.mates.map((m) => m.trait)), fresh = ALL.filter((t) => !have.has(t)), from = fresh.length ? fresh : ALL;
      this.flock('jailer', 1, from[Math.floor(this.rng.next() * from.length)]);
      this.flock('mite', 3);
    } else if (wave % 4 === 0) this.flock('mite', 6 + Math.floor(this.done * 7));
    else {
      this.flock('gunner', 1 + Math.floor(this.done * 4));
      this.flock('ram', 1 + Math.floor(this.done * 2));
    }
  }

  protected limbs(): Limb[] {
    if (this.ring) return [];
    return this.mates.map((m, id) => ({ x: m.x, y: m.y, d: m.d, r: 0.55, id }));
  }
  /** Whatever was hit, it is always the last ship that breaks loose. */
  protected limbHit(_id: number, by: string): void { this.drop(by); }
  protected struck(by: string): void { this.drop(by); }
  private drop(by: string): void {
    const m = this.mates.pop();
    if (!m) return this.die();
    this.loose.push({ trait: m.trait, x: clamp(m.x, -14, 14), y: clamp(m.y, 10, 34), d: 26, left: 5 });
    this.say(`${by} broke a ship loose. Catch it!`);
  }

  protected killed(e: Foe): void {
    if (e.kind === 'jailer' && e.holds) this.place(e.holds as Trait);
  }
  private place(trait: Trait): void {
    if (this.mates.length >= PLACES) return this.say('Your tail is full');
    const name = TRAITS[trait].name;
    const at = (i: number): string => {
      const before = this.mates[i - 1]?.trait, after = this.mates[i]?.trait;
      return [before && pairName(before, trait), after && pairName(trait, after)].filter(Boolean).join(' and ');
    };
    this.ask({
      title: `${name} ship freed`, note: 'Where does it fly? Neighbours mix.', style: 'line',
      options: Array.from({ length: this.mates.length + 1 }, (_, i) => ({ name: at(i), text: '', colour: TRAITS[trait].colour })),
      pick: (i) => {
        this.join(i, trait);
        this.fx('join', this.me, 1, TRAITS[trait].colour);
        this.say(at(i), true);
      },
    });
  }

  protected doubled(): boolean {
    this.tight = 1.6;
    this.fx('tight', this.me, 1);
    return true;
  }
  protected looped(): void {
    if (!this.mates.length) return;
    // Thrown at whatever is nearest, or straight ahead.
    this.ring = { ...this.me, r: 5 + this.mates.length * 1.5, age: 0, hit: [] };
  }

  protected tick(dt: number): void {
    this.tight = Math.max(0, this.tight - dt);
    this.past.unshift({ x: this.x, y: this.y });
    if (this.past.length > 90) this.past.pop();
    this.mates.forEach((m, i) => {
      if (this.ring) {
        const a = (i / this.mates.length) * Math.PI * 2 + this.ring.age * 9;
        m.x = this.ring.x + Math.cos(a) * this.ring.r;
        m.y = this.ring.y + Math.sin(a) * this.ring.r;
        m.d = this.ring.d;
      } else {
        const h = this.past[Math.min(this.past.length - 1, Math.round(((i + 1) * LAG * (this.tight > 0 ? 0.12 : 1)) / dt))]!, k = 1 - Math.exp(-dt / 0.05);
        m.x += (h.x - m.x) * k;
        m.y += (h.y - m.y) * k;
        m.d += (-GAP * (i + 1) * (this.tight > 0 ? 0.6 : 1) - m.d) * k;
      }
      if ((m.reload -= dt) <= 0) {
        const [every, damage] = ARMS[m.trait], behind = this.mates[i + 1]?.trait, traits = { [m.trait]: true, ...(behind ? { [behind]: true } : {}) };
        m.reload = every * (behind === m.trait ? 0.55 : 1);
        this.shoot(m, damage, traits, TRAITS[m.trait].colour, m.trait === 'bomb');
      }
    });
    if (this.ring) this.crush(this.ring, dt);
    for (const l of this.loose) {
      l.left -= dt;
      l.d += (22 - l.d) * dt + Math.sin(this.time * 2) * dt * 4;
      l.y += Math.sin(this.time * 3 + l.x) * dt * 3;
      if (Math.hypot(l.x - this.x, l.y - this.y) < 4.5) {
        l.left = -1;
        this.mates.push({ trait: l.trait, reload: 0.5, ...this.me });
        this.fx('join', this.me, 1, TRAITS[l.trait].colour);
        this.say('Got it back', true);
      } else if (l.left <= 0) this.say(`${TRAITS[l.trait].name} ship lost`);
    }
    this.loose = this.loose.filter((l) => l.left > 0);
  }
  private crush(r: NonNullable<Tail['ring']>, dt: number): void {
    r.age += dt;
    r.d += 135 * dt;
    const t = this.nearest({ ...r }, 80);
    if (t) {
      r.x += clamp(t.x - r.x, -26 * dt, 26 * dt);
      r.y += clamp(t.y - r.y, -26 * dt, 26 * dt);
    }
    const traits = Object.fromEntries(this.mates.map((m) => [m.trait, true]));
    for (const e of this.foes) if (!r.hit.includes(e.id) && Math.abs(e.d - r.d) < 5 && Math.hypot(e.x - r.x, e.y - r.y) < r.r + e.r) {
      r.hit.push(e.id);
      this.strike(e, 22 + this.mates.length * 13, { ...traits, bomb: false, wind: false });
      this.fx('crush', e, e.r);
    }
    if (r.age > 0.75) this.ring = null;
  }

  readout(): Readout { return { lives: this.mates.length, most: PLACES, big: '', small: '', timer: 0, target: 0 }; }
  ending(): string { return this.phase === 'won' ? `${this.mates.length} ships made it home` : `${this.lastHit} got you with no tail left`; }
}
