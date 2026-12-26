import { clamp } from '../sim/maths';
import type { CityState, FolkId } from './folk';

// Where things are in the painted city, and how much of it is awake. Only
// numbers, so they can be tested. Places are points in the painting, which is
// 941 by 1672, unless they are on the pad: those are metres from its middle.

/** How long the city takes to wake a little further. */
export const WAKING = 3.2;
/** The three places with a keeper: where the sign belongs, and how far away that is in metres. */
export const HOUSES = { workshop: [262, 905, 72], observatory: [812, 815, 100], tower: [508, 640, 245] } as const;

/** How dark and overgrown it all is: 1 is a dead city at night. */
export const asleep = (wake: number): number => {
  const k = clamp((wake - 0.02) / 0.6, 0, 1);
  return 1 - k * k * (3 - 2 * k);
};
/** How awake each part is, 0 to 1: pad, terraces near you, hangar, dome, tower, then left, middle and right of the city. */
export function lit(c: CityState): number[] {
  const wake = clamp(c.wake, 0, 1), house = (on: boolean): number => (on ? 0.72 + 0.28 * wake : 0), part = (on: boolean): number => (on ? 0.42 + 0.58 * wake : wake * 0.62);
  return [Math.min(1, wake * 3), Math.min(1, wake * 1.25), house(c.workshop), house(c.observatory), c.tower ? 0.72 + 0.28 * wake : wake * 0.3, part(c.parts[0]), part(c.parts[1]), part(c.parts[2])];
}

/** On the pad, sideways and towards you, in metres. */
export const PADS: Partial<Record<FolkId, readonly [x: number, v: number, flip: boolean]>> = {
  ines: [-6.3, -0.8, false], seven: [6.1, 2.6, false], odile: [6.6, -1.6, true], brask: [-4.4, -5.4, false], juno: [4.1, -6.2, true], hollis: [-5, 3.2, false],
};
/** Whoever came last stands by the ship, if they have no place of their own on the pad. */
export const GUEST = [4.2, 4.3, true] as const;
/** On the terraces. */
const FAR: Partial<Record<FolkId, readonly [x: number, y: number, flip: boolean]>> = {
  mirele: [545, 858, false], ondra: [474, 998, false], pell: [330, 1046, false], cass: [752, 988, true], teo: [708, 988, false], wren: [600, 855, true], marlow: [245, 1046, false],
  dov: [802, 1066, true], aune: [838, 926, true], ysolde: [385, 1046, true], kit: [520, 998, true], bram: [662, 992, false], sabela: [770, 1066, false], lio: [575, 921, true],
};
export interface Place { id: FolkId; x: number; y: number; near: boolean; flip: boolean }
export function places(people: readonly FolkId[]): Place[] {
  const last = people.at(-1);
  return people.map((id) => {
    const pad = PADS[id] ?? (id === last ? GUEST : null), [x, y, flip] = pad ?? FAR[id] ?? [545, 998, false];
    return { id, x, y, near: !!pad, flip };
  });
}
/** Where small figures walk up and down: from, to, and how tall they are painted. */
export const WALKS: readonly (readonly [x0: number, y0: number, x1: number, y1: number, tall: number])[] = [
  [442, 999, 556, 996, 25], [262, 1047, 372, 1047, 32], [684, 989, 762, 986, 28], [402, 859, 650, 854, 20], [752, 1067, 806, 1066, 29], [536, 921, 570, 920, 21], [612, 993, 672, 992, 24],
  [250, 722, 372, 736, 13], [310, 1092, 404, 1102, 20], [470, 999, 600, 995, 24], [420, 858, 560, 857, 19], [600, 722, 700, 716, 13], [100, 734, 168, 772, 18], [240, 1048, 300, 1048, 31],
];
