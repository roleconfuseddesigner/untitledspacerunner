import { clamp } from '../sim/maths';
import { Rng } from '../sim/rng';
import { Flight, TRAITS, type Foe, type Readout, type Spot, type Traits } from './flight';

// Demo 4. The world is asleep. Touch a rune and light runs ahead of you along
// the walls, waking what it reaches. That fights for you as you fly through.

export type SleeperKind = 'cannon' | 'tower' | 'giant' | 'flood' | 'birds';
export const SLEEPERS: Record<SleeperKind, { name: string; woke: string; colour: number; long: number }> = {
  cannon: { name: 'Wall cannons', woke: 'The old cannons wake', colour: 0xffb060, long: 420 },
  tower: { name: 'Storm towers', woke: 'The storm towers wake', colour: 0xffe14d, long: 420 },
  giant: { name: 'Stone giants', woke: 'The giants wake', colour: 0xff8ac0, long: 420 },
  flood: { name: 'The dam', woke: 'The dam breaks', colour: 0x6ad0ff, long: 560 },
  birds: { name: 'Sleeping flock', woke: 'The flock wakes and follows you', colour: 0x9dffb8, long: 420 },
};
/** Something that sleeps in the wall, with `s` along the route. */
export interface Sleeper { x: number; y: number; s: number; side: number; awake: number; reload: number; swing: number }
export interface Rune { id: number; kind: SleeperKind; x: number; y: number; s: number; r: number; lit: boolean; /** How far the light has run. */ run: number; row: Sleeper[]; kept: boolean }
export interface Bird extends Spot { left: number; phase: number }

const TOUCH: { id: string; name: string; text: string; colour: number }[] = [
  { id: 'fire', name: 'Touch of fire', text: 'Everything you wake sets things alight.', colour: TRAITS.fire.colour },
  { id: 'bolt', name: 'Touch of lightning', text: 'Everything you wake chains lightning. Water carries it far.', colour: TRAITS.bolt.colour },
  { id: 'frost', name: 'Touch of frost', text: 'Everything you wake freezes. Fire cracks the ice.', colour: TRAITS.frost.colour },
  { id: 'loud', name: 'Loud', text: 'What you wake fires twice as fast.', colour: 0xffb060 },
  { id: 'far', name: 'Long arms', text: 'Touch runes from twice as far away.', colour: 0xc8a8ff },
  { id: 'walls', name: 'Living walls', text: 'Skimming stone throws rocks at the nearest enemy.', colour: 0xd9b090 },
];

export class Wake extends Flight {
  readonly length = 6600;
  readonly hints = ['Fly through a rune to wake what it guards', 'Light runs ahead and the world fights for you', 'Wake two things at once and they mix', 'Double tap: a shout that wakes the next rune'];
  runes: Rune[] = [];
  birds: Bird[] = [];
  touch: string[] = [];
  woke = 0;
  shout = 1;
  /** Runes that stay awake between runs. Kept by whoever owns the game. */
  kept: number[] = [];
  private throwIn = 0;

  start(_seed: number): void {
    // Always the same place, so what you leave awake is still there.
    super.start(11);
  }
  protected begin(): void {
    this.hull = 4;
    this.gun = { damage: 4, every: 0.17 };
    this.birds = [];
    this.touch = [];
    this.woke = 0;
    this.shout = 1;
    this.finished = false;
    const rng = new Rng(5), kinds: SleeperKind[] = ['cannon', 'flood', 'tower', 'giant', 'birds'];
    this.runes = [];
    for (let s = 230, i = 0; s < this.length - 300; s += rng.range(290, 350), i++) {
      const at = this.free(s, rng), kind = kinds[i % kinds.length]!, { long } = SLEEPERS[kind];
      const row: Sleeper[] = kind === 'flood' ? [] : Array.from({ length: kind === 'giant' ? 5 : 9 }, (_, k) => {
        const n = kind === 'giant' ? 5 : 9, t = at.s + 70 + (k / n) * long, side = k % 2 ? 1 : -1;
        return { x: side * (this.half(t) - (kind === 'giant' ? 2 : 1)), y: kind === 'cannon' ? 12 + ((k * 7) % 17) : kind === 'birds' ? 8 + ((k * 5) % 14) : 0, s: t, side, awake: 0, reload: 0.3 + (k % 3) * 0.2, swing: 0 };
      });
      this.runes.push({ id: i, kind, ...at, r: 4.2, lit: false, run: 0, row, kept: this.kept.includes(i) });
    }
  }
  /** Runes sit where flying is tight, but never inside a stone. */
  private free(s: number, rng: Rng): { x: number; y: number; s: number } {
    let best = { x: 0, y: 16, s }, tight = Infinity;
    for (let i = 0; i < 60; i++) {
      const p = { s: s + rng.range(0, 60), x: 0, y: rng.range(6, 34) };
      p.x = rng.range(-1, 1) * (this.half(p.s) - 5);
      const { gap } = this.room(p.x, p.y, p.s), room = Math.min(gap, this.roof(p.s) - p.y - 2);
      if (room > 4 && room < tight) [best, tight] = [p, room];
    }
    return best;
  }

  protected spawn(wave: number): void {
    const more = Math.floor(this.done * 4);
    if (wave % 3 === 0) this.flock('mite', 7 + more);
    else if (wave % 3 === 1) this.flock('gunner', 3 + Math.floor(more / 2));
    else {
      this.flock('ram', 2 + Math.floor(more / 2));
      this.flock('mite', 4);
    }
  }
  protected struck(by: string): void {
    this.hull--;
    this.say(`${by} hit you`);
    if (this.hull <= 0) this.leaveOne(() => this.die());
  }
  /** Before a run ends, one thing you woke can stay awake for good. */
  private leaveOne(end: () => void): void {
    const lit = this.runes.filter((r) => r.lit && !r.kept).slice(-3);
    if (!lit.length) return end();
    this.ask({
      title: 'Leave one awake', note: 'It will be waiting for you next run.', style: 'cards',
      options: lit.map((r) => ({ name: SLEEPERS[r.kind].name, text: `${Math.round(r.s)} m along the route`, colour: SLEEPERS[r.kind].colour })),
      pick: (i) => {
        this.kept.push(lit[i]!.id);
        end();
      },
    });
  }

  private get traits(): Traits { return { fire: this.touch.includes('fire'), bolt: this.touch.includes('bolt'), frost: this.touch.includes('frost') }; }
  private wake(r: Rune): void {
    r.lit = true;
    this.fx('rune', { x: r.x, y: r.y, d: r.s - this.s }, 1, SLEEPERS[r.kind].colour);
    if (r.kept) return;
    this.woke++;
    this.say(SLEEPERS[r.kind].woke, true);
    if (this.woke % 3 !== 1 || this.touch.length >= 4) return;
    const deck = TOUCH.filter((t) => !this.touch.includes(t.id)), hand: typeof TOUCH = [];
    while (hand.length < 3 && deck.length) hand.push(...deck.splice(Math.floor(this.rng.next() * deck.length), 1));
    this.ask({ title: 'Your touch changes', note: 'It works on everything you wake.', style: 'cards', options: hand, pick: (i) => this.touch.push(hand[i]!.id) });
  }
  protected doubled(): boolean {
    const next = this.runes.find((r) => !r.lit && r.s > this.s && r.s < this.s + 260);
    if (this.shout < 1 || !next) return false;
    this.shout = 0;
    this.fx('shout', this.me, 1);
    this.wake(next);
    return true;
  }

  /** Height of the water where you are. 0 is dry. */
  water(s: number): number {
    let h = 0;
    for (const r of this.runes) if (r.kind === 'flood' && r.lit) h = Math.max(h, 7 * clamp((r.run - (s - r.s)) / 50, 0, 1) * clamp((s - r.s + 20) / 40, 0, 1) * clamp((r.s + SLEEPERS.flood.long - s) / 60, 0, 1));
    return h;
  }

  floor(s: number): number { return this.water(s); }

  protected tick(dt: number): void {
    this.shout = Math.min(1, this.shout + dt / 18);
    const reach = this.touch.includes('far') ? 2 : 1, quick = this.touch.includes('loud') ? 0.5 : 1;
    for (const r of this.runes) {
      const ahead = r.s - this.s;
      if (!r.lit && ahead < 330 && r.kept) this.wake(r);
      if (!r.lit && Math.abs(ahead) < 3 && Math.hypot(r.x - this.x, r.y - this.y) < r.r * reach + 1) this.wake(r);
      if (!r.lit) continue;
      r.run += 420 * dt;
      for (const w of r.row) {
        if (r.run < w.s - r.s) continue;
        if (w.awake === 0) this.fx('wake', { x: w.x, y: w.y + 4, d: w.s - this.s }, 1, SLEEPERS[r.kind].colour);
        w.awake = Math.min(1, w.awake + dt * 3);
        this.fightBack(r.kind, w, dt, quick);
      }
    }
    for (const e of this.foes) if (e.y - e.r < this.water(this.s + e.d) + 9) e.wet = 1.2;
    for (const b of this.birds) {
      b.left -= dt;
      b.phase += dt;
      const i = this.birds.indexOf(b), a = b.phase * 1.4 + i * 2.4;
      b.x += (this.x + Math.cos(a) * (6 + (i % 3) * 2) - b.x) * dt * 4;
      b.y += (this.y + 3 + Math.sin(a) * 4 - b.y) * dt * 4;
      b.d += (6 + Math.sin(a * 0.7) * 5 - b.d) * dt * 3;
      if (this.rng.next() < dt * 1.6 / quick) this.shoot(b, 6, this.traits, SLEEPERS.birds.colour, true);
    }
    this.birds = this.birds.filter((b) => b.left > 0);
    if (this.touch.includes('walls') && this.skim > 0.1 && (this.throwIn -= dt) <= 0) {
      this.throwIn = 0.2;
      this.shoot({ x: this.x + Math.sign(this.x) * 3, y: this.y, d: 3 }, 16, this.traits, 0xd9b090, true);
    }
    if (this.s > this.length - 40 && !this.choice && !this.finished) {
      this.finished = true;
      this.leaveOne(() => undefined);
    }
  }
  private finished = false;

  private fightBack(kind: SleeperKind, w: Sleeper, dt: number, quick: number): void {
    const d = w.s - this.s, from = { x: w.x, y: w.y, d };
    if (d < -5 || d > 230) return;
    w.swing = Math.max(0, w.swing - dt * 1.6);
    w.reload -= dt;
    if (w.reload > 0) return;
    if (kind === 'birds') {
      if (d > 120 || w.reload < -50) return;
      w.reload = Infinity;
      this.birds.push({ ...from, left: 11, phase: w.s });
      return;
    }
    const near = (r: number): Foe[] => this.foes.filter((e) => e.hp > 0 && Math.hypot(e.x - w.x, e.y - 14, e.d - d) < r).sort((a, b) => Math.abs(a.d - d) - Math.abs(b.d - d));
    if (kind === 'cannon') {
      const t = near(95)[0];
      if (!t) return;
      w.reload = 0.55 * quick;
      const v = 210, n = Math.hypot(t.x - w.x, t.y - w.y, t.d - d) || 1;
      this.shots.push({ ...from, vx: ((t.x - w.x) / n) * v, vy: ((t.y - w.y) / n) * v, vd: ((t.d - d) / n) * v, damage: 13, life: 0.6, colour: SLEEPERS.cannon.colour, hit: [], homing: true, bomb: true, ...this.traits });
      this.fx('muzzle', from, 1);
    } else if (kind === 'tower') {
      const t = near(70)[0];
      if (!t) return;
      w.reload = 0.6 * quick;
      this.effects.push({ kind: 'arc', x: w.x, y: 25, d, size: 2, to: { x: t.x, y: t.y, d: t.d } });
      this.strike(t, 14 * (t.wet > 0.1 ? 1.8 : 1), { ...this.traits, bolt: true });
    } else if (kind === 'giant') {
      const all = near(34);
      if (!all.length) return;
      w.reload = 1.5 * quick;
      w.swing = 1;
      this.fx('slam', { x: w.x * 0.45, y: 12, d }, 1);
      for (const e of all) this.strike(e, 60, this.traits);
    }
  }

  readout(): Readout { return { lives: this.hull, most: 4, big: '', small: '', timer: 0, target: 0 }; }
  ending(): string {
    const n = this.kept.length, stay = n === 1 ? '1 place stays awake for next time' : `${n} places stay awake for next time`;
    return this.phase === 'won' ? `You woke ${this.woke}. ${stay}` : `${this.lastHit} got you. ${stay}`;
  }
}
