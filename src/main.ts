import './style.css';
import { enableOffline } from './platform/offline';
import { CRASH_TAIL_MS, Sound } from './platform/sound';
import { SaveStore } from './platform/storage';
import { capture } from './render/capture';
import { HitStop } from './render/hitstop';
import { createGraphics, onGraphicsLost } from './render/renderer';
import { View } from './render/view';
import { Game, STEP_SECONDS } from './sim/game';
import { GestureReader, type GestureEvent } from './sim/gesture';
import type { ControlMode } from './sim/tuning';
import { Hud } from './ui/hud';
import { LevelUp, REROLL, settle } from './ui/levelup';
import { Panel } from './ui/panel';

const params = new URLSearchParams(location.search);
const fixedSeed = params.has('seed') ? Number(params.get('seed')) >>> 0 : null;
const HOLD_MS = 1000;
/** Ignore the tail end of whatever you were doing when you crashed. */
const RESTART_GUARD_MS = 200;

const newSeed = (): number => fixedSeed ?? (Math.random() * 2 ** 32) >>> 0;

const store = new SaveStore(() => window.localStorage);
const save = store.data;
const hud = new Hud();
const sound = new Sound(save);
const game = new Game(newSeed(), save.mode, save.tuning);
const app = document.getElementById('app')!;

let started = false;
let touched = false;
let newBest = false;
/** What there was to beat on the run that just ended. */
let bestBefore = 0;
let crashedAt = 0;
let dirty = true;
let lastTouchWasSwipe = false;
/** Seconds since the last level up. The game eases back to full speed. */
let sinceChoice = Infinity;

const showState = (): void => {
  hud.showScreen(game, newBest, game.phase === 'crashed' ? bestBefore : save.best[game.mode]);
  dirty = true;
};

const hitStop = new HitStop();

const startRun = (): void => {
  hitStop.reset();
  newBest = false;
  sinceChoice = Infinity;
  game.start(newSeed());
  showState();
};

const pause = (): void => {
  if (game.phase !== 'running') return;
  game.pause();
  sound.rest();
  gestures.reset();
  showState();
};

const choose = (index: number): void => {
  if (game.phase !== 'choosing') return;
  if (index === REROLL) {
    game.reroll();
    return;
  }
  game.choose(index);
  sinceChoice = 0;
  gestures.reset();
  if (!save.taught) {
    save.taught = true;
    store.write();
  }
  showState();
  allowSound();
};
const levelUp = new LevelUp(choose);

/** A tap or short swipe on an open screen moves the game on. */
const advance = (startedAt: number): void => {
  if (!started || panel?.isOpen) return;
  if (game.phase === 'crashed') {
    if (startedAt >= crashedAt + RESTART_GUARD_MS) startRun();
  } else if (game.phase === 'ready') startRun();
  else if (game.phase === 'paused') {
    game.resume();
    showState();
  }
};

const onGesture = (e: GestureEvent): void => {
  if (e.type === 'touch') game.touchStart();
  else if (e.type === 'flick') game.flick(e.dx, e.dy, e.quick);
  else if (e.type === 'steer') game.steer(e.dx, e.dy);
  else {
    lastTouchWasSwipe = e.type === 'swipeEnd';
    // A swipe restarts after a crash too, because thumbs are rarely still.
    if (e.type === 'tap' || game.phase === 'crashed') advance(e.startedAt);
  }
};
const gestures = new GestureReader(() => ({ mode: game.mode, tuning: game.tuning }), onGesture);

let panel: Panel | null = null;

// ---- Touch ----

const probe = document.createElement('div');
probe.style.cssText = 'position:fixed;bottom:0;height:env(safe-area-inset-bottom,0px);width:0;visibility:hidden';
document.body.append(probe);
/** Read when the layout changes, since measuring on every touch is wasteful. */
let homeArea = 0;

const inPanel = (e: Event): boolean => (e.target as Element | null)?.closest?.('#panel') != null;
const onButton = (e: Event): boolean => (e.target as Element | null)?.closest?.('button, a') != null;

/** Phones only start audio during a real touch, so ask at the end of each one. */
const allowSound = (): void => {
  if (game.phase === 'running') sound.wake();
};
window.addEventListener('touchend', allowSound);

let hold = { id: -1, timer: 0, x: 0, y: 0 };
const endHold = (): void => {
  clearTimeout(hold.timer);
  hold.id = -1;
};

window.addEventListener('pointerdown', (e) => {
  if (inPanel(e) || (e.pointerType === 'mouse' && e.button !== 0)) return;
  touched = true;
  // Buttons on a card are only buttons. In flight, a flick may start on one.
  if ((onButton(e) && game.phase !== 'running') || game.phase === 'choosing') return;
  const used = gestures.down(e.pointerId, e.clientX, e.clientY, e.timeStamp, { height: app.clientHeight, homeArea });
  const r = hud.score.getBoundingClientRect();
  if (used && started && e.clientX <= r.right && e.clientY <= r.bottom) {
    endHold();
    hold = {
      id: e.pointerId, x: e.clientX, y: e.clientY,
      timer: window.setTimeout(() => {
        endHold();
        pause();
        gestures.reset();
        panel?.open();
      }, HOLD_MS),
    };
  }
});
window.addEventListener('pointermove', (e) => {
  gestures.move(e.pointerId, e.clientX, e.clientY, e.timeStamp);
  if (e.pointerId === hold.id && Math.hypot(e.clientX - hold.x, e.clientY - hold.y) > 12) endHold();
});
window.addEventListener('pointerup', (e) => {
  if (e.pointerId === hold.id) endHold();
  lastTouchWasSwipe = false;
  gestures.up(e.pointerId, e.clientX, e.clientY, e.timeStamp);
  allowSound();
});
window.addEventListener('pointercancel', (e) => {
  if (e.pointerId === hold.id) endHold();
  gestures.cancel(e.pointerId);
});

// Stop iOS scrolling, zooming, selecting and showing its magnifier.
const block = (e: Event): void => {
  if (!inPanel(e) && e.cancelable) e.preventDefault();
};
document.addEventListener('touchmove', block, { passive: false });
document.addEventListener('touchstart', (e) => { if (!onButton(e)) block(e); }, { passive: false });
for (const type of ['gesturestart', 'gesturechange', 'dblclick', 'contextmenu', 'selectstart']) {
  document.addEventListener(type, block, { passive: false });
}

hud.pause.addEventListener('click', (e) => {
  // A flick that began on this button was a flick, not a press.
  if (e.detail !== 0 && lastTouchWasSwipe) return;
  pause();
});

const setMode = (mode: ControlMode): void => {
  save.mode = mode;
  store.write();
  game.setMode(mode);
  showState();
};

window.addEventListener('keydown', (e) => {
  if (panel?.isOpen) {
    if (e.key === 'Escape') panel.close();
    return;
  }
  if (game.phase === 'choosing') {
    if (['1', '2', '3'].includes(e.key)) levelUp.press(Number(e.key) - 1, e.timeStamp);
    else if (e.key === 'r') levelUp.press(REROLL, e.timeStamp);
    return;
  }
  const arrow = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] } as Record<string, [number, number]>)[e.key];
  if (arrow && !e.repeat) game.flick(...arrow);
  else if (e.key === 'p' || e.key === 'Escape') pause();
  else if ((e.key === ' ' || e.key === 'Enter') && !onButton(e)) advance(Infinity);
  allowSound();
});

// ---- Leaving the app ----

const leave = (): void => {
  pause();
  // The crash card may still be ringing out. A level up stays as it is.
  sound.rest();
};
document.addEventListener('visibilitychange', () => { if (document.hidden) leave(); });
window.addEventListener('pagehide', leave);
window.addEventListener('blur', leave);
const sideways = matchMedia('(orientation: landscape) and (max-height: 500px) and (pointer: coarse)');
sideways.addEventListener('change', () => { if (sideways.matches) pause(); });

// ---- Run ----

async function main(): Promise<void> {
  enableOffline(() => !touched);
  const graphics = await createGraphics(document.getElementById('stage')!, params.has('webgl2'));
  const view = new View(graphics.renderer, { polish: true });

  const readyAt = performance.now();
  onGraphicsLost(graphics, () => {
    started = false;
    pause();
    if (graphics.name === 'WebGPU' && performance.now() - readyAt < 3000) {
      // WebGPU says it works here but doesn't. Switch to WebGL2.
      params.set('webgl2', '');
      location.replace(`${location.pathname}?${params}`);
      return;
    }
    // iOS can take graphics memory back while the app is away.
    hud.fail('Graphics stopped', 'Tap to reload');
    window.addEventListener('pointerup', () => location.reload(), { once: true });
  });

  let fps = 0;
  let slowest = 0;
  panel = new Panel(document.getElementById('panel')!, {
    save,
    graphics: graphics.name,
    onChange: () => { store.write(); dirty = true; },
    onClose: showState,
    onRestart: startRun,
    onMode: setMode,
    report: () => ({
      build: __BUILD__, mode: game.mode, seed: game.course.seed, graphics: graphics.name,
      screen: `${app.clientWidth}x${app.clientHeight}@${window.devicePixelRatio}`,
      lastFps: fps, slowestFrameMs: slowest, best: save.best,
    }),
  });

  const fit = (): void => {
    homeArea = probe.getBoundingClientRect().height;
    view.resize(Math.max(1, app.clientWidth), Math.max(1, app.clientHeight));
    dirty = true;
  };
  new ResizeObserver(fit).observe(app);
  fit();

  let last = performance.now();
  let owed = 0;
  let frames = 0;
  let worst = 0;
  let since = last;

  let frozen = false;

  const frame = (now: number): void => {
    const gap = Math.max(0, now - last);
    last = now;
    // After a long stall, slow down for a moment instead of leaping ahead.
    const dt = Math.min(0.1, gap / 1000);

    if (game.phase === 'running') {
      sinceChoice += dt;
      if (!frozen) owed += dt * settle(sinceChoice);
      while (owed >= STEP_SECONDS && game.phase === 'running') {
        game.step();
        owed -= STEP_SECONDS;
      }
      if ((game.phase as string) === 'crashed') {
        owed = 0;
        crashedAt = now;
        bestBefore = save.best[game.mode];
        newBest = store.record(game.mode, game.distance);
        gestures.reset();
        showState();
        sound.rest(CRASH_TAIL_MS);
      }
      if ((game.phase as string) === 'choosing') {
        owed = 0;
        endHold();
        gestures.reset();
        showState();
      }
      frames++;
      worst = Math.max(worst, gap);
      if (now - since >= 500) {
        fps = Math.round((frames * 1000) / (now - since));
        slowest = Math.round(worst);
        hud.setFps(save.showFps ? `${fps} fps` : '');
        frames = worst = 0;
        since = now;
      }
    } else {
      frames = worst = 0;
      since = now;
    }

    // Drawing empties the list of effects, so listen to them first.
    frozen = hitStop.frame(game.combat.effects, dt);
    sound.update(game, dt);
    levelUp.show(game.phase === 'choosing' ? game.combat : null, now);
    hud.update(game, dt, !save.taught);
    // Nothing moves while paused, so save battery.
    if (started && (dirty || game.phase === 'running' || game.phase === 'crashed')) {
      dirty = false;
      view.draw(game, game.phase === 'running' ? owed / STEP_SECONDS : 1, dt, save.showAim);
    }
  };

  if (params.has('debug')) {
    Object.assign(window, {
      __capture: () => capture(graphics, () => view.draw(game, 1, 0, save.showAim)),
    });
  }

  started = true;
  showState();
  await graphics.renderer.setAnimationLoop(frame);
}

main().catch(() => hud.fail('Untitled Flight', 'Graphics could not start on this device.'));

if (params.has('debug')) Object.assign(window, { __game: game });
