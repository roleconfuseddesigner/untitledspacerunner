import { describe, expect, it } from 'vitest';
import { BONUSES, type Card, CHARMS, COPIES, MAGNET, MERGES, mergeName, mergeText, POWERS, SECRETS, SLOTS, SLOW, TOP, type WeaponId, WEAPONS } from '../src/demos/cards';
import { DAY, Core, MOST, short, START } from '../src/demos/core';
import { betterGuns, build, gunsCost, newHome, plans, readHome, TOWN } from '../src/demos/town';
import { STEP } from '../src/demos/flight';
import { play } from './demo-bot';
import { session } from './playtest';

import { add, arm, open, quiet, run } from './demo-tools';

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
    expect(g.lastHit).toBe('An enemy shot');
  });
  it('shoots straight ahead, until you find the Seeker', () => {
    const shot = (seek: number): { x: number; hits: boolean } => {
      const g = quiet(new Core()), e = open(g).add('gunner', g.x + 9, g.y);
      Object.assign(e, { d: 70, od: 70, ox: g.x + 9, oy: g.y, hp: 1e6, max: 1e6 });
      g.pickups = [];
      if (seek) add(g, 'seeker', seek);
      open(g).fire();
      const b = g.shots[0]!;
      g.shots = [b];
      open(g).fire = () => false;
      run(g, 0.5);
      return { x: b.x - g.x, hits: e.hp < 1e6 };
    };
    expect(shot(0)).toEqual({ x: 0, hits: false });
    // A nudge at first. It only finds them for you at the top.
    const [one, two, three] = [1, 2, 3].map(shot);
    expect(one!.x).toBeLessThan(two!.x);
    expect([one!.hits, three!.hits]).toEqual([false, true]);
  });
  it('counts a weapon up when you pick it again', () => {
    const g = quiet(new Core());
    arm(g, 'rockets', 2);
    expect(g.weapons).toEqual([{ id: 'rockets', n: 2 }]);
  });
  it('never offers what does not fit, and never asks you to drop anything', () => {
    const g = quiet(new Core());
    g.town = ['storm', 'bell'];
    for (const id of ['rockets', 'drones', 'laser', 'blades']) arm(g, id);
    for (const id of ['powder', 'seeker', 'lens', 'battery']) add(g, id);
    expect(g.used).toBe(SLOTS);
    const names = (): string[] => g.deck.map((c) => c.id);
    expect(names()).not.toContain('wave');
    expect(names()).not.toContain('magnet');
    arm(g, 'rockets', TOP - 1);
    expect(names()).not.toContain('rockets');
    // Even a full, finished ship gets a hand with something in it.
    for (const id of ['drones', 'laser', 'blades']) arm(g, id, TOP - 1);
    for (const id of ['powder', 'lens', 'battery', 'seeker']) add(g, id, 2);
    for (let i = 0; i < 30; i++) {
      open(g).levelUp();
      if (g.choice) g.choose(0);
    }
    expect(g.used).toBeLessThanOrEqual(SLOTS);
    expect(g.weapons.length).toBeLessThanOrEqual(6);
  });
  it('merges two grown weapons into one place, and each sets the other off', () => {
    const g = quiet(new Core());
    g.pickups = [];
    for (const id of ['rockets', 'drones', 'laser', 'blades']) arm(g, id, 2);
    // Only once both are at the top.
    expect(g.mergeable).toHaveLength(0);
    for (const id of ['rockets', 'drones', 'laser', 'blades']) arm(g, id, 1);
    expect(g.mergeable).toHaveLength(6);
    open(g).gain({ sort: 'merge', id: 'rockets', with: 'drones' });
    expect(g.used).toBe(SLOTS - 1);
    expect(g.mergeable).toEqual([['laser', 'blades']]);
    expect(g.partner('rockets')).toBe('drones');
    expect(g.partner('drones')).toBe('rockets');
    // The free place can be filled again.
    g.town = ['storm'];
    expect(g.deck.some((c) => c.id === 'lightning')).toBe(true);
    // Both ways, with a rest, so it can never run away with itself.
    const e = open(g).add('gunner', g.x, g.y);
    Object.assign(e, { d: 40, hp: 1e6 });
    for (const [from, to] of [['drones', 'rockets'], ['rockets', 'drones']] as const) {
      g.shots = [];
      open(g).landed(from, e);
      const n = g.shots.filter((b) => b.by === to).length;
      if (to === 'rockets') expect(n).toBeGreaterThan(0);
      open(g).landed(from, e);
      expect(g.shots.filter((b) => b.by === to)).toHaveLength(n);
    }
  });
  it('has a name for every pair', () => {
    const ids = Object.keys(WEAPONS) as WeaponId[], names = ids.flatMap((a, i) => ids.slice(i + 1).map((b) => mergeName(a, b)));
    expect(new Set(names).size).toBe(MERGES);
    expect(names.every(Boolean)).toBe(true);
  });
  it('turns a weapon gold only when it and its bonus are both at the top', () => {
    for (const id of Object.keys(WEAPONS) as WeaponId[]) {
      const g = quiet(new Core()), { bonus, gold } = WEAPONS[id];
      arm(g, id, TOP);
      add(g, bonus, 2);
      expect(g.golden).toEqual([]);
      add(g, bonus);
      expect(g.golden).toEqual([id]);
      open(g).levelUp();
      // It won't say what it is until you have made it once.
      expect(g.choice!.options[0]).toMatchObject({ name: 'Unknown', sort: 'Evolve' });
      expect(JSON.stringify(g.choice!.options)).not.toContain(gold);
      g.choose(0);
      expect(g.gold(id)).toBe(true);
      expect(g.golden).toEqual([]);
      expect(g.found).toEqual([id]);
      expect(g.face({ sort: 'gold', id }).name).toBe(gold);
      expect(g.deck.some((c) => c.id === id)).toBe(false);
    }
    expect(new Set(Object.values(WEAPONS).map((w) => w.bonus)).size).toBe(Object.keys(BONUSES).length);
  });
  it('never evolves what is already fused, but a fused weapon keeps what it had', () => {
    const g = quiet(new Core());
    for (const id of ['rockets', 'blades']) arm(g, id, TOP);
    add(g, 'magnet', TOP);
    open(g).gain({ sort: 'gold', id: 'blades' });
    expect(g.mergeable).toEqual([['rockets', 'blades']]);
    open(g).gain({ sort: 'merge', id: 'rockets', with: 'blades' });
    add(g, 'powder', TOP);
    expect(g.golden).toEqual([]);
    expect(g.gold('blades')).toBe(true);
    expect(g.found).toEqual(['blades', 'blades+rockets']);
  });
  it('hides every combination until you have made it once, and gives no hint', () => {
    const g = quiet(new Core());
    for (const id of Object.keys(WEAPONS) as WeaponId[]) expect(g.face({ sort: 'weapon', id }).pair).toBeUndefined();
    for (const id of Object.keys(BONUSES) as (keyof typeof BONUSES)[]) expect(g.face({ sort: 'bonus', id }).pair).toBeUndefined();
    const fuse = { sort: 'merge', id: 'laser', with: 'wave' } as const;
    expect(g.face(fuse)).toMatchObject({ name: 'Unknown' });
    expect(g.face(fuse).text).not.toContain(mergeText('laser', 'wave'));
    g.known = SECRETS;
    expect(g.face(fuse).name).toBe(mergeName('laser', 'wave'));
    expect(g.face(fuse).text).toContain(mergeText('laser', 'wave'));
    expect(g.face({ sort: 'weapon', id: 'laser' }).pair).toMatchObject({ id: 'lens' });
  });
  it('says what each level really gives you', () => {
    const g = quiet(new Core()), words = ['', 'one', 'two', 'three', 'four', 'five'];
    for (const id of Object.keys(WEAPONS) as WeaponId[]) {
      const says = [0, 1, 2].map((n) => {
        if (n) arm(g, id);
        else g.weapons = [];
        if (!n && g.count(id) === 0) return g.face({ sort: 'weapon', id }).text;
        return g.face({ sort: 'weapon', id }).text;
      });
      expect(new Set(says).size, id).toBe(3);
      expect(says[2]!.toLowerCase(), id).toContain(words[COPIES[id][2]]);
    }
    for (const id of Object.keys(POWERS) as (keyof typeof POWERS)[]) expect(new Set(POWERS[id].adds).size).toBe(3);
    expect(POWERS.slow.adds[0]).toContain(`${SLOW[0]} s`);
    // Short enough to read at a glance.
    for (const o of [...Object.values(WEAPONS), ...Object.values(BONUSES)]) for (const t of o.adds) expect(t.length, t).toBeLessThan(56);
    for (const c of Object.values(CHARMS)) expect(c.text.length).toBeLessThan(45);
  });
  it('makes every bonus a slope and not a switch', () => {
    const drawn = (n: number): number => {
      const h = quiet(new Core()), p = h.pickups[0]!;
      h.pickups = [p];
      if (n) add(h, 'magnet', n);
      Object.assign(p, { kind: 'light', x: h.x + 7, y: h.y, s: h.s + 60 });
      run(h, 0.5);
      return p.gone ? 7 : 7 - (p.x - h.x);
    };
    const pull = [0, 1, 2, 3].map(drawn);
    for (let i = 1; i < 4; i++) expect(pull[i]).toBeGreaterThan(pull[i - 1]!);
    expect(pull[1]).toBeLessThan(3);
    expect(MAGNET[0].reach).toBeLessThan(10);
  });
  it('deals different cards: weapons first, then a power, then something you own every time', () => {
    const g = quiet(new Core());
    open(g).levelUp();
    expect(g.choice!.options.every((o) => o.sort === 'Weapon')).toBe(true);
    g.choose(0);
    const mine = g.weapons[0]!.id;
    open(g).levelUp();
    expect(g.choice!.options.every((o) => o.sort === 'Double tap')).toBe(true);
    g.choose(0);
    expect(g.special).not.toBeNull();
    for (let i = 0; i < 20; i++) {
      open(g).levelUp();
      const cards = g.choice!.options;
      expect(new Set(cards.map((c) => c.name)).size).toBe(3);
      expect(cards.some((c) => c.name === WEAPONS[mine].name)).toBe(true);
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
      arm(g, id, 2);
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
  const power = (id: string): Core => {
    const g = quiet(new Core());
    g.pickups = [];
    open(g).gain({ sort: 'power', id } as Card);
    return g;
  };
  it('does nothing on a double tap until you pick a power, then has to recharge', () => {
    const none = quiet(new Core());
    none.double();
    expect(none.boost).toBe(0);
    for (const id of Object.keys(POWERS)) {
      const g = power(id);
      expect(g.ready).toBe(1);
      g.double();
      expect(g.ready, id).toBe(0);
      run(g, 20);
      expect(g.ready, id).toBeGreaterThan(0.6);
    }
  });
  it('has four powers that each do their own thing', () => {
    const ram = power('ram');
    ram.blocks = [{ x0: -50, x1: 50, y0: 0, y1: 60, s0: ram.s + 60, s1: ram.s + 70, id: 0 }];
    ram.double();
    run(ram, 1.2);
    expect(ram.hull).toBe(3);
    expect(ram.smashed.size).toBe(1);
    const nova = power('nova'), e = open(nova).add('gunner', 20, 20);
    Object.assign(e, { d: 60 });
    nova.bullets = [{ x: 0, y: 0, d: 40, vx: 0, vy: 0, vd: -60, life: 3, near: false }];
    const before = e.hp;
    nova.double();
    expect(nova.bullets).toHaveLength(0);
    expect(e.hp).toBeLessThan(before);
    const rush = power('rush'), calm = open(rush).haste;
    rush.double();
    expect(open(rush).haste).toBeCloseTo(calm * 3);
    run(rush, 6);
    expect(open(rush).haste).toBe(calm);
    const slow = power('slow'), pace = slow.speed;
    slow.double();
    run(slow, 1);
    expect(slow.speed).toBeLessThan(pace * 0.7);
    slow.bullets = [{ x: 30, y: 30, d: 80, vx: 0, vy: 0, vd: -60, life: 3, near: false }];
    run(slow, 0.5);
    expect(slow.bullets[0]!.d).toBeGreaterThan(68);
    // You steer as quickly as ever.
    const x = slow.x;
    slow.drag(10, 0);
    run(slow, 0.3);
    expect(slow.x - x).toBeGreaterThan(9);
  });
  it('has bonuses that do what they say', () => {
    const g = quiet(new Core());
    g.pickups = [];
    add(g, 'battery', 3);
    expect(open(g).haste).toBeGreaterThan(1.3);
    g.hull = 1;
    add(g, 'plating', 3);
    run(g, 26);
    expect(g.hull).toBe(2);
    const h = quiet(new Core()), p = h.pickups[0]!;
    h.pickups = [p];
    add(h, 'magnet', 3);
    Object.assign(p, { kind: 'light', x: h.x + 16, y: h.y, s: h.s + 80 });
    run(h, 1.4);
    expect(h.carried).toBeGreaterThan(0);
    const k = quiet(new Core());
    add(k, 'powder', 2);
    const [a, b] = [open(k).add('mite', 0, 18), open(k).add('gunner', 5, 18)], hp = b.hp;
    Object.assign(a, { d: 60, hp: 0 });
    b.d = 60;
    k.step();
    expect(b.hp).toBeLessThan(hp);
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
    // Its core flies to you first, and then it leaves you a card.
    run(g, 2.4);
    expect(g.phase).toBe('choosing');
    g.choose(0);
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
      for (const id of ['rockets', 'drones', 'laser', 'blades', 'wave']) arm(g, id, 3);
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
    expect(readHome('{"light":50.9,"built":["wall","nope"],"best":12}')).toEqual({ ...newHome(), light: 50, built: ['wall'], best: 12 });
  });
  it('changes what a run is', () => {
    const cards = (town: Core['town']): Set<string> => {
      const g = quiet(new Core()), seen = new Set<string>();
      g.town = town;
      arm(g, 'rockets');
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

describe('The playtesters', () => {
  it('find something to build towards, and no blow straight after another', () => {
    const all = (['casual', 'veteran'] as const).flatMap((p) => Array.from({ length: 6 }, (_, i) => session(p, i + 40)));
    expect(all.some((r) => r.golds > 0)).toBe(true);
    expect(all.some((r) => r.merges > 0)).toBe(true);
    for (const r of all) {
      r.hits.forEach((h, i) => { if (i) expect(h.t - r.hits[i - 1]!.t, `${r.player} ${r.seed}`).toBeGreaterThan(1.7); });
      expect(r.peakShots).toBeLessThan(260);
    }
  }, 60000);
});
