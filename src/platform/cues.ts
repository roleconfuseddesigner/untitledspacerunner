import type { Combat, Shot } from '../sim/combat';
import type { Game } from '../sim/game';
import { FUSIONS, type FusionId } from '../sim/upgrades';

// Decides which sounds a moment deserves. No audio code here, so it can be
// tested. The rules never know about sound: this only watches them.

export type CueKind =
  | 'start' | 'gun' | 'drone' | 'rocket' | 'enemyShot' | 'hit' | 'clang' | 'boom' | 'smash'
  | 'shard' | 'full' | 'gate' | 'fork' | 'upgrade' | 'fusion' | 'shieldLost' | 'crash'
  | 'beamWarn' | 'beamFire' | 'bossArrive' | 'coreOpen' | 'bossDown' | 'boost';

export interface Cue {
  kind: CueKind;
  /** How big the thing was. 1 is a small ship, 5 is the boss. */
  size: number;
  /** -1 is left, 1 is right. */
  pan: number;
  /** Shards: how far up the scale this chain has climbed. */
  step: number;
  /** Seconds to wait, so sounds from one frame don't land in a lump. */
  delay: number;
}

/** Shortest time between two of the same sound. */
const GAP: Partial<Record<CueKind, number>> = {
  gun: 0.075, drone: 0.12, rocket: 0.1, enemyShot: 0.09, hit: 0.07, clang: 0.16, boom: 0.03, smash: 0.05,
};
/** A shard within this long of the last one climbs a note. */
const CHAIN_SECONDS = 0.9;
const BOOSTING = 0.4;

interface Look {
  combat: Combat;
  phase: Game['phase'];
  shards: number;
  upgrades: number;
  fusions: number;
  bosses: number;
  boss: boolean;
  open: boolean;
  gate: object | null;
  fork: boolean;
  warning: boolean;
  firing: boolean;
  boost: boolean;
}

const countFusions = (c: Combat): number => (Object.keys(FUSIONS) as FusionId[]).filter((f) => c.fused(f)).length;

function lookAt(game: Game): Look {
  const c = game.combat;
  return {
    combat: c, phase: game.phase, shards: c.shards, upgrades: c.upgradesTaken, fusions: countFusions(c),
    bosses: c.bossesBeaten, boss: c.boss !== null, open: c.enemies.some((e) => e.kind === 'core' && !e.shut),
    gate: c.gate, fork: game.forkAhead, warning: c.beams.some((b) => b.warn > 0),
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
    if (game.phase !== 'running' && game.phase !== 'crashed') return [];
    const now = lookAt(game);
    const fresh = this.last?.combat !== game.combat;
    const was = fresh || !this.last ? { ...now, upgrades: 0, fusions: 0, boss: false, gate: null } : this.last;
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
    this.hearEffects(game, add);

    const { combat } = game;
    if (now.shards < was.shards) add('full');
    if (now.fusions > was.fusions) add('fusion');
    else if (now.upgrades > was.upgrades) add('upgrade');
    if (now.gate && now.gate !== was.gate) add('gate');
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

  private hearEffects(game: Game, add: (kind: CueKind, more?: Partial<Cue>) => void): void {
    let shards = 0;
    for (const fx of game.combat.effects) {
      const pan = side(fx.x - game.x);
      if (fx.kind === 'boom') add('boom', { size: fx.size, pan });
      else if (fx.kind === 'smash') add('smash', { size: fx.size, pan });
      else if (fx.kind === 'spark') add('hit', { size: fx.size, pan });
      else if (fx.kind === 'clang') add('clang', { pan });
      else if (fx.kind === 'hurt') {
        if (game.phase !== 'crashed') add('shieldLost');
      } else if (fx.size < 1 && shards < 3) {
        // Collecting an upgrade is also an effect, but the gate speaks for it.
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
  const near = combat.enemies.filter((e) => e.leaving === 0 && e.d < 130).length;
  return Math.min(0.8, near * 0.07 + combat.bullets.length * 0.08 + (game.shields === 1 ? 0.15 : 0));
}
