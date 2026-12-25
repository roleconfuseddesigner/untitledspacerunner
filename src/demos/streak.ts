import { Flight, type Foe, type Readout, type Spot } from './flight';

// Demo 3. Everything risky feeds one streak: points times tricks. Double tap
// cashes it in as a blast. A bump loses the lot. Beat each section's score or
// the run ends, and bend the rules with a card in between.

export const SECTIONS = 5;
export const TARGETS = [900, 2600, 6000, 13000, 28000] as const;
type TrickKind = 'skim' | 'near' | 'thread' | 'loop' | 'roll' | 'slip' | 'kill';
/** Points, and how much it adds to the multiplier. */
export const TRICKS: Record<TrickKind, { name: string; points: number; times: number }> = {
  skim: { name: 'Skim', points: 12, times: 0.5 }, near: { name: 'Near miss', points: 15, times: 1 }, thread: { name: 'Threaded it', points: 60, times: 3 },
  loop: { name: 'Loop', points: 15, times: 1 }, roll: { name: 'Roll', points: 5, times: 0 }, slip: { name: 'Rolled through', points: 25, times: 1 }, kill: { name: 'Kill', points: 10, times: 0 },
};
export const CARDS: Record<string, { name: string; text: string; colour: number }> = {
  hugger: { name: 'Stone hugger', text: 'Skims count twice.', colour: 0xffb870 },
  echo: { name: 'Echo', text: 'Every third near miss repeats your best trick.', colour: 0x9fe8ff },
  needle: { name: 'Needle', text: 'Threading a gap doubles the multiplier.', colour: 0xff8ac0 },
  hunter: { name: 'Hunter', text: 'Every kill adds 1 to the multiplier.', colour: 0xff7a6a },
  interest: { name: 'Interest', text: 'Cashing in keeps a third of the streak.', colour: 0xffe14d },
  cushion: { name: 'Cushion', text: 'The first bump in each section costs nothing.', colour: 0xb9c0d8 },
  showoff: { name: 'Show-off', text: 'A loop adds 1 for every different trick in the streak.', colour: 0xc8a8ff },
  late: { name: 'Last orders', text: 'Tricks count three times in the last 5 seconds.', colour: 0xff9a5a },
  fireworks: { name: 'Fireworks', text: 'Kills from a cash-in start the next streak at double.', colour: 0x7dffb0 },
  brink: { name: 'On the brink', text: 'Above x15, everything is worth double.', colour: 0xff5a7a },
};

export class Streak extends Flight {
  readonly length = 7600;
  readonly hints = ['Fly close to things. Risk builds the streak', 'Double tap to cash in', 'Hit something and the streak is gone', 'Beat the score before the line'];
  protected titanAt = 0.8;
  points = 0;
  times = 1;
  score = 0;
  section = 0;
  cards: string[] = [];
  failed = false;
  /** Newest first, for the screen. */
  feed: { text: string; age: number }[] = [];
  private kinds = new Set<TrickKind>();
  private last: TrickKind | null = null;
  private best: TrickKind = 'near';
  private misses = 0;
  private skimFor = 0;
  private cushion = true;
  private cashing = false;

  protected begin(): void {
    Object.assign(this, { points: 0, times: 1, score: 0, section: 0, cards: [], failed: false, feed: [], last: null, best: 'near', misses: 0, skimFor: 0, cushion: true, cashing: false });
    this.kinds = new Set();
  }
  protected spawn(wave: number): void {
    if (wave % 3 === 0) this.flock('mite', 6 + Math.floor(this.done * 4));
    else if (wave % 3 === 1) this.flock('gunner', 2 + Math.floor(this.done * 3));
    else this.flock('ram', 2 + Math.floor(this.done * 3));
  }

  has(c: string): boolean { return this.cards.includes(c); }
  get target(): number { return TARGETS[this.section]!; }
  get worth(): number { return Math.round(this.points * this.times); }
  /** Seconds until the line, at the pace you are flying. */
  get left(): number { return (((this.section + 1) * this.length) / SECTIONS - this.s) / this.speed; }

  protected trick(kind: string, at?: Spot): void {
    const k = kind as TrickKind, t = TRICKS[k];
    if (!t || (k === 'kill' && this.cashing)) return;
    if (k === 'near' && ++this.misses % 3 === 0 && this.has('echo')) this.bank(this.best, 1, 'Echo: ');
    // The same showy move twice in a row is worth less, so mix them.
    this.bank(k, (k === 'loop' || k === 'roll') && this.last === k ? 0.3 : 1);
    if (TRICKS[this.best].points < t.points) this.best = k;
    this.last = k;
    if (k !== 'kill' && k !== 'roll') this.fx('trick', at ?? this.me, 1);
  }
  private bank(k: TrickKind, share: number, by = ''): void {
    const t = TRICKS[k];
    let n = share * (this.has('late') && this.left < 5 ? 3 : 1) * (this.has('brink') && this.times > 15 ? 2 : 1);
    if (k === 'skim' && this.has('hugger')) n *= 2;
    this.kinds.add(k);
    this.points += t.points * n;
    this.times += t.times * n;
    if (k === 'kill' && this.has('hunter')) this.times += 1;
    if (k === 'loop' && this.has('showoff')) this.times += this.kinds.size;
    if (k === 'thread' && this.has('needle')) this.times *= 2;
    if (k !== 'roll') this.feed.unshift({ text: `${by}${t.name}`, age: 0 });
    this.feed.length = Math.min(this.feed.length, 4);
  }

  protected doubled(): boolean {
    if (this.worth < 1) return false;
    const worth = this.worth, r = Math.min(70, 16 + this.times * 1.6);
    this.score += worth;
    this.cashing = true;
    const hit: Foe[] = [];
    for (const e of this.foes) if (e.d < 30 + r) {
      this.strike(e, 20 + this.times * 9);
      if (e.hp <= 0) hit.push(e);
    }
    this.bullets = this.bullets.filter((b) => b.d > 30 + r);
    this.fx('cash', this.me, r);
    this.say(`+${worth.toLocaleString('en-GB')}`, true);
    const keep = this.has('interest') ? 1 / 3 : 0;
    this.points = this.points * keep;
    this.times = Math.max(1, this.times * keep, this.has('fireworks') ? 1 + hit.length * 2 : 1);
    this.kinds.clear();
    this.feed = [];
    this.boost = 0.7;
    this.safe = Math.max(this.safe, 0.6);
    return true;
  }
  protected struck(by: string): void {
    if (this.has('cushion') && this.cushion) {
      this.cushion = false;
      this.say('Cushion saved the streak', true);
      return;
    }
    if (this.worth > 0) this.say(`${by} cost you ${this.worth.toLocaleString('en-GB')}`);
    this.points = 0;
    this.times = 1;
    this.kinds.clear();
    this.feed = [];
  }

  protected tick(dt: number): void {
    this.cashing = false;
    for (const f of this.feed) f.age += dt;
    if (this.skim > 0.15) {
      if ((this.skimFor += dt * (0.6 + this.skim)) > 0.32) {
        this.skimFor = 0;
        this.trick('skim');
      }
    }
    // A hot streak is also more firepower, so you can see it.
    this.gun = { damage: 7 + Math.min(20, this.times) * 0.7, every: 0.15 };
    if (this.s < ((this.section + 1) * this.length) / SECTIONS) return;
    // What you are still holding counts at the line, but without the blast.
    this.score += this.worth;
    this.points = 0;
    this.times = 1;
    if (this.score < this.target) {
      this.failed = true;
      this.phase = 'lost';
      return;
    }
    this.section++;
    this.cushion = true;
    if (this.section >= SECTIONS) {
      this.phase = 'won';
      return;
    }
    const deck = Object.keys(CARDS).filter((c) => !this.cards.includes(c)), hand: string[] = [];
    while (hand.length < 3) hand.push(...deck.splice(Math.floor(this.rng.next() * deck.length), 1));
    this.ask({ title: `Next: ${this.target.toLocaleString('en-GB')}`, note: `You have ${this.score.toLocaleString('en-GB')}. Bend a rule.`, style: 'cards', options: hand.map((c) => CARDS[c]!), pick: (i) => this.cards.push(hand[i]!) });
  }

  readout(): Readout { return { lives: 0, most: 0, big: this.score.toLocaleString('en-GB'), small: `of ${(TARGETS[this.section] ?? this.score).toLocaleString('en-GB')}`, timer: Math.max(0, this.left), target: Math.min(1, (this.score + this.worth) / (TARGETS[this.section] ?? 1)) }; }
  ending(): string { return this.failed ? `${this.score.toLocaleString('en-GB')} of ${this.target.toLocaleString('en-GB')}. Section ${this.section + 1} beat you` : `${this.score.toLocaleString('en-GB')} points`; }
}
