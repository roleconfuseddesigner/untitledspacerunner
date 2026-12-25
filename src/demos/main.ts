import '../style.css';
import './demos.css';
import { enableOffline } from '../platform/offline';
import { Sound } from '../platform/sound';
import { SaveStore } from '../platform/storage';
import { capture } from '../render/capture';
import { Post } from '../render/post';
import { createGraphics, onGraphicsLost, type Graphics } from '../render/renderer';
import { Thumb } from '../roam/thumb';
import { settle, TapGuard } from '../ui/levelup';
import { DemoCues } from './cues';
import { STEP, TRAITS, type Flight } from './flight';
import { Streak } from './streak';
import { Tail } from './tail';
import { View } from './view';
import { Wake } from './wake';
import { Wear } from './wear';

// Four rough games on one flight. Pick one, play, pick another.

const DEMOS: { id: string; name: string; text: string; colour: string; make: () => Flight }[] = [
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
const store = new SaveStore(() => window.localStorage);
const sound = new Sound(store.data);
const cues = new DemoCues();
const guard = new TapGuard();
const app = $('app');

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
const saveKept = (g: Wake): void => { try { localStorage.setItem(KEPT, JSON.stringify(g.kept)); } catch { /* Private browsing. It still works for this visit. */ } };

// ---- Screens ----

$('list').innerHTML = DEMOS.map((d, i) => `<button type="button" data-demo="${i}" style="--c:${d.colour}"><strong>${i + 1}. ${d.name}</strong><span>${d.text}</span></button>`).join('');

function screens(): void {
  const p = game?.phase ?? 'ready';
  $('menu').hidden = current >= 0;
  $('play').classList.toggle('off', current < 0);
  $('ask').hidden = p !== 'choosing';
  $('end').hidden = current < 0 || !(p === 'won' || p === 'lost' || p === 'paused');
  $('mute').textContent = store.data.sounds ? 'Sound: on' : 'Sound: off';
  if (!game) return;
  if (p === 'paused' || p === 'won' || p === 'lost') {
    $('end').querySelector('h2')!.textContent = p === 'paused' ? 'Paused' : p === 'won' ? 'You made it' : 'Run over';
    $('end').querySelector('p')!.textContent = p === 'paused' ? DEMOS[current]!.text : game.ending();
    $('again').textContent = p === 'paused' ? 'Carry on' : 'Again';
  }
  const c = game.choice;
  if (p !== 'choosing' || !c) return;
  const ask = $('ask');
  ask.className = c.style;
  ask.querySelector('h2')!.textContent = c.title;
  ask.querySelector('p')!.textContent = c.note;
  const hex = (n: number): string => `#${n.toString(16).padStart(6, '0')}`;
  const card = (i: number): string => `<button type="button" data-pick="${i}" style="--c:${hex(c.options[i]!.colour)}"><strong>${c.options[i]!.name}</strong>${c.options[i]!.text ? `<span>${c.options[i]!.text}</span>` : ''}</button>`;
  ask.querySelector('div')!.innerHTML = c.style === 'line' && game instanceof Tail
    ? c.options.map((_, i) => card(i) + (game instanceof Tail && game.mates[i] ? `<div class="ship" style="--c:${hex(TRAITS[game.mates[i]!.trait].colour)}">${TRAITS[game.mates[i]!.trait].name}</div>` : '')).join('')
    : c.options.map((_, i) => card(i)).join('');
  guard.open(performance.now());
}

function begin(i: number): void {
  if (!graphics || !post) return;
  if (i !== current) {
    current = i;
    game = DEMOS[i]!.make();
    if (game instanceof Wake) game.kept = loadKept();
    view = views[i] ??= new View(graphics.renderer, post, DEMOS[i]!.id);
    fit();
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
  current = -1;
  game = null;
  view = null;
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
const pick = (i: number): void => {
  if (game?.phase !== 'choosing') return;
  game.choose(i);
  sinceChoice = 0;
  thumb.reset();
  screens();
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
  shout.hidden = !(g instanceof Wake && g.shout >= 1 && g.runes.some((o) => !o.lit && o.s > g.s && o.s < g.s + 260));

  const word = g.words.splice(0).at(-1), say = $('say');
  if (word) {
    say.textContent = word.text;
    say.className = word.good ? 'on' : 'on bad';
    sayLeft = 1.6;
  } else if (sayLeft > 0 && (sayLeft -= dt) <= 0) say.className = '';
  // One hint at a time, early on, and then never again.
  hintAt += dt;
  const n = Math.floor(hintAt / 5.5);
  html($('hint'), hot.hidden || n > 0 ? g.hints[n] ?? '' : '');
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

  let last = performance.now(), owed = 0, hold = 0, rest = 0, frames = 0, since = last, shown = '';
  const frame = (now: number): void => {
    const gap = Math.max(0, now - last);
    last = now;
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
      }
      screens();
    }
    if (rest <= 0 && g.effects.some((e) => (e.kind === 'hurt' && e.size === 1) || e.kind === 'smash' || e.kind === 'cash' || e.kind === 'rune')) {
      hold = 0.06;
      rest = 0.4;
    }
    sound.feed(cues.hear(g, now / 1000), { pace: g.speed / 80, boost: g.boost > 0 || g.rolling > 0 ? 1 : 0, danger: g.foes.some((e) => e.kind === 'titan') ? 1 : 0.3 + g.done * 0.4, flying: g.phase === 'running', music: g.phase === 'running' || g.phase === 'choosing' }, dt);
    readout(g, was === 'running' ? dt : 0);
    if (g.phase !== 'paused') view.draw(g, g.phase === 'choosing' ? dt * 0.1 : dt, g.phase === 'running');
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
