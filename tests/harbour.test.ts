import { describe, expect, it } from 'vitest';
import { here, newDiary, readDiary, tell } from '../src/harbour/diary';
import { affordable, buy, cost, everything, fitOf, land, newBooks, offered, readBooks, wage } from '../src/harbour/harbour';
import { LONG, Trip } from '../src/harbour/trip';
import { play } from './demo-bot';
import { own } from './harbour-owner';
import { PLAYERS } from './playtest';

const NONE = { drones: 0, rockets: 0, shield: false };
const trip = (cargo: number, route = 0, flown = 1, crashed = false) => ({ route, cargo, flown, crashed });

describe('the harbour’s books', () => {
  it('starts with nothing to spend and one way out', () => {
    const b = newBooks();
    expect(affordable(b)).toEqual([]);
    expect(offered(b, 'pilot0')).toBe(false);
  });
  it('lets you hire a pilot only for a route you flew home yourself', () => {
    const b = newBooks();
    land(b, trip(100, 0, 0.5, true), 0);
    expect(offered(b, 'pilot0')).toBe(false);
    land(b, trip(80), 0);
    expect(offered(b, 'pilot0')).toBe(true);
  });
  it('has pilots repeat your best, only while you fly, and never more than you did', () => {
    const b = newBooks();
    land(b, trip(80), 0);
    expect(buy(b, 'pilot0')).toBe(true);
    const had = b.coins;
    land(b, trip(40), 0);
    expect(b.coins).toBe(had + 40 + 80);
    land(b, trip(10, 0, 0.5, true), 0);
    expect(b.coins).toBe(had + 120 + 10 + 40);
    // A better trip lifts the pilot at once.
    land(b, trip(120), 0);
    expect(wage(b, 0)).toBe(120);
  });
  it('never takes money it was not asked for, and never sells twice', () => {
    const b = { ...newBooks(), coins: 200 };
    expect(buy(b, 'yard')).toBe(false);
    expect(buy(b, 'drones')).toBe(true);
    expect(buy(b, 'drones')).toBe(false);
    expect(b.coins).toBe(200 - cost('drones'));
    expect(fitOf(b)).toEqual({ ...NONE, drones: 2 });
  });
  it('pays double where the town asks, for your own cargo only', () => {
    const b = { ...newBooks(), coins: 130, hired: [true, false, false], best: [50, 0, 0] };
    buy(b, 'dock');
    expect(b.wanted).toBe(1);
    const { lines } = land(b, trip(100, 1), 0);
    expect(lines.map((l) => l.coins)).toEqual([200, 50]);
    expect(b.best[1]).toBe(100);
    expect(b.wanted).toBe(0);
  });
  it('turns any text into usable books', () => {
    for (const t of [null, '', 'x', '[]', '{"coins":-4,"built":["dock","no"],"best":"x","wanted":2}']) expect(readBooks(t).coins).toBe(0);
    expect(readBooks('{"built":["dock","no"],"wanted":2}')).toMatchObject({ built: ['dock'], wanted: -1 });
    const b = { ...newBooks(), coins: 5000 };
    for (const w of everything()) buy(b, w);
    expect(readBooks(JSON.stringify(b))).toMatchObject({ coins: b.coins, hired: b.hired });
  });
  it('gives no one plan an easy win, and lasts about three short sittings', () => {
    const middle = (['owner', 'flyer', 'cheapest', 'random', 'saver'] as const).map((p) => Array.from({ length: 40 }, (_, i) => own(p, i + 1).days).sort((a, b) => a - b)[20]!);
    expect(Math.min(...middle)).toBeGreaterThanOrEqual(18);
    expect(Math.max(...middle)).toBeLessThanOrEqual(32);
    expect(Math.max(...middle) / Math.min(...middle)).toBeLessThan(1.4);
  });
});

describe('a trip', () => {
  it('leads home by itself in about a minute, with all of its cargo', () => {
    const g = new Trip();
    g.prepare(0, { ...NONE, shield: true }, 3);
    play(g, 3, { ...PLAYERS.skilled, boarded: true, seconds: 100, each: () => { g.safe = 9; expect(g.phase).not.toBe('choosing'); } });
    expect(g.phase).toBe('won');
    expect(g.time).toBeLessThan(LONG + 12);
    expect(g.titans).toBe(0);
    expect(g.haul).toBe(Math.floor(g.carried));
    expect(g.flown).toBe(1);
  });
  it('carries what the harbour built, and nothing else', () => {
    const g = new Trip();
    g.prepare(2, { drones: 2, rockets: 2, shield: true }, 1);
    expect(g.weapons.map((w) => w.id)).toEqual(['drones', 'rockets']);
    expect([g.hull, g.land, g.rate]).toEqual([4, 5, 5]);
    g.prepare(0, NONE, 1);
    expect([g.weapons.length, g.hull, g.land]).toEqual([0, 3, 0]);
  });
});

describe('the notes', () => {
  it('counts a sitting when you come back, not when you blink', () => {
    const d = newDiary();
    here(d, 1e9);
    here(d, 1e9 + 6e3);
    here(d, 1e9 + 5 * 60e3);
    expect(d.sittings.length).toBe(1);
    here(d, 1e9 + 26 * 3600e3);
    expect(d.sittings.length).toBe(2);
    expect(d.sittings[1]!.after).toBeCloseTo(25.9, 0);
    expect(tell(d, 5, false)).toContain('Sitting 2');
    expect(readDiary('nonsense')).toEqual(newDiary());
  });
});
