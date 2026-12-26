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
import { Core, LANDS, PICKUPS, short, TURN } from './core';
import { DemoCues } from './cues';
import { STEP, TRAITS, type Flight } from './flight';
import { hex, pickCard, warm } from './cardface';
import { folk, type FolkId } from './folk';
import { type PieceId, setOf, slotOf, type Slot } from './frames';
import { type Back, before, type Before, bench, board, cityState, finish, fit as fitPart, FLAMES, follow, fromOld, type Home, keep, newTally, news, OLD, readHome, SAVE, skies, swap, TEST, TESTS } from './home';
import { drawing } from './icons';
import { bound, card, type Leaf, LEVER, observatory, type Place, plates, records, slip, slot, tower, workshop } from './panels';
import { Streak } from './streak';
import { Tail } from './tail';
import { View } from './view';
import { PARK, Voyage } from './voyage';
import { Wake } from './wake';
import { Wear } from './wear';

// The game: a city you fly out of and back to, without a cut. The four rough
// games it grew out of are still here, under More. One flight for all.

const DEMOS: { id: string; name: string; text: string; colour: string; make: () => Flight }[] = [
  { id: 'core', name: 'Untitled Flight', text: '', colour: '#ffffff', make: () => Object.assign(new Core(), { wild: true }) },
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
/** Which of the two looks to draw. A link can ask for one; otherwise the switch under More decides. */
const LOOK = 'untitled-flight:look';
let drawn = true;
try { drawn = (params.get('look') ?? localStorage.getItem(LOOK)) !== 'painted'; } catch { /* Private browsing. */ }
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
app.classList.add('painted');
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
const read = (key: string): string | null => { try { return localStorage.getItem(key); } catch { return null; } };
const write = (key: string, text: string | null): void => { try { if (text === null) localStorage.removeItem(key); else localStorage.setItem(key, text); } catch { /* Private browsing. It still works for this visit. */ } };
/** A test save lives next to your own, and your own is never touched while it does. */
let trying = read(TEST) !== null;
let home: Home = trying ? readHome(read(TEST)) : read(SAVE) !== null ? readHome(read(SAVE)) : fromOld(read(OLD)) ?? readHome(null);
const saveHome = (): void => write(trying ? TEST : SAVE, JSON.stringify(home));
saveHome();
let tally = newTally(), was: Before = before(home);
/** The run is over, however it ended. What it brought is safe before the ship is even home. */
const comeHome = (g: Core): void => {
  back = finish(home, g, tally, was);
  saveHome();
};
const saveKept = (g: Wake): void => { try { localStorage.setItem(KEPT, JSON.stringify(g.kept)); } catch { /* Private browsing. It still works for this visit. */ } };

// ---- Screens ----

const choice = (d: (typeof DEMOS)[number], i: number): string => `<button type="button" data-demo="${i}" style="--c:${d.colour}"><strong>${d.name}</strong></button>`;
$('demos').innerHTML = '<p>Earlier versions</p>' + DEMOS.slice(1).map((d, i) => choice(d, i + 1)).join('');

// ---- Home ----

/** Where you are between two runs. It only ever belongs to the game itself. */
const voyage = new Voyage();
let seed = 0, back: Back | null = null, aside = false;
/** What lies open, and what you look at in it. A card about someone can lie on top of the city. */
let sheet: Place | 'records' | null = null, about: FolkId | null = null, part: PieceId | null = null, leaf: Leaf = 'people', shown: string | null = null;
const inCity = (): boolean => game instanceof Core && voyage.stage === 'city' && !aside;

/** The next run is laid out while you stand on the pad, so leaving is only leaving. */
function moor(): void {
  const g = game;
  if (!(g instanceof Core) || !view) return;
  seed = params.has('seed') ? Number(params.get('seed')) >>> 0 : (Math.random() * 2 ** 32) >>> 0;
  ready(g);
  view.reset(g);
  view.flame = FLAMES[home.flame]!;
  voyage.park(g);
  view.home?.set(cityState(home));
  if (view.home) view.home.focus = 'wide';
  screens();
}
/** Everything you own goes with you. */
function ready(g: Core): void {
  tally = newTally();
  was = before(home);
  board(home, g, seed);
}
function launch(): void {
  const g = game;
  if (!(g instanceof Core) || !inCity()) return;
  closeAll();
  back = null;
  ready(g);
  voyage.launch(g);
  sinceChoice = Infinity;
  hintAt = sayLeft = 0;
  $('say').className = '';
  thumb.reset();
  extra.push({ kind: 'overdrive', size: 1, pan: 0, step: 0, delay: 0 });
  sound.wake();
  screens();
}
/** Straight into the air, for tests and pictures. */
const away = (): void => {
  launch();
  voyage.stage = 'run';
  Object.assign(game!, { y: 18, vy: 0, speed: (game as Core).cruise });
  (game as Core).away();
  screens();
};
const closeAll = (): void => {
  sheet = about = part = shown = null;
  if (view?.home) {
    view.home.focus = 'wide';
    view.wear(home.worn);
  }
  city();
};
const open = (p: Place | 'records'): void => {
  sheet = p;
  about = shown = null;
  back = null;
  if (view?.home) view.home.focus = p === 'records' ? 'wide' : p;
  part = p === 'workshop' ? bench(home)[0] ?? null : null;
  tryOn();
  tick('newCards');
  city();
};
/** The part you are looking at, on your own ship. */
const tryOn = (): void => view?.wear(part ? { ...home.worn, [slotOf(part)]: setOf(part) } : home.worn);
const tick = (kind: Cue['kind']): void => void extra.push({ kind, size: 1, pan: 0, step: 0, delay: 0 });

/** Writes everything you read at home. Only what changed is touched. */
function city(): void {
  const on = inCity(), state = cityState(home), fresh = news(home)[0] ?? null, who = about ?? (sheet ? null : fresh);
  $('city').hidden = !on;
  if (!on) return;
  html($('where'), trying ? 'Test save' : '');
  $('where').hidden = !trying;
  html($('places'), sheet || who ? '' : plates(home, state));
  html($('folk'), sheet || who ? '' : (view?.home?.spots().people ?? []).filter((p) => p.near).map(({ id }) => `<button type="button" data-who="${id}">${folk(id).name}</button>`).join(''));
  html($('slot'), slot(home));
  html($('bound').firstElementChild as HTMLElement, bound(home));
  html($('go'), LEVER);
  $('city').classList.toggle('busy', !!sheet || !!who);
  $('slip').hidden = !back || !!sheet;
  if (back) html($('slip'), slip(back));
  $('title').hidden = !!sheet || !!back || !!who || home.runs > 0;
  const panel = $('sheet');
  panel.hidden = !sheet && !who;
  panel.className = sheet ?? 'who';
  html(panel, sheet === 'workshop' ? workshop(home, part) : sheet === 'observatory' ? observatory(home) : sheet === 'tower' ? tower(home) : sheet === 'records' ? records(home, leaf, shown) : who ? card(who, !about) : '');
}
/** Names stay over heads, and signs on their houses. */
function names(): void {
  const spots = view?.home?.spots(), wide = app.clientWidth, put = (el: HTMLElement, at: { x: number; y: number } | undefined, by: string, edge: number): void => {
    el.style.transform = at ? `translate(${Math.min(wide - edge, Math.max(edge, at.x)).toFixed(1)}px, ${at.y.toFixed(1)}px) ${by}` : 'translateX(-999px)';
  };
  for (const el of $('folk').children) put(el as HTMLElement, spots?.people.find((p) => p.id === (el as HTMLElement).dataset.who), 'translate(-50%, -100%)', 42);
  for (const el of $('places').children) put(el as HTMLElement, spots?.[(el as HTMLElement).dataset.place as Place], 'translate(-50%, -50%)', 66);
}
/** One step of coming or going. */
function travel(g: Core, dt: number): void {
  const { stage } = voyage;
  voyage.step(g, dt, g.cruise);
  if (voyage.turned) {
    voyage.turned = false;
    g.limp();
    view!.reset(g);
    voyage.land(g);
    if (!voyage.hurt) g.hull = g.most;
  }
  if (stage === voyage.stage) return;
  if (voyage.stage === 'run') g.away();
  else if (voyage.stage === 'city') {
    g.effects.push({ kind: 'slam', x: 0, y: PARK.y - 1, d: 0, size: 2 });
    const from = was.city, to = cityState(home);
    moor();
    view?.home?.wakeUp(from, to);
  }
  screens();
}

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
  const p = game?.phase ?? 'ready', mine = game instanceof Core;
  $('menu').hidden = !aside;
  $('play').classList.toggle('off', current < 0 || (mine && voyage.stage !== 'run'));
  $('play').parentElement!.classList.toggle('core', game instanceof Core);
  $('ask').hidden = p !== 'choosing';
  app.classList.toggle('choosing', p === 'choosing' || p === 'paused');
  $('end').hidden = current < 0 || !(p === 'paused' || (!mine && (p === 'won' || p === 'lost')));
  $('met').hidden = true;
  $('swap').textContent = mine ? 'Fly home' : 'Back to the city';
  html($('tests'), `<p>Test saves</p>${TESTS.map((t, i) => `<button type="button" data-test="${i}">${t.name}</button>`).join('')}${trying ? '<button type="button" class="mine" data-test="-1">Back to my own city</button>' : ''}`);
  $('look').textContent = drawn ? 'Look: drawn' : 'Look: painted';
  $('mute').textContent = $('hush').textContent = store.data.sounds ? 'Sound: on' : 'Sound: off';
  city();
  if (!game) return;
  if (p === 'paused' || p === 'won' || p === 'lost') {
    $('end').querySelector('h2')!.textContent = p === 'paused' ? 'Paused' : p === 'won' ? 'You made it' : 'Run over';
    $('end').querySelector('p')!.textContent = p === 'paused' ? (game instanceof Core ? `${clock(game.time)} flown. ${short(game.carried)} light on board.` : DEMOS[current]!.text) : `${game.ending()}.`;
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
  aside = false;
  if (i !== current) {
    current = i;
    game = DEMOS[i]!.make();
    if (game instanceof Wake) game.kept = loadKept();
    view = views[i] ??= new View(graphics.renderer, post, DEMOS[i]!.id, i === 0, i === 0 && drawn);
    view.voyage = i === 0 ? voyage : null;
    fit();
  }
  if (params.has('debug')) Object.assign(window, { __game: game, __state: () => ({ home, trying, sheet, about }), __set: (h: string) => { home = readHome(h); saveHome(); moor(); }, __view: view, __voyage: voyage, __city: city, __away: away, __capture: () => capture(graphics!, () => view!.draw(game!, 0, false)) });
  if (game instanceof Core) return moor();
  game!.start(params.has('seed') ? Number(params.get('seed')) >>> 0 : (Math.random() * 2 ** 32) >>> 0);
  view!.reset(game!);
  sinceChoice = Infinity;
  hintAt = sayLeft = 0;
  $('say').className = '';
  thumb.reset();
  screens();
}
/** Out of a run, or out of one of the old games. */
const menu = (): void => {
  sound.rest();
  if (!(game instanceof Core)) return begin(0);
  if (game.phase !== 'paused') return;
  comeHome(game);
  voyage.leave(game);
  game.phase = 'ready';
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
    // Something new was made, so the world holds its breath for a moment.
    if (o.sort === 'Evolve' || o.sort === 'Fuse') hold = 0.35;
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

const button = (e: Event): HTMLElement | null => (e.target as Element | null)?.closest?.('button, a, [data-next], #slip') ?? null;
window.addEventListener('pointerdown', (e) => {
  touched = true;
  if (game instanceof Core && !button(e)) voyage.hurry();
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
pressed($('more'), () => {
  closeAll();
  aside = true;
  screens();
});
pressed($('look'), () => {
  const next = drawn ? 'painted' : 'drawn', to = new URL(location.href);
  to.searchParams.delete('look');
  try { localStorage.setItem(LOOK, next); } catch { to.searchParams.set('look', next); }
  // Shaders are made once, at the start, so the other look needs a fresh start too.
  location.replace(to);
});
pressed($('back'), () => {
  aside = false;
  screens();
});
/** The lever. Pull it down, or just tap it. */
const PULL = 74;
let pulling: { id: number; y: number; at: number } | null = null, pulled = false, letGo = -Infinity;
const arm = (y: number): void => $('go').style.setProperty('--pull', `${y.toFixed(1)}px`);
const throwIt = (): void => {
  if (pulled || !inCity()) return;
  pulled = true;
  pulling = null;
  $('go').classList.remove('held');
  arm(PULL);
  tick('chosen');
  buzz.play('drum');
  setTimeout(() => {
    pulled = false;
    launch();
    setTimeout(() => arm(0), 400);
  }, 190);
};
$('go').addEventListener('pointerdown', (e) => {
  if (pulled || performance.now() < endedAt + 450) return;
  pulling = { id: e.pointerId, y: e.clientY, at: 0 };
  $('go').setPointerCapture(e.pointerId);
  $('go').classList.add('held');
});
$('go').addEventListener('pointermove', (e) => {
  if (pulling?.id !== e.pointerId) return;
  const at = Math.min(PULL, Math.max(0, e.clientY - pulling.y));
  if (Math.floor(at / 18) !== Math.floor(pulling.at / 18)) tick('flick');
  pulling.at = at;
  arm(at);
  if (at >= PULL) throwIt();
});
for (const type of ['pointerup', 'pointercancel'] as const) $('go').addEventListener(type, () => {
  if (!pulling) return;
  // Let go halfway and nothing happens. Only a real tap counts as one.
  if (pulling.at > 14) letGo = performance.now();
  pulling = null;
  $('go').classList.remove('held');
  arm(0);
});
pressed($('go'), () => { if (performance.now() > letGo + 80) throwIt(); });
pressed($('slip'), () => {
  back = null;
  city();
});
const placed = (e: Event): void => {
  const p = (e.target as Element).closest<HTMLElement>('[data-place]')?.dataset.place;
  if (p) open(p as Place);
  sound.wake();
};
pressed($('places'), placed);
pressed($('slot'), placed);
pressed($('folk'), (e) => {
  const id = (e.target as Element).closest<HTMLElement>('[data-who]')?.dataset.who as FolkId | undefined;
  if (id) {
    about = id;
    back = null;
    if (view?.home) view.home.focus = id;
    tick('newCards');
    city();
  }
  sound.wake();
});
const noted = (sound: Cue['kind'] = 'flick'): void => {
  saveHome();
  tick(sound);
  city();
};
pressed($('sheet'), (e) => {
  const d = (e.target as Element).closest<HTMLElement>('button')?.dataset;
  if (!d) return;
  if (d.close !== undefined) return sheet === 'records' ? open('observatory') : closeAll();
  if (d.place) return open(d.place as Place);
  if (d.next !== undefined) {
    // Read once, then it is only somebody who lives here.
    const id = news(home)[0];
    if (!about && id) home.told.push(id);
    about = null;
    if (view?.home) view.home.focus = 'wide';
    noted();
  } else if (d.part) {
    part = d.part as PieceId;
    tryOn();
    noted();
  } else if (d.fit && fitPart(home, d.fit as PieceId)) {
    part = bench(home)[0] ?? null;
    // What you have on now, so the change is plain to see.
    view?.wear(home.worn);
    buzz.play('card');
    noted('fusion');
  } else if (d.swap) {
    swap(home, d.swap as Slot);
    tryOn();
    noted();
  } else if (d.flame) {
    home.flame = Number(d.flame);
    if (view) view.flame = FLAMES[home.flame]!;
    noted();
  } else if (d.rumour) {
    follow(home, d.rumour);
    buzz.play('card');
    // Into the slot, and back to the pad.
    const on = home.rumour !== null;
    noted(on ? 'chosen' : 'flick');
    if (on) setTimeout(() => { if (sheet === 'observatory') closeAll(); }, 420);
  } else if (d.sky) {
    home.sky = Math.min(Number(d.sky), skies(home));
    noted();
  } else if (d.origin) {
    home.origin = Number(d.origin);
    noted();
  } else if (d.leaf) {
    leaf = d.leaf as Leaf;
    shown = null;
    noted();
  } else if (d.show) {
    shown = d.show;
    noted();
  }
});
pressed($('tests'), (e) => {
  const at = (e.target as Element).closest<HTMLElement>('[data-test]')?.dataset.test;
  if (at === undefined || !(game instanceof Core)) return;
  const t = TESTS[Number(at)];
  trying = !!t;
  if (!t) write(TEST, null);
  home = t ? t.make() : readHome(read(SAVE));
  saveHome();
  aside = false;
  back = null;
  closeAll();
  moor();
});
pressed($('strike'), () => {
  striking = !striking;
  strikes();
});
for (const id of ['mute', 'hush']) pressed($(id), () => {
  store.data.sounds = !store.data.sounds;
  store.write();
  screens();
});
pressed($('pause'), pause);

const KEYS: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1], a: [-1, 0], d: [1, 0], w: [0, 1], s: [0, -1] };
window.addEventListener('keydown', (e) => {
  if (KEYS[e.key]) return void held.add(e.key);
  if (e.repeat || !game) return;
  if (e.key === 'Enter' && inCity() && !sheet && e.target === document.body) return throwIt();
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

let metLeft = 0;
const greet = (id: FolkId): void => {
  const f = folk(id);
  html($('met'), `<strong>${f.name}</strong><span>${f.line}</span>`);
  $('met').hidden = false;
  metLeft = 3.2;
  buzz.play('win');
  tick('repair');
};
function readout(g: Flight, dt: number): void {
  if (metLeft > 0 && (metLeft -= dt) <= 0) $('met').hidden = true;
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
  if (g instanceof Core && voyage.stage === 'run') {
    const n = home.freed.length, b = home.bosses.length;
    if (keep(home, g, tally)) saveHome();
    // Someone is out. A quiet moment, while you fly on.
    if (home.freed.length > n) greet(home.freed.at(-1)!);
    else if (home.bosses.length > b) g.say('Part of the city wakes', true);
    tags(g);
  } else {
    $('tags').replaceChildren();
    $('ring').toggleAttribute('hidden', true);
  }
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
  html($('hint'), (hot.hidden || n > 0) && !(g instanceof Core && (g.homeward || home.runs > 2)) ? g.hints[n] ?? '' : '');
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
  html(el, (`<path class="whole" d="${arc(-68, -112, 124)}${arc(-112, -180, 124)}${arc(180, 0, 124)}${arc(0, -68, 124)}"/>`) + Array.from({ length: g.most }, (_, i) => part(i < g.hull ? `shield${g.hull === 1 ? ' last' : ''}` : 'gone', 144 + i * each + 2.5, 144 + (i + 1) * each - 2.5)).join('')
    + part('gone', 36, -36) + (g.power > 0 ? part('card', 36, Math.round(filled(g.power / g.need, 36, -36) * 2) / 2 - 0.01) : '')
    + (g.special ? part('gone', 116, 64) + part(g.ready >= 1 ? 'boost' : 'boost wait', 116, Math.round(filled(g.ready, 116, 64) * 2) / 2 - 0.01) : ''));
  el.style.transform = `translate(${left.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -50%)`;
}
/** The numbers on the prizes, and what just hit you. */
function tags(g: Core): void {
  if (!view) return;
  const root = $('tags'), list: { text: string; colour: string; cls: string; x: number; y: number; size: number }[] = [];
  for (const p of g.pickups) {
    const d = p.s - g.s, at = !p.gone && d > -2 && d < 240 && !g.realm?.hides?.(g, p.y) ? view.glass(p.s, p.x, p.y) : null;
    if (at) list.push({ text: `${p.kind === 'double' ? '' : drawing(p.kind)}${g.worth(p)}`, colour: `#${PICKUPS[p.kind].colour.toString(16).padStart(6, '0')}`, cls: p.count >= 5 || p.kind === 'double' ? 'most' : '', x: at.x, y: at.y, size: Math.min(1.9, Math.max(0.62, 58 / at.away)) * (1 + p.pop * 0.55) });
  }
  // Until you have opened one, a cage says what it wants.
  if (!home.freed.length) for (const e of g.foes) if (e.kind === 'jailer' && e.holds) {
    const at = view.glass(g.s + e.d, e.x, e.y + 5);
    if (at) list.push({ text: 'Shoot it open', colour: '#ffcf70', cls: 'mine', x: at.x, y: at.y, size: 0.62 });
  }
  // Your firepower rides with the ship, so you never have to look for it.
  const me = view.glass(g.s, g.x, g.y - 2.3), ship = view.glass(g.s, g.x, g.y);
  $('ring').toggleAttribute('hidden', g.phase === 'lost' || g.phase === 'won' || g.homeward);
  if (ship) ring(g, ship.x, ship.y);
  // Light only shows when you gain a good handful, or the ways part.
  if (Math.abs(g.carried - shownLight) >= 4) litAt = g.time;
  shownLight = g.carried;
  if (me && (g.time - litAt < 1.8 || g.parting)) list.push({ text: `${drawing('light')}${short(g.carried)}`, colour: '#fff0a0', cls: 'mine', x: me.x, y: (ship?.y ?? me.y) - 146, size: 0.56 });
  // One thin line for the titan, once it is in your way.
  const titans = g.coming ? [] : g.foes.filter((e) => e.kind === 'titan'), whole = titans.reduce((n, e) => n + e.max, 0);
  $('boss').hidden = !whole;
  if (whole) ($('boss').firstElementChild as HTMLElement).style.transform = `scaleX(${(titans.reduce((n, e) => n + Math.max(0, e.hp), 0) / whole).toFixed(3)})`;
  if (me && !g.homeward) {
    if (g.firepower !== shownPower) {
      shownPower = g.firepower;
      grewAt = g.time;
    }
    // Only as it grows. The barrels on your ship show the rest.
    if (g.time - grewAt < 1.1 && g.time > 1) list.push({ text: `${drawing('guns')}${short(g.firepower)}`, colour: '#ffb14a', cls: 'mine', x: me.x, y: me.y, size: 0.62 * (1 + 0.7 * Math.max(0, 1 - (g.time - grewAt) * 3)) });
  }
  if (g.parting) {
    // Two turns and the way ahead, each with what it does to your light.
    const mid = app.clientWidth / 2;
    for (const w of g.parting.ways) {
      const at = view.glass(g.parting.s, w.x, w.y - TURN * swell(g.parting.s - g.s) * 1.12 - 2), land = LANDS[w.land]!;
      if (at && w.home) list.push({ text: `<span>Fly home</span>Keep ${short(g.saved + g.carried)}`, colour: '#ffd98a', cls: 'way', x: at.x, y: at.y, size: 1 });
      else if (at) list.push({ text: `<span>${land.name}</span>Save ${short(g.carried)}`, colour: `#${land.colour.toString(16)}`, cls: 'way', x: w.x < 0 ? Math.max(78, Math.min(mid - 72, at.x)) : Math.min(app.clientWidth - 78, Math.max(mid + 72, at.x)), y: at.y, size: 1 });
    }
    const on = view.glass(g.parting.s, 0, 33);
    if (on) list.push({ text: `<span>Straight on</span>Light x${g.rate + 1 + g.sky}`, colour: '#ff6a7a', cls: 'way', x: on.x, y: Math.min(on.y, app.clientHeight * 0.42) - 70, size: 1 });
  }
  if (g.phase === 'lost' || g.phase === 'won') list.length = 0;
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
  game = view = null;
  aside = true;
  screens();
  $('menu').querySelector('h2')!.textContent = title;
  $('lead').textContent = text;
  for (const el of $('menu').querySelectorAll<HTMLElement>('button, a, div')) el.hidden = true;
};

async function main(): Promise<void> {
  enableOffline(() => !touched);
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
    if (lost || !game || !view) return;
    const g = game, away = g instanceof Core && voyage.stage !== 'run', dt = Math.abs(gap / 1000 - STEP) < STEP * 0.3 ? STEP : Math.min(0.1, gap / 1000), was = g.phase;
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
    if (away) travel(g as Core, dt);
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
        if (g instanceof Core) {
          comeHome(g);
          if (g.phase === 'lost') voyage.fall(g);
          else voyage.land(g);
        }
      }
      screens();
    }
    if (rest <= 0 && g.effects.some((e) => (e.kind === 'hurt' && e.size === 1) || e.kind === 'smash' || (e.kind === 'grab' && e.size >= 4) || e.kind === 'cash' || e.kind === 'stage' || e.kind === 'rune')) {
      // The world stops for longer when it cost you a shield.
      hold = g.effects.some((e) => e.kind === 'hurt' && e.size === 1) ? 0.12 : 0.06;
      rest = 0.4;
    }
    for (const e of g.effects) if (g instanceof Core && (e.kind === 'drum' || e.kind === 'titan' || e.kind === 'stage' || (e.kind === 'hurt' && e.size === 1))) buzz.play(e.kind === 'drum' ? 'drum' : e.kind === 'titan' ? 'arrive' : e.kind === 'stage' ? 'win' : g.last ? 'last' : 'hurt');
    sound.feed([...cues.hear(g, now / 1000), ...(view.home?.hear() ?? []), ...extra.splice(0)], { pace: g.speed / 80, boost: g.boost > 0 || g.rolling > 0 ? 1 : 0, danger: g.foes.some((e) => e.kind === 'titan') ? 1 : g instanceof Core ? Math.min(1, 0.3 + g.heat * 0.25) : 0.3 + g.done * 0.4, flying: g.phase === 'running' || (away && voyage.stage !== 'city'), music: g.phase === 'running' || g.phase === 'choosing', deep: g instanceof Core ? g.realm?.muffled?.(g) ?? 0 : 0 }, dt);
    if (g.phase !== 'paused') view.draw(g, g.phase === 'choosing' ? dt * 0.1 : dt, g.phase === 'running' || (away && voyage.stage !== 'city'));
    if (inCity()) names();
    // After drawing, so the numbers sit exactly on their prizes.
    readout(g, was === 'running' ? dt : 0);
    g.effects.length = 0;
  };
  made.renderer.setAnimationLoop(frame);
  document.body.dataset.ready = '1';
  begin(Math.max(0, DEMOS.findIndex((d) => d.id === params.get('demo'))));
}

main().catch((error: unknown) => {
  console.error(error);
  fail('This browser can’t run the demos', 'Try the latest Safari or Chrome');
});
