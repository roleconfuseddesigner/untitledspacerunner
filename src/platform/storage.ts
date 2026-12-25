import type { ControlMode, Tuning } from '../sim/tuning';
import { sanitiseTuning } from '../sim/tuning';

export interface Save {
  best: Record<ControlMode, number>;
  mode: ControlMode;
  tuning: Tuning;
  showFps: boolean;
  showAim: boolean;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

// The github.io address is shared with other projects, so the key is specific.
export const SAVE_KEY = 'untitled-flight:save:v1';

const metres = (v: unknown): number =>
  typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.floor(v) : 0;

/** Any input at all becomes a usable save. */
export function parseSave(text: string | null): Save {
  let raw: Record<string, unknown> = {};
  try {
    const parsed: unknown = JSON.parse(text ?? '{}');
    if (typeof parsed === 'object' && parsed !== null) raw = parsed as Record<string, unknown>;
  } catch {
    // Damaged save: start fresh.
  }
  const best = (typeof raw.best === 'object' && raw.best !== null ? raw.best : {}) as Record<string, unknown>;
  return {
    best: { combo: metres(best.combo), flick: metres(best.flick), drag: metres(best.drag) },
    // Saves from before Combo existed open in Combo, so it gets noticed.
    mode: 'combo' in best && (raw.mode === 'drag' || raw.mode === 'flick') ? raw.mode : 'combo',
    tuning: sanitiseTuning(raw.tuning),
    showFps: raw.showFps !== false,
    showAim: raw.showAim !== false,
  };
}

/** Reads and writes the save. If storage is blocked or full, play carries on. */
export class SaveStore {
  readonly data: Save;

  constructor(private readonly getStorage: () => StorageLike) {
    let text: string | null = null;
    try {
      text = getStorage().getItem(SAVE_KEY);
    } catch {
      // Storage unavailable: use defaults for this session.
    }
    this.data = parseSave(text);
  }

  write(): boolean {
    try {
      this.getStorage().setItem(SAVE_KEY, JSON.stringify(this.data));
      return true;
    } catch {
      return false;
    }
  }

  /** Records a finished run. Returns true for a new best. */
  record(mode: ControlMode, distance: number): boolean {
    if (distance <= this.data.best[mode]) return false;
    this.data.best[mode] = Math.floor(distance);
    this.write();
    return true;
  }
}
