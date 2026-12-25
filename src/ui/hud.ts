import type { Game } from '../sim/game';
import type { ControlMode } from '../sim/tuning';

const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;

const HOW: Record<ControlMode, string> = {
  combo: 'Flick to snap to a track. Slide to glide anywhere, even between tracks.',
  flick: 'Flick up, down, left or right to change position.',
  drag: 'Slide your thumb to steer. Flick and let go to dash through danger.',
};

const metres = (n: number): string => n.toLocaleString('en-GB');

export class Hud {
  readonly score = $('score');
  readonly pause = $<HTMLButtonElement>('pause');
  readonly modes = [...document.querySelectorAll<HTMLButtonElement>('#modes button')];
  private readonly distance = $('distance-value');
  private readonly best = $('best');
  private readonly fps = $('fps');
  private readonly fork = $('fork');
  private readonly sides = [...document.querySelectorAll<HTMLElement>('#fork .side')];
  private readonly screen = $('screen');
  private shown = { distance: -1, best: -1, side: 0, forkOn: false };

  update(game: Game, best: number): void {
    const s = this.shown;
    if (game.distance !== s.distance) this.distance.textContent = metres((s.distance = game.distance));
    const top = Math.max(best, game.distance);
    if (top !== s.best) this.best.textContent = `Best ${metres((s.best = top))} m`;
    const forkOn = game.forkAhead && game.phase !== 'crashed';
    if (forkOn !== s.forkOn) this.fork.hidden = !(s.forkOn = forkOn);
    if (forkOn) {
      const side = game.likelyRoute;
      if (side !== s.side) {
        s.side = side;
        for (const e of this.sides) e.classList.toggle('on', Number(e.dataset.side) === side);
      }
    }
  }

  setFps(text: string): void {
    this.fps.textContent = text;
  }

  showScreen(game: Game, newBest: boolean): void {
    const { phase, mode } = game;
    this.screen.classList.toggle('off', phase === 'running');
    this.pause.hidden = phase !== 'running';
    if (phase === 'running') return;
    const text = {
      ready: ['Untitled Flight', '', 'Tap to fly'],
      paused: ['Paused', '', 'Tap to carry on'],
      crashed: [`${metres(game.distance)} m`, newBest ? 'New best' : '', 'Tap to fly again'],
    }[phase];
    $('title').textContent = text[0]!;
    $('result').textContent = text[1]!;
    $('prompt').textContent = text[2]!;
    $('how').textContent = HOW[mode];
    for (const b of this.modes) b.setAttribute('aria-pressed', String(b.dataset.mode === mode));
  }

  fail(title: string, message: string): void {
    this.screen.classList.remove('off');
    $('title').textContent = title;
    $('result').textContent = '';
    $('prompt').textContent = message;
    $('modes').hidden = true;
    $('how').textContent = '';
  }
}
