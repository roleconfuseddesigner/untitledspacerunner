import type { Rng } from '../sim/rng';

// A quiet bed that writes itself, one small step at a time. Everything stays in
// D minor, the same key as the game's chimes, so nothing ever clashes.

export type Layer = 'pad' | 'keys' | 'bass' | 'arp' | 'beat';

export interface MusicNote {
  layer: Layer;
  /** MIDI note number. 69 is the A above middle C. */
  midi: number;
  /** Length in steps. */
  steps: number;
  gain: number;
}

export const STEP_LENGTH = 60 / 66 / 2;
export const STEPS_PER_CHORD = 16;

/** Root first. Dm9, B flat major 7, F major 9, C 6/9. */
const CHORDS = [
  [50, 57, 60, 64, 65],
  [46, 53, 57, 62, 65],
  [41, 57, 60, 64, 67],
  [48, 55, 62, 64, 69],
] as const;

/** D minor pentatonic, the notes that suit every chord above. */
const TUNE = [62, 65, 67, 69, 72, 74, 77] as const;

/** How loud each layer is. Calm is only the pad and a few stray notes. */
export function layers(danger: number): Record<Layer, number> {
  const above = (from: number): number => Math.max(0, Math.min(1, (danger - from) / 0.25));
  return { pad: 1, keys: 1, bass: above(0.15), arp: above(0.4), beat: above(0.6) };
}

/** The notes that begin on this step. */
export function writeStep(step: number, danger: number, rng: Rng): MusicNote[] {
  const chord = CHORDS[Math.floor(step / STEPS_PER_CHORD) % CHORDS.length]!;
  const at = step % STEPS_PER_CHORD;
  const level = layers(danger);
  const notes: MusicNote[] = [];
  if (at === 0) for (const midi of chord.slice(1)) notes.push({ layer: 'pad', midi, steps: STEPS_PER_CHORD, gain: 1 });
  if (at % 2 === 0 && rng.next() < 0.16 + danger * 0.12) {
    notes.push({ layer: 'keys', midi: rng.pick(TUNE), steps: 4, gain: rng.range(0.6, 1) });
  }
  if (level.bass > 0 && (at % 8 === 0 || at % 8 === 3)) notes.push({ layer: 'bass', midi: chord[0], steps: 3, gain: level.bass });
  if (level.arp > 0) notes.push({ layer: 'arp', midi: chord[1 + (at % 4)]! + 12, steps: 1, gain: level.arp * (at % 4 === 0 ? 1 : 0.7) });
  if (level.beat > 0 && at % 4 === 0) notes.push({ layer: 'beat', midi: 38, steps: 1, gain: level.beat });
  return notes;
}
