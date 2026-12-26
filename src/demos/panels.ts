import { artOf, hex } from './cardface';
import { CHARMS, mergeName, mergeText, SECRETS, WEAPONS, type WeaponId } from './cards';
import { LANDS, short } from './core';
import { FOLK, folk, type FolkId } from './folk';
import { FRAMES, type PieceId, PLACES, setOf, slotOf, type Slot, strikesFor, VOWS, wholeSet } from './frames';
import { type Back, bench, FLAMES, fits, following, type Home, lives, rumours, skies, SKIES, worlds } from './home';
import { drawing } from './icons';

// What you read and touch at home. The picture of the city is the menu; these
// are the few things laid over it. They only write; main.ts listens.

export type Place = 'workshop' | 'observatory' | 'tower';
export const NAMES: Record<Place, string> = { workshop: 'Workshop', observatory: 'Observatory', tower: 'Tower' };
const n = (v: number): string => (v >= 1000 ? short(v) : String(Math.floor(v)));
const SLOT_NAMES: Record<Slot, string> = { hull: 'hull', wings: 'wings', engine: 'engine' };
const pieceName = (id: PieceId): string => `${FRAMES[setOf(id) as keyof typeof FRAMES].name} ${SLOT_NAMES[slotOf(id)]}`;
const pieceText = (id: PieceId): string => FRAMES[setOf(id) as keyof typeof FRAMES].pieces[slotOf(id)];

/** Rivets, a slot and a handle: the thing you pull to leave. */
export const LEVER = `<svg viewBox="0 0 132 216" aria-hidden="true">
  <path class="base" d="M14 40 26 18h80l12 22v150l-12 16H26l-12-16z"/><path class="lit" d="M14 40 26 18h80l12 22-10 4-8-16H32l-8 16z"/><path class="rim" d="M14 40 26 18h80l12 22v150l-12 16H26l-12-16z"/>
  <path class="well" d="M46 34h40v124H46z"/><path class="rail" d="M53 40v112M79 40v112"/>
  <g class="bolts"><circle cx="30" cy="48" r="4"/><circle cx="102" cy="48" r="4"/><circle cx="30" cy="148" r="4"/><circle cx="102" cy="148" r="4"/></g>
  <path class="plate" d="M24 166h84v32H24z"/>
  <g class="arm"><path class="stem" d="M58 44h16v26H58z"/><path class="grip" d="M22 8 32 0h68l10 8v32l-10 10H32l-10-10z"/><path class="shine" d="M28 10 35 5h62l6 5z"/><path class="chev" d="m52 14 14 10 14-10M52 27l14 10 14-10"/></g>
</svg><b>Launch</b>`;

/** Names over the places that are awake. A gold gem says there is something to do. */
export function plates(h: Home, open: { workshop: boolean; observatory: boolean; tower: boolean }): string {
  const use: Record<Place, boolean> = { workshop: bench(h).length > 0, observatory: !h.rumour && rumours(h).length > 0, tower: false };
  return (['workshop', 'observatory', 'tower'] as const).filter((p) => open[p]).map((p) => `<button type="button" data-place="${p}" class="${use[p] ? 'use' : ''}"><i class="gem"></i><span>${NAMES[p]}</span></button>`).join('');
}
/** The slot beside the lever: what you follow, or a gap for it. */
export function slot(h: Home): string {
  if (!lives(h, 'odile')) return '';
  const r = following(h);
  return `<button type="button" data-place="observatory" class="${r ? 'full' : ''}" aria-label="${r ? `Following: ${r.title}` : 'Choose a rumour'}">${r ? `<img src="${artOf(`rumour-${r.kind}`)}" alt="">` : '<em>No rumour</em>'}</button>`;
}
/** Where the lever takes you. */
export const bound = (h: Home): string => (following(h)?.title ?? LANDS[worlds(h).includes(h.origin) ? h.origin : 0]!.name);

/** Someone new, or someone you asked: who they are, and what they brought. */
export function card(id: FolkId, fresh: boolean): string {
  const f = folk(id);
  return `<button type="button" class="note" data-next>${fresh ? `<small>${f.name} is home</small>` : ''}<h3>${f.name}<small>${f.trade}</small></h3><p>${f.line}</p><p class="toy"><b class="gem"></b><span>${f.toy}</span></p></button>`;
}

const back = '<button type="button" class="round" data-close aria-label="Back"><svg viewBox="0 0 24 24"><path d="M19 12H5M11 5l-7 7 7 7"/></svg></button>';
/** Two parts on the bench and your ship above them. With nothing to choose, what you wear. */
export function workshop(h: Home, look: PieceId | null): string {
  const two = bench(h), on = look && two.includes(look) ? look : two[0];
  if (on) return `${back}<div class="benchtop"><p class="lead">A titan’s core makes one part. Which?</p>
    <div class="pair">${two.map((id) => `<button type="button" data-part="${id}" class="tag${id === on ? ' on' : ''}" aria-pressed="${id === on}" style="--c:${hex(FRAMES[setOf(id) as keyof typeof FRAMES].colour)}">${drawing(slotOf(id))}<strong>${pieceName(id)}</strong><span>${pieceText(id)}</span></button>`).join('')}</div>
    <button type="button" class="push" data-fit="${on}"><b>Fit</b></button></div>`;
  const whole = wholeSet(h.worn);
  const rows = PLACES.map((p) => {
    const all = fits(h, p), set = h.worn[p], f = set === 'courier' ? null : FRAMES[set];
    return `<button type="button" class="row" data-swap="${p}"${all.length > 1 ? '' : ' disabled'} style="--c:${hex(f?.colour ?? 0xa5533a)}">${drawing(p)}<span><strong>${f ? `${f.name} ${SLOT_NAMES[p]}` : `Your old ${SLOT_NAMES[p]}`}</strong>${f ? f.pieces[p] : 'Nothing special'}</span>${all.length > 1 ? `<em>${all.indexOf(set) + 1} of ${all.length}</em>` : ''}</button>`;
  }).join('');
  const flames = lives(h, 'lio') ? `<div class="flames" role="group" aria-label="Flame colour">${FLAMES.map((c, i) => `<button type="button" data-flame="${i}" class="${i === h.flame ? 'on' : ''}" aria-label="Flame ${i + 1}" style="--c:${c ? hex(c) : '#ff7a3c'}"></button>`).join('')}</div>` : '';
  return `${back}<div class="page">${rows}${whole ? `<p class="whole on"><b class="gem"></b>All ${FRAMES[whole].name}. ${FRAMES[whole].whole}</p>` : h.owned.length ? '' : '<p class="whole"><b class="gem"></b>Bring a titan’s core home to make a part</p>'}${flames}</div>`;
}
/** Up to three pictures. The one you follow goes in the slot. */
export function observatory(h: Home): string {
  const all = rumours(h);
  const cards = all.map((r, i) => `<button type="button" class="rumour${r.id === h.rumour ? ' on' : ''}" data-rumour="${r.id}" aria-pressed="${r.id === h.rumour}" style="--i:${i}"><img src="${artOf(`rumour-${r.kind}`)}" alt=""><span><strong>${r.title}</strong><small>${LANDS[r.land]!.name}</small>${r.line}<b>${r.reward}</b></span></button>`).join('');
  return `${back}<div class="wall">${cards || '<p class="lead">Quiet tonight. Nothing left to chase.</p>'}</div><nav><button type="button" class="plain" data-place="records">Records</button></nav>`;
}
/** Harder skies and a different start. Choices, not power. */
export function tower(h: Home): string {
  const top = skies(h), pick = (key: string, i: number, on: boolean, name: string, text: string, shut = false): string => `<button type="button" class="row${on ? ' worn' : ''}" ${key}="${i}" aria-pressed="${on}"${shut ? ' disabled' : ''}><span><strong>${name}</strong>${text}</span><em>${on ? 'Now' : ''}</em></button>`;
  return `${back}<div class="page"><h3>Set out by</h3>${SKIES.map((s, i) => pick('data-sky', i, h.sky === i, s.name, i > top ? 'Follow the late bell first' : s.text, i > top)).join('')}<h3>Start in</h3>${worlds(h).map((w) => pick('data-origin', w, h.origin === w, LANDS[w]!.name, '')).join('')}</div>`;
}

export type Leaf = 'people' | 'weapons' | 'vows';
/** What Odile keeps: who is home, what you have made, and vows once Aune is back. */
export function records(h: Home, leaf: Leaf, shown: string | null): string {
  const tabs = `<div class="tabs">${(['people', 'weapons', ...(lives(h, 'aune') ? ['vows'] : [])] as Leaf[]).map((t) => `<button type="button" data-leaf="${t}" class="${t === leaf ? 'on' : ''}">${t[0]!.toUpperCase()}${t.slice(1)}</button>`).join('')}</div>`;
  return `${back}<div class="page">${tabs}${leaf === 'people' ? people(h, shown) : leaf === 'vows' ? vows(h) : weapons(h, shown)}</div>`;
}
function people(h: Home, shown: string | null): string {
  const one = shown && h.freed.includes(shown as FolkId) ? folk(shown as FolkId) : null;
  return `<div class="names">${FOLK.map((f) => (lives(h, f.id) ? `<button type="button" data-show="${f.id}" class="${f.id === shown ? 'on' : ''}">${f.name}</button>` : '<i></i>')).join('')}</div><p class="whole on">${one ? `<b class="gem"></b><span><strong>${one.name}.</strong> ${one.toy}</span>` : `${h.freed.length} of ${FOLK.length} home`}</p>`;
}
function weapons(h: Home, shown: string | null): string {
  const pair = (id: string): WeaponId[] => id.split('+') as WeaponId[], it = shown && h.found.includes(shown) ? pair(shown) : null;
  const cells = SECRETS.map((id) => {
    const known = h.found.includes(id);
    return `<button type="button" data-show="${id}" class="${known ? 'known' : ''}${id === shown ? ' on' : ''}"${known ? '' : ' disabled'}>${known ? pair(id).map((w) => drawing(w)).join('') : '?'}</button>`;
  }).join('');
  const name = !it ? '' : it[1] ? mergeName(it[0]!, it[1]) : WEAPONS[it[0]!].gold, text = !it ? '' : it[1] ? mergeText(it[0]!, it[1]) : WEAPONS[it[0]!].goldText;
  return `<div class="grid">${cells}</div><p class="whole on">${name ? `<b class="gem"></b><span><strong>${name}.</strong> ${text}</span>` : h.found.length ? 'Touch one to read it' : 'Evolve or fuse weapons to fill these in'}</p>`;
}
function vows(h: Home): string {
  const k = strikesFor(h.feats.length);
  return VOWS.map((v) => {
    const kept = h.feats.includes(v.id), c = CHARMS[v.id];
    return `<div class="row${kept ? ' worn' : ''}" style="--c:${hex(c.colour)}">${drawing(v.id)}<span>${kept ? `<strong>${c.name}</strong>${c.text}` : v.vow}</span><em>${kept ? 'Kept' : ''}</em></div>`;
  }).join('') + (k > 1 && lives(h, 'dov') ? `<p class="whole on"><b class="gem"></b>Strike out ${k} cards each run</p>` : '');
}

/** What came of the run: a few words on a small slip. */
export function slip(b: Back): string {
  const extra = [
    ...b.bosses.map(() => 'Part of the city woke'), ...b.opened.map((l) => `The way to ${LANDS[l]!.name.replace(/^The /, 'the ')} is open`),
    ...(b.cores ? ['A titan’s core for the workshop'] : []), ...b.parts.map((p) => `Found: ${pieceName(p)}`), ...(b.missed ? ['The rumour didn’t show. It’s likelier next time'] : []),
  ];
  return `<p>${b.line}${b.best ? '<small>Your longest yet</small>' : ''}</p>${b.light > 0 ? `<div class="coins"><i>${drawing('light')}+${n(b.light)}</i></div>` : ''}${extra.slice(0, 3).map((t) => `<p class="kept">${t}</p>`).join('')}`;
}
