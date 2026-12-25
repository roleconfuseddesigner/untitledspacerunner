import { IDS, MAX_COPIES, MAX_KINDS, noParts } from './parts';
import { newCareer, type Career } from './roam';

export const ROAM_KEY = 'untitled-flight:roam:v1';

/** Any input at all becomes a usable save. */
export function parseCareer(text: string | null): Career {
  const out = newCareer();
  try {
    const raw = JSON.parse(text ?? '{}') as Record<string, unknown> | null;
    if (typeof raw !== 'object' || raw === null) return out;
    const whole = (v: unknown, most: number): number => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.min(most, Math.floor(v)) : 0);
    out.bank = whole(raw.bank, 1e7);
    out.echo = raw.echo === true;
    out.trips = whole(raw.trips, 1e5);
    const ship = (typeof raw.ship === 'object' && raw.ship !== null ? raw.ship : {}) as Record<string, unknown>;
    out.ship = noParts();
    let kinds = 0;
    for (const id of IDS) {
      const n = whole(ship[id], MAX_COPIES);
      if (n > 0 && kinds++ < MAX_KINDS) out.ship[id] = n;
    }
  } catch {
    // Damaged save: start fresh.
  }
  return out;
}

export function loadCareer(): Career {
  try {
    return parseCareer(localStorage.getItem(ROAM_KEY));
  } catch {
    return newCareer();
  }
}

export function saveCareer(c: Career): void {
  try {
    localStorage.setItem(ROAM_KEY, JSON.stringify(c));
  } catch {
    // Storage blocked or full. Play carries on.
  }
}

const STEER_KEY = 'untitled-flight:roam:steering';
export function loadSteering(choices: number, usual: number): number {
  try {
    const n = Number(localStorage.getItem(STEER_KEY) ?? usual);
    return Number.isInteger(n) && n >= 0 && n < choices ? n : usual;
  } catch {
    return usual;
  }
}
export function saveSteering(n: number): void {
  try {
    localStorage.setItem(STEER_KEY, String(n));
  } catch {
    // Storage blocked or full. Play carries on.
  }
}
