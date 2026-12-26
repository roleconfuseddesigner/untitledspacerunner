import type { Cue, CueKind } from '../platform/cues';
import type { Flight } from './flight';

const GAP: Partial<Record<CueKind, number>> = { gun: 0.15, hit: 0.09, boom: 0.05, bolts: 0.25, enemyShot: 0.12, smash: 0.08, graze: 0.14, shard: 0.05 };
const SOUND: Record<string, CueKind> = {
  boom: 'boom', blast: 'boom', crush: 'smash', slam: 'smash', smash: 'smash', hurt: 'shieldLost', hit: 'hit', arc: 'bolts', throw: 'missiles', spit: 'enemyShot', gun: 'gun', roll: 'boost', loop: 'boost', splash: 'nova', dip: 'smash', note: 'pulse', swash: 'smash', heart: 'coreOpen', tight: 'magnet',
  strike: 'boom', count: 'doorUp', grab: 'treasure', laser: 'beamFire', beam: 'bolts', burst: 'boost', stage: 'bossDown',
  join: 'fusion', power: 'overdrive', off: 'clang', cash: 'nova', trick: 'shard', titan: 'bossArrive', drum: 'drum', stomp: 'drum', snap: 'smash', mend: 'repair', cage: 'doorUp', chip: 'smash', gem: 'shard', relic: 'treasure', crumble: 'smash', surge: 'overdrive', ready: 'shard', rune: 'overdrive', shout: 'overdrive', wake: 'repair', muzzle: 'rocket', freeze: 'bubble', crack: 'smash', aim: 'beamWarn',
};

/** Decides which sounds a moment deserves. */
export class DemoCues {
  private readonly last = new Map<CueKind, number>();
  private chain = 0;
  private chainAt = -9;
  hear(g: Flight, now: number): Cue[] {
    const out: Cue[] = [];
    for (const e of g.effects) {
      const kind = SOUND[e.kind];
      if (!kind || now - (this.last.get(kind) ?? -9) < (GAP[kind] ?? 0.04) || e.d > 200) continue;
      this.last.set(kind, now);
      if (kind === 'shard') {
        // Tricks climb the scale while the streak lasts.
        this.chain = now - this.chainAt < 2.5 ? this.chain + 1 : 0;
        this.chainAt = now;
      }
      out.push({ kind, size: kind === 'treasure' ? e.size : kind === 'boom' ? Math.min(5, 0.6 + e.size * 0.4) : kind === 'smash' ? 2.5 : kind === 'drum' ? e.size : 1, pan: Math.max(-1, Math.min(1, (e.x - g.x) / 40)), step: kind === 'doorUp' ? e.size - 2 : this.chain, delay: 0 });
    }
    return out;
  }
}
