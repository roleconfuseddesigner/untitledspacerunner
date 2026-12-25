import '../style.css';
import './roam.css';
import { enableOffline } from '../platform/offline';
import { Sound } from '../platform/sound';
import { SaveStore } from '../platform/storage';
import { capture } from '../render/capture';
import { createGraphics, onGraphicsLost } from '../render/renderer';
import { settle } from '../ui/levelup';
import { RoamCues } from './cues';
import { RoamHud } from './hud';
import { Planet } from './planet';
import { Roam, STEP } from './roam';
import { loadCareer, loadSteering, saveCareer, saveSteering } from './save';
import { Thumb } from './thumb';
import { RoamView } from './view';

const params = new URLSearchParams(location.search);
const fixedSeed = params.has('seed') ? Number(params.get('seed')) >>> 0 : null;
const store = new SaveStore(() => window.localStorage);
const settings = store.data;
const sound = new Sound(settings);
const cues = new RoamCues();
const planet = new Planet();
const game = new Roam(planet, loadCareer());
const app = document.getElementById('app')!;

let view: RoamView | null = null;
let touched = false;
let overAt = 0;
let sinceChoice = Infinity;
const held = new Set<string>();

/** How far the ship flies for each pixel of slide. */
const STEERING = [{ name: 'calm', metres: 0.11 }, { name: 'normal', metres: 0.135 }, { name: 'sharp', metres: 0.18 }] as const;
let steering = loadSteering(STEERING.length, 1);
/** Holding a turn must out-turn the tightest canyon. */
const GLIDE = 0.98;

const hud = new RoamHud((i) => {
  if (game.phase !== 'choosing') return;
  game.choose(i);
  sinceChoice = 0;
  thumb.reset();
  refresh();
});

const refresh = (): void => hud.screen(game, settings.sounds, STEERING[steering]!.name);

const advance = (at: number): void => {
  if (!view) return;
  if (game.phase === 'paused') game.resume();
  else if (game.phase === 'ready' || ((game.phase === 'home' || game.phase === 'dead') && at > overAt + 500)) {
    game.start(fixedSeed ?? (Math.random() * 2 ** 32) >>> 0);
    view.reset(game);
    sinceChoice = Infinity;
  } else return;
  thumb.reset();
  refresh();
};

const pause = (): void => {
  game.pause();
  thumb.reset();
  held.clear();
  sound.rest();
  refresh();
};

const thumb = new Thumb((x, y) => {
  // Up on the glass is up in the air.
  game.dodge(x, -y);
}, advance, (dx, dy, speed) => {
  const k = STEERING[steering]!.metres;
  // Slow slides are precise. A fast swipe throws the ship further.
  const swing = 1 + Math.min(0.9, Math.max(0, speed - 420) / 1100);
  game.drag(dx * k * swing, -dy * k * (0.5 + swing * 0.5));
});

// ---- Touch and keys ----

const button = (e: Event): HTMLElement | null => (e.target as Element | null)?.closest?.('button, a') ?? null;
window.addEventListener('pointerdown', (e) => {
  if (e.pointerType === 'mouse' && e.button !== 0) return;
  touched = true;
  if (game.phase === 'choosing' || (button(e) && game.phase !== 'running')) return;
  // In flight a flick may start on a button. Only a still tap presses it.
  thumb.down(e.pointerId, e.clientX, e.clientY, e.timeStamp);
});
window.addEventListener('pointermove', (e) => thumb.move(e.pointerId, e.clientX, e.clientY, e.timeStamp));
window.addEventListener('pointerup', (e) => {
  thumb.up(e.pointerId, e.clientX, e.clientY, e.timeStamp);
  if (game.phase === 'running') sound.wake();
});
window.addEventListener('touchend', () => { if (game.phase === 'running') sound.wake(); });
window.addEventListener('pointercancel', () => thumb.reset());

const block = (e: Event): void => { if (e.cancelable) e.preventDefault(); };
document.addEventListener('touchmove', block, { passive: false });
document.addEventListener('touchstart', (e) => { if (!button(e)) block(e); }, { passive: false });
for (const type of ['gesturestart', 'gesturechange', 'dblclick', 'contextmenu', 'selectstart']) document.addEventListener(type, block, { passive: false });

/** A press that slid was steering. */
const pressed = (el: HTMLElement, act: () => void): void => {
  let from = { x: 0, y: 0 };
  el.addEventListener('pointerdown', (e) => (from = { x: e.clientX, y: e.clientY }));
  el.addEventListener('click', (e) => {
    if (e.detail === 0 || Math.hypot(e.clientX - from.x, e.clientY - from.y) < 14) act();
  });
};
pressed(hud.pause, () => { if (game.phase === 'running') pause(); });
pressed(hud.mute, () => {
  settings.sounds = !settings.sounds;
  store.write();
  refresh();
});

pressed(hud.steering, () => {
  steering = (steering + 1) % STEERING.length;
  saveSteering(steering);
  refresh();
});

const KEYS: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1], a: [-1, 0], d: [1, 0], w: [0, -1], s: [0, 1] };
const keyStick = (): { x: number; y: number } | null => {
  let x = 0, y = 0;
  for (const k of held) {
    x += KEYS[k]![0];
    y += KEYS[k]![1];
  }
  const n = Math.hypot(x, y);
  return n > 0 ? { x: x / n, y: y / n } : null;
};
window.addEventListener('keydown', (e) => {
  if (KEYS[e.key]) held.add(e.key);
  else if (e.repeat) return;
  else if (game.phase === 'choosing') {
    if ('123'.includes(e.key)) {
      game.choose(Number(e.key) - 1);
      sinceChoice = 0;
      refresh();
    }
  } else if (e.key === 'p' || e.key === 'Escape') { if (game.phase === 'running') pause(); }
  else if ((e.key === ' ' || e.key === 'Enter') && !button(e)) {
    const k = keyStick();
    if (game.phase !== 'running') advance(Infinity);
    else game.dodge(k?.x ?? 1, -(k?.y ?? 0));
  }
  if (game.phase === 'running') sound.wake();
});
window.addEventListener('keyup', (e) => held.delete(e.key));

const leave = (): void => {
  if (game.phase === 'running') pause();
  else sound.rest();
};
document.addEventListener('visibilitychange', () => { if (document.hidden) leave(); });
window.addEventListener('pagehide', leave);
window.addEventListener('blur', leave);

// ---- Run ----

async function main(): Promise<void> {
  enableOffline(() => !touched);
  const graphics = await createGraphics(document.getElementById('stage')!, params.has('webgl2'));
  const v = new RoamView(graphics.renderer, planet);
  const readyAt = performance.now();
  let lost = false;
  onGraphicsLost(graphics, () => {
    lost = true;
    if (graphics.name === 'WebGPU' && performance.now() - readyAt < 3000) {
      params.set('webgl2', '');
      location.replace(`${location.pathname}?${params}`);
      return;
    }
    if (game.phase === 'running') pause();
    view = null;
    hud.fail('Graphics stopped', 'Tap to reload');
    window.addEventListener('pointerup', () => location.reload(), { once: true });
  });
  const fit = (): void => v.resize(Math.max(1, app.clientWidth), Math.max(1, app.clientHeight));
  new ResizeObserver(fit).observe(app);
  fit();
  v.reset(game);

  let last = performance.now(), owed = 0, hold = 0, rest = 0;
  let frames = 0, since = last, fps = '';
  let shown: string = game.phase;
  const frame = (now: number): void => {
    if (lost) return;
    const gap = Math.max(0, now - last);
    last = now;
    // Screens tick a little early or late. Even that out, or some frames move twice and some not at all.
    const dt = Math.abs(gap / 1000 - STEP) < STEP * 0.3 ? STEP : Math.min(0.1, gap / 1000);
    const was = game.phase;
    if (was === 'running') {
      sinceChoice += dt;
      hold = Math.max(0, hold - dt);
      rest -= dt;
      if (hold === 0) owed += dt * settle(sinceChoice);
      const keys = keyStick();
      game.steer(thumb.stick ? { x: thumb.stick.x * GLIDE, y: 0 } : keys ? { x: keys.x, y: -keys.y } : null);
      while (owed >= STEP * 0.999 && game.phase === 'running') {
        game.step();
        owed -= STEP;
      }
      frames++;
    }
    if (now - since >= 500) {
      if (was === 'running') fps = settings.showFps ? `${Math.round((frames * 1000) / (now - since))} fps` : '';
      frames = 0;
      since = now;
    }
    if (game.phase !== shown) {
      shown = game.phase;
      owed = 0;
      thumb.reset();
      if (game.phase === 'home' || game.phase === 'dead') {
        overAt = now;
        saveCareer(game.career);
        sound.rest(2600);
      }
      refresh();
    }
    // A short freeze gives the biggest hits their weight.
    if (rest <= 0 && game.effects.some((e) => e.kind === 'hurt' || e.kind === 'smash' || e.kind === 'drive' || (e.kind === 'boom' && e.size > 3.5))) {
      hold = 0.05;
      rest = 0.45;
    }
    sound.feed(cues.hear(game, now / 1000), {
      pace: game.speed / 80, boost: game.drive > 0 || game.rolling > 0 ? 1 : 0, danger: Math.min(1, game.threat / 5),
      flying: game.phase === 'running', music: game.phase === 'running' || game.phase === 'choosing',
    }, dt);
    hud.cards(game, now);
    hud.update(game, v.camera, dt, fps);
    // Nothing moves while you choose or rest, so save battery.
    if (game.phase !== 'paused') v.draw(game, game.phase === 'choosing' ? dt * 0.12 : dt, game.phase === 'running');
  };
  if (params.has('debug')) {
    Object.assign(window, { __game: game, __view: v, __capture: () => capture(graphics, () => v.draw(game, 0, false)) });
  }
  view = v;
  refresh();
  graphics.renderer.setAnimationLoop(frame);
}

main().catch((error: unknown) => {
  console.error(error);
  hud.fail('This browser can’t run the game', 'Try the latest Safari or Chrome');
});
