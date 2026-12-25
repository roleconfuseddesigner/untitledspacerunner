import * as THREE from 'three/webgpu';
import { attribute, color, dot, float, fract, max, mix, normalize, positionGeometry, positionLocal, positionView, screenCoordinate, sin, smoothstep, vec2, vec3 } from 'three/tsl';
import type { Pose } from '../render/parts';
import type { Shader } from '../render/look';
import type { Vec3 } from '../sim/track';
import { Flight, type Block } from './flight';

// The route as a picture: a canyon of plain faceted stone that winds towards a
// low sun. It is built once per run and never moves. The camera does.

export interface Mood { sky: number; high: number; sun: number; near: number; rock: number; dark: number; floor: number; glint: number }
const EVERY = 4, AHEAD = 1000, BEFORE = 80;
const ROWS = [0, 5, 12, 21, 32, 46, 64] as const;

/** Where the middle of the route runs, in metres. */
class Path {
  private readonly at: number[] = [];
  constructor(length: number) {
    let x = 0, z = 0;
    for (let s = -BEFORE; s <= length + AHEAD; s += EVERY) {
      this.at.push(x, z);
      const h = Flight.heading(s + EVERY / 2);
      x += Math.sin(h) * EVERY;
      z -= Math.cos(h) * EVERY;
    }
  }
  spot(s: number, x: number, y: number): Vec3 {
    const t = Math.max(0, Math.min(this.at.length / 2 - 2, (s + BEFORE) / EVERY)), i = Math.floor(t) * 2, k = t - Math.floor(t), h = Flight.heading(s);
    return [this.at[i]! + (this.at[i + 2]! - this.at[i]!) * k + Math.cos(h) * x, y, this.at[i + 1]! + (this.at[i + 3]! - this.at[i + 1]!) * k + Math.sin(h) * x];
  }
}

const roll = (n: number): number => {
  const v = Math.sin(n * 127.1) * 43758.5453;
  return v - Math.floor(v);
};

/** Triangles with one colour each. */
class Facets {
  private readonly position: number[] = [];
  private readonly colour: number[] = [];
  quad(a: Vec3, b: Vec3, c: Vec3, d: Vec3, tint: THREE.Color): void {
    for (const p of [a, b, c, a, c, d]) {
      this.position.push(...p);
      this.colour.push(tint.r, tint.g, tint.b);
    }
  }
  mesh(m: THREE.Material): THREE.Mesh {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.position, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.colour, 3));
    g.computeVertexNormals();
    return new THREE.Mesh(g, m);
  }
}

export class Route {
  readonly group = new THREE.Group();
  private path = new Path(0);
  private blocks: THREE.InstancedMesh | null = null;
  private gone = 0;
  private readonly sky: THREE.Mesh;

  constructor(scene: THREE.Scene, private readonly mood: Mood, private readonly back: number) {
    scene.add(this.group);
    scene.fog = new THREE.Fog(mood.near, 90, 640);
    const sun = new THREE.DirectionalLight(mood.sun, 3.4);
    sun.position.set(-0.5, 0.75, -0.35);
    const fill = new THREE.DirectionalLight(mood.high, 1.5);
    fill.position.set(0.4, 0.5, 1);
    scene.add(sun, fill, new THREE.HemisphereLight(mood.near, mood.dark, 1.5));
    const m = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide, fog: false, depthWrite: false });
    const d = normalize(positionLocal) as Shader, to = vec3(0, 0.1, -1).normalize() as Shader, near = max(dot(d, to), 0) as Shader;
    const air = mix(color(mood.near), mix(color(mood.sky), color(mood.high), smoothstep(0.25, 0.8, d.y)), smoothstep(-0.02, 0.32, d.y)) as Shader;
    const bands = smoothstep(0.55, 0.6, (d.y.mul(46).add(d.x.mul(5).sin().mul(1.4)) as Shader).sin()).mul(smoothstep(0.03, 0.1, d.y)).mul(smoothstep(0.4, 0.16, d.y)) as Shader;
    m.colorNode = air.add(color(mood.sun).mul(near.pow(26).mul(0.75))).add(bands.mul(0.09)).add(color(mood.sun).mul(smoothstep(0.9915, 0.9925, near)).mul(2.6));
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(900, 32, 20), m);
    this.sky.frustumCulled = false;
    this.sky.renderOrder = -1;
    scene.add(this.sky);
  }

  spot(s: number, x: number, y: number): Vec3 { return this.path.spot(s, x, y); }
  pose(out: Pose, s: number, x: number, y: number): Pose {
    const h = Flight.heading(s), c = Math.cos(h), n = Math.sin(h);
    out.set([c, 0, n, 0, 1, 0, -n, 0, c, ...this.path.spot(s, x, y)]);
    return out;
  }

  /** Builds the whole canyon for this run. */
  build(g: Flight): void {
    for (const o of [...this.group.children]) {
      this.group.remove(o);
      (o as THREE.Mesh).geometry.dispose();
    }
    this.path = new Path(g.length);
    const { mood } = this, rock = new THREE.Color(mood.rock), dark = new THREE.Color(mood.dark), paint = new THREE.Color(), glint = new THREE.Color(mood.glint);
    const stone = new Facets(), LONG = 11;
    const wall = (s: number, side: number, j: number): Vec3 => {
      const i = Math.round(s / LONG), bump = roll(i * 3.1 + j * 17.3 + side * 5) * (3 + j * 1.6), y = ROWS[j]! * (j === 6 ? 0.8 + roll(i * 1.7 + side) * 0.6 : 1);
      return this.path.spot(s, side * (g.half(s) + bump + Math.max(0, j - 3) * 2 * (1 - g.inCave(s))), y);
    };
    for (let s = -66; s < g.length + AHEAD - 40; s += LONG) {
      for (const side of [-1, 1]) for (let j = 0; j < ROWS.length - 1; j++) {
        // Bands of light and dark stone, so speed and height are easy to read.
        paint.copy(rock).lerp(dark, 0.12 + 0.5 * roll(j * 7.7 + Math.floor(s / 90)) + 0.14 * roll(s + j));
        const a = wall(s, side, j), b = wall(s + LONG, side, j), c = wall(s + LONG, side, j + 1), d = wall(s, side, j + 1);
        if (side > 0) stone.quad(a, d, c, b, paint);
        else stone.quad(a, b, c, d, paint);
      }
      if (g.inCave(s) > 0.02 || g.inCave(s + LONG) > 0.02) for (let i = -3; i < 3; i++) {
        const at = (t: number, k: number): Vec3 => this.path.spot(t, (k / 3) * (g.half(t) + 14), g.roof(t) + roll(t + k * 9) * 5);
        paint.copy(dark).lerp(rock, 0.35 + 0.3 * roll(s * 3 + i));
        stone.quad(at(s, i), at(s + LONG, i), at(s + LONG, i + 1), at(s, i + 1), paint);
      }
      // The floor, with bright streaks that rush past.
      for (let i = -4; i < 4; i++) {
        const at = (t: number, k: number): Vec3 => this.path.spot(t, (k / 4) * (g.half(t) + 10), -0.4 + roll(t * 1.3 + k * 11) * 0.7);
        paint.set(mood.floor).lerp(dark, 0.45 * roll(s * 7 + i));
        if (roll(s * 1.9 + i * 13) > 0.8) paint.lerp(glint, 0.4);
        stone.quad(at(s, i), at(s, i + 1), at(s + LONG, i + 1), at(s + LONG, i), paint);
      }
    }
    const m = new THREE.MeshLambertNodeMaterial({ vertexColors: true, flatShading: true });
    const all = stone.mesh(m);
    all.frustumCulled = false;
    this.group.add(all, this.stones(g));
  }

  /** The stones you dodge. Bright edges show exactly what counts as a hit. */
  private stones(g: Flight): THREE.InstancedMesh {
    const box = new THREE.BoxGeometry(1, 1, 1), n = g.blocks.length, { mood } = this;
    const dims = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3);
    box.setAttribute('dims', dims);
    const m = new THREE.MeshLambertNodeMaterial({ flatShading: true });
    const size: Shader = attribute('dims', 'vec3'), p: Shader = positionGeometry, off = size.mul(0.5).sub(p.mul(size).abs()) as Shader;
    // Metres to the second nearest side: small only along an edge.
    const lo = off.x.min(off.y).min(off.z) as Shader, hi = off.x.max(off.y).max(off.z) as Shader, second = off.x.add(off.y).add(off.z).sub(lo).sub(hi) as Shader;
    const edge = smoothstep(0.55, 0.3, second) as Shader;
    m.colorNode = mix(mix(color(mood.rock), color(mood.dark), 0.2), color(mood.rock).mul(1.25), smoothstep(0, 1, p.y.add(0.5)));
    // Their own faint light, as you mostly see their shaded side.
    m.emissiveNode = color(mood.glint).mul(edge).mul(float(0.85)).add(color(mood.rock).mul(0.2));
    // Stone between you and the camera thins out, so it never hides the ship.
    m.opacityNode = smoothstep(this.back * 0.3, this.back * 0.85, positionView.z.negate()).sub((fract(sin(dot(screenCoordinate.xy, vec2(12.99, 78.23)) as Shader).mul(43758.5)) as Shader).mul(0.98)).add(0.5);
    m.alphaTest = 0.5;
    const mesh = new THREE.InstancedMesh(box, m, Math.max(1, n)), pose = new Float64Array(12), t = new THREE.Matrix4();
    g.blocks.forEach((b: Block, i) => {
      const w = b.x1 - b.x0, h = b.y1 - b.y0, l = b.s1 - b.s0;
      this.pose(pose, (b.s0 + b.s1) / 2, (b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2);
      t.set(pose[0]! * w, 0, pose[6]! * l, pose[9]!, 0, h, 0, pose[10]!, pose[2]! * w, 0, pose[8]! * l, pose[11]!, 0, 0, 0, 1);
      mesh.setMatrixAt(i, t);
      dims.setXYZ(i, w, h, l);
    });
    mesh.frustumCulled = false;
    this.blocks = mesh;
    this.gone = 0;
    return mesh;
  }

  update(g: Flight, eye: THREE.Vector3): void {
    this.sky.position.copy(eye);
    if (g.smashed.size === this.gone || !this.blocks) return;
    this.gone = g.smashed.size;
    for (const id of g.smashed) this.blocks.setMatrixAt(id, new THREE.Matrix4().makeScale(0, 0, 0));
    this.blocks.instanceMatrix.needsUpdate = true;
  }
}
