import type { ControlMode, Tuning } from '../sim/tuning';
import { defaultTuning, sanitiseTuning, TUNING_FIELDS } from '../sim/tuning';

export interface Save {
  rules: number;
  best: Record<ControlMode, number>;
  mode: ControlMode;
  tuning: Tuning;
  showFps: boolean;
  showAim: boolean;
  sounds: boolean;
  music: boolean;
  /** Has levelled up at least once, so needs no hint about shards. */
  taught: boolean;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

// The github.io address is shared with other projects, so the key is specific.
/** Raise when old distances or speeds no longer compare with new ones. */
const RULES = 2;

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
  const current = raw.rules === RULES;
  const best = (current && typeof raw.best === 'object' && raw.best !== null ? raw.best : {}) as Record<string, unknown>;
  const tuning = sanitiseTuning(raw.tuning);
  if (!current) {
    // Keep camera and control settings, but take the new game's speeds.
    const fresh = defaultTuning();
    for (const f of TUNING_FIELDS) if (f.group === 'Speed') tuning[f.key] = fresh[f.key];
  }
  return {
    rules: RULES,
    best: { combo: metres(best.combo), flick: metres(best.flick), drag: metres(best.drag) },
    mode: current && (raw.mode === 'drag' || raw.mode === 'flick') ? raw.mode : 'combo',
    tuning,
    showFps: raw.showFps !== false,
    showAim: raw.showAim !== false,
    sounds: raw.sounds !== false,
    // Off until asked for, as many people play with an audiobook on.
    music: raw.music === true,
    taught: raw.taught === true,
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
