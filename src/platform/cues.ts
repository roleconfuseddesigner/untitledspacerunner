import type { Combat, Door, PowerId, Shot } from '../sim/combat';
import type { Game } from '../sim/game';
import { FUSIONS, type FusionId } from '../sim/upgrades';

// Decides which sounds a moment deserves. No audio code here, so it can be
// tested. The rules never know about sound: this only watches them.

export type CueKind =
  | 'start' | 'gun' | 'drone' | 'rocket' | 'enemyShot' | 'hit' | 'clang' | 'boom' | 'smash'
  | 'shard' | 'levelUp' | 'newCards' | 'flick' | 'chosen' | 'fusion' | 'fork' | 'shieldLost' | 'crash'
  | 'overdrive' | 'bubble' | 'magnet' | 'repair' | 'nova' | 'missiles' | 'bolts' | 'pulse' | 'graze'
  | 'doorUp' | 'sparkle' | 'treasure'
  | 'drum' | 'beamWarn' | 'beamFire' | 'bossArrive' | 'coreOpen' | 'bossDown' | 'boost';

export interface Cue {
  kind: CueKind;
  /** How big the thing was. 1 is a small ship, 5 is the boss. */
  size: number;
  /** -1 is left, 1 is right. */
  pan: number;
  /** Shards and multiplier gates: how far up the scale this has climbed. */
  step: number;
  /** Seconds to wait, so sounds from one frame don't land in a lump. */
  delay: number;
}

/** Shortest time between two of the same sound. */
const GAP: Partial<Record<CueKind, number>> = {
  gun: 0.075, drone: 0.12, rocket: 0.1, enemyShot: 0.09, hit: 0.07, clang: 0.16, boom: 0.03, smash: 0.05, pulse: 0.2, graze: 0.12, sparkle: 0.8,
};
/** A shard within this long of the last one climbs a note. */
const CHAIN_SECONDS = 0.9;
const BOOSTING = 0.4;

interface Look {
  combat: Combat;
  phase: Game['phase'];
  /** Rises with each set of new cards bought. */
  rerollCost: number;
  upgrades: number;
  fusions: number;
  bosses: number;
  boss: boolean;
  open: boolean;
  /** The power-up waiting on the track, as it is gone once you have it. */
  power: PowerId | null;
  door: Door | null;
  /** The number on the gate. The gate itself changes, so remember it. */
  doorCount: number;
  cargo: boolean;
  fork: boolean;
  warning: boolean;
  firing: boolean;
  boost: boolean;
}

const countFusions = (c: Combat): number => (Object.keys(FUSIONS) as FusionId[]).filter((f) => c.fused(f)).length;

function lookAt(game: Game): Look {
  const c = game.combat;
  return {
    combat: c, phase: game.phase, rerollCost: c.rerollCost, upgrades: c.upgradesTaken, fusions: countFusions(c),
    bosses: c.bossesBeaten, boss: c.boss !== null, open: c.enemies.some((e) => e.kind === 'core' && !e.shut),
    power: c.power?.kind ?? null, door: c.door, doorCount: c.door?.count ?? 0,
    cargo: c.enemies.some((e) => e.kind === 'cargo'), fork: game.forkAhead, warning: c.beams.some((b) => b.warn > 0),
    firing: c.beams.some((b) => b.warn <= 0), boost: game.boost > BOOSTING,
  };
}

export class Listener {
  private last: Look | null = null;
  private readonly heard = new Map<CueKind, number>();
  /** Shots already heard leaving. */
  private readonly known = new WeakSet<object>();
  private chain = 0;
  private chainAt = -9;

  /** Call once a frame, after the rules have moved and before drawing. */
  hear(game: Game): Cue[] {
    if (game.phase === 'ready' || game.phase === 'paused') return [];
    const now = lookAt(game);
    const fresh = this.last?.combat !== game.combat;
    const was = fresh || !this.last ? { ...now, upgrades: 0, fusions: 0, boss: false } : this.last;
    this.last = now;
    // Nothing more to hear once the crash card is up.
    if (!fresh && was.phase === 'crashed') return [];

    const cues: Cue[] = [];
    const add = (kind: CueKind, more: Partial<Cue> = {}): void => {
      const gap = GAP[kind];
      if (gap) {
        if (game.time - (this.heard.get(kind) ?? -9) < gap) return;
        this.heard.set(kind, game.time);
      }
      cues.push({ kind, size: 1, pan: 0, step: 0, delay: 0, ...more });
    };

    if (fresh) {
      this.heard.clear();
      this.chainAt = -9;
      add('start');
    }
    this.hearShots(game, add);
    // Whichever was there a moment ago and is gone is the one you took.
    this.hearEffects(game, was.power && !now.power ? was.power : was.door?.kind ?? null, add);

    const { combat } = game;
    if (now.phase === 'choosing') {
      if (was.phase !== 'choosing') add('levelUp');
      else if (now.rerollCost > was.rerollCost) add('newCards');
    }
    if (now.fusions > was.fusions) add('fusion');
    else if (now.upgrades > was.upgrades) add(was.cargo ? 'treasure' : 'chosen');
    if (now.door && now.door === was.door && now.doorCount > was.doorCount) add('doorUp', { step: now.doorCount - 2, pan: now.door.lane * 0.5 });
    const cargo = combat.enemies.find((e) => e.kind === 'cargo' && e.leaving === 0);
    if (cargo) add('sparkle', { pan: side(cargo.x) });
    if (now.fork && !was.fork) add('fork');
    if (now.boost && !was.boost) add('boost');
    if (now.warning && !was.warning) add('beamWarn', { size: combat.beams.find((b) => b.warn > 0)!.warn });
    if (now.firing && !was.firing) add('beamFire');
    if (now.boss && !was.boss) add('bossArrive');
    if (now.open && !was.open) add('coreOpen');
    if (now.bosses > was.bosses) add('bossDown');
    if (now.phase === 'crashed') add('crash');
    return cues;
  }

  private hearShots(game: Game, add: (kind: CueKind, more?: Partial<Cue>) => void): void {
    const kinds = new Set<Shot['kind']>();
    for (const shot of game.combat.shots) {
      if (this.known.has(shot)) continue;
      this.known.add(shot);
      kinds.add(shot.kind);
    }
    for (const kind of kinds) add(kind);
    for (const bullet of game.combat.bullets) {
      if (this.known.has(bullet)) continue;
      this.known.add(bullet);
      add('enemyShot', { pan: side(bullet.x) });
    }
  }

  private hearEffects(game: Game, taken: PowerId | null, add: (kind: CueKind, more?: Partial<Cue>) => void): void {
    let shards = 0;
    for (const fx of game.combat.effects) {
      const pan = side(fx.x - game.x);
      if (fx.kind === 'boom') add('boom', { size: fx.size, pan });
      else if (fx.kind === 'smash') add('smash', { size: fx.size, pan });
      else if (fx.kind === 'spark') add('hit', { size: fx.size, pan });
      else if (fx.kind === 'clang') add('clang', { pan });
      else if (fx.kind === 'hurt') {
        if (game.phase !== 'crashed') add('shieldLost');
      } else if (fx.kind === 'pulse' || fx.kind === 'nova' || fx.kind === 'graze') add(fx.kind);
      else if (fx.kind === 'power') {
        // Small: a shield grew back. Middling: a gate went up, heard above.
        const kind = fx.size >= 2 ? taken : fx.size <= 1 ? 'repair' : null;
        // Nova makes its own noise.
        if (kind && kind !== 'nova') add(kind);
      } else if (shards < 3) {
        this.chain = game.time - this.chainAt < CHAIN_SECONDS ? this.chain + 1 : 0;
        this.chainAt = game.time;
        add('shard', { step: this.chain, delay: shards++ * 0.045 });
      }
    }
  }
}

const side = (x: number): number => Math.max(-1, Math.min(1, x / 9));

/** 0 is a quiet cruise, 1 is a boss about to fire. The music follows this. */
export function danger(game: Game): number {
  if (game.phase !== 'running') return 0;
  const { combat } = game;
  if (combat.boss && combat.boss.dying <= 0) return combat.beams.length > 0 ? 1 : 0.85;
  const near = combat.enemies.filter((e) => e.leaving === 0 && e.d < 130 && e.kind !== 'cargo').length;
  return Math.min(0.8, near * 0.07 + combat.bullets.length * 0.08 + (game.shields === 1 ? 0.15 : 0));
}
