import type { Game } from '../sim/game';
import { FUSIONS, OFFERS, pathLevel, PATHS, type FusionId, type PathId, type UpgradeId } from '../sim/upgrades';
import { icon, pathStyle, pips } from './icons';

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
  private readonly level = $('level').querySelector('strong')!;
  private readonly gold = $('gold').querySelector('span')!;
  private readonly hint = $('hint');
  private readonly powers = $('powers');
  private readonly calm = matchMedia('(prefers-reduced-motion: reduce)');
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

  update(game: Game, dt: number, teach: boolean): void {
    const { combat } = game;
    const alive = game.phase !== 'crashed';
    this.when('pause', game.phase === 'running', (on) => (this.pause.hidden = !on));
    this.when('distance', game.distance, (n) => (this.distance.textContent = metres(n)));
    this.when('shields', `${game.shields}/${game.maxShields}`, () => {
      const n = game.shields;
      this.shields.setAttribute('aria-label', `${n} of ${game.maxShields} shields`);
      this.shields.replaceChildren(...Array.from({ length: game.maxShields }, (_, i) => {
        const gem = document.createElement('b');
        gem.className = i < n ? 'gem' : 'gem gone';
        return gem;
      }));
      this.shields.classList.toggle('last', n === 1);
    });
    this.showLevel(game);
    this.showPowers(game);

    const forkOn = game.forkAhead && alive;
    this.when('fork', forkOn, (on) => (this.fork.hidden = !on));
    if (forkOn) {
      this.when('side', game.likelyRoute, (side) => {
        for (const e of this.sides) e.classList.toggle('on', Number(e.dataset.side) === side);
      });
    }

    // Until your first level up, say what the green shards are for.
    this.when('hint', teach && game.phase === 'running' && !forkOn && !combat.boss && game.time > 1.5, (on) => (this.hint.hidden = !on));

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
    this.when('note', game.phase === 'running' && this.noteLeft > 0 && !forkOn, (on) => this.note.classList.toggle('on', on));
  }

  private showLevel(game: Game): void {
    const { combat, phase } = game;
    const choosing = phase === 'choosing';
    this.when('level', combat.level, (n) => (this.level.textContent = `Lv ${n}`));
    this.when('gold', combat.gold, (n) => (this.gold.textContent = metres(n)));
    this.when('meter', choosing || combat.owed > 0 ? 1 : combat.shards / combat.shardsNeeded, (n) => {
      this.meter.style.transform = `scaleX(${n})`;
      this.meter.parentElement!.classList.toggle('full', n === 1);
      // A small bounce ties the shard you just caught to this bar.
      if (n > 0 && phase === 'running' && !this.calm.matches) {
        this.level.animate([{ transform: 'scale(1.22)' }, { transform: 'none' }], { duration: 180, easing: 'ease-out' });
      }
    });
  }

  /** A ring for each power-up now running. It empties as time runs out. */
  private showPowers(game: Game): void {
    const { powers } = game.combat;
    this.when('powers', powers.map((p) => p.kind + p.count).join(), () => {
      this.powers.innerHTML = powers.map((p) =>
        `<div>${icon(p.kind)}<svg class="ring" viewBox="0 0 48 48"><circle cx="24" cy="24" r="21"/><circle class="left" cx="24" cy="24" r="21" pathLength="1"/></svg>${p.count > 1 ? `<span>x${p.count}</span>` : ''}</div>`).join('');
      for (const p of powers) this.shown.delete(`power ${p.kind}`);
    });
    powers.forEach((p, i) => {
      // Fifty small steps look smooth and cost far less than one a frame.
      this.when(`power ${p.kind}`, Math.ceil((p.left / p.full) * 50) / 50, (n) => {
        this.powers.children[i]!.querySelector<SVGElement>('.left')!.style.strokeDashoffset = `${1 - n}`;
      });
    });
  }

  setFps(text: string): void {
    this.when('fps', text, (t) => (this.fps.textContent = t));
  }

  /** `best` is what there was to beat, so not counting the run just ended. */
  showScreen(game: Game, newBest: boolean, best: number): void {
    const { phase, combat } = game;
    const inFlight = phase === 'running' || phase === 'choosing';
    this.screen.classList.toggle('off', inFlight);
    this.screen.dataset.phase = phase;
    if (inFlight) {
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
      ? [[clock(game.time), 'Time'], [metres(combat.kills), 'Kills'], [combat.level, 'Level']]
        .map(([n, name]) => `<div><strong>${n}</strong><span>${name}</span></div>`).join('')
      : '';
    this.showBuild(phase === 'ready' ? [] : owned(game), game);
  }

  private showBuild(ids: UpgradeId[], game: Game): void {
    const { levels } = game.combat;
    const fused = fusions(game);
    const build = $('build');
    build.setAttribute('aria-label', [...fused, ...ids.map((id) => `${OFFERS[id].name} ${levels[id]}`)].join(', '));
    const paths = (Object.keys(PATHS) as PathId[]).filter((p) => pathLevel(levels, p) > 0);
    const many = ids.length > 8;
    build.classList.toggle('many', many);
    // Even rows, so no picture is left alone on the last one.
    const most = many ? 6 : 5;
    const columns = Math.ceil(ids.length / Math.ceil(ids.length / most));
    build.innerHTML = ids.length === 0 ? '' :
      `<div class="kit" style="--columns:${columns};--most:${most}">${ids.map((id) => `<div ${pathStyle(OFFERS[id].path)}>${icon(id)}<span>${OFFERS[id].name}</span>${pips(levels[id])}</div>`).join('')}</div>` +
      `<div class="paths">${paths.map((p) => `<span ${pathStyle(p)}><b class="gem"></b>${PATHS[p].name} ${pathLevel(levels, p)}</span>`).join('')}</div>` +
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
