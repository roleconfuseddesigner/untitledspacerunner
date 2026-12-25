import { clamp } from './maths';

export type ControlMode = 'combo' | 'flick' | 'drag';

export interface Tuning {
  startSpeed: number;
  topSpeed: number;
  rampDistance: number;
  boostAmount: number;
  rowSeconds: number;
  cameraDistance: number;
  cameraLag: number;
  cameraRoll: number;
  fov: number;
  boostFov: number;
  flickDistance: number;
  flickMoveTime: number;
  dragSensitivity: number;
  dragSmoothing: number;
  comboFlickTime: number;
  comboFlickSpeed: number;
  dashFlickSpeed: number;
  dashDistance: number;
  dashTime: number;
  dashInvulnerable: number;
  dashCooldown: number;
}

export interface TuningField {
  key: keyof Tuning;
  group: 'Speed' | 'Camera' | 'Flick' | 'Slide' | 'Combo' | 'Dash';
  label: string;
  unit: string;
  min: number;
  max: number;
  step: number;
  value: number;
  /** Shapes the course, so it can only change between runs. */
  nextRun?: boolean;
}

export const TUNING_FIELDS: readonly TuningField[] = [
  { key: 'startSpeed', group: 'Speed', label: 'Starting speed', unit: 'm/s', min: 20, max: 110, step: 1, value: 78, nextRun: true },
  { key: 'topSpeed', group: 'Speed', label: 'Top speed', unit: 'm/s', min: 40, max: 160, step: 1, value: 125, nextRun: true },
  { key: 'rampDistance', group: 'Speed', label: 'Distance to speed up', unit: 'm', min: 500, max: 15000, step: 100, value: 9000, nextRun: true },
  { key: 'boostAmount', group: 'Speed', label: 'Boost strength', unit: 'x', min: 1, max: 1.8, step: 0.05, value: 1.35, nextRun: true },
  { key: 'rowSeconds', group: 'Speed', label: 'Tightest obstacle gap', unit: 's', min: 0.95, max: 2, step: 0.05, value: 1.1, nextRun: true },
  { key: 'cameraDistance', group: 'Camera', label: 'Distance behind ship', unit: 'm', min: 7, max: 18, step: 0.5, value: 11 },
  { key: 'cameraLag', group: 'Camera', label: 'Lag', unit: 's', min: 0, max: 0.5, step: 0.01, value: 0.14 },
  { key: 'cameraRoll', group: 'Camera', label: 'Lean into turns', unit: 'x', min: 0, max: 1.5, step: 0.05, value: 0.8 },
  { key: 'fov', group: 'Camera', label: 'Field of view', unit: '°', min: 50, max: 90, step: 1, value: 68 },
  { key: 'boostFov', group: 'Camera', label: 'Extra view when boosting', unit: '°', min: 0, max: 30, step: 1, value: 16 },
  { key: 'flickDistance', group: 'Flick', label: 'Flick length needed', unit: 'px', min: 10, max: 70, step: 1, value: 24 },
  { key: 'flickMoveTime', group: 'Flick', label: 'Time to change position', unit: 's', min: 0.06, max: 0.3, step: 0.01, value: 0.16 },
  { key: 'dragSensitivity', group: 'Slide', label: 'Steering sensitivity', unit: 'm/px', min: 0.015, max: 0.12, step: 0.005, value: 0.045 },
  { key: 'dragSmoothing', group: 'Slide', label: 'Steering smoothness', unit: 's', min: 0, max: 0.2, step: 0.01, value: 0.05 },
  { key: 'comboFlickTime', group: 'Combo', label: 'Longest touch that counts as a flick', unit: 's', min: 0.1, max: 0.4, step: 0.01, value: 0.22 },
  { key: 'comboFlickSpeed', group: 'Combo', label: 'Flick speed needed after a slide', unit: 'px/s', min: 200, max: 1500, step: 25, value: 600 },
  { key: 'dashFlickSpeed', group: 'Dash', label: 'Flick speed needed', unit: 'px/s', min: 200, max: 1500, step: 25, value: 550 },
  { key: 'dashDistance', group: 'Dash', label: 'Distance', unit: 'm', min: 2, max: 9, step: 0.2, value: 6 },
  { key: 'dashTime', group: 'Dash', label: 'Duration', unit: 's', min: 0.08, max: 0.4, step: 0.01, value: 0.18 },
  { key: 'dashInvulnerable', group: 'Dash', label: 'Invulnerable for', unit: 's', min: 0, max: 0.8, step: 0.02, value: 0.3 },
  { key: 'dashCooldown', group: 'Dash', label: 'Wait between dashes', unit: 's', min: 0, max: 2, step: 0.05, value: 0.7 },
];

export const defaultTuning = (): Tuning =>
  Object.fromEntries(TUNING_FIELDS.map((f) => [f.key, f.value])) as unknown as Tuning;

/** Turn anything (old saves, damaged saves) into safe settings. */
export function sanitiseTuning(raw: unknown): Tuning {
  const out = defaultTuning();
  if (typeof raw === 'object' && raw !== null) {
    for (const f of TUNING_FIELDS) {
      const v = (raw as Record<string, unknown>)[f.key];
      if (typeof v === 'number' && Number.isFinite(v)) out[f.key] = clamp(v, f.min, f.max);
    }
  }
  out.topSpeed = Math.max(out.topSpeed, out.startSpeed);
  return out;
}
