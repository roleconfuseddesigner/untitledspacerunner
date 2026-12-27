// How the test went, kept on this phone and nowhere else. It is only ever sent
// if its owner copies it and pastes it somewhere.

/** Away this long, and coming back counts as a new sitting. */
const AWAY = 20 * 60_000;
export interface Sitting { /** Hours since the last one ended. */ after: number; minutes: number; trips: number }
export interface Diary { last: number; sittings: Sitting[]; trips: number[]; crashes: number; quits: number; /** Trips on a route a pilot already flies. */ anyway: number; bought: string[]; /** Landings with two or more things you could pay for. */ torn: number }

export const newDiary = (): Diary => ({ last: 0, sittings: [], trips: [0, 0, 0], crashes: 0, quits: 0, anyway: 0, bought: [], torn: 0 });
export function readDiary(text: string | null): Diary {
  try {
    const v = JSON.parse(text ?? '') as Diary, d = newDiary();
    if (Array.isArray(v.sittings) && Array.isArray(v.trips) && Array.isArray(v.bought)) return { ...d, ...v };
  } catch { /* Nothing written yet. */ }
  return newDiary();
}
/** Somebody is here. Call it now and then while they are. */
export function here(d: Diary, now: number): void {
  const gap = now - d.last, at = d.sittings.at(-1);
  if (!at || gap > AWAY || gap < 0) d.sittings.push({ after: at && gap > 0 ? Math.round(gap / 360_000) / 10 : 0, minutes: 0, trips: 0 });
  // A phone in a pocket is not play.
  else if (gap < 30_000) at.minutes += gap / 60_000;
  d.last = now;
}
const some = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;
export function tell(d: Diary, coins: number, lit: boolean): string {
  const all = d.trips.reduce((n, t) => n + t, 0);
  return [
    `Harbour test. ${some(all, 'trip')}, ${some(d.crashes, 'crash', 'crashes')}, ${d.quits} turned back early. ${lit ? 'Tower lit.' : `${coins} coins held.`}`,
    ...d.sittings.map((s, i) => `Sitting ${i + 1}: ${Math.round(s.minutes)} min, ${some(s.trips, 'trip')}${i ? `, after ${s.after} h away` : ''}`),
    `Trips by route: ${d.trips.join(', ')}. Flown although a pilot already does: ${d.anyway}`,
    `Landed with a real choice: ${some(d.torn, 'time')}`,
    `Bought, in order: ${d.bought.join(', ') || 'nothing yet'}`,
  ].join('\n');
}
