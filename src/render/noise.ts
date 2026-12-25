import * as THREE from 'three/webgpu';

const SIZE = 256;

/** A repeatable 0 to 1 number for a grid point. */
function hash(x: number, y: number, seed: number): number {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(seed, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Smooth noise that repeats every `cells`, so the picture tiles. */
function smooth(u: number, v: number, cells: number, seed: number): number {
  const x = u * cells, y = v * cells;
  const x0 = Math.floor(x), y0 = Math.floor(y);
  const fx = x - x0, fy = y - y0;
  const a = fx * fx * (3 - 2 * fx), b = fy * fy * (3 - 2 * fy);
  const at = (i: number, j: number): number => hash((x0 + i) % cells, (y0 + j) % cells, seed);
  return (at(0, 0) * (1 - a) + at(1, 0) * a) * (1 - b) + (at(0, 1) * (1 - a) + at(1, 1) * a) * b;
}

/** Distance to the nearest crack between random cells, 0 on the crack. */
function cracks(u: number, v: number, cells: number, seed: number): number {
  const x = u * cells, y = v * cells;
  const x0 = Math.floor(x), y0 = Math.floor(y);
  let first = 9, second = 9;
  for (let j = -1; j <= 1; j++) {
    for (let i = -1; i <= 1; i++) {
      const cx = (x0 + i + cells) % cells, cy = (y0 + j + cells) % cells;
      const d = Math.hypot(x0 + i + hash(cx, cy, seed) - x, y0 + j + hash(cx, cy, seed + 1) - y);
      if (d < first) [first, second] = [d, first];
      else if (d < second) second = d;
    }
  }
  return Math.min(1, (second - first) * 1.6);
}

let made: THREE.DataTexture | null = null;

/**
 * One tiling noise picture that every shader shares, made from code.
 * R: soft clouds of noise. G: cracks, dark on the line. B: ridges, like rock
 * strata or fire. A: fine grain.
 */
export function noiseTexture(): THREE.DataTexture {
  if (made) return made;
  const data = new Uint8Array(SIZE * SIZE * 4);
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const u = x / SIZE, v = y / SIZE;
      let soft = 0, ridge = 0, size = 0.5;
      for (let o = 0; o < 5; o++) {
        const cells = 4 << o;
        soft += smooth(u, v, cells, 3 + o) * size;
        ridge += (1 - Math.abs(smooth(u, v, cells, 40 + o) * 2 - 1)) * size;
        size /= 2;
      }
      const k = (y * SIZE + x) * 4;
      data[k] = 255 * Math.min(1, Math.max(0, (soft - 0.22) * 1.8));
      data[k + 1] = 255 * Math.min(cracks(u, v, 7, 11), 0.35 + 0.65 * cracks(u, v, 17, 23));
      data[k + 2] = 255 * Math.min(1, Math.max(0, (ridge - 0.35) * 1.9));
      data[k + 3] = 255 * (0.6 * smooth(u, v, 64, 77) + 0.4 * hash(x, y, 78));
    }
  }
  const t = new THREE.DataTexture(data, SIZE, SIZE, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return (made = t);
}
