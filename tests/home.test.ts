import { describe, expect, it } from 'vitest';
import { Core, DAY } from '../src/demos/core';
import type { Foe } from '../src/demos/flight';
import { FOLK, type FolkId } from '../src/demos/folk';
import { PIECES, PLAIN, VOWS } from '../src/demos/frames';
import { before, bench, board, cityState, finish, fit, FLAMES, follow, following, fromOld, type Home, keep, mostFreed, newHome, newTally, news, odds, readHome, rumours, skies, stirs, swap, TESTS, wakeOf, worlds } from '../src/demos/home';
import { DROWNED, DUSK, STORM } from '../src/demos/realm';
import { big, career } from './career';
import { arm, open, quiet, run } from './demo-tools';

const with_ = (over: Partial<Home>): Home => ({ ...newHome(), ...over });
const IDS = FOLK.map((f) => f.id);
/** A run from this home, in the air, with nothing in the way. */
const out = (h: Home, seed = 5): Core => {
  const g = new Core();
  board(h, g, seed);
  g.away();
  return g;
};
/** Flies on, untouched, until something is true. */
const until = (g: Core, done: () => boolean, seconds = 60): boolean => {
  for (let t = 0; t < seconds * 60 && !done(); t++) {
    if (g.phase === 'choosing') g.choose(0);
    g.safe = 9;
    g.step();
    g.effects.length = 0;
  }
  return done();
};
const cage = (g: Core): Foe | undefined => g.foes.find((e) => e.kind === 'jailer' && e.holds);
const free = (g: Core): void => {
  expect(until(g, () => !!cage(g))).toBe(true);
  g.strike(cage(g)!, 1e9);
  until(g, () => !cage(g), 1);
};

describe('the first runs', () => {
  it('start alone, in one world, with a few cards and two kinds of enemy', () => {
    const h = newHome(), g = out(h), kinds = new Set<string>();
    expect(cityState(h)).toEqual({ wake: 0, parts: [false, false, false], people: [], workshop: false, observatory: false, tower: false });
    expect(g.lands).toEqual([]);
    expect(until(g, () => { for (const e of g.foes) kinds.add(e.kind); return g.time > 60; }, 70)).toBe(true);
    expect([...kinds].sort()).toEqual(['gunner', 'mite']);
    const cards = g.deck.map((c) => c.id as string);
    for (const id of ['blades', 'magnet', 'wave', 'plating', 'lightning', 'battery', 'comet']) expect(cards).not.toContain(id);
    expect(g.strikes).toBe(0);
  });
  it('hold nobody on the first, and somebody on the second', () => {
    const g = out(newHome());
    expect(until(g, () => !!cage(g), 45)).toBe(false);
    const h = with_({ runs: 1 }), two = out(h), tally = newTally();
    free(two);
    expect(two.rescued).toEqual(['ines']);
    // Safe at once, whatever happens next.
    expect(keep(h, two, tally)).toBe(true);
    expect([h.freed, news(h), cityState(h).workshop]).toEqual([['ines'], ['ines'], true]);
    expect(keep(h, two, tally)).toBe(false);
  });
  it('bring the same person round again if you miss them', () => {
    const h = with_({ runs: 1 }), g = out(h);
    expect(until(g, () => !!cage(g))).toBe(true);
    const e = cage(g)!;
    let shots = 0;
    expect(until(g, () => { e.hp = e.max; shots += g.bullets.length && !g.foes.some((o) => o.kind !== 'jailer') ? 1 : 0; return !cage(g); }, 30)).toBe(true);
    expect([g.rescued, shots]).toEqual([[], 0]);
    keep(h, g, newTally());
    const again = out(h, 9);
    free(again);
    expect(again.rescued).toEqual(['ines']);
  });
  it('free one person at a time, and two once you know your way', () => {
    expect([1, 11, 12, 30].map((runs) => mostFreed(with_({ runs })))).toEqual([1, 1, 2, 2]);
  });
});

describe('what people bring', () => {
  const g = (...freed: FolkId[]): Core => quiet(Object.assign(new Core(), { freed }));
  const ids = (c: Core): string[] => c.deck.map((o) => o.id);
  it('puts their weapons in the deck', () => {
    for (const [who, id] of [['seven', 'blades'], ['mirele', 'wave'], ['teo', 'lightning']] as const) expect([ids(g()).includes(id), ids(g(who)).includes(id)]).toEqual([false, true]);
  });
  it('gives one more slot, higher numbers and a face-down card', () => {
    expect([g().slots, g('ysolde').slots]).toEqual([4, 5]);
    expect([g().limit, g('kit').limit]).toEqual([5, 7]);
    const c = g('cass');
    open(c).deal('Level up!', false);
    expect(c.choice!.options.length).toBe(4);
    expect(c.choice!.options[3]!.name).toBe('Face down');
    c.choose(3);
    expect(c.phase).toBe('running');
  });
  it('opens the double taps, the strikes and the vows', () => {
    const taps = (c: Core): Set<string> => {
      const seen = new Set<string>();
      for (let i = 0; i < 30; i++) {
        Object.assign(c, { level: 1, special: null });
        open(c).levelUp();
        c.choice!.options.forEach((o) => seen.add(o.icon!));
        Object.assign(c, { choice: null, phase: 'running' });
      }
      return seen;
    };
    expect([...taps(g())].sort()).toEqual(['nova', 'ram']);
    expect([...taps(g('pell', 'wren'))].sort()).toEqual(['nova', 'ram', 'rush', 'slow']);
    expect([g().strikes, g('dov').strikes]).toEqual([0, 1]);
    const deed = (c: Core): number => {
      for (let i = 0; i < 60; i++) (open(c) as unknown as { trick(k: string): void }).trick('roll');
      return c.proved.length;
    };
    expect([deed(g()), deed(g('aune'))]).toEqual([0, 1]);
  });
  it('gets you back up once with Bram', () => {
    for (const [c, ends] of [[g(), 'lost'], [g('bram'), 'running']] as const) {
      c.hull = 1;
      (open(c) as unknown as { struck(by: string, at: object): void }).struck('Rock', c.me);
      expect(c.phase).toBe(ends);
    }
  });
  it('lets your guns break stone only with Brask', () => {
    const go = (c: Core): number => {
      for (let i = 0; i < 400 && c.surge === 0; i++) (open(c) as unknown as { stoke(n: number): void }).stoke(1);
      return c.surge;
    };
    expect(go(g())).toBe(0);
    expect(go(g('brask'))).toBeGreaterThan(0);
  });
  it('sends Hollis along until the first titan', () => {
    const c = g('hollis');
    // Always aims for you, so there has to be somebody.
    Object.assign(open(c).add('gunner', 9, 22), { hp: 1e6, max: 1e6 });
    run(c, 1.5);
    expect(c.escort).not.toBe(null);
    expect(c.shots.some((s) => (s.by as string) === 'escort')).toBe(true);
    const e = open(c).add('titan', 0, 26);
    c.strike(e, 1e9);
    run(c, 0.2);
    expect(c.escort).toBe(null);
  });
  it('fires fused weapons twice as often with Marlow', () => {
    const rest = (c: Core): number => {
      arm(c, 'rockets', 5);
      arm(c, 'drones', 5);
      open(c).gain({ sort: 'merge', id: 'rockets', with: 'drones' });
      const e = open(c).add('gunner', c.x, c.y);
      Object.assign(e, { d: 40, hp: 1e6 });
      open(c).landed('drones', e);
      return Math.max(...(open(c).links as { rest: number }[]).map((l) => l.rest));
    };
    expect(rest(g('marlow'))).toBeCloseTo(rest(g()) / 2);
  });
  it('deals a card at a gate with Juno, and Sabela shows a way home', () => {
    const part = (c: Core): Core => {
      c.s = c.length - 520;
      open(c).add('titan', 0, 26);
      run(c, 0.1);
      return c;
    };
    const s = part(Object.assign(g('sabela'), { opened: [0, 4, 5] }));
    expect(s.parting!.ways.map((w) => !!w.home)).toEqual([false, false, true]);
    (open(s) as unknown as { onto(w: object): void }).onto(s.parting!.ways[2]!);
    // Safe, but not a whole day, so nothing is doubled.
    Object.assign(s, { carried: 10, saved: 5 });
    expect([s.homeward, s.haul]).toEqual([true, 15]);
    const j = part(Object.assign(g('juno'), { opened: [0, 4] }));
    (open(j) as unknown as { onto(w: object): void }).onto(j.parting!.ways[0]!);
    expect([j.land, j.phase]).toEqual([4, 'choosing']);
  });
  it('has a toy for each of the twenty, in few words', () => {
    expect(FOLK.length).toBe(20);
    expect(FOLK.every((f) => f.toy.length < 62 && f.line.length < 60)).toBe(true);
  });
});

describe('the city', () => {
  it('wakes by itself, and light is never spent', () => {
    let last = -1;
    for (const light of [0, 200, 800, 5000, 24000]) {
      expect(wakeOf(light, 0)).toBeGreaterThan(last);
      last = wakeOf(light, 0);
    }
    expect(wakeOf(1e9, 3)).toBe(1);
    // Something to see after one or two short runs.
    expect(wakeOf(300, 0)).toBeGreaterThan(0.03);
  });
  it('opens worlds one after another', () => {
    expect(worlds(newHome())).toEqual([DUSK]);
    expect(worlds(with_({ downs: 1 }))).toEqual([DUSK, DROWNED]);
    expect(worlds(with_({ downs: 1, bosses: [DROWNED] }))).toEqual([DUSK, DROWNED, STORM]);
    expect(worlds(with_({ downs: 1, gates: [STORM] }))).toEqual([DUSK, DROWNED, STORM]);
  });
  it('makes a part from a core, one of two, once Ines is home', () => {
    const h = with_({ cores: 2 });
    expect(bench(h)).toEqual([]);
    h.freed = ['ines'];
    const two = bench(h);
    expect(new Set(two).size).toBe(2);
    expect(bench(h)).toEqual(two);
    expect(fit(h, 'halberd-hull')).toBe(false);
    expect(fit(h, two[1]!)).toBe(true);
    expect([h.cores, h.owned, Object.values(h.worn).filter((s) => s !== 'courier').length]).toEqual([1, [two[1]], 1]);
    expect(fit(h, two[1]!)).toBe(false);
    const slot = two[1]!.split('-')[1] as 'hull';
    swap(h, slot);
    expect(h.worn).toEqual(PLAIN);
    swap(h, slot);
    expect(h.worn[slot]).not.toBe('courier');
    // It runs out in the end, and says so by being empty.
    for (let i = 0; i < 20; i++) { h.cores = 5; const p = bench(h)[0]; if (p) fit(h, p); }
    expect(bench(h)).toEqual([]);
  });
  it('keeps what a run brings the moment it happens, and never twice', () => {
    const h = with_({ freed: ['ines'], runs: 3 }), g = out(h), t = newTally(), was = before(h);
    Object.assign(g, { saved: 50, titans: 1, carried: 20 });
    g.loot.cores = 1;
    g.felled.push(DUSK);
    keep(h, g, t);
    keep(h, g, t);
    expect([h.light, h.cores, h.downs, h.bosses]).toEqual([50, 1, 1, [DUSK]]);
    const b = finish(h, g, t, was);
    expect([h.light, h.runs, b.light, b.bosses, b.opened, b.cores]).toEqual([60, 4, 60, [DUSK], [DROWNED], 1]);
  });
});

describe('rumours', () => {
  const h = (): Home => with_({ freed: ['ines', 'seven', 'odile', 'brask'], downs: 2, runs: 6 });
  it('need Odile, come three at a time, and only one is followed', () => {
    expect(rumours(with_({ downs: 5 }))).toEqual([]);
    const o = h(), three = rumours(o);
    expect(three.length).toBe(3);
    expect(new Set(three.map((r) => r.kind)).size).toBe(3);
    follow(o, three[0]!.id);
    follow(o, three[1]!.id);
    expect(following(o)!.id).toBe(three[1]!.id);
    expect(rumours(o).some((r) => r.id === three[1]!.id)).toBe(true);
    follow(o, three[1]!.id);
    expect(o.rumour).toBe(null);
    follow(o, 'nonsense');
    expect(o.rumour).toBe(null);
  });
  it('get likelier each time they don’t show, until they must', () => {
    expect([0, 1, 2, 3].map(odds)).toEqual([0.5, 0.75, 1, 1]);
    const o = h();
    follow(o, 'gateway');
    for (let i = 0; i < 2; i++) {
      const g = out(o), t = newTally(), was = before(o);
      expect(g.lead!.odds).toBe(odds(i));
      expect(finish(o, g, t, was).missed).toBe(true);
    }
    const g = out(o);
    g.s = g.length - 520;
    until(g, () => !!g.parting, 5);
    const way = g.parting!.ways.find((w) => w.land === STORM)!;
    expect(way).toBeTruthy();
    (open(g) as unknown as { onto(w: object): void }).onto(way);
    keep(o, g, newTally());
    expect([o.gates, o.rumour, worlds(o)]).toEqual([[STORM], null, [DUSK, DROWNED, STORM]]);
  });
  it('put the one you want in the cage, and a boss on the first stretch', () => {
    const o = h();
    follow(o, 'captive:ysolde');
    expect(out(o).cages[DUSK]).toBe('ysolde');
    follow(o, 'heart:0');
    expect(out(o).hunt).toBe(DUSK);
    expect(out(o).due).toBe(true);
    o.rumour = null;
    expect(out(o).due).toBe(false);
    // Bosses stay asleep until you have brought a few people home from there.
    expect([stirs(o, DUSK), stirs(newHome(), DUSK), stirs(o, DROWNED)]).toEqual([true, false, false]);
  });
  it('find a part of their own set', () => {
    const o = h();
    o.tries = 2;
    o.rumour = 'beacon';
    const g = out(o), t = newTally();
    g.finds.push('beacon');
    keep(o, g, t);
    keep(o, g, t);
    expect([o.owned, o.rumour]).toEqual([['reliquary-hull'], null]);
  });
  it('give the tower a night sky, for an evening flown to its end', () => {
    const o = with_({ freed: [...IDS], bosses: [DUSK, DROWNED, STORM], downs: 9, runs: 30, sky: 1 });
    expect(skies(o)).toBe(1);
    follow(o, 'tower');
    const g = out(o), t = newTally(), was = before(o);
    expect([g.sky, g.rate]).toEqual([1, 2]);
    Object.assign(g, { homeward: true, time: DAY });
    finish(o, g, t, was);
    expect([skies(o), o.rumour]).toEqual([2, null]);
  });
});

describe('the save', () => {
  it('comes back as it went in', () => {
    for (const t of TESTS) {
      const h = t.make();
      expect(readHome(JSON.stringify(h))).toEqual(h);
      const g = out(h);
      expect(g.phase).toBe('running');
    }
  });
  it('survives anything', () => {
    for (const bad of [null, '', '{', '[]', '5', 'null', '{"light":-4,"freed":"x","worn":7}', '{"light":null,"freed":["nope",3,null],"bosses":[9,"a"],"owned":{},"done":[1]}']) expect(readHome(bad)).toEqual(newHome());
    const h = readHome('{"light":50.9,"freed":["ines","ines","nope"],"worn":{"hull":"halberd"},"flame":99,"origin":77,"rumour":"heart:0"}');
    expect([h.light, h.freed, h.worn, h.origin, h.rumour]).toEqual([50, ['ines'], PLAIN, DUSK, null]);
    expect(h.flame).toBeLessThan(FLAMES.length);
  });
  it('reads the old one once, and loses nothing real', () => {
    expect(fromOld(null)).toBe(null);
    expect(fromOld('{"light":0}')).toBe(null);
    for (const bad of ['{', '[]', '7', '{"built":7,"feats":"x","worn":[],"armour":3,"light":"x"}']) expect(fromOld(bad)).toBe(null);
    const h = fromOld('{"light":50,"ore":9,"cores":2,"built":["storm","dock"],"best":300,"runs":12,"downs":8,"owned":["halberd-hull"],"worn":{"hull":"halberd"},"feats":["comet"],"found":["rockets"],"guns":3}')!;
    expect([h.light, h.cores, h.runs, h.downs, h.owned, h.worn.hull, h.feats, h.found]).toEqual([50 + 120 + 2400, 2, 12, 8, ['halberd-hull'], 'halberd', ['comet'], ['rockets']]);
    expect(h.freed).toEqual(['ines', 'seven', 'teo', 'dov', 'aune', 'ysolde'].sort((a, b) => IDS.indexOf(a as FolkId) - IDS.indexOf(b as FolkId)));
    expect(news(h)).toEqual([]);
    expect(worlds(h)).toEqual([DUSK, DROWNED]);
    expect(readHome(JSON.stringify(h))).toEqual(h);
    // The first forge had three pieces under other names.
    expect(fromOld('{"light":1,"armour":["wings","prow","tank"]}')!.owned).toEqual(['kestrel-wings', 'bastion-wings']);
  });
  it('has places to jump to that show each step', () => {
    expect(TESTS.map((t) => worlds(t.make()).length)).toEqual([1, 2, 2, 3, 3]);
    const all = TESTS.at(-1)!.make();
    expect([all.owned.length, all.feats.length, cityState(all)]).toMatchObject([PIECES.length, VOWS.length, { wake: 1, tower: true, parts: [true, true, true] }]);
  });
});

it('has something new in nearly every early run', () => {
  const c = career('casual', 3, 8);
  expect(c.runs.filter((r) => r.news.some(big)).length).toBeGreaterThanOrEqual(7);
  expect(c.end.freed.length).toBeGreaterThanOrEqual(4);
}, 90000);
