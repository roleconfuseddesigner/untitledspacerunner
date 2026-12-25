import type { PowerId } from '../sim/combat';
import { MAX_LEVEL, PATHS, type OfferId, type PathId } from '../sim/upgrades';

/** One small line drawing each, on a 24 by 24 grid. */
const DRAWINGS: Record<OfferId | PowerId, string> = {
  // Firepower
  spread: 'M12 21V4M12 21 4 7M12 21l8-14M9.5 6.5 12 4l2.5 2.5M4 11V7l3.7 1.5M20 11V7l-3.7 1.5',
  rapid: 'm5 10 7-7 7 7M5 16l7-7 7 7M5 22l7-7 7 7',
  seeker: 'M4 21c0-7 2-11 8-12.5M16.5 3 21 7.5 16.5 12 12 7.5zM16.5 7.4v.2',
  focus: 'M12 2v5M12 17v5M2 12h5M17 12h5M12 8.5l3.5 3.5-3.5 3.5L8.5 12z',
  // Agility
  flick: 'M3 19C4 11 10 7 20 8M15 3l5 5-5 5M8 21c1-3 3-5 6-6',
  drone: 'm12 4 4 10-4-2.5L8 14zM4 13l2.5 2.5L4 18l-2.5-2.5zM20 13l2.5 2.5L20 18l-2.5-2.5z',
  graze: 'm8 7 5 5-5 5-5-5zM17 3v18M21 7v10',
  phase: 'm9 4.5 7.5 7.5L9 19.5 1.5 12zM14 4.5l7.5 7.5-7.5 7.5',
  // Tank
  plating: 'M12 2.5 20 5.5V12c0 5-3.5 8-8 9.5C7.5 20 4 17 4 12V5.5zM8.5 10l3.5 2.5 3.5-2.5M8.5 14l3.5 2.5 3.5-2.5',
  mend: 'M20.5 12A8.5 8.5 0 1 1 18 6M18.5 2v4.5H14M12 8.5v7M8.5 12h7',
  pulse: 'M12 10.5 13.5 12 12 13.5 10.5 12zM7 12a5 5 0 1 0 10 0 5 5 0 1 0-10 0M2.5 12a9.5 9.5 0 1 0 19 0 9.5 9.5 0 1 0-19 0',
  ram: 'm12 3 7 13-7-4-7 4zM2 21h6M16 21h6M11 20l2 2',
  // Salvage. Magnet is also a power-up, with the same picture.
  wealth: 'm12 2.5 8 4.5v10l-8 4.5-8-4.5V7zM12 8l3 4-3 4-3-4z',
  study: 'M12 6C9 4 6 4 3 5v14c3-1 6-1 9 1 3-2 6-2 9-1V5c-3-1-6-1-9 1zM12 6v14',
  hoard: 'm12 2 4.5 4.5L12 11 7.5 6.5zM6.5 11.5 11 16l-4.5 4.5L2 16zM17.5 11.5 22 16l-4.5 4.5L13 16z',
  // Power-ups on the track
  repair: 'm12 2 10 10-10 10L2 12zM12 8v8M8 12h8',
  overdrive: 'M13.5 2 5 13.5h6L10 22l9-12h-6.5z',
  bubble: 'M3 12a9 9 0 1 0 18 0 9 9 0 1 0-18 0M7.5 11A5 5 0 0 1 11 7.5',
  magnet: 'M5 3h4v9a3 3 0 0 0 6 0V3h4v9a7 7 0 0 1-14 0zM5 7h4M15 7h4',
  missiles: 'M12 2c3 3 4 6 4 10v5H8v-5c0-4 1-7 4-10zM8 12l-4 5v3l4-3M16 12l4 5v3l-4-3M12 20v2',
  bolts: 'M5 10v9M12 4v15M19 10v9M5 5.5v.2M19 5.5v.2',
  nova: 'M12 2v5M12 17v5M2 12h5M17 12h5M5 5l3 3M16 16l3 3M19 5l-3 3M8 16l-3 3',
};

export const icon = (id: OfferId | PowerId): string =>
  `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${DRAWINGS[id]}"/></svg>`;

/** A row of diamonds: how many you have, out of the most you can have. */
export const pips = (n: number): string =>
  `<span class="pips">${Array.from({ length: MAX_LEVEL }, (_, i) => `<b class="gem${i < n ? '' : ' gone'}"></b>`).join('')}</span>`;

/** Gives the style sheet the colour of a build path. */
export function pathStyle(path: PathId | null): string {
  return path ? `style="--path:#${PATHS[path].colour.toString(16).padStart(6, '0')}"` : '';
}
