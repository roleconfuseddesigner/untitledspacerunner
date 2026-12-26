import * as THREE from 'three/webgpu';
import { attribute, dot, float, fract, max, mix, normalize, positionGeometry, positionLocal, positionView, screenCoordinate, sin, smoothstep, uniform, vec2, vec3 } from 'three/tsl';
import type { Pose } from '../render/parts';
import type { Shader } from '../render/look';
import type { Vec3 } from '../sim/track';
import { Rng } from '../sim/rng';
import { Canyon, moodOf, type Palette } from './canyon';
import { growRock, layLog, layStone } from './cliffs';
import { Flight, type Block } from './flight';
import { METAL, THINGS } from './wild';

// The route as a picture: a canyon of plain faceted stone that winds towards a
// low sun. It is built once per run and never moves. The camera does.

export interface Mood { sky: number; high: number; sun: number; near: number; rock: number; dark: number; floor: number; glint: number }
/** What every land turns into once the sun is down. Edges stay bright, so stone always reads. */
const NIGHT: Mood = { sky: 0x3a2468, high: 0x08081f, sun: 0xff6a4a, near: 0x7a3a6c, rock: 0x33285e, dark: 0x100e2e, floor: 0x2a2458, glint: 0xffc89a };
const EVERY = 4, AHEAD = 1000, BEFORE = 1200;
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
  /** The painted lands: one mesh for everything solid, and which corners belong to which rule. */
  private solid: THREE.Mesh | null = null;
  private parts: { from: number; to: number; s0: number; s1: number }[] = [];
  private readonly hidden = new Set<number>();
  private gone = 0;
  /** The stone you are about to hit, and how brightly it warns you. */
  readonly warned = uniform(-1);
  readonly alarm = uniform(0);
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

  constructor(scene: THREE.Scene, private mood: Mood, private readonly back: number, painted = false, drawn = false) {
    scene.add(this.group);
    this.canyon = painted ? new Canyon(scene, this.warned as unknown as Shader, this.alarm as unknown as Shader, drawn) : null;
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
    this.edged = this.canyon ? this.canyon.hitLook(this.warned as unknown as Shader, this.alarm as unknown as Shader, back) : this.stoneLook();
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
  /** The painter of this land, for the city and the people in it. */
  get painter(): Canyon | null { return this.canyon; }
  thin(on: boolean): void { this.canyon?.thin(on); }
  turn(s: number): number { return Flight.heading(s); }
  /** The rock of a painted land, for anything else built there. */
  get rock(): THREE.Material | null { return this.canyon?.stone ?? null; }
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
    // A painted stretch without a cave has no plain walls at all.
    all.visible = all.geometry.getAttribute('position').count > 0;
    this.hidden.clear();
    this.group.add(all, canyon ? this.things(g) : this.stones(g));
  }

  /** How a stone looks. Bright edges show exactly what counts as a hit. */
  private stoneLook(): THREE.NodeMaterial {
    const m = new THREE.MeshLambertNodeMaterial({ flatShading: true });
    const dims: Shader = attribute('dims', 'vec4'), size = dims.xyz as Shader, p: Shader = positionGeometry, off = size.mul(0.5).sub(p.mul(size).abs()) as Shader;
    // Metres to the second nearest side: small only along an edge.
    const lo = off.x.min(off.y).min(off.z) as Shader, hi = off.x.max(off.y).max(off.z) as Shader, second = off.x.add(off.y).add(off.z).sub(lo).sub(hi) as Shader;
    const edge = smoothstep(0.55, 0.3, second) as Shader;
    m.colorNode = mix(mix(this.tint.rock, this.tint.dark, 0.2), this.tint.rock.mul(1.25), smoothstep(0, 1, p.y.add(0.5)));
    // Their own faint light, as you mostly see their shaded side.
    const calm = this.tint.glint.mul(edge).mul(float(0.85)).add(this.tint.rock.mul(0.2)) as Shader;
    // On your line, the whole stone turns red.
    const hot = smoothstep(0.6, 0.4, dims.w.sub(this.warned).abs()).mul(this.alarm) as Shader;
    m.emissiveNode = mix(calm, vec3(1, 0.03, 0.09).mul(edge.mul(2.4).add(0.5)), hot);
    // Stone between you and the camera thins out, so it never hides the ship.
    m.opacityNode = smoothstep(this.back * 0.3, this.back * 0.85, positionView.z.negate()).sub((fract(sin(dot(screenCoordinate.xy, vec2(12.99, 78.23)) as Shader).mul(43758.5)) as Shader).mul(0.98)).add(0.5);
    m.alphaTest = 0.5;
    return m;
  }

  /** The stones you dodge. */
  private stones(g: Flight): THREE.InstancedMesh {
    const box = new THREE.BoxGeometry(1, 1, 1), n = g.blocks.length;
    const dims = new THREE.InstancedBufferAttribute(new Float32Array(Math.max(1, n) * 4), 4);
    box.setAttribute('dims', dims);
    const mesh = new THREE.InstancedMesh(box, this.edged, Math.max(1, n)), pose = new Float64Array(12), t = new THREE.Matrix4();
    g.blocks.forEach((b: Block, i) => {
      const w = b.x1 - b.x0, h = b.y1 - b.y0, l = b.s1 - b.s0;
      this.pose(pose, (b.s0 + b.s1) / 2, (b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2);
      t.set(pose[0]! * w, 0, pose[6]! * l, pose[9]!, 0, h, 0, pose[10]!, pose[2]! * w, 0, pose[8]! * l, pose[11]!, 0, 0, 0, 1);
      mesh.setMatrixAt(i, t);
      dims.setXYZW(i, w, h, l, i);
    });
    mesh.frustumCulled = false;
    this.blocks = mesh;
    this.gone = 0;
    return mesh;
  }

  /** The painted lands' own things, each grown round its rule. Water and worms are drawn elsewhere. */
  private things(g: Flight): THREE.Mesh {
    const position: number[] = [], mark: number[] = [], hit: number[] = [];
    this.parts = [];
    for (const b of g.blocks) {
      const { kind = 'rock' } = b, rng = new Rng(b.id * 31 + g.leg * 7 + 3), half = g.half(b.s0), near = g.blocks.filter((o) => Math.abs(o.s0 - b.s0) < 40), from = position.length / 3;
      const all = b.log ? layLog(b, rng) : kind === 'bridge' || kind === 'gate' || kind === 'tower' ? layStone(b, near, half, rng)
        // A fall needs a ledge to pour from, high over your head.
        : kind === 'fall' ? growRock({ ...b, x0: b.x0 - 3, x1: b.x1 + 3, y0: 57, y1: 64, s0: b.s0 - 3, s1: b.s1 + 9, id: -9 }, [], half, rng)
        : kind === 'geyser' || b.worm || b.own || METAL.has(kind) ? [] : growRock(b, near, half, rng);
      for (const [x, y, s, tone, grow, rim] of all) {
        position.push(...this.path.spot(s, x, y));
        mark.push(tone, grow);
        hit.push(rim, kind === 'fall' ? -9 : b.id);
      }
      this.parts.push({ from, to: position.length / 3, s0: b.s0 - 4, s1: b.s1 + 4 });
    }
    const made = new THREE.BufferGeometry();
    made.setAttribute('position', new THREE.Float32BufferAttribute(position.length ? position : [0, 0, 0], 3));
    made.setAttribute('mark', new THREE.Float32BufferAttribute(mark.length ? mark : [0, 0], 2));
    made.setAttribute('hit', new THREE.Float32BufferAttribute(hit.length ? hit : [9, -9], 2));
    made.computeVertexNormals();
    this.solid = new THREE.Mesh(made, this.edged);
    this.solid.frustumCulled = false;
    this.gone = 0;
    return this.solid;
  }
  /** Only the stretch ahead is sent to be drawn. */
  private ahead(s: number): void {
    if (!this.solid) return;
    let from = Infinity, to = 0;
    for (const p of this.parts) if (p.s1 > s - 24 && p.s0 < s + 720 && p.to > p.from) [from, to] = [Math.min(from, p.from), Math.max(to, p.to)];
    this.solid.visible = to > 0;
    if (to > 0) this.solid.geometry.setDrawRange(from, to - from);
  }

  /** Turns the stone you are about to hit red. */
  warn(id: number | null, much: number): void {
    if (id !== null) this.warned.value = id;
    this.alarm.value = id === null ? 0 : much;
  }

  update(g: Flight, eye: THREE.Vector3): void {
    this.sky.position.copy(eye);
    if (this.canyon && this.solid) {
      if (g.smashed.size !== this.gone) {
        this.gone = g.smashed.size;
        const at = this.solid.geometry.getAttribute('position') as THREE.BufferAttribute;
        for (const b of g.blocks) {
          if (this.hidden.has(b.id) || !(b.cleared || (g.smashed.has(b.id) && THINGS[b.kind ?? 'rock'].breaks))) continue;
          this.hidden.add(b.id);
          const p = this.parts[b.id]!;
          (at.array as Float32Array).fill(0, p.from * 3, p.to * 3);
          at.needsUpdate = true;
        }
      }
      this.ahead(g.s);
      this.canyon.update(g.s, eye, this.hidden);
      return;
    }
    if (g.smashed.size === this.gone || !this.blocks) return;
    this.gone = g.smashed.size;
    for (const id of g.smashed) this.blocks.setMatrixAt(id, new THREE.Matrix4().makeScale(0, 0, 0));
    this.blocks.instanceMatrix.needsUpdate = true;
  }
}
