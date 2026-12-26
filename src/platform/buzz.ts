// Small taps in the hand. Phones that can vibrate are asked to. An iPhone's
// browser can't, but iOS 17.4 to 26.4 taps once when a switch is flipped, so a
// hidden switch does the job there. Anywhere else this quietly does nothing.
// In a real app this file is the only one that has to change.

export type Buzz = 'hurt' | 'last' | 'card' | 'drum' | 'arrive' | 'win';
/** When each tap lands, in milliseconds. Close together feels heavy. */
export const TAPS: Record<Buzz, readonly number[]> = {
  hurt: [0, 45, 90, 135, 200], last: [0, 45, 90, 135, 180, 420, 465, 700, 745], card: [0, 110], drum: [0, 50], arrive: [0, 40, 80, 120, 160, 200, 240], win: [0, 90, 180, 360],
};
/** On and off times, as navigator.vibrate wants them. */
export const pulses = (taps: readonly number[], long = 24): number[] => taps.flatMap((t, i) => (i + 1 < taps.length ? [long, Math.max(1, taps[i + 1]! - t - long)] : [long]));

export class Buzzer {
  private label: HTMLLabelElement | null = null;
  private waiting: ReturnType<typeof setTimeout>[] = [];
  constructor(private readonly on: () => boolean = () => true) {
    if (typeof navigator.vibrate === 'function' || !('switch' in HTMLInputElement.prototype)) return;
    const label = document.createElement('label'), input = document.createElement('input');
    input.type = 'checkbox';
    input.setAttribute('switch', '');
    input.tabIndex = -1;
    label.setAttribute('aria-hidden', 'true');
    label.style.cssText = 'position:fixed;left:-99px;top:0;width:1px;height:1px;overflow:hidden;pointer-events:none';
    label.append(input);
    document.body.append(label);
    this.label = label;
  }
  /** A new buzz replaces the last, so they never pile up into a drone. */
  play(kind: Buzz): void {
    if (!this.on()) return;
    if (typeof navigator.vibrate === 'function') return void navigator.vibrate(pulses(TAPS[kind]));
    if (!this.label) return;
    this.waiting.forEach(clearTimeout);
    this.waiting = TAPS[kind].map((t) => setTimeout(() => this.label?.click(), t));
  }
}
