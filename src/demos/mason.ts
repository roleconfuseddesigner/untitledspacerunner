import * as THREE from 'three/webgpu';
import type { Rng } from '../sim/rng';
import type { Vec3 } from '../sim/track';

export const roll = (n: number): number => {
  const v = Math.sin(n * 91.345) * 47453.5453;
  return v - Math.floor(v);
};

/** Collects flat faces. `mark` is how light a face is, and whether leaves may grow on it. */
export class Mason {
  private readonly position: number[] = [];
  private readonly normal: number[] = [];
  private readonly mark: number[] = [];
  constructor(readonly rng: Rng) {}
  face(a: Vec3, b: Vec3, c: Vec3, heart: Vec3, tone: number, grow: number): void {
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]] as const, v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]] as const;
    let n: Vec3 = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const l = Math.hypot(...n);
    if (l < 1e-6) return;
    const out = n[0] * (a[0] - heart[0]) + n[1] * (a[1] - heart[1]) + n[2] * (a[2] - heart[2]) > 0;
    n = n.map((k) => (k / l) * (out ? 1 : -1)) as Vec3;
    for (const p of out ? [a, b, c] : [a, c, b]) {
      this.position.push(...p);
      this.normal.push(...n);
      this.mark.push(tone, grow);
    }
  }
  /** Stacked slices of broken stone, from the bottom up: height and width of each. */
  column(x: number, z: number, r: number, slices: readonly (readonly [y: number, wide: number])[], { sides = 6, rough = 0.16, flat = 1, grow = 1 } = {}): this {
    const { rng } = this, turn = rng.range(0, 6), cut = Array.from({ length: sides }, () => 1 - rng.next() * rough * 1.6), tone = rng.range(0.75, 1.15), lean = rng.range(-1, 1);
    const rings = slices.map(([y, wide], j) => Array.from({ length: sides }, (_, i): Vec3 => {
      const a = turn + (i / sides) * Math.PI * 2, k = r * wide * cut[i]! * (1 - rng.next() * rough * 0.4), top = j === slices.length - 1 ? Math.cos(a) * lean * r * 0.1 : 0;
      return [x + Math.cos(a) * k, y + top, z + Math.sin(a) * k * flat];
    }));
    for (let j = 1; j < rings.length; j++) {
      const a = rings[j - 1]!, b = rings[j]!, heart: Vec3 = [x, (slices[j - 1]![0] + slices[j]![0]) / 2, z];
      for (let i = 0; i < sides; i++) {
        const n = (i + 1) % sides, own = tone * (0.86 + 0.28 * roll(i * 3.7 + j * 1.9 + x));
        this.face(a[i]!, a[n]!, b[n]!, heart, own, grow);
        this.face(a[i]!, b[n]!, b[i]!, heart, own, grow);
      }
    }
    for (const [ring, y] of [[rings.at(-1)!, -1e3], [rings[0]!, 1e3]] as const) for (let i = 1; i < sides - 1; i++) this.face(ring[0]!, ring[i]!, ring[i + 1]!, [x, y, z], tone, y < 0 ? grow : 0);
    return this;
  }
  geometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.position, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.normal, 3));
    g.setAttribute('mark', new THREE.Float32BufferAttribute(this.mark, 2));
    g.computeBoundingBox();
    return g;
  }
}
