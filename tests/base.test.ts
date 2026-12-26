import { describe, expect, it } from 'vitest';
import { CHARMS } from '../src/demos/cards';
import { Core, DRUMS, SEAM, SURGE, TOWN_LONG } from '../src/demos/core';
import type { Foe } from '../src/demos/flight';
import { affords, costOf, forge, FRAMES, PIECES, PLACES, PLAIN, SETS, strikesFor, VOWS, wear, wholeSet, type Worn } from '../src/demos/frames';
import { living, news, PEOPLE } from '../src/demos/people';
import { newHome, rankOf, readHome, TOWN } from '../src/demos/town';
import { HOMEWARD, LIMP, NEAR, PARK, Voyage } from '../src/demos/voyage';
import { TAPS, pulses } from '../src/platform/buzz';

/** The private parts of a run, for tests only. */
interface Open { add(kind: string, x: number, y: number): Foe; arrive(): void; struck(by: string, from: object): void; hurt(by: string, from: object): void; killed(e: Foe): void; gain(c: object): void; trick(k: string): void; deal(t: string, m?: boolean): void; onto(w: null): void; stoke(n: number): void; surgeRest: number; dealt: { hand: { sort: string; id: string }[] }; deck: { sort: string; id: string }[] }
const open = (g: Core): Open => g as unknown as Open;
const run = (over: Partial<Core> = {}): Core => {
  const g = Object.assign(new Core(), over);
  g.start(5);
  return g;
};
const all = (set: Worn['hull']): Worn => ({ hull: set, wings: set, engine: set });
/** Steps the run, kept safe, for as long as asked. */
const fly = (g: Core, seconds: number, each: () => void = () => undefined): void => {
  for (let t = 0; t < seconds; t += 1 / 60) {
    if (g.phase === 'choosing') g.choose(0);
    g.safe = 9;
    each();
    g.step();
    g.effects.length = 0;
  }
};

describe('a titan', () => {
  it('is seen far off, scatters the small ones, climbs over the cliff and is in your way on the last drum', () => {
    const g = run();
    open(g).add('mite', 4, 20);
    open(g).arrive();
    // At first it is behind the cliff, below the edge.
    expect(Math.abs(g.boss!.x)).toBeGreaterThan(g.half(g.s + 200) + 20);
    expect(g.boss!.y).toBeLessThan(0);
    let top = 0;
    let drums = 0, here = 0;
    for (let t = 0; t < DRUMS.at(-1)! + 0.3; t += 1 / 60) {
      g.safe = 9;
      g.step();
      drums += g.effects.filter((e) => e.kind === 'drum').length;
      here += g.effects.filter((e) => e.kind === 'titan').length;
      g.effects.length = 0;
      top = Math.max(top, g.boss!.y);
      if (t < 2) expect(g.bullets.length).toBe(0);
    }
    expect([drums, here]).toEqual([DRUMS.length - 1, 1]);
    expect(g.foes.every((e) => e.kind === 'titan')).toBe(true);
    expect(top).toBeGreaterThan(60);
    expect(g.boss!.d).toBeLessThan(110);
    expect(Math.abs(g.boss!.x)).toBeLessThan(20);
  });
});

it('never lets a hand of cards cut into a drum roll', () => {
  const g = run();
  open(g).arrive();
  (g as unknown as { power: number }).power = 1e9;
  for (let t = 0; t < DRUMS.at(-1)! - 0.1; t += 1 / 60) {
    g.safe = 9;
    g.step();
    expect(g.phase).toBe('running');
  }
  for (let t = 0; t < 1; t += 1 / 60) g.step();
  expect(g.phase).toBe('choosing');
});

describe('stone you can shoot', () => {
  const at = (g: Core): Core['seams'][number] => {
    fly(g, 0.1);
    g.s = g.seams[0]!.s - 120;
    return g.seams[0]!;
  };
  it('gives ore when you aim at it, and the ore flies to you', () => {
    const g = run(), m = at(g);
    g.foes = [];
    let loose = 0;
    fly(g, 1.4, () => {
      Object.assign(g, { x: m.x - m.side, y: m.y, vx: 0, vy: 0, foes: [] });
      loose = Math.max(loose, g.drops.length);
    });
    expect(m.left).toBe(0);
    expect(g.loot.ore).toBe(SEAM.pieces);
    expect(loose).toBeGreaterThan(0);
    fly(g, 3, () => { g.x = 0; });
    expect(g.drops.filter((o) => o.kind === 'ore' && o.age > 2.5)).toEqual([]);
  });
  it('gives nothing if you never look at it', () => {
    const g = run(), m = at(g);
    fly(g, 1.4, () => Object.assign(g, { x: -m.side * 20, y: 18, foes: [] }));
    expect(g.loot.ore).toBe(0);
  });
  it('is always at the edge, where a seam can be reached', () => {
    for (let seed = 1; seed < 30; seed++) {
      const g = new Core();
      g.start(seed);
      expect(g.seams.length).toBeGreaterThan(0);
      for (const m of g.seams) {
        expect(g.half(m.s) - Math.abs(m.x)).toBeLessThan(2);
        expect(g.inCave(m.s)).toBe(0);
      }
    }
  });
  it('gives a core for every titan', () => {
    const g = run(), e = open(g).add('titan', 0, 26);
    g.strike(e, e.max * 2, { x: e.x, y: e.y, d: e.d } as object);
    g.step();
    expect(g.loot.cores).toBe(1);
  });
});

describe('a streak of kills', () => {
  it('mends one shield and lets your guns break stone, then rests', () => {
    const g = run();
    fly(g, 0.1);
    g.hull = 1;
    for (let i = 0; i < 400 && g.surge === 0; i++) open(g).stoke(1);
    expect([g.surge, g.hull]).toEqual([SURGE, 2]);
    // Everything in your way comes down before you get there.
    g.s = g.blocks[0]!.s0 - 100;
    let hits = 0;
    const was = g.blocks.length;
    for (let t = 0; t < SURGE - 1; t += 1 / 60) {
      if (g.phase === 'choosing') g.choose(0);
      g.foes = [];
      g.bullets = [];
      g.hull = 3;
      g.safe = 0;
      g.step();
      hits += g.effects.filter((e) => e.kind === 'hurt').length;
      g.effects.length = 0;
    }
    expect(was).toBeGreaterThan(0);
    expect(hits).toBe(0);
    fly(g, 2);
    expect(g.surge).toBe(0);
    for (let i = 0; i < 400; i++) open(g).stoke(1);
    expect(g.surge).toBe(0);
  });
});

describe('frames', () => {
  it('are made once from what you bring home, and go straight on', () => {
    const h = newHome();
    expect(forge(h, 'kestrel-wings')).toBe(false);
    Object.assign(h, { light: 100, ore: 35, cores: 2 });
    expect(forge(h, 'kestrel-wings')).toBe(true);
    expect([h.light, h.ore, h.cores, h.worn.wings]).toEqual([10, 5, 0, 'kestrel']);
    expect(forge(h, 'kestrel-wings')).toBe(false);
    wear(h, 'kestrel-wings');
    expect(h.worn).toEqual(PLAIN);
  });
  it('mix, and only a full set counts as one', () => {
    expect(wholeSet({ hull: 'bastion', wings: 'bastion', engine: 'kestrel' })).toBe(null);
    expect(wholeSet(all('bastion'))).toBe('bastion');
    expect(wholeSet(PLAIN)).toBe(null);
  });
  it('cost more as they go on, and never the earth', () => {
    const sum = (s: (typeof SETS)[number]): number => PLACES.reduce((n, p) => n + costOf(`${s}-${p}`).cores, 0);
    expect(SETS.map(sum)).toEqual([...SETS.map(sum)].sort((a, b) => a - b));
    expect(PIECES.every((p) => affords({ light: 400, ore: 100, cores: 8 }, costOf(p)))).toBe(true);
    expect(Object.values(FRAMES).every((f) => PLACES.every((p) => f.pieces[p].length < 62))).toBe(true);
  });
  it('take one stone in each stretch with the bastion’s wings', () => {
    const g = run({ worn: { ...PLAIN, wings: 'bastion' } }), full = g.hull, hit = (by: string): number => {
      g.safe = 0;
      open(g).hurt(by, g.me);
      return g.hull;
    };
    expect([hit('Rock'), hit('Rock')]).toEqual([full, full - 1]);
    open(g).onto(null);
    expect([hit('Rock'), hit('An enemy shot')]).toEqual([full - 1, full - 2]);
  });
  it('get you back up once in a full bastion, and not in two thirds of one', () => {
    for (const [worn, ends] of [[all('bastion'), 'running'], [{ ...all('bastion'), wings: 'kestrel' }, 'lost']] as const) {
      const g = run({ worn: worn as Worn });
      g.hull = 1;
      open(g).struck('Rock', g.me);
      expect(g.phase).toBe(ends);
      if (ends === 'lost') continue;
      open(g).struck('Rock', g.me);
      expect(g.phase).toBe('lost');
    }
  });
  it('change what they say they change', () => {
    expect(run({ worn: { ...PLAIN, hull: 'bastion' } }).hull).toBe(run().hull + 1);
    const roll = (worn: Worn): number => {
      const g = run({ worn });
      fly(g, 0.5);
      g.flick(1, 0);
      return g.rest.roll;
    };
    expect(roll({ ...PLAIN, engine: 'kestrel' })).toBeCloseTo(roll(PLAIN) / 2);
    const g = run({ worn: { ...PLAIN, wings: 'reliquary' } });
    for (let i = 0; i < 600 && g.phase !== 'choosing'; i++) g.step();
    expect(g.choice!.title).toMatch('double tap');
  });
});

describe('vows', () => {
  it('has one for each of its cards', () => {
    expect(VOWS.map((f) => f.id).sort()).toEqual(Object.keys(CHARMS).sort());
  });
  it('puts a card in the deck the moment you keep one', () => {
    const g = run(), has = (): boolean => open(g).deck.some((c) => c.id === 'comet'), need = VOWS.find((f) => f.id === 'comet')!.need;
    for (let i = 0; i < need - 1; i++) open(g).trick('roll');
    expect([has(), g.proved]).toEqual([false, []]);
    open(g).trick('roll');
    expect([has(), g.proved]).toEqual([true, ['comet']]);
    for (let i = 0; i < need * 2; i++) open(g).trick('roll');
    expect(g.proved).toEqual(['comet']);
    // Old ones aren't news.
    const again = run({ feats: ['comet'] });
    for (let i = 0; i < need; i++) open(again).trick('roll');
    expect(again.proved).toEqual([]);
  });
  it('counts three different things that hit you, not three hits', () => {
    const g = run();
    for (const by of ['Rock', 'Rock', 'Rock', 'A bridge']) {
      g.hull = 3;
      open(g).struck(by, g.me);
    }
    expect(g.proved).toEqual([]);
    g.hull = 3;
    open(g).struck('An enemy shot', g.me);
    expect(g.proved).toEqual(['spite']);
  });
  it('gives each of those cards something real to do', () => {
    const g = run(), take = (id: string): void => open(g).gain({ sort: 'charm', id });
    take('daredevil');
    g.ready = 0;
    open(g).trick('near');
    expect(g.ready).toBeGreaterThan(0);
    take('twins');
    expect(g.pickups.every((p) => p.kind === 'double' || p.count >= 2)).toBe(true);
    take('spite');
    g.bullets.push({} as never);
    open(g).struck('Rock', g.me);
    expect(g.bullets).toEqual([]);
    take('stand');
    const calm = (g as unknown as { haste: number }).haste;
    g.hull = 1;
    expect((g as unknown as { haste: number }).haste).toBeCloseTo(calm * 2);
  });
});

describe('striking a card out', () => {
  it('is earned with vows', () => { expect([0, 1, 2, 3, 5, 6].map(strikesFor)).toEqual([0, 1, 1, 2, 2, 3]); });
  it('swaps a new card for another and keeps it away for the whole run', () => {
    const g = run({ feats: ['magpie', 'comet', 'twins'] });
    open(g).deal('Level up!', false);
    expect(g.strikes).toBe(2);
    const gone = open(g).dealt.hand[0]!.id;
    expect(g.strikeOut(0)).toBe(true);
    expect([g.strikes, g.phase, g.choice!.options.length]).toEqual([1, 'choosing', 3]);
    expect(open(g).deck.some((c) => c.id === gone)).toBe(false);
    expect(new Set(open(g).dealt.hand.map((c) => c.sort + c.id)).size).toBe(3);
    g.choose(0);
    // What you already own is safe.
    const own = open(g).dealt.hand[0]!;
    g.phase = 'running';
    open(g).deal('Level up!', false);
    const at = open(g).dealt.hand.findIndex((c) => c.id === own.id && c.sort === own.sort);
    if (at >= 0) expect(g.canStrike(at)).toBe(false);
  });
  it('is not there before your first vow', () => {
    const g = run();
    open(g).deal('Level up!', false);
    expect([0, 1, 2].some((i) => g.canStrike(i))).toBe(false);
  });
});

describe('coming and going', () => {
  const ride = (v: Voyage, g: Core, each: () => void = () => undefined): void => {
    for (let i = 0; i < 60 * 12 && v.stage !== 'run' && v.stage !== 'city'; i++) {
      v.step(g, 1 / 60, g.cruise);
      if (v.turned) {
        v.turned = false;
        g.limp();
        v.land(g);
      }
      each();
    }
  };
  const ready = (): Core => {
    const g = new Core();
    g.board(5);
    return g;
  };
  it('leaves the pad, clears the edge and is flying before the first stone', () => {
    const g = ready(), v = new Voyage();
    v.launch(g);
    let last = g.s, jump = 0;
    ride(v, g, () => {
      jump = Math.max(jump, g.s - last);
      last = g.s;
      if (Math.abs(g.s) < 10) expect(g.y).toBeGreaterThan(PARK.y - 0.01);
    });
    expect([v.stage, v.chase, v.yaw]).toEqual(['run', 1, 0]);
    expect(jump).toBeLessThan(g.cruise / 60 + 0.01);
    expect(g.s).toBeLessThan(TOWN_LONG);
    g.away();
    expect([g.phase, g.y]).toEqual(['running', 18]);
  });
  it('comes home at the end of the day and sets down on the same spot', () => {
    const g = run(), v = new Voyage();
    v.stage = 'run';
    g.time = 600;
    g.step();
    expect([g.homeward, g.s > HOMEWARD - 5, g.blocks.length]).toEqual([true, true, 0]);
    for (let i = 0; i < 60 * 20 && g.phase === 'running'; i++) g.step();
    expect(g.phase).toBe('won');
    expect(g.s).toBeGreaterThanOrEqual(NEAR);
    v.land(g);
    let low = 99, was = g.s;
    ride(v, g, () => {
      expect(Math.abs(g.s - was)).toBeLessThan(3);
      was = g.s;
      if (g.s > -9) low = Math.min(low, g.y);
    });
    expect([v.stage, g.s, g.x]).toEqual(['city', 0, 0]);
    expect(low).toBeGreaterThan(PARK.y - 0.01);
  });
  it('falls into the cloud when you crash, and limps home out of it', () => {
    const g = run(), v = new Voyage();
    g.hull = 1;
    open(g).struck('Rock', g.me);
    const light = g.haul;
    v.fall(g);
    let white = 0, from = 0;
    ride(v, g, () => {
      white = Math.max(white, v.cloud);
      if (v.stage === 'land' && !from) from = g.s;
    });
    expect(white).toBeGreaterThan(0.98);
    expect(from).toBeCloseTo(LIMP.s, -1);
    expect([v.stage, v.hurt, g.haul]).toEqual(['city', true, light]);
  });
  it('is quicker if you ask', () => {
    const g = ready(), v = new Voyage();
    v.launch(g);
    v.hurry();
    let n = 0;
    ride(v, g, () => n++);
    expect(n).toBeLessThan(40);
  });
});

describe('the people', () => {
  it('move in as you build, and are never short of a word', () => {
    const h = newHome();
    expect(living(h).map((p) => p.id)).toEqual(['ines', 'brask']);
    h.built = TOWN.map((b) => b.id);
    expect(living(h).length).toBe(PEOPLE.length);
    expect(PEOPLE.every((p) => p.idle.length > 2 && p.says.length > 2)).toBe(true);
  });
  it('say each thing once, in order, when it is true', () => {
    const h = newHome();
    expect(news(h, 'brask')).toBe(PEOPLE[1]!.says[0]);
    h.told.brask = 1;
    expect(news(h, 'brask')).toBe(null);
    h.built = ['storm'];
    expect(news(h, 'brask')).toBe(PEOPLE[1]!.says[1]);
  });
  it('are heard out by someone who does everything', () => {
    const h = { ...newHome(), built: TOWN.map((b) => b.id), best: 700, downs: 9, owned: [...PIECES], feats: VOWS.map((v) => v.id), found: Array.from({ length: 21 }, (_, i) => String(i)) };
    for (const p of PEOPLE) for (; h.told[p.id] < p.says.length; h.told[p.id]++) expect(news(h, p.id)).not.toBe(null);
  });
  it('see the city change its name twice', () => { expect([0, 2, 3, 5, 6, 7].map((n) => rankOf(n).name)).toEqual(['The Outpost', 'The Outpost', 'The Nexus', 'The Nexus', 'The Citadel', 'The Citadel']); });
});

describe('the save', () => {
  it('opens saves from before there were people in town', () => {
    const h = readHome('{"light":50,"built":["storm"],"best":3,"guns":1}');
    expect(h).toEqual({ ...newHome(), light: 50, built: ['storm'], best: 3, guns: 1 });
  });
  it('turns what the first forge made into what it is now', () => {
    const h = readHome('{"light":1,"parts":{"claw":4,"horn":2,"heart":3},"armour":["wings","prow","plate"]}');
    expect([h.cores, h.owned, h.worn]).toEqual([5, ['kestrel-wings', 'bastion-wings', 'bastion-engine'], { hull: 'courier', wings: 'kestrel', engine: 'bastion' }]);
  });
  it('drops anything odd', () => {
    const h = readHome('{"light":1,"parts":{"claw":-3,"horn":"x","heart":2.9},"armour":["tank"],"feats":7,"worn":{"hull":"halberd"},"told":{"ines":99}}');
    expect([h.cores, h.owned, h.worn, h.feats, h.told.ines]).toEqual([2, [], PLAIN, [], PEOPLE[0]!.says.length]);
  });
  it('comes back as it went in', () => {
    const h = { ...newHome(), light: 9, ore: 8, cores: 7, runs: 6, downs: 5, best: 71.5, built: ['storm' as const] };
    forge(Object.assign(h, { light: 900, ore: 90 }), 'bastion-hull');
    expect(readHome(JSON.stringify(h))).toEqual(h);
  });
});

describe('the buzz', () => {
  it('turns taps into on and off times that add up', () => {
    for (const taps of Object.values(TAPS)) {
      const p = pulses(taps);
      expect(p.length).toBe(taps.length * 2 - 1);
      expect(p.every((v) => v > 0)).toBe(true);
      expect(p.slice(0, -1).reduce((a, b) => a + b, 0)).toBe(taps.at(-1));
    }
  });
});

it('lets a titan core reach your ship before any card appears', () => {
  const g = run();
  fly(g, 8);
  g.foes = [];
  const e = open(g).add('titan', 6, 26);
  e.d = 74;
  g.strike(e, e.max * 2);
  let home = false;
  for (let i = 0; i < 400 && g.phase === 'running'; i++) {
    g.effects.length = 0;
    g.safe = 9;
    g.step();
    home ||= g.effects.some((f) => f.kind === 'relic');
  }
  expect([g.phase, home]).toEqual(['choosing', true]);
});
