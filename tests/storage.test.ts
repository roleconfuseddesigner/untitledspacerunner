import { describe, expect, it } from 'vitest';
import { parseSave, SAVE_KEY, SaveStore } from '../src/platform/storage';
import { defaultTuning, sanitiseTuning } from '../src/sim/tuning';

const memory = () => {
  const map = new Map<string, string>();
  return { map, getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => void map.set(k, v) };
};

describe('saving', () => {
  it('keeps the best distance for each control mode', () => {
    const m = memory();
    const store = new SaveStore(() => m);
    expect(store.record('flick', 500)).toBe(true);
    expect(store.record('flick', 400)).toBe(false);
    expect(store.record('flick', 500)).toBe(false);
    expect(store.record('drag', 100)).toBe(true);
    expect(new SaveStore(() => m).data.best).toEqual({ combo: 0, flick: 500, drag: 100 });
  });

  it('still works when storage is blocked or full', () => {
    const blocked = new SaveStore(() => { throw new Error('SecurityError'); });
    expect(blocked.record('flick', 50)).toBe(true);
    expect(blocked.data.best.flick).toBe(50);
    const full = new SaveStore(() => ({ getItem: () => null, setItem: () => { throw new Error('QuotaExceeded'); } }));
    expect(full.write()).toBe(false);
  });

  it.each([null, '', 'nonsense', '[]', 'null', '3', '{"best":null}', '{"best":{"flick":"x","drag":-4}}'])(
    'recovers from a damaged save: %s', (text) => {
      expect(parseSave(text)).toMatchObject({ best: { combo: 0, flick: 0, drag: 0 }, mode: 'combo', tuning: defaultTuning() });
    });

  it('starts fresh distances and speeds for the new rules, but keeps your controls', () => {
    const old = parseSave('{"mode":"drag","best":{"flick":9000},"tuning":{"startSpeed":44,"flickDistance":31}}');
    expect(old.best.flick).toBe(0);
    expect(old.mode).toBe('combo');
    expect(old.tuning).toEqual({ ...defaultTuning(), flickDistance: 31 });
  });

  it('remembers your choice of controls', () => {
    const m = memory();
    const store = new SaveStore(() => m);
    store.data.mode = 'drag';
    store.write();
    expect(new SaveStore(() => m).data.mode).toBe('drag');
  });

  it('starts with sounds on and music off, and remembers changes', () => {
    expect(parseSave(null)).toMatchObject({ sounds: true, music: false });
    expect(parseSave('{"sounds":"x","music":"yes"}')).toMatchObject({ sounds: true, music: false });
    const m = memory();
    const store = new SaveStore(() => m);
    Object.assign(store.data, { sounds: false, music: true });
    store.write();
    expect(new SaveStore(() => m).data).toMatchObject({ sounds: false, music: true });
  });

  it('keeps settings in range', () => {
    const t = sanitiseTuning({ topSpeed: 1e9, startSpeed: 'fast', fov: NaN, extra: 1 });
    expect(t).toEqual({ ...defaultTuning(), topSpeed: 160 });
    expect(sanitiseTuning({ topSpeed: 40, startSpeed: 80 }).topSpeed).toBe(80);
  });

  it('uses a key that cannot clash with other sites on the same address', () => {
    expect(SAVE_KEY).toMatch(/^untitled-flight:/);
  });
});
