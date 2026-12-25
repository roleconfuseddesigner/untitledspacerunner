import * as THREE from 'three/webgpu';
import { Carver } from '../render/parts';
import type { Vec3 } from '../sim/track';
import { creature } from './actors';
import { IDS, PARTS, type Build, type PartId } from './parts';

/** Every part you take is bolted onto the ship, and grows with each copy. */
export class Fittings {
  readonly group = new THREE.Group();
  private readonly meshes = new Map<PartId, THREE.Mesh>();
  private readonly material = creature(1.35);

  constructor(host: THREE.Group) {
    host.add(this.group);
  }

  update(build: Build, time: number): void {
    for (const id of IDS) {
      const n = build[id];
      let mesh = this.meshes.get(id);
      if (n > 0 && !mesh) {
        const g = SHAPES[id]?.();
        if (!g) continue;
        g.setAttribute('tint', new THREE.Float32BufferAttribute(Array.from({ length: g.getAttribute('position').count }, () => [1, 1, 1, 0]).flat(), 4));
        mesh = new THREE.Mesh(g, this.material);
        mesh.frustumCulled = false;
        this.meshes.set(id, mesh);
        this.group.add(mesh);
      }
      if (!mesh) continue;
      mesh.visible = n > 0;
      const size = 0.56 + n * 0.1;
      mesh.scale.setScalar(size);
      if (id === 'undertow') mesh.rotation.y = time * 2;
    }
  }
}

const hot = (id: PartId, sides = 5) => ({ colour: PARTS[id].colour, glow: true, rim: 0, sides });
const metal = (colour = 0x4d3a5e, sides = 5) => ({ colour, sides, rim: 0.05, rimColour: 0xffa07c });
const up = ([x, y, z]: Vec3): Vec3 => [x, z, y];

const SHAPES: Partial<Record<PartId, () => THREE.BufferGeometry>> = {
  // Two burning vents at the tail.
  ember: () => new Carver().pair((c, s) => {
    c.crystal([[0.9, 0.3, 0.3, s * 1.25, 0.1], [1.9, 0.42, 0.42, s * 1.35, 0.1]], metal());
    c.crystal([[1.85, 0.34, 0.34, s * 1.35, 0.1], [2.5, 0, 0, s * 1.4, 0.1]], hot('ember'));
  }).geometry(),
  // A ring that turns under the hull.
  undertow: () => {
    const c = new Carver();
    for (let i = 0; i < 6; i++) {
      const a = i * 1.047;
      c.blade([Math.cos(a) * 1.7, -0.7, Math.sin(a) * 1.7], [Math.cos(a + 0.8) * 1.9, -0.7, Math.sin(a + 0.8) * 1.9], [0, 1, 0], 0.22, 0.12, hot('undertow', 4));
    }
    return c.geometry();
  },
  // Barrels strapped to the back.
  keg: () => new Carver().pair((c, s) => {
    c.crystal([[-0.1, 0.36, 0.36, s * 0.55, 0.62], [1.1, 0.36, 0.36, s * 0.55, 0.62]], metal(0x8a4a3a, 7));
    c.crystal([[0.35, 0.39, 0.39, s * 0.55, 0.62], [0.6, 0.39, 0.39, s * 0.55, 0.62]], hot('keg', 7));
  }).geometry(),
  ricochet: () => new Carver().pair((c, s) => c.crystal([[-1.9, 0, 0, s * 0.75, 0.1], [-1.1, 0.26, 0.26, s * 0.85, 0.1], [-0.4, 0, 0, s * 0.95, 0.1]], hot('ricochet', 3))).geometry(),
  // Hooked claws, open wide.
  thief: () => new Carver().pair((c, s) => {
    c.blade([s * 1.5, 0, 0.4], [s * 2.9, 0.3, -0.8], [0, 0, 1], 0.3, 0.14, metal());
    c.blade([s * 2.75, 0.3, -0.6], [s * 2, 0.3, -2.1], [0, 1, 0], 0.22, 0.14, hot('thief', 4));
  }).geometry(),
  // A heavy ram.
  bowling: () => new Carver()
    .crystal([[-3, 0.1, 0.1], [-2.5, 0.95, 0.5], [-1.9, 1.15, 0.6], [-1.7, 0.9, 0.4]], metal(0x7a6a8e, 6))
    .crystal([[-2.35, 1.12, 0.56], [-2.2, 1.18, 0.6]], hot('bowling', 6)).geometry(),
  // An aerial that calls the sky down.
  meteor: () => new Carver().blade([0, 0.4, 0.8], [0, 2.4, 1.7], [0, 0, 1], 0.24, 0.12, metal()).crystal([[2.1, 0, 0, 0, 1.6], [2.5, 0.28, 0.28, 0, 1.65], [2.95, 0, 0, 0, 1.7]], { ...hot('meteor'), place: up }).geometry(),
  // Striking plates under each wing.
  flint: () => new Carver().pair((c, s) => {
    c.blade([s * 1.2, -0.25, -0.4], [s * 2.5, -0.35, 0.8], [0, 0, 1], 0.34, 0.12, metal(0x8a6a5a));
    c.blade([s * 1.5, -0.42, -0.1], [s * 2.6, -0.5, 1], [0, 0, 1], 0.12, 0.08, hot('flint', 4));
  }).geometry(),
  arc: () => new Carver().pair((c, s) => {
    c.blade([s * 1.1, 0.2, 0.9], [s * 1.9, 1.7, 1.3], [0, 0, 1], 0.14, 0.1, metal());
    c.crystal([[1.45, 0, 0, s * 1.9, 1.3], [1.75, 0.24, 0.24, s * 1.95, 1.32], [2.05, 0, 0, s * 2, 1.35]], { ...hot('arc'), place: up });
  }).geometry(),
  hearts: () => new Carver().pair((c, s) => [0, 0.55].forEach((d) => c.crystal([[0.1, 0, 0, s * (1.3 + d), 0.32], [0.45, 0.2, 0.2, s * (1.3 + d), 0.32], [0.9, 0, 0, s * (1.3 + d), 0.32]], hot('hearts')))).geometry(),
  // A black heart in a bright shell.
  star: () => new Carver()
    .crystal([[-0.7, 0.2, 0.2], [-0.35, 0.62, 0.62], [0.35, 0.62, 0.62], [0.7, 0.2, 0.2]], { sides: 7, colour: 0x08040f, rim: 0.12, rimColour: 0xa98cff, place: ([x, y, z]) => [x * 0.7, y * 0.7 + 1, z * 0.7 + 1.1] })
    .geometry(),
  turncoat: () => new Carver().pair((c, s) => c.blade([s * 0.3, 0.3, 1.3], [s * 1.2, 0.9, 3.4], [1, 0, 0], 0.32, 0.06, hot('turncoat', 4))).geometry(),
  // Ice along both wings.
  frost: () => new Carver().pair((c, s) => [0.9, 1.4, 1.9].forEach((x, i) => c.blade([s * x, 0.1, 0.5], [s * (x + 0.35), 1.1 - i * 0.2, 0.9], [0, 0, 1], 0.17, 0.12, hot('frost', 4)))).geometry(),
  echo: () => new Carver().pair((c, s) => c.blade([s * 2, 0, 1.2], [s * 3.1, 0, 2.6], [0, 0, 1], 0.3, 0.05, hot('echo', 4))).geometry(),
};
