import type * as THREE from 'three/webgpu';
import type { Course } from '../sim/course';
import type { Vec3 } from '../sim/track';
import { BoxBatch } from './boxes';
import { paint, PALETTE } from './look';
import { Scenery } from './scenery';

/** Everything beside the track. It is only for show and never affects play. */
export class World {
  private readonly towers = new BoxBatch(260, paint({ color: PALETTE.rock }));
  private scenery: Scenery | null = null;

  constructor(scene: THREE.Scene) {
    scene.add(this.towers.mesh);
  }

  reset(course: Course): void {
    this.scenery = new Scenery(course.track, course.seed);
  }

  draw(from: number, to: number, origin: Vec3, time: number): void {
    void time;
    this.towers.begin();
    for (const b of this.scenery!.between(from, to)) this.towers.add(b, origin);
    this.towers.end();
  }
}
