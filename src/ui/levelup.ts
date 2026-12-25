import type { Combat } from '../sim/combat';
import { FUSIONS, OFFERS, pathLevel, PATHS, TIERS, type FusionId, type Levels, type OfferId } from '../sim/upgrades';
import { icon, pathStyle, pips } from './icons';

/** The screen opens mid-flight, so ignore thumbs for a moment. */
export const OPEN_GUARD_MS = 350;
/** A thumb that moves further than this was flicking, not choosing. */
const SLOP = 14;

/** Decides whether a touch was really meant as a choice. */
export class TapGuard {
  private openedAt = Infinity;
  private touch: { id: number; card: number; x: number; y: number } | null = null;

  open(now: number): void {
    this.openedAt = now;
    this.touch = null;
  }

  ready(now: number): boolean {
    return now >= this.openedAt + OPEN_GUARD_MS;
  }

  down(id: number, card: number, x: number, y: number, now: number): void {
    // A second finger makes the first one unclear, so forget both.
    this.touch = this.touch === null && this.ready(now) ? { id, card, x, y } : null;
  }

  /** The card chosen, or null. */
  up(id: number, card: number, x: number, y: number): number | null {
    const t = this.touch;
    this.touch = null;
    return t && t.id === id && t.card === card && Math.hypot(x - t.x, y - t.y) <= SLOP ? card : null;
  }

  cancel(): void {
    this.touch = null;
  }
}

/** How fast the game runs just after a choice, so your thumb can settle. */
export function settle(seconds: number): number {
  const t = Math.max(0, Math.min(1, seconds / 0.8));
  return 0.35 + 0.65 * t * t * (3 - 2 * t);
}

/** Which bonus this card works towards: how far along it gets you, or what it unlocks. */
export function pathNews(levels: Levels, id: OfferId): { name: string; progress: string; unlocks: string } | null {
  const { path } = OFFERS[id];
  if (!path) return null;
  const after = pathLevel(levels, path) + 1;
  const next = TIERS.find((t) => t >= after);
  const { name, bonus } = PATHS[path];
  return { name, progress: next && next > after ? `${after}/${next}` : '', unlocks: next === after ? bonus : '' };
}

/** The new cards button sits after the three cards. */
export const REROLL = 3;

/** The paused screen with three upgrades. Take as long as you like. */
export class LevelUp {
  private readonly root = document.getElementById('levelup')!;
  private readonly cards = document.getElementById('cards')!;
  private readonly reroll = document.getElementById('reroll') as HTMLButtonElement;
  private readonly guard = new TapGuard();
  private shown = '';
  private canAfford: boolean | null = null;

  /** `onPick` hears 0, 1 or 2 for a card, or REROLL. */
  constructor(private readonly onPick: (index: number) => void) {
    const indexOf = (e: Element | null): number => Number(e?.closest<HTMLElement>('[data-index]')?.dataset.index ?? -1);
    this.root.addEventListener('pointerdown', (e) => {
      const index = indexOf(e.target as Element);
      if (index >= 0) this.guard.down(e.pointerId, index, e.clientX, e.clientY, e.timeStamp);
    });
    this.root.addEventListener('pointerup', (e) => {
      // Touches keep their first target, so ask what is under the thumb now.
      const picked = this.guard.up(e.pointerId, indexOf(document.elementFromPoint(e.clientX, e.clientY)), e.clientX, e.clientY);
      if (picked !== null) this.onPick(picked);
    });
    this.root.addEventListener('pointercancel', () => this.guard.cancel());
    // Keyboards and screen readers press buttons without touching them.
    this.root.addEventListener('click', (e) => {
      const index = indexOf(e.target as Element);
      if (e.detail === 0 && index >= 0) this.press(index, e.timeStamp);
    });
  }

  press(index: number, now: number): void {
    if (this.shown && this.guard.ready(now)) this.onPick(index);
  }

  /** Call every frame. Pass null when there is nothing to choose. */
  show(combat: Combat | null, now: number): void {
    const choice = combat?.choice ?? null;
    const key = combat && choice ? [combat.upgradesTaken, combat.rerollCost, ...choice.offers].join() : '';
    if (combat && choice) this.afford(combat.gold >= combat.rerollCost);
    if (key === this.shown) return;
    this.shown = key;
    this.root.hidden = !key;
    if (!combat || !choice) return;
    this.guard.open(now);
    this.cards.innerHTML = choice.offers.map((id, i) => card(id, i, choice.fusions[i] ?? null, combat.levels)).join('');
    this.reroll.innerHTML = `New cards<span>${icon('wealth')}${combat.rerollCost}</span>`;
    this.reroll.setAttribute('aria-label', `New cards for ${combat.rerollCost} gold`);
  }

  private afford(can: boolean): void {
    if (this.canAfford === can) return;
    this.canAfford = can;
    this.reroll.setAttribute('aria-disabled', String(!can));
  }
}

function card(id: OfferId, index: number, fusion: FusionId | null, levels: Levels): string {
  const { name, effect, path } = OFFERS[id];
  const news = pathNews(levels, id);
  return `<button type="button" class="card" data-index="${index}" ${pathStyle(path)}>
    ${icon(id)}
    <strong>${name}</strong>${id === 'repair' ? '' : pips(levels[id] + 1)}
    <span class="effect">${effect}</span>
    ${news ? `<span class="path">${news.name}${news.progress && ` ${news.progress}`}${news.unlocks && `<b>Unlocks: ${news.unlocks}</b>`}</span>` : ''}
    ${fusion ? `<span class="fusion"><b class="gem"></b>Fusion: ${FUSIONS[fusion].name}</span>` : ''}
  </button>`;
}
