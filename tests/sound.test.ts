import { describe, expect, it } from 'vitest';
import { danger, Listener, type CueKind } from '../src/platform/cues';
import { layers, STEPS_PER_CHORD, writeStep } from '../src/platform/music';
import { Sound } from '../src/platform/sound';
import { Game } from '../src/sim/game';
import { Rng } from '../src/sim/rng';
import { defaultTuning } from '../src/sim/tuning';

const running = () => {
  const game = new Game(7, 'combo', defaultTuning());
  game.start(7);
  const listener = new Listener();
  /** What is heard this frame. Effects are emptied, as drawing would. */
  const hear = () => {
    const cues = listener.hear(game);
    game.combat.effects.length = 0;
    return cues;
  };
  const kinds = (): CueKind[] => hear().map((c) => c.kind);
  return { game, hear, kinds };
};
const effect = (kind: 'boom' | 'collect' | 'power' | 'nova' | 'graze', size = 1) => ({ kind, size, d: 20, x: 0, y: 0 });

describe('choosing sounds', () => {
  it('says nothing before a run, or twice about the same moment', () => {
    const game = new Game(7, 'combo', defaultTuning());
    const listener = new Listener();
    expect(listener.hear(game)).toEqual([]);
    game.start(7);
    expect(listener.hear(game).map((c) => c.kind)).toEqual(['start']);
    expect(listener.hear(game)).toEqual([]);
  });

  it('ticks once a volley, however many shots are in it', () => {
    const { game, kinds } = running();
    kinds();
    game.combat.levels.spread = 3;
    game.step();
    expect(game.combat.shots.length).toBe(5);
    expect(kinds()).toEqual(['gun']);
    expect(kinds()).toEqual([]);
  });

  it('never ticks faster than the ear can enjoy', () => {
    const { game, kinds } = running();
    game.combat.levels.rapid = 3;
    game.combat.levels.spread = 3;
    let guns = 0;
    for (let i = 0; i < 120; i++) {
      game.step();
      guns += kinds().filter((k) => k === 'gun').length;
    }
    expect(guns).toBeGreaterThan(5);
    expect(guns).toBeLessThanOrEqual(14);
  });

  it('climbs the scale as shards chain, then starts again', () => {
    const { game, hear } = running();
    hear();
    const collect = (after: number) => {
      game.time += after;
      game.combat.effects.push(effect('collect', 0.6));
      return hear().find((c) => c.kind === 'shard')!.step;
    };
    expect([collect(0), collect(0.3), collect(0.3), collect(2)]).toEqual([0, 1, 2, 0]);
  });

  it('celebrates a level up once, then new cards, then the choice', () => {
    const { game, kinds } = running();
    kinds();
    game.combat.openChoice();
    game.phase = 'choosing';
    expect(kinds()).toEqual(['levelUp']);
    expect(kinds()).toEqual([]);
    game.combat.gold = 500;
    expect(game.reroll()).toBe(true);
    expect(kinds()).toEqual(['newCards']);
    game.choose(0);
    expect(kinds()).toEqual(['chosen']);
  });

  it('knows which power-up you flew into', () => {
    const { game, kinds } = running();
    game.combat.power = { kind: 'magnet', s: 50, x: 0, y: 0, count: 1, fill: 0 };
    kinds();
    game.combat.power = null;
    game.combat.effects.push(effect('power', 2));
    expect(kinds()).toEqual(['magnet']);
    // A shield growing back is the same effect, but smaller.
    game.combat.effects.push(effect('power', 1), effect('graze'));
    expect(kinds()).toEqual(['repair', 'graze']);
  });

  it('rises with the number on a gate, then says which one you took', () => {
    const { game, hear, kinds } = running();
    game.combat.door = { kind: 'bolts', s: 90, lane: 0, count: 2, fill: 0 };
    kinds();
    game.combat.door.count = 3;
    expect(hear()).toMatchObject([{ kind: 'doorUp', step: 1 }]);
    game.combat.door.count = 4;
    expect(hear()).toMatchObject([{ kind: 'doorUp', step: 2 }]);
    game.combat.door = null;
    game.combat.effects.push(effect('power', 2));
    expect(kinds()).toEqual(['bolts']);
  });

  it('treats cargo as treasure, not danger', () => {
    const { game, kinds } = running();
    kinds();
    for (let s = 0; s < 6000; s += 500) game.course.extendTo(s);
    game.s = game.course.waves[3]! - 1;
    for (let i = 0; i < 600 && !game.combat.enemies.some((e) => e.kind === 'cargo'); i++) game.step();
    const cargo = game.combat.enemies.find((e) => e.kind === 'cargo')!;
    game.combat.enemies = [cargo];
    game.combat.bullets = [];
    game.shields = 3;
    expect(danger(game)).toBe(0);
    game.combat.effects.length = 0;
    expect(kinds()).toContain('sparkle');
    game.combat.enemies = [];
    game.combat.take('spread', game);
    expect(kinds()).toContain('treasure');
  });

  it('gives a fusion its own chord instead of the usual chime', () => {
    const { game, kinds } = running();
    kinds();
    game.combat.take('spread', game);
    expect(kinds()).toEqual(['chosen']);
    game.combat.take('rapid', game);
    expect(kinds()).toEqual(['fusion']);
  });

  it('tells a lost shield from the end of the run', () => {
    const { game, kinds } = running();
    kinds();
    game.hurt('wall');
    expect(kinds()).toEqual(['shieldLost']);
    game.shields = 1;
    game.invulnerable = 0;
    game.hurt('wall');
    expect(kinds()).toEqual(['crash']);
    expect(kinds()).toEqual([]);
  });

  it('follows a beam from warning to firing', () => {
    const { game, hear, kinds } = running();
    kinds();
    const beam = { axis: 'x' as const, lanes: [0], warn: 1.1, live: 0.6 };
    game.combat.beams.push(beam, { ...beam, lanes: [1] });
    expect(hear()).toMatchObject([{ kind: 'beamWarn', size: 1.1 }]);
    for (const b of game.combat.beams) b.warn = 0;
    expect(kinds()).toEqual(['beamFire']);
    expect(kinds()).toEqual([]);
  });

  it('starts clean on the next run', () => {
    const { game, kinds } = running();
    game.combat.shards = 12;
    game.combat.take('spread', game);
    kinds();
    game.start(8);
    expect(kinds()).toEqual(['start']);
  });

  it('stays quiet about effects left over while paused', () => {
    const { game, kinds } = running();
    kinds();
    game.pause();
    game.combat.effects.push(effect('boom', 3));
    expect(kinds()).toEqual([]);
  });
});

describe('music', () => {
  it('is only a pad and stray notes when calm, and grows with danger', () => {
    expect(layers(0)).toEqual({ pad: 1, keys: 1, bass: 0, arp: 0, beat: 0 });
    expect(layers(1)).toEqual({ pad: 1, keys: 1, bass: 1, arp: 1, beat: 1 });
    const count = (d: number): number => {
      const rng = new Rng(3);
      return Array.from({ length: STEPS_PER_CHORD * 4 }, (_, i) => writeStep(i, d, rng).length).reduce((a, b) => a + b);
    };
    expect(count(0)).toBeLessThan(count(0.5));
    expect(count(0.5)).toBeLessThan(count(1));
  });

  it('never leaves its key', () => {
    const key = new Set([2, 4, 5, 7, 9, 10, 0]);
    const rng = new Rng(9);
    for (let i = 0; i < 640; i++) for (const n of writeStep(i, 1, rng)) if (n.layer !== 'beat') expect(key).toContain(n.midi % 12);
  });

  it('hears a boss as the greatest danger', () => {
    const { game } = running();
    expect(danger(game)).toBe(0);
    for (let s = game.s; game.course.bossAt === null; s += 500) game.course.extendTo(s);
    game.s = game.course.bossAt!;
    game.step();
    expect(danger(game)).toBeGreaterThan(0.8);
  });
});

describe('without audio', () => {
  it('plays on in silence and never throws', () => {
    const { game } = running();
    const sound = new Sound({ sounds: true, music: true });
    sound.wake();
    game.step();
    sound.update(game, 1 / 60);
    sound.rest();
    sound.wake();
  });
});
