import * as THREE from 'three/webgpu';
import { attribute, dot, float, fract, max, mix, abs, step, normalGeometry, normalize, positionGeometry, positionLocal, positionView, screenCoordinate, sin, smoothstep, uniform, vec2, vec3 } from 'three/tsl';
import type { Pose } from '../render/parts';
import type { Shader } from '../render/look';
import type { Vec3 } from '../sim/track';
import { Canyon, moodOf, SEA, type Palette } from './canyon';
import { Flight, type Block } from './flight';

// The route as a picture: a canyon of plain faceted stone that winds towards a
// low sun. It is built once per run and never moves. The camera does.

export interface Mood { sky: number; high: number; sun: number; near: number; rock: number; dark: number; floor: number; glint: number }
/** What every land turns into once the sun is down. Edges stay bright, so stone always reads. */
const NIGHT: Mood = { sky: 0x3a2468, high: 0x08081f, sun: 0xff6a4a, near: 0x7a3a6c, rock: 0x33285e, dark: 0x100e2e, floor: 0x2a2458, glint: 0xffc89a };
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

const smooth = (a: number, b: number, v: number): number => {
  const t = Math.max(0, Math.min(1, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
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
    // The painted rock asks how light each face is. Nothing grows in a cave.
    g.setAttribute('mark', new THREE.Float32BufferAttribute(Float32Array.from({ length: (this.position.length / 3) * 2 }, (_, i) => (i % 2 ? 0 : 0.9)), 2));
    g.computeVertexNormals();
    return new THREE.Mesh(g, m);
  }
}

export class Route {
  readonly group = new THREE.Group();
  private path = new Path(0);
  private blocks: THREE.InstancedMesh | null = null;
  private feet: THREE.InstancedMesh | null = null;
  private gone = 0;
  /** The stone you are about to hit, and how brightly it warns you. */
  private readonly warned = uniform(-1);
  private readonly alarm = uniform(0);
  // Made once and kept, so a new stretch never waits for a new shader.
  private readonly plain = new THREE.MeshLambertNodeMaterial({ vertexColors: true, flatShading: true });
  private readonly edged: THREE.NodeMaterial;
  private readonly sky: THREE.Mesh;
  /** Which way the sun is. In the new core it sinks as the day goes. */
  private readonly sunAt = uniform(new THREE.Vector3(0, 0.1, -1));
  private readonly fog = new THREE.Fog(0, 90, 640);
  private readonly sun = new THREE.DirectionalLight(0, 3.4);
  private readonly fill = new THREE.DirectionalLight(0, 1.5);
  private readonly dome = new THREE.HemisphereLight(0, 0, 1.5);
  /** The colours of this land. They can change mid-run without a new shader. */
  private readonly tint = Object.fromEntries(['sky', 'high', 'sun', 'near', 'rock', 'dark', 'floor', 'glint'].map((k) => [k, uniform(new THREE.Color())])) as unknown as Record<keyof Mood, Shader>;

  /** The painted look, or nothing for plain shapes. */
  private readonly canyon: Canyon | null;

  constructor(scene: THREE.Scene, private mood: Mood, private readonly back: number, painted = false) {
    scene.add(this.group);
    this.canyon = painted ? new Canyon(scene) : null;
    const sun = this.sun, fill = this.fill;
    scene.fog = this.fog;
    sun.position.set(-0.5, 0.75, -0.35);
    fill.position.set(0.4, 0.5, 1);
    scene.add(sun, fill, this.dome);
    const m = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide, fog: false, depthWrite: false });
    const d = normalize(positionLocal) as Shader, to = normalize(this.sunAt) as Shader, near = max(dot(d, to), 0) as Shader;
    const air = mix(this.tint.near, mix(this.tint.sky, this.tint.high, smoothstep(0.25, 0.8, d.y)), smoothstep(-0.02, 0.32, d.y)) as Shader;
    const bands = smoothstep(0.55, 0.6, (d.y.mul(46).add(d.x.mul(5).sin().mul(1.4)) as Shader).sin()).mul(smoothstep(0.03, 0.1, d.y)).mul(smoothstep(0.4, 0.16, d.y)) as Shader;
    m.colorNode = air.add(this.tint.sun.mul(near.pow(26).mul(0.75))).add(bands.mul(0.09)).add(this.tint.sun.mul(smoothstep(0.9915, 0.9925, near)).mul(2.6));
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(900, 32, 20), m);
    this.sky.frustumCulled = false;
    this.sky.renderOrder = -1;
    if (!painted) scene.add(this.sky);
    this.edged = this.stoneLook();
    this.paint(mood);
  }
  /** How far the day has gone, from 0 to 1. The sun is the only clock there is. */
  day(k: number): void {
    const dusk = smooth(0.35, 1, k), { mood } = this, mix = new THREE.Color();
    this.canyon?.day(k);
    this.sunAt.value.y = 0.36 - 0.4 * k;
    for (const key of Object.keys(mood) as (keyof Mood)[]) ((this.tint[key] as unknown as { value: THREE.Color }).value).set(mood[key]).lerp(mix.set(NIGHT[key]), dusk * 0.88);
    const at = (key: keyof Mood): THREE.Color => (this.tint[key] as unknown as { value: THREE.Color }).value;
    this.fog.color.copy(at('near'));
    this.sun.color.copy(at('sun'));
    this.fill.color.copy(at('high'));
    this.dome.color.copy(at('near'));
    this.dome.groundColor.copy(at('dark'));
    this.sun.intensity = 3.4 - 2.2 * dusk;
    this.sun.position.y = 0.75 - 0.5 * k;
  }
  /** The same, for the painted look. */
  dress(p: Palette): void {
    this.paint(moodOf(p));
    this.canyon?.paint(p);
    this.fog.near = 150;
    this.fog.far = 900;
  }
  /** Moves to another land. Build the canyon afterwards. */
  paint(mood: Mood): void {
    this.mood = mood;
    for (const k of Object.keys(mood) as (keyof Mood)[]) ((this.tint[k] as unknown as { value: THREE.Color }).value).set(mood[k]);
    this.fog.color.set(mood.near);
    this.sun.color.set(mood.sun);
    this.fill.color.set(mood.high);
    this.dome.color.set(mood.near);
    this.dome.groundColor.set(mood.dark);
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
      return this.path.spot(s, side * (g.half(s) + g.verge(s) + bump + Math.max(0, j - 3) * 2 * (1 - g.inCave(s))), y);
    };
    const { canyon } = this;
    canyon?.build(g, (s, x, y) => this.pose(new Float64Array(12), s, x, y));
    for (let s = -66; s < g.length + AHEAD - 40; s += LONG) {
      const cave = g.inCave(s) > 0.02 || g.inCave(s + LONG) > 0.02;
      if (canyon && !cave) continue;
      for (const side of [-1, 1]) for (let j = 0; j < ROWS.length - 1; j++) {
        // Bands of light and dark stone, so speed and height are easy to read.
        paint.copy(rock).lerp(dark, 0.12 + 0.5 * roll(j * 7.7 + Math.floor(s / 90)) + 0.14 * roll(s + j));
        const a = wall(s, side, j), b = wall(s + LONG, side, j), c = wall(s + LONG, side, j + 1), d = wall(s, side, j + 1);
        if (side > 0) stone.quad(a, d, c, b, paint);
        else stone.quad(a, b, c, d, paint);
      }
      if (cave) for (let i = -3; i < 3; i++) {
        const at = (t: number, k: number): Vec3 => this.path.spot(t, (k / 3) * (g.half(t) + 14), g.roof(t) + roll(t + k * 9) * 5);
        paint.copy(dark).lerp(rock, 0.35 + 0.3 * roll(s * 3 + i));
        stone.quad(at(s, i), at(s + LONG, i), at(s + LONG, i + 1), at(s, i + 1), paint);
      }
      if (canyon) continue;
      // The floor, with bright streaks that rush past.
      for (let i = -4; i < 4; i++) {
        const at = (t: number, k: number): Vec3 => this.path.spot(t, (k / 4) * (g.half(t) + g.verge(t) + 10), -0.4 + roll(t * 1.3 + k * 11) * 0.7);
        paint.set(mood.floor).lerp(dark, 0.45 * roll(s * 7 + i));
        if (roll(s * 1.9 + i * 13) > 0.8) paint.lerp(glint, 0.4);
        stone.quad(at(s, i), at(s, i + 1), at(s + LONG, i + 1), at(s + LONG, i), paint);
      }
    }
    const all = stone.mesh(canyon?.stone ?? this.plain);
    all.frustumCulled = false;
    this.group.add(all, this.stones(g));
    this.feet = canyon ? this.footings(g) : null;
    if (this.feet) this.group.add(this.feet);
  }

  /** How a stone looks. Bright edges show exactly what counts as a hit. */
  private stoneLook(): THREE.NodeMaterial {
    const m = this.canyon ? new THREE.MeshBasicNodeMaterial({ fog: false }) : new THREE.MeshLambertNodeMaterial({ flatShading: true });
    const dims: Shader = attribute('dims', 'vec4'), size = dims.xyz as Shader, p: Shader = positionGeometry, off = size.mul(0.5).sub(p.mul(size).abs()) as Shader;
    // Metres to the second nearest side: small only along an edge.
    const lo = off.x.min(off.y).min(off.z) as Shader, hi = off.x.max(off.y).max(off.z) as Shader, second = off.x.add(off.y).add(off.z).sub(lo).sub(hi) as Shader;
    const edge = smoothstep(0.55, 0.3, second) as Shader;
    m.colorNode = mix(mix(this.tint.rock, this.tint.dark, 0.2), this.tint.rock.mul(1.25), smoothstep(0, 1, p.y.add(0.5)));
    // Their own faint light, as you mostly see their shaded side.
    const calm = this.tint.glint.mul(edge).mul(float(0.85)).add(this.tint.rock.mul(0.2)) as Shader;
    // On your line, the whole stone turns red.
    const hot = smoothstep(0.6, 0.4, dims.w.sub(this.warned).abs()).mul(this.alarm) as Shader;
    if (this.canyon) {
      const n = abs(normalGeometry) as Shader, at = p.mul(size) as Shader, own = dims.w.add(0.1).floor() as Shader, foot = step(0.2, dims.w.add(0.1).sub(own)) as Shader;
      // Feet run down into the cloud, and carry no line, as you can't reach them.
      m.colorNode = this.canyon.carved(max(n.x, n.y), mix(mix(at.xy, at.zy, step(0.5, n.x)), at.xz, step(0.5, n.y)), own, smoothstep(0.5, 0.26, second).mul(float(1).sub(foot)), hot);
    } else (m as THREE.MeshLambertNodeMaterial).emissiveNode = mix(calm, vec3(1, 0.03, 0.09).mul(edge.mul(2.4).add(0.5)), hot);
    // Stone between you and the camera thins out, so it never hides the ship.
    m.opacityNode = smoothstep(this.back * 0.3, this.back * 0.85, positionView.z.negate()).sub((fract(sin(dot(screenCoordinate.xy, vec2(12.99, 78.23)) as Shader).mul(43758.5)) as Shader).mul(0.98)).add(0.5);
    m.alphaTest = 0.5;
    return m;
  }

  /** The stones you dodge. */
  private stones(g: Pick<Flight, 'blocks'>, mark = 0): THREE.InstancedMesh {
    const box = new THREE.BoxGeometry(1, 1, 1), n = g.blocks.length;
    const dims = new THREE.InstancedBufferAttribute(new Float32Array(Math.max(1, n) * 4), 4);
    box.setAttribute('dims', dims);
    const mesh = new THREE.InstancedMesh(box, this.edged, Math.max(1, n)), pose = new Float64Array(12), t = new THREE.Matrix4();
    g.blocks.forEach((b: Block, i) => {
      const w = b.x1 - b.x0, h = b.y1 - b.y0, l = b.s1 - b.s0;
      this.pose(pose, (b.s0 + b.s1) / 2, (b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2);
      t.set(pose[0]! * w, 0, pose[6]! * l, pose[9]!, 0, h, 0, pose[10]!, pose[2]! * w, 0, pose[8]! * l, pose[11]!, 0, 0, 0, 1);
      mesh.setMatrixAt(i, t);
      dims.setXYZW(i, w, h, l, i + mark);
    });
    mesh.frustumCulled = false;
    if (!mark) this.blocks = mesh;
    this.gone = 0;
    return mesh;
  }

  /** Stones that stand on the ground reach down into the cloud instead of floating over it. */
  private footings(g: Flight): THREE.InstancedMesh {
    const low = g.blocks.map((b) => ({ ...b, y1: b.y0, y0: b.y0 <= 0 ? SEA - 6 : b.y0 }));
    const mesh = this.stones({ blocks: low } as Flight, 0.25);
    return mesh;
  }

  /** Turns the stone you are about to hit red. */
  warn(id: number | null, much: number): void {
    if (id !== null) this.warned.value = id;
    this.alarm.value = id === null ? 0 : much;
  }

  update(g: Flight, eye: THREE.Vector3): void {
    this.sky.position.copy(eye);
    this.canyon?.update(g.s, eye, g.smashed);
    if (g.smashed.size === this.gone || !this.blocks) return;
    this.gone = g.smashed.size;
    for (const id of g.smashed) this.blocks.setMatrixAt(id, new THREE.Matrix4().makeScale(0, 0, 0));
    this.blocks.instanceMatrix.needsUpdate = true;
    if (!this.feet) return;
    for (const id of g.smashed) this.feet.setMatrixAt(id, new THREE.Matrix4().makeScale(0, 0, 0));
    this.feet.instanceMatrix.needsUpdate = true;
  }
}
