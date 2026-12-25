import { beamCovers } from './combat';
import { ROW_DEPTH, SHIP_HALF, shapeHit, type Block } from './course';
import type { Game } from './game';

/** Seconds ahead that a wall counts as a threat. */
export const LOOK_SECONDS = 1.3;

export interface Threat {
  /** The block you will hit if you hold this line, or null. */
  wall: Block | null;
  /** Seconds until you hit it. */
  wallIn: number;
  /** True if a beam, warning or live, covers you right now. */
  beam: boolean;
}

/** What will hurt you if you stay exactly where you are. */
export function threatOf(game: Game): Threat {
  const beam = game.combat.beams.some((b) => beamCovers(b, game.x, game.y));
  for (const row of game.rowsAhead(game.s + game.speed * LOOK_SECONDS)) {
    const wall = shapeHit(row, game.x, game.y, SHIP_HALF.x, SHIP_HALF.y);
    if (wall) return { wall, wallIn: Math.max(0, (row.s - ROW_DEPTH / 2 - SHIP_HALF.z - game.s) / game.speed), beam };
  }
  return { wall: null, wallIn: Infinity, beam };
}
