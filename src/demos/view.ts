import * as THREE from 'three/webgpu';
import { Carver, joint, lightMaterial, newPose, Parts, shellMaterial, type Pose } from '../render/parts';
import { ink } from '../render/ink';
import { Post } from '../render/post';
import { Quality } from '../render/quality';
import { ENGINE, Ship } from '../render/ship';
import { Trail, type TrailPoint } from '../render/trails';
import { CARD, light, STREAK, type Fire } from '../roam/fire';
import { approach, clamp, lerp } from '../sim/maths';
import type { Vec3 } from '../sim/track';
import { DRAWN, PALETTES } from './canyon';
import { POWERS } from './cards';
import { type RealmView, realmView } from './realmview';
import { Core, LANDS, PICKUPS, TOWN_LONG } from './core';
import { Flight, TRAITS } from './flight';
import { Portals } from './portal';
import { WORM, wormAt } from './wild';
import { Route, type Mood } from './route';
import { Sparks } from './sparks';
import { Streak } from './streak';
import { BEACON, buildCity, HEIGHT, partOf } from './city';
import { CELL as FIGURE, figures, ORDER } from './figures';
import type { Worn } from './frames';
import type { PersonId } from './people';
import { Tail } from './tail';
import { type BuildingId, TOWN } from './town';
import { PAD, PARK, type Voyage } from './voyage';
import { SLEEPERS, Wake, type SleeperKind } from './wake';
import { CELL, KINDS, Wear } from './wear';

/** Where people stand on the pad, how tall they are, and which way they face. */
export const STAND: Record<PersonId, { x: number; s: number; tall: number; flip?: boolean }> = {
  ines: { x: -3.9, s: 0.4, tall: 2.5 }, brask: { x: 4.6, s: 4.6, tall: 2.7 }, seven: { x: 2.7, s: -3.6, tall: 2.3, flip: true }, odile: { x: -2.6, s: 7.6, tall: 2.6 }, hollis: { x: 1.6, s: 8.2, tall: 2.6 },
};
/** What the camera looks at while you are home. */
export type Focus = 'wide' | 'ship' | 'works' | PersonId;
type Shot = { eye: Vec3; to: Vec3; fov: number };
const ZERO: Vec3 = [0, 0, 0];
const PALE = 0xffffff;

/** How each demo sees the world: far enough back to show what matters in it. */
export const LOOKS: Record<string, { back: number; high: number; mood: Mood }> = {
  tail: { back: 27, high: 10.5, mood: { sky: 0xf08a7a, high: 0x5a4a92, sun: 0xffe0a8, near: 0xffb08c, rock: 0xc06a6a, dark: 0x55306a, floor: 0xd98a86, glint: 0xffe2b0 } },
  wear: { back: 14.5, high: 4.6, mood: { sky: 0xe8a050, high: 0x3f5a7a, sun: 0xfff0b8, near: 0xf6c27a, rock: 0xb0764a, dark: 0x4a3348, floor: 0xc99a66, glint: 0xffe6a8 } },
  core: { back: 12, high: 3.6, mood: { sky: 0xc0489a, high: 0x2a1c66, sun: 0xffd0a8, near: 0xf08aa0, rock: 0x7a4aa8, dark: 0x2a1c5c, floor: 0x6a3fa0, glint: 0xffd9a8 } },
  streak: { back: 12, high: 3.6, mood: { sky: 0xb04ab0, high: 0x231a5c, sun: 0xffb0d0, near: 0xe070b0, rock: 0x6a4ab0, dark: 0x241a5a, floor: 0x5a3aa8, glint: 0x6ff0ff } },
  wake: { back: 13, high: 4.2, mood: { sky: 0x6ab0a0, high: 0x27506e, sun: 0xfff2c0, near: 0xbfe0b8, rock: 0x6f9a86, dark: 0x2a4a5a, floor: 0x7fb09a, glint: 0xf4ffd0 } },
};

/** The lands of the new core, in the order of LANDS. */
const MOODS: Mood[] = [
  LOOKS.core!.mood,
  { sky: 0x4a8ad0, high: 0x16285c, sun: 0xeaf6ff, near: 0xa8d8f0, rock: 0x4a7ab8, dark: 0x1c2c62, floor: 0x5a8ec8, glint: 0xe0f8ff },
  { sky: 0x3aa08a, high: 0x123c50, sun: 0xfff6b0, near: 0xa0dca0, rock: 0x3a8a72, dark: 0x143c4a, floor: 0x4a9a70, glint: 0xf0ffb0 },
  { sky: 0xe09a48, high: 0x4a3a72, sun: 0xfff0b8, near: 0xf4c88a, rock: 0x8f8450, dark: 0x36344e, floor: 0xc0a060, glint: 0xfff0b8 },
  { sky: 0x9a8cb4, high: 0x4a5c94, sun: 0xfff0dc, near: 0xc79aa8, rock: 0x6c8090, dark: 0x0a1c26, floor: 0x1c5a68, glint: 0xffd0b8 },
  { sky: 0x4a4a86, high: 0x1c1c44, sun: 0xe4ecc0, near: 0x5e5a90, rock: 0x5a5468, dark: 0x0c0a18, floor: 0x24224a, glint: 0xc8c0ff },
];

const C = (): Carver => new Carver();
const BONE = { colour: 0xe2c6a4, rim: 0.14, rimColour: 0x2a1220 } as const, CRIMSON = { colour: 0x9c1f34, rim: 0.14, rimColour: 0xffa07a } as const;
/** Simple shapes, one draw call for each. */
export const SHAPES = {
  mite: () => C().crystal([[-1.3, 0, 0], [0.2, 1.5, 0.5], [1.6, 0, 0]], { colour: 0xd05a6a }),
  // The void worm lies along x: plates like black shell, with a fin on each.
  wormhead: () => C().crystal([[-1.2, 0.9, 0.9], [0, 1.25, 1.2], [1, 1.05, 1], [1.5, 0.7, 0.66]], { colour: 0x2a1624, sides: 8, rim: 0.08, rimColour: 0xffa07a })
    .pair((c, k) => c.blade([k * 0.7, 0.5, 1.1], [k * 0.36, 0.2, 3.1], [0, 1, 0], 0.5, 0.2, { colour: 0x5a2a34, rim: 0.06, rimColour: 0xffc09a }).blade([k * 0.7, -0.5, 1.1], [k * 0.36, -0.2, 2.9], [0, 1, 0], 0.5, 0.2, { colour: 0x5a2a34, rim: 0.06, rimColour: 0xffc09a }).blade([k * 0.8, 0.7, -0.4], [k * 2, 1.9, -1.8], [0, 0, 1], 0.6, 0.2, { colour: 0x3d1f28, rim: 0.06, rimColour: 0xe07a62 })),
  wormpart: () => C().crystal([[-0.95, 0.72, 0.72], [-0.5, 1.02, 1.02], [0.35, 0.96, 0.96], [0.8, 0.7, 0.7]], { colour: 0x2a1624, sides: 8, rim: 0.07, rimColour: 0xe07a62 })
    .blade([0, 0.8, 0], [0, 1.75, -0.8], [0, 0, 1], 0.7, 0.18, { colour: 0x6a3038, rim: 0.05, rimColour: 0xffa07a }),
  blade: () => C().crystal([[-1.3, 0, 0], [0.2, 1.5, 0.5], [1.6, 0, 0]], { colour: 0xd05a6a }),
  gunner: () => C().crystal([[-1.6, 0.8, 0.8], [0, 2.2, 1.9], [1, 1.6, 1.4]], { sides: 6, colour: 0x8a5a9a }).crystal([[0.8, 0.5, 0.5], [2.8, 0.38, 0.38]], { sides: 6, colour: 0x3a2a4a }).pair((c, k) => c.blade([k * 1.8, 0, -0.4], [k * 4, 1.4, -1.4], [0, 0, 1], 0.8, 0.2, { colour: 0x6a4a80 })),
  ram: () => C().crystal([[-2.2, 1.2, 1.2], [0, 2.3, 1.8], [3.8, 0, 0]], { sides: 5, colour: 0xe04a4a }).pair((c, k) => c.blade([k * 1.6, 0, 0], [k * 3.8, 0.4, 2.4], [0, 1, 0], 0.7, 0.2, { colour: 0xff8a6a })),
  jailer: () => {
    const c = C();
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      c.blade([Math.cos(a) * 2.5, -3, Math.sin(a) * 2.5], [Math.cos(a) * 0.9, 4.2, Math.sin(a) * 0.9], [Math.sin(a), 0, -Math.cos(a)], 0.4, 0.3, { colour: 0x6a6f9a });
    }
    return c.crystal([[-2.9, 0, 0], [0, 2.9, 0.5], [2.9, 0, 0]], { sides: 6, colour: 0x4a4a72, place: ([x, y, z]) => [x, y - 3, z] });
  },
  titan: () => C().crystal([[-6, 3, 3], [-1, 9, 10], [3, 6, 7], [5, 0, 2]], { sides: 7, colour: 0x7a3a6a, rim: 0.2 })
    .pair((c, k) => c.blade([k * 6, 5, -1], [k * 15, 17, -4], [0, 0, 1], 3, 1.2, { colour: 0xc0606a, rim: 0.15 }).blade([k * 6, -4, 0], [k * 13, -14, 3], [0, 0, 1], 2.4, 1, { colour: 0x9a4a6a, rim: 0.15 })),
  clawl: () => C().crystal([[-1, 1.3, 1.2, -10, 0], [3.6, 2.7, 2.3, -12.8, -4.6], [9, 0, 0, -11, -10]], { sides: 6, colour: 0xc0606a }),
  clawr: () => C().crystal([[-1, 1.3, 1.2, 10, 0], [3.6, 2.7, 2.3, 12.8, -4.6], [9, 0, 0, 11, -10]], { sides: 6, colour: 0xc0606a }),
  crown: () => C().blade([0, 8, 0], [0, 18, 0], [1, 0, 0], 3, 1.4, { colour: 0xffd0a0 }),
  // Ore, as it stands in the cliff: a clump of tall crystals leaning out into the light.
  seam: () => {
    const c = C();
    for (const [z, y, long, wide, lean] of [[0, 0, 5.2, 1.15, 0], [-2.4, -1.5, 3.6, 0.85, -0.5], [2.3, -1, 4, 0.9, 0.45], [-1.2, 2.2, 3.4, 0.75, 0.9], [1.5, 2, 2.9, 0.7, 0.8]] as const)
      c.crystal([[-1.6, wide * 0.7, wide * 0.7], [long * 0.62, wide, wide], [long, 0, 0]], { sides: 5, colour: 0x9fe8e0, rim: 0.07, rimColour: 0xffffff, place: ([a, b, d]) => [d, y + b + d * lean * 0.4, z + a + d * (z / 9)] });
    return c.crystal([[-3.6, 2, 2], [0, 4.4, 4], [3.6, 2, 2]], { sides: 6, colour: 0x5a2f3a, rim: 0, place: ([a, b, d]) => [a * 0.4 - 1.6, b, d] });
  },
  ore: () => C().crystal([[-1.1, 0, 0], [-0.35, 0.62, 0.62], [0.35, 0.5, 0.5], [1.15, 0, 0]], { sides: 5, colour: 0x9fe8e0, rim: 0.06, rimColour: 0xffffff }),
  // What a titan keeps where a heart would be: a caged lamp, as big as the ship.
  core: () => {
    const c = C();
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2, x = Math.cos(a), y = Math.sin(a);
      c.blade([x * 0.5, y * 0.5, -1.9], [x * 1.55, y * 1.55, 0.05], [-y, x, 0], 0.34, 0.18, { colour: 0x4a2c30, rim: 0.05, rimColour: 0xffd9a0 }).blade([x * 0.5, y * 0.5, 1.9], [x * 1.55, y * 1.55, -0.05], [-y, x, 0], 0.34, 0.18, { colour: 0x4a2c30, rim: 0.05, rimColour: 0xffd9a0 });
    }
    return c;
  },
  chunk: () => C().crystal([[-1, 0.5, 0.4], [-0.3, 1.05, 0.85], [0.6, 0.8, 0.95], [1.1, 0.3, 0.3]], { sides: 5, colour: 0xa8685c, rim: 0.05, rimColour: 0xffc0a0 }),
  mate: () => C().crystal([[-1.6, 0, 0], [-0.2, 0.42, 0.34], [1, 0.3, 0.26]], { colour: PALE, rim: 0.05 }).pair((c, k) => c.blade([k * 0.3, 0, 0.1], [k * 1.35, 0.12, 0.9], [0, 0, 1], 0.42, 0.1, { colour: 0xb8b0c8, rim: 0 })),
  cell: () => C().crystal([[-0.5, 0.42, 0.42], [-0.4, 0.5, 0.5], [0.4, 0.5, 0.5], [0.5, 0.42, 0.42]], { sides: 4, colour: PALE, rim: 0, place: ([x, y, z]) => [(x - y) * 1, (x + y) * 1, z] }),
  barrel: () => C().crystal([[-1.9, 0.26, 0.26], [-1.6, 0.3, 0.3], [0, 0.2, 0.2]], { sides: 6, colour: 0xd8d0e0, rim: 0.04 }),
  tower: () => C().crystal([[0, 3, 3], [9, 1.6, 1.6], [22, 0.7, 0.7]], { sides: 5, colour: PALE, rim: 0.12, place: ([x, y, z]) => [x, z, y] }),
  giant: () => C().crystal([[0, 4, 3], [12, 5.4, 3.6], [21, 6.5, 3.4], [24, 2, 2]], { sides: 6, colour: PALE, rim: 0.16, place: ([x, y, z]) => [x, z, y] }).crystal([[23, 1.6, 1.8], [26, 2.6, 2.8], [30, 1.4, 1.4]], { sides: 5, colour: PALE, rim: 0.16, place: ([x, y, z]) => [x, z, y] }),
  arm: () => C().crystal([[0, 1.6, 1.6], [12, 1.3, 1.3], [16, 2.6, 2.6], [20, 0, 0]], { sides: 5, colour: PALE, rim: 0.14, place: ([x, y, z]) => [z, x, y] }),
} as const;
type Shape = keyof typeof SHAPES;
/** A worm is built nose first, then laid along x, the way it leaps. */
const along = (k: string, g: THREE.BufferGeometry): THREE.BufferGeometry => (k.startsWith('worm') ? g.rotateY(Math.PI / 2) : g);
/** The old city's machines, for the painted look: black shells, a warm edge, and one red eye. Same size, same meaning. */
const DRONE = { colour: 0x2b1721, rim: 0.07, rimColour: 0xe07a62 } as const, FIN = { colour: 0x3d1f28, rim: 0.05, rimColour: 0xe07a62 } as const;
/** An arm and three talons, reaching for you. */
const claw = (k: number): Carver => C().crystal([[-1, 1.3, 1.2, k * 10, 0], [1.6, 1.9, 1.7, k * 12.4, -3], [3.6, 2.7, 2.3, k * 12.8, -4.6], [5, 1.4, 1.3, k * 12.6, -5]], { ...DRONE, sides: 6, rim: 0.16 })
  .crystal([[1.4, 2.1, 1, k * 12.9, -1.6], [3.6, 2.6, 1, k * 13.2, -2.8]], { ...CRIMSON, sides: 5 })
  .blade([k * 11, -5, 4], [k * 8.6, -9.6, 9], [1, 0, 0], 0.9, 0.7, BONE).blade([k * 12.8, -5.6, 4.4], [k * 11.6, -11, 9.6], [1, 0, 0], 0.9, 0.7, BONE).blade([k * 14.6, -4.8, 4], [k * 15, -10, 9], [1, 0, 0], 0.9, 0.7, BONE);
export const MACHINES: Partial<Record<Shape, () => Carver>> = {
  mite: () => C().crystal([[-1, 0.3, 0.3], [-0.3, 0.95, 0.85], [0.5, 0.75, 0.65], [0.85, 0.35, 0.3]], { ...DRONE, sides: 6 })
    .pair((c, k) => c.blade([k * 0.7, 0.1, 0], [k * 2.1, 0.7, -0.7], [0, 0, 1], 0.42, 0.14, FIN).blade([k * 0.6, -0.3, 0], [k * 1.4, -1.1, -0.2], [0, 0, 1], 0.3, 0.12, FIN)),
  gunner: () => C().crystal([[-1.7, 0.7, 0.7], [-0.6, 2, 1.8], [0.7, 1.8, 1.6], [1.3, 0.9, 0.8]], { ...DRONE, sides: 7 }).crystal([[0.9, 0.42, 0.42, 0, -1.2], [2.9, 0.26, 0.26, 0, -1.2]], { ...DRONE, sides: 5 })
    .pair((c, k) => c.blade([k * 1.5, 0.3, -0.3], [k * 4.7, 0.9, -1.6], [0, 0, 1], 1, 0.26, FIN).blade([k * 1.2, 1.1, -0.4], [k * 2.7, 2.7, -1.2], [0, 0, 1], 0.6, 0.2, FIN).blade([k * 1.1, -1, -0.3], [k * 2.4, -2.6, -0.6], [0, 0, 1], 0.55, 0.2, FIN)),
  ram: () => C().crystal([[-2.3, 0.8, 0.7], [-0.4, 2, 1.2], [1.6, 1.1, 0.8], [4, 0, 0]], { ...DRONE, sides: 6 })
    .pair((c, k) => c.blade([k * 1, 0, -0.6], [k * 4.1, 0.5, 1.9], [0, 0, 1], 1, 0.24, FIN).blade([k * 0.8, 0.6, -1], [k * 1.8, 2.5, -2.2], [0, 0, 1], 0.7, 0.2, FIN)),
  // A horned mask with one eye. Its claws and crown are separate, so they can break off.
  titan: () => {
    const c = C().crystal([[-7, 2, 2], [-3, 7.4, 7], [1.4, 6.6, 6.2], [3.8, 4.2, 4]], { ...DRONE, sides: 8, rim: 0.2 });
    // A ring of black blades turns behind it.
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2 + 0.22, x = Math.cos(a), y = Math.sin(a), far = i % 2 ? 12.4 : 15;
      c.blade([x * 8, y * 8, -4], [x * far, y * far, -5.5], [-y, x, 0], 1.7, 0.5, { ...FIN, rim: 0.12 });
    }
    return c.pair((d, k) => d
      // Brow, cheek plate and fangs: the face you can read from far away.
      .blade([k * 0.4, 1.7, 5.4], [k * 7.6, 6.6, 3], [0, 1, 0.2], 1.5, 0.7, BONE)
      .blade([k * 5.6, 1.2, 3.4], [k * 3, -7.6, 4], [1, 0, 0], 2.2, 0.8, CRIMSON)
      .blade([k * 1.2, -3.2, 4.8], [k * 1.7, -7.6, 5.6], [1, 0, 0], 0.7, 0.45, BONE)
      .blade([k * 3.1, -3, 4.4], [k * 3.5, -6.2, 5.2], [1, 0, 0], 0.6, 0.4, BONE)
      // Shoulders.
      .crystal([[-3.4, 1.4, 1.2, k * 8.6, 3.2], [-0.4, 3, 2.6, k * 9, 3.4], [2, 1.6, 1.4, k * 9, 3.2]], { ...CRIMSON, sides: 6, rim: 0.16 }));
  },
  clawl: () => claw(-1),
  clawr: () => claw(1),
  crown: () => C().crystal([[-1.4, 1.5, 1.6, 0, 7.6], [0.8, 1.9, 2.1, 0, 7.8], [2.4, 0.9, 1, 0, 7.4]], { ...CRIMSON, sides: 6, rim: 0.14 }).blade([0, 8.6, 1], [0, 15.4, -0.5], [0, 0, 1], 1.4, 0.7, BONE)
    .pair((c, k) => c.blade([k * 1.6, 8, 0.6], [k * 8.4, 12.4, 0.4], [0, 1, 0], 1.6, 1, BONE).blade([k * 7.6, 11.4, 0.4], [k * 9.8, 19, 1.6], [1, 0, 0], 1.3, 0.8, BONE)),
};
const MANY: Record<Shape, number> = { wormhead: 4, wormpart: 80, blade: 40, mite: 130, gunner: 70, ram: 70, jailer: 6, titan: 4, clawl: 4, clawr: 4, crown: 4, seam: 6, ore: 44, core: 4, chunk: 60, mate: 40, cell: 90, barrel: 60, tower: 40, giant: 24, arm: 24 };

/** The world in plain shapes. Never changes the rules. */
export class View {
  readonly camera = new THREE.PerspectiveCamera(76, 1, 0.5, 1100);
  readonly route: Route;
  readonly sparks: Sparks;
  private readonly scene = new THREE.Scene();
  private readonly ship: Ship;
  private readonly trails: readonly [Trail, Trail];
  private readonly quality = new Quality();
  private readonly parts: Record<Shape, Parts>;
  private readonly portals: Portals | null;
  private readonly lamp: Parts;
  private readonly hoop: Parts;
  private readonly water: THREE.Mesh;
  private readonly look: (typeof LOOKS)[string];
  private readonly pose = newPose();
  private readonly pose2 = newPose();
  private past: { x: number; y: number; s: number; roll: number }[] = [];
  private cam = { x: 0, y: 18, roll: 0, back: 0 };
  private lean = { x: 0, y: 0 };
  private bank = 0;
  private hurt = 0;
  private readonly still = matchMedia('(prefers-reduced-motion: reduce)');
  /** Red at the edges: steady on your last shield, and with every drum. */
  private danger = 0;
  private time = 0;
  private chill = 0;
  private size = { w: 1, h: 1 };
  /** Where you are between two runs, if anywhere. */
  voyage: Voyage | null = null;
  focus: Focus = 'wide';
  /** The plot you look at with Brask. */
  site: BuildingId = 'storm';
  /** Who has come to live here, and who has something new to say. */
  here: readonly PersonId[] = [];
  /** What only one world shows. Each is made the first time you go there. */
  private readonly realms = new Map<number, RealmView | null>();
  private realm: RealmView | null = null;
  private readonly shot: Shot = { eye: [0, 12, -17], to: [0, 20, 150], fov: 54 };
  private city: THREE.Mesh | null = null;
  private stands = '';
  private crowd: THREE.InstancedMesh | null = null;
  private rise: { high: number; to: number } | null = null;
  private hour = 0.62;

  constructor(private readonly renderer: THREE.WebGPURenderer, private readonly post: Post, name: string, private readonly painted = false, private readonly drawn = false) {
    this.look = LOOKS[name]!;
    this.ship = new Ship(drawn);
    this.trails = [new Trail(drawn), new Trail(drawn)];
    this.route = new Route(this.scene, this.look.mood, this.look.back, painted, drawn);
    this.portals = this.route.rock && new Portals(this.scene, this.route.rock, drawn);
    const shell = shellMaterial(drawn), glow = lightMaterial();
    glow.userData.pen = 'glow';
    this.parts = Object.fromEntries((Object.keys(SHAPES) as Shape[]).map((k) => [k, new Parts(this.scene, MANY[k], along(k, ((painted && MACHINES[k]) || SHAPES[k])().geometry()), shell)])) as Record<Shape, Parts>;
    this.lamp = new Parts(this.scene, 420, C().crystal([[-1, 0, 0], [0, 1, 1], [1, 0, 0]], { sides: 6, colour: PALE, rim: 0, glow: true }).geometry(), glow);
    this.hoop = new Parts(this.scene, 60, hoop(), glow);
    this.sparks = new Sparks(this.scene, this.route);
    this.water = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshLambertNodeMaterial({ color: 0x5ad0e8, emissive: 0x1a5a78, flatShading: true, transparent: true, opacity: 0.82 }));
    this.water.geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(40 * 6 * 6 * 3), 3).setUsage(THREE.DynamicDrawUsage));
    this.water.geometry.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(40 * 6 * 6 * 3).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
    this.water.frustumCulled = false;
    this.scene.add(this.water, this.ship.group, ...this.trails.map((t) => t.group));
    if (drawn) ink(this.scene);
  }

  resize(w: number, h: number): void {
    this.size = { w, h };
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2) * this.quality.scale);
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }
  private leg = 0;
  reset(g: Flight): void {
    if (g instanceof Core) {
      this.ship.wear(g.worn);
      if (this.painted) this.route.dress((this.drawn ? DRAWN : PALETTES)[g.land]!);
      else this.route.paint(MOODS[g.land]!);
    }
    this.route.build(g);
    if (this.painted && g instanceof Core) this.enter(g);
    if (this.drawn) ink(this.scene);
    if (g instanceof Core && g.verge(0) > 0) this.settle(g.town);
    this.leg = g.leg;
    this.sparks.reset();
    this.past = [];
    this.rubble = [];
    this.cam = { x: 0, y: g.y, roll: 0, back: 0 };
    this.lean = { x: 0, y: 0 };
    this.bank = this.hurt = 0;
  }

  private enter(g: Core): void {
    const land = g.realm ? g.land : -1;
    if (land >= 0 && !this.realms.has(land)) this.realms.set(land, realmView(land, { scene: this.scene, route: this.route, sparks: this.sparks, post: this.post, camera: this.camera, drawn: this.drawn }));
    this.realm = this.realms.get(land) ?? null;
    for (const v of this.realms.values()) v?.show(v === this.realm);
    this.realm?.reset(g);
  }
  /** Lio's paint. 0 is the flame it always had. */
  set flame(c: number) { this.trails.forEach((t) => t.colour(c)); }
  /** Puts pieces on the ship as it stands, to keep or only to see. */
  wear(w: Worn): void { this.ship.wear(w); }
  /** Builds the city as it is now. A new building rises out of the ground. */
  settle(built: readonly BuildingId[], fresh?: BuildingId): void {
    const { painter } = this.route, now = built.join();
    if (!painter || (now === this.stands && this.city)) return;
    this.stands = now;
    const made = buildCity(built, (s, x, y) => this.route.spot(s, x, y));
    if (this.city) {
      this.city.geometry.dispose();
      this.city.geometry = made;
    } else {
      this.city = new THREE.Mesh(made, painter.cityLook());
      this.city.frustumCulled = false;
      this.scene.add(this.city);
      if (this.drawn) ink(this.city);
    }
    if (!fresh) return;
    painter.rising.part.value = partOf(fresh);
    this.rise = { high: -6, to: HEIGHT[fresh] + 12 };
  }
  /** People always turn to you. */
  private people(on: boolean): void {
    const { painter } = this.route;
    if (!painter) return;
    if (!this.crowd) {
      const card = new THREE.PlaneGeometry(FIGURE.w / FIGURE.h, 1).translate(0, 0.5 - 24 / FIGURE.h, 0);
      card.setAttribute('own', new THREE.InstancedBufferAttribute(new Float32Array(ORDER.length * 4), 4));
      this.crowd = new THREE.InstancedMesh(card, painter.personLook(figures()), ORDER.length);
      this.crowd.frustumCulled = false;
      this.scene.add(this.crowd);
      if (this.drawn) ink(this.crowd);
    }
    this.crowd.visible = on && this.here.length > 0;
    if (!this.crowd.visible) return;
    const own = this.crowd.geometry.getAttribute('own') as THREE.InstancedBufferAttribute, m = new THREE.Matrix4(), turn = new THREE.Matrix4();
    this.crowd.count = this.here.length;
    // Far ones first, as they are see-through at the edges.
    [...this.here].sort((a, b) => STAND[b].s - STAND[a].s).forEach((id, i) => {
      const { x, s, tall, flip } = STAND[id], at = this.route.spot(s, x, PAD.y + 0.05), sway = Math.sin(this.time * 0.8 + s) * 0.006;
      m.makeRotationY(Math.atan2(this.camera.position.x - at[0], this.camera.position.z - at[2])).multiply(turn.makeRotationZ(sway)).scale(new THREE.Vector3(tall, tall, tall)).setPosition(...at);
      this.crowd!.setMatrixAt(i, m);
      const cell = ORDER.indexOf(id);
      own.setXYZW(i, (cell + (flip ? 1 : 0)) / ORDER.length, (flip ? -1 : 1) / ORDER.length, 0, 0);
    });
    own.needsUpdate = this.crowd.instanceMatrix.needsUpdate = true;
  }
  /** Where a person's head is on the glass. */
  face(id: PersonId): { x: number; y: number; away: number } | null {
    const { x, s, tall } = STAND[id];
    return this.glass(s, x, PAD.y + tall + 0.25);
  }
  /** Where the camera wants to be while you are home. Sideways, up, and along the route. */
  private view(): Shot {
    const t = this.time, drift = this.still.matches ? 0 : 1, sx = Math.sin(t * 0.21) * 0.35 * drift, sy = Math.sin(t * 0.17 + 1) * 0.16 * drift;
    if (this.focus === 'wide') return { eye: [-3.4 + sx, PAD.y + 6.6 + sy, -18.2], to: [1.1 + sx * 0.4, PAD.y + 5.2, 12], fov: 56 };
    if (this.focus === 'works') {
      const [s, x] = BEACON[this.site], y = HEIGHT[this.site];
      return { eye: [-x * 0.12 + sx * 3, PAD.y + 23 + sy * 3, Math.min(20, s - 190)], to: [x * 0.72, y * 0.34, s], fov: 58 };
    }
    if (this.focus === 'ship') {
      const a = -0.55 + Math.sin(t * 0.13) * 0.5 * drift;
      return { eye: [Math.sin(a) * 8.4, PAD.y + 4.2, -Math.cos(a) * 8.4], to: [0, PAD.y - 1.15 - clamp(this.camera.aspect - 0.47, 0, 0.12) * 9, 0], fov: 46 };
    }
    const { x, s, tall } = STAND[this.focus], side = x > 0 ? -1 : 1;
    // A little to one side, so the city stands behind them, and low enough that their words fit under.
    return { eye: [x + side * 0.9 + sx * 0.4, PAD.y + tall * 0.7 + sy * 0.3, s - 4.6], to: [x + side * 0.05, PAD.y + tall * 0.5, s], fov: 50 };
  }

  draw(g: Flight, dt: number, moving: boolean): void {
    // New stones in the rules must be new stones on screen, or they are invisible walls.
    if (g.leg !== this.leg) this.reset(g);
    if (this.quality.frame(moving ? dt * 1000 : 0)) this.resize(this.size.w, this.size.h), this.route.thin(this.quality.scale < 0.8);
    this.time += dt;
    if (g.effects.some((e) => e.kind === 'hurt')) this.hurt = 1;
    this.hurt = Math.max(0, this.hurt - dt * 1.7);
    const { cam, camera, look } = this;
    if (dt > 0) {
      cam.x = lerp(cam.x, g.x, approach(dt, 0.07));
      cam.y = lerp(cam.y, g.y, approach(dt, 0.08));
      this.lean.x = lerp(this.lean.x, g.vx, approach(dt, 0.045));
      this.lean.y = lerp(this.lean.y, g.vy, approach(dt, 0.045));
      this.bank = lerp(this.bank, clamp(-this.lean.x * 0.016, -1.1, 1.1), approach(dt, 0.03));
      cam.roll = lerp(cam.roll, clamp(this.lean.x * -0.003, -0.2, 0.2), approach(dt, 0.1));
      cam.back = lerp(cam.back, g.boost > 0 ? 3 : 0, approach(dt, 0.12));
    }
    const wide = g instanceof Wear ? Math.max(0, g.width - 5) * 0.5 : 0, back = look.back + wide + cam.back, soft = (v: number, most: number): number => most * Math.tanh(v / most);
    const roof = g.roof(g.s - back) - 1.5, side = g.half(g.s - back) - 1.5, shake = Math.min(2.6, this.sparks.shake ** 2 * 0.8) * (this.still.matches ? 0.2 : 1);
    const eye = this.route.spot(g.s - back, clamp(g.x + soft(cam.x - g.x, 3.4), -side, side), Math.min(roof, g.y + look.high + wide * 0.4 + soft(cam.y - g.y, 2.6)));
    camera.position.set(eye[0] + Math.sin(this.time * 71) * shake, eye[1] + Math.sin(this.time * 83) * shake, eye[2]);
    const to = this.route.spot(g.s + 42, g.x * 0.86, g.y * 0.92 + 1.4);
    camera.lookAt(...to);
    camera.rotateZ(cam.roll + Math.sin(this.time * 59) * shake * 0.016);
    camera.fov = 76 + (g.boost > 0 ? 8 : 0) + Math.min(20, (g.speed - 68) * 0.2);
    const { voyage } = this, chase = voyage?.chase ?? 1;
    if (voyage && g instanceof Core) {
      const want = this.view(), k = dt > 0 ? approach(dt, 0.26) : voyage.t === 0 ? 1 : 0, { shot } = this, near = (a: Vec3, b: Vec3, n: number): Vec3 => a.map((v, i) => v + (b[i]! - v) * n) as Vec3;
      shot.eye = near(shot.eye, want.eye, k);
      shot.to = near(shot.to, want.to, k);
      shot.fov = lerp(shot.fov, want.fov, k);
      if (chase < 1) {
        const from = this.route.spot(shot.eye[2], shot.eye[0], shot.eye[1]), look = this.route.spot(shot.to[2], shot.to[0], shot.to[1]), now = camera.position.toArray() as Vec3;
        camera.position.set(...near(from, now, chase));
        camera.lookAt(...near(look, to, chase));
        camera.rotateZ(cam.roll * chase);
        camera.fov = lerp(shot.fov, camera.fov, chase);
      }
    }
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();

    this.route.update(g, camera.position);
    if (g instanceof Core) {
      // Evening at home. Flying out brings the morning, and from then on the sun is the clock.
      const { stage } = voyage ?? { stage: 'run' as const }, to = stage === 'city' ? 0.62 : stage === 'land' ? Math.max(0.62, this.hour) : g.day;
      this.hour = lerp(this.hour, to, dt > 0 ? approach(dt, stage === 'run' ? 0.5 : 0.75) : 0);
      this.route.day(Math.abs(this.hour - to) < 0.002 ? to : this.hour);
      if (this.city) this.city.visible = g.verge(0) > 0 && g.s < 640;
      this.people(!!voyage && g.verge(0) > 0 && g.s > -200 && g.s < 30);
      const { painter } = this.route;
      if (this.rise && painter) {
        this.rise.high += (this.rise.to + 8 - this.rise.high) * approach(dt, 0.85) + dt * 3;
        painter.rising.high.value = this.rise.high;
        if (this.rise.high >= this.rise.to) {
          this.rise = null;
          painter.rising.part.value = -1;
        }
      }
      if (voyage && dt > 0) this.fumes(g, voyage);
    }
    if (g instanceof Core) this.realm?.update(g, dt, this.time);
    if (g instanceof Core) this.portals?.update(g, this.route, this.time);
    this.placeShip(g, dt);
    this.fall(g, dt);
    this.actors(g);
    this.flood(g);
    this.sparks.update(g, dt, (fire, at) => this.glows(g, fire, at));
    const { mood } = this.post;
    mood.flash = this.sparks.flash * 0.4;
    // One black and white frame when it matters, held for a blink.
    mood.ink = this.still.matches ? 0 : this.sparks.ink > 0 ? 1 : 0;
    mood.hurt = this.hurt;
    mood.rush = g.boost > 0 ? 0.8 : g instanceof Core && g.rush > 0 ? 0.45 : g.rolling > 0 ? 0.5 : 0;
    // Nothing behind a hand of cards but the world.
    mood.lines = moving ? clamp((g.speed - 66) / 60, 0, 0.4) + g.skim * 0.3 : 0;
    this.chill = lerp(this.chill, g instanceof Core && g.slow > 0.35 ? 1 : 0, approach(dt, 0.14));
    mood.still = this.chill;
    let edge = 0;
    if (g instanceof Core && g.phase !== 'lost') {
      // Like a heartbeat: two beats and a rest.
      const beat = (this.time * 1.15) % 1, thump = Math.exp(-beat * 9) + 0.7 * Math.exp(-Math.abs(beat - 0.22) * 12);
      if (g.last) edge = 0.95 + 0.85 * Math.min(1, thump);
      if (g.effects.some((e) => e.kind === 'drum' || (e.kind === 'titan' && g.boss))) this.danger = 1.7;
      // One engine is hurt, and trails thin smoke well behind you.
      if (g.last && dt > 0 && Math.random() < dt * 20) this.sparks.bit(CARD.smoke, g.x + ENGINE.x, g.y + 0.1, g.s - 4, 0.45, 0.3, 1.5, [0.2, 0.13, 0.17], g.speed * 0.8, 0, 6);
    }
    this.danger = Math.max(0, this.danger - dt * 3.6);
    mood.danger = Math.max(edge, this.danger);
    mood.cloud = voyage?.cloud ?? 0;
    if (chase < 1) for (const k of ['lines', 'danger', 'rush'] as const) mood[k] *= chase;
    this.post.drawn = this.drawn;
    this.post.render(this.scene, camera);
  }
  /** Dust off the stone as you come and go, and smoke when you come back hurt. */
  private fumes(g: Core, v: Voyage): void {
    const any = Math.random, soot = [0.2, 0.13, 0.17] as const;
    if (v.wash > 0.05) for (let i = 0; i < 2; i++) {
      const a = any() * Math.PI * 2, r = 2 + any() * 3;
      this.sparks.bit(CARD.mist, Math.cos(a) * r, PAD.y + 0.3, Math.sin(a) * r, 0.8, 0.6, 2.3 * v.wash, [1, 0.86, 0.78], Math.sin(a) * 15, Math.cos(a) * 15, 1.5);
    }
    if (v.hurt && (v.stage === 'fall' || (v.stage === 'land' && any() < 0.7))) this.sparks.bit(CARD.smoke, g.x + (any() - 0.5), g.y + 0.3, g.s - 1.5, 0.9, 0.6, v.stage === 'fall' ? 3.4 : 2.2, soot, g.speed * 0.4, (any() - 0.5) * 5, 5);
    if (v.stage === 'fall') this.sparks.bit(CARD.fire, g.x + (any() - 0.5), g.y, g.s - 0.5, 0.35, 1.6, 0.5, [1, 1, 1], g.speed * 0.8, 0, 3);
    // The engine ticks as it cools.
    else if (v.stage === 'city' && v.hurt && any() < 0.05) this.sparks.bit(CARD.smoke, ENGINE.x, PARK.y + 0.2, -1, 2.2, 0.4, 1.6, soot, 0, 0.4, 1.5);
  }

  private placeShip(g: Flight, dt: number): void {
    const { group } = this.ship, h = Flight.heading(g.s), at = this.route.spot(g.s, g.x, g.y);
    const spin = g.rolling > 0 ? (1 - g.rolling / 0.26) * Math.PI * 2 * -g.rollWay.x : 0, turn = g.looping > 0 ? (1 - g.looping / g.loopTime) * Math.PI * 2 * g.loopWay : 0;
    group.position.set(...at);
    // A loop is a real circle, so you leave your line and come back to it. In the core it is only a quick flip.
    group.position.y += (1 - Math.cos(turn)) * (g instanceof Core ? 0.7 : 5) * g.loopWay;
    group.rotation.set(clamp(this.lean.y * 0.0105, -0.45, 0.45) + turn, -h - clamp(this.lean.x * 0.005, -0.35, 0.35) - (this.voyage?.yaw ?? 0), this.bank + spin + (this.voyage?.roll ?? 0), 'YXZ');
    group.visible = g.phase !== 'lost' || this.voyage?.stage === 'fall';
    this.ship.setState(g.safe > 0 && g.rolling <= 0 && g.looping <= 0 && g.boost <= 0 && Math.sin(this.time * 38) > 0, 0);
    if (dt > 0) this.past.unshift({ x: g.x, y: group.position.y, s: g.s, roll: this.bank + spin });
    if (this.past.length > 34) this.past.pop();
    const p = this.past;
    this.trails.forEach((t, k) => {
      // The tail needs that space on the glass.
      t.group.visible = p.length > 2 && group.visible && !(g instanceof Tail) && g.speed > 24 && this.voyage?.stage !== 'fall';
      if (!t.group.visible) return;
      const points: TrailPoint[] = Array.from({ length: Trail.points }, (_, i) => {
        const o = p[Math.min(p.length - 1, Math.round((i / (Trail.points - 1)) * 20))]!, cr = Math.cos(o.roll), sr = Math.sin(o.roll), out = (k ? 1 : -1) * ENGINE.x, s = g.s - (g.s - o.s) * 0.5 - ENGINE.z, a = Flight.heading(s);
        // Diving leaves the flame above you, right in front of your eyes. So it may sink as it likes, but hardly rise.
        const up = o.y - p[0]!.y, y = p[0]!.y + (up > 0 ? 0.45 * Math.tanh(up / 2) : up);
        return { centre: this.route.spot(s, g.x + (o.x - g.x) * 0.55 + out * cr, y + out * sr), right: [cr * Math.cos(a) * 0.62, sr * 0.62, cr * Math.sin(a) * 0.62] as Vec3 };
      });
      t.update(points, ZERO);
    });
  }

  /** Broken stone, falling. It can't hurt you: it only shows that something gave way. */
  private rubble: { x: number; y: number; s: number; vx: number; vy: number; vs: number; size: number; spin: number }[] = [];
  private fall(g: Flight, dt: number): void {
    const any = Math.random, many = (n: number, e: { x: number; y: number; d: number }, wide: number, push: number): void => {
      for (let i = 0; i < n && this.rubble.length < 60; i++) this.rubble.push({ x: e.x + (any() - 0.5) * wide, y: e.y + (any() - 0.5) * wide * 0.7, s: g.s + e.d, vx: (any() - 0.5) * 34, vy: any() * 16, vs: push * (0.3 + any()), size: 0.5 + any() ** 2 * 2.1, spin: any() * 9 });
    };
    for (const e of g.effects) if (e.kind === 'crumble') many(10, e, 11, 60);
    else if (e.kind === 'rubble') many(2, e, 26, 0);
    else if (e.kind === 'slam' && e.size > 6) many(9, e, 24, 0);
    for (const c of this.rubble) {
      c.vy -= 46 * dt;
      c.x += c.vx * dt;
      c.y += c.vy * dt;
      c.s += c.vs * dt;
    }
    this.rubble = this.rubble.filter((c) => c.y > -24 && c.s > g.s - 14);
  }

  /** Everything solid that moves. */
  private actors(g: Flight): void {
    const { parts, lamp, hoop: ring, route, pose, pose2, time } = this, all = [...Object.values(parts), lamp, ring];
    for (const p of all) p.begin();
    const put = (shape: Shape | 'lamp' | 'hoop', from: Pose, x: number, y: number, z: number, size: number, colour = PALE, extra = 0, roll = 0, pitch = 0, yaw = 0, long = 1): void =>
      (shape === 'lamp' ? lamp : shape === 'hoop' ? ring : parts[shape]).add(joint(pose2, from, x, y, z, roll, pitch, yaw), ZERO, size, size, size * long, colour, shape === 'lamp' ? 1 : extra);
    // Hand over hand, while it climbs.
    const up = g instanceof Core && g.coming > 0;
    for (const e of g.foes) {
      // A world's own boss is drawn by that world.
      if (g instanceof Core && e.kind === 'titan' && e.holds) continue;
      route.pose(pose, g.s + e.d, e.x, e.y);
      const ice = e.frozen > 0, tint = ice ? 0x9fe8ff : e.burn > 0 ? 0xffb090 : PALE, extra = e.flash > 0 ? e.flash * (e.kind === 'titan' ? 0.16 : 1) : -clamp((e.d - 90) / 160, 0, 0.75), lean = clamp(-e.vx * 0.02, -0.7, 0.7);
      if (e.kind === 'titan') for (const l of ['clawl', 'clawr', 'crown'] as const) put(l, pose, 0, 0, 0, 1, tint, extra, lean + (l === 'crown' ? 0 : Math.sin(time * (up ? 6 : 2.1) + (l === 'clawl' ? 0 : up ? Math.PI : 2)) * (up ? 0.3 : 0.07)));
      put(e.kind, pose, 0, 0, 0, e.kind === 'jailer' && g instanceof Core ? 1.6 : 1, tint, extra, e.kind === 'jailer' ? 0 : lean, 0, e.kind === 'jailer' ? time * 0.7 : 0);
      if (e.kind === 'jailer' && g instanceof Core) {
        // Whoever is inside glows warm, so you see from afar that this one is not an enemy.
        put('mate', pose, 0, 0, 0, 1.4, PALE, 0.35, 0, 0, time);
        put('lamp', pose, 0, 0, 0, 4.6 + 0.4 * Math.sin(time * 3), 0xffcf70);
      } else if (e.kind === 'jailer') put('mate', pose, 0, 0, 0, 1.5, TRAITS[e.holds as 'fire']?.colour ?? PALE, 0.2, 0, 0, time);
      else put('lamp', pose, 0, e.kind === 'titan' ? -0.6 : 0.3, e.kind === 'titan' ? 4.4 : e.kind === 'mite' ? 0.9 : e.r * (e.kind === 'ram' ? 0.8 : 0.62), (e.kind === 'titan' ? 1.7 : 0.55) * (this.painted ? 1.35 : 1), e.mode === 'aim' ? 0xffffff : ice ? 0xbff4ff : 0xff3a50, 0);
      const k = g instanceof Wear ? KINDS[e.holds] : undefined;
      if (k) for (const [x, y] of k.cells) put('cell', pose, (x - 0.5) * 1.5, y * 1.5 + 2.6, 0.6, 1.45, k.colour, 0.12);
      // Wounded things show it: a small bar would be one more thing to read.
      if (e.hp < e.max * 0.5 && e.kind !== 'mite') this.sparks.bit(CARD.smoke, e.x, e.y + 1, g.s + e.d, 0.4, 0.8, 2.6, [0.25, 0.18, 0.28], g.speed * 0.8);
    }
    // Once a shot is past you it's over. Drawn on, it would flare across the camera.
    for (const b of g.bullets) if (b.d > -3) put('lamp', route.pose(pose, g.s + b.d, b.x, b.y), 0, 0, 0, 0.62, 0xff3048);

    if (g instanceof Tail) {
      for (const [i, m] of g.mates.entries()) put('mate', route.pose(pose, g.s + m.d, m.x, m.y), 0, 0, 0, 1.15, TRAITS[m.trait].colour, m.reload > 0.4 ? 0 : 0.1, g.ring ? time * 12 + i : clamp((g.x - m.x) * -0.08, -0.9, 0.9));
      for (const l of g.loose) {
        put('mate', route.pose(pose, g.s + l.d, l.x, l.y), 0, 0, 0, 1.6, TRAITS[l.trait].colour, 0.2, time * 3, time * 2);
        put('hoop', pose, 0, 0, 0, 3.4 + Math.sin(time * 9) * 0.4, l.left < 2 ? 0xff5a5a : PALE);
      }
      if (g.ring) put('hoop', route.pose(pose, g.s + g.ring.d, g.ring.x, g.ring.y), 0, 0, 0, g.ring.r, 0xffe6b0);
    } else if (g instanceof Wear) {
      const roll = this.bank * 0.55;
      route.pose(pose, g.s, g.x, g.y);
      for (const p of g.parts) {
        const k = KINDS[p.kind]!, pop = 1 + Math.max(0, 0.25 - p.age) * 3, power = Object.keys(p.traits)[0] as keyof typeof TRAITS | undefined;
        const c = Math.cos(roll), n = Math.sin(roll);
        for (const [i, [x, y]] of p.cells.entries()) {
          const px = (x * c - y * n) * CELL, py = (x * n + y * c) * CELL;
          put('cell', pose, px, py, 0.2, CELL * 0.94 * pop, k.colour, Math.max(0, 0.5 - p.age), roll);
          if (k.gun && (i === 0 || p.kind === 'rockets')) put('barrel', pose, px, py, -0.5, p.kind === 'cannon' ? 1.9 : 1.1, power ? TRAITS[power].colour : PALE, p.reload > k.gun.every * 0.8 ? 0.6 : 0, roll);
          if (power && i === 0) put('lamp', pose, px, py + 0.1, 0.85, 0.3, TRAITS[power].colour);
        }
      }
      for (const a of g.adrift) {
        route.pose(pose, g.s + a.d, a.x, a.y);
        const k = KINDS[a.kind]!, c = Math.cos(a.spin * 0.4), n = Math.sin(a.spin * 0.4);
        for (const [x, y] of k.cells) put('cell', pose, (x * c - y * n) * CELL, (x * n + y * c) * CELL, 0, CELL * 0.95, k.colour, 0.15, a.spin * 0.4);
        put('hoop', pose, 0, 0, 0, 3.4 + Math.sin(time * 8) * 0.3, k.colour);
      }
    } else if (g instanceof Wake) this.sleepers(g, put);
    else if (g instanceof Core) {
      for (const c of this.rubble) put('chunk', route.pose(pose, c.s, c.x, c.y), 0, 0, 0, c.size, PALE, -clamp((c.s - g.s - 90) / 200, 0, 0.7), time * 3 + c.spin, time * 4 + c.spin);
      this.kit(g, put);
      this.worms(g, put);
      this.home(g, put);
    }
    for (const p of all) p.end();
  }

  /** Where a place on the route lands on the glass, in pixels. Null if it is behind you. */
  glass(s: number, x: number, y: number): { x: number; y: number; away: number } | null {
    const v = new THREE.Vector3(...this.route.spot(s, x, y)), away = v.distanceTo(this.camera.position);
    v.project(this.camera);
    return v.z > 1 ? null : { x: (v.x * 0.5 + 0.5) * this.size.w, y: (0.5 - v.y * 0.5) * this.size.h, away };
  }

  /** Worms leap from the cloud and dive back in. Their light runs along them, and turns red if you are on their line. */
  private worms(g: Core, put: (shape: Shape | 'lamp' | 'hoop', from: Pose, x: number, y: number, z: number, size: number, colour?: number, extra?: number, roll?: number, pitch?: number, yaw?: number, long?: number) => void): void {
    const { pose, route, time } = this, warned = g.ahead?.id;
    for (const b of g.blocks) {
      const s = (b.s0 + b.s1) / 2, d = s - g.s;
      if (!b.worm || b.cleared || d < -14 || d > 330) continue;
      const hot = warned === b.id;
      for (let i = 0; i < WORM.parts; i++) {
        const o = wormAt(b.worm, d, i);
        if (o.p < 0 || o.p > 1) continue;
        route.pose(pose, s, o.x, o.y);
        const beat = 0.6 + 0.4 * Math.sin(time * 9 - i * 0.7);
        put(i ? 'wormpart' : 'wormhead', pose, 0, 0, 0, o.r, hot ? 0xff7a7a : PALE, hot ? 0.35 : 0, o.turn);
        put('lamp', pose, 0, 0, o.r * 0.95, (i ? 0.32 : 0.7) * o.r * beat, hot ? 0xff2a40 : 0xffa860, 0);
      }
      // Cloud bursts where it comes out and where it goes in.
      for (const k of [0, 1]) {
        const head = b.worm.lead - d / WORM.run, tail = head - WORM.parts * WORM.step;
        if (head > k - 0.03 && tail < k + 0.03 && Math.random() < 0.7) this.sparks.bit(CARD.smoke, (k ? 1 : -1) * b.worm.dir * b.worm.wide + (Math.random() - 0.5) * 9, WORM.from + 4, s, 0.9, 5, 15, [0.62, 0.46, 0.5], 0, (Math.random() - 0.5) * 16, 14 + Math.random() * 22);
      }
    }
  }

  /** The new core: prizes ahead, and every weapon you own, on the ship. */
  private kit(g: Core, put: (shape: Shape | 'lamp' | 'hoop', from: Pose, x: number, y: number, z: number, size: number, colour?: number, extra?: number, roll?: number, pitch?: number, yaw?: number, long?: number) => void): void {
    const { pose, route, time } = this, lined = g.lined;
    for (const p of g.pickups) {
      const d = p.s - g.s;
      if (p.gone || d < -12 || d > 260) continue;
      route.pose(pose, p.s, p.x, p.y);
      const { colour } = PICKUPS[p.kind], size = (p.kind === 'double' ? 4 : 3) + p.count * 0.36 + p.pop * 1.3;
      // Bigger and with more rings for a bigger number, so you can read it without reading.
      put('hoop', pose, 0, 0, 0, size, p === lined ? PALE : colour, 0, time * 0.6);
      for (let i = 1; i < p.count; i++) put('hoop', pose, 0, 0, -i * 0.9, size * (1 - i * 0.09), colour, 0);
    }
    for (const m of g.seams) {
      const d = m.s - g.s;
      if (m.left <= 0 || d < -14 || d > 300) continue;
      route.pose(pose, m.s, m.x, m.y);
      const size = (0.62 + 0.13 * m.left) * (1 + m.pop * 0.22), aimed = g.mined === m;
      put('seam', pose, m.side * 1.2, 0, 0, m.side > 0 ? -size : size, PALE, m.pop * 0.6 + (aimed ? 0.2 : 0) - clamp((d - 130) / 260, 0, 0.6));
      put('lamp', pose, -m.side * 1.4, 0.4, 0, size * (0.8 + 0.12 * Math.sin(time * 3 + m.id)), 0x8ff0e4);
    }
    for (const [i, o] of g.drops.entries()) {
      route.pose(pose, g.s + o.d, o.x, o.y);
      const born = Math.min(1, o.age * 7);
      if (o.kind === 'ore') put('ore', pose, 0, 0, 0, 0.95 * born, PALE, 0.35, time * 5 + i, time * 4 + i * 2);
      else {
        put('core', pose, 0, 0, 0, 1.75 * born, PALE, 0.1, time * 1.6, time * 1.1);
        put('lamp', pose, 0, 0, 0, 1.5 * born * (1 + 0.1 * Math.sin(time * 9)), 0xffb45a);
      }
    }
    // The turns: a tall stack of rings in the colour of the land behind it.
    if (g.parting && !this.portals) for (const w of g.parting.ways) {
      route.pose(pose, g.parting.s, w.x, w.y);
      for (let i = 0; i < 4; i++) put('hoop', pose, 0, 0, i * 9, 9.5 + 0.4 * Math.sin(time * 5 - i), i ? LANDS[w.land]!.colour : PALE);
    }
    // On the pad only its own shape shows.
    if (g.phase === 'lost' || (this.voyage && this.voyage.stage !== 'run')) return;
    route.pose(pose, g.s, g.x, g.y);
    const roll = this.bank * 0.8, c = Math.cos(roll), n = Math.sin(roll);
    const on = (shape: 'barrel' | 'lamp' | 'cell', x: number, y: number, z: number, size: number, colour: number, extra = 0): void => put(shape, pose, x * c - y * n, x * n + y * c, z, size, colour, extra, roll);
    for (let i = 0; i < g.shown('rockets'); i++) {
      const side = i % 2 ? 1 : -1, row = Math.floor(i / 2);
      on('cell', side * (1.25 + row * 0.62), 0.42, 0.3, 0.52, g.tint('rockets'));
      on('lamp', side * (1.25 + row * 0.62), 0.42, -0.3, 0.2, PALE);
    }
    // Your own guns, along the wings. More firepower, more barrels.
    for (let i = 0; i < g.barrels; i++) on('barrel', (i - (g.barrels - 1) / 2) * 0.8, -0.12, -0.7, 0.8, 0xffd9a0);
    for (let i = 0; i < g.shown('laser'); i++) on('barrel', (i - (g.shown('laser') - 1) / 2) * 0.62, -0.42, -0.4, 0.95, g.tint('laser'), g.beam > 0 ? 0.6 : 0);
    for (let i = 0; i < g.shown('lightning'); i++) on('lamp', Math.sin(time * 5 + (i * 6.283) / g.shown('lightning')) * 1.9, 1.1, Math.cos(time * 5 + (i * 6.283) / g.shown('lightning')) * 1.4, 0.24, g.tint('lightning'));
    for (let i = 0; i < g.shown('wave'); i++) for (const side of [-1, 1]) on('lamp', side * (2.1 - i * 0.34), 0.12, 0.7, 0.17, g.tint('wave'));
    for (const o of g.drones) put('mate', route.pose(pose, g.s + o.d, o.x, o.y), 0, 0, 0, 0.95, g.tint('drones'), 0.1, clamp(-g.vx * 0.012, -0.8, 0.8));
    if (g.escort) put('mate', route.pose(pose, g.s + g.escort.d, g.escort.x, g.escort.y), 0, 0, 0, 1.9, 0xffd9a0, 0.1, clamp(-g.vx * 0.012, -0.8, 0.8));
    for (const [i, b] of g.blades.entries()) put('blade', route.pose(pose, g.s + b.d, b.x, b.y), 0, 0, 0, g.gold('blades') ? 2 : 1, g.tint('blades'), 0, time * 22 + i, 0.5, 0);
    for (const [i, w] of g.whirls.entries()) put('blade', route.pose(pose, g.s + w.d, w.x, w.y), 0, 0, 0, 1.3 * Math.min(1, w.left * 4), g.tint('blades'), 0.2, time * 26 + i, 0.5, 0);
    for (const r of g.rings) if (r.wait <= 0) {
      route.pose(pose, g.s + r.d, r.x, r.y);
      for (let i = 0; i < 3; i++) put('hoop', pose, 0, 0, i * 1.6, r.wide - i * 0.8, g.tint('wave'));
    }
  }

  /** What you build, in the world: your town at both ends of the day, and its lanterns through every land. */
  private home(g: Core, put: (shape: Shape | 'lamp' | 'hoop', from: Pose, x: number, y: number, z: number, size: number, colour?: number, extra?: number, roll?: number, pitch?: number, yaw?: number, long?: number) => void): void {
    const { pose, route, time } = this, { town } = g, dim = 0x4a3f78;
    const here = (s: number, x: number, y = 0): Pose => route.pose(pose, s, x, y), fade = (s: number): number => -clamp((s - g.s - 200) / 300, 0, 0.6);
    // A wink from home: once in each stretch, every building you have shows you its two lanterns.
    if (!g.homeward) for (const [i, id] of town.entries()) {
      const s = g.length * (0.1 + (0.86 * (i + 0.5)) / town.length), b = TOWN.find((o) => o.id === id)!;
      if (s < g.s - 10 || s > g.s + 420 || g.inCave(s) > 0) continue;
      for (const side of [-1, 1]) {
        here(s, side * (g.half(s) - 0.5));
        // Over the cloud there is no ground for a post, so they float.
        if (!this.painted) put('tower', pose, 0, 0, 0, 0.42, dim, fade(s));
        put('lamp', pose, 0, (this.painted ? 20 : 10.4) + Math.sin(time * 1.6 + side) * 0.5, 0, 1.5 + 0.12 * Math.sin(time * 4), b.colour);
      }
    }
    if (g.verge(0) <= 0 || g.s > TOWN_LONG + 20) return;
    // Street lamps, brighter as the sun goes, so coming home is the warmest sight there is.
    const bright = 0.7 + this.hour * 0.9;
    for (let s = Math.max(36, Math.floor((g.s - 10) / 36) * 36); s < Math.min(TOWN_LONG, g.s + 420); s += 36) for (const side of [-1, 1]) put('lamp', here(s, side * (g.half(s) + 1.5)), 0, 3.4, 0, bright * 0.8, 0xffc070);
    for (const id of town) {
      const [s, x, y] = BEACON[id], b = TOWN.find((o) => o.id === id)!;
      if (s < g.s - 20 || id === 'dock' || id === 'wall' || (this.rise && partOf(id) === this.route.painter?.rising.part.value)) continue;
      const beat = id === 'storm' ? 1 + 0.5 * Math.sin(time * 23) * Math.sin(time * 7) : id === 'smith' ? 1 + 0.2 * Math.sin(time * 17) : 1 + 0.08 * Math.sin(time * 2);
      if (id === 'storm') put('lamp', here(s, x), 0, y, 0, 2.6 * beat, b.colour);
      else if (id === 'bell') put('lamp', here(s, x), Math.sin(time * 1.4) * 0.8, 33, 0, 1.1 * beat, b.colour);
      else if (id === 'smith') put('lamp', here(s, x - Math.sign(x) * 12), 0, 6, 0, 2.6 * beat, b.colour);
    }
    // Small ships come and go once there is somewhere to berth.
    if (town.includes('dock')) for (let k = 0; k < 4; k++) {
      const a = time * 0.3 + k * 1.57;
      put('mate', here(306, Math.cos(a) * 62, 118 + Math.sin(a * 2) * 5), 0, 0, Math.sin(a) * 40, 2.4, PALE, 0.1, 0, 0, -a);
    }
    // The ship stands on three legs.
    const v = this.voyage, down = !v ? 0 : v.stage === 'city' ? 1 : v.stage === 'launch' ? clamp(1 - v.t / 0.5, 0, 1) : v.stage === 'land' ? clamp((v.t - 3) / 0.8, 0, 1) : 0;
    if (down > 0) {
      route.pose(pose, g.s, g.x, g.y);
      for (const [x, z] of [[0, -1.3], [-0.9, 0.7], [0.9, 0.7]] as const) {
        const c = Math.cos(PARK.yaw), n = Math.sin(PARK.yaw);
        put('barrel', pose, x * c - z * n, -0.1 - 0.42 * down, z * c + x * n, 0.3 * down, 0x4a3f50, 0, 0, Math.PI / 2);
      }
    }
  }

  private sleepers(g: Wake, put: (shape: Shape | 'lamp' | 'hoop', from: Pose, x: number, y: number, z: number, size: number, colour?: number, extra?: number, roll?: number, pitch?: number, yaw?: number, long?: number) => void): void {
    const { pose, route, time } = this, asleep = 0x6a7a80;
    for (const r of g.runes) {
      const d = r.s - g.s, { colour } = SLEEPERS[r.kind];
      if (d > -20 && d < 420) {
        route.pose(pose, r.s, r.x, r.y);
        const pulse = 1 + Math.sin(time * 5) * 0.05;
        put('hoop', pose, 0, 0, 0, r.r * pulse, r.lit ? PALE : colour, r.lit ? 0 : 1);
        put('hoop', pose, 0, 0, 0, r.r * 0.62 * pulse, colour, 1, time);
        put('lamp', pose, 0, 0, 0, 1 + 0.2 * Math.sin(time * 6), colour, 0);
      }
      for (const w of r.row) {
        const away = w.s - g.s;
        if (away < -25 || away > 460) continue;
        route.pose(pose, w.s, w.x, w.y);
        const tint = new THREE.Color(asleep).lerp(new THREE.Color(colour), w.awake * 0.75).getHex(), far = -clamp((away - 150) / 300, 0, 0.7);
        if (r.kind === 'cannon') {
          put('cell', pose, w.side * 0.6, 0, 0, 4.4, tint, far);
          put('barrel', pose, -w.side * 1.8, 0, 0, 4, tint, w.reload > 0.42 && w.awake > 0.5 ? 0.7 : far, 0, 0, w.side * 0.5 * w.awake);
          put('lamp', pose, -w.side * 1.2, 2.4, 0.5, 0.7 * w.awake + 0.01, colour);
        } else if (r.kind === 'tower') {
          put('tower', pose, 0, 0, 0, 1.1, tint, far);
          put('lamp', pose, 0, 25.5, 0, 0.6 + 1.3 * w.awake, w.awake > 0 ? colour : asleep, w.awake > 0 ? 0 : 1);
        } else if (r.kind === 'giant') {
          put('giant', pose, w.side * 1.5, w.awake * 2 - 2, 0, 1, tint, far, 0, 0, -w.side * 0.5);
          put('lamp', pose, -w.side * 0.6, 28 + w.awake * 2 - 2, 2.4, 0.9 * w.awake + 0.01, colour);
          // Arm raised when awake, and down across the canyon on the blow.
          const lift = w.awake * (1 - Math.sin(Math.min(1, w.swing * 1.4) * Math.PI) * 1.5) * 1.1 - 0.9 * (1 - w.awake);
          put('arm', pose, -w.side * 3, 21, 1, 1, tint, w.swing > 0.6 ? 0.5 : far, w.side > 0 ? Math.PI - lift : lift);
        } else if (w.reload !== Infinity) put('mite', pose, -w.side * 1, 0, 0, 0.8, tint, far, 0, 1.2);
      }
    }
    for (const b of g.birds) {
      route.pose(pose, g.s + b.d, b.x, b.y);
      put('mite', pose, 0, 0, 0, 0.62, 0x9dffb8, 0.1, Math.sin(b.phase * 14) * 0.7, 0, Math.PI);
    }
  }

  private glows(g: Flight, fire: Fire, at: (x: number, y: number, d: number) => Vec3): void {
    if (g instanceof Tail) {
      for (const m of g.mates) fire.streak(STREAK.comet, at(m.x, m.y, m.d - 3.4), at(m.x, m.y, m.d - 1), 0.04, 0.4, light(TRAITS[m.trait].colour, 2), 0.8);
      // A thread joins the tail, so it always reads as one thing.
      let last: Vec3 = at(g.x, g.y, -1.2);
      if (!g.ring) for (const m of g.mates) {
        const p = at(m.x, m.y, m.d);
        fire.streak(STREAK.hot, last, p, 0.05, 0.05, light(0xffe6b0, 1.4), 0.8);
        last = p;
      }
    } else if (g instanceof Core) {
      if (g.beam > 0) for (const x of g.beams) {
        const w = 0.55 * Math.min(1, g.beam * 5);
        for (let d = 0; d < 130; d += 26) {
          fire.streak(STREAK.hot, at(x, g.y - 0.4, d), at(x, g.y - 0.4, d + 26), w, w, light(g.tint('laser'), 3), 1);
          fire.streak(STREAK.soft, at(x, g.y - 0.4, d), at(x, g.y - 0.4, d + 26), w * 4, w * 4, light(g.tint('laser'), 1.2), 0.5);
        }
      }
      // Blades leave a bright arc, so you see a spinning edge and not a lump.
      for (const [i, b] of g.blades.entries()) {
        const a = g.time * 7 + (i / g.shown('blades')) * Math.PI * 2, r = Math.hypot(b.x - g.x, b.y - g.y);
        for (let k = 0; k < 4; k++) fire.streak(STREAK.hot, at(g.x + Math.cos(a - (k + 1) * 0.24) * r, g.y + Math.sin(a - (k + 1) * 0.24) * r, b.d), at(g.x + Math.cos(a - k * 0.24) * r, g.y + Math.sin(a - k * 0.24) * r, b.d), 0.34 * (1 - (k + 1) / 4), 0.34 * (1 - k / 4), light(g.tint('blades'), 2.2), 1);
      }
      // Where your gun points. It lights up when it would hit something.
      const e = g.lined ? null : g.onTarget, aim = e ? e.d : 78, wide = 0.9 + aim * 0.012;
      if (g.phase === 'running' && !g.homeward && !g.lined) for (const [ux, uy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) fire.streak(STREAK.hot, at(g.x + ux * wide * 0.55, g.y + uy * wide * 0.55, aim), at(g.x + ux * wide * 1.25, g.y + uy * wide * 1.25, aim), 0.11 + aim * 0.0012, 0.11 + aim * 0.0012, light(e ? 0xffd98a : 0xffffff, e ? 2 : 1), e ? 1 : 0.5);
      const p = g.lined;
      if (p) fire.streak(STREAK.hot, at(g.x, g.y, 3), at(p.x, p.y, p.s - g.s), 0.03, 0.06, light(PICKUPS[p.kind].colour, 1.6), 0.5);
      // A cross exactly where you would strike the stone ahead.
      const b = g.ahead;
      if (b) {
        const d = b.s0 - g.s - 1.5, near = clamp(1 - d / 150, 0, 1), r = 2.4 + near, w = 0.4 + near * 0.2;
        this.route.warn(b.id, (0.55 + near * 0.45) * (0.8 + 0.2 * Math.sin(this.time * (8 + near * 22))));
        if (d > 6) for (const m of [-1, 1]) fire.streak(STREAK.hot, at(g.x - r, g.y - r * m, d), at(g.x + r, g.y + r * m, d), w, w, light(0xffe0d8, 2.6), 0.95);
      } else this.route.warn(null, 0);
      // What hit you, marked where it happened. No words.
      if (g.blame) {
        const k = g.blame.left / 1.4, c = light(0xff2a48, 2.4);
        fire.card(CARD.ring, at(g.blame.x, g.blame.y, 0.5), 2 + (1 - k) * 5, c, Math.min(1, k * 1.6));
        for (const [ux, uy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) fire.streak(STREAK.hot, at(g.blame.x + ux * 1.3, g.blame.y + uy * 1.3, 0.5), at(g.blame.x + ux * 3.4, g.blame.y + uy * 3.4, 0.5), 0.26 * k, 0.05, c, k);
      }
      // Guns alight: gold fire along the wings, and a ring that burns down. Before that, embers show how close you are.
      const hot = g.surge > 0 ? 1 : clamp((g.streak - 0.45) / 0.55, 0, 1) * 0.5;
      if (hot > 0 && g.phase === 'running' && !g.homeward) {
        const c = light(0xffa63a, 2.4), roll = this.bank * 0.8, cr = Math.cos(roll), sr = Math.sin(roll);
        for (let i = 0; i < 6; i++) {
          const u = (i - 2.5) * 0.72, lick = (0.5 + 0.5 * Math.sin(this.time * 31 + i * 2.4)) * hot;
          fire.streak(STREAK.comet, at(g.x + u * cr, g.y + 0.15 + u * sr + lick * 0.5, -1.4 - lick * 3.4), at(g.x + u * cr, g.y + 0.1 + u * sr, 0.4), 0.05, 0.34 * hot, c, hot);
        }
        if (g.surge > 0) {
          const left = Math.min(1, g.surge / 5), n = 22;
          for (let i = 0; i < n * left; i++) {
            const a = Math.PI / 2 + (i / n) * Math.PI * 2, b = a + (0.72 * Math.PI * 2) / n;
            fire.streak(STREAK.hot, at(g.x + Math.cos(a) * 3.1, g.y + Math.sin(a) * 3.1, 0), at(g.x + Math.cos(b) * 3.1, g.y + Math.sin(b) * 3.1, 0), 0.09, 0.09, c, 0.9);
          }
        }
      }
      // Your double tap is back: the ship burns brighter and its wing tips spark, until you use it.
      if (g.special && g.ready >= 1 && g.phase === 'running' && !g.homeward) {
        const c = light(POWERS[g.special.id].colour, 2.2), beat = 0.5 + 0.5 * Math.sin(this.time * 5), roll = this.bank * 0.8, wx = Math.cos(roll) * 2.15, wy = Math.sin(roll) * 2.15;
        fire.card(CARD.ring, at(g.x, g.y, -0.8), 2.9 + beat * 0.5, c, 0.16 + 0.2 * beat);
        for (const m of [-1, 1]) {
          fire.card(CARD.glow, at(g.x + wx * m, g.y + 0.1 + wy * m, -0.4), 0.6 + beat * 0.35, c, 0.8);
          fire.streak(STREAK.hot, at(g.x + wx * m, g.y + 0.1 + wy * m, -3 - beat * 2), at(g.x + wx * m, g.y + 0.1 + wy * m, 0), 0.01, 0.1, c, 0.9);
        }
      }
    } else if (g instanceof Streak && g.times > 2) {
      const heat = clamp((g.times - 2) / 20, 0, 1), c = light(g.times > 15 ? 0xff4a8a : g.times > 7 ? 0xffb040 : 0x6ff0ff, 1.6);
      fire.card(CARD.glow, at(g.x, g.y, -0.6), 3.4 + heat * 7, c, 0.25 + heat * 0.45);
      for (let i = 0; i < 2 + heat * 6; i++) {
        const a = this.time * 5 + i * 1.05, r = 1.7 + heat;
        fire.streak(STREAK.hot, at(g.x + Math.cos(a - 0.5) * r, g.y + Math.sin(a - 0.5) * r, -4), at(g.x + Math.cos(a) * r, g.y + Math.sin(a) * r, 0), 0.02, 0.16, c, 0.9);
      }
    } else if (g instanceof Wake) for (const r of g.runes) if (r.lit && r.run < 720) {
      // The light that runs along both walls.
      const { colour } = SLEEPERS[r.kind as SleeperKind], c = light(colour, 3), head = r.s - g.s + r.run;
      for (const side of [-1, 1]) for (let i = 0; i < 9; i++) {
        const a = head - i * 12, b = a - 12;
        if (b < r.s - g.s || b < -10) break;
        fire.streak(STREAK.hot, at(side * (g.half(g.s + b) - 0.6), 15 + Math.sin((g.s + b) / 17) * 4, b), at(side * (g.half(g.s + a) - 0.6), 15 + Math.sin((g.s + a) / 17) * 4, a), 0.5 * (1 - (i + 1) / 9), 0.5 * (1 - i / 9), c, 1 - i / 9);
      }
    }
  }

  private flood(g: Flight): void {
    this.water.visible = false;
    if (!(g instanceof Wake)) return;
    const a = this.water.geometry.getAttribute('position') as THREE.BufferAttribute, put = a.array as Float32Array, LONG = 16, first = Math.floor((g.s - 40) / LONG) * LONG;
    let n = 0;
    const spot = (s: number, k: number): Vec3 => this.route.spot(s, (k / 3) * (g.half(s) + 8), g.water(s) + Math.sin(s * 0.13 + k * 2.1 + this.time * 5) * 0.6 - 0.8);
    for (let i = 0; i < 40; i++) {
      const s = first + i * LONG;
      if (g.water(s) <= 0 && g.water(s + LONG) <= 0) continue;
      for (let k = -3; k < 3; k++) for (const p of [spot(s, k), spot(s, k + 1), spot(s + LONG, k + 1), spot(s, k), spot(s + LONG, k + 1), spot(s + LONG, k)]) put.set(p, n++ * 3);
    }
    if (!n) return;
    this.water.visible = true;
    this.water.geometry.setDrawRange(0, n);
    a.needsUpdate = true;
  }
}

/** A thin glowing ring of radius 1. */
function hoop(): THREE.BufferGeometry {
  const g = new THREE.TorusGeometry(1, 0.045, 5, 36).toNonIndexed(), n = g.getAttribute('position').count;
  g.deleteAttribute('uv');
  g.setAttribute('look', new THREE.Float32BufferAttribute(Float32Array.from({ length: n * 4 }, () => 1), 4));
  return g;
}
