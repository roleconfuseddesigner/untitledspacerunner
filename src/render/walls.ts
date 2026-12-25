import type * as THREE from 'three/webgpu';
import {
  BLOCK_HALF_X, BLOCK_HALF_Y, LANE_X, LANE_Y, ROW_DEPTH, type Block as Obstacle, type Course, type Row,
} from '../sim/course';
import type { Frame, Vec3 } from '../sim/track';
import { BoxBatch, boxOnFrame, type Box } from './boxes';
import { paint } from './look';

/** Pale blocks are solid. Peach ones break. Players rely on the difference. */
const SOLID = 0xe9e7e4;
const BREAKABLE = 0xffa27a;
/** Pillars and beams run past the playfield, so the edges look closed. */
const OVERHANG_X = 4;
const OVERHANG_Y = 12;

interface Block {
  obstacle: Obstacle;
  box: Box;
  x: number;
  y: number;
  halfX: number;
  halfY: number;
}

/** The obstacles you must dodge or shoot. */
export class Walls {
  private readonly batch = new BoxBatch(160, paint({ rim: 0.3, fill: 0.9 }), true);
  private blocks = new WeakMap<Row, Block[]>();

  constructor(scene: THREE.Scene) {
    scene.add(this.batch.mesh);
  }

  reset(): void {
    this.blocks = new WeakMap();
  }

  /** `eye` is the camera's place off centre, to hide blocks it passes through. */
  draw(course: Course, s: number, from: number, to: number, origin: Vec3, eye: { x: number; y: number }): void {
    this.batch.begin();
    for (const row of course.rows) {
      if (row.s > to) break;
      if (row.s < from || row.cleared) continue;
      for (const b of this.blocksFor(course, row)) {
        const { hp, flash } = b.obstacle;
        if (hp <= 0) continue;
        const passed = row.s < s - 3;
        const inWay = Math.abs(eye.x - b.x) < b.halfX + 0.8 && Math.abs(eye.y - b.y) < b.halfY + 0.8;
        if (!(passed && inWay)) this.batch.add(b.box, origin, flash > 0 ? 0xffffff : Number.isFinite(hp) ? BREAKABLE : SOLID);
      }
    }
    this.batch.end();
  }

  private blocksFor(course: Course, row: Row): Block[] {
    let list = this.blocks.get(row);
    if (!list) {
      const f = course.track.frame(row.s, row.route);
      list = row.shapes.map((h) => this.toBlock(h, f));
      this.blocks.set(row, list);
    }
    return list;
  }

  private toBlock(h: Obstacle, f: Frame): Block {
    const tall = h.r0 === -1 && h.r1 === 1;
    const wide = h.c0 === -1 && h.c1 === 1;
    const halfX = ((h.c1 - h.c0) * LANE_X) / 2 + BLOCK_HALF_X + 0.12 + (wide ? OVERHANG_X : 0);
    const halfY = ((h.r1 - h.r0) * LANE_Y) / 2 + BLOCK_HALF_Y + 0.12 + (tall ? OVERHANG_Y : 0);
    const x = ((h.c0 + h.c1) / 2) * LANE_X;
    const y = ((h.r0 + h.r1) / 2) * LANE_Y;
    return { obstacle: h, box: boxOnFrame(f, x, y, halfX * 2, halfY * 2, ROW_DEPTH), x, y, halfX, halfY };
  }
}
