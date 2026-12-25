import { describe, expect, it } from 'vitest';
import { DAY, Core, MOST, short, SLOTS, START, WEAPONS } from '../src/demos/core';
import { betterGuns, build, gunsCost, newHome, plans, readHome, TOWN } from '../src/demos/town';
import { Flight, STEP } from '../src/demos/flight';
import { CARDS, Streak, TARGETS } from '../src/demos/streak';
import { pairName, Tail } from '../src/demos/tail';
import { SLEEPERS, Wake } from '../src/demos/wake';
import { KINDS, Wear } from '../src/demos/wear';
import { DEMOS, play, wildCore } from './demo-bot';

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
    for (let seed = 1; seed <= 8; seed++) for (const make of [DEMOS.tail, DEMOS.core, wildCore]) {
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
    for (const [name, make] of Object.entries(DEMOS).filter(([n]) => n !== 'core')) {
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

describe('The new core', () => {
  const at = (kind: string, d = 60): { g: Core; p: Core['pickups'][number] } => {
    const g = quiet(new Core()), p = g.pickups[0]!;
    Object.assign(p, { kind, x: g.x, y: g.y, s: g.s + d });
    g.pickups = [p];
    return { g, p };
  };
  it('counts a prize up when you line up with it, and not when you do not', () => {
    const { g, p } = at('light', 150);
    run(g, 1.2);
    expect(p.count).toBeGreaterThan(1);
    const off = at('light', 150);
    off.p.x = off.g.x + 18;
    run(off.g, 1.2);
    expect(off.p.count).toBe(1);
  });
  it('never counts past x5', () => {
    const { g, p } = at('light', 150);
    open(g).gun = { damage: 1, every: 9 };
    for (let i = 0; i < 40; i++) open(g).feed(p, 50);
    expect(p.count).toBe(MOST);
  });
  it('gives nothing if it passes you by', () => {
    const { g, p } = at('guns');
    p.x = g.x + 14;
    run(g, 1.5);
    expect(p.gone).toBe(true);
    expect(g.firepower).toBe(START);
  });
  it('gives exactly the number it shows, for the whole run', () => {
    for (const [kind, count, says, gives] of [['guns', 1, '+10', 110], ['guns', 4, '+40', 140], ['double', 1, 'x2', 200], ['double', 5, 'x3', 300]] as const) {
      const { g, p } = at(kind, 1);
      p.count = count;
      open(g).fire = () => false;
      expect(g.worth(p)).toBe(says);
      run(g, 0.05);
      expect(g.firepower).toBe(gives);
      run(g, 8);
      expect(g.firepower).toBe(gives);
    }
  });
  it('makes everything alive weaker to you the moment your guns grow', () => {
    const g = quiet(new Core()), e = open(g).add('gunner', 0, 18), before = e.hp;
    open(g).strengthen(g.firepower * 2);
    expect(e.hp).toBeCloseTo(before / 2, 5);
  });
  it('keeps big numbers short', () => {
    expect([0, 140, 999, 1000, 1290, 26400, 999600, 5.6e6, 1.4e9].map(short)).toEqual(['0', '140', '999', '1k', '1.2k', '26k', '1m', '5.6m', '1.4b']);
  });
  it('is only ever lost through three hits, and names each one', () => {
    const g = quiet(new Core());
    for (const [i, by] of ['Rock', 'A charger', 'An enemy shot'].entries()) {
      expect(g.phase).toBe('running');
      g.safe = 0;
      open(g).hurt(by, g.me);
      expect(g.blame!.by).toBe(by);
      expect(g.hull).toBe(2 - i);
    }
    expect(g.phase).toBe('lost');
    expect(g.ending()).toContain('An enemy shot');
  });
  it('counts a weapon up when you pick it again', () => {
    const g = quiet(new Core());
    open(g).gain('rockets');
    open(g).gain('rockets');
    expect(g.weapons).toEqual([{ id: 'rockets', n: 2 }]);
  });
  it('has four places, and a fifth weapon means dropping one', () => {
    const g = quiet(new Core());
    for (const id of ['rockets', 'drones', 'laser', 'blades']) open(g).gain(id);
    expect(g.weapons).toHaveLength(SLOTS);
    open(g).gain('wave');
    expect(g.phase).toBe('choosing');
    g.choose(1);
    expect(g.weapons.map((w) => w.id)).toEqual(['rockets', 'wave', 'laser', 'blades']);
  });
  it('deals three different cards, one of which builds on what you have', () => {
    const g = quiet(new Core());
    open(g).gain('laser');
    // Every fourth card is a link, once you own two weapons. With one, it never is.
    for (let i = 0; i < 20; i++) {
      open(g).levelUp();
      const cards = g.choice!.options;
      expect(new Set(cards.map((c) => c.name)).size).toBe(3);
      expect(cards.some((c) => c.name === 'Laser')).toBe(true);
      g.choice = null;
      g.phase = 'running';
    }
  });
  it('has six weapons that all do damage', () => {
    for (const id of Object.keys(WEAPONS)) {
      const g = quiet(new Core()), e = open(g).add('gunner', g.x, g.y);
      Object.assign(e, { d: 45, od: 45, ox: g.x, oy: g.y, hp: 1e6, max: 1e6 });
      g.pickups = [];
      open(g).fire = () => false;
      open(g).gain(id);
      open(g).gain(id);
      g.safe = 1e9;
      for (let i = 0; i < 4; i++) {
        g.flick(1, 0);
        run(g, 0.7);
        g.flick(-1, 0);
        run(g, 0.7);
      }
      expect(1e6 - e.hp, id).toBeGreaterThan(40);
    }
  });
  it('boosts through stone, then has to recharge', () => {
    const g = quiet(new Core());
    g.blocks = [{ x0: -50, x1: 50, y0: 0, y1: 60, s0: g.s + 30, s1: g.s + 40, id: 0 }];
    g.double();
    run(g, 0.6);
    expect(g.hull).toBe(3);
    expect(g.smashed.size).toBe(1);
    expect(g.ready).toBeLessThan(1);
  });
  it('offers a shield when you are down to your last', () => {
    const g = quiet(new Core());
    g.pickups.forEach((p) => (p.kind = 'guns'));
    g.hull = 1;
    g.safe = 9;
    run(g, 0.1);
    expect(g.pickups.some((p) => p.kind === 'shield')).toBe(true);
  });
  it('pays you for flying boldly', () => {
    const guns = (greed: number): number => Array.from({ length: 20 }, (_, i) => i + 11).reduce((t, seed) => t + Math.log((play(new Core(), seed, { greed, seconds: 70 }) as Core).firepower / START), 0);
    expect(guns(1)).toBeGreaterThan(guns(0) * 1.15);
  }, 60000);
  const titanDown = (): Core => {
    const g = quiet(new Core());
    run(g, 0.5);
    const e = open(g).add('titan', 0, 26);
    e.hp = 0;
    run(g, 1.6);
    g.safe = 99;
    return g;
  };
  it('parts the ways after a titan, with nothing to hit and nothing attacking', () => {
    const g = titanDown();
    expect(g.titans).toBe(1);
    expect(g.parting!.ways).toHaveLength(1);
    expect(g.parting!.ways[0]!.land).toBe(1);
    for (const b of g.blocks) if (b.s1 > g.s + 70 && b.s0 < g.parting!.s) expect(g.smashed.has(b.id)).toBe(true);
    run(g, 2);
    expect(g.foes).toHaveLength(0);
  });
  it('goes deeper if you do nothing: light is worth double, and it gets harder', () => {
    const g = titanDown(), before = [g.heat, open(g).crowd, open(g).sting, open(g).swift, open(g).grit];
    g.carried = 50;
    run(g, 6);
    expect(g).toMatchObject({ stage: 2, deep: 2, turns: 0, land: 0, leg: 1, rate: 2, saved: 0 });
    expect(g.carried).toBeGreaterThanOrEqual(50);
    expect(g.phase).toBe('running');
    [g.heat, open(g).crowd, open(g).sting, open(g).swift, open(g).grit].forEach((v, i) => expect(v).toBeGreaterThan(before[i]!));
  });
  it('saves your light and calms down if you turn off, but never back to the start', () => {
    const g = titanDown();
    Object.assign(g, { deep: 4, carried: 80, time: 90 });
    const way = g.parting!.ways[0]!, hot = g.heat;
    for (let i = 0; i < 400 && g.parting; i++) {
      Object.assign(g, { x: way.x, y: way.y });
      g.step();
    }
    expect(g).toMatchObject({ deep: 1, turns: 1, land: way.land, saved: 80, carried: 0, rate: 1 });
    expect(g.heat).toBeLessThan(hot);
    expect(g.heat).toBeGreaterThan(0.5);
  });
  it('costs you half of what you had not saved', () => {
    const g = quiet(new Core());
    Object.assign(g, { saved: 100, carried: 60 });
    expect(g.haul).toBe(130);
  });
  it('moves on even if the titan lives', () => {
    const g = quiet(new Core());
    g.s = g.length - 520;
    open(g).add('titan', 0, 26);
    run(g, 0.1);
    expect(g.parting).not.toBeNull();
    expect(g.titans).toBe(0);
  });
  it('kills anyone who sits still, however strong they are', () => {
    for (const seed of [1, 2, 3, 4]) {
      const g = new Core();
      g.town = TOWN.map((b) => b.id);
      g.start(seed);
      for (const id of ['rockets', 'drones', 'laser', 'blades', 'wave']) for (let i = 0; i < 5; i++) open(g).gain(id);
      for (let t = 0; t < 90 / STEP && g.phase !== 'lost'; t++) {
        if (g.phase === 'choosing') g.choose(0);
        g.step();
        g.effects.length = 0;
      }
      expect(g.phase).toBe('lost');
    }
  });
  it('ends every run by sunset, however strong you are', () => {
    for (const seed of [1, 2, 3, 4]) {
      const g = new Core();
      g.town = TOWN.map((b) => b.id);
      g.headStart = 1e9;
      expect(play(g, seed, { turns: 1, seconds: DAY + 30 }).phase).toMatch(/won|lost/);
      expect(g.time).toBeLessThan(DAY + 10);
    }
  }, 60000);
  it('takes you home at sunset, safe, with all your light doubled', () => {
    const g = quiet(new Core());
    Object.assign(g, { saved: 100, carried: 60, time: DAY - 0.05 });
    run(g, 0.2);
    expect(g.homeward).toBe(true);
    expect(g.blocks).toHaveLength(0);
    g.safe = 0;
    run(g, 9);
    expect(g).toMatchObject({ phase: 'won', hull: 3, haul: 320 });
    expect(g.foes).toHaveLength(0);
  });
  it('makes enemies stronger with the clock, and never with you', () => {
    const at = (time: number, firepower: number): Core => Object.assign(quiet(new Core()), { time, firepower });
    for (const time of [0, 90, 300]) {
      const weak = at(time, 100), strong = at(time, 200);
      for (const k of ['heat', 'swarm', 'crowd', 'sting', 'swift']) expect(open(strong)[k], k).toBe(open(weak)[k]);
      // Twice the firepower is exactly twice as strong.
      expect(open(strong).grit).toBeCloseTo(open(weak).grit / 2, 6);
    }
    const [early, late] = [at(60, 100), at(300, 100)];
    for (const k of ['swarm', 'sting', 'swift', 'grit']) expect(open(late)[k], k).toBeGreaterThan(open(early)[k]);
  });
  it('gets faster all day, and a turn never slows you down', () => {
    const speed = (time: number): number => open(Object.assign(quiet(new Core()), { time })).swift;
    const day = Array.from({ length: 60 }, (_, i) => speed(i * 10));
    for (let i = 1; i < day.length; i++) expect(day[i]).toBeGreaterThan(day[i - 1]!);
    const g = titanDown(), way = g.parting!.ways[0]!, before = open(g).swift;
    for (let i = 0; i < 400 && g.parting; i++) {
      Object.assign(g, { x: way.x, y: way.y });
      g.step();
    }
    expect(open(g).swift).toBeGreaterThanOrEqual(before);
  });
  it('opens new lands with your town', () => {
    const g = new Core();
    expect(g.lands).toEqual([0, 1]);
    g.town = ['lookout'];
    expect(g.lands).toEqual([0, 1, 2]);
    g.town = TOWN.map((b) => b.id);
    expect(g.lands).toEqual([0, 1, 2, 3]);
  });
  it('links two weapons, so one sets off the other', () => {
    const g = quiet(new Core());
    g.pickups = [];
    open(g).gain('drones');
    open(g).gain('rockets');
    open(g).fire = () => false;
    g.links.push({ from: 'drones', to: 'rockets', rest: 0 });
    const e = open(g).add('gunner', g.x, g.y);
    Object.assign(e, { d: 40, hp: 1e6 });
    g.shots = [];
    open(g).landed('drones', e);
    expect(g.shots.filter((b) => b.by === 'rockets')).toHaveLength(2);
    // It rests, so a link can never run away with itself.
    open(g).landed('drones', e);
    expect(g.shots).toHaveLength(2);
  });
  it('keeps a link when you swap one of its weapons', () => {
    const g = quiet(new Core());
    for (const id of ['rockets', 'drones', 'laser', 'blades']) open(g).gain(id);
    g.links.push({ from: 'drones', to: 'rockets', rest: 0 });
    open(g).gain('wave');
    g.choose(1);
    expect(g.links[0]).toMatchObject({ from: 'wave', to: 'rockets' });
  });
  it('warns about the nearest stone on your line, and only that', () => {
    const g = quiet(new Core());
    const stone = (id: number, x0: number, s0: number) => ({ x0, x1: x0 + 10, y0: 0, y1: 60, s0: g.s + s0, s1: g.s + s0 + 8, id });
    g.blocks = [stone(0, 8, 40), stone(1, -5, 120), stone(2, -5, 70)];
    expect(g.ahead!.id).toBe(2);
    g.x = -20;
    expect(g.ahead).toBeNull();
  });
});

describe('The town', () => {
  it('builds when you can pay, once', () => {
    const h = newHome();
    expect(build(h, 'storm')).toBe(false);
    h.light = 300;
    expect(build(h, 'storm')).toBe(true);
    expect(build(h, 'storm')).toBe(false);
    expect(h).toMatchObject({ light: 180, built: ['storm'] });
    expect(plans(h, 2).map((b) => b.id)).toEqual(['lookout', 'bell']);
  });
  it('can always make the guns better, for more each time', () => {
    const h = newHome();
    expect(betterGuns(h)).toBe(false);
    h.light = 1e9;
    for (let i = 0, last = 0; i < 30; i++) {
      expect(gunsCost(h)).toBeGreaterThan(last);
      last = gunsCost(h);
      expect(betterGuns(h)).toBe(true);
    }
    expect(h.guns).toBe(30);
  });
  it('survives a broken save', () => {
    for (const bad of [null, '', '{', '[]', '5', '{"light":-4,"built":"x"}', '{"light":null,"built":["nope"]}']) expect(readHome(bad)).toEqual(newHome());
    expect(readHome('{"light":50.9,"built":["wall","nope"],"best":12}')).toEqual({ light: 50, built: ['wall'], best: 12, guns: 0 });
  });
  it('changes what a run is', () => {
    const cards = (town: Core['town']): Set<string> => {
      const g = quiet(new Core()), seen = new Set<string>();
      g.town = town;
      for (let i = 0; i < 40; i++) {
        open(g).levelUp();
        g.choice!.options.forEach((o) => seen.add(o.name));
        g.choice = null;
        g.phase = 'running';
      }
      return seen;
    };
    expect(cards([]).has('Lightning')).toBe(false);
    expect(cards(['storm']).has('Lightning')).toBe(true);
    const g = new Core();
    g.town = ['wall', 'dock', 'lookout'];
    g.start(1);
    expect([g.hull, g.slots]).toEqual([4, 5]);
    run(g, 0.1);
    expect(g.phase).toBe('choosing');
  });
});
