import type { Game } from '../sim/game';
import { FUSIONS, MAX_LEVEL, OFFERS, type FusionId, type OfferId, type UpgradeId } from '../sim/upgrades';

const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;
const NOTE_SECONDS = 2;

const metres = (n: number): string => n.toLocaleString('en-GB');
const clock = (seconds: number): string => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;

const KILLED_BY = {
  wall: 'Hit a wall',
  swarm: 'Rammed by a swarm ship',
  shot: 'Shot down',
  beam: 'Caught in a beam',
} as const;

/** One small line drawing each, on a 24 by 24 grid. */
const ICONS: Record<OfferId, string> = {
  spread: 'M12 21V4M12 21 4 7M12 21l8-14M9.5 6.5 12 4l2.5 2.5M4 11V7l3.7 1.5M20 11V7l-3.7 1.5',
  rapid: 'm5 10 7-7 7 7M5 16l7-7 7 7M5 22l7-7 7 7',
  seeker: 'M4 21c0-7 2-11 8-12.5M16.5 3 21 7.5 16.5 12 12 7.5zM16.5 7.400v.2',
  drone: 'm12 4 4 10-4-2.5L8 14zM4 13l2.5 2.5L4 18l-2.5-2.5zM20 13l2.5 2.5L20 18l-2.5-2.5z',
  ram: 'm12 3 7 13-7-4-7 4zM2 21h6M16 21h6M11 20l2 2',
  boost: 'm12 2 4.5 7-4.5 7-4.5-7zM12 19v3M7 16v4M17 16v4',
  repair: 'm12 2 10 10-10 10L2 12zM12 8v8M8 12h8',
};
const icon = (id: OfferId): string => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${ICONS[id]}"/></svg>`;
/** A row of diamonds: how many you have, out of the most you can have. */
const pips = (n: number): string => `<span class="pips">${Array.from({ length: MAX_LEVEL }, (_, i) => `<b class="gem${i < n ? '' : ' gone'}"></b>`).join('')}</span>`;

const owned = (game: Game): UpgradeId[] => (Object.keys(game.combat.levels) as UpgradeId[]).filter((id) => game.combat.levels[id] > 0);
const fusions = (game: Game): string[] => (Object.keys(FUSIONS) as FusionId[]).filter((f) => game.combat.fused(f)).map((f) => FUSIONS[f].name);

/** What there is to beat, said in the way most likely to earn one more run. */
export function chase(distance: number, best: number, newBest: boolean): string {
  if (newBest) return best > 0 ? `New best, up ${metres(distance - best)} m` : 'Your first best';
  const short = best - distance;
  if (short === 0) return 'Level with your best';
  return short <= Math.max(300, best * 0.3) ? `Only ${metres(short)} m off your best` : `Best ${metres(best)} m`;
}

export class Hud {
  readonly score = $('score');
  readonly pause = $<HTMLButtonElement>('pause');
  private readonly distance = $('distance-value');
  private readonly shields = $('shields');
  private readonly meter = $('meter').firstElementChild as HTMLElement;
  private readonly fps = $('fps');
  private readonly fork = $('fork');
  private readonly sides = [...document.querySelectorAll<HTMLElement>('#fork .side')];
  private readonly gate = $('gate');
  private readonly boss = $('boss');
  private readonly bossBar = $('boss').querySelector('i')!;
  private readonly note = $('note');
  private readonly screen = $('screen');
  private readonly title = $('title');
  private readonly wordmark = [...$('title').childNodes];
  private readonly shown = new Map<string, unknown>();
  private noteLeft = 0;

  /** Runs `apply` only when a value changes, as touching the page is slow. */
  private when<T>(key: string, value: T, apply: (value: T) => void): void {
    if (this.shown.get(key) === value) return;
    this.shown.set(key, value);
    apply(value);
  }

  update(game: Game, dt: number): void {
    const { combat } = game;
    const alive = game.phase !== 'crashed';
    this.when('distance', game.distance, (n) => (this.distance.textContent = metres(n)));
    this.when('shields', game.shields, (n) => {
      this.shields.setAttribute('aria-label', `${n} of ${game.maxShields} shields`);
      this.shields.replaceChildren(...Array.from({ length: game.maxShields }, (_, i) => {
        const gem = document.createElement('b');
        gem.className = i < n ? 'gem' : 'gem gone';
        return gem;
      }));
      this.shields.classList.toggle('last', n === 1);
    });
    this.when('meter', combat.owed > 0 ? 1 : combat.shards / combat.shardsNeeded, (n) => {
      this.meter.style.transform = `scaleX(${n})`;
      this.meter.parentElement!.classList.toggle('full', n === 1);
    });

    const forkOn = game.forkAhead && alive;
    this.when('fork', forkOn, (on) => (this.fork.hidden = !on));
    if (forkOn) {
      this.when('side', game.likelyRoute, (side) => {
        for (const e of this.sides) e.classList.toggle('on', Number(e.dataset.side) === side);
      });
    }

    const gate = alive && !forkOn ? combat.gate : null;
    this.when('gate', gate, () => this.showGate(gate, game));
    if (gate) {
      this.when('choice', game.column, (c) => [...this.gate.children].forEach((e, i) => e.classList.toggle('on', i === c + 1)));
    }

    const parts = combat.enemies.filter((e) => e.kind === 'pod' || e.kind === 'core');
    const bossOn = alive && parts.length > 0;
    this.when('boss', bossOn, (on) => (this.boss.hidden = !on));
    if (bossOn) {
      // Two arms, then the core. Broken arms count as empty.
      const pods = parts.filter((e) => e.kind === 'pod');
      const share = (e: { hp: number; maxHp: number }): number => Math.max(0, e.hp / e.maxHp);
      const core = parts.find((e) => e.kind === 'core');
      const left = pods.reduce((n, e) => n + share(e) * 0.25, 0) + (core ? share(core) * 0.5 : 0);
      this.when('bossLeft', Math.round(left * 200) / 200, (n) => (this.bossBar.style.transform = `scaleX(${n})`));
    }

    if (combat.notes.length > 0) {
      const n = combat.notes.splice(0).pop()!;
      this.note.querySelector('strong')!.textContent = n.title;
      this.note.querySelector('span')!.textContent = n.detail;
      this.noteLeft = NOTE_SECONDS;
    }
    if (game.phase === 'running') this.noteLeft -= dt;
    // The gate choices use the same space and matter more.
    this.when('note', game.phase === 'running' && this.noteLeft > 0 && !gate && !forkOn, (on) => this.note.classList.toggle('on', on));
  }

  private showGate(gate: Game['combat']['gate'], game: Game): void {
    this.gate.hidden = gate === null;
    if (!gate) return;
    this.shown.delete('choice');
    this.gate.innerHTML = gate.offers.map((id, i) => {
      const level = id === 'repair' ? 0 : game.combat.levels[id];
      const extra = gate.fusions[i] ? '<em>Fusion</em>' : level > 0 ? pips(level + 1) : '';
      return `<div>${icon(id)}<strong>${OFFERS[id].name}</strong><span>${OFFERS[id].effect}</span>${extra}</div>`;
    }).join('');
  }

  setFps(text: string): void {
    this.when('fps', text, (t) => (this.fps.textContent = t));
  }

  /** `best` is what there was to beat, so not counting the run just ended. */
  showScreen(game: Game, newBest: boolean, best: number): void {
    const { phase, combat } = game;
    this.screen.classList.toggle('off', phase === 'running');
    this.screen.dataset.phase = phase;
    this.pause.hidden = phase !== 'running';
    if (phase === 'running') {
      if (game.time === 0) this.noteLeft = 0;
      return;
    }
    const crashed = phase === 'crashed';
    if (phase === 'ready') {
      this.title.replaceChildren(...this.wordmark);
      this.title.setAttribute('aria-label', 'Untitled Flight');
    } else this.setTitle(crashed ? `${metres(game.distance)} m` : 'Paused');
    $('why').textContent = crashed ? KILLED_BY[game.lastHurt] : '';
    $('result').textContent = crashed ? chase(game.distance, best, newBest) : phase === 'ready' && best > 0 ? `Best ${metres(best)} m` : '';
    $('result').classList.toggle('new', crashed && newBest);
    $('prompt').textContent = { ready: 'Tap to fly', paused: 'Tap to carry on', crashed: 'Tap to fly again' }[phase];
    $('how').textContent = {
      ready: 'Flick to snap to a track. Slide to sweep your fire. Your guns fire by themselves.',
      paused: 'Hold the distance for sound and settings.',
      crashed: '',
    }[phase];
    $('stats').innerHTML = crashed
      ? [[clock(game.time), 'Time'], [metres(combat.kills), 'Kills'], [combat.upgradesTaken, 'Upgrades']]
        .map(([n, name]) => `<div><strong>${n}</strong><span>${name}</span></div>`).join('')
      : '';
    this.showBuild(phase === 'ready' ? [] : owned(game), game);
  }

  private showBuild(ids: UpgradeId[], game: Game): void {
    const { levels } = game.combat;
    const fused = fusions(game);
    const build = $('build');
    build.setAttribute('aria-label', [...fused, ...ids.map((id) => `${OFFERS[id].name} ${levels[id]}`)].join(', '));
    build.innerHTML = ids.length === 0 ? '' :
      `<div class="kit">${ids.map((id) => `<div>${icon(id)}<span>${OFFERS[id].name}</span>${pips(levels[id])}</div>`).join('')}</div>` +
      (fused.length ? `<div class="fused">${fused.map((name) => `<em>${name}</em>`).join('')}</div>` : '');
  }

  private setTitle(text: string): void {
    this.title.textContent = text;
    this.title.removeAttribute('aria-label');
  }

  fail(title: string, message: string): void {
    this.screen.classList.remove('off');
    this.screen.dataset.phase = 'failed';
    this.setTitle(title);
    $('prompt').textContent = message;
    for (const id of ['why', 'result', 'stats', 'build', 'how']) $(id).replaceChildren();
  }
}
