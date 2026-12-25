import * as THREE from 'three/webgpu';

const SIZE = 512;
const hash = (x: number, y: number, k: number): number => {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(k, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
const smooth = (u: number, v: number, w: number, h: number, k: number): number => {
  const x = u * w, y = v * h, i = Math.floor(x), j = Math.floor(y), a = x - i, b = y - j;
  const p = a * a * (3 - 2 * a), q = b * b * (3 - 2 * b);
  const at = (m: number, n: number): number => hash((i + m) % w, (j + n) % h, k);
  return (at(0, 0) * (1 - p) + at(1, 0) * p) * (1 - q) + (at(0, 1) * (1 - p) + at(1, 1) * p) * q;
};

/** Broken plates: how light each one is, its lit top edge, and the dark crack below it. */
function plates(u: number, v: number, w: number, h: number, k: number): [tone: number, lit: number, crack: number] {
  const x = u * w, y = v * h, i = Math.floor(x), j = Math.floor(y);
  let first = 9, second = 9, tone = 0, ax = 0, ay = 0, bx = 0, by = 0;
  for (let n = -1; n <= 1; n++) for (let m = -1; m <= 1; m++) {
    const p = (i + m + w) % w, q = (j + n + h) % h;
    const dx = i + m + 0.12 + hash(p, q, k) * 0.76 - x, dy = j + n + 0.12 + hash(p, q, k + 1) * 0.76 - y;
    // Square distance makes blocks, not bubbles.
    const d = Math.max(Math.abs(dx), Math.abs(dy)) * 0.72 + (Math.abs(dx) + Math.abs(dy)) * 0.28;
    if (d < first) {
      [second, bx, by] = [first, ax, ay];
      [first, ax, ay, tone] = [d, dx, dy, hash(p, q, k + 2)];
    } else if (d < second) [second, bx, by] = [d, dx, dy];
  }
  const edge = second - first, gx = bx - ax, gy = by - ay, l = Math.hypot(gx, gy) || 1;
  const near = Math.max(0, 1 - edge / 0.17), thin = Math.max(0, 1 - edge / 0.055);
  const up = (gy * 0.86 - gx * 0.5) / l;
  return [tone, near * Math.max(0, up), Math.max(thin, near * Math.max(0, -up) * 0.8)];
}

let made: THREE.DataTexture | null = null;
/**
 * Painted rock, made from code. R: how light each broken plate is, with brush
 * strokes. G: the edge that catches the light. B: cracks and shade under
 * ledges. A: streaks, as a dry brush leaves them.
 */
export function stoneTexture(): THREE.DataTexture {
  if (made) return made;
  const data = new Uint8Array(SIZE * SIZE * 4);
  for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
    let u = x / SIZE, v = y / SIZE;
    const brush = smooth(u, v, 90, 14, 5) * 0.6 + smooth(u, v, 200, 24, 6) * 0.4;
    // Nothing broken by hand runs dead straight.
    u = (u + (smooth(u, v, 9, 9, 7) - 0.5) * 0.045 + (smooth(u, v, 30, 30, 8) - 0.5) * 0.012 + 1) % 1;
    v = (v + (smooth(x / SIZE, v, 9, 9, 9) - 0.5) * 0.045 + (smooth(x / SIZE, y / SIZE, 34, 34, 10) - 0.5) * 0.01 + 1) % 1;
    const big = plates(u, v, 5, 4, 20), small = plates(u, v, 13, 9, 30), cloud = smooth(u, v, 6, 6, 12);
    const o = (y * SIZE + x) * 4;
    data[o] = 255 * Math.min(1, Math.max(0, big[0] * 0.42 + small[0] * 0.24 + brush * 0.16 + cloud * 0.18));
    data[o + 1] = 255 * Math.min(1, big[1] + small[1] * 0.5 * (small[0] > 0.45 ? 1 : 0.25));
    data[o + 2] = 255 * Math.min(1, big[2] + small[2] * 0.5);
    data[o + 3] = 255 * brush;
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
