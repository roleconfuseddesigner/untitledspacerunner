import * as THREE from 'three/webgpu';
import { LANE_X, LANE_Y, shapeHit, SHIP_HALF } from '../sim/course';
import type { Game } from '../sim/game';
import { approach, clamp, lerp } from '../sim/maths';
import type { Threat } from '../sim/threat';
import { placeOnFrame, type Frame, type Vec3 } from '../sim/track';
import { BoxBatch, boxOnFrame } from './boxes';

/** How far ahead of the ship it floats, in metres. */
const AHEAD = 34;
const CALM = new THREE.Color(0xcfeaff).multiplyScalar(0.9);
const HOT = new THREE.Color(0xff2a12).multiplyScalar(4.5);

/**
 * Your sight. Calm and pale on a clear line. When you are about to hit
 * something it turns red, closes in, and points at the lanes that are open.
 */
export class Reticle {
  private readonly material = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, fog: false, depthTest: false });
  private readonly bars = new BoxBatch(28, this.material);
  private alarm = 0;

  constructor(scene: THREE.Scene) {
    this.bars.mesh.renderOrder = 4;
    scene.add(this.bars.mesh);
  }

  draw(game: Game, threat: Threat, x: number, y: number, s: number, origin: Vec3, dt: number, shown: boolean): void {
    const { bars } = this;
    bars.begin();
    const close = threat.wall ? clamp(1 - threat.wallIn / 1.2, 0, 1) : 0;
    const wanted = threat.wall || threat.beam ? Math.max(0.55, close) : 0;
    // Red at once, calm again a little more slowly, so a dodge feels like relief.
    this.alarm += (wanted - this.alarm) * (wanted > this.alarm ? 1 : approach(dt, 0.07));
    if (shown) {
      const a = this.alarm;
      this.material.color.lerpColors(CALM, HOT, Math.min(1, a * 1.6));
      this.material.opacity = lerp(0.6, 1, a);
      const f = game.course.track.frame(s + AHEAD, game.route);
      const beat = 1 + 0.1 * a * Math.sin(game.time * 26);
      this.corners(f, x, y, lerp(1.75, 1.15, a) * beat, lerp(0.09, 0.2, a), origin);
      if (threat.wall) this.exits(game, f, x, y, origin);
    }
    bars.end();
  }

  private corners(f: Frame, x: number, y: number, r: number, thick: number, origin: Vec3): void {
    for (const i of [-1, 1]) {
      for (const j of [-1, 1]) {
        this.bars.add(boxOnFrame(f, x + i * (r - 0.3), y + j * r * 0.8, 0.6, thick, thick), origin);
        this.bars.add(boxOnFrame(f, x + i * r, y + j * (r * 0.8 - 0.22), thick, 0.45, thick), origin);
      }
    }
  }

  /** An arrow towards each neighbouring lane that is clear of the same wall. */
  private exits(game: Game, f: Frame, x: number, y: number, origin: Vec3): void {
    const row = game.rowsAhead(game.s + game.speed * 1.4).find((r) => shapeHit(r, game.x, game.y, SHIP_HALF.x, SHIP_HALF.y));
    if (!row) return;
    const c = clamp(Math.round(game.x / LANE_X), -1, 1);
    const r = clamp(Math.round(game.y / LANE_Y), -1, 1);
    for (const [dx, dy] of [[-1, 0], [1, 0], [0, 1], [0, -1]] as const) {
      if (Math.abs(c + dx) > 1 || Math.abs(r + dy) > 1) continue;
      if (shapeHit(row, (c + dx) * LANE_X, (r + dy) * LANE_Y, SHIP_HALF.x, SHIP_HALF.y)) continue;
      const slide = 0.35 * ((game.time * 3.5) % 1);
      const px = x + dx * (2.9 + slide), py = y + dy * (2.6 + slide);
      for (const side of [-1, 1]) {
        // Two short strokes that meet at the tip.
        const lean = Math.atan2(dy, dx) + side * 2.45;
        const cos = Math.cos(lean), sin = Math.sin(lean);
        const turned: Frame = {
          ...f,
          pos: placeOnFrame(f, px + cos * 0.45, py + sin * 0.45),
          right: f.right.map((v, i) => v * cos + f.up[i]! * sin) as Vec3,
          up: f.up.map((v, i) => v * cos - f.right[i]! * sin) as Vec3,
        };
        this.bars.add(boxOnFrame(turned, 0, 0, 0.95, 0.24, 0.1), origin);
      }
    }
  }
}
