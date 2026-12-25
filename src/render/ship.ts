import * as THREE from 'three/webgpu';

const HULL = 0x1b1c24;
const HULL_LIGHT = 0x33343f;
export const CRIMSON = 0xff2342;
/** Engine positions on the ship, shared with the trails. */
export const ENGINE = { x: 0.62, y: -0.02, z: 1.25 } as const;

type P = [number, number, number];

/** Flat-shaded triangles from a list of faces. Points forward along -z. */
function facets(faces: P[][], material: THREE.Material): THREE.Mesh {
  const v: number[] = [];
  for (const f of faces) for (let i = 1; i < f.length - 1; i++) v.push(...f[0]!, ...f[i]!, ...f[i + 1]!);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
  g.computeVertexNormals();
  return new THREE.Mesh(g, material);
}

const flip = (faces: P[][]): P[][] => faces.map((f) => f.map(([x, y, z]): P => [-x, y, z]));

export class Ship {
  readonly group = new THREE.Group();
  private readonly core = new THREE.MeshBasicMaterial({ color: CRIMSON, fog: false });
  private readonly hull: THREE.MeshLambertMaterial;
  private readonly wing: THREE.MeshLambertMaterial;
  private readonly crimson = new THREE.Color(CRIMSON);
  private readonly dim = new THREE.Color(0x7a1626);

  constructor() {
    const solid = { side: THREE.DoubleSide, flatShading: true, fog: false } as const;
    this.hull = new THREE.MeshLambertMaterial({ color: HULL, ...solid });
    this.wing = new THREE.MeshLambertMaterial({ color: HULL_LIGHT, ...solid });

    const nose: P = [0, 0, -2.5];
    const body: P[][] = [
      [nose, [0.34, 0.1, 0], [0, 0.46, 0.1]],
      [nose, [0, -0.26, 0.2], [0.34, 0.1, 0]],
      [[0, 0.46, 0.1], [0.34, 0.1, 0], [0.3, 0.1, 1.3], [0, 0.34, 1.35]],
      [[0.34, 0.1, 0], [0, -0.26, 0.2], [0, -0.24, 1.35], [0.3, 0.1, 1.3]],
      [[0, 0.34, 1.35], [0.3, 0.1, 1.3], [0, -0.24, 1.35]],
    ];
    const wings: P[][] = [
      [[0.3, 0.12, -0.7], [2.15, -0.28, 1.5], [0.95, 0.1, 1.05], [0.3, 0.2, 0.9]],
      [[0.3, 0.0, -0.7], [0.95, -0.12, 1.05], [2.15, -0.28, 1.5]],
      [[0.8, 0.12, 0.35], [1.35, 0.62, 1.7], [0.95, 0.1, 1.25]],
    ];
    this.group.add(facets([...body, ...flip(body)], this.hull), facets([...wings, ...flip(wings)], this.wing));
    for (const side of [-1, 1]) {
      const pod = new THREE.Mesh(new THREE.CylinderGeometry(0.27, 0.2, 1.5, 6), this.hull);
      pod.rotation.x = Math.PI / 2;
      pod.position.set(side * ENGINE.x, ENGINE.y, 0.5);
      const glow = new THREE.Mesh(new THREE.CircleGeometry(0.2, 6), this.core);
      glow.position.set(side * ENGINE.x, ENGINE.y, ENGINE.z + 0.02);
      this.group.add(pod, glow);
    }
  }

  /** Pale while invulnerable. Engines dim while the dash recharges. */
  setState(invulnerable: boolean, charging: number): void {
    this.hull.emissive.setHex(invulnerable ? 0xb9bccb : 0);
    this.wing.emissive.setHex(invulnerable ? 0xb9bccb : 0);
    this.core.color.copy(this.crimson).lerp(this.dim, charging);
  }
}
