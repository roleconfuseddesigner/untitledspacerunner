import * as THREE from 'three/webgpu';
import bossesUrl from './art/bosses.webp';
import { BOSS_DATA, BOSSES } from './bosses-data';

// Models made in Blender by `scripts/models/`. They travel as one run of bytes:
// 14 for each corner (place, normal, how much sky it sees, its spot on the
// painting), then the indices.

/** Where a piece starts, its corners and its indices. */
export type Run = readonly [at: number, corners: number, indices: number];
export const unpack = (data: string): Uint8Array => Uint8Array.from(atob(data), (c) => c.charCodeAt(0));

/** One mesh from one or more pieces, with `unit` steps to a metre. `skin` is the spot on the painting, and the open sky. */
export function model(bytes: Uint8Array, runs: readonly Run[], unit = 6000): THREE.BufferGeometry {
  const all = runs.reduce((n, r) => n + r[1], 0), place = new Float32Array(all * 3), normal = new Float32Array(all * 3), skin = new Float32Array(all * 3), index: number[] = [];
  let n = 0;
  for (const [at, corners, indices] of runs) {
    const v = new DataView(bytes.buffer, at);
    for (let i = 0; i < corners; i++) {
      const from = i * 14, to = (n + i) * 3;
      for (let k = 0; k < 3; k++) {
        place[to + k] = v.getInt16(from + k * 2, true) / unit;
        normal[to + k] = v.getInt8(from + 6 + k) / 127;
      }
      skin[to] = v.getUint16(from + 10, true) / 65535;
      skin[to + 1] = v.getUint16(from + 12, true) / 65535;
      skin[to + 2] = v.getUint8(from + 9) / 255;
    }
    for (let i = 0; i < indices; i++) index.push(n + v.getUint16(corners * 14 + i * 2, true));
    n += corners;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(place, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
  g.setAttribute('skin', new THREE.BufferAttribute(skin, 3));
  g.setIndex(index);
  return g;
}

/** The bosses, and the picture they share. */
export const boss = (which: keyof typeof BOSSES): THREE.BufferGeometry => model((bossBytes ??= unpack(BOSS_DATA)), [BOSSES[which]], 900);
let bossBytes: Uint8Array | null = null, bossPicture: THREE.Texture | null = null;
export const bossPainting = (): THREE.Texture => (bossPicture ??= painting(bossesUrl));
/** A painting that a model wears. */
export function painting(url: string): THREE.Texture {
  const t = new THREE.TextureLoader().load(url);
  t.colorSpace = THREE.SRGBColorSpace;
  t.flipY = false;
  t.anisotropy = 4;
  return t;
}
