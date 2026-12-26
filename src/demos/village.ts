import { ARMOUR, FEATS, lacks, LIAR, MOLT, type PartId, PARTS, SET, strikesFor } from './base';
import { artOf, sheet } from './cardface';
import { CHARMS } from './cards';
import { drawing } from './icons';
import { type BuildingId, gunsCost, type Home, plans, TOWN } from './town';

// Home as a place you can look at: an island over the canyon, the buildings you
// have put up standing on it, and two people with something to say.

export type Who = 'molt' | 'liar' | 'works';
/** Where each building stands, as a share of the island's width. Later ones sit further forward. */
const PLOTS: Record<BuildingId, [x: number, y: number]> = { storm: [11, 0], lookout: [24, 1], bell: [38, -1], smith: [53, 0], observatory: [66, 1], wall: [78, 0], dock: [90, 1] };
const NAMES: Record<Who, string> = { molt: 'Molt', liar: 'The Liar', works: 'Build' };
const short = (n: number): string => (n >= 1000 ? `${(n / 1000).toFixed(n < 10000 ? 1 : 0).replace('.0', '')}k` : String(Math.floor(n)));

/** Someone here has something for you. */
export const waiting = (home: Home, who: Who): boolean => who === 'molt' ? ARMOUR.some((a) => !home.armour.includes(a.id) && !lacks(a, home))
  : who === 'works' ? home.light >= Math.min(gunsCost(home), plans(home, 1)[0]?.cost ?? Infinity) : false;

export function scene(home: Home, fresh?: BuildingId | null): string {
  const next = plans(home, 1)[0]?.id;
  const places = TOWN.map((b) => {
    const [x, y] = PLOTS[b.id], up = home.built.includes(b.id);
    return up || b.id === next ? `<img class="place${up ? '' : ' plot'}${b.id === fresh ? ' fresh' : ''}" src="${artOf(`place-${b.id}`)}" alt="" style="left:${x}%;--up:${y}%">` : '';
  }).join('');
  const who = (id: Who): string => `<button type="button" class="who ${id}" data-who="${id}" aria-label="${NAMES[id]}">${id === 'works' ? '' : `<img src="${artOf(id)}" alt="" draggable="false">`}<b>${NAMES[id]}${waiting(home, id) ? '<i>!</i>' : ''}</b></button>`;
  return `<div class="isle"><img src="${artOf('isle')}" alt="">${places}${who('molt')}${who('liar')}${who('works')}</div>`;
}

const chit = (icon: string, n: number | string, colour: number): string => `<i style="--c:#${colour.toString(16).padStart(6, '0')}">${drawing(icon)}${n}</i>`;
export const purse = (home: Home, gain = 0): string => `<p class="purse">${drawing('light')}${short(home.light)} light${gain ? `<b>+${short(gain)}</b>` : ''}</p>`;
/** What a run brought back, besides light. */
export const spoils = (loot: Record<PartId, number>, proved: readonly (keyof typeof CHARMS)[]): string => {
  const parts = (Object.keys(PARTS) as PartId[]).filter((p) => loot[p]).map((p) => chit(p, `+${loot[p]}`, PARTS[p].colour)), cards = proved.map((id) => chit(id, CHARMS[id].name, CHARMS[id].colour));
  return parts.length + cards.length ? `<div class="spoils">${parts.join('')}${cards.join('')}</div>` : '';
};

/** One visit: who you see, what they say, and what they have for you. */
export function visit(who: Who, home: Home, shelf: string, said: string): string {
  const face = who === 'works' ? '' : `<header><img src="${artOf(who)}" alt=""><blockquote>${said}</blockquote></header>`;
  if (who === 'works') return `<h2>Build</h2>${purse(home)}<div class="shelf">${shelf}</div>`;
  if (who === 'molt') {
    const cards = ARMOUR.map((a, i) => {
      const worn = home.armour.includes(a.id), can = !worn && !lacks(a, home);
      const cost = (Object.keys(a.needs) as PartId[]).map((p) => `${drawing(p)}${Math.min(home.parts[p], a.needs[p]!)}/${a.needs[p]}`).join(' ');
      return sheet({ name: a.name, text: a.text, colour: a.colour, art: [a.id], crest: drawing(worn ? a.id : 'light'), gold: worn, ribbon: worn ? 'Worn' : cost, pair: worn ? '' : `<u class="${home.light >= a.light ? 'has' : ''}">${drawing('light')}${a.light}</u>` }, `data-forge="${a.id}"${worn ? '' : can ? ' data-can' : ' disabled'}`, [-3.5, 0.4, 3.5][i]!, i);
    }).join('');
    return `${face}<h2>Molt</h2><div class="spoils">${(Object.keys(PARTS) as PartId[]).map((p) => chit(p, home.parts[p], PARTS[p].colour)).join('')}${chit('light', short(home.light), 0xe0a030)}</div><div class="shelf three">${cards}</div><p class="note${home.armour.length === ARMOUR.length ? ' on' : ''}"><b>${SET.name}</b> ${home.armour.length}/${ARMOUR.length}. ${SET.text}</p>`;
  }
  const cards = FEATS.map((f, i) => {
    const c = CHARMS[f.id], done = home.feats.includes(f.id);
    return sheet({ name: c.name, text: done ? c.text : f.deed, colour: c.colour, art: [f.id], crest: done ? '★' : '?', gold: done, ribbon: done ? 'In the deck' : 'Prove it' }, `data-tale="${f.id}"`, i % 2 ? 1.6 : -1.6, i);
  }).join('');
  const n = strikesFor(home.feats.length), next = [1, 3, 6].find((k) => k > home.feats.length);
  return `${face}<h2>The Liar</h2><div class="shelf six">${cards}</div><p class="note${n ? ' on' : ''}"><b>Strike out ${n} ${n === 1 ? 'card' : 'cards'} a run</b>${next ? `. Next at ${next} ${next === 1 ? 'tale' : 'tales'}` : ''}</p>`;
}
/** Something to say, never the same twice running. */
export const line = (who: Who, n: number): string => (who === 'molt' ? MOLT : LIAR)[n % 4]!;
export const tale = (id: string): string => FEATS.find((f) => f.id === id)?.tale ?? '';
