import * as THREE from 'three/webgpu';
import { Rng } from '../sim/rng';

// Brushwork, painted once by code when the game opens. Each picture holds shape
// and light, never colour, so one leaf serves a red canyon and a teal reef.
// Red is how light a dab is. Alpha is where there is paint at all.

type Brush = CanvasRenderingContext2D;
function canvas(w: number, h: number, paint: (c: Brush, rng: Rng) => void, seed: number, repeat = false): THREE.CanvasTexture {
  const el = document.createElement('canvas');
  el.width = w;
  el.height = h;
  const c = el.getContext('2d', { willReadFrequently: true })!;
  paint(c, new Rng(seed));
  const t = new THREE.CanvasTexture(el);
  t.colorSpace = THREE.NoColorSpace;
  t.wrapS = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  return t;
}
const grey = (v: number, a = 1): string => {
  const n = Math.round(Math.max(0, Math.min(1, v)) * 255);
  return `rgba(${n},${n},${n},${a})`;
};
/** One dab: a short, tapered stroke. */
function dab(c: Brush, x: number, y: number, long: number, wide: number, turn: number): void {
  c.save();
  c.translate(x, y);
  c.rotate(turn);
  c.beginPath();
  c.moveTo(-long, 0);
  c.quadraticCurveTo(0, -wide, long, 0);
  c.quadraticCurveTo(0, wide, -long, 0);
  c.fill();
  c.restore();
}

/** Two crowns of leaves, a low bush, and trailing vines. Each fills a quarter. */
export const leaves = (): THREE.Texture => canvas(512, 512, (c, rng) => {
  const crown = (ox: number, oy: number, w: number, h: number, rows: number, flat: number): void => {
    // A few flat pads of leaves, dark below and bright on top, as an old pine carries them.
    const pads = Array.from({ length: rows }, (_, i) => {
      const k = rows === 1 ? 0.5 : i / (rows - 1);
      return { x: ox + w * (0.5 + rng.range(-0.17, 0.17) * (0.4 + k)), y: oy + h * (0.24 + k * 0.5), rx: w * (0.2 + 0.22 * k) * rng.range(0.85, 1.1), ry: h * flat * rng.range(0.85, 1.15) };
    }).reverse();
    for (const p of pads) for (let layer = 0; layer < 5; layer++) {
      const up = layer / 4;
      for (let i = 0; i < 150; i++) {
        const a = rng.range(0, Math.PI * 2), r = Math.sqrt(rng.next()), x = p.x + Math.cos(a) * r * p.rx * (1 - up * 0.2), y = p.y + Math.sin(a) * r * p.ry * (1 - up * 0.45) - up * p.ry * 0.75;
        c.fillStyle = grey(0.1 + up * 0.62 + rng.range(-0.1, 0.12) + (p.y - y) / h * 0.4);
        if (x < ox + 7 || x > ox + w - 7 || y < oy + 7 || y > oy + h - 7) continue;
        dab(c, x, y, rng.range(3, 7.5), rng.range(1.6, 3.6), rng.range(-0.7, 0.7));
      }
    }
  };
  crown(0, 0, 256, 256, 4, 0.13);
  crown(256, 0, 256, 256, 3, 0.16);
  crown(0, 330, 256, 182, 2, 0.24);
  for (let i = 0; i < 13; i++) {
    let x = 270 + i * 18 + rng.range(-5, 5), y = 262;
    const long = rng.range(90, 236);
    for (let d = 0; d < long; d += 5) {
      const thin = 1 - d / long;
      c.fillStyle = grey(0.2 + 0.5 * thin * rng.next() + 0.2 * thin);
      for (let k = 0; k < 1 + 4 * thin; k++) dab(c, x + rng.range(-7, 7) * thin, y + d, rng.range(3, 6), rng.range(1.2, 2.6), rng.range(0.7, 2.4));
      x += rng.range(-1.2, 1.2);
    }
  }
}, 5);

/** A bank of mist: heaped soft lobes, bright on top. */
export const mist = (): THREE.Texture => canvas(256, 128, (c, rng) => {
  for (let i = 0; i < 90; i++) {
    const k = i / 90, x = 128 + rng.range(-1, 1) * 84 * (1 - k * 0.35), y = 84 - k * 34 + rng.range(-12, 14), r = rng.range(16, 34) * (1 - k * 0.35), g = c.createRadialGradient(x, y - r * 0.2, 0, x, y, r);
    g.addColorStop(0, grey(0.35 + k * 0.65, 0.2));
    g.addColorStop(0.55, grey(0.3 + k * 0.6, 0.12));
    g.addColorStop(1, grey(0.3 + k * 0.6, 0));
    c.fillStyle = g;
    c.fillRect(x - r, y - r, r * 2, r * 2);
  }
}, 9);

/** The old world on the skyline: broken towers and arches, three ranges deep. Red is how near a range is. */
export const skyline = (): THREE.Texture => canvas(2048, 512, (c, rng) => {
  const W = 2048, foot = 512;
  // Drawn twice, one picture apart, so it joins up all the way round.
  const both = (paint: (x: number) => void, x: number): void => { for (const o of [0, -W, W]) paint(x + o); };
  for (const [near, count, tall] of [[0.12, 34, 330], [0.36, 26, 260], [0.68, 24, 170]] as const) {
    for (let i = 0; i < count; i++) {
      const x = ((i + rng.range(-0.4, 0.4)) / count) * W, w = rng.range(16, 62) * (0.7 + near * 0.8), h = tall * rng.range(0.35, 1) ** 1.3, steps = 2 + Math.floor(rng.next() * 4), spike = rng.next() < 0.45, cuts = Array.from({ length: steps }, () => [rng.range(-0.18, 0.18), rng.range(0.55, 0.95)] as const);
      both((at) => {
        const g = c.createLinearGradient(0, foot - h, 0, foot);
        g.addColorStop(0, grey(near + 0.08));
        g.addColorStop(1, grey(near * 0.35));
        c.fillStyle = g;
        let half = w / 2, low = foot, mid = at;
        for (const [k, [shift, keep]] of cuts.entries()) {
          const top = foot - (h * (k + 1)) / steps;
          c.beginPath();
          c.moveTo(mid - half * 1.06, low);
          c.lineTo(mid - half, top);
          c.lineTo(mid + half * 0.3, top - half * 0.22);
          c.lineTo(mid + half, top + half * 0.15);
          c.lineTo(mid + half * 1.06, low);
          c.fill();
          mid += shift * half;
          low = top + 2;
          half *= keep;
        }
        if (spike) {
          c.beginPath();
          c.moveTo(mid - half * 0.5, low);
          c.lineTo(mid, low - h * 0.34);
          c.lineTo(mid + half * 0.5, low);
          c.fill();
        }
      }, x);
      if (i % 4 === 1) {
        const r = rng.range(46, 96) * (0.8 + near * 0.6), y = foot - rng.range(20, 90) - r * 0.2;
        both((at) => {
          c.strokeStyle = grey(near * 0.9);
          c.lineWidth = r * 0.2;
          c.beginPath();
          c.arc(at + r, y, r, Math.PI, rng.next() < 0.5 ? Math.PI * 1.72 : Math.PI * 2);
          c.stroke();
          c.fillStyle = grey(near * 0.8);
          c.fillRect(at - r * 0.12, y, r * 0.24, foot - y);
          c.fillRect(at + r * 1.88, y, r * 0.24, foot - y);
        }, x);
      }
    }
  }
}, 21, true);
