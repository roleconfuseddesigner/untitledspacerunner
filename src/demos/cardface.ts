import { drawing } from './icons';
import type { Option } from './flight';

// Cards as things you could hold: a painted picture on old paper, a crest for the
// level and a ribbon for the kind. The pictures are painted by scripts/make-cards.mjs.

const FILES = import.meta.glob<string>('./art/*.webp', { eager: true, query: '?url', import: 'default' });
/** Where a picture lives. */
export const artOf = (name: string): string => FILES[`./art/${name}.webp`] ?? '';
export const hex = (n: number): string => `#${n.toString(16).padStart(6, '0')}`;

/** Loads every picture early, so no card ever turns up blank. */
const kept: HTMLImageElement[] = [];
export function warm(): void {
  for (const src of Object.values(FILES)) {
    const i = new Image();
    i.src = src;
    void i.decode().catch(() => { /* It still loads when it is needed. */ });
    kept.push(i);
  }
}

export interface Face { name: string; text: string; colour: number; art: string[]; crest: string; ribbon: string; pair?: string; gold?: boolean; rare?: boolean }
/** `attrs` goes on the button. `turn` is how it lies on the table, in degrees. */
export function sheet(f: Face, attrs: string, turn: number, i: number): string {
  return `<div class="slot${f.gold ? ' gold' : ''}" style="--c:${hex(f.colour)};--turn:${turn}deg;--i:${i}"><button type="button" class="card p${(i % 3) + 1}${f.rare ? ' rare' : ''}" ${attrs}><span class="art${f.art.length > 1 ? ' both' : ''}">${f.art.map((a) => `<img src="${artOf(a)}" alt="" draggable="false">`).join('')}</span><b class="crest">${f.crest}</b><strong>${f.name}</strong><span class="says">${f.text}</span>${f.pair ?? ''}<small>${f.ribbon}</small></button></div>`;
}
/** A hand lies in a loose fan. */
export const lean = (i: number, n: number): number => (n === 3 ? [-3, 0, 3][i]! : i % 2 ? 1.4 : -1.4);

export function pickCard(o: Option, i: number, n: number): string {
  const merge = o.sort === 'Fuse', icon = o.icon ?? '';
  const crest = o.sort === 'Evolve' ? '★' : o.tag ? o.tag : drawing(merge ? 'merge' : icon);
  return sheet({
    name: o.name, text: o.text, colour: o.colour, gold: o.gold, rare: merge || o.sort === 'Evolve', ribbon: o.sort ?? '', crest,
    art: merge ? [icon, o.pair!.id] : [o.gold ? `${icon}-gold` : icon],
    pair: o.pair && !merge ? `<u class="${o.pair.has ? 'has' : ''}">${drawing(icon)}+${drawing(o.pair.id)}</u>` : '',
  }, `data-pick="${i}"`, lean(i, n), i);
}
