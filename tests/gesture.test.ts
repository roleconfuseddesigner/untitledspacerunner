import { beforeEach, describe, expect, it } from 'vitest';
import { GestureReader, type GestureEvent } from '../src/sim/gesture';
import { defaultTuning, type ControlMode } from '../src/sim/tuning';

const SCREEN = { height: 932, homeArea: 34 };
let mode: ControlMode;
let events: GestureEvent[];
let thumb: GestureReader;

beforeEach(() => {
  mode = 'flick';
  events = [];
  const tuning = defaultTuning();
  thumb = new GestureReader(() => ({ mode, tuning }), (e) => e.type !== 'touch' && events.push(e));
});

const swipe = (x: number, y: number, dx: number, dy: number, ms: number, id = 1, t0 = 1000): void => {
  thumb.down(id, x, y, t0, SCREEN);
  const n = Math.max(1, Math.round(ms / 8));
  for (let i = 1; i <= n; i++) thumb.move(id, x + (dx * i) / n, y + (dy * i) / n, t0 + (ms * i) / n);
  thumb.up(id, x + dx, y + dy, t0 + ms);
};
const flicks = () => events.filter((e) => e.type === 'flick');

describe('flick mode', () => {
  it.each([[60, 0], [-60, 0], [0, 60], [0, -60]])('reads a flick of %i, %i once', (dx, dy) => {
    swipe(200, 500, dx, dy, 80);
    const [f] = flicks() as { dx: number; dy: number }[];
    expect(flicks()).toHaveLength(1);
    expect([Math.sign(f!.dx), Math.sign(f!.dy)]).toEqual([Math.sign(dx), dy === 0 ? 0 : -Math.sign(dy)]);
  });

  it('fires before the thumb lifts', () => {
    thumb.down(1, 200, 500, 0, SCREEN);
    thumb.move(1, 230, 500, 30);
    expect(flicks()).toHaveLength(1);
  });

  it('works anywhere, including corners and just above the Home area', () => {
    for (const [x, y] of [[2, 2], [428, 2], [215, 60], [2, 897], [428, 897], [215, 897]] as const) {
      events = [];
      swipe(x, y, x > 215 ? -60 : 60, 0, 80);
      expect(flicks()).toHaveLength(1);
    }
  });

  it('ignores touches that start in the Home gesture area', () => {
    swipe(215, 898, 0, -300, 100);
    swipe(215, 925, 80, 0, 80);
    expect(events).toEqual([]);
  });

  it('uses the whole screen when there is no Home area', () => {
    expect(thumb.down(1, 200, 931, 0, { height: 932, homeArea: 0 })).toBe(true);
  });

  it('ignores a slow slide', () => {
    swipe(200, 500, 60, 0, 1500);
    expect(flicks()).toHaveLength(0);
  });

  it('reads two overlapping thumbs as two flicks', () => {
    thumb.down(1, 200, 500, 0, SCREEN);
    thumb.move(1, 240, 500, 30);
    thumb.down(2, 200, 600, 40, SCREEN);
    thumb.move(2, 200, 550, 70);
    expect(flicks()).toHaveLength(2);
  });

  it('drops a touch that iOS takes over', () => {
    thumb.down(1, 200, 500, 0, SCREEN);
    thumb.cancel(1);
    thumb.move(1, 300, 500, 30);
    thumb.up(1, 300, 500, 40);
    expect(events).toEqual([]);
  });
});

describe('drag mode', () => {
  beforeEach(() => (mode = 'drag'));

  it('steers by the full distance moved', () => {
    swipe(200, 500, 90, -45, 900);
    const steer = events.filter((e) => e.type === 'steer');
    expect(steer.reduce((n, e) => n + e.dx, 0)).toBeCloseTo(90);
    expect(steer.reduce((n, e) => n + e.dy, 0)).toBeCloseTo(45);
    expect(flicks()).toHaveLength(0);
  });

  it('dashes when released quickly', () => {
    swipe(200, 500, 70, 0, 70);
    expect(flicks()).toHaveLength(1);
  });

  it('does not dash if the thumb stops before lifting', () => {
    thumb.down(1, 200, 500, 0, SCREEN);
    thumb.move(1, 280, 500, 60);
    thumb.up(1, 280, 500, 300);
    expect(flicks()).toHaveLength(0);
  });

  it('steers with the first thumb only', () => {
    thumb.down(1, 200, 500, 0, SCREEN);
    thumb.down(2, 100, 500, 5, SCREEN);
    thumb.move(2, 150, 500, 10);
    expect(events).toEqual([]);
  });
});

describe('taps', () => {
  it('reads a short still touch as a tap', () => {
    swipe(200, 500, 3, 2, 90);
    expect(events.at(-1)).toEqual({ type: 'tap', startedAt: 1000 });
  });

  it('does not read a long press as a tap', () => {
    swipe(200, 500, 0, 0, 1000);
    expect(events).toEqual([]);
  });
});
