import { describe, expect, it } from 'vitest';
import { ARMOUR, FEATS, forge, lacks, strikesFor } from '../src/demos/base';
import { CHARMS } from '../src/demos/cards';
import { Core, DRUMS, FAR_OFF, LIMBS } from '../src/demos/core';
import type { Foe, LimbId } from '../src/demos/flight';
import { newHome, readHome } from '../src/demos/town';
import { TAPS, pulses } from '../src/platform/buzz';

/** The private parts of a run, for tests only. */
interface Open { add(kind: string, x: number, y: number): Foe; arrive(): void; struck(by: string, from: object): void; hurt(by: string, from: object): void; killed(e: Foe): void; gain(c: object): void; trick(k: string): void; deal(t: string, m: boolean): void; tick(dt: number): void; onto(w: null): void; dealt: { hand: { sort: string; id: string }[] }; deck: { sort: string; id: string }[] }
const open = (g: Core): Open => g as unknown as Open;
const run = (over: Partial<Core> = {}): Core => {
  const g = Object.assign(new Core(), over);
  g.start(5);
  return g;
};
const titan = (g: Core): Foe => {
  const e = open(g).add('titan', 0, 26);
  e.d = 74;
  return e;
};
const aim = (g: Core, e: Foe, part: LimbId, damage: number): void => g.strike(e, damage, { x: e.x + LIMBS[part].x, y: e.y + LIMBS[part].y, d: e.d } as object);

describe('a titan', () => {
  it('is seen far off, scatters the small ones and lands on the last drum', () => {
    const g = run();
    open(g).add('mite', 4, 20);
    open(g).arrive();
    expect(g.boss!.d).toBe(FAR_OFF);
    let drums = 0, here = 0;
    for (let t = 0; t < DRUMS.at(-1)! + 0.3; t += 1 / 60) {
      g.safe = 9;
      g.step();
      drums += g.effects.filter((e) => e.kind === 'drum').length;
      here += g.effects.filter((e) => e.kind === 'titan').length;
      g.effects.length = 0;
      if (t < 2) expect(g.bullets.length).toBe(0);
    }
    expect([drums, here]).toEqual([DRUMS.length - 1, 1]);
    expect(g.foes.every((e) => e.kind === 'titan')).toBe(true);
    expect(g.boss!.d).toBeLessThan(110);
  });
  it('loses the part you aim at, and only that one', () => {
    const g = run(), e = titan(g), share = e.max * LIMBS.clawl.share;
    aim(g, e, 'clawl', share * 0.9);
    expect(g.whole(e)).toEqual(['clawl', 'clawr', 'crown']);
    aim(g, e, 'clawl', share * 0.2);
    expect(g.whole(e)).toEqual(['clawr', 'crown']);
    aim(g, e, 'crown', e.max * LIMBS.crown.share * 1.01);
    expect(g.loot).toEqual({ claw: 1, horn: 1, heart: 0 });
    // A hit in the face breaks nothing.
    g.strike(e, e.max * 0.3, { x: e.x, y: e.y - 2, d: e.d } as object);
    expect(g.whole(e)).toEqual(['clawr']);
  });
  it('stops using what it has lost', () => {
    const fired = (lost: LimbId[]): number => {
      const g = run(), e = titan(g);
      for (const l of lost) aim(g, e, l, e.max * 0.18);
      e.hp = e.max = 1e9;
      let n = 0;
      for (let i = 0; i < 60 * 9; i++) {
        g.safe = 9;
        g.foes = g.foes.filter((o) => o.kind === 'titan');
        g.step();
        n += g.effects.filter((o) => o.kind === 'spit').length;
        g.effects.length = 0;
        if (g.phase === 'choosing') g.choose(0);
      }
      return n;
    };
    const all = fired([]), one = fired(['clawl']), none = fired(['clawl', 'clawr', 'crown']);
    expect(one).toBeLessThan(all);
    expect(none).toBeLessThan(one);
    expect(none).toBeGreaterThan(0);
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

describe('armour', () => {
  it('is made from parts and light, once each', () => {
    const home = newHome();
    expect(forge(home, 'wings')).toBe(false);
    Object.assign(home, { light: 100, parts: { claw: 4, horn: 0, heart: 0 } });
    expect(forge(home, 'wings')).toBe(true);
    expect([home.light, home.parts.claw, home.armour]).toEqual([40, 1, ['wings']]);
    expect(forge(home, 'wings')).toBe(false);
  });
  it('never needs more than a few titans', () => {
    for (const a of ARMOUR) {
      expect(lacks(a, { ...newHome(), light: 1e6, parts: { claw: 4, horn: 2, heart: 2 } })).toBe(false);
    }
  });
  it('lets the prow take one stone in each stretch', () => {
    const g = run({ armour: ['prow'] }), full = g.hull;
    g.safe = 0;
    open(g).hurt('Rock', g.me);
    expect(g.hull).toBe(full);
    g.safe = 0;
    open(g).hurt('Rock', g.me);
    expect(g.hull).toBe(full - 1);
    open(g).onto(null);
    g.safe = 0;
    open(g).hurt('Rock', g.me);
    expect(g.hull).toBe(full - 1);
    g.safe = 0;
    open(g).hurt('An enemy shot', g.me);
    expect(g.hull).toBe(full - 2);
  });
  it('gets you back up once with the plate', () => {
    const g = run({ armour: ['plate'] });
    g.hull = 1;
    open(g).struck('Rock', g.me);
    expect([g.hull, g.phase]).toEqual([1, 'running']);
    open(g).struck('Rock', g.me);
    expect(g.phase).toBe('lost');
  });
  it('sets your guns off when the whole set breaks a part', () => {
    for (const [armour, fury] of [[['wings', 'prow'], false], [['wings', 'prow', 'plate'], true]] as const) {
      const g = run({ armour }), e = titan(g);
      aim(g, e, 'crown', e.max * 0.18);
      expect(g.rush > 0).toBe(fury);
    }
  });
});

describe('the Liar', () => {
  it('has a tale for every one of their cards', () => {
    expect(FEATS.map((f) => f.id).sort()).toEqual(Object.keys(CHARMS).sort());
  });
  it('puts a card in the deck the moment you make a tale true', () => {
    const g = run(), has = (): boolean => open(g).deck.some((c) => c.id === 'comet'), need = FEATS.find((f) => f.id === 'comet')!.need;
    for (let i = 0; i < need - 1; i++) open(g).trick('roll');
    expect([has(), g.proved]).toEqual([false, []]);
    open(g).trick('roll');
    expect([has(), g.proved]).toEqual([true, ['comet']]);
    for (let i = 0; i < need * 2; i++) open(g).trick('roll');
    expect(g.proved).toEqual(['comet']);
    // Known tales aren't news.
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
  it('gives each of their cards something real to do', () => {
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
  it('is earned with tales', () => { expect([0, 1, 2, 3, 5, 6].map(strikesFor)).toEqual([0, 1, 1, 2, 2, 3]); });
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
  it('is not there before your first tale', () => {
    const g = run();
    open(g).deal('Level up!', false);
    expect([0, 1, 2].some((i) => g.canStrike(i))).toBe(false);
  });
});

describe('the save', () => {
  it('opens saves from before there were people in town', () => {
    const h = readHome('{"light":50,"built":["storm"],"best":3,"guns":1}');
    expect(h).toEqual({ ...newHome(), light: 50, built: ['storm'], best: 3, guns: 1 });
  });
  it('drops anything odd', () => {
    const h = readHome('{"light":1,"parts":{"claw":-3,"horn":"x","heart":2.9},"armour":["prow","tank"],"feats":7}');
    expect([h.parts, h.armour, h.feats]).toEqual([{ claw: 0, horn: 0, heart: 2 }, ['prow'], []]);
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
