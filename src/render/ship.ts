import * as THREE from 'three/webgpu';
import {
  abs, attribute, cameraPosition, clamp, color, dot, exp, float, Fn, length, mix, normalize, normalWorld, positionGeometry,
  positionWorld, smoothstep, texture, time, uniform, vec2, vec3, vec4,
} from 'three/tsl';
import { PLAIN, type SetId, type Worn } from '../demos/frames';
import { stoneTexture } from '../roam/stone';
import { PALETTE, paint } from './look';

export const CRIMSON = PALETTE.crimson;
/** Engine positions on the ship, shared with the trails. */
export const ENGINE = { x: 0.62, y: -0.02, z: 1.25 } as const;

const HULL = PALETTE.hull;
const PLATE = PALETTE.hullLight;
const DARK = 0x150f1b;
const LIP = 0x6a3444;
/** A thin highlight along each wing's crease, where the low sun catches it. */
const GLINT = 0xc08480;

type P = [number, number, number];

/**
 * Collects flat faces into one mesh, so the whole ship is a single draw call.
 * Faces come in small solids that bulge outwards, so each face can work out
 * which way it points. That makes mirroring and new parts foolproof.
 */
class Shell {
  private readonly position: number[] = [];
  private readonly normal: number[] = [];
  private readonly tint: number[] = [];

  /** `glow` faces ignore the light and stay crimson. */
  solid(faces: { points: P[]; tint: number; glow?: boolean }[]): void {
    for (const side of [1, -1]) {
      const middle = new THREE.Vector3();
      const turned = faces.map(({ points }) => points.map(([x, y, z]) => new THREE.Vector3(x * side, y, z)));
      turned.flat().forEach((p, _, all) => middle.addScaledVector(p, 1 / all.length));
      turned.forEach((points, n) => {
        const c = new THREE.Color(faces[n]!.tint);
        for (let i = 1; i < points.length - 1; i++) {
          const [a, b, d] = [points[0]!, points[i]!, points[i + 1]!];
          const up = b.clone().sub(a).cross(d.clone().sub(a)).normalize();
          const out = up.dot(a.clone().add(b).add(d).divideScalar(3).sub(middle)) >= 0;
          if (!out) up.negate();
          for (const p of out ? [a, b, d] : [a, d, b]) {
            this.position.push(p.x, p.y, p.z);
            this.normal.push(up.x, up.y, up.z);
            this.tint.push(c.r, c.g, c.b, faces[n]!.glow ? 1 : 0);
          }
        }
      });
    }
  }

  /** Joins matching rings of points into a tube, with a cap at each end. */
  tube(rings: P[][], tints: readonly number[], cap: number): void {
    const faces = [{ points: rings[0]!, tint: cap }, { points: rings.at(-1)!, tint: cap }];
    for (let r = 1; r < rings.length; r++) {
      const [a, b] = [rings[r - 1]!, rings[r]!];
      a.forEach((_, i) => {
        const j = (i + 1) % a.length;
        faces.push({ points: [a[i]!, a[j]!, b[j]!, b[i]!], tint: tints[i % tints.length]! });
      });
    }
    this.solid(faces);
  }

  /** A blade from root to tip, with a crease along it and crimson edges. */
  wing(stations: readonly (readonly [x: number, y: number, from: number, to: number])[], thick: number, { light, dark, edge, glint }: Skin): void {
    const cuts = stations.map(([x, y, from, to]) => {
      const chord = to - from;
      const t = thick * Math.min(1, chord / 1.2);
      const at = (z: number, up: number): P => [x, y + up, from + z];
      return {
        lead: at(0, 0), line: at(Math.min(0.08, chord * 0.2), t * 0.35), crease: at(chord * 0.4, t),
        glint: at(chord * 0.4 + 0.07, t * 0.97), trail: at(chord, t * 0.3), under: at(chord, -t * 0.12), belly: at(chord * 0.5, -t * 0.7),
      };
    });
    type Corner = keyof (typeof cuts)[number];
    for (let i = 1; i < cuts.length; i++) {
      const [a, b] = [cuts[i - 1]!, cuts[i]!];
      const face = (p: Corner, q: Corner, tint: number, glow = false) => ({ points: [a[p], a[q], b[q], b[p]], tint, glow });
      this.solid([
        face('lead', 'line', edge, true), face('line', 'crease', light),
        face('crease', 'glint', glint), face('glint', 'trail', dark),
        face('trail', 'under', edge, true), face('under', 'belly', DARK), face('belly', 'lead', DARK),
      ]);
    }
  }

  /** A plate with six sides, given by its two ends: each is [x0, x1, y0, y1, z]. */
  plate(a: readonly [number, number, number, number, number], b: readonly [number, number, number, number, number], tint: number, top: number, edge?: number): void {
    const end = ([x0, x1, y0, y1, z]: typeof a): P[] => [[x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z]], [p, q] = [end(a), end(b)];
    // From behind you see its back: dark, with one lit line along the top.
    const cut = b[2] + (b[3] - b[2]) * 0.8, back = edge === undefined ? [{ points: q, tint }] : [{ points: [q[0]!, q[1]!, [b[1], cut, b[4]] as P, [b[0], cut, b[4]] as P], tint }, { points: [[b[0], cut, b[4]] as P, [b[1], cut, b[4]] as P, q[2]!, q[3]!], tint: edge, glow: true }];
    this.solid([{ points: p, tint }, ...back, ...p.map((_, i) => ({ points: [p[i]!, p[(i + 1) % 4]!, q[(i + 1) % 4]!, q[i]!], tint: i === 2 ? top : tint }))]);
  }
  /** A round thing that points forwards: a barrel, a pod or a lance. Each ring is [z, wide, high]. */
  pod(x: number, y: number, rings: readonly (readonly [number, number, number])[], tint: number, top: number, cap: number): void {
    this.tube(rings.map(([z, w, h]) => ([[-0.52, 1], [0.52, 1], [1, 0], [0.52, -1], [-0.52, -1], [-1, 0]] as const).map(([a, b]): P => [x + a * w, y + b * h, z])), [top, top, tint, tint, tint, tint], cap);
  }
  /** A thin blade between two points. `flat` is which way its face is wide. */
  blade(a: P, b: P, flat: P, wide: number, tint: number, edge: number): void {
    const va = new THREE.Vector3(...a), vb = new THREE.Vector3(...b), f = new THREE.Vector3(...flat).normalize(), n = vb.clone().sub(va).cross(f).normalize().multiplyScalar(0.05), at = (o: THREE.Vector3, k: number, m: number): P => o.clone().addScaledVector(f, k).addScaledVector(n, m).toArray() as P;
    const [l, r1, u, d] = [at(va, -wide, 0), at(va, wide, 0), at(va, 0, 1), at(va, 0, -1)], tip = vb.toArray() as P;
    this.solid([{ points: [l, u, tip], tint: edge, glow: true }, { points: [u, r1, tip], tint }, { points: [r1, d, tip], tint }, { points: [d, l, tip], tint }, { points: [l, d, r1, u], tint }]);
  }

  geometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.position, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.normal, 3));
    g.setAttribute('tint', new THREE.Float32BufferAttribute(this.tint, 4));
    return g;
  }
}

/** The colours of one set. */
interface Skin { dark: number; light: number; edge: number; glint: number }
const SKINS: Record<SetId, Skin> = {
  courier: { dark: HULL, light: PLATE, edge: CRIMSON, glint: GLINT },
  kestrel: { dark: 0x34424f, light: 0x93abb6, edge: 0x9fe8f4, glint: 0xeaf6fa },
  bastion: { dark: 0x4a342a, light: 0xa87c4c, edge: 0xffb45a, glint: 0xffe2b0 },
  halberd: { dark: 0x1d1519, light: 0x86302f, edge: 0xff8a4a, glint: 0xffc8a4 },
  reliquary: { dark: 0x57506a, light: 0xe6dcc8, edge: 0xb89cff, glint: 0xffffff },
};

/** A six-sided ring, flat top and bottom, for the engine housings. */
const hexagon = (z: number, w: number, h: number): P[] =>
  ([[-0.52, 1], [0.52, 1], [1, 0], [0.52, -1], [-0.52, -1], [-1, 0]] as const)
    .map(([x, y]) => [ENGINE.x + x * w, ENGINE.y + y * h, z]);

/** A slice of the body: narrow top, wide shoulders, narrow keel. */
const slice = (z: number, top: number, shoulder: number, y: number, mid: number, keel: number): P[] =>
  [[-top, y, z], [top, y, z], [shoulder, mid, z], [shoulder * 0.5, keel, z], [-shoulder * 0.5, keel, z], [-shoulder, mid, z]];

const HULLS: Record<SetId, (o: Shell, k: Skin) => void> = {
  // Body, then the slim spine that runs along it, and small fins that lean out.
  courier: (o) => {
    o.tube([
      slice(-2.6, 0.02, 0.05, 0.02, -0.02, -0.06), slice(-1.5, 0.08, 0.2, 0.2, 0.06, -0.12),
      slice(-0.3, 0.15, 0.34, 0.38, 0.1, -0.22), slice(0.9, 0.14, 0.3, 0.42, 0.08, -0.26), slice(1.5, 0.09, 0.19, 0.32, 0.04, -0.2),
    ], [PLATE, PLATE, HULL, DARK, HULL, PLATE], HULL);
    o.tube([
      slice(-1.0, 0.02, 0.05, 0.3, 0.26, 0.2), slice(-0.2, 0.05, 0.1, 0.56, 0.4, 0.3),
      slice(1.0, 0.045, 0.1, 0.62, 0.42, 0.3), slice(1.72, 0.03, 0.06, 0.44, 0.34, 0.24),
    ], [LIP, HULL, DARK, DARK, DARK, HULL], CRIMSON);
    const inner: P[] = [[0.93, 0.3, 0.45], [0.93, 0.3, 1.2], [1.14, 0.62, 1.55], [1.13, 0.6, 1.3]], outer = inner.map(([x, y, z]): P => [x + 0.045, y, z]);
    o.solid([
      { points: inner, tint: HULL }, { points: outer, tint: PLATE },
      ...inner.map((_, i) => {
        const j = (i + 1) % 4;
        return { points: [inner[i]!, inner[j]!, outer[j]!, outer[i]!], tint: CRIMSON, glow: i > 0 };
      }),
    ]);
  },
  // A needle, with small wings by its nose and one tall blade behind.
  kestrel: (o, { dark, light, edge }) => {
    o.tube([
      slice(-3.7, 0.01, 0.03, 0.06, 0.03, 0), slice(-2.2, 0.06, 0.13, 0.18, 0.07, -0.05),
      slice(-0.5, 0.11, 0.25, 0.36, 0.1, -0.16), slice(0.9, 0.1, 0.24, 0.36, 0.08, -0.2), slice(1.7, 0.05, 0.12, 0.26, 0.05, -0.12),
    ], [light, light, dark, DARK, dark, light], dark);
    o.blade([0.12, 0.12, -2.1], [0.95, 0.2, -1.35], [0, 0, 1], 0.24, light, edge);
    o.blade([0.02, 0.3, 0.9], [0.02, 1.2, 1.9], [0, 0, 1], 0.42, light, edge);
  },
  // Wide shoulders of layered plate, and a brow like a helmet.
  bastion: (o, { dark, light, edge }) => {
    o.tube([
      slice(-2.1, 0.16, 0.3, 0.12, -0.02, -0.18), slice(-1.5, 0.28, 0.5, 0.3, 0.06, -0.26),
      slice(-0.2, 0.32, 0.6, 0.5, 0.12, -0.34), slice(1, 0.3, 0.56, 0.54, 0.1, -0.36), slice(1.6, 0.2, 0.36, 0.42, 0.06, -0.28),
    ], [light, light, dark, DARK, dark, light], dark);
    for (const [z, w, y] of [[-1.35, 0.62, 0.3], [-0.55, 0.78, 0.44], [0.3, 0.86, 0.52]] as const) o.plate([0.06, w * 0.8, y - 0.04, y + 0.05, z - 0.28], [0.06, w, y + 0.06, y + 0.2, z + 0.42], dark, light, edge);
    o.plate([0.62, 1.16, 0.2, 0.42, -0.7], [0.6, 1.3, 0.24, 0.62, 0.7], dark, light, edge);
    o.blade([0.24, 0.2, -1.7], [0.5, 0.52, -2.5], [1, 0, 0], 0.13, light, edge);
  },
  // Blunt and black, with two tusks and a gun on its back.
  halberd: (o, { dark, light, edge }) => {
    o.tube([
      slice(-2.2, 0.1, 0.2, 0.12, 0, -0.12), slice(-1.5, 0.18, 0.36, 0.28, 0.06, -0.2),
      slice(-0.2, 0.2, 0.42, 0.42, 0.1, -0.28), slice(1, 0.18, 0.38, 0.44, 0.08, -0.3), slice(1.6, 0.12, 0.24, 0.34, 0.04, -0.22),
    ], [light, dark, dark, DARK, dark, dark], dark);
    o.blade([0.3, 0.02, -1.4], [0.2, -0.04, -3.5], [1, 0, 0], 0.16, light, edge);
    o.pod(0, 0.6, [[-1.9, 0.08, 0.08], [-0.6, 0.09, 0.09], [-0.55, 0.19, 0.17], [0.9, 0.22, 0.2], [1.25, 0.12, 0.1]], dark, light, edge);
    o.plate([0.24, 0.52, 0.3, 0.42, 0], [0.24, 0.66, 0.36, 0.66, 1.3], dark, light, edge);
  },
  // Pale and slender. A ring stands behind the pilot, and a spire behind the ring.
  reliquary: (o, { dark, light, edge }) => {
    o.tube([
      slice(-3, 0.01, 0.03, 0.08, 0.02, -0.04), slice(-1.6, 0.08, 0.17, 0.22, 0.06, -0.1),
      slice(-0.3, 0.14, 0.3, 0.42, 0.1, -0.2), slice(0.9, 0.13, 0.28, 0.46, 0.08, -0.24), slice(1.6, 0.07, 0.16, 0.34, 0.04, -0.16),
    ], [light, light, dark, DARK, dark, light], light);
    const N = 14, R = 0.86, at = (i: number, r: number, z: number): P => { const a = Math.PI * (0.5 - i / N); return [Math.cos(a) * r, 0.5 + Math.sin(a) * r, z]; };
    for (let i = 0; i < N; i++) o.solid([
      { points: [at(i, R, 0.7), at(i + 1, R, 0.7), at(i + 1, R + 0.09, 0.7), at(i, R + 0.09, 0.7)], tint: light }, { points: [at(i, R, 0.82), at(i + 1, R, 0.82), at(i + 1, R + 0.09, 0.82), at(i, R + 0.09, 0.82)], tint: edge, glow: true },
      { points: [at(i, R + 0.09, 0.7), at(i + 1, R + 0.09, 0.7), at(i + 1, R + 0.09, 0.82), at(i, R + 0.09, 0.82)], tint: light }, { points: [at(i, R, 0.7), at(i + 1, R, 0.7), at(i + 1, R, 0.82), at(i, R, 0.82)], tint: dark },
    ]);
    o.blade([0.02, 0.4, 0.7], [0.02, 1.9, 1.6], [0, 0, 1], 0.3, light, edge);
    o.blade([0.2, 0.36, 0.8], [0.52, 1.02, 1.5], [0, 0, 1], 0.2, light, edge);
  },
};
const WINGS: Record<SetId, (o: Shell, k: Skin) => void> = {
  // Two layers: long and low, then a shorter plate over the engines.
  courier: (o, k) => {
    o.wing([[0.34, 0.02, -1.35, 0.95], [1.2, -0.06, -0.05, 1.25], [2.15, -0.27, 1.5, 1.78]], 0.12, k);
    o.wing([[0.22, 0.27, -0.85, 0.85], [0.98, 0.25, 0.05, 1.12], [1.78, 0.02, 1.3, 1.62]], 0.09, k);
  },
  // Swept forwards, like something about to drop on its prey.
  kestrel: (o, k) => {
    o.wing([[0.2, 0.04, 0, 1.2], [1.35, 0.12, -0.35, 0.5], [2.75, 0.3, -1.75, -1.45]], 0.08, k);
    o.wing([[0.2, 0.2, 0.3, 1.1], [1.2, 0.34, 0.9, 1.5], [1.95, 0.62, 1.75, 1.98]], 0.06, k);
  },
  // Short, thick, and each one ends in a shield as tall as a door.
  bastion: (o, k) => {
    o.wing([[0.34, 0, -1.1, 1.15], [1.25, -0.04, -0.75, 1.25], [2.05, -0.12, -0.5, 1.1]], 0.2, k);
    const door = (x: number): P[] => [[x, 0.1, -1.5], [x + 0.05, 0.72, -0.7], [x + 0.05, 0.78, 0.8], [x, 0.36, 1.35], [x, -0.42, 1.3], [x + 0.03, -0.74, 0.7], [x + 0.03, -0.66, -0.7]];
    o.tube([door(2.02), door(2.2)], [k.light, k.edge, k.light, k.dark, k.dark, k.dark, k.light], k.dark);
    o.tube([door(2.2).map(([x, y, z]): P => [x, y * 0.66, z * 0.66 - 0.04]), door(2.3).map(([x, y, z]): P => [x, y * 0.56, z * 0.56 - 0.04])], [k.light], k.light);
    o.plate([1.3, 1.95, 0.02, 0.12, -0.5], [1.3, 1.98, 0.06, 0.24, 0.85], k.dark, k.light, k.edge);
  },
  // Straight as a rack, with two long guns under each.
  halberd: (o, k) => {
    o.wing([[0.34, 0.02, -0.75, 0.95], [1.4, -0.02, -0.35, 0.95], [2.6, -0.08, 0.05, 0.85]], 0.13, k);
    for (const [x, long] of [[1.38, 2.5], [2.12, 1.9]] as const) {
      o.pod(x, -0.16, [[-long, 0.07, 0.07], [-0.5, 0.08, 0.08], [-0.46, 0.16, 0.15], [0.7, 0.18, 0.17], [0.95, 0.1, 0.1]], k.dark, k.light, k.edge);
      o.pod(x, -0.16, [[-long - 0.02, 0.11, 0.11], [-long + 0.3, 0.12, 0.12]], k.light, k.light, k.edge);
    }
    o.blade([2.5, -0.08, 0.3], [2.75, 0.55, 1.1], [0, 0, 1], 0.2, k.light, k.edge);
  },
  // Three long feathers on each side.
  reliquary: (o, k) => {
    for (const [i, y] of [0, 0.17, 0.35].entries()) o.wing([[0.2, y, -0.7 + i * 0.36, 0.3 + i * 0.4], [1.15, y + 0.1 + i * 0.1, 0.1 + i * 0.32, 0.72 + i * 0.36], [2.62 - i * 0.42, y - 0.12 + i * 0.36, 1.25 + i * 0.26, 1.5 + i * 0.26]], 0.07, k);
  },
};
const ENGINES: Record<SetId, (o: Shell, k: Skin) => void> = {
  // A chunky six-sided barrel, then a bright lip.
  courier: (o) => {
    o.tube([hexagon(-0.9, 0.1, 0.08), hexagon(-0.3, 0.32, 0.25), hexagon(0.85, 0.37, 0.28)], [PLATE, PLATE, DARK, DARK, DARK, HULL], DARK);
    o.tube([hexagon(0.85, 0.37, 0.28), hexagon(1.24, 0.33, 0.255)], [LIP, HULL, DARK, DARK, DARK, HULL], DARK);
  },
  kestrel: (o, { dark, light, edge }) => {
    o.tube([hexagon(-1.6, 0.05, 0.04), hexagon(-0.8, 0.22, 0.18), hexagon(0.8, 0.27, 0.21), hexagon(1.24, 0.22, 0.18)], [light, light, dark, DARK, dark, light], DARK);
    o.blade([0.86, 0, 0.6], [1.35, -0.42, 1.95], [0, 0, 1], 0.26, light, edge);
    o.blade([0.62, 0.16, 0.5], [0.74, 0.5, 1.8], [0, 0, 1], 0.2, light, edge);
  },
  bastion: (o, { dark, light, edge }) => {
    o.plate([0.26, 1, -0.32, 0.26, -0.8], [0.18, 1.12, -0.4, 0.36, 0.4], dark, light);
    o.plate([0.18, 1.12, -0.4, 0.36, 0.4], [0.24, 1.02, -0.34, 0.3, 1.23], dark, light);
    for (const z of [-0.2, 0.3, 0.8]) o.plate([0.14, 1.16, 0.34, 0.4, z], [0.14, 1.16, 0.34, 0.46, z + 0.24], dark, light, edge);
  },
  halberd: (o, { dark, light, edge }) => {
    o.tube([hexagon(-0.9, 0.14, 0.12), hexagon(-0.4, 0.34, 0.27), hexagon(0.9, 0.36, 0.28), hexagon(1.24, 0.42, 0.33)], [light, dark, dark, DARK, dark, dark], DARK);
    // Exhausts, swept up and back.
    for (const [i, z] of [0.05, 0.42, 0.79].entries()) o.blade([0.84, 0.16, z], [1.02 + i * 0.05, 0.56, z + 0.62], [0, 0, 1], 0.11, light, edge);
  },
  reliquary: (o, { dark, light, edge }) => {
    o.tube([hexagon(-1.3, 0.04, 0.03), hexagon(-0.4, 0.24, 0.2), hexagon(0.9, 0.3, 0.24), hexagon(1.24, 0.26, 0.21)], [light, light, dark, DARK, dark, light], DARK);
    o.tube([hexagon(0.55, 0.42, 0.34), hexagon(0.68, 0.45, 0.365), hexagon(0.78, 0.42, 0.34)], [light, light, light, light, light, light], edge);
    o.blade([0.62, 0.3, 0.6], [0.66, 0.72, 1.7], [0, 0, 1], 0.14, light, edge);
  },
};
/** Any hull with any wings and any engine, as one mesh. */
export function buildShip({ hull, wings, engine }: Worn): THREE.BufferGeometry {
  const o = new Shell();
  HULLS[hull](o, SKINS[hull]);
  WINGS[wings](o, SKINS[wings]);
  ENGINES[engine](o, SKINS[engine]);
  return o.geometry();
}

/** Hot discs in the engines, with a soft halo. White middle, crimson edge. */
function buildCores(material: THREE.Material): THREE.Mesh {
  const rings: [number, number, number][] = [[0, 0, 1], [0.07, 0.05, 1], [0.14, 0.6, 1], [0.19, 1, 1], [0.195, 1, 0.38], [0.58, 1, 0]];
  const position: number[] = [];
  const heat: number[] = [];
  for (const side of [-1, 1]) {
    for (let r = 1; r < rings.length; r++) {
      const corner = (ring: number, i: number): void => {
        const [size, cool, alpha] = rings[ring]!;
        const a = (i / 6) * Math.PI * 2;
        position.push(side * ENGINE.x + Math.cos(a) * size, ENGINE.y + Math.sin(a) * size * 0.82, ENGINE.z + 0.01);
        heat.push(cool, alpha);
      };
      for (let i = 0; i < 6; i++) for (const [ring, step] of [[r - 1, i], [r, i], [r, i + 1], [r - 1, i], [r, i + 1], [r - 1, i + 1]] as const) corner(ring, step);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  g.setAttribute('heat', new THREE.Float32BufferAttribute(heat, 2));
  const mesh = new THREE.Mesh(g, material);
  mesh.renderOrder = 3;
  return mesh;
}

export class Ship {
  readonly group = new THREE.Group();
  private readonly pale = uniform(0);
  private readonly power = uniform(1);

  private readonly hull: THREE.Mesh;
  private worn = '';
  constructor(private readonly drawn = false) {
    this.hull = new THREE.Mesh(buildShip(PLAIN), this.hullMaterial());
    this.group.add(this.hull, buildCores(this.coreMaterial()));
  }
  /** Puts other pieces on. */
  wear(w: Worn): void {
    const now = `${w.hull} ${w.wings} ${w.engine}`;
    if (now === this.worn) return;
    this.worn = now;
    this.hull.geometry.dispose();
    this.hull.geometry = buildShip(w);
  }

  /** Pale while invulnerable. Engines dim while the dash recharges. */
  setState(invulnerable: boolean, charging: number): void {
    this.pale.value = invulnerable ? 1 : 0;
    this.power.value = 1 - 0.55 * charging;
  }

  /** Painted like the world, plus a warm rim and the engines' own red light. */
  private hullMaterial(): THREE.Material {
    const m = paint({ rim: 0, fill: 0.35, haze: false, flat: false });
    const painted = m.colorNode as ReturnType<typeof vec3>;
    m.colorNode = Fn(() => {
      const tint = attribute<'vec4'>('tint', 'vec4');
      const n = normalize(normalWorld);
      const toEye = normalize(cameraPosition.sub(positionWorld));
      // From behind, every top face is seen edge on, so the rim needs a sharp cut.
      const edge = smoothstep(0.8, 1, float(1).sub(clamp(dot(n, toEye), 0, 1))).mul(clamp(n.y.mul(0.8).add(0.35), 0, 1));
      const engine = vec3(ENGINE.x, ENGINE.y, ENGINE.z);
      const near = exp(length(vec3(abs(positionGeometry.x), positionGeometry.yz).sub(engine)).mul(-4)).mul(this.power);
      const lit = painted.mul(tint.rgb).add(color(PALETTE.glow).mul(edge).mul(0.4)).add(color(CRIMSON).mul(near).mul(0.4));
      if (this.drawn) {
        // Worn bone plate over dark iron, keeping a breath of each set's own colour.
        const p = positionGeometry, value = dot(tint.rgb, vec3(0.33)), plate = smoothstep(0.0081, 0.0086, value);
        const wear = texture(stoneTexture(), vec2(p.x.mul(0.21), p.z.mul(0.17).add(p.y.mul(0.3)))) as unknown as ReturnType<typeof vec4>;
        const bone = mix(vec3(0.78, 0.66, 0.56), tint.rgb.pow(0.5), 0.3), iron = vec3(0.055, 0.042, 0.06);
        const facing = dot(n, vec3(-0.6, 0.76, 0.2)).add(wear.r.sub(0.5).mul(0.2));
        const tone = mix(vec3(0.2, 0.15, 0.24), mix(vec3(0.6, 0.5, 0.52), vec3(1.12, 1.02, 0.94), smoothstep(0.42, 0.45, facing)), smoothstep(0.0, 0.03, facing));
        const chips = smoothstep(0.5, 0.56, wear.b).mul(0.6).max(smoothstep(0.62, 0.7, wear.a).mul(0.2)).oneMinus();
        const flat = mix(iron, bone, plate).mul(tone).mul(chips).add(color(PALETTE.glow).mul(edge).mul(0.35)).add(color(CRIMSON).mul(near).mul(0.35));
        return mix(mix(flat, tint.rgb.mul(1.15), tint.a), color(0xe8e4f4), this.pale.mul(0.45));
      }
      return mix(mix(lit, tint.rgb.mul(1.15), tint.a), color(0xd9d3e6), this.pale.mul(0.8));
    })();
    return m;
  }

  private coreMaterial(): THREE.Material {
    const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false });
    const heat = attribute<'vec2'>('heat', 'vec2');
    // A quick, slight flicker keeps the engines alive.
    const flicker = time.mul(47).sin().mul(time.mul(31).sin()).mul(0.08).add(0.95).mul(this.power);
    const hot = mix(vec3(1, 0.94, 0.9), color(CRIMSON), heat.x);
    m.colorNode = vec4(hot.mul(flicker), heat.y);
    return m;
  }
}
