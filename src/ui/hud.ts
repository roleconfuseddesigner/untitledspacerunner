import type { Game } from '../sim/game';
import { FUSIONS, OFFERS, type FusionId, type UpgradeId } from '../sim/upgrades';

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

function buildText(game: Game): string {
  const { combat } = game;
  const parts = (Object.keys(combat.levels) as UpgradeId[])
    .filter((id) => combat.levels[id] > 0)
    .map((id) => `${OFFERS[id].name} ${combat.levels[id]}`);
  const fusions = (Object.keys(FUSIONS) as FusionId[]).filter((f) => combat.fused(f)).map((f) => FUSIONS[f].name);
  return [...fusions, ...parts].join(' · ');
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
        const pip = document.createElement('i');
        pip.classList.toggle('gone', i >= n);
        return pip;
      }));
    });
    this.when('meter', combat.owed > 0 ? 1 : combat.shards / combat.shardsNeeded, (n) => (this.meter.style.transform = `scaleX(${n})`));

    const forkOn = game.forkAhead && alive;
    this.when('fork', forkOn, (on) => (this.fork.hidden = !on));
    if (forkOn) {
      this.when('side', game.likelyRoute, (side) => {
        for (const e of this.sides) e.classList.toggle('on', Number(e.dataset.side) === side);
      });
    }

    const gate = alive && !forkOn ? combat.gate : null;
    this.when('gate', gate, () => this.showGate(gate));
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
    this.when('note', alive && game.phase !== 'ready' && this.noteLeft > 0 && !gate && !forkOn, (on) => this.note.classList.toggle('on', on));
  }

  private showGate(gate: Game['combat']['gate']): void {
    this.gate.hidden = gate === null;
    if (!gate) return;
    this.shown.delete('choice');
    this.gate.replaceChildren(...gate.offers.map((id, i) => {
      const card = document.createElement('div');
      const name = document.createElement('strong');
      const effect = document.createElement('span');
      name.textContent = OFFERS[id].name;
      effect.textContent = OFFERS[id].effect;
      card.append(name, effect);
      if (gate.fusions[i]) {
        const badge = document.createElement('em');
        badge.textContent = 'Fusion';
        card.append(badge);
      }
      return card;
    }));
  }

  setFps(text: string): void {
    this.when('fps', text, (t) => (this.fps.textContent = t));
  }

  showScreen(game: Game, newBest: boolean, best: number): void {
    const { phase, combat } = game;
    this.screen.classList.toggle('off', phase === 'running');
    this.pause.hidden = phase !== 'running';
    if (phase === 'running') {
      if (game.time === 0) this.noteLeft = 0;
      return;
    }
    const bestText = best > 0 ? `Best ${metres(best)} m` : '';
    const text = {
      ready: ['Untitled Flight', bestText, 'Tap to fly', 'Flick to snap to a track. Slide to sweep your fire. Your guns fire by themselves.'],
      paused: ['Paused', '', 'Tap to carry on', ''],
      crashed: [
        `${metres(game.distance)} m`,
        `${newBest ? 'New best' : bestText} · ${clock(game.time)} · ${combat.kills} kills`,
        'Tap to fly again', KILLED_BY[game.lastHurt],
      ],
    }[phase];
    $('title').textContent = text[0]!;
    $('result').textContent = text[1]!;
    $('prompt').textContent = text[2]!;
    $('how').textContent = text[3]!;
    $('build').textContent = phase === 'ready' ? '' : buildText(game);
  }

  fail(title: string, message: string): void {
    this.screen.classList.remove('off');
    $('title').textContent = title;
    $('prompt').textContent = message;
    for (const id of ['result', 'how', 'build']) $(id).textContent = '';
  }
}
