import * as THREE from 'three/webgpu';
import {
  cameraPosition, clamp, color, float, instanceIndex, mix, modelWorldMatrix, positionGeometry, positionLocal, positionView, positionWorld, smoothstep,
  texture, uniform, uv, varying, vec2, vec3, vec4,
} from 'three/tsl';
import { Rng } from '../sim/rng';
import { skyColour, type Shader } from './look';

// Clouds are heaps of round lobes, painted once in code into small pictures.
// The pictures hold shape and light, not colour, so the shaders can cut them
// into crisp flat steps at any size and tint them to match the sky.

/** How far the soft edge reaches past a cloud's outline, in pixels. */
const EDGE = 8;

/** A small picture of heaped lobes, each lit like a ball. */
class Heap {
  /** Distance inside the outline, in pixels. Negative is outside. */
  readonly inside: Float32Array;
  readonly light: Float32Array;
  readonly height: Float32Array;

  constructor(readonly w: number, readonly h: number, private readonly wrapY = false) {
    this.inside = new Float32Array(w * h).fill(-EDGE);
    this.light = new Float32Array(w * h);
    this.height = new Float32Array(w * h).fill(-1e6);
  }

  /** `sun` points at the light. `share` is how much this lobe's own light counts, `base` fills in the rest. */
  lobe(cx: number, cy: number, cz: number, r: number, sun: readonly [number, number, number], base = 0.5, share = 1): void {
    const { w, h } = this;
    const reach = r + EDGE;
    for (let y = Math.ceil(cy - reach); y <= cy + reach; y++) {
      if (!this.wrapY && (y < 0 || y >= h)) continue;
      const row = (((y % h) + h) % h) * w;
      for (let x = Math.ceil(cx - reach); x <= cx + reach; x++) {
        const dx = x - cx;
        const dy = y - cy;
        const d2 = dx * dx + dy * dy;
        if (d2 > reach * reach) continue;
        const i = row + (x < 0 ? x + w : x >= w ? x - w : x);
        const d = Math.sqrt(d2);
        const nearest = r - d > this.inside[i]!;
        if (nearest) this.inside[i] = r - d;
        const dz = Math.sqrt(Math.max(0, r * r - d2));
        if (d < r) {
          if (cz + dz <= this.height[i]!) continue;
          this.height[i] = cz + dz;
          // Light spills past the outline, or cut-out edges would look dirty.
        } else if (!nearest || this.height[i]! > -1e6) continue;
        const lit = 0.5 + 0.5 * ((dx * sun[0] + dy * sun[1] + dz * sun[2]) / r);
        this.light[i] = base + (lit - base) * share;
      }
    }
  }
}

/** Averages each pixel with its neighbours, so flat steps get smooth borders. */
function soften(from: Float32Array, w: number, h: number): Float32Array {
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const row = y * w, above = ((y + h - 1) % h) * w, below = ((y + 1) % h) * w;
    for (let x = 0; x < w; x++) {
      const l = (x + w - 1) % w, r = (x + 1) % w;
      out[row + x] = from[row + x]! * 0.25
        + (from[row + l]! + from[row + r]! + from[above + x]! + from[below + x]!) * 0.125
        + (from[above + l]! + from[above + r]! + from[below + l]! + from[below + r]!) * 0.0625;
    }
  }
  return out;
}

function toTexture(data: Uint8Array, w: number, h: number, wrapY: boolean, mipmaps: boolean): THREE.DataTexture {
  const t = new THREE.DataTexture(data, w, h, THREE.RGBAFormat);
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = wrapY ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = mipmaps ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter;
  t.generateMipmaps = mipmaps;
  t.needsUpdate = true;
  return t;
}

const byte = (v: number): number => Math.max(0, Math.min(255, Math.round(v * 255)));
const outline = (inside: number): number => byte(0.5 + inside / (2 * EDGE));

const unit = (x: number, y: number, z: number): [number, number, number] => {
  const n = Math.hypot(x, y, z);
  return [x / n, y / n, z / n];
};

/**
 * One cumulus: a few big lobes under a dome, then smaller lobes budding off
 * them, so both the outline and the face look like cauliflower.
 */
function cumulus(heap: Heap, rng: Rng, cx: number, foot: number, width: number, height: number, sun: (x: number, y: number) => [number, number, number]): void {
  interface Lobe { x: number; y: number; z: number; r: number; base: number; share: number }
  const grow = (l: Lobe): Lobe => {
    heap.lobe(l.x, l.y, l.z, l.r, sun(l.x, l.y), l.base, l.share);
    return l;
  };
  let parents: Lobe[] = [];
  const lean = rng.range(-0.3, 0.3);
  const columns = 7;
  for (let i = 0; i < columns; i++) {
    const across = (i / (columns - 1)) * 2 - 1;
    const top = height * (1 - Math.abs(across - lean) ** 1.4 * 0.7) * rng.range(0.7, 1);
    const r = Math.max(5, Math.min(width * 0.2, top * 0.45) * rng.range(0.8, 1.15));
    for (let y = foot + top - r; y > foot - r * 0.5; y -= r * 0.95) {
      const up = Math.max(0, (y + r - foot) / height);
      const x = cx + across * width * 0.4 * (1 - 0.25 * up) + rng.range(-0.3, 0.3) * r;
      // The whole heap is darker towards its foot.
      parents.push(grow({ x, y, z: rng.range(-0.6, 0.3) * r, r: r * rng.range(0.85, 1.15), base: up * 0.56 - 0.06, share: 0.6 }));
    }
  }
  // Buds take their light from the lobe they grow on, so big shapes stay whole.
  for (const [each, least, most, share] of [[6, 0.34, 0.6, 0.42], [3, 0.3, 0.5, 0.3]] as const) {
    const buds: Lobe[] = [];
    for (const p of parents) {
      const s = sun(p.x, p.y);
      for (let n = 0; n < each; n++) {
        const a = rng.range(-0.5, Math.PI + 0.5);
        const out = rng.range(0.5, 1);
        const r = p.r * rng.range(least, most);
        if (r < 1.8) continue;
        const nx = Math.cos(a) * out, ny = Math.sin(a) * out, nz = Math.sqrt(1 - out * out);
        const lit = 0.5 + 0.5 * (nx * s[0] + ny * s[1] + nz * s[2]);
        buds.push(grow({ x: p.x + nx * p.r, y: p.y + ny * p.r, z: p.z + nz * p.r * 0.85, r, base: p.base + (lit - p.base) * p.share, share }));
      }
    }
    parents = buds;
  }
}

/** The strip of sky the horizon clouds cover, in radians. It repeats sideways. */
export const BANK = { width: (120 * Math.PI) / 180, low: (-5 * Math.PI) / 180, high: (27 * Math.PI) / 180 } as const;

let bank: THREE.DataTexture | null = null;

/** Clouds along the horizon. Red and green are the far row, blue and alpha the near one. */
export function bankTexture(sunAngle: number, sunHeight: number): THREE.DataTexture {
  if (bank) return bank;
  const w = 1024, h = 256;
  const perDegree = w / 120;
  const at = (degrees: number): number => w / 2 + degrees * perDegree;
  const up = (degrees: number): number => (degrees + 5) * (h / 32);
  const sx = at((sunAngle * 180) / Math.PI), sy = up((sunHeight * 180) / Math.PI);
  // Every lobe is lit from where the sun really is, with some light from above.
  const sun = (x: number, y: number): [number, number, number] => {
    const dx = sx - x, dy = sy - y;
    const n = Math.hypot(dx, dy) + 1;
    return unit((dx / n) * 0.75, (dy / n) * 0.45 + 0.55, 0.42);
  };
  const rng = new Rng(41);
  const far = new Heap(w, h);
  const near = new Heap(w, h);
  for (let d = -60; d < 60; d += 7.5) {
    // Low in front of the sun, taller away from it.
    const clear = Math.min(1, Math.abs(d - 8) / 26);
    cumulus(far, rng, at(d + rng.range(-2, 2)), up(-3), rng.range(11, 17) * perDegree, (4.5 + 7 * clear * rng.range(0.5, 1)) * (h / 32), sun);
  }
  // Placed by hand: a tower on the left, low steps by the sun, a shelf under the moon.
  for (const [d, wide, tall] of [[-48, 20, 14], [-31, 16, 9], [-15, 17, 19], [-4, 11, 7], [5, 9, 3.5], [17, 14, 7], [28, 17, 13], [43, 18, 18], [56, 14, 9]] as const) {
    cumulus(near, rng, at(d), up(-4), wide * perDegree, (tall + 4) * (h / 32), sun);
  }
  const farLight = soften(far.light, w, h), nearLight = soften(near.light, w, h);
  const data = new Uint8Array(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    data[i * 4] = outline(far.inside[i]!);
    data[i * 4 + 1] = byte(farLight[i]!);
    data[i * 4 + 2] = outline(near.inside[i]!);
    data[i * 4 + 3] = byte(nearLight[i]!);
  }
  return (bank = toTexture(data, w, h, false, false));
}

let sea: THREE.DataTexture | null = null;

/**
 * The cloud sea from above, and it tiles. Red is height, green is light, blue
 * is slow height for the big swells, and alpha is soft noise for the sky.
 */
export function seaTexture(): THREE.DataTexture {
  if (sea) return sea;
  const n = 512;
  const rng = new Rng(17);
  const heap = new Heap(n, n, true);
  const sun = unit(-0.62, 0.45, 0.62);
  const big: { x: number; y: number; r: number }[] = [];
  for (let i = 0; i < 90; i++) big.push({ x: rng.range(0, n), y: rng.range(0, n), r: rng.range(26, 62) });
  for (const b of big) heap.lobe(b.x, b.y, 0, b.r, sun, 0.3, 0.8);
  for (const [count, least, most] of [[620, 0.22, 0.45], [1500, 0.1, 0.22]] as const) {
    for (let i = 0; i < count; i++) {
      const b = rng.pick(big);
      const a = rng.range(0, Math.PI * 2);
      const out = Math.sqrt(rng.next()) * 0.95;
      const x = Math.cos(a) * out, y = Math.sin(a) * out, z = Math.sqrt(1 - out * out);
      const lit = 0.5 + 0.5 * (x * sun[0] + y * sun[1] + z * sun[2]);
      heap.lobe(b.x + x * b.r, b.y + y * b.r, z * b.r * 0.92, b.r * rng.range(least, most), sun, lit * lit, 0.45);
    }
  }
  const slow = noise(rng, n, [[4, 1], [8, 0.5]]);
  const soft = noise(rng, n, [[4, 1], [8, 0.6], [16, 0.4], [32, 0.26], [64, 0.16]]);
  const light = soften(soften(heap.light, n, n), n, n);
  const data = new Uint8Array(n * n * 4);
  for (let i = 0; i < n * n; i++) {
    data[i * 4] = byte(Math.max(0, heap.height[i]!) / 70);
    data[i * 4 + 1] = byte(light[i]!);
    data[i * 4 + 2] = byte(slow[i]!);
    data[i * 4 + 3] = byte(soft[i]!);
  }
  sea = toTexture(data, n, n, true, true);
  sea.anisotropy = 4;
  return sea;
}

/** Smooth tiling noise from 0 to 1, summed from grids of different sizes. */
function noise(rng: Rng, n: number, layers: readonly (readonly [number, number])[]): Float32Array {
  const out = new Float32Array(n * n);
  for (const [cells, weight] of layers) {
    const grid = Float32Array.from({ length: cells * cells }, () => rng.next());
    const ease = (t: number): number => t * t * (3 - 2 * t);
    for (let y = 0; y < n; y++) {
      const v = (y / n) * cells, j = Math.floor(v), fy = ease(v - j);
      const a = j * cells, b = ((j + 1) % cells) * cells;
      for (let x = 0; x < n; x++) {
        const u = (x / n) * cells, i = Math.floor(u), i2 = (i + 1) % cells, fx = ease(u - i);
        const top = grid[a + i]! + (grid[a + i2]! - grid[a + i]!) * fx;
        const low = grid[b + i]! + (grid[b + i2]! - grid[b + i]!) * fx;
        out[y * n + x]! += (top + (low - top) * fy) * weight;
      }
    }
  }
  let min = Infinity, max = -Infinity;
  for (const v of out) {
    if (v < min) min = v;
    if (v > max) max = v;
  }
  return out.map((v) => (v - min) / (max - min));
}

let puffs: THREE.DataTexture | null = null;

/** Four loose clouds in a row. Red is the outline, green the light. */
export function puffTexture(): THREE.DataTexture {
  if (puffs) return puffs;
  const size = 160, w = size * 4;
  const rng = new Rng(23);
  const heap = new Heap(w, size);
  const sun = unit(-0.35, 0.8, 0.45);
  for (let i = 0; i < 4; i++) {
    const cx = (i + 0.5) * size;
    cumulus(heap, rng, cx, size * 0.3, size * 0.74, size * rng.range(0.4, 0.55), () => sun);
  }
  const data = new Uint8Array(w * size * 4);
  for (let i = 0; i < w * size; i++) {
    data[i * 4] = outline(heap.inside[i]!);
    data[i * 4 + 1] = byte(heap.light[i]!);
    data[i * 4 + 3] = 255;
  }
  return (puffs = toTexture(data, w, size, false, true));
}

/** Three flat tones with crisp borders: violet shade, rose, then peach light. */
export function celCloud(light: Shader, shade: Shader, middle: Shader, lit: Shader, soft = 0.025): Shader {
  return mix(
    mix(shade, middle, smoothstep(0.44 - soft, 0.44 + soft, light)),
    lit, smoothstep(0.66 - soft, 0.66 + soft, light),
  );
}

/** How far below the ship the cloud sea lies, in metres. The steepest dives stay above it. */
const SEA_DEPTH = 96;
const SEA_TILE = 300;

/** The floor of the world: one solid sheet of cloud that everything sinks into. */
export class CloudSea {
  readonly mesh: THREE.Mesh;
  private readonly offset = uniform(new THREE.Vector2());

  constructor() {
    const map = seaTexture();
    // The sheet follows the ship, so the pattern is looked up by true position.
    const spot = (modelWorldMatrix.mul(vec4(positionGeometry, 1)).xz as Shader).add(this.offset);
    const place = varying(vec2(spot.x, spot.y.negate()).div(SEA_TILE)) as Shader;
    const swell = (texture(map, place.mul(0.5)) as Shader).level(float(0)).b;
    const m = new THREE.MeshBasicNodeMaterial({ fog: false });
    m.positionNode = positionLocal.add(vec3(0, swell.sub(0.6).mul(26), 0));
    // Big heaps, with smaller ones on top, and slow swells to break up the repeats.
    const heaps = (texture(map, place) as Shader).g;
    const lumps = (texture(map, place.mul(vec2(2.7, 2.7)).add(vec2(0.37, 0.11))) as Shader).g;
    const light = heaps.mul(0.72).add(lumps.mul(0.36)).add((varying(swell) as Shader).mul(0.4)).sub(0.37);
    const paint = celCloud(light, color(0x7565a2), color(0xa283b8), color(0xdca6ba), 0.03);
    const away = positionView.z.negate();
    const haze = smoothstep(110, 430, away).pow(0.8);
    m.colorNode = mix(paint, skyColour(positionWorld.sub(cameraPosition)), clamp(haze, 0, 1));

    const sheet = new THREE.PlaneGeometry(520, 620, 26, 40).rotateX(-Math.PI / 2).translate(0, -SEA_DEPTH, -270);
    this.mesh = new THREE.Mesh(sheet, m);
    this.mesh.frustumCulled = false;
  }

  update(heading: number, x: number, z: number): void {
    this.mesh.rotation.y = -heading;
    // Wrapped, so the numbers stay small and sharp on a phone.
    const wrap = SEA_TILE * 200;
    this.offset.value.set(x % wrap, z % wrap);
  }
}

const PUFFS = 9;
const PUFF_RANGE = 250;
/** Clear air kept around the centre of the track, in metres. */
export const PUFF_GAP = 18;

/** Loose clouds that slide past low and wide of the ship. */
export class Puffs {
  readonly mesh: THREE.InstancedMesh;
  private readonly spots: { at: number; angle: number; size: number }[] = [];
  private readonly forward = new THREE.Vector3();
  private readonly back = new THREE.Vector3();
  private readonly right = new THREE.Vector3();
  private readonly up = new THREE.Vector3();
  private readonly turn = new THREE.Matrix4();

  constructor() {
    const rng = new Rng(77);
    for (let i = 0; i < PUFFS; i++) {
      const angle = -rng.range(0.8, 1.25);
      this.spots.push({
        at: ((i + rng.range(0, 0.6)) / PUFFS) * PUFF_RANGE,
        angle: i % 2 ? angle : Math.PI - angle,
        size: rng.range(24, 42),
      });
    }
    const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false });
    const column = varying((instanceIndex as Shader).toFloat().mod(4)) as Shader;
    const at = uv() as Shader;
    const map = texture(puffTexture(), vec2(at.x.add(column.add(0.5).floor()).div(4), at.y)) as Shader;
    const paint = celCloud(map.g, color(0x8674b0), color(0xbf90ba), color(0xf3bbb8));
    const away = positionView.z.negate();
    const haze = smoothstep(60, PUFF_RANGE, away);
    const shown = smoothstep(14, 46, away).mul(smoothstep(PUFF_RANGE, PUFF_RANGE * 0.72, away));
    // The foot of each cloud thins out instead of ending in a line.
    const body = smoothstep(0.46, 0.54, map.r).mul(smoothstep(0.2, 0.5, at.y));
    m.colorNode = vec4(mix(paint, skyColour(positionWorld.sub(cameraPosition)), haze.mul(0.75)) as Shader, body.mul(shown).mul(0.92));
    this.mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), m, PUFFS);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
  }

  /** `travelled` is how far the ship has flown, in metres. */
  update(camera: THREE.Camera, travelled: number): void {
    const { forward, right, up, turn } = this;
    camera.getWorldDirection(forward);
    right.crossVectors(forward, THREE.Object3D.DEFAULT_UP).normalize();
    up.crossVectors(right, forward);
    turn.makeBasis(right, up, this.back.copy(forward).negate());
    this.spots.forEach(({ at, angle, size }, i) => {
      const away = ((((at - travelled) % PUFF_RANGE) + PUFF_RANGE) % PUFF_RANGE) + 6;
      // The track bends, so clouds further ahead need a wider berth.
      const out = PUFF_GAP + 8 + size * 0.5 + 0.0021 * away * away;
      const x = Math.cos(angle) * out, y = Math.sin(angle) * out;
      turn.setPosition(
        camera.position.x + forward.x * away + right.x * x + up.x * y,
        camera.position.y + forward.y * away + right.y * x + up.y * y,
        camera.position.z + forward.z * away + right.z * x + up.z * y,
      );
      const a = this.mesh.instanceMatrix.array as Float32Array;
      turn.toArray(a, i * 16);
      for (let k = 0; k < 3; k++) {
        a[i * 16 + k]! *= size;
        a[i * 16 + 4 + k]! *= size;
      }
    });
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}
