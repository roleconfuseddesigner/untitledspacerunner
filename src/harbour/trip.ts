import { Core } from '../demos/core';
import { DROWNED, DUSK, STORM } from '../demos/realm';
import { PLAIN } from '../demos/frames';

// One short trip, made from the flight that already exists. No cards and no boss:
// what you fly with was decided, and paid for, before you left.

/** Seconds out there before the road leads home by itself. */
export const LONG = 62;
/** What the harbour has given your ship. */
export interface Fit { drones: number; rockets: number; shield: boolean }
/** The three ways out. `pay` is what cargo is worth there, and `sky` how rough it is. */
export const ROUTES = [
  { name: 'The Long March', land: DUSK, pay: 1, sky: 0 },
  { name: 'The Drowned City', land: DROWNED, pay: 2.2, sky: 1 },
  { name: 'The Standing Storm', land: STORM, pay: 5, sky: 2 },
] as const;

/** More of it is cargo than in the big game, as cargo is what you came for. */
const LOAD = ['guns', 'light', 'light', 'guns', 'shield', 'light', 'guns', 'light'] as const;

export class Trip extends Core {
  readonly hints = ['Shoot a number to make it grow', 'Then fly into it', 'Flick sideways to roll through shots'];
  route = 0;
  fit: Fit = { drones: 0, rockets: 0, shield: false };
  constructor() {
    super();
    Object.assign(this, { wild: true, still: [DUSK, DROWNED, STORM], opened: [], freed: [] });
  }
  /** What one piece of cargo is worth here. Every number you see out there is money. */
  get rate(): number { return ROUTES[this.route]!.pay; }
  /** How much of the trip you flew, from 0 to 1. The rest of your ships turn back when you do. */
  get flown(): number { return this.homeward && !this.wrecked ? 1 : Math.min(1, this.time / LONG); }
  get done(): number { return Math.min(1, this.time / LONG); }

  prepare(route: number, fit: Fit, seed: number): void {
    const { land, sky } = ROUTES[route]!;
    Object.assign(this, { route, fit, origin: land, sky, worn: fit.shield ? { ...PLAIN, hull: 'bastion' } : PLAIN });
    this.board(seed);
  }
  protected begin(): void {
    super.begin();
    this.weapons = [];
    if (this.fit.drones) this.weapons.push({ id: 'drones', n: this.fit.drones });
    if (this.fit.rockets) this.weapons.push({ id: 'rockets', n: this.fit.rockets });
    this.pickups.forEach((p, i) => { if (p.kind !== 'double') p.kind = LOAD[i % LOAD.length]!; });
  }
  /** Nothing big waits at the end of a trip. */
  protected arrive(): void {}
  protected tick(dt: number): void {
    this.power = 0;
    super.tick(dt);
    if (this.phase !== 'running' || this.homeward || this.time < LONG) return;
    this.early = true;
    this.goHome();
  }
}
