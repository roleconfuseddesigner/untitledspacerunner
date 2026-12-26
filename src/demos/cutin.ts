import { artOf, hex } from './cardface';

// A cut-in: the picture slams across the screen with its name, the way mecha
// anime calls an attack. Kept for the few moments that deserve it.

export interface Shot { text: string; small?: string; art: string[]; colour: number; quick?: boolean }
let going: ReturnType<typeof setTimeout> | undefined;
/** `quick` ones stay high and thin, because you are still flying. */
export const CUT_MS = { full: 1000, quick: 620 } as const;

export function cutIn(root: HTMLElement, s: Shot): void {
  clearTimeout(going);
  const long = s.quick ? CUT_MS.quick : CUT_MS.full;
  root.className = s.quick ? 'quick' : '';
  root.style.setProperty('--c', hex(s.colour));
  root.style.setProperty('--long', `${long}ms`);
  // Letters shrink to fit, so a long name is as wide as a short one.
  root.innerHTML = `<div class="band"><i></i><span class="${s.art.length > 1 ? 'both' : ''}">${s.art.map((a) => `<img src="${artOf(a)}" alt="">`).join('')}</span></div><strong style="--n:${Math.max(6, s.text.length)}">${s.text}</strong>${s.small ? `<em>${s.small}</em>` : ''}`;
  root.hidden = false;
  going = setTimeout(() => endCut(root), long);
}
export function endCut(root: HTMLElement): void {
  clearTimeout(going);
  root.hidden = true;
  root.replaceChildren();
}
