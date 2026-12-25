import { describe, expect, it } from 'vitest';
import { Flight, STEP } from '../src/demos/flight';
import { CARDS, Streak, TARGETS } from '../src/demos/streak';
import { pairName, Tail } from '../src/demos/tail';
import { SLEEPERS, Wake } from '../src/demos/wake';
import { KINDS, Wear } from '../src/demos/wear';
import { DEMOS, play } from './demo-bot';

/** Rules under test, with the insides opened up. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const open = (g: Flight): any => g;
const quiet = <T extends Flight>(g: T): T => {
  g.start(3);
  g.blocks = [];
  open(g).waveIn = 1e9;
  g.safe = 0;
  if (g instanceof Wear) g.parts = [];
  if (g instanceof Tail) g.mates.length = 1;
  return g;
};
const run = (g: Flight, seconds: number): void => { for (let t = 0; t < seconds; t += STEP) g.step(); };
const last = <T>(a: T[]): T => a[a.length - 1]!;

describe('The shared flight', () => {
  it('always leaves a way through that a person can reach', () => {
    for (let seed = 1; seed <= 8; seed++) for (const make of [DEMOS.tail, DEMOS.streak]) {
      const g = make();
      g.start(seed);
      const N = 40, M = 20, at = (i: number, j: number): [number, number] => [(i - N / 2) * 2, 3 + j * 2];
      let open_ = new Uint8Array(N * M).fill(1);
      for (let s = 200; s < g.length; s += 6) {
        const next = new Uint8Array(N * M), w = g.half(s) - 2;
        let any = 0;
        for (let i = 0; i < N; i++) for (let j = 0; j < M; j++) {
          const [x, y] = at(i, j);
          // One cell in 6 m is about 25 metres a second sideways: an easy slide.
          if (Math.abs(x) > w || g.room(x, y, s).gap < 2) continue;
          for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) if (open_[(i + a) * M + j + b] && i + a >= 0 && j + b >= 0 && j + b < M) next[i * M + j] = 1;
          any += next[i * M + j]!;
        }
        expect(any, `seed ${seed} at ${s}`).toBeGreaterThan(3);
        open_ = next;
      }
    }
  }, 60000);
  it('plays the same with the same seed', () => {
    const a = play(new Tail(), 4), b = play(new Tail(), 4);
    expect([a.x, a.kills, a.time]).toEqual([b.x, b.kills, b.time]);
  });
  it('slides at once and stops with the thumb', () => {
    const g = quiet(new Wake());
    g.drag(8, 0);
    run(g, 0.1);
    expect(g.x).toBeGreaterThan(7);
    run(g, 0.5);
    expect(g.x).toBeLessThan(8.2);
  });
  it('never kills on the canyon sides, only scrapes', () => {
    const g = quiet(new Tail());
    g.steer({ x: 1, y: 0 });
    run(g, 3);
    expect(g.phase).toBe('running');
    expect(g.x).toBeLessThan(g.half(g.s));
  });
  it('says what hit you', () => {
    const g = quiet(new Wake());
    g.blocks = [{ x0: -50, x1: 50, y0: 0, y1: 60, s0: g.s + 20, s1: g.s + 30, id: 0 }];
    run(g, 0.6);
    expect(g.lastHit).toBe('Rock');
    expect(g.hull).toBe(3);
  });
  it('can be finished, and lasts about a minute and a half', () => {
    for (const [name, make] of Object.entries(DEMOS)) {
      const runs = [1, 2, 3, 4, 5, 6].map((seed) => play(make(), seed)), won = runs.filter((g) => g.phase === 'won');
      expect(won.length, name).toBeGreaterThan(1);
      for (const g of won) {
        expect(g.time).toBeGreaterThan(75);
        expect(g.time).toBeLessThan(110);
      }
    }
  }, 60000);
});

describe('The Long Tail', () => {
  it('pauses to ask where a freed ship goes, and the order changes what you get', () => {
    const g = quiet(new Tail());
    open(g).place('wind');
    expect(g.phase).toBe('choosing');
    expect(g.choice!.options.map((o) => o.name)).toEqual(['Flamethrower', 'Flamethrower']);
    g.choose(1);
    expect(g.mates.map((m) => m.trait)).toEqual(['fire', 'wind']);
    expect(pairName('bolt', 'frost')).toBe('Ice chain');
  });
  it('loses only the last ship, and you can catch it', () => {
    const g = quiet(new Tail());
    open(g).join(1, 'bolt');
    open(g).hurt('Rock', g.me);
    expect(g.mates.map((m) => m.trait)).toEqual(['fire']);
    const l = g.loose[0]!;
    g.x = l.x;
    g.y = l.y;
    run(g, 0.1);
    expect(g.mates.map((m) => m.trait)).toEqual(['fire', 'bolt']);
  });
  it('ends when you are hit with nobody left', () => {
    const g = quiet(new Tail());
    g.mates = [];
    open(g).hurt('Rock', g.me);
    expect(g.phase).toBe('lost');
  });
  it('crushes what is inside the ring', () => {
    const g = quiet(new Tail());
    const e = open(g).add('gunner', 0, 18);
    e.d = 50;
    g.flick(0, 1);
    run(g, 0.8);
    expect(e.hp).toBeLessThan(e.max * 0.5);
  });
  it('whips wide when you swerve, and pulls in on a double tap', () => {
    const spread = (tight: boolean): number => {
      const g = quiet(new Tail());
      for (let i = 0; i < 6; i++) open(g).join(1, 'bolt');
      run(g, 1);
      if (tight) g.double();
      g.drag(20, 0);
      run(g, 0.3);
      return Math.abs(last(g.mates).x - g.x);
    };
    expect(spread(false)).toBeGreaterThan(10);
    expect(spread(true)).toBeLessThan(5);
  });
});

describe('Kill It, Wear It', () => {
  it('bolts a part on where you caught it', () => {
    const g = quiet(new Wear());
    g.bolt('cannon', 5, 0);
    expect(Math.min(...g.parts[0]!.cells.map((c) => c[0]))).toBe(1);
    g.bolt('cannon', -5, 0);
    expect(Math.max(...g.parts[1]!.cells.map((c) => c[0]))).toBe(-1);
  });
  it('never overlaps parts, and never leaves one hanging', () => {
    const g = quiet(new Wear());
    let n = 0;
    for (let i = 0; i < 40; i++) if (g.bolt(Object.keys(KINDS)[i % 9]!, Math.sin(i), Math.cos(i))) n++;
    const cells = g.parts.flatMap((p) => p.cells.map(String));
    expect(new Set(cells).size).toBe(cells.length);
    expect(cells).not.toContain('0,0');
    expect(n).toBeGreaterThan(9);
    expect(n).toBeLessThan(40);
  });
  it('shares powers between touching parts', () => {
    const g = quiet(new Wear());
    g.bolt('gatling', 5, 0);
    expect(g.parts[0]!.traits).toEqual({});
    g.bolt('fire', 5, 0);
    expect(g.touching(g.parts[0]!)).toHaveLength(1);
    expect(g.parts[0]!.traits.fire).toBe(true);
  });
  it('makes you wider, and stone knocks off the part it touches', () => {
    const g = quiet(new Wear()), before = g.width;
    for (const side of [5, -5, 5, -5, 5]) g.bolt('rockets', side, 0);
    expect(g.width).toBeGreaterThan(before + 3);
    g.parts = [];
    g.bolt('cannon', 5, 0);
    g.blocks = [{ x0: g.x + 1.3, x1: g.x + 40, y0: 0, y1: 60, s0: g.s + 20, s1: g.s + 24, id: 0 }];
    run(g, 0.5);
    expect(g.parts).toHaveLength(0);
    expect(g.phase).toBe('running');
  });
  it('lets armour take three knocks', () => {
    const g = quiet(new Wear());
    g.bolt('plate', 5, 0);
    for (let i = 0; i < 2; i++) open(g).limbHit(g.parts[0]!.id, 'Rock');
    expect(g.parts).toHaveLength(1);
    open(g).limbHit(g.parts[0]!.id, 'Rock');
    expect(g.parts).toHaveLength(0);
  });
  it('drops the weapon of whatever you kill, and it can be caught', () => {
    const g = quiet(new Wear()), e = open(g).add('gunner', 0, 18, 'cannon');
    e.d = 40;
    e.hp = 0;
    run(g, 2.5);
    expect(g.parts.map((p) => p.kind)).toEqual(['cannon']);
  });
});

describe('Hot Streak', () => {
  it('multiplies points by tricks, and cashes in on a double tap', () => {
    const g = quiet(new Streak());
    open(g).trick('near');
    open(g).trick('thread');
    expect(g.worth).toBe(75 * 5);
    g.double();
    expect(g.score).toBe(375);
    expect(g.worth).toBe(0);
  });
  it('loses everything uncashed on a bump', () => {
    const g = quiet(new Streak());
    open(g).trick('thread');
    open(g).hurt('Rock', g.me);
    expect(g.worth).toBe(0);
    expect(g.phase).toBe('running');
  });
  it('ends the run if the section beats you, and deals three cards if not', () => {
    const a = quiet(new Streak());
    a.s = a.length / 5 - 1;
    run(a, 0.1);
    expect(a.phase).toBe('lost');
    const b = quiet(new Streak());
    b.score = TARGETS[0];
    b.s = b.length / 5 - 1;
    run(b, 0.1);
    expect(b.phase).toBe('choosing');
    expect(new Set(b.choice!.options.map((o) => o.name)).size).toBe(3);
    b.choose(0);
    expect(b.cards).toHaveLength(1);
  });
  it('has cards that bend the rules', () => {
    const worth = (card: string, ...kinds: string[]): number => {
      const g = quiet(new Streak());
      if (card) g.cards.push(card);
      for (const k of kinds) open(g).trick(k);
      return g.worth;
    };
    expect(worth('hugger', 'skim')).toBeGreaterThan(worth('', 'skim'));
    expect(worth('needle', 'thread')).toBe(worth('', 'thread') * 2);
    expect(worth('echo', 'thread', 'near', 'near', 'near')).toBeGreaterThan(worth('', 'thread', 'near', 'near', 'near'));
    expect(worth('hunter', 'kill', 'kill')).toBeGreaterThan(worth('', 'kill', 'kill'));
    expect(worth('showoff', 'near', 'skim', 'loop')).toBeGreaterThan(worth('', 'near', 'skim', 'loop'));
    expect(Object.keys(CARDS)).toHaveLength(10);
  });
});

describe('Wake the World', () => {
  const lit = (kind: keyof typeof SLEEPERS): { g: Wake; r: Wake['runes'][number] } => {
    const g = quiet(new Wake()), r = g.runes.find((o) => o.kind === kind)!;
    g.s = r.s - 1;
    g.x = r.x;
    g.y = r.y;
    g.step();
    if (g.phase === 'choosing') g.choose(0);
    g.safe = 99;
    return { g, r };
  };
  it('wakes a rune by touch, and light runs ahead', () => {
    const { g, r } = lit('cannon');
    expect(r.lit).toBe(true);
    expect(r.row[8]!.awake).toBe(0);
    run(g, 1.3);
    expect(r.row[8]!.awake).toBeGreaterThan(0);
  });
  it('has cannons, towers and giants that fight for you', () => {
    for (const kind of ['cannon', 'tower', 'giant'] as const) {
      const { g } = lit(kind);
      open(g).gun = { damage: 0, every: 99 };
      const e = open(g).add('gunner', 8, 16);
      e.d = 60;
      e.hp = e.max = 1e6;
      run(g, 3);
      expect(1e6 - e.hp, kind).toBeGreaterThan(20);
    }
  });
  it('floods, and lightning hurts more in water', () => {
    const { g, r } = lit('flood');
    expect(g.water(r.s + 200)).toBe(0);
    run(g, 1);
    expect(g.water(r.s + 200)).toBeGreaterThan(5);
    const e = open(g).add('gunner', 0, 10);
    e.d = 60;
    run(g, 0.1);
    expect(e.wet).toBeGreaterThan(0.5);
  });
  it('gives you a flock that follows', () => {
    const { g } = lit('birds');
    run(g, 2);
    expect(g.birds.length).toBeGreaterThan(2);
  });
  it('keeps one place awake for the next run', () => {
    const { g, r } = lit('cannon');
    g.hull = 1;
    g.safe = 0;
    open(g).hurt('Rock', g.me);
    expect(g.choice!.title).toBe('Leave one awake');
    g.choose(0);
    expect(g.phase).toBe('lost');
    g.start(9);
    expect(g.runes[r.id]!.kept).toBe(true);
  });
});
