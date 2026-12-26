import '../style.css';
import './demos.css';
import './paper.css';
import { enableOffline } from '../platform/offline';
import { Buzzer } from '../platform/buzz';
import type { Cue } from '../platform/cues';
import { Sound } from '../platform/sound';
import { SaveStore } from '../platform/storage';
import { capture } from '../render/capture';
import { Post } from '../render/post';
import { createGraphics, onGraphicsLost, type Graphics } from '../render/renderer';
import { Thumb } from '../roam/thumb';
import { settle, TapGuard } from '../ui/levelup';
import { swell } from './portal';
import { BONUS_SLOTS, BONUSES, type BonusId, type CharmId, CHARMS, POWERS } from './cards';
import { Core, LANDS, PICKUPS, short, START, TURN } from './core';
import { DemoCues } from './cues';
import { STEP, TRAITS, type Flight } from './flight';
import { ARMOUR, type ArmourId, forge, type PartId } from './base';
import { line, purse, scene, spoils, tale, visit, type Who } from './village';
import { hex, pickCard, sheet, warm } from './cardface';
import { CUT_MS, cutIn, endCut } from './cutin';
import { drawing, skyline } from './icons';
import { Streak } from './streak';
import { Tail } from './tail';
import { betterGuns, build, GUNS_ADD, gunsCost, plans, readHome, type BuildingId } from './town';
import { View } from './view';
import { Wake } from './wake';
import { Wear } from './wear';

// The new core, and the four rough games it grew out of. One flight for all.

const DEMOS: { id: string; name: string; text: string; colour: string; make: () => Flight }[] = [
  { id: 'core', name: 'Play', text: 'Shoot it to make the number go up. Grab it before it’s gone.', colour: '#ffffff', make: () => Object.assign(new Core(), { wild: painted }) },
  { id: 'tail', name: 'The Long Tail', text: 'Free ships. They follow you in a line and fight.', colour: '#ff9a7a', make: () => new Tail() },
  { id: 'wear', name: 'Kill It, Wear It', text: 'Shoot weapons off enemies and bolt them on.', colour: '#ffc25e', make: () => new Wear() },
  { id: 'streak', name: 'Hot Streak', text: 'Fly close to danger, build a streak, cash it in.', colour: '#6ff0ff', make: () => new Streak() },
  { id: 'wake', name: 'Wake the World', text: 'Touch runes. The world wakes and fights for you.', colour: '#a8f0b0', make: () => new Wake() },
];
const KEPT = 'untitled-flight:demos:awake';
/** Metres for each pixel of slide: the middle setting from free flight. */
const SLIDE = 0.135;
const DOUBLE_MS = 330;

const $ = (id: string): HTMLElement => document.getElementById(id)!;
const params = new URLSearchParams(location.search);
/** The painted look, on its own link until it is good enough to be the only one. */
const painted = params.has('canyon');
const store = new SaveStore(() => window.localStorage);
const sound = new Sound(store.data);
const cues = new DemoCues();
const guard = new TapGuard();
const buzz = new Buzzer();
/** Seconds the world still stands still. */
let hold = 0;
/** Sounds the screens make, played with the next frame. */
const extra: Cue[] = [];
const app = $('app');
app.classList.toggle('painted', painted);
warm();

let graphics: Graphics | null = null, post: Post | null = null, view: View | null = null, game: Flight | null = null;
/** One for each demo. They are heavy, so each is made once and kept. */
const views: View[] = [];
let current = -1, touched = false, sinceChoice = Infinity, tapAt = -Infinity, hintAt = 0, sayLeft = 0;
const held = new Set<string>();
const said = new Map<HTMLElement, string>();
const html = (el: HTMLElement, text: string): void => {
  if (said.get(el) === text) return;
  said.set(el, text);
  el.innerHTML = text;
};

const loadKept = (): number[] => {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(KEPT) ?? '[]');
    return Array.isArray(v) ? v.filter((n): n is number => Number.isInteger(n)) : [];
  } catch { return []; }
};
/** The town you fly out of, and the light you have brought it. */
const HOME = 'untitled-flight:core:home';
let kept: string | null = null;
try { kept = localStorage.getItem(HOME); } catch { /* Private browsing. */ }
const home = readHome(kept);
let brought = 0, settled = 0, bestLine = '';
const saveHome = (): void => { try { localStorage.setItem(HOME, JSON.stringify(home)); } catch { /* Private browsing. It still works for this visit. */ } };
/** Light you saved by turning off is safe at once, even if the app closes. */
/** Built since the last run. You see it rise as you fly out. */
let fresh: BuildingId | null = null;
const bank = (amount: number): void => {
  if (amount <= settled) return;
  home.light += amount - settled;
  settled = amount;
  saveHome();
};
/** Broken parts and tales made true are yours the moment they happen. */
let had: Record<PartId, number> = { claw: 0, horn: 0, heart: 0 };
const keep = (g: Core): void => {
  let more = false;
  for (const p of Object.keys(had) as PartId[]) if (g.loot[p] > had[p]) {
    home.parts[p] += g.loot[p] - had[p];
    more = true;
  }
  for (const id of g.proved) if (!home.feats.includes(id)) {
    home.feats.push(id);
    more = true;
  }
  for (const what of g.found) if (!home.found.includes(what)) {
    home.found.push(what);
    more = true;
  }
  if (!more) return;
  had = { ...g.loot };
  saveHome();
};
const comeHome = (g: Core): void => {
  keep(g);
  bank(g.haul);
  brought = g.haul;
  bestLine = g.time > home.best ? (home.best ? ' Your longest yet.' : '') : g.homeward ? '' : ` Your longest: ${clock(home.best)}.`;
  home.best = Math.max(home.best, g.time);
  saveHome();
};
const saveKept = (g: Wake): void => { try { localStorage.setItem(KEPT, JSON.stringify(g.kept)); } catch { /* Private browsing. It still works for this visit. */ } };

// ---- Screens ----

const choice = (d: (typeof DEMOS)[number], i: number): string => `<button type="button" data-demo="${i}" style="--c:${d.colour}"><strong>${d.name}</strong></button>`;
$('list').innerHTML = choice(DEMOS[0]!, 0);
if (painted) {
  document.querySelector('#menu h1')!.textContent = 'The red canyon';
  $('look').textContent = 'Back to plain shapes';
  $('look').setAttribute('href', './');
}
$('demos').innerHTML = DEMOS.slice(1).map((d, i) => choice(d, i + 1)).join('');

/** The town: what stands, what light you have, and two things to spend it on: one for the town, one for the ship. */
function town(fresh?: BuildingId): void {
  const offer = (id: string, name: string, text: string, cost: number, colour: number, i: number): string => {
    const can = home.light >= cost;
    return sheet({ name, text, colour, art: [id === 'guns' ? 'guns' : `town-${id}`], crest: drawing(id === 'guns' ? 'guns' : 'light'), ribbon: `${drawing('light')}${can ? short(cost) : `${short(home.light)} / ${short(cost)}`}` }, `data-build="${id}"${can ? ' data-can' : ' disabled'}`, i ? 2 : -2, i);
  };
  const next = plans(home, 1).map((b) => offer(b.id, b.name, b.text, b.cost, b.colour, 0)).join('') + offer('guns', 'Better guns', `Start at ${START + (home.guns + 1) * GUNS_ADD} firepower`, gunsCost(home), 0xffb14a, 1);
  const g = game instanceof Core ? game : null;
  $('end').querySelector('.town')!.innerHTML = `${g ? spoils(g.loot, g.proved) : ''}<figure>${skyline(home.built, fresh)}</figure>${purse(home, brought)}<div class="shelf">${next}</div>`;
  $('home').innerHTML = purse(home) + scene(home, fresh);
  // Cards are dealt when you walk in. After that they stay put.
  $('visit').classList.toggle('settled', !$('visit').hidden);
  $('visit').hidden = !seeing || current >= 0;
  if (seeing) $('visit').firstElementChild!.innerHTML = visit(seeing, home, next, speech);
}
/** Whose door you are at, and what they last said. */
let puff = 0, seeing: Who | null = null, speech = '', visits = Math.floor(Math.random() * 4);

const clock = (t: number): string => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
/** Your ship in one glance: weapons in their places, two to a place once merged, then bonuses and your double tap. */
function kit(g: Core): string {
  const seen = new Set<string>(), cells: string[] = [];
  for (const w of g.weapons) {
    const other = g.partner(w.id);
    if (seen.has(w.id)) continue;
    const both = [w, ...(other ? [g.weapons.find((o) => o.id === other)!] : [])];
    both.forEach((o) => seen.add(o.id));
    cells.push(`<i class="${both.length > 1 ? 'two' : ''}" style="--c:${hex(both.length > 1 ? 0xffffff : g.tint(w.id))}">${both.map((o) => `<b style="--c:${hex(g.tint(o.id))}">${drawing(o.id)}${o.n}</b>`).join('')}</i>`);
  }
  while (cells.length < g.slots) cells.push('<i class="none"></i>');
  const small = g.bonuses.map((b) => `<i style="--c:${hex((b.id in CHARMS ? CHARMS[b.id as CharmId] : BONUSES[b.id as BonusId]).colour)}">${drawing(b.id)}${b.n}</i>`);
  while (small.length < BONUS_SLOTS) small.push('<i class="none"></i>');
  return `<div>${cells.join('')}</div><div class="small">${small.join('')}<i class="tap${g.special ? '' : ' none'}"${g.special ? ` style="--c:${hex(POWERS[g.special.id].colour)}"` : ''}>${g.special ? `${drawing(g.special.id)}${g.special.n}` : ''}</i></div>`;
}
function screens(): void {
  const p = game?.phase ?? 'ready';
  $('menu').hidden = current >= 0;
  $('play').classList.toggle('off', current < 0 || (game instanceof Core && (p === 'lost' || p === 'won')));
  $('play').parentElement!.classList.toggle('core', game instanceof Core);
  $('ask').hidden = p !== 'choosing';
  app.classList.toggle('choosing', p === 'choosing');
  $('end').hidden = current < 0 || !(p === 'won' || p === 'lost' || p === 'paused');
  $('end').querySelector<HTMLElement>('.town')!.hidden = !(game instanceof Core && (p === 'lost' || p === 'won'));
  $('swap').textContent = game instanceof Core ? 'Menu' : 'Pick another demo';
  town();
  $('mute').textContent = store.data.sounds ? 'Sound: on' : 'Sound: off';
  if (!game) return;
  if (p === 'paused' || p === 'won' || p === 'lost') {
    $('end').querySelector('h2')!.textContent = p === 'paused' ? 'Paused' : p === 'won' ? 'You made it' : 'Run over';
    $('end').querySelector('p')!.textContent = p === 'paused' ? (game instanceof Core ? `${clock(game.time)} flown. ${short(game.carried)} light on board.` : DEMOS[current]!.text) : `${game.ending()}.${game instanceof Core ? bestLine : ''}`;
    $('again').textContent = p === 'paused' ? 'Carry on' : 'Again';
  }
  for (const el of document.querySelectorAll<HTMLElement>('.kit')) html(el, game instanceof Core && (p === 'paused' || p === 'choosing') ? kit(game) : '');
  const c = game.choice;
  if (p !== 'choosing' || !c) return;
  const ask = $('ask');
  ask.className = c.options.every((o) => o.icon) ? `${c.style} hand n${c.options.length}` : c.style;
  ask.querySelector('h2')!.textContent = c.title;
  ask.querySelector('p')!.textContent = c.note;
  const card = (i: number): string => c.options[i]!.icon ? pickCard(c.options[i]!, i, c.options.length) : `<button type="button" data-pick="${i}" style="--c:${hex(c.options[i]!.colour)}"><strong>${c.options[i]!.name}</strong>${c.options[i]!.text ? `<span>${c.options[i]!.text}</span>` : ''}</button>`;
  ask.querySelector('div')!.innerHTML = c.style === 'line' && game instanceof Tail
    ? c.options.map((_, i) => card(i) + (game instanceof Tail && game.mates[i] ? `<div class="ship" style="--c:${hex(TRAITS[game.mates[i]!.trait].colour)}">${TRAITS[game.mates[i]!.trait].name}</div>` : '')).join('')
    : c.options.map((_, i) => card(i)).join('');
  if (c.options.every((o) => o.icon)) {
    extra.push({ kind: 'newCards', size: 1, pan: 0, step: 0, delay: 0 });
    buzz.play('card');
  }
  strikes();
  guard.open(performance.now());
}

function begin(i: number): void {
  if (!graphics || !post) return;
  if (i !== current) {
    current = i;
    game = DEMOS[i]!.make();
    if (game instanceof Wake) game.kept = loadKept();
    view = views[i] ??= new View(graphics.renderer, post, DEMOS[i]!.id, painted && DEMOS[i]!.id === 'core');
    fit();
  }
  if (game instanceof Core) {
    game.town = home.built;
    game.armour = [...home.armour];
    game.feats = [...home.feats];
    game.known = [...home.found];
    had = { claw: 0, horn: 0, heart: 0 };
    endCut($('cut'));
    game.fresh = fresh;
    fresh = null;
    game.headStart = home.guns * GUNS_ADD;
    settled = 0;
  }
  game!.start(params.has('seed') ? Number(params.get('seed')) >>> 0 : (Math.random() * 2 ** 32) >>> 0);
  view!.reset(game!);
  sinceChoice = Infinity;
  hintAt = sayLeft = 0;
  $('say').className = '';
  thumb.reset();
  screens();
  if (params.has('debug')) Object.assign(window, { __game: game, __view: view, __capture: () => capture(graphics!, () => view!.draw(game!, 0, false)) });
}
const menu = (): void => {
  if (game instanceof Core && game.phase === 'paused') comeHome(game);
  current = -1;
  game = null;
  view = null;
  seeing = null;
  endCut($('cut'));
  sound.rest();
  screens();
};
const pause = (): void => {
  if (game?.phase !== 'running') return;
  game.pause();
  thumb.reset();
  held.clear();
  sound.rest();
  screens();
};
/** The card you took lifts off the table while the rest fall away. Then you fly. */
const TAKE_MS = 210;
let taking = false, striking = false;
/** The strip under a hand that strikes a new card out of the deck. */
function strikes(): void {
  const g = game instanceof Core ? game : null, cards = [...$('ask').querySelectorAll('.slot')], can = cards.map((_, i) => !!g?.canStrike(i));
  if (!can.some(Boolean)) striking = false;
  $('strike').hidden = !can.some(Boolean);
  $('strike').innerHTML = striking ? 'Keep them all' : `${drawing('strike')}Strike one out<b>${g?.strikes ?? 0}</b>`;
  $('ask').classList.toggle('striking', striking);
  cards.forEach((el, i) => el.classList.toggle('safe', striking && !can[i]));
}
const pick = (i: number): void => {
  const g = game, cards = $('ask').querySelectorAll('.slot');
  if (taking || g?.phase !== 'choosing' || !g.choice?.options[i]) return;
  if (striking) {
    if (!(g instanceof Core) || !g.canStrike(i)) return;
    taking = true;
    cards[i]!.classList.add('torn');
    extra.push({ kind: 'smash', size: 1, pan: 0, step: 0, delay: 0 });
    buzz.play('drum');
    return void setTimeout(() => {
      taking = striking = false;
      if (game === g && g.strikeOut(i)) screens();
    }, 260);
  }
  const done = (): void => {
    taking = false;
    if (game !== g || g.phase !== 'choosing') return;
    const o = g.choice!.options[i]!;
    g.choose(i);
    sinceChoice = 0;
    thumb.reset();
    screens();
    // Gold and merges are the big moments of a run, so the world waits and watches.
    if (o.sort === 'Evolve' || o.sort === 'Fuse') {
      cutIn($('cut'), { text: o.name, small: o.gold ? 'Gold' : 'Merged', colour: o.gold ? 0xffa31a : 0xff3a7a, art: o.sort === 'Fuse' ? [o.icon!, o.pair!.id] : [`${o.icon}-gold`] });
      hold = (CUT_MS.full - 180) / 1000;
    }
  };
  if (!cards.length) return done();
  taking = true;
  cards.forEach((el, k) => el.classList.add(k === i ? 'taken' : 'left'));
  extra.push({ kind: 'flick', size: 1, pan: 0, step: 0, delay: 0 }, { kind: 'chosen', size: 1, pan: 0, step: 0, delay: 0.12 });
  setTimeout(done, TAKE_MS);
};

// ---- Touch and keys ----

const thumb = new Thumb((x, y) => game?.flick(x, -y), (at) => {
  if (game?.phase !== 'running') return;
  if (at - tapAt < DOUBLE_MS) {
    game.double();
    tapAt = -Infinity;
  } else tapAt = at;
}, (dx, dy, speed) => {
  const swing = 1 + Math.min(0.9, Math.max(0, speed - 420) / 1100);
  game?.drag(dx * SLIDE * swing, -dy * SLIDE * (0.5 + swing * 0.5));
});

const button = (e: Event): HTMLElement | null => (e.target as Element | null)?.closest?.('button, a') ?? null;
window.addEventListener('pointerdown', (e) => {
  touched = true;
  if (e.pointerType === 'mouse' && e.button !== 0) return;
  if (game?.phase === 'running') thumb.down(e.pointerId, e.clientX, e.clientY, e.timeStamp);
});
window.addEventListener('pointermove', (e) => thumb.move(e.pointerId, e.clientX, e.clientY, e.timeStamp));
window.addEventListener('pointerup', (e) => {
  thumb.up(e.pointerId, e.clientX, e.clientY, e.timeStamp);
  if (game?.phase === 'running') sound.wake();
});
window.addEventListener('touchend', () => { if (game?.phase === 'running') sound.wake(); });
window.addEventListener('pointercancel', () => {
  thumb.reset();
  guard.cancel();
});
const block = (e: Event): void => { if (e.cancelable) e.preventDefault(); };
document.addEventListener('touchmove', block, { passive: false });
document.addEventListener('touchstart', (e) => { if (!button(e)) block(e); }, { passive: false });
for (const type of ['gesturestart', 'gesturechange', 'dblclick', 'contextmenu', 'selectstart']) document.addEventListener(type, block, { passive: false });

/** Which button inside `root` a point is on. */
const which = (el: Element | null, key: 'pick' | 'demo'): number => Number(el?.closest<HTMLElement>(`[data-${key}]`)?.dataset[key] ?? -1);
$('ask').addEventListener('pointerdown', (e) => {
  const i = which(e.target as Element, 'pick');
  if (i >= 0) guard.down(e.pointerId, i, e.clientX, e.clientY, e.timeStamp);
});
$('ask').addEventListener('pointerup', (e) => {
  const i = guard.up(e.pointerId, which(document.elementFromPoint(e.clientX, e.clientY), 'pick'), e.clientX, e.clientY);
  if (i !== null) pick(i);
});
$('ask').addEventListener('click', (e) => { if (e.detail === 0) pick(which(e.target as Element, 'pick')); });
/** A run can end under a moving thumb, so ignore presses for a moment. */
let endedAt = -Infinity;
const pressed = (el: HTMLElement, act: (e: Event) => void): void => el.addEventListener('click', (e) => { if (performance.now() > endedAt + 450) act(e); });
pressed($('list'), (e) => {
  const i = which(e.target as Element, 'demo');
  if (i < 0) return;
  begin(i);
  sound.wake();
});
pressed($('again'), () => {
  if (game?.phase === 'paused') {
    game.resume();
    sinceChoice = 0;
    screens();
  } else begin(current);
  sound.wake();
});
pressed($('swap'), menu);
pressed($('demos'), (e) => {
  const i = which(e.target as Element, 'demo');
  if (i < 0) return;
  begin(i);
  sound.wake();
});
pressed($('older'), () => { $('past').hidden = !$('past').hidden; });
const spent = (): void => {
  saveHome();
  extra.push({ kind: 'fusion', size: 1, pan: 0, step: 0, delay: 0 });
  buzz.play('card');
};
const buy = (e: Event): boolean => {
  const at = e.target as Element, id = at.closest<HTMLElement>('[data-build]')?.dataset.build as BuildingId | 'guns' | undefined, piece = at.closest<HTMLElement>('[data-forge]')?.dataset.forge as ArmourId | undefined;
  if (id && (id === 'guns' ? betterGuns(home) : build(home, id))) {
    if (id !== 'guns') fresh = id;
    spent();
    town(id === 'guns' ? undefined : id);
    if (seeing && id !== 'guns') setTimeout(() => leaveDoor(id), 500);
  } else if (piece && forge(home, piece)) {
    const a = ARMOUR.find((o) => o.id === piece)!;
    speech = home.armour.length === ARMOUR.length ? 'The full set. Now go and frighten something.' : 'Fits you better than it fitted the titan.';
    spent();
    town();
    cutIn($('cut'), { text: a.name, small: 'Forged', colour: a.colour, art: [a.id] });
  } else return false;
  return true;
};
const leaveDoor = (id?: BuildingId): void => {
  seeing = null;
  town(id);
};
pressed($('end').querySelector<HTMLElement>('.town')!, buy);
pressed($('home'), (e) => {
  const who = (e.target as Element).closest<HTMLElement>('[data-who]')?.dataset.who as Who | undefined;
  if (!who) return;
  seeing = who;
  puff = 0;
  speech = line(who, visits++);
  sound.wake();
  extra.push({ kind: 'newCards', size: 1, pan: 0, step: 0, delay: 0 });
  town();
});
pressed($('visit').firstElementChild as HTMLElement, (e) => {
  const id = (e.target as Element).closest<HTMLElement>('[data-tale]')?.dataset.tale;
  if (id) {
    // Every tall tale puffs the Liar up a little more. Then they have to breathe out.
    puff = puff >= 4 ? 0 : puff + 1;
    $('visit').querySelector('blockquote')!.textContent = puff ? tale(id) : 'Phew. Where was I?';
    $('visit').querySelector<HTMLElement>('header img')!.style.scale = String(1 + puff * 0.09);
    extra.push({ kind: puff ? 'flick' : 'smash', size: 1, pan: 0, step: puff, delay: 0 });
  }
  else buy(e);
});
pressed($('back'), () => leaveDoor());
pressed($('strike'), () => {
  striking = !striking;
  strikes();
});
pressed($('mute'), () => {
  store.data.sounds = !store.data.sounds;
  store.write();
  screens();
});
pressed($('pause'), pause);

const KEYS: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1], a: [-1, 0], d: [1, 0], w: [0, 1], s: [0, -1] };
window.addEventListener('keydown', (e) => {
  if (KEYS[e.key]) return void held.add(e.key);
  if (e.repeat || !game) return;
  if (game.phase === 'choosing' && /^[1-9]$/.test(e.key)) pick(Number(e.key) - 1);
  else if (e.key === 'p' || e.key === 'Escape') pause();
  else if (game.phase !== 'running') return;
  else if (e.key === ' ') {
    const [x, y] = [...held].reduce(([a, b], k) => [a + KEYS[k]![0], b + KEYS[k]![1]], [0, 0]);
    game.flick(x, y || (x ? 0 : 1));
  } else if (e.key === 'Shift') game.double();
  sound.wake();
});
window.addEventListener('keyup', (e) => held.delete(e.key));
const leave = (): void => {
  pause();
  sound.rest();
};
document.addEventListener('visibilitychange', () => { if (document.hidden) leave(); });
window.addEventListener('pagehide', leave);
window.addEventListener('blur', leave);

// ---- Numbers on the glass ----

function readout(g: Flight, dt: number): void {
  const r = g.readout(), lives = $('lives'), score = $('score'), hot = $('hot'), shout = $('shout');
  ($('way').firstElementChild as HTMLElement).style.transform = `scaleX(${g.done})`;
  html(lives, Array.from({ length: r.most }, (_, i) => `<i class="${i < r.lives ? '' : 'gone'}"${g instanceof Tail && g.mates[i] ? ` style="--c:#${TRAITS[g.mates[i]!.trait].colour.toString(16)}"` : ''}></i>`).join(''));
  score.hidden = !r.big;
  html(score.querySelector('strong')!, r.big);
  html(score.querySelector('span')!, r.small);
  const bar = score.querySelector('div') as HTMLElement;
  bar.hidden = !(g instanceof Streak);
  (bar.firstElementChild as HTMLElement).style.transform = `scaleX(${r.target})`;
  html($('clock'), g instanceof Streak ? `${Math.ceil(r.timer)}s` : '');
  $('clock').classList.toggle('late', r.timer < 5);
  hot.hidden = !(g instanceof Streak && g.worth > 0);
  if (g instanceof Streak) {
    html(hot.querySelector('strong')!, `${Math.round(g.points)} × ${g.times.toFixed(g.times % 1 ? 1 : 0)}`);
    html(hot.querySelector('span')!, `Double tap for ${g.worth.toLocaleString('en-GB')}`);
    html($('feed'), g.feed[0] && g.feed[0].age < 1.2 ? g.feed[0].text : '');
    hot.className = g.times > 15 ? 'hot' : g.times > 7 ? 'warm' : '';
  }
  if (g instanceof Core) {
    bank(g.saved);
    keep(g);
    tags(g);
  } else $('ring').replaceChildren();
  html(shout.querySelector('span')!, 'Double tap: shout');
  shout.hidden = !(g instanceof Wake && g.shout >= 1 && g.runes.some((o) => !o.lit && o.s > g.s && o.s < g.s + 260));

  const word = g.words.splice(0).at(-1), say = $('say');
  if (word) {
    say.textContent = word.text;
    say.className = word.good ? 'on' : 'on bad';
    sayLeft = 1.6;
  } else if (sayLeft > 0 && (sayLeft -= dt) <= 0) say.className = '';
  // One hint at a time, early on, and then never again.
  hintAt += dt;
  const n = Math.floor(hintAt / (g instanceof Core ? 4.5 : 5.5));
  html($('hint'), (hot.hidden || n > 0) && !(g instanceof Core && g.homeward) ? g.hints[n] ?? '' : '');
}

let shownPower = 0, grewAt = -9, shownLight = 0, litAt = -9;
/** A piece of a circle round the ship. Angles in degrees, clockwise from the right. */
const arc = (from: number, to: number, r: number): string => {
  const at = (a: number): string => `${(Math.cos((a * Math.PI) / 180) * r).toFixed(1)} ${(Math.sin((a * Math.PI) / 180) * r).toFixed(1)}`;
  return `M${at(from)}A${r} ${r} 0 0 ${to > from ? 1 : 0} ${at(to)}`;
};
/** Everything you need to know, round the ship, so your eyes never leave it. */
function ring(g: Core, x: number, y: number): void {
  const el = $('ring'), each = 72 / g.most, left = Math.min(app.clientWidth - 104, Math.max(104, x));
  const part = (cls: string, from: number, to: number, r = 124): string => `<path class="${cls}" d="${arc(from, to, r)}"/>`;
  const filled = (k: number, from: number, to: number): number => from + (to - from) * Math.min(1, Math.max(0, k));
  // Left: shields, from the bottom up. Right: the next card. Below: your double tap.
  html(el, (painted ? `<path class="whole" d="${arc(-68, -112, 124)}${arc(-112, -180, 124)}${arc(180, 0, 124)}${arc(0, -68, 124)}"/>` : '') + Array.from({ length: g.most }, (_, i) => part(i < g.hull ? `shield${g.hull === 1 ? ' last' : ''}` : 'gone', 144 + i * each + 2.5, 144 + (i + 1) * each - 2.5)).join('')
    + part('gone', 36, -36) + (g.power > 0 ? part('card', 36, Math.round(filled(g.power / g.need, 36, -36) * 2) / 2 - 0.01) : '')
    + (g.special ? part('gone', 116, 64) + part(g.ready >= 1 ? 'boost' : 'boost wait', 116, Math.round(filled(g.ready, 116, 64) * 2) / 2 - 0.01) : ''));
  el.style.transform = `translate(${left.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -50%)`;
}
/** The numbers on the prizes, and what just hit you. */
function tags(g: Core): void {
  if (!view) return;
  const root = $('tags'), list: { text: string; colour: string; cls: string; x: number; y: number; size: number }[] = [];
  for (const p of g.pickups) {
    const d = p.s - g.s, at = !p.gone && d > -2 && d < 240 ? view.glass(p.s, p.x, p.y) : null;
    if (at) list.push({ text: `${p.kind === 'double' ? '' : drawing(p.kind)}${g.worth(p)}`, colour: `#${PICKUPS[p.kind].colour.toString(16).padStart(6, '0')}`, cls: p.count >= 5 || p.kind === 'double' ? 'most' : '', x: at.x, y: at.y, size: Math.min(1.9, Math.max(0.62, 58 / at.away)) * (1 + p.pop * 0.55) });
  }
  // Your firepower rides with the ship, so you never have to look for it.
  const me = view.glass(g.s, g.x, g.y - 2.3), ship = view.glass(g.s, g.x, g.y);
  $('ring').toggleAttribute('hidden', g.phase === 'lost' || g.phase === 'won' || g.homeward);
  if (ship) ring(g, ship.x, ship.y);
  // Light only shows when you gain a good handful, or the ways part.
  if (Math.abs(g.carried - shownLight) >= 4) litAt = g.time;
  shownLight = g.carried;
  if (me && (g.time - litAt < 1.8 || g.parting)) list.push({ text: `${drawing('light')}${short(g.carried)}`, colour: '#fff0a0', cls: 'mine', x: me.x, y: (ship?.y ?? me.y) - 146, size: 0.56 });
  // What a double tap does, on the ring where it recharges.
  if (ship && g.special && !g.homeward && g.phase === 'running') list.push({ text: drawing(g.special.id), colour: hex(POWERS[g.special.id].colour), cls: `tap${g.ready >= 1 ? '' : ' wait'}`, x: Math.min(app.clientWidth - 104, Math.max(104, ship.x)), y: ship.y + 147, size: 1 });
  // The titan wears its own health.
  for (const e of g.foes) if (e.kind === 'titan') {
    const at = view.glass(g.s + e.d, e.x, e.y + 15);
    if (at) list.push({ text: `<i style="transform:scaleX(${Math.max(0, e.hp / e.max).toFixed(2)})"></i>`, colour: '#ff2a48', cls: 'foe', x: Math.min(app.clientWidth - 70, Math.max(70, at.x)), y: Math.max(60, at.y), size: 1 });
  }
  if (me && !g.homeward) {
    if (g.firepower !== shownPower) {
      shownPower = g.firepower;
      grewAt = g.time;
    }
    list.push({ text: `${drawing('guns')}${short(g.firepower)}`, colour: '#ffb14a', cls: 'mine', x: me.x, y: me.y, size: 0.62 * (1 + 0.7 * Math.max(0, 1 - (g.time - grewAt) * 3)) });
  }
  if (g.parting) {
    // Two turns and the way ahead, each with what it does to your light.
    const mid = app.clientWidth / 2;
    for (const w of g.parting.ways) {
      const at = view.glass(g.parting.s, w.x, painted ? w.y - TURN * swell(g.parting.s - g.s) * 1.12 - 2 : w.y), land = LANDS[w.land]!;
      if (at) list.push({ text: `<span>${land.name}</span>Save ${short(g.carried)}`, colour: `#${land.colour.toString(16)}`, cls: 'way', x: w.x < 0 ? Math.max(78, Math.min(mid - 72, at.x)) : Math.min(app.clientWidth - 78, Math.max(mid + 72, at.x)), y: at.y, size: 1 });
    }
    const on = view.glass(g.parting.s, 0, 33);
    if (on) list.push({ text: `<span>Straight on</span>Light x${g.rate + 1}`, colour: '#ff6a7a', cls: 'way', x: on.x, y: Math.min(on.y, app.clientHeight * 0.42) - 70, size: 1 });
  }
  if (g.phase === 'lost' || g.phase === 'won') list.length = 0;
  else if (g.blame) {
    const at = view.glass(g.s, g.blame.x, g.blame.y + 3.4);
    if (at) list.push({ text: g.blame.by, colour: '#fff', cls: 'why', x: Math.min(app.clientWidth - 90, Math.max(90, at.x)), y: at.y, size: 1 });
  }
  while (root.children.length < list.length) root.append(document.createElement('b'));
  while (root.children.length > list.length) root.lastChild!.remove();
  list.forEach((t, i) => {
    const el = root.children[i] as HTMLElement;
    html(el, t.text);
    el.className = t.cls;
    el.style.setProperty('--c', t.colour);
    el.style.transform = `translate(${t.x.toFixed(1)}px, ${t.y.toFixed(1)}px) translate(-50%, -50%) scale(${t.size.toFixed(3)})`;
  });
}

// ---- Run ----

const fit = (): void => view?.resize(Math.max(1, app.clientWidth), Math.max(1, app.clientHeight));
const fail = (title: string, text: string): void => {
  current = -1;
  game = null;
  view = null;
  screens();
  $('menu').querySelector('h1')!.textContent = title;
  $('lead').textContent = text;
  $('list').hidden = true;
};

async function main(): Promise<void> {
  enableOffline(() => !touched);
  screens();
  const made = await createGraphics($('stage'), params.has('webgl2'));
  graphics = made;
  post = new Post(made.renderer);
  let lost = false;
  onGraphicsLost(made, () => {
    lost = true;
    fail('Graphics stopped', 'Tap to reload');
    window.addEventListener('pointerup', () => location.reload(), { once: true });
  });
  new ResizeObserver(fit).observe(app);

  let last = performance.now(), owed = 0, rest = 0, frames = 0, since = last, shown = '';
  const frame = (now: number): void => {
    const gap = Math.max(0, now - last);
    last = now;
    // The town has sounds too.
    if (!game && extra.length) sound.feed(extra.splice(0), { pace: 1, boost: 0, danger: 0, flying: false, music: false }, 0.016);
    if (lost || !game || !view) return;
    const g = game, dt = Math.abs(gap / 1000 - STEP) < STEP * 0.3 ? STEP : Math.min(0.1, gap / 1000), was = g.phase;
    if (was === 'running') {
      sinceChoice += dt;
      hold = Math.max(0, hold - dt);
      rest -= dt;
      if (hold === 0) owed += dt * settle(sinceChoice);
      let kx = 0, ky = 0;
      for (const k of held) {
        kx += KEYS[k]![0];
        ky += KEYS[k]![1];
      }
      g.steer(thumb.stick ? { x: thumb.stick.x, y: 0 } : kx || ky ? { x: kx, y: ky } : null);
      while (owed >= STEP * 0.999 && g.phase === 'running') {
        g.step();
        owed -= STEP;
      }
      frames++;
    }
    if (now - since >= 500) {
      html($('fps'), was === 'running' && store.data.showFps ? `${Math.round((frames * 1000) / (now - since))} fps` : '');
      frames = 0;
      since = now;
    }
    if (g.phase !== shown) {
      shown = g.phase;
      owed = 0;
      thumb.reset();
      if (g.phase === 'won' || g.phase === 'lost') {
        endedAt = now;
        sound.rest(2600);
        if (g instanceof Wake) saveKept(g);
        if (g instanceof Core) comeHome(g);
      }
      screens();
    }
    if (rest <= 0 && g.effects.some((e) => (e.kind === 'hurt' && e.size === 1) || e.kind === 'smash' || (e.kind === 'grab' && e.size >= 4) || e.kind === 'cash' || e.kind === 'stage' || e.kind === 'rune')) {
      // The world stops for longer when it cost you a shield.
      hold = g.effects.some((e) => e.kind === 'hurt' && e.size === 1) ? 0.12 : 0.06;
      rest = 0.4;
    }
    if (g instanceof Core && g.phase === 'running') {
      if (g.effects.some((e) => e.kind === 'titan') && g.boss) cutIn($('cut'), { text: 'TITAN', small: 'Break it', colour: 0xff2a48, art: ['titan'], quick: true });
      else if (g.special && g.effects.some((e) => e.kind === 'power')) cutIn($('cut'), { text: `${POWERS[g.special.id].name}!`, colour: POWERS[g.special.id].colour, art: [g.special.id], quick: true });
    }
    for (const e of g.effects) if (g instanceof Core && (e.kind === 'drum' || e.kind === 'titan' || e.kind === 'stage' || (e.kind === 'hurt' && e.size === 1))) buzz.play(e.kind === 'drum' ? 'drum' : e.kind === 'titan' ? 'arrive' : e.kind === 'stage' ? 'win' : g.last ? 'last' : 'hurt');
    sound.feed([...cues.hear(g, now / 1000), ...extra.splice(0)], { pace: g.speed / 80, boost: g.boost > 0 || g.rolling > 0 ? 1 : 0, danger: g.foes.some((e) => e.kind === 'titan') ? 1 : g instanceof Core ? Math.min(1, 0.3 + g.heat * 0.25) : 0.3 + g.done * 0.4, flying: g.phase === 'running', music: g.phase === 'running' || g.phase === 'choosing' }, dt);
    if (g.phase !== 'paused') view.draw(g, g.phase === 'choosing' ? dt * 0.1 : dt, g.phase === 'running');
    // After drawing, so the numbers sit exactly on their prizes.
    readout(g, was === 'running' ? dt : 0);
    g.effects.length = 0;
  };
  made.renderer.setAnimationLoop(frame);
  document.body.dataset.ready = '1';
  const asked = DEMOS.findIndex((d) => d.id === params.get('demo'));
  if (asked >= 0) begin(asked);
}

main().catch((error: unknown) => {
  console.error(error);
  fail('This browser can’t run the demos', 'Try the latest Safari or Chrome');
});
