import type * as THREE from 'three/webgpu';
import type { Frame, Route, Track, Vec3 } from '../sim/track';
import {
  barGeometry, boltGeometry, Carver, chunkGeometry, clock, gemGeometry, joint, lightMaterial, newPose, Parts, PLATE,
  poseOn, puffGeometry, puffMaterial, quadGeometry, quadMaterial, shellMaterial, type Pose,
} from './parts';

/** The parts that several things in a fight share, and where to put them. */
export class Stage {
  /** One material per kind of surface. */
  readonly shell = shellMaterial();
  readonly blades: Parts;
  readonly plates: Parts;
  readonly chunks: Parts;
  readonly bolts: Parts;
  readonly bars: Parts;
  readonly gems: Parts;
  readonly puffs: Parts;
  readonly quads: Parts;
  origin: Vec3 = [0, 0, 0];
  time = 0;

  private readonly all: Parts[] = [];
  private readonly frames = new Map<number, Frame>();
  private track: Track | null = null;
  private route: Route = 0;
  private s = 0;
  private readonly scratch = newPose();

  constructor(private readonly scene: THREE.Scene) {
    const light = lightMaterial();
    // Drawn 10 m long and scaled down, so the outline keeps its thickness.
    this.blades = this.part(46, new Carver().blade([0, 0, 0], [0, 10, 0], [1, 0, 0], 1, 0.5, { rim: 0.09 }).geometry());
    this.plates = this.part(40, new Carver()
      .crystal([[-0.22, 0.8, 0.82], [0, 1, 1], [0.3, 0.45, 0.62]], { sides: 6, colour: PLATE, rim: 0.07 }).geometry());
    this.chunks = this.part(110, chunkGeometry());
    this.bolts = this.part(300, boltGeometry(), light);
    this.bars = this.part(180, barGeometry(), light);
    this.gems = this.part(90, gemGeometry(), light);
    this.puffs = this.part(120, puffGeometry(), puffMaterial());
    this.quads = this.part(170, quadGeometry(), quadMaterial(), true);
    this.quads.mesh.renderOrder = 1;
  }

  part(max: number, geometry: THREE.BufferGeometry, material: THREE.Material = this.shell, styled = false): Parts {
    const p = new Parts(this.scene, max, geometry, material, styled);
    this.all.push(p);
    return p;
  }

  begin(track: Track, route: Route, s: number, origin: Vec3, time: number): void {
    this.track = track;
    this.route = route;
    this.s = s;
    this.origin = origin;
    this.time = time;
    clock.value = time % 1000;
    this.frames.clear();
    for (const p of this.all) p.begin();
  }

  end(): void {
    for (const p of this.all) p.end();
  }

  /** Things a metre or two apart can share a frame. It saves a lot of maths. */
  private frame(d: number): Frame {
    const key = Math.round(d / 2);
    let f = this.frames.get(key);
    if (!f) this.frames.set(key, (f = this.track!.frame(this.s + key * 2, this.route)));
    return f;
  }

  /** A place `d` metres ahead of the ship, `x` across and `y` up. */
  at(out: Pose, d: number, x: number, y: number): Pose {
    return poseOn(out, this.frame(d), d - Math.round(d / 2) * 2, x, y);
  }

  /** The same, but turned to face the camera, for flat round things. */
  facing(out: Pose, d: number, x: number, y: number): Pose {
    this.at(out, d, x, y);
    const f = this.frame(12);
    for (let i = 0; i < 3; i++) {
      out[i] = f.right[i]!;
      out[3 + i] = f.up[i]!;
      out[6 + i] = -f.forward[i]!;
    }
    return out;
  }

  /** A line of light between two points on a part's own flat face. */
  line(from: Pose, x0: number, y0: number, x1: number, y1: number, thick: number, colour: number, solid = 0): void {
    const dx = x1 - x0, dy = y1 - y0;
    // The bar runs along z, so roll "up" onto the line, then tip z onto up.
    const p = joint(this.scratch, from, (x0 + x1) / 2, (y0 + y1) / 2, 0, Math.atan2(-dx, dy), -Math.PI / 2);
    this.bars.add(p, this.origin, thick, thick, Math.hypot(dx, dy) + thick * 0.6, colour, solid);
  }
}
