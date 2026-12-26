import type { Core } from './core';
import type { Foe } from './flight';
import { Drowned } from './drowned';
import { March } from './march';
import { Storm } from './storm';

// What makes one world play unlike another. The core asks the realm you are in,
// and a realm answers only where it differs. Rules only: nothing here draws.
// How it looks lives in `realmview.ts`.

/** A boss that belongs to one world. It is a foe of kind `titan` whose `holds` is this id. */
export interface Boss {
  id: string;
  name: string;
  /** Seconds of flight it needs. The stretch grows to make room. */
  needs?: number;
  /** Adds the foe, already in its place for `come(g, e, 0)`. */
  arrive(g: Core): void;
  /** While the drums beat, `t` runs from 0 to 1. Nothing can hurt it yet. */
  come(g: Core, e: Foe, t: number): void;
  /** Every step after that: where it goes and what it does. The core only takes away its health. */
  move(g: Core, e: Foe, dt: number): void;
}

export interface Realm {
  /** Where its caves start, as shares of a stretch. Unset, the usual two. */
  caves?: readonly number[];
  /** A fresh stretch lies ahead. `g.blocks` are laid, `g.s` is 0. */
  lay?(g: Core): void;
  /** Once a step, after the ship and the fight. */
  tick?(g: Core, dt: number): void;
  /** Sends its own enemies. Return false to leave it to the core. */
  spawn?(g: Core, wave: number): boolean;
  /** Metres between the lowest you can fly and the usual ground. Below 0 is deeper. */
  floor?(g: Core, s: number): number;
  roof?(g: Core, s: number): number | null;
  /** Half the width of the way through, where it is usually `w`. */
  half?(g: Core, s: number, w: number): number;
  /** Where the cliffs stand back. */
  open?: readonly { from: number; to: number }[];
  /** How far your shots reach, from 0 to 1. */
  reach?(g: Core): number;
  /** Whether this enemy knows where you are. If not, it neither aims nor shoots. */
  sees?(g: Core, e: Foe): boolean;
  /** How much faster everything of yours fires. */
  haste?(g: Core): number;
  /** Whether something at this height is out of your sight, so its number is not shown. */
  hides?(g: Core, y: number): boolean;
  /** How muffled the world sounds, from 0 to 1. */
  muffled?(g: Core): number;
  /** A flick, a loop, a near miss: the same words `trick` uses. */
  trick?(g: Core, kind: string): void;
  boss?: Boss;
}

export const DUSK = 0, DROWNED = 4, STORM = 5;
/** One new realm for each stretch, so nothing from the last one is left over. */
export function realmOf(land: number): Realm | null {
  return land === DUSK ? new March() : land === DROWNED ? new Drowned() : land === STORM ? new Storm() : null;
}
