import type { Core } from '../src/demos/core';
import { Flight, STEP } from '../src/demos/flight';
import { Tail } from '../src/demos/tail';
import { Wear } from '../src/demos/wear';

/** Rules under test, with the insides opened up. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const open = (g: Flight): any => g;
export const quiet = <T extends Flight>(g: T): T => {
  g.start(3);
  g.blocks = [];
  open(g).waveIn = 1e9;
  g.safe = 0;
  if (g instanceof Wear) g.parts = [];
  if (g instanceof Tail) g.mates.length = 1;
  return g;
};
export const arm = (g: Core, id: string, n = 1): void => { for (let i = 0; i < n; i++) open(g).gain({ sort: 'weapon', id }); };
export const add = (g: Core, id: string, n = 1): void => { for (let i = 0; i < n; i++) open(g).gain({ sort: 'bonus', id }); };
export const run = (g: Flight, seconds: number): void => { for (let t = 0; t < seconds; t += STEP) g.step(); };
export const last = <T>(a: T[]): T => a[a.length - 1]!;

