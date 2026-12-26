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
import { forge as make, type PieceId, setOf, slotOf, wear } from './frames';
import { drawing } from './icons';
import { type Back, forge, type Frame, purse, records, slip, talk, useful, vows, works } from './panels';
import type { CityState } from './folk';
import { living, news, person, type PersonId, type Work } from './people';
import { Streak } from './streak';
import { Tail } from './tail';
import { betterGuns, build, type BuildingId, GUNS_ADD, rankOf, readHome } from './town';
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
/** The town you fly out of, and the light you have brought it. */
const HOME = 'untitled-flight:core:home';
let kept: string | null = null;
try { kept = localStorage.getItem(HOME); } catch { /* Private browsing. */ }
const home = readHome(kept);
let settled = 0;
const saveHome = (): void => { try { localStorage.setItem(HOME, JSON.stringify(home)); } catch { /* Private browsing. It still works for this visit. */ } };
/** Light you saved by turning off is safe at once, even if the app closes. */
const bank = (amount: number): void => {
  if (amount <= settled) return;
  home.light += amount - settled;
  settled = amount;
  saveHome();
};
/** Ore, cores and vows are yours the moment you have them. */
let had = { ore: 0, cores: 0 };
const keep = (g: Core): void => {
  let more = false;
  for (const p of ['ore', 'cores'] as const) if (g.loot[p] > had[p]) {
    home[p] += g.loot[p] - had[p];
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
/** The run is over, however it ended. What it brought is safe before the ship is even home. */
const comeHome = (g: Core): void => {
  const was = home.feats.length;
  keep(g);
  bank(g.haul);
  back = { line: g.ending(), best: home.best > 0 && g.time > home.best, light: g.haul, ...g.loot, kept: g.proved.filter((id, i, all) => all.indexOf(id) === i) };
  if (was < home.feats.length) saveHome();
  home.best = Math.max(home.best, g.time);
  home.runs++;
  home.downs += g.titans;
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
/** Who you are with, what they are saying, and what they have open. */
let who: PersonId | null = null, lines: readonly string[] = [], spoke = 0, work: Work = null, tab: Frame = 'kestrel', shown: string | null = null, idle = Math.floor(Math.random() * 4), rising = 0;
const inCity = (): boolean => game instanceof Core && voyage.stage === 'city' && !aside;

/** For now, from what you have built. */
const cityNow = (): CityState => ({ wake: Math.min(1, home.built.length / 9), parts: [home.built.length > 2, home.built.length > 5, home.built.length > 8], people: living(home).map((p) => p.id), workshop: living(home).some((p) => p.id === 'ines'), observatory: living(home).some((p) => p.id === 'odile'), tower: home.built.length > 7 });
/** The next run is laid out while you stand on the pad, so leaving is only leaving. */
function moor(): void {
  const g = game;
  if (!(g instanceof Core) || !view) return;
  seed = params.has('seed') ? Number(params.get('seed')) >>> 0 : (Math.random() * 2 ** 32) >>> 0;
  board(g);
  view.reset(g);
  voyage.park(g);
  view.home?.set(cityNow());
  if (view.home) view.home.focus = 'wide';
  screens();
}
/** Everything you own goes with you. */
function board(g: Core): void {
  Object.assign(g, { town: home.built, worn: { ...home.worn }, feats: [...home.feats], known: [...home.found], headStart: home.guns * GUNS_ADD });
  had = { ore: 0, cores: 0 };
  settled = 0;
  g.board(seed);
}
function launch(): void {
  const g = game;
  if (!(g instanceof Core) || !inCity()) return;
  leaveThem();
  back = null;
  board(g);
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
const greet = (id: PersonId): void => {
  const say = news(home, id), p = person(id);
  who = id;
  work = null;
  spoke = 0;
  lines = say?.lines ?? [p.idle[idle++ % p.idle.length]!];
  if (say) {
    home.told[id]++;
    saveHome();
  }
  back = null;
  if (view?.home) view.home.focus = id;
  tick('newCards');
  city();
};
const leaveThem = (): void => {
  who = work = shown = null;
  if (view?.home) {
    view.home.focus = 'wide';
    view.wear(home.worn);
  }
  city();
};
const open = (w: Work): void => {
  work = w;
  if (view?.home) view.home.focus = w === 'forge' ? 'ship' : w === 'build' ? 'wide' : who ?? 'wide';
  if (w === 'forge') tryOn();
  tick('newCards');
  city();
};
/** The set you are looking at, on your own ship. */
const tryOn = (): void => view?.wear({ hull: tab, wings: tab, engine: tab });
const tick = (kind: Cue['kind']): void => void extra.push({ kind, size: 1, pan: 0, step: 0, delay: 0 });

/** Writes everything you read at home. Only what changed is touched. */
function city(): void {
  const on = inCity(), panel = $('sheet');
  $('city').hidden = !on;
  if (!on) return;
  html($('rank'), rankOf(home.built.length).name);
  html($('purse'), purse(home));
  html($('folk'), who ? '' : living(home).map((p) => `<button type="button" data-who="${p.id}" class="${news(home, p.id) ? 'news' : useful(home, p.id) ? 'use' : ''}"><i class="gem"></i>${p.name}</button>`).join(''));
  $('city').classList.toggle('busy', !!who);
  $('slip').hidden = !back || !!who;
  if (back) html($('slip'), slip(back));
  $('title').hidden = !!who || !!back;
  panel.hidden = !who || rising > 0;
  if (!who) return html(panel, '');
  html(panel, !work ? talk(who, lines[spoke]!, spoke < lines.length - 1) : work === 'forge' ? forge(home, tab) : work === 'build' ? works(home) : work === 'records' ? records(home, shown) : vows(home));
}
/** Names stay over heads. */
function names(): void {
  for (const el of $('folk').children) {
    const at = view?.face((el as HTMLElement).dataset.who as PersonId);
    (el as HTMLElement).style.transform = at ? `translate(${Math.min(app.clientWidth - 42, Math.max(42, at.x)).toFixed(1)}px, ${at.y.toFixed(1)}px) translate(-50%, -100%)` : 'translateX(-999px)';
  }
}
/** One step of coming or going. */
function travel(g: Core, dt: number): void {
  if (rising > 0 && (rising -= dt) <= 0) {
    city();
  }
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
    moor();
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
  $('swap').textContent = mine ? 'Fly home' : 'Back to the city';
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
  if (params.has('debug')) Object.assign(window, { __game: game, __view: view, __voyage: voyage, __home: home, __city: city, __away: away, __capture: () => capture(graphics!, () => view!.draw(game!, 0, false)) });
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
  leaveThem();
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
pressed($('go'), launch);
pressed($('slip'), () => {
  back = null;
  city();
});
pressed($('folk'), (e) => {
  const id = (e.target as Element).closest<HTMLElement>('[data-who]')?.dataset.who as PersonId | undefined;
  if (id) greet(id);
  sound.wake();
});
const spent = (): void => {
  saveHome();
  tick('fusion');
  buzz.play('card');
  city();
};
pressed($('sheet'), (e) => {
  const at = (e.target as Element).closest<HTMLElement>('button, [data-next]'), d = at?.dataset;
  if (!d) return;
  if (d.close !== undefined) leaveThem();
  else if (d.work) open(d.work as Work);
  else if (d.next !== undefined) {
    if (spoke >= lines.length - 1) return;
    spoke++;
    tick('flick');
    city();
  } else if (d.set) {
    tab = d.set as Frame;
    tryOn();
    tick('flick');
    city();
  } else if (d.piece) {
    const id = d.piece as PieceId, worn = { ...home.worn };
    if (!(home.owned.includes(id) ? wear(home, id) : make(home, id))) return;
    // What you have on now, so the change is plain to see.
    view?.wear({ ...home.worn, ...(worn[slotOf(id)] === setOf(id) ? {} : { [slotOf(id)]: setOf(id) }) });
    spent();
  } else if (d.guns !== undefined) {
    if (betterGuns(home)) spent();
  } else if (d.secret) {
    shown = d.secret;
    tick('flick');
    city();
  } else if (d.build && build(home, d.build as BuildingId)) {
    // The paper goes away, and you watch it go up.
    rising = 3.4;
    if (game instanceof Core) game.town = home.built;
    const was = { ...cityNow() };
    was.wake = Math.max(0, was.wake - 1 / 9);
    view?.home?.wakeUp(was, cityNow());
    extra.push({ kind: 'drum', size: 2, pan: 0, step: 0, delay: 0.1 }, { kind: 'drum', size: 3, pan: 0, step: 0, delay: 0.9 }, { kind: 'bossDown', size: 1, pan: 0, step: 0, delay: 1.8 });
    spent();
  }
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
  if (e.key === 'Enter' && inCity() && !who) return launch();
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
  if (g instanceof Core && voyage.stage === 'run') {
    bank(g.saved);
    keep(g);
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
  html($('hint'), (hot.hidden || n > 0) && !(g instanceof Core && (g.homeward || home.best > 150)) ? g.hints[n] ?? '' : '');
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
      if (at) list.push({ text: `<span>${land.name}</span>Save ${short(g.carried)}`, colour: `#${land.colour.toString(16)}`, cls: 'way', x: w.x < 0 ? Math.max(78, Math.min(mid - 72, at.x)) : Math.min(app.clientWidth - 78, Math.max(mid + 72, at.x)), y: at.y, size: 1 });
    }
    const on = view.glass(g.parting.s, 0, 33);
    if (on) list.push({ text: `<span>Straight on</span>Light x${g.rate + 1}`, colour: '#ff6a7a', cls: 'way', x: on.x, y: Math.min(on.y, app.clientHeight * 0.42) - 70, size: 1 });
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
    sound.feed([...cues.hear(g, now / 1000), ...(view.home?.hear() ?? []), ...extra.splice(0)], { pace: g.speed / 80, boost: g.boost > 0 || g.rolling > 0 ? 1 : 0, danger: g.foes.some((e) => e.kind === 'titan') ? 1 : g instanceof Core ? Math.min(1, 0.3 + g.heat * 0.25) : 0.3 + g.done * 0.4, flying: g.phase === 'running' || (away && voyage.stage !== 'city'), music: g.phase === 'running' || g.phase === 'choosing' }, dt);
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
