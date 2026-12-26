import * as THREE from 'three/webgpu';
import { abs, attribute, clamp, dot, exp, float, floor, fract, length, max, min, mix, positionWorld, sin, smoothstep, sqrt, step, texture, time, uniform, uniformArray, uv, varying, vec2, vec3, vec4 } from 'three/tsl';
import type { Shader } from '../render/look';
import { ink } from '../render/ink';
import { noiseTexture } from '../render/noise';
import type { Ship } from '../render/ship';
import { Trail, type TrailPoint } from '../render/trails';
import type { Cue } from '../platform/cues';
import { clamp as hold, lerp } from '../sim/maths';
import { artOf } from './cardface';
import type { CityState, FolkId } from './folk';
import { folk } from './folk';
import { asleep, HOUSES, lit, places, WAKING, WALKS } from './homely';
import { PAINTED, RELIEF } from './relief';
import type { Voyage } from './voyage';

// Home. Two paintings of the same city, asleep and awake, laid over a rough
// model of how far away everything is. So your own ship can stand on the
// painted pad, and the city moves a little as you breathe. A third picture says
// in which order it wakes. Nothing here knows the rules: it is handed a
// CityState, and says where things are on the glass.

const { w: W, h: H, lens: F, horizon: YH, x: CX, away: D, high: HIGH } = PAINTED;
/** Ends of the picture that are mirrored outwards, so a moving camera never sees past it. */
const SPARE = 190;
/** How much bigger your ship is drawn here than in flight. It is about as wide as the painted one was. */
const BIG = 1.42;
const YAW = -0.34;
const LEGS = 1.36;

/** What the camera leans in to. */
export type HomeFocus = 'wide' | 'ship' | 'workshop' | 'observatory' | 'tower' | FolkId;
export interface Spot { x: number; y: number }
export interface Spots {
  /** Over everyone's head. `near` is on the pad, the rest are small and far. */
  people: (Spot & { id: FolkId; near: boolean })[];
  workshop: Spot; observatory: Spot; tower: Spot;
  /** The middle of the ship, and the empty stone in front of it. */
  ship: Spot; launch: Spot;
}

/** From a place in the painting and how far away it is to metres. */
const at = (x: number, y: number, away: number): THREE.Vector3 => new THREE.Vector3(((x - CX) * away) / F, HIGH - ((y - YH) * away) / F, -away);
const depths = ((): ((i: number, j: number) => number) => {
  const raw = Uint8Array.from(atob(RELIEF.data), (c) => c.charCodeAt(0)), { w, h, near, far } = RELIEF;
  return (i, j) => near * (far / near) ** (raw[hold(j, 0, h) * (w + 1) + hold(i, 0, w)]! / 255);
})();
/** How far away the painting is at one of its points. */
const awayAt = (x: number, y: number): number => depths(Math.round((x / W) * RELIEF.w), Math.round((y / H) * RELIEF.h));

/** post.ts bends every colour a little. This bends it back first, so the painting comes out as it was painted. */
const plain = (c: Shader): Shader => {
  const q = sqrt(clamp(c, 0, 1)) as Shader;
  return max(q.mul(q.mul(q.mul(q.mul(0.5348).add(0.7537)).sub(0.6135)).add(0.4337)).add(0.0004), 0) as Shader;
};
const picture = (name: string, space: string, filter: THREE.MagnificationTextureFilter = THREE.LinearFilter): THREE.Texture => {
  const t = new THREE.TextureLoader().load(artOf(name));
  t.colorSpace = space;
  t.magFilter = filter;
  t.minFilter = filter as THREE.MinificationTextureFilter;
  t.generateMipmaps = false;
  return t;
};
const sheer = (side: THREE.Side = THREE.DoubleSide): THREE.MeshBasicNodeMaterial => new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false, side });

/** Many flat pieces that always face you. `own` is free for each kind to use. */
class Cards {
  readonly mesh: THREE.InstancedMesh;
  private readonly own: THREE.InstancedBufferAttribute;
  private readonly cell: THREE.InstancedBufferAttribute;
  private readonly m = new THREE.Matrix4();
  private readonly turn = new THREE.Matrix4();
  constructor(scene: THREE.Scene, private readonly most: number, material: THREE.Material, order: number, foot = 0) {
    const g = new THREE.PlaneGeometry(1, 1).translate(0, foot, 0);
    this.own = new THREE.InstancedBufferAttribute(new Float32Array(most * 4), 4).setUsage(THREE.DynamicDrawUsage) as THREE.InstancedBufferAttribute;
    this.cell = new THREE.InstancedBufferAttribute(new Float32Array(most * 4), 4).setUsage(THREE.DynamicDrawUsage) as THREE.InstancedBufferAttribute;
    g.setAttribute('own', this.own);
    g.setAttribute('cell', this.cell);
    this.mesh = new THREE.InstancedMesh(g, material, most);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = order;
    this.mesh.count = 0;
    scene.add(this.mesh);
  }
  clear(): void { this.mesh.count = 0; }
  add(p: THREE.Vector3, w: number, h: number, own: readonly [number, number, number, number], cell: readonly [number, number, number, number] = [0, 0, 1, 1], roll = 0, flat = false): void {
    const i = this.mesh.count;
    if (i >= this.most) return;
    this.m.makeScale(w, h, 1);
    if (flat) this.m.premultiply(this.turn.makeRotationX(-Math.PI / 2)).premultiply(this.turn.makeRotationY(roll));
    else if (roll) this.m.premultiply(this.turn.makeRotationZ(roll));
    this.m.setPosition(p);
    this.mesh.setMatrixAt(i, this.m);
    this.own.setXYZW(i, ...own);
    this.cell.setXYZW(i, ...cell);
    this.mesh.count = i + 1;
  }
  done(): void {
    this.mesh.visible = this.mesh.count > 0;
    this.own.needsUpdate = this.cell.needsUpdate = this.mesh.instanceMatrix.needsUpdate = true;
  }
}

/** Where each look is on the sheet of people. */
const LOOKS = ['shipwright', 'builder', 'cleaner', 'gatekeeper', 'veiled', 'pilot', 'tall', 'small', 'broad', 'hooded'] as const;
const CELL = { w: 232 / 1160, h: 0.5, across: 232 / 392 } as const;
const cellOf = (look: (typeof LOOKS)[number], flip: boolean): [number, number, number, number] => {
  const i = LOOKS.indexOf(look), x = (i % 5) * CELL.w, y = i < 5 ? 0.5 : 0;
  return flip ? [x + CELL.w, y, -CELL.w, CELL.h] : [x, y, CELL.w, CELL.h];
};
/** Branches that lean over the picture while the city sleeps: which part of the sheet, where from the edge of the glass, how big, how turned. */
const BRANCHES = [
  { cell: [0, 0.25, 0.5, 0.75], side: -1, x: 0.27, y: 0.18, size: 0.86, roll: 0.16, flip: 1, last: 0.36 },
  { cell: [0.5, 0.64, 0.5, 0.36], side: 1, x: 0.24, y: 0.1, size: 0.8, roll: -0.06, flip: 1, last: 0.3 },
  { cell: [0.5, 0.07, 0.341, 0.5], side: 1, x: 0.16, y: 0.4, size: 0.62, roll: 0.1, flip: -1, last: 0.2 },
  { cell: [0, 0.25, 0.5, 0.75], side: 1, x: 0.2, y: 0.27, size: 0.8, roll: -0.2, flip: -1, last: 0.44 },
  { cell: [0.5, 0.07, 0.341, 0.5], side: -1, x: 0.13, y: 0.5, size: 0.6, roll: -0.12, flip: 1, last: 0.24 },
] as const;

interface Waking { from: CityState; to: CityState; t: number; rung: number }
const DARK: CityState = { wake: 0, parts: [false, false, false], people: [], workshop: false, observatory: false, tower: false };

export class HomeView {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera((2 * Math.atan(H / 2 / F) * 180) / Math.PI, W / H, 0.5, 900);
  focus: HomeFocus = 'wide';
  private state: CityState = DARK;
  private waking: Waking | null = null;
  private readonly cues: Cue[] = [];
  private time = 0;
  private turned = 0;
  private size = { w: 430, h: 932 };
  /** The part of the painting on the glass: its middle and how much of it you see. */
  private frame = { x: 470, y: H / 2, zoom: 1 };
  private readonly still = matchMedia('(prefers-reduced-motion: reduce)');

  /** How awake each part is. The numbers are the ones in the third picture. */
  private readonly level = uniformArray(Array.from({ length: 8 }, () => 0), 'float');
  private readonly whole = uniform(0);
  private readonly front = uniform(0);
  private readonly ringLit = uniform(0);

  private readonly ring: THREE.Group;
  private readonly spin = new THREE.Group();
  private readonly shades: Cards;
  private readonly crowd: Cards;
  private readonly boughs: Cards;
  private readonly bits: Cards;
  private readonly banks: Cards;
  private readonly mist: Cards;
  private readonly legs: THREE.Mesh;
  private dust: { x: number; z: number; vx: number; vz: number; t: number }[] = [];

  constructor(private readonly ship: Ship, private readonly trails: readonly Trail[]) {
    const { scene } = this;
    scene.add(new THREE.Mesh(this.relief(), this.paint()));
    scene.children[0]!.frustumCulled = false;
    this.ring = this.halo();
    this.banks = new Cards(scene, 6, this.mistLook(), 1);
    this.shades = new Cards(scene, 14, this.shadeLook(), 2);
    this.crowd = new Cards(scene, 40, this.personLook(), 4, 0.5);
    this.bits = new Cards(scene, 70, this.bitLook(), 6);
    this.mist = new Cards(scene, 40, this.mistLook(), 7);
    this.boughs = new Cards(scene, BRANCHES.length, this.leafLook(), 8);
    this.legs = this.stand();
    scene.add(this.ring, this.legs);
    ink(scene);
  }

  // ---- What the game says ----

  resize(w: number, h: number): void { this.size = { w, h }; }
  /** Shows the city as it is, at once. */
  set(state: CityState): void {
    this.state = state;
    this.waking = null;
  }
  /** Plays the change. It takes about three seconds and can be cut short. */
  wakeUp(from: CityState, to: CityState): void {
    this.state = to;
    this.waking = { from, to, t: 0, rung: 0 };
  }
  skip(): void { this.waking = null; }
  get busy(): boolean { return !!this.waking; }
  /** Sounds since you last asked. */
  hear(): Cue[] { return this.cues.splice(0); }

  /** Where things are, in points from the top left of the picture. */
  spots(): Spots {
    const { ship, launch } = { ship: new THREE.Vector3(0, 1.4, -D), launch: new THREE.Vector3(0, 0, -D + 6.4) }, glass = (p: THREE.Vector3): Spot => this.glass(p);
    return {
      people: places(this.state.people).map((p) => {
        const [foot, tall] = this.stands(p);
        return { id: p.id, near: p.near, ...glass(foot.setY(foot.y + tall * (folk(p.id).look === 'cleaner' ? 0.42 : 1.02))) };
      }),
      workshop: glass(at(...HOUSES.workshop)), observatory: glass(at(...HOUSES.observatory)), tower: glass(at(...HOUSES.tower)),
      ship: glass(ship), launch: glass(launch),
    };
  }
  private glass(p: THREE.Vector3): Spot {
    const v = p.clone().project(this.camera);
    return { x: ((v.x + 1) / 2) * this.size.w, y: ((1 - v.y) / 2) * this.size.h };
  }

  /** Someone's feet, and how tall they are drawn. */
  private stands(p: ReturnType<typeof places>[number]): [THREE.Vector3, number] {
    if (p.near) return [new THREE.Vector3(p.x, 0.02, -D + p.y), 2.75];
    const away = awayAt(p.x, p.y) - 0.8;
    return [at(p.x, p.y, away), (31 * away) / F];
  }

  // ---- One picture ----

  update(dt: number, voyage: Voyage | null): void {
    this.time += dt;
    const { waking } = this;
    let from = this.state, k = 1;
    if (waking) {
      waking.t += dt;
      k = hold(waking.t / WAKING, 0, 1);
      from = waking.from;
      const rungs = 7;
      while (waking.rung < rungs && waking.t > 0.35 + waking.rung * 0.36) {
        const i = waking.rung++, up = [0, 2, 4, 7, 9, 12, 14][i]!;
        this.cues.push({ kind: i === rungs - 1 ? 'treasure' : 'shard', size: 1, pan: Math.sin(i * 2.4) * 0.6, step: up, delay: 0 });
      }
      if (k >= 1) this.waking = null;
    }
    const a = lit(from), b = lit(this.state), slow = k * k * (3 - 2 * k), now = lerp(from.wake, this.state.wake, slow);
    (this.level.array as number[]).forEach((_, i, all) => { all[i] = lerp(a[i]!, b[i]!, slow); });
    this.whole.value = now;
    this.front.value = waking ? Math.sin(k * Math.PI) : 0;
    const wakes = lerp(from.tower ? 1 : 0, this.state.tower ? 1 : 0, slow), calm = this.still.matches ? 0 : 1;
    this.ringLit.value = Math.max(wakes, asleep(now) < 0.5 ? 0.3 : 0);
    this.turned += dt * 0.09 * wakes;
    this.spin.rotation.y = this.turned;
    this.look(dt, voyage, calm);
    this.place(voyage);
    this.folk(k, from, now);
    this.air(voyage, dt, now, calm);
  }

  /** Puts the camera where the painter stood, or behind the ship as it leaves. */
  private look(dt: number, voyage: Voyage | null, calm: number): void {
    const { camera, frame, size, time: t } = this, go = voyage?.stage === 'launch' ? voyage.chase : 0, base = Math.max(size.w / W, size.h / H);
    const f = this.focus, target = f === 'wide' ? { x: 470, y: H / 2, zoom: 1.03 } : f === 'ship' ? { x: CX, y: 1330, zoom: 1.75 } : this.towards(f);
    const n = dt > 0 ? 1 - Math.exp(-dt / 0.28) : 1;
    for (const key of ['x', 'y', 'zoom'] as const) frame[key] = lerp(frame[key], target[key], n);
    const s = base * frame.zoom, vw = size.w / s, vh = size.h / s;
    // A short window loses sky before it loses the pad.
    let x = hold(frame.x - vw / 2, 0, W - vw), y = f === 'wide' && frame.zoom < 1.1 ? (H - vh) * 0.74 : hold(frame.y - vh / 2, 0, H - vh);
    const dx = Math.sin(t * 0.23) * 0.3 * calm, dy = Math.sin(t * 0.17 + 1) * 0.16 * calm;
    x -= (F * dx) / D;
    y += (F * dy) / D;
    const { x: sx, y: sy, z: sz } = this.ship.group.position;
    camera.position.set(lerp(dx, sx * 0.8, go), lerp(HIGH + dy, sy + 4.2, go), lerp(0, sz + 13.5, go));
    x = lerp(x, CX - vw / 2, go);
    y = lerp(y, YH - vh * 0.46, go);
    camera.setViewOffset(W, H, x - (CX - W / 2), y - (YH - H / 2), vw, vh);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
  }
  private towards(f: HomeFocus): { x: number; y: number; zoom: number } {
    if (f === 'workshop' || f === 'observatory' || f === 'tower') return { x: HOUSES[f][0], y: HOUSES[f][1] + 90, zoom: f === 'tower' ? 1.5 : 1.8 };
    const p = places(this.state.people).find((o) => o.id === f);
    if (!p) return { x: 470, y: H / 2, zoom: 1.03 };
    if (!p.near) return { x: p.x, y: p.y + 60, zoom: 2.6 };
    const away = D - p.y;
    return { x: CX + (p.x * F) / away, y: YH + ((HIGH - 1) * F) / away + 60, zoom: 2.1 };
  }

  /** Your ship, on the stone, on its way out, or on its way down. */
  private place(voyage: Voyage | null): void {
    const { group } = this.ship, v = voyage, t = v?.t ?? 0, ease = (n: number): number => { const k = hold(n, 0, 1); return k * k * (3 - 2 * k); };
    let x = 0, y = LEGS, z = -D, yaw = YAW, pitch = 0, roll = 0, legs = 1, fly = 0;
    if (v?.stage === 'launch') {
      const up = ease(t / 0.8), out = Math.max(0, t - 0.55);
      y += up * 2.2 + out ** 2 * 3.4 + Math.sin(t * 9) * 0.05 * up;
      z -= 17 * out ** 2.3;
      yaw *= 1 - ease((t - 0.25) / 0.8);
      pitch = 0.2 * ease((t - 0.5) / 0.5);
      roll = -0.16 * Math.sin(ease((t - 0.3) / 1) * Math.PI);
      legs = 1 - ease((t - 0.35) / 0.45);
      fly = ease((t - 0.35) / 0.5);
    } else if (v?.stage === 'land') {
      const k = hold((t - 0.45) / 3, 0, 1), near = 1 - (1 - k) ** 2.6, down = ease((t - 2.7) / 1.65);
      x = lerp(4.5, 0, ease(k));
      y = LEGS + lerp(19.5, 4.6, near) * (1 - down) + Math.sin(t * 7) * 0.05 * (1 - down);
      z = lerp(4, -D, near);
      yaw = YAW * ease((t - 2.4) / 1.5);
      pitch = lerp(-0.16, 0.13, ease(k * 1.3)) * (1 - down);
      roll = 0.3 * Math.sin(k * Math.PI) + v.roll;
      legs = ease((t - 2.5) / 0.6);
      fly = 1 - ease((t - 1.2) / 1.4);
    }
    group.position.set(x, y, z);
    group.rotation.set(pitch, yaw, roll, 'YXZ');
    group.scale.setScalar(BIG);
    group.visible = true;
    this.ship.setState(false, 1.7 * (v?.stage === 'launch' ? 1 - ease(t / 0.4) : v?.stage === 'land' ? ease((t - 3.7) / 0.85) : 1));
    this.legs.visible = legs > 0.02;
    this.legs.position.set(x, y - LEGS * (1 - legs) * 0.2, z);
    this.legs.rotation.y = yaw;
    this.legs.scale.set(1, Math.max(0.01, legs), 1);
    group.updateMatrixWorld();
    const back = new THREE.Vector3(0, 0, 1).transformDirection(group.matrixWorld), across = new THREE.Vector3(1, 0, 0).transformDirection(group.matrixWorld), n = [0, 1, 2] as const;
    this.trails.forEach((trail, i) => {
      trail.group.visible = fly > 0.05;
      if (fly <= 0.05) return;
      const from = group.localToWorld(new THREE.Vector3((i ? 1 : -1) * 0.62, -0.02, 1.25)), long = 6.5 * fly;
      const points: TrailPoint[] = Array.from({ length: Trail.points }, (_, j) => {
        const p = from.clone().addScaledVector(back, (j / Trail.points) * long);
        return { centre: n.map((q) => p.getComponent(q)) as [number, number, number], right: n.map((q) => across.getComponent(q) * 0.5 * fly) as [number, number, number] };
      });
      trail.update(points, [0, 0, 0]);
    });
    this.shades.clear();
    const low = hold(1 - (y - LEGS) / 7, 0, 1), over = z < -D + 9 && z > -D - 9 ? 1 : 0;
    if (low * over > 0.02) {
      const wide = 1 + (y - LEGS) * 0.12, p = new THREE.Vector3(x + 0.35, 0.06, z + 0.1);
      this.shades.add(p, 8.6 * wide, 6.4 * wide, [0.62 * low, 0, 0, 0], undefined, yaw, true);
      this.shades.add(p.clone().setY(0.07), 3.4 * wide, 5.6 * wide, [0.6 * low, 0, 0, 0], undefined, yaw, true);
    }
  }

  /** Those who came home, and in the distance everyone they brought with them. */
  private folk(k: number, from: CityState, now: number): void {
    const { crowd, shades, time: t } = this, night = asleep(now);
    crowd.clear();
    const all = places(this.state.people).map((p) => ({ p, s: this.stands(p) }));
    const draw: (() => void)[] = [];
    const far: number[] = [];
    for (const { p, s: [foot, tall] } of all) {
      const come = from.people.includes(p.id) ? 1 : hold(k * 3 - 2, 0, 1), { look } = folk(p.id), sway = Math.sin(t * 0.9 + p.x) * 0.008;
      far.push(foot.z);
      draw.push(() => crowd.add(foot, tall * CELL.across, tall, [come, p.near ? night : Math.min(1, night + 0.15), p.near ? 0 : 0.2, 0], cellOf(look, p.flip), sway));
      if (p.near) shades.add(foot.clone().setY(0.05).add(new THREE.Vector3(0.25, 0, -0.1)), 1.9, 1.1, [0.7 * come, 0, 0, 0], undefined, 0, true);
    }
    // Small figures walk the terraces, more of them the more people are home.
    const many = Math.min(WALKS.length, Math.floor(this.state.people.length * 0.8));
    WALKS.slice(0, many).forEach(([x0, y0, x1, y1, tall], i) => {
      const pace = 0.035 + (i % 3) * 0.008, u = (t * pace + i * 0.37) % 2, go = u < 1 ? u : 2 - u, x = lerp(x0, x1, go), y = lerp(y0, y1, go), away = awayAt(x, y) - 0.7;
      const p = at(x, y - Math.abs(Math.sin(t * 5 + i)) * 0.6, away), size = (tall * away) / F;
      far.push(p.z);
      draw.push(() => crowd.add(p, size * CELL.across * 0.9, size, [1, Math.min(1, night + 0.1), 0, 0], cellOf((['tall', 'broad', 'small', 'hooded'] as const)[i % 4]!, u >= 1)));
    });
    far.map((z, i) => [z, i] as const).sort((a, b) => a[0] - b[0]).forEach(([, i]) => draw[i]!());
    crowd.done();
    shades.done();
  }

  /** Leaves, birds, mist and dust, and the forest leaning in. */
  private air(voyage: Voyage | null, dt: number, now: number, calm: number): void {
    const { bits, mist, boughs, time: t, camera } = this, night = asleep(now), v = voyage;
    bits.clear();
    for (let i = 0; i < 16; i++) {
      const r = (n: number): number => (Math.sin(i * 91.7 + n * 37.3) * 43758.5) % 1, k = (t * (0.035 + Math.abs(r(1)) * 0.03) * (calm || 0.15) + Math.abs(r(2))) % 1, z = -(24 + Math.abs(r(3)) * 26);
      const p = new THREE.Vector3(r(4) * 11 + Math.sin(t * 0.7 + i) * 0.8 - k * 3, 17 - k * 19, z), size = 0.2 + Math.abs(r(5)) * 0.16;
      bits.add(p, size, size * (0.5 + 0.5 * Math.abs(Math.sin(t * 1.7 + i))), [0, Math.min(1, k * 8, (1 - k) * 8), night, 0], undefined, t * 0.8 + i);
    }
    // Birds circle the tower. They only come back once somebody is home.
    const birds = Math.round(hold(now * 3 + 0.2, 0, 1) * 9);
    for (let i = 0; i < birds; i++) {
      const a = t * 0.11 * (calm || 0.2) + i * 0.32 + Math.sin(i * 7) * 0.5, p = at(520 + Math.cos(a) * 270, 500 + Math.sin(a) * 46 + Math.sin(i * 3) * 34, 236 + Math.sin(a) * 22);
      bits.add(p, 1.9, 1.9, [1, 0.8, night, Math.sin(t * 7 + i * 2)], undefined, Math.sin(a) * 0.2);
    }
    bits.done();

    mist.clear();
    this.banks.clear();
    const BANKS = [[470, 1100, 80, 24, 6], [520, 1070, 83, 18, 7]] as const;
    BANKS.forEach(([x, y, away, w, h], i) => this.banks.add(at(x, y, away).add(new THREE.Vector3(Math.sin(t * 0.09 + i * 1.7) * w * 0.12 * calm, 0, 0)), w, h, [0.3 + night * 0.12, night, i * 0.31, 0]));
    const wash = v?.stage === 'launch' ? hold(t && v.t / 0.25, 0, 1) * hold((1.35 - v.t) / 0.5, 0, 1) : v?.stage === 'land' ? hold((v.t - 3.2) / 0.5, 0, 1) * hold((4.55 - v.t) / 0.3, 0, 1) : 0;
    if (wash > 0.05 && dt > 0) for (let i = 0; i < 2 && this.dust.length < 22; i++) {
      const a = Math.random() * 6.28;
      this.dust.push({ x: Math.cos(a) * 1.8, z: Math.sin(a) * 1.8, vx: Math.cos(a) * 11, vz: Math.sin(a) * 11, t: 0 });
    }
    for (const o of this.dust) {
      o.t += dt;
      o.x += o.vx * dt * Math.exp(-o.t * 2.6);
      o.z += o.vz * dt * Math.exp(-o.t * 2.6);
      const k = o.t / 1.1, size = 1.4 + k * 4.4;
      mist.add(new THREE.Vector3(o.x, 0.35 + size * 0.16, -D + o.z), size * 1.5, size * 0.62, [0.42 * Math.min(1, k * 8) * (1 - k), night * 0.8, o.vx, 0.4]);
    }
    this.dust = this.dust.filter((o) => o.t < 1.1);
    // Smoke, when you come back hurt. It thins once you are down.
    if (v?.hurt && v.stage !== 'launch') for (let i = 0, { position } = this.ship.group, flying = v.stage === 'land' ? hold((4.4 - v.t) / 1.5, 0, 1) : 0; i < 9; i++) {
      const age = (t * 0.8 + i / 9) % 1, size = 0.9 + age * 3.2;
      mist.add(new THREE.Vector3(position.x + 0.7 + Math.sin(i * 5 + age * 2) * 0.35 * age, position.y + 0.3 + age * 2.6, position.z + 1.6 + age * 5 * flying), size, size * 0.8, [(0.2 + 0.7 * flying) * Math.min(1, age * 6) * (1 - age), night * 0.3, i * 0.37, 1]);
    }
    // Low cloud you fly into as you leave.
    if (v?.stage === 'launch' && v.t > 0.9) for (let i = 0; i < 8; i++) {
      const p = new THREE.Vector3(((i * 7) % 5 - 2) * 9, 3 + (i % 3) * 5, -D - 22 - i * 7), near = hold((camera.position.z - p.z) / 9, 0, 1);
      mist.add(p, 46, 22, [0.75 * hold((v.t - 0.9) / 0.5, 0, 1) * near, night * 0.6, i * 0.43, 0]);
    }
    mist.done();
    this.banks.done();

    boughs.clear();
    const { view } = camera, b = view!, left = b.offsetX + (CX - W / 2), top = b.offsetY + (YH - H / 2), away = 21, go = v?.stage === 'launch' ? hold(v.t / 0.9, 0, 1) : 0;
    for (const o of BRANCHES) {
      const out = hold((now / o.last - 0.2) / 0.8, 0, 1), gone = Math.max(out * out * (3 - 2 * out), go * go);
      if (gone > 0.995 || this.focus !== 'wide') continue;
      const wide = b.width * o.size, high = wide * ((o.cell[3] * 512) / (o.cell[2] * 768)), sway = Math.sin(t * 0.5 + o.x * 20) * 0.012 * calm;
      const x = left + (o.side < 0 ? b.width * o.x - gone * wide * 1.1 : b.width * (1 - o.x) + gone * wide * 1.1), y = top + b.height * (1 - o.y) + gone * high * 0.35, p = at(x, y, away).add(camera.position).setY(camera.position.y - ((y - YH) * away) / F);
      p.z = camera.position.z - away;
      p.x = camera.position.x + ((x - CX) * away) / F;
      const c = o.cell;
      boughs.add(p, (wide * away) / F, (high * away) / F, [0, night, 0, 0], o.flip < 0 ? [c[0] + c[2], c[1], -c[2], c[3]] : [c[0], c[1], c[2], c[3]], o.roll + sway);
    }
    boughs.done();
  }

  // ---- How it is made ----

  /** The painting as a rough landscape: near leaves near, and the hills far. */
  private relief(): THREE.BufferGeometry {
    const { w, h } = RELIEF, position: number[] = [], uvs: number[] = [], index: number[] = [], nx = w + 3, ny = h + 3;
    for (let j = -1; j <= h + 1; j++) for (let i = -1; i <= w + 1; i++) {
      const x = i < 0 ? -SPARE : i > w ? W + SPARE : (i / w) * (W - 1), y = j < 0 ? -SPARE : j > h ? H + SPARE : (j / h) * (H - 1), seen = depths(i, j), stone = (F * HIGH) / Math.max(1, y - YH), p = at(x, y, y < YH + 380 || Math.abs(seen / stone - 1) > 0.035 ? seen : stone);
      position.push(p.x, p.y, p.z);
      uvs.push(x / W, 1 - y / H);
    }
    for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
      const a = j * nx + i;
      index.push(a, a + nx, a + 1, a + 1, a + nx, a + nx + 1);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    g.setIndex(index);
    return g;
  }

  private night(c: Shader, how: Shader): Shader {
    const grey = dot(c, vec3(0.3, 0.5, 0.2)) as Shader;
    return mix(c, mix(vec3(grey), c, 0.5).mul(vec3(0.27, 0.32, 0.56)), how) as Shader;
  }

  private paint(): THREE.Material {
    const m = new THREE.MeshBasicNodeMaterial({ fog: false, side: THREE.DoubleSide });
    m.userData.pen = 'glow';
    const old = picture('city-asleep', THREE.SRGBColorSpace), fresh = picture('city-restored', THREE.SRGBColorSpace), marks = picture('city-marks', THREE.NoColorSpace), exact = picture('city-marks', THREE.NoColorSpace, THREE.NearestFilter);
    for (const t of [old, fresh, marks, exact]) t.wrapS = t.wrapT = THREE.MirroredRepeatWrapping;
    this.marks = exact;
    const here = uv() as Shader, soft = texture(marks, here) as Shader, id = floor((texture(exact, here) as Shader).g.mul(255).add(0.5).div(8)) as Shader;
    const sky = step(16.5, id) as Shader, water = step(15.5, id).mul(float(1).sub(sky)) as Shader, lamp = step(7.5, id).mul(step(id, 15.5)) as Shader;
    const part = mix(id.sub(lamp.mul(8)), float(1), max(water, sky)) as Shader, level = (this.level as unknown as { element(i: Shader): Shader }).element(part.toInt()) as Shader;
    const order = soft.r as Shader, past = level.mul(1.08).sub(order) as Shader;
    const awake = mix(smoothstep(-0.02, 0.05, past), this.whole, sky) as Shader;
    // Leaves stir, and water runs.
    const breeze = vec2((sin((time as Shader).mul(1.3).add(here.y.mul(60)).add(here.x.mul(23))) as Shader).mul(0.0011), (sin((time as Shader).mul(1.7).add(here.x.mul(70))) as Shader).mul(0.0005)).mul(soft.b) as Shader;
    const spot = here.add(breeze) as Shader, a = (texture(old, spot) as Shader).rgb as Shader, b = (texture(fresh, spot) as Shader).rgb as Shader;
    const run = (texture(noiseTexture(), vec2(here.x.mul(21), here.y.mul(3.4).add((time as Shader).mul(0.16)))) as Shader).r as Shader, shine = water.mul(smoothstep(0.42, 0.7, run)).mul(0.16) as Shader;
    // Asleep it is nearly night. Lit stone takes less of the dark, and lamps none of it.
    const dark = float(1).sub(smoothstep(0.02, 0.62, this.whole)) as Shader;
    const cold = this.night(a, dark), warm = this.night(b, dark.mul(0.62).mul(float(1).sub(lamp))) as Shader;
    const flick = float(1).add((sin((time as Shader).mul(3.1).add(order.mul(170))) as Shader).mul(sin((time as Shader).mul(7.3).add(order.mul(90)))).mul(0.09)) as Shader;
    const star = fract((sin(dot(floor(here.mul(vec2(W, H)).div(5)) as Shader, vec2(12.9898, 78.233) as Shader) as Shader) as Shader).mul(43758.5453) as Shader) as Shader, stars = step(0.9972, star).mul(smoothstep(0.72, 0.95, here.y)).mul(sky).mul(dark).mul((sin((time as Shader).add(star.mul(9000))) as Shader).mul(0.3).add(0.6)).mul(0.3) as Shader;
    let c = mix(cold, warm, awake).add(shine.mul(mix(float(0.35), 1, awake))).add(vec3(0.8, 0.86, 1).mul(stars)) as Shader;
    // The edge of the light, as it moves.
    c = c.mul(vec3(1.5, 0.8, 0.3).mul(exp(abs(past.sub(0.03)).mul(-7))).mul(this.front).mul(float(1).sub(sky)).mul(0.55).add(1)) as Shader;
    const catches = exp(max(past, 0).mul(-9)).mul(step(0, past)).mul(this.front) as Shader;
    m.colorNode = vec4(plain(c).mul(float(1).add(lamp.mul(awake).mul(flick.mul(0.34).add(catches.mul(0.9))))), 1);
    return m;
  }
  private marks: THREE.Texture | null = null;

  /** The ring round the tower: a hoop of stone, in pieces, tipped as it was painted. */
  private halo(): THREE.Group {
    const { x, y, a, b, tip } = PAINTED.ring, away = 249, r = (a * away) / F, centre = at(x, y, away), toEye = new THREE.Vector3(0, HIGH, 0).sub(centre).normalize();
    const lean = ((tip - 90) * Math.PI) / 180, right = new THREE.Vector3(1, 0, 0).applyAxisAngle(toEye, -lean), up = toEye.clone().cross(right).normalize(), k = b / a;
    const normal = up.clone().multiplyScalar(Math.sqrt(1 - k * k)).addScaledVector(toEye, k).normalize();
    const group = new THREE.Group(), position: number[] = [], shade: number[] = [], pieces = 34, thick = 0.62, broad = 0.5;
    const corner = (t: number, out: number, high: number): number[] => [Math.cos(t) * (r + out), high, Math.sin(t) * (r + out)];
    for (let i = 0; i < pieces; i++) {
      const gap = i % 5 === 0 ? 0.03 : 0.006, big = i % 8 === 0 ? 1.35 : 1, t0 = (i / pieces) * Math.PI * 2 + gap, t1 = ((i + 1) / pieces) * Math.PI * 2 - gap * 0.3, o = broad * big, h = thick * big, tone = 0.86 + ((i * 37) % 10) * 0.02;
      const face = (p: number[], q: number[], s: number[], u: number[], light: number): void => {
        for (const v of [p, q, s, s, q, u]) position.push(...v);
        for (let n = 0; n < 6; n++) shade.push(light * tone);
      };
      for (let j = 0; j < 2; j++) {
        const a0 = lerp(t0, t1, j / 2), a1 = lerp(t0, t1, (j + 1) / 2);
        face(corner(a0, -o, h), corner(a0, o, h), corner(a1, -o, h), corner(a1, o, h), 1);
        face(corner(a0, o, -h), corner(a0, o, h), corner(a1, o, -h), corner(a1, o, h), 0.62);
        face(corner(a0, -o, -h), corner(a0, -o, h), corner(a1, -o, -h), corner(a1, -o, h), 0.4);
        face(corner(a0, -o, -h), corner(a0, o, -h), corner(a1, -o, -h), corner(a1, o, -h), 0.24);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
    g.setAttribute('shade', new THREE.Float32BufferAttribute(shade, 1));
    const m = new THREE.MeshBasicNodeMaterial({ fog: false, side: THREE.DoubleSide, transparent: true, depthWrite: true });
    const p = positionWorld as Shader, off = p.sub(vec3(centre.x, centre.y, centre.z)) as Shader, inFront = step(-1.5, dot(off, vec3(toEye.x, toEye.y, toEye.z))) as Shader, z = p.z.negate() as Shader;
    const spot = vec2(p.x.div(z).mul(F).add(CX).div(W), float(1).sub(float(HIGH).sub(p.y).div(z).mul(F).add(YH).div(H))) as Shader;
    const clear = step(16.5, (texture(this.marks!, spot) as Shader).g.mul(255).add(0.5).div(8)) as Shader;
    const lightness = attribute('shade', 'float') as Shader, dark = float(1).sub(smoothstep(0.02, 0.62, this.whole)) as Shader;
    const stone = mix(vec3(0.08, 0.025, 0.06), vec3(1.25, 0.66, 0.52), lightness) as Shader;
    m.colorNode = plain(this.night(stone.mul(mix(float(0.72), 1, this.ringLit)) as Shader, dark));
    m.opacityNode = max(inFront, clear);
    m.depthTest = false;
    const mesh = new THREE.Mesh(g, m);
    mesh.frustumCulled = false;
    mesh.renderOrder = 3;
    this.spin.add(mesh);
    group.add(this.spin);
    group.position.copy(centre);
    group.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), normal);
    return group;
  }

  private shadeLook(): THREE.Material {
    const m = sheer(), own = attribute('own', 'vec4') as Shader, d = length((uv() as Shader).sub(0.5) as Shader).mul(2) as Shader;
    m.colorNode = vec3(0.012, 0.006, 0.02);
    m.opacityNode = smoothstep(1, 0.35, d).mul(own.x);
    return m;
  }
  private personLook(): THREE.Material {
    const m = sheer(), own = varying(attribute('own', 'vec4') as Shader) as Shader, cell = attribute('cell', 'vec4') as Shader, art = picture('folk', THREE.SRGBColorSpace), c = texture(art, (uv() as Shader).mul(cell.zw).add(cell.xy)) as Shader;
    art.generateMipmaps = true;
    art.minFilter = THREE.LinearMipmapLinearFilter;
    // Dusk on everyone: a little violet, darker towards the feet, and far ones nearly shapes.
    const dusk = c.rgb.mul(mix(vec3(0.5, 0.4, 0.5), vec3(0.86, 0.74, 0.76), smoothstep(0, 0.75, (uv() as Shader).y))) as Shader;
    m.colorNode = plain(this.night(mix(dusk, dusk.mul(0.3), own.z) as Shader, own.y.mul(0.75) as Shader));
    m.opacityNode = smoothstep(0.25, 0.75, c.a).mul(own.x);
    // Solid enough that dust blows behind them, not over them.
    m.depthWrite = true;
    m.alphaTest = 0.4;
    return m;
  }
  private leafLook(): THREE.Material {
    const m = sheer(), own = varying(attribute('own', 'vec4') as Shader) as Shader, cell = attribute('cell', 'vec4') as Shader, c = texture(picture('city-leaves', THREE.SRGBColorSpace), (uv() as Shader).mul(cell.zw).add(cell.xy)) as Shader;
    m.colorNode = plain(this.night(c.rgb.mul(0.7) as Shader, own.y));
    m.opacityNode = smoothstep(0.3, 0.7, c.a);
    return m;
  }
  /** One look for the small things: a leaf, or a bird. */
  private bitLook(): THREE.Material {
    const m = sheer(), own = varying(attribute('own', 'vec4') as Shader) as Shader, p = (uv() as Shader).sub(0.5) as Shader, x = abs(p.x) as Shader;
    const leaf = step(x, float(0.24).mul(float(1).sub(abs(p.y).mul(2).pow(1.6)))) as Shader, wing = step(abs(p.y.sub(x.mul(own.w).mul(0.5)).add(x.mul(x).mul(0.9))), float(0.085).sub(x.mul(0.15))) as Shader;
    m.colorNode = plain(this.night(mix(vec3(0.3, 0.022, 0.036), vec3(0.05, 0.03, 0.08), own.x) as Shader, own.z.mul(0.8) as Shader));
    m.opacityNode = mix(leaf, wing, own.x).mul(own.y);
    return m;
  }
  private mistLook(): THREE.Material {
    const m = sheer(), own = varying(attribute('own', 'vec4') as Shader) as Shader, at = uv() as Shader, d = length(at.sub(0.5) as Shader).mul(2) as Shader;
    const n = (texture(noiseTexture(), vec2(at.x.mul(0.5).add(own.z).add((time as Shader).mul(0.006)), at.y.mul(0.24).add(own.z.mul(1.7)))) as Shader).r as Shader;
    m.colorNode = plain(this.night(mix(vec3(0.24, 0.17, 0.36), vec3(0.5, 0.34, 0.36), min(own.w.mul(2), 1)).mul(smoothstep(0.6, 0.9, own.w).mul(-0.72).add(1)) as Shader, own.y));
    m.opacityNode = smoothstep(1, 0.1, d.add(n.sub(0.5).mul(0.7))).mul(own.x);
    return m;
  }
  /** Three legs and three feet, in one piece. */
  private stand(): THREE.Mesh {
    const position: number[] = [];
    for (const [x, z] of [[0, -1.7], [-1.25, 1], [1.25, 1]] as const) for (const [r, y0, y1] of [[0.09, -1.34, 0.1], [0.24, -1.36, -1.14]] as const) {
      const g = new THREE.CylinderGeometry(r, r, y1 - y0, 7).toNonIndexed().translate(x * BIG, (y0 + y1) / 2, z * BIG);
      position.push(...(g.getAttribute('position').array as Float32Array));
      g.dispose();
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
    g.computeVertexNormals();
    const m = new THREE.MeshBasicNodeMaterial({ fog: false });
    m.colorNode = vec3(0.055, 0.035, 0.06);
    return new THREE.Mesh(g, m);
  }
}
