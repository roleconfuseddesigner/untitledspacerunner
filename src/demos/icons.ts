import type { PickupKind, WeaponId } from './core';
import { TOWN, type BuildingId } from './town';

/** One line drawing each, on a 24 by 24 grid. */
const DRAWINGS: Record<WeaponId | PickupKind, string> = {
  rockets: 'M12 2c3 3 4 6 4 10v5H8v-5c0-4 1-7 4-10zM8 12l-4 5v3l4-3M16 12l4 5v3l-4-3M12 20v2',
  drones: 'm12 4 4 10-4-2.5L8 14zM4 13l2.5 2.5L4 18l-2.5-2.5zM20 13l2.5 2.5L20 18l-2.5-2.5z',
  laser: 'M12 2v20M7 7v10M17 7v10M3 11v2M21 11v2',
  lightning: 'M13.5 2 5 13.5h6L10 22l9-12h-6.5z',
  blades: 'M12 12C12 6 15 3 20 3c0 5-3 8-8 9zM12 12c6 0 9 3 9 8-5 0-8-3-9-8zM12 12c0 6-3 9-8 9 0-5 3-8 8-9zM12 12c-6 0-9-3-9-8 5 0 8 3 9 8z',
  wave: 'M4 15a9 9 0 0 1 16 0M7 18a6 6 0 0 1 10 0M10.5 21a2.5 2.5 0 0 1 3 0M2 11a12 12 0 0 1 20 0',
  guns: 'M12 3v18M5 8l7-6 7 6M5 15l7-6 7 6',
  double: 'M12 3v18M5 8l7-6 7 6M5 15l7-6 7 6M4 21h16',
  light: 'M12 5a7 7 0 1 0 0 14 7 7 0 0 0 0-14M12 1v1M12 22v1M1 12h1M22 12h1',
  shield: 'M12 2.5 20 5.5V12c0 5-3.5 8-8 9.5C7.5 20 4 17 4 12V5.5z',
};
export const drawing = (id: string): string => (id in DRAWINGS ? `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${DRAWINGS[id as WeaponId]}"/></svg>` : '');

/** The town as a skyline. Dark until you light it, one building at a time. */
const HOUSES: Record<BuildingId, string> = {
  storm: 'M14 70V34l8-22 8 22v36z', lookout: 'M42 70V46h-5v-8h22v8h-5v24z', bell: 'M66 70V32l10-14 10 14v38z', smith: 'M94 70V50h6V38h7v12h19v20z',
  observatory: 'M134 70V46a15 15 0 0 1 30 0v24z', wall: 'M172 70V40h7v6h7v-6h7v6h7v-6h7v30z', dock: 'M216 70V26h9v14h32v8h-6v22z',
};
export const skyline = (built: readonly BuildingId[], fresh?: BuildingId): string => `<svg viewBox="0 0 272 78" role="img" aria-label="${built.length} of ${TOWN.length} buildings lit">${TOWN.map((b) => `<path class="${built.includes(b.id) ? 'lit' : ''}${b.id === fresh ? ' fresh' : ''}" style="--c:#${b.colour.toString(16)}" d="${HOUSES[b.id]}"/>`).join('')}<path class="ground" d="M0 71h272"/></svg>`;
