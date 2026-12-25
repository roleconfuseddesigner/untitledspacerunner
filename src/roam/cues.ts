import type { Cue, CueKind } from '../platform/cues';
import type { Effect, Roam } from './roam';

/** Shortest time between two of the same sound, in seconds. */
const GAP: Partial<Record<CueKind, number>> = { gun: 0.13, hit: 0.08, boom: 0.045, shard: 0.05, bolts: 0.25, enemyShot: 0.12, smash: 0.08, graze: 0.12 };

const SOUND: Partial<Record<Effect['kind'], CueKind>> = {
  boom: 'boom', burst: 'boom', meteor: 'boom', spark: 'hit', hurt: 'shieldLost', collect: 'shard', ore: 'treasure', arc: 'bolts', roll: 'boost',
  steal: 'graze', gun: 'gun', level: 'levelUp', rise: 'repair', shatter: 'smash', spit: 'enemyShot', drive: 'overdrive', wake: 'bossArrive', core: 'fusion',
  smash: 'smash', ram: 'boom', latch: 'shieldLost', shake: 'graze', charge: 'enemyShot', topple: 'smash', worm: 'boom', close: 'graze', skim: 'graze', ray: 'bolts', lap: 'fusion',
};

/** Decides which sounds a moment deserves. The rules never know about it. */
export class RoamCues {
  private last = new Map<CueKind, number>();
  private chain = 0;
  private chainAt = -9;

  hear(g: Roam, now: number): Cue[] {
    const out: Cue[] = [];
    for (const e of g.effects) {
      const kind = SOUND[e.kind];
      if (!kind || now - (this.last.get(kind) ?? -9) < (GAP[kind] ?? 0.03)) continue;
      const away = Math.hypot(e.x - g.x, e.y - g.y, e.d);
      if (away > 170) continue;
      this.last.set(kind, now);
      if (kind === 'shard') {
        this.chain = now - this.chainAt < 0.9 ? this.chain + 1 : 0;
        this.chainAt = now;
      }
      const size = e.kind === 'boom' ? Math.min(5, 0.6 + e.size * 0.42) : e.kind === 'meteor' ? 3.4 : e.kind === 'burst' ? Math.min(4, e.size * 0.13) : 1;
      out.push({ kind, size, pan: Math.max(-1, Math.min(1, (e.x - g.x) / 60)), step: this.chain, delay: 0 });
    }
    return out;
  }
}
