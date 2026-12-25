import * as THREE from 'three/webgpu';
import type { Vec3 } from '../sim/track';

const POINTS = 30;

export interface TrailPoint {
  centre: Vec3;
  right: Vec3;
}

/** One flat ribbon of light, fading along its length. */
class Ribbon {
  readonly mesh: THREE.Mesh;
  private readonly position = new THREE.BufferAttribute(new Float32Array(POINTS * 6), 3);

  constructor(color: number, alpha: number, private readonly width: number, private readonly spread: number, order: number) {
    const geometry = new THREE.BufferGeometry();
    const c = new THREE.Color(color);
    const colors = new Float32Array(POINTS * 8);
    const index: number[] = [];
    for (let i = 0; i < POINTS; i++) {
      const fade = alpha * (1 - i / (POINTS - 1)) ** 1.2;
      for (const k of [0, 1]) colors.set([c.r, c.g, c.b, fade], (i * 2 + k) * 4);
      if (i > 0) index.push(i * 2 - 2, i * 2 - 1, i * 2, i * 2 - 1, i * 2 + 1, i * 2);
    }
    this.position.setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('position', this.position);
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 4));
    geometry.setIndex(index);
    const material = new THREE.MeshBasicMaterial({
      vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false,
    });
    this.mesh = new THREE.Mesh(geometry, material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = order;
  }

  update(points: readonly TrailPoint[], origin: Vec3): void {
    const a = this.position.array as Float32Array;
    points.forEach(({ centre, right }, i) => {
      const w = this.width + this.spread * (i / POINTS);
      for (let k = 0; k < 3; k++) {
        a[i * 6 + k] = centre[k]! - origin[k]! - right[k]! * w;
        a[i * 6 + 3 + k] = centre[k]! - origin[k]! + right[k]! * w;
      }
    });
    this.position.needsUpdate = true;
  }
}

export class Trail {
  static readonly points = POINTS;
  readonly group = new THREE.Group();
  private readonly ribbons = [
    new Ribbon(0xff1f40, 0.92, 0.17, 0.2, 1),
    new Ribbon(0xffb3b0, 0.95, 0.06, 0.04, 2),
  ];

  constructor() {
    this.group.add(...this.ribbons.map((r) => r.mesh));
  }

  update(points: readonly TrailPoint[], origin: Vec3): void {
    for (const r of this.ribbons) r.update(points, origin);
  }
}
