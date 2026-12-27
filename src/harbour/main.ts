import '../style.css';
import '../demos/demos.css';
import '../demos/paper.css';
import './harbour.css';
import { DemoCues } from '../demos/cues';
import { PICKUPS, short } from '../demos/core';
import { STEP } from '../demos/flight';
import type { CityState, FolkId } from '../demos/folk';
import { drawing } from '../demos/icons';
import { View } from '../demos/view';
import { PARK, Voyage } from '../demos/voyage';
import { Buzzer } from '../platform/buzz';
import type { Cue } from '../platform/cues';
import { enableOffline } from '../platform/offline';
import { Sound } from '../platform/sound';
import { SaveStore } from '../platform/storage';
import { Post } from '../render/post';
import { createGraphics, onGraphicsLost } from '../render/renderer';
import { Thumb } from '../roam/thumb';
import { here, newDiary, readDiary, tell } from './diary';
import { affordable, BUILD_IDS, BUILDS, type Books, buy, cost, fitOf, has, isOpen, land, type Line, newBooks, offered, PILOTS, readBooks, ROUTES, wage, type What } from './harbour';
import { Trip } from './trip';

// The harbour test. One question: does a short flight become something you want
// to repeat, because of what you mean to do with the money? The flight is the one
// that already exists. The harbour is plain boxes. The current game is not touched.

const SAVE = 'untitled-flight:harbour', NOTES = 'untitled-flight:harbour:diary';
const SLIDE = 0.135;
const $ = (id: string): HTMLElement => document.getElementById(id)!;
const params = new URLSearchParams(location.search);
const read = (key: string): string | null => { try { return localStorage.getItem(key); } catch { return null; } };
const write = (key: string, v: unknown): void => { try { localStorage.setItem(key, JSON.stringify(v)); } catch { /* Private browsing. It still works for this visit. */ } };
const said = new Map<HTMLElement, string>();
const html = (el: HTMLElement, text: string): void => {
  if (said.get(el) === text) return;
  said.set(el, text);
  el.innerHTML = text;
};
const num = (n: number): string => Math.round(n).toLocaleString('en-GB');
const COIN = '<i class="coin"></i>';

const app = $('app'), store = new SaveStore(() => window.localStorage), sound = new Sound(store.data), cues = new DemoCues(), buzz = new Buzzer(), voyage = new Voyage(), g = new Trip();
app.classList.add('painted');
let books = readBooks(read(SAVE)), diary = readDiary(read(NOTES)), view: View | null = null;
let route = 0, seed = 0, touched = false, menu = false, hold = 0, sinceResume = Infinity, hintAt = 0, sayLeft = 0;
/** What the last landing brought, and the money still to be counted into your purse. */
const HELLO = { lines: [], news: 'This ruined harbour is yours. Fly out, bring coins home, and decide what it becomes.' };
let slip: { lines: Line[]; news: string } | null = books.day ? null : HELLO, shown = books.coins;
/** The thing you tapped once. A second tap buys it. */
let sure: What | null = null;
const held = new Set<string>(), extra: Cue[] = [];
const tick = (kind: Cue['kind'], step = 0, delay = 0): void => void extra.push({ kind, size: 1, pan: 0, step, delay });
const save = (): void => { write(SAVE, books); write(NOTES, diary); };

// ---- The harbour ----

/** The city behind the boxes wakes only by what you pay for. */
const cityOf = (b: Books): CityState => ({
  wake: b.lit ? 1 : 0.85 * ((b.built.length + b.hired.filter(Boolean).length) / 11), parts: [has(b, 'yard'), has(b, 'dock'), has(b, 'light')],
  people: (['hollis', 'juno', 'pell'] as FolkId[]).filter((_, i) => b.hired[i]), workshop: has(b, 'drones') || has(b, 'rockets') || has(b, 'dry'), observatory: has(b, 'light'), tower: b.lit,
});
/** A price tag. Money still being counted doesn't count yet. */
const tag = (what: What, inside: string): string => {
  const can = books.coins >= cost(what), now = sure === what && can;
  return `<button type="button" class="buy${now ? ' sure' : can ? ' can' : ''}" data-buy="${what}" style="--k:${Math.min(1, books.coins / cost(what)).toFixed(3)}">${inside}</button>`;
};
const price = (what: What): string => (sure === what ? '<em class="price">Tap to buy</em>' : `<em class="price">${COIN}${num(cost(what))}</em>`);

function yard(): void {
  const on = voyage.stage === 'city' && !menu;
  $('yard').hidden = !on;
  if (!on) return;
  html($('tower'), books.lit ? '<div class="lit"><span>The great tower is lit</span><span>End of the test</span></div>' : tag('tower', `<span>Light the great tower</span>${price('tower')}`));
  html($('builds'), BUILD_IDS.map((id) => {
    const { name, does } = BUILDS[id];
    return has(books, id) ? `<div class="lit"><strong>${name}</strong><span>${does}</span></div>` : tag(id, `<strong>${name}${price(id)}</strong><span>${does}</span>`);
  }).join(''));
  html($('routes'), ROUTES.map((r, i) => {
    if (!isOpen(books, i)) return `<div class="route shut"><div class="way"><strong>${r.name}</strong><span>Needs the ${BUILDS[i === 1 ? 'dock' : 'light'].name.toLowerCase()}</span></div></div>`;
    const best = books.best[i]!, w = `pilot${i}` as What, name = PILOTS[i]!.name;
    const pilot = books.hired[i] ? `<div class="hired"><strong>${name}</strong><span>Brings ${num(wage(books, i))} a trip</span></div>`
      : offered(books, w) ? tag(w, `<strong>Hire ${name}${sure === w ? '' : price(w)}</strong><span>${sure === w ? 'Tap to hire' : `Brings ${num(best * (has(books, 'yard') ? 1.5 : 1))} a trip`}</span>`) : `<div class="hired none"><span>Fly it once to hire a pilot</span></div>`;
    return `<div class="route"><div class="way"><strong>${r.name}</strong><span${books.wanted === i ? ' class="wanted">Pays double today' : `>${best ? `Your best: ${num(best)}` : 'Not flown yet'}`}</span></div>${pilot}<button type="button" class="fly" data-fly="${i}">Fly</button></div>`;
  }).join(''));
  $('came').hidden = !slip;
  if (slip) html($('came'), [...slip.lines.map((l, i) => `<p style="--i:${i}"><span>${l.from}</span>${l.why ? `<small>${l.why}</small>` : ''}<b>+${num(l.coins)}</b></p>`), slip.news ? `<p class="news" style="--i:${slip.lines.length}">${slip.news}</p>` : ''].join(''));
}
function screens(): void {
  const p = g.phase;
  $('play').classList.toggle('off', voyage.stage !== 'run');
  $('end').hidden = p !== 'paused';
  $('menu').hidden = !menu;
  $('mute').textContent = $('hush').textContent = store.data.sounds ? 'Sound: on' : 'Sound: off';
  if (p === 'paused') $('end').querySelector('p')!.textContent = `${num(g.carried)} on board. Turn back now and you keep it, but your pilots turn back too.`;
  if (menu) $('lead').textContent = tell(diary, books.coins, books.lit);
  yard();
}

// ---- Out and back ----

/** Lays out the next trip while you stand on the pad. */
function moor(): void {
  seed = params.has('seed') ? Number(params.get('seed')) >>> 0 : (Math.random() * 2 ** 32) >>> 0;
  g.prepare(route, fitOf(books), seed);
  view!.reset(g);
  voyage.park(g);
  view!.home?.set(cityOf(books));
  screens();
}
function launch(to: number): void {
  if (voyage.stage !== 'city' || !isOpen(books, to)) return;
  route = to;
  slip = sure = null;
  shown = books.coins;
  moor();
  voyage.launch(g);
  hintAt = sayLeft = 0;
  sinceResume = Infinity;
  $('say').className = '';
  thumb.reset();
  tick('overdrive');
  sound.wake();
  screens();
}
/** The trip is over, however it ended. The money is safe before the ship is even home. */
function finish(how: 'home' | 'crashed' | 'quit'): void {
  const had = books.hired[route]!, was = wage(books, route);
  const { lines, record } = land(books, { route, cargo: how === 'quit' ? Math.floor(g.carried) : g.haul, flown: g.flown, crashed: how === 'crashed' }, Math.random());
  slip = { lines, news: !record ? '' : had ? `New best. ${PILOTS[route]!.name} now brings ${num(wage(books, route))}, not ${num(was)}` : books.day === 1 ? 'A pilot can bring the same again, every time you fly' : `New best: ${num(books.best[route]!)}` };
  diary.trips[route]!++;
  if (had) diary.anyway++;
  if (how === 'crashed') diary.crashes++;
  if (how === 'quit') diary.quits++;
  if (affordable(books).length > 1) diary.torn++;
  here(diary, Date.now());
  diary.sittings.at(-1)!.trips++;
  save();
}
function travel(dt: number): void {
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
    landedAt = performance.now();
    moor();
  }
  screens();
}
const pause = (): void => {
  if (g.phase !== 'running' || voyage.stage !== 'run') return;
  g.pause();
  thumb.reset();
  held.clear();
  sound.rest();
  screens();
};

// ---- Touch and keys ----

const thumb = new Thumb((x, y) => g.flick(x, -y), () => undefined, (dx, dy, speed) => {
  const swing = 1 + Math.min(0.9, Math.max(0, speed - 420) / 1100);
  g.drag(dx * SLIDE * swing, -dy * SLIDE * (0.5 + swing * 0.5));
});
const flying = (): boolean => g.phase === 'running' && voyage.stage === 'run';
const button = (e: Event): HTMLElement | null => (e.target as Element | null)?.closest?.('button, a, #came') ?? null;
window.addEventListener('pointerdown', (e) => {
  touched = true;
  if (!button(e)) voyage.hurry();
  if (e.pointerType === 'mouse' && e.button !== 0) return;
  if (flying()) thumb.down(e.pointerId, e.clientX, e.clientY, e.timeStamp);
});
window.addEventListener('pointermove', (e) => thumb.move(e.pointerId, e.clientX, e.clientY, e.timeStamp));
window.addEventListener('pointerup', (e) => {
  thumb.up(e.pointerId, e.clientX, e.clientY, e.timeStamp);
  sound.wake();
});
window.addEventListener('pointercancel', () => thumb.reset());
const block = (e: Event): void => { if (e.cancelable) e.preventDefault(); };
document.addEventListener('touchmove', block, { passive: false });
document.addEventListener('touchstart', (e) => { if (!button(e)) block(e); }, { passive: false });
for (const type of ['gesturestart', 'gesturechange', 'dblclick', 'contextmenu', 'selectstart']) document.addEventListener(type, block, { passive: false });

/** The ship lands under a tapping thumb, so ignore presses for a moment. */
let landedAt = -Infinity;
const pressed = (id: string, act: (e: Event) => void): void => $(id).addEventListener('click', (e) => { if (performance.now() > landedAt + 450) act(e); });
pressed('yard', (e) => {
  if ((e.target as Element).closest('#came')) slip = null;
  const d = button(e)?.dataset, what = d?.buy as What | undefined;
  if (d?.fly !== undefined) return launch(Number(d.fly));
  if (what && books.coins >= cost(what)) {
    if (sure !== what) {
      sure = what;
      tick('flick');
    } else if (buy(books, what)) {
      const from = cityOf({ ...books, built: books.built.filter((b) => b !== what), hired: books.hired.map((h, i) => h && what !== `pilot${i}`), lit: books.lit && what !== 'tower' });
      sure = null;
      shown = books.coins;
      if (what === 'tower') slip = { lines: [], news: `The tower is lit, after ${books.day} trips. That is the whole test. Would you have kept going?` };
      diary.bought.push(`${what} (${books.day})`);
      save();
      view!.home?.set(from);
      view!.home?.wakeUp(from, cityOf(books));
      // Whatever your ship gained, it wears at once.
      g.prepare(route, fitOf(books), seed);
      view!.reset(g);
      voyage.park(g);
      tick('fusion');
      buzz.play('win');
    }
  } else sure = null;
  yard();
});
pressed('more', () => { menu = true; sure = null; screens(); });
pressed('back', () => { menu = wiping = false; screens(); });
let wiping = false;
const wipeText = (): void => { $('restart').textContent = wiping ? 'Tap again to lose everything here' : 'Start the harbour again'; };
wipeText();
pressed('restart', () => {
  if (wiping) {
    books = newBooks();
    diary = newDiary();
    here(diary, Date.now());
    route = shown = 0;
    slip = HELLO;
    menu = false;
    save();
    moor();
  }
  wiping = !wiping;
  wipeText();
});
pressed('copy', () => {
  const done = (ok: boolean): void => {
    $('copy').textContent = ok ? 'Copied' : 'Copying is blocked. Take a screenshot';
    setTimeout(() => ($('copy').textContent = 'Copy how it went'), 2500);
  };
  if (navigator.clipboard) navigator.clipboard.writeText(tell(diary, books.coins, books.lit)).then(() => done(true), () => done(false));
  else done(false);
});
for (const id of ['mute', 'hush']) pressed(id, () => {
  store.data.sounds = !store.data.sounds;
  store.write();
  screens();
});
pressed('pause', pause);
pressed('again', () => {
  g.resume();
  sinceResume = 0;
  screens();
});
pressed('home', () => {
  if (g.phase !== 'paused') return;
  finish('quit');
  voyage.leave(g);
  g.phase = 'ready';
  screens();
});
const KEYS: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1], a: [-1, 0], d: [1, 0], w: [0, 1], s: [0, -1] };
window.addEventListener('keydown', (e) => {
  if (KEYS[e.key]) held.add(e.key);
  else if (e.key === 'p' || e.key === 'Escape') pause();
  else if (e.key === ' ' && flying()) g.flick([...held].reduce((n, k) => n + KEYS[k]![0], 0) || 1, 0);
});
window.addEventListener('keyup', (e) => held.delete(e.key));
const leave = (): void => {
  pause();
  sound.rest();
  save();
};
document.addEventListener('visibilitychange', () => { if (document.hidden) leave(); });
window.addEventListener('pagehide', leave);
window.addEventListener('blur', leave);

// ---- Numbers on the glass ----

let power = 0, grewAt = -9;
const arc = (from: number, to: number, r: number): string => {
  const at = (a: number): string => `${(Math.cos((a * Math.PI) / 180) * r).toFixed(1)} ${(Math.sin((a * Math.PI) / 180) * r).toFixed(1)}`;
  return `M${at(from)}A${r} ${r} 0 0 ${to > from ? 1 : 0} ${at(to)}`;
};
function glass(dt: number): void {
  const root = $('tags'), on = voyage.stage === 'run' && !g.homeward, list: { text: string; colour: string; cls: string; x: number; y: number; size: number }[] = [];
  $('ring').toggleAttribute('hidden', !on);
  ($('way').firstElementChild as HTMLElement).style.transform = `scaleX(${g.done.toFixed(3)})`;
  html($('hold').lastElementChild as HTMLElement, num(g.carried));
  if (on) {
    for (const p of g.pickups) {
      const d = p.s - g.s, at = !p.gone && d > -2 && d < 240 && !g.realm?.hides?.(g, p.y) ? view!.glass(p.s, p.x, p.y) : null;
      if (at) list.push({ text: `${p.kind === 'double' ? '' : p.kind === 'light' ? COIN : drawing(p.kind)}${g.worth(p)}`, colour: `#${PICKUPS[p.kind].colour.toString(16).padStart(6, '0')}`, cls: p.count >= 5 || p.kind === 'double' ? 'most' : '', x: at.x, y: at.y, size: Math.min(1.9, Math.max(0.62, 58 / at.away)) * (1 + p.pop * 0.55) });
    }
    const ship = view!.glass(g.s, g.x, g.y), me = view!.glass(g.s, g.x, g.y - 2.3), each = 72 / g.most;
    if (ship) {
      html($('ring'), `<path class="whole" d="${arc(-0.1, -180, 124)}${arc(180, 0, 124)}"/>${Array.from({ length: g.most }, (_, i) => `<path class="${i < g.hull ? `shield${g.hull === 1 ? ' last' : ''}` : 'gone'}" d="${arc(144 + i * each + 2.5, 144 + (i + 1) * each - 2.5, 124)}"/>`).join('')}`);
      $('ring').style.transform = `translate(${Math.min(app.clientWidth - 104, Math.max(104, ship.x)).toFixed(1)}px, ${ship.y.toFixed(1)}px) translate(-50%, -50%)`;
    }
    if (g.firepower !== power) {
      power = g.firepower;
      grewAt = g.time;
    }
    if (me && g.time - grewAt < 1.1 && g.time > 1) list.push({ text: `${drawing('guns')}${short(g.firepower)}`, colour: '#ffb14a', cls: 'mine', x: me.x, y: me.y, size: 0.62 * (1 + 0.7 * Math.max(0, 1 - (g.time - grewAt) * 3)) });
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
  const word = g.words.splice(0).at(-1), say = $('say');
  if (word) {
    say.textContent = word.text;
    say.className = word.good ? 'on' : 'on bad';
    sayLeft = 1.6;
  } else if (sayLeft > 0 && (sayLeft -= dt) <= 0) say.className = '';
  hintAt += dt;
  html($('hint'), on && books.day < 3 ? g.hints[Math.floor(hintAt / 4.5)] ?? '' : '');
}
/** Your money runs up as it is counted. */
let counted = 0;
function count(dt: number): void {
  if (shown < books.coins) {
    const was = shown;
    shown = Math.min(books.coins, shown + Math.max(1, (books.coins - shown) * Math.min(1, dt * 3.2)));
    if (Math.floor(counted * 9) !== Math.floor((counted += dt) * 9) && shown > was) tick('shard', Math.floor(counted * 9) % 9);
  } else counted = 0;
  html($('purse').lastElementChild as HTMLElement, num(Math.floor(shown)));
}

// ---- Run ----

const fail = (title: string, text: string): void => {
  $('yard').hidden = true;
  $('menu').hidden = false;
  $('menu').querySelector('h2')!.textContent = title;
  $('lead').textContent = text;
  for (const el of $('menu').querySelectorAll<HTMLElement>('button')) el.hidden = true;
};
async function main(): Promise<void> {
  enableOffline(() => !touched);
  const made = await createGraphics($('stage'), params.has('webgl2')), post = new Post(made.renderer);
  let lost = false;
  onGraphicsLost(made, () => {
    lost = true;
    save();
    fail('Graphics stopped', 'Tap to reload');
    window.addEventListener('pointerup', () => location.reload(), { once: true });
  });
  view = new View(made.renderer, post, 'core', true, true);
  view.voyage = voyage;
  const fit = (): void => view!.resize(Math.max(1, app.clientWidth), Math.max(1, app.clientHeight));
  fit();
  new ResizeObserver(fit).observe(app);
  if (params.has('debug')) Object.assign(window, { __game: g, __voyage: voyage, __view: view, __books: () => books, __diary: () => diary, __set: (o: Partial<Books>) => { Object.assign(books, o); shown = books.coins; save(); moor(); }, __launch: launch });
  here(diary, Date.now());
  save();
  let last = performance.now(), owed = 0, rest = 0, frames = 0, since = last, noted = last, phase = '';
  made.renderer.setAnimationLoop((now: number): void => {
    const gap = Math.max(0, now - last);
    last = now;
    if (lost || !view) return;
    const dt = Math.abs(gap / 1000 - STEP) < STEP * 0.3 ? STEP : Math.min(0.1, gap / 1000), was = g.phase, away = voyage.stage !== 'run';
    if (was === 'running') {
      sinceResume += dt;
      hold = Math.max(0, hold - dt);
      rest -= dt;
      if (hold === 0) owed += dt * Math.min(1, 0.25 + sinceResume);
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
    if (away) travel(dt);
    if (now - since >= 500) {
      html($('fps'), was === 'running' && store.data.showFps ? `${Math.round((frames * 1000) / (now - since))} fps` : '');
      frames = 0;
      since = now;
    }
    if (now - noted > 5000 && !document.hidden) {
      noted = now;
      here(diary, Date.now());
      save();
    }
    if (g.phase !== phase) {
      phase = g.phase;
      owed = 0;
      thumb.reset();
      if (phase === 'won' || phase === 'lost') {
        landedAt = now + 300;
        sound.rest(2600);
        finish(phase === 'won' ? 'home' : 'crashed');
        if (phase === 'lost') voyage.fall(g);
        else voyage.land(g);
      }
      screens();
    }
    if (rest <= 0 && g.effects.some((e) => (e.kind === 'hurt' && e.size === 1) || e.kind === 'smash' || (e.kind === 'grab' && e.size >= 4))) {
      hold = g.effects.some((e) => e.kind === 'hurt' && e.size === 1) ? 0.12 : 0.06;
      rest = 0.4;
    }
    for (const e of g.effects) if (e.kind === 'hurt' && e.size === 1) buzz.play(g.last ? 'last' : 'hurt');
    if (voyage.stage === 'city') count(dt);
    sound.feed([...cues.hear(g, now / 1000), ...(view.home?.hear() ?? []), ...extra.splice(0)], { pace: g.speed / 80, boost: g.rolling > 0 ? 1 : 0, danger: Math.min(1, 0.3 + g.heat * 0.25), flying: g.phase === 'running' || (away && voyage.stage !== 'city'), music: g.phase === 'running', deep: g.realm?.muffled?.(g) ?? 0 }, dt);
    if (g.phase !== 'paused') view.draw(g, dt, g.phase === 'running' || (away && voyage.stage !== 'city'));
    // After drawing, so the numbers sit exactly on their prizes.
    glass(was === 'running' ? dt : 0);
    g.effects.length = 0;
  });
  moor();
  document.body.dataset.ready = '1';
}
main().catch((error: unknown) => {
  console.error(error);
  fail('This browser can’t run the test', 'Try the latest Safari or Chrome');
});
