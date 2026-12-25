import { beforeEach, describe, expect, it } from 'vitest';
import { LANE_X, LANE_Y } from '../src/sim/course';
import { Game, STEP_SECONDS } from '../src/sim/game';
import { GestureReader } from '../src/sim/gesture';
import { defaultTuning } from '../src/sim/tuning';

const SCREEN = { height: 932, homeArea: 34 };
let g: Game;
let thumb: GestureReader;
let widest: number;
const now = (): number => g.time * 1000;

beforeEach(() => {
  g = new Game(1, 'combo', defaultTuning(), { combat: false });
  g.start(1);
  g.course.extendTo(12000);
  g.course.rows.forEach((r) => (r.cleared = true));
  thumb = new GestureReader(() => ({ mode: g.mode, tuning: g.tuning }), (e) => {
    if (e.type === 'touch') g.touchStart();
    if (e.type === 'flick') g.flick(e.dx, e.dy, e.quick);
    if (e.type === 'steer') g.steer(e.dx, e.dy);
  });
});

const wait = (seconds: number): void => {
  for (let i = 0; i < seconds / STEP_SECONDS; i++) {
    g.step();
    widest = Math.max(widest, g.x);
  }
};
/** Moves a real thumb through the real gesture code, in game time. */
const stroke = (dx: number, dy: number, ms: number, lift = true, from = { x: 215, y: 600 }): void => {
  widest = -99;
  thumb.down(1, from.x, from.y, now(), SCREEN);
  slide(from, dx, dy, ms, lift);
};
const slide = (from: { x: number; y: number }, dx: number, dy: number, ms: number, lift: boolean): void => {
  const t0 = now();
  while (now() - t0 < ms - 0.01) {
    wait(STEP_SECONDS);
    const k = Math.min(1, (now() - t0) / ms);
    thumb.move(1, from.x + dx * k, from.y - dy * k, now());
  }
  if (lift) thumb.up(1, from.x + dx, from.y - dy, now());
};

describe('combo controls', () => {
  it.each([[30, 60], [60, 60], [60, 180], [130, 90], [190, 120]])(
    'a %i px flick over %i ms lands exactly one track over', (px, ms) => {
      stroke(px, 5, ms);
      wait(0.3);
      expect([g.x, g.y]).toEqual([expect.closeTo(LANE_X), expect.closeTo(0)]);
      stroke(-px, -5, ms);
      wait(0.3);
      expect([g.x, g.y]).toEqual([expect.closeTo(0), expect.closeTo(0)]);
      stroke(4, px, ms);
      wait(0.3);
      expect([g.x, g.y]).toEqual([expect.closeTo(0), expect.closeTo(LANE_Y)]);
    });

  it('a long flick never overshoots its track on the way', () => {
    stroke(-60, 0, 60);
    wait(0.3);
    expect(g.x).toBeCloseTo(-LANE_X);
    stroke(190, 0, 120);
    wait(0.3);
    expect(g.x).toBeCloseTo(0);
    expect(widest).toBeLessThan(0.01);
  });

  it('two quick flicks cross two tracks', () => {
    stroke(-60, 0, 60);
    wait(0.3);
    stroke(60, 0, 60);
    wait(0.04);
    stroke(60, 0, 60);
    wait(0.3);
    expect(g.x).toBeCloseTo(LANE_X);
  });

  it('a slide rests between tracks and stays there', () => {
    stroke(50, 30, 600, false);
    slide({ x: 265, y: 570 }, 0, 0, 150, true);
    wait(1);
    expect(g.x).toBeCloseTo(50 * g.tuning.dragSensitivity);
    expect(g.y).toBeCloseTo(30 * g.tuning.dragSensitivity);
  });

  it('a slow slide lifted without stopping does not snap', () => {
    stroke(50, 0, 700);
    wait(0.5);
    expect(g.x).toBeCloseTo(50 * g.tuning.dragSensitivity);
  });

  it('a flick from between tracks goes to the next track that way', () => {
    for (const [dx, to] of [[60, LANE_X], [-60, 0]] as const) {
      g.steer(-1000, 0);
      g.steer((LANE_X * 1.5) / g.tuning.dragSensitivity, 0);
      wait(0.5);
      expect(g.x).toBeCloseTo(LANE_X / 2);
      stroke(dx, 0, 60);
      wait(0.3);
      expect(g.x).toBeCloseTo(to);
    }
  });

  it('a slide that ends in a flick lands on the next track', () => {
    stroke(20, 0, 500, false);
    slide({ x: 235, y: 600 }, 40, 0, 50, true);
    wait(0.3);
    expect(g.x).toBeCloseTo(LANE_X);
  });

  it('never jolts the ship, even when touched mid-snap', () => {
    let last = g.x;
    let biggest = 0;
    const check = (): void => {
      biggest = Math.max(biggest, Math.abs(g.x - last));
      last = g.x;
    };
    stroke(60, 0, 60);
    last = g.x;
    for (let i = 0; i < 6; i++) { g.step(); check(); }
    thumb.down(1, 215, 600, now(), SCREEN);
    for (let i = 1; i < 60; i++) {
      thumb.move(1, 215 - i, 600, now());
      g.step();
      check();
    }
    expect(biggest).toBeLessThan(1);
    expect(g.x).toBeLessThan(LANE_X - 2);
  });

  it('gives no invulnerability', () => {
    stroke(60, 0, 60);
    expect(g.invulnerable).toBe(0);
  });

  it('a flick steers the fork, as before', () => {
    stroke(-60, 0, 60);
    wait(0.3);
    expect(g.likelyRoute).toBe(-1);
    stroke(60, 0, 60);
    wait(0.3);
    expect([g.x, g.likelyRoute]).toEqual([expect.closeTo(0), 1]);
  });
});
