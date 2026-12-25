import * as THREE from 'three/webgpu';
import { color, float, mix, positionLocal, sin, smoothstep, step, texture, time, uv, vec2, vec3 } from 'three/tsl';
import type { Course } from '../sim/course';
import { Rng } from '../sim/rng';
import type { Vec3 } from '../sim/track';
import { BoxBatch } from './boxes';
import { paint, PALETTE } from './look';
import { Scenery } from './scenery';
import { shapeOf, SHAPES, type ShapeName } from './shapes';

/** The most of each shape that can be drawn at once. */
export const MOST: Record<ShapeName, number> = {
  mesa: 60, bluff: 40, island: 40, spires: 60, keep: 40, column: 50, arch: 6, ring: 8, bay: 60, shard: 90, banner: 40, fall: 24,
};

/** Everything beside the track. It is only for show and never affects play. */
export class World {
  private readonly batches = new Map<ShapeName, BoxBatch>();
  private readonly counts = new Map<ShapeName, number>();
  private scenery: Scenery | null = null;

  constructor(scene: THREE.Scene) {
    const stone = paint({ color: PALETTE.rock, rim: 0.4 });
    stone.vertexColors = true;
    const special: Partial<Record<ShapeName, THREE.Material>> = { banner: cloth(), fall: water() };
    for (const name of SHAPES) {
      const batch = new BoxBatch(MOST[name], special[name] ?? stone, true, shapeOf(name).geometry);
      this.batches.set(name, batch);
      scene.add(batch.mesh);
    }
  }

  reset(course: Course): void {
    this.scenery = new Scenery(course.track, course.seed);
  }

  draw(from: number, to: number, origin: Vec3, time: number): void {
    for (const [name, batch] of this.batches) {
      batch.begin();
      this.counts.set(name, 0);
    }
    for (const p of this.scenery!.between(from, to)) {
      const n = this.counts.get(p.shape)!;
      this.counts.set(p.shape, n + 1);
      if (p.bob === 0) this.batches.get(p.shape)!.add(p.box, origin, p.tint);
      else {
        const rise = Math.sin(time * 0.7 + p.from) * p.bob;
        this.batches.get(p.shape)!.add(p.box, [origin[0], origin[1] - rise, origin[2]], p.tint);
      }
    }
    for (const [name, batch] of this.batches) {
      batch.end();
      // Only what is in use reaches the graphics chip.
      const n = Math.min(this.counts.get(name)!, MOST[name]);
      batch.mesh.count = n;
      batch.mesh.visible = n > 0;
    }
  }
}

/** Crimson cloth that sways more the further it hangs from its pole. */
function cloth(): THREE.Material {
  const m = paint({ color: PALETTE.banner, rim: 0.7, fill: 1, side: THREE.DoubleSide });
  m.vertexColors = true;
  const hang = uv().y;
  const wave = sin(time.mul(1.3).sub(hang.mul(4)).add(positionLocal.x.mul(0.05)));
  m.positionNode = positionLocal.add(vec3(wave.mul(0.5), 0, wave.mul(1.5)).mul(hang));
  return m;
}

/** Pale streaks that slide down and melt into the haze before they land. */
function water(): THREE.Material {
  const size = 32;
  const data = new Uint8Array(size * size * 4);
  const rng = new Rng(5);
  for (let i = 0; i < data.length; i += 4) data.fill(Math.floor(rng.next() * 256), i, i + 4);
  const noise = new THREE.DataTexture(data, size, size);
  noise.wrapS = noise.wrapT = THREE.RepeatWrapping;
  noise.magFilter = noise.minFilter = THREE.LinearFilter;
  noise.needsUpdate = true;

  const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide });
  const { x, y } = uv();
  const fast = texture(noise, vec2(x.mul(0.42), y.mul(0.1).sub(time.mul(0.11)))).r;
  const slow = texture(noise, vec2(x.mul(0.17).add(0.4), y.mul(0.05).sub(time.mul(0.06)))).r;
  const streak = fast.mul(0.6).add(slow.mul(0.4));
  // Three flat tones rather than a gradient, like brush strokes.
  const tone = step(0.36, streak).mul(0.55).add(step(0.52, streak).mul(0.45));
  // A shade under white, because pure pale means a solid obstacle.
  m.colorNode = mix(color(PALETTE.high).mul(1.4), color(0xcdc4ea), tone);
  const edge = x.sub(0.5).abs().mul(2);
  const ragged = smoothstep(1, 0.9, edge.add(slow.sub(0.5).mul(0.16)));
  const melt = float(1).sub(smoothstep(0.45, 1, y));
  m.opacityNode = ragged.mul(melt).mul(mix(float(0.8), float(0.97), tone));
  return m;
}
