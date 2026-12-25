import * as THREE from 'three/webgpu';
import {
  abs, attribute, cameraPosition, clamp, color, dot, exp, float, Fn, length, mix, normalize, normalWorld, positionGeometry,
  positionWorld, smoothstep, time, uniform, vec3, vec4,
} from 'three/tsl';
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
  tube(rings: P[][], tints: number[], cap: number): void {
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
  wing(stations: { x: number; y: number; from: number; to: number }[], thick: number, light: number, dark: number): void {
    const cuts = stations.map(({ x, y, from, to }) => {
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
        face('lead', 'line', CRIMSON, true), face('line', 'crease', light),
        face('crease', 'glint', GLINT), face('glint', 'trail', dark),
        face('trail', 'under', CRIMSON, true), face('under', 'belly', DARK), face('belly', 'lead', DARK),
      ]);
    }
  }

  mesh(material: THREE.Material): THREE.Mesh {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.position, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.normal, 3));
    g.setAttribute('tint', new THREE.Float32BufferAttribute(this.tint, 4));
    return new THREE.Mesh(g, material);
  }
}

/** A six-sided ring, flat top and bottom, for the engine housings. */
const hexagon = (z: number, w: number, h: number): P[] =>
  ([[-0.52, 1], [0.52, 1], [1, 0], [0.52, -1], [-0.52, -1], [-1, 0]] as const)
    .map(([x, y]) => [ENGINE.x + x * w, ENGINE.y + y * h, z]);

/** A slice of the body: narrow top, wide shoulders, narrow keel. */
const slice = (z: number, top: number, shoulder: number, y: number, mid: number, keel: number): P[] =>
  [[-top, y, z], [top, y, z], [shoulder, mid, z], [shoulder * 0.5, keel, z], [-shoulder * 0.5, keel, z], [-shoulder, mid, z]];

function buildHull(material: THREE.Material): THREE.Mesh {
  const shell = new Shell();
  // Body, then the slim spine that runs along it.
  shell.tube([
    slice(-2.6, 0.02, 0.05, 0.02, -0.02, -0.06), slice(-1.5, 0.08, 0.2, 0.2, 0.06, -0.12),
    slice(-0.3, 0.15, 0.34, 0.38, 0.1, -0.22), slice(0.9, 0.14, 0.3, 0.42, 0.08, -0.26), slice(1.5, 0.09, 0.19, 0.32, 0.04, -0.2),
  ], [PLATE, PLATE, HULL, DARK, HULL, PLATE], HULL);
  shell.tube([
    slice(-1.0, 0.02, 0.05, 0.3, 0.26, 0.2), slice(-0.2, 0.05, 0.1, 0.56, 0.4, 0.3),
    slice(1.0, 0.045, 0.1, 0.62, 0.42, 0.3), slice(1.72, 0.03, 0.06, 0.44, 0.34, 0.24),
  ], [LIP, HULL, DARK, DARK, DARK, HULL], CRIMSON);
  // Engine housings: a chunky six-sided barrel, then a bright lip.
  shell.tube([hexagon(-0.9, 0.1, 0.08), hexagon(-0.3, 0.32, 0.25), hexagon(0.85, 0.37, 0.28)], [PLATE, PLATE, DARK, DARK, DARK, HULL], DARK);
  shell.tube([hexagon(0.85, 0.37, 0.28), hexagon(1.24, 0.33, 0.255)], [LIP, HULL, DARK, DARK, DARK, HULL], DARK);
  // Two layers of wing: long and low, then a shorter plate over the engines.
  shell.wing([
    { x: 0.34, y: 0.02, from: -1.35, to: 0.95 }, { x: 1.2, y: -0.06, from: -0.05, to: 1.25 },
    { x: 2.15, y: -0.27, from: 1.5, to: 1.78 },
  ], 0.12, PLATE, HULL);
  shell.wing([
    { x: 0.22, y: 0.27, from: -0.85, to: 0.85 }, { x: 0.98, y: 0.25, from: 0.05, to: 1.12 },
    { x: 1.78, y: 0.02, from: 1.3, to: 1.62 },
  ], 0.09, PLATE, HULL);
  // Small fins, leaning out.
  const fin = (x: number, w: number, y: number, z: number): P => [x + w, y, z];
  const inner = [fin(0.93, 0, 0.3, 0.45), fin(0.93, 0, 0.3, 1.2), fin(1.14, 0, 0.62, 1.55), fin(1.13, 0, 0.6, 1.3)];
  const outer = inner.map(([x, y, z]): P => [x + 0.045, y, z]);
  shell.solid([
    { points: inner, tint: HULL }, { points: outer, tint: PLATE },
    ...inner.map((_, i) => {
      const j = (i + 1) % 4;
      return { points: [inner[i]!, inner[j]!, outer[j]!, outer[i]!], tint: CRIMSON, glow: i > 0 };
    }),
  ]);
  return shell.mesh(material);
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

  constructor() {
    this.group.add(buildHull(this.hullMaterial()), buildCores(this.coreMaterial()));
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
      return mix(mix(lit, color(CRIMSON).mul(1.15), tint.a), color(0xd9d3e6), this.pale.mul(0.8));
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
