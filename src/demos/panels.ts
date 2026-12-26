import { artOf, hex } from './cardface';
import { CHARMS, mergeName, mergeText, SECRETS, WEAPONS, type WeaponId } from './cards';
import { short, START } from './core';
import { affords, type Cost, costOf, FRAMES, PIECES, type PieceId, PLACES, setOf, SETS, type SetId, strikesFor, VOWS, wholeSet } from './frames';
import { drawing } from './icons';
import { person, type PersonId, type Work } from './people';
import { framesOpen, GUNS_ADD, gunsCost, type Home, plans, rankOf, TOWN } from './town';

// What you read at home. It is all paper, laid over the bottom of the glass, so
// the city stays in view behind it. These only write; main.ts listens.

export type Frame = Exclude<SetId, 'courier'>;
const n = (v: number): string => (v >= 1000 ? short(v) : String(Math.floor(v)));
const coin = (kind: 'light' | 'ore' | 'core', v: string, low = false): string => `<i class="${low ? 'low' : ''}">${drawing(kind)}${v}</i>`;
export const purse = (h: Cost): string => coin('light', n(h.light)) + coin('ore', n(h.ore)) + coin('core', n(h.cores));
const price = (h: Cost, c: Cost): string => (c.light ? coin('light', n(c.light), h.light < c.light) : '') + (c.ore ? coin('ore', n(c.ore), h.ore < c.ore) : '') + (c.cores ? coin('core', n(c.cores), h.cores < c.cores) : '');

const JOBS: Record<Exclude<Work, null>, string> = { forge: 'Forge', build: 'Build', records: 'Records', vows: 'Vows' };
/** Is there something you could do with this person right now? */
export function useful(home: Home, id: PersonId): boolean {
  const { work } = person(id);
  if (work === 'build') return home.light >= (plans(home, 1)[0]?.cost ?? Infinity);
  if (work !== 'forge') return false;
  return PIECES.some((p) => !home.owned.includes(p) && framesOpen(home).includes(setOf(p) as Frame) && affords(home, costOf(p)));
}
/** Someone speaks. `more` while they have not finished. */
export function talk(id: PersonId, line: string, more: boolean): string {
  const p = person(id);
  return `<div class="talk" data-next><h3>${p.name}<small>${p.trade}</small></h3><p>${line}</p>${more ? '<b class="gem"></b>' : ''}</div>`
    + (more ? '' : `<nav>${p.work ? `<button type="button" class="paper" data-work="${p.work}">${JOBS[p.work]}</button>` : ''}<button type="button" class="plain" data-close>Leave</button></nav>`);
}

/** One set at a time, on your real ship, with what each piece does. */
export function forge(home: Home, set: Frame): string {
  const open = framesOpen(home), f = FRAMES[set], shut = !open.includes(set), whole = wholeSet(home.worn) === set, have = PLACES.filter((p) => home.owned.includes(`${set}-${p}`)).length;
  const tabs = SETS.map((s) => `<button type="button" data-set="${s}" class="${s === set ? 'on' : ''}" style="--c:${hex(FRAMES[s].colour)}">${open.includes(s) ? FRAMES[s].name : `${drawing('lock')}<span class="sr">${FRAMES[s].name}, locked</span>`}</button>`).join('');
  const rows = PLACES.map((place) => {
    const id: PieceId = `${set}-${place}`, own = home.owned.includes(id), on = home.worn[place] === set, cost = costOf(id), can = !shut && (own || affords(home, cost));
    return `<button type="button" class="row${on ? ' worn' : ''}" data-piece="${id}"${can ? '' : ' disabled'}>${drawing(place)}<span>${f.pieces[place]}</span><em>${on ? 'On' : own ? 'Wear' : price(home, cost)}</em></button>`;
  }).join('');
  const why = shut ? TOWN.find((b) => b.id === (set === 'halberd' ? 'smith' : 'observatory'))!.name : '';
  return `<div class="page" style="--c:${hex(f.colour)}"><div class="tabs">${tabs}</div><h3>${f.name}<small>${f.line}</small></h3>${rows}
    <p class="whole${whole ? ' on' : ''}"><b class="gem"></b>${shut ? `Needs the ${why}` : `${whole ? 'Full set' : `Full set ${have}/3`}. ${f.whole}`}</p>
    <button type="button" class="row" data-guns${home.light >= gunsCost(home) ? '' : ' disabled'}>${drawing('guns')}<span>Better guns: start at ${START + (home.guns + 1) * GUNS_ADD}</span><em>${coin('light', n(gunsCost(home)), home.light < gunsCost(home))}</em></button></div>
    <nav><button type="button" class="plain" data-close>Leave</button></nav>`;
}
/** What Brask would put up next. */
export function works(home: Home): string {
  const next = plans(home, 1)[0];
  if (!next) return `<div class="talk"><h3>${rankOf(home.built.length).name}</h3><p>Every stone is back where it was.</p></div><nav><button type="button" class="plain" data-close>Leave</button></nav>`;
  const can = home.light >= next.cost;
  return `<div class="page site" style="--c:${hex(next.colour)}"><img src="${artOf(`town-${next.id}`)}" alt=""><div><h3>${next.name}</h3><p>${next.text}</p></div></div>
    <nav><button type="button" class="paper" data-build="${next.id}"${can ? '' : ' disabled'}>Build${coin('light', can ? n(next.cost) : `${n(home.light)} of ${n(next.cost)}`)}</button><button type="button" class="plain" data-close>Leave</button></nav>`;
}
/** Everything you have found out, and gaps for what you have not. `shown` is the one you are reading. */
export function records(home: Home, shown: string | null): string {
  const pair = (id: string): WeaponId[] => id.split('+') as WeaponId[];
  const cells = SECRETS.map((id) => {
    const known = home.found.includes(id);
    return `<button type="button" data-secret="${id}" class="${known ? 'known' : ''}${id === shown ? ' on' : ''}"${known ? '' : ' disabled'}>${known ? pair(id).map((w) => drawing(w)).join('') : '?'}</button>`;
  }).join('');
  const it = shown ? pair(shown) : null, name = !it ? '' : it[1] ? mergeName(it[0]!, it[1]) : WEAPONS[it[0]!].gold, text = !it ? '' : it[1] ? mergeText(it[0]!, it[1]) : WEAPONS[it[0]!].goldText;
  return `<div class="page"><h3>Records<small>${home.found.length} of ${SECRETS.length} found</small></h3><div class="grid">${cells}</div><p class="whole on">${name ? `<b class="gem"></b><span><strong>${name}.</strong> ${text}</span>` : home.found.length ? 'Touch one to read it' : 'Evolve or fuse weapons to fill these in'}</p></div><nav><button type="button" class="plain" data-close>Leave</button></nav>`;
}
/** What you could swear to, and what you kept. */
export function vows(home: Home): string {
  const rows = VOWS.map((v) => {
    const kept = home.feats.includes(v.id), c = CHARMS[v.id];
    return `<div class="row${kept ? ' worn' : ''}" style="--c:${hex(c.colour)}">${drawing(v.id)}<span>${kept ? `<strong>${c.name}.</strong> ${c.text}` : v.vow}</span><em>${kept ? 'Kept' : ''}</em></div>`;
  }).join('');
  const k = strikesFor(home.feats.length);
  return `<div class="page"><h3>Vows<small>Keep one in a single flight, and its card is yours</small></h3>${rows}${k ? `<p class="whole on"><b class="gem"></b>Strike out ${k} ${k === 1 ? 'card' : 'cards'} each flight</p>` : ''}</div><nav><button type="button" class="plain" data-close>Leave</button></nav>`;
}
/** What the flight brought home. */
export interface Back { line: string; best: boolean; light: number; ore: number; cores: number; kept: readonly (keyof typeof CHARMS)[] }
export const slip = (b: Back): string => `<p>${b.line}${b.best ? '<small>Your longest yet</small>' : ''}</p><div class="coins">${coin('light', `+${n(b.light)}`)}${b.ore ? coin('ore', `+${n(b.ore)}`) : ''}${b.cores ? coin('core', `+${n(b.cores)}`) : ''}</div>${b.kept.map((id) => `<p class="kept"><b class="gem"></b>Vow kept: ${CHARMS[id].name}</p>`).join('')}`;
