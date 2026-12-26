import * as THREE from 'three/webgpu';
import {
  abs, atan, attribute, cameraPosition, clamp, color, dot, float, fract, length, max, mix, normalize, normalWorld,
  positionGeometry, positionWorld, sin, smoothstep, step, texture, uniform, vec3,
} from 'three/tsl';
import type { Frame, Vec3 } from '../sim/track';
import { PALETTE, SUN_DIRECTION } from './look';

// The kit for everything that fights: where a part sits, a batch of matching
// parts, a way to cut crystals, and the few materials they share.

// Three's shader types are stricter than the shaders, as in look.ts.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Shader = any;

/** Twelve numbers: unit right, up and back directions, then a world position. */
export type Pose = Float64Array;
export const newPose = (): Pose => new Float64Array(12);

/** A place on the track. `rest` nudges it along, for shared frames. */
export function poseOn(out: Pose, f: Frame, rest: number, x: number, y: number): Pose {
  for (let i = 0; i < 3; i++) {
    out[i] = f.right[i]!;
    out[3 + i] = f.up[i]!;
    out[6 + i] = -f.forward[i]!;
    out[9 + i] = f.pos[i]! + f.right[i]! * x + f.up[i]! * y + f.forward[i]! * rest;
  }
  return out;
}

/**
 * A part joined to another. Offsets use the parent's own directions. It rolls
 * first, then tips (pitch), then turns (yaw).
 */
export function joint(out: Pose, from: Pose, x: number, y: number, z: number, roll = 0, pitch = 0, yaw = 0): Pose {
  const cr = Math.cos(roll), sr = Math.sin(roll);
  const cp = Math.cos(pitch), sp = Math.sin(pitch);
  const cy = Math.cos(yaw), sy = Math.sin(yaw);
  for (let i = 0; i < 3; i++) {
    const r = from[i]!, u = from[3 + i]!, b = from[6 + i]!;
    const p = from[9 + i]! + r * x + u * y + b * z;
    const r1 = r * cr + u * sr;
    const u1 = u * cr - r * sr;
    const u2 = u1 * cp + b * sp;
    const b2 = b * cp - u1 * sp;
    out[i] = r1 * cy - b2 * sy;
    out[3 + i] = u2;
    out[6 + i] = b2 * cy + r1 * sy;
    out[9 + i] = p;
  }
  return out;
}

const linear = new Map<number, readonly [number, number, number]>();
function toLinear(hex: number): readonly [number, number, number] {
  let c = linear.get(hex);
  if (!c) {
    const { r, g, b } = new THREE.Color(hex);
    linear.set(hex, (c = [r, g, b]));
  }
  return c;
}

/**
 * Many copies of one part in one draw call. Each copy has a colour and one
 * extra number, which the material gives a meaning. Unused copies cost nothing.
 */
export class Parts {
  readonly mesh: THREE.InstancedMesh;
  private readonly tint: THREE.InstancedBufferAttribute;
  private readonly style: THREE.InstancedBufferAttribute | null;
  private count = 0;

  constructor(scene: THREE.Scene, private readonly max: number, geometry: THREE.BufferGeometry, material: THREE.Material, styled = false) {
    this.tint = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4).setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('tint', this.tint);
    this.style = styled ? new THREE.InstancedBufferAttribute(new Float32Array(max * 2), 2).setUsage(THREE.DynamicDrawUsage) : null;
    if (this.style) geometry.setAttribute('style', this.style);
    this.mesh = new THREE.InstancedMesh(geometry, material, max);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    scene.add(this.mesh);
  }

  begin(): void {
    this.count = 0;
  }

  add(p: Pose, origin: Vec3, w: number, h: number, l: number, colour = 0xffffff, extra = 0, kind = 0, phase = 0): void {
    if (this.count >= this.max) return;
    const i = this.count++;
    const m = this.mesh.instanceMatrix.array as Float32Array;
    const o = i * 16;
    for (let k = 0; k < 3; k++) {
      m[o + k] = p[k]! * w;
      m[o + 4 + k] = p[3 + k]! * h;
      m[o + 8 + k] = p[6 + k]! * l;
      m[o + 12 + k] = p[9 + k]! - origin[k]!;
    }
    m[o + 15] = 1;
    const c = toLinear(colour);
    const t = this.tint.array as Float32Array;
    t[i * 4] = c[0];
    t[i * 4 + 1] = c[1];
    t[i * 4 + 2] = c[2];
    t[i * 4 + 3] = extra;
    if (this.style) {
      this.style.array[i * 2] = kind;
      this.style.array[i * 2 + 1] = phase;
    }
  }

  end(): void {
    this.mesh.count = this.count;
    if (this.count === 0) return;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.tint.needsUpdate = true;
    if (this.style) this.style.needsUpdate = true;
  }
}

// ---- Cutting crystals ----

/** How a facet is coloured: lit like the world, a warm edge, or its own light. */
const LIT = 0, EDGE = 1, GLOW = 2;
export const SHELL = 0x33203f;
export const PLATE = 0x5d3a60;
const RIM = 0xff9a7c;

/** A cross-section: how far along, half width, half height, and its middle. */
type Section = readonly [z: number, w: number, h: number, x?: number, y?: number];

interface Cut {
  sides?: number;
  colour?: number;
  /** Thickness of the warm outline in metres. 0 for none. */
  rim?: number;
  rimColour?: number;
  glow?: boolean;
  /** Bends the finished piece into place. */
  place?: (p: Vec3) => Vec3;
}

const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const middle = (ps: Vec3[]): Vec3 => [0, 1, 2].map((i) => ps.reduce((t, p) => t + p[i]!, 0) / ps.length) as Vec3;
const unit = (a: Vec3): Vec3 => {
  const n = Math.hypot(...a) || 1;
  return [a[0] / n, a[1] / n, a[2] / n];
};

/** Builds one part from convex, faceted pieces. */
export class Carver {
  private readonly position: number[] = [];
  private readonly normal: number[] = [];
  private readonly look: number[] = [];

  /** A crystal stretched through its cross-sections, closed at both ends. */
  crystal(sections: readonly Section[], { sides = 4, colour = SHELL, rim = 0.08, rimColour = RIM, glow = false, place = (p) => p }: Cut = {}): this {
    const rings = (grow: number): Vec3[][] => sections.map(([z, w, h, x = 0, y = 0], i) => {
      const end = i === 0 ? -1 : i === sections.length - 1 ? 1 : 0;
      const point = w === 0 && h === 0;
      return Array.from({ length: sides }, (_, k) => {
        const a = ((k + (sides === 4 ? 0 : 0.5)) / sides) * Math.PI * 2;
        const g = point ? 0 : grow;
        return place([x + Math.cos(a) * (w + g), y + Math.sin(a) * (h + g), z + end * grow * (point ? 3 : 1)]);
      });
    });
    this.skin(rings(0), colour, glow ? GLOW : LIT, false);
    // The outline is a slightly larger copy, inside out, so only its edge shows.
    if (rim > 0) this.skin(rings(rim), rimColour, EDGE, true);
    return this;
  }

  /** A long blade between two points. `broad` is the way its flat side spreads. */
  blade(from: Vec3, to: Vec3, broad: Vec3, width: number, thick: number, cut: Cut = {}): this {
    const along = sub(to, from);
    const side = unit(broad);
    const face = unit(cross(along, side));
    return this.crystal([[0, width * 0.62, thick * 0.7], [0.3, width, thick], [1, 0, 0]], {
      ...cut,
      place: ([x, y, z]) => [0, 1, 2].map((i) => {
        // The outline's push past the ends is in metres, so undo the stretch.
        const t = z < 0 || z > 1 ? (z < 0 ? z : z - 1) / Math.hypot(...along) + (z < 0 ? 0 : 1) : z;
        return from[i]! + along[i]! * t + side[i]! * x + face[i]! * y;
      }) as Vec3,
    });
  }

  /** The same piece on both sides. */
  pair(make: (c: Carver, side: number) => void): this {
    make(this, 1);
    make(this, -1);
    return this;
  }

  private skin(rings: Vec3[][], colour: number, mode: number, inside: boolean): void {
    const sides = rings[0]!.length;
    for (let i = 0; i < rings.length - 1; i++) {
      const a = rings[i]!, b = rings[i + 1]!;
      const heart = middle([...a, ...b]);
      for (let k = 0; k < sides; k++) {
        const n = (k + 1) % sides;
        // A little variety between facets keeps big shapes from looking flat.
        const shade = mode === LIT ? 1 + 0.16 * Math.sin(k * 2.4 + i * 1.7) : 1;
        this.triangle(a[k]!, b[k]!, b[n]!, heart, colour, mode, inside, shade);
        this.triangle(a[k]!, b[n]!, a[n]!, heart, colour, mode, inside, shade);
      }
      for (const [end, ring] of [[i === 0, a], [i === rings.length - 2, b]] as const) {
        if (end) for (let k = 1; k < sides - 1; k++) this.triangle(ring[0]!, ring[k]!, ring[k + 1]!, heart, colour, mode, inside, 1);
      }
    }
  }

  private triangle(a: Vec3, b: Vec3, c: Vec3, heart: Vec3, colour: number, mode: number, inside: boolean, shade: number): void {
    const n = cross(sub(b, a), sub(c, a));
    if (Math.hypot(...n) < 1e-7) return;
    const away = sub(middle([a, b, c]), heart);
    const outward = n[0] * away[0] + n[1] * away[1] + n[2] * away[2] > 0;
    const out = unit(outward ? n : [-n[0], -n[1], -n[2]]);
    const rgb = toLinear(colour);
    for (const p of outward !== inside ? [a, b, c] : [a, c, b]) {
      this.position.push(...p);
      this.normal.push(...out);
      this.look.push(rgb[0] * shade, rgb[1] * shade, rgb[2] * shade, mode);
    }
  }

  geometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.position, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.normal, 3));
    g.setAttribute('look', new THREE.Float32BufferAttribute(this.look, 4));
    return g;
  }
}

// ---- Materials ----

/** Run time in seconds, for things that shimmer. */
export const clock = uniform(0);
/** The same light as paint() in look.ts. */
const KEY = SUN_DIRECTION.clone().add(new THREE.Vector3(-0.75, 0.95, 0.55)).normalize();
const key: Shader = uniform(KEY);
/** What far parts of a huge thing fade towards. */
const FAR = PALETTE.mid;

/**
 * Dark crystal with hard light and a warm outline. The extra number is a white
 * hit flash above 0, and a fade into the distance below 0.
 */
/** `drawn` is darker and drier: worn metal instead of candy. */
export function shellMaterial(drawn = false): THREE.Material {
  const m = new THREE.MeshBasicNodeMaterial();
  const look: Shader = attribute('look', 'vec4');
  const tint: Shader = attribute('tint', 'vec4');
  const lit = dot(normalize(normalWorld), key);
  const own0 = look.rgb.mul(tint.rgb);
  const base = drawn ? mix(vec3(dot(own0, vec3(0.3, 0.5, 0.2))), own0, 0.72) : own0;
  const dusk = drawn ? base.mul(mix(vec3(0.16, 0.13, 0.18), vec3(0.5, 0.42, 0.46), smoothstep(-0.03, 0, lit))) : base.mul(mix(vec3(0.6, 0.52, 0.95), vec3(1.25, 1.02, 1.2), smoothstep(-0.55, 0.45, lit)));
  const sun = drawn ? base.mul(vec3(1.25, 1.06, 0.92)) : base.mul(vec3(2.3, 1.55, 1.35)).add(vec3(0.07, 0.025, 0.03));
  const body = mix(dusk, sun, smoothstep(0.42, 0.48, lit));
  const edge = look.rgb.mul(mix(float(0.42), float(1.15), smoothstep(-0.5, 0.45, lit)));
  const own = mix(mix(body, edge, step(0.5, look.a)), look.rgb, step(1.5, look.a));
  const far = mix(own, color(FAR), clamp(tint.a.negate(), 0, 1));
  // White, but still faceted, so a hit never turns it into a blank blob.
  const struck = mix(mix(vec3(0.8, 0.72, 0.86), vec3(1, 1, 1), smoothstep(-0.4, 0.4, lit)), own, step(0.5, look.a));
  m.colorNode = mix(far, struck, clamp(tint.a, 0, 1));
  return m;
}

/** The enemies' painted plates. Red that glows on the painting glows here, and nothing else does. */
export function modelMaterial(map: THREE.Texture): THREE.Material {
  const m = new THREE.MeshBasicNodeMaterial(), skin: Shader = attribute('skin', 'vec3'), tint: Shader = attribute('tint', 'vec4');
  const plate: Shader = (texture(map, skin.xy) as Shader).rgb, lit = dot(normalize(normalWorld), key);
  const hot = smoothstep(0.3, 0.62, plate.r.sub(max(plate.g, plate.b)));
  const tone = mix(vec3(0.3, 0.22, 0.34), mix(vec3(0.62, 0.52, 0.57), vec3(1.05, 0.92, 0.84), smoothstep(0.42, 0.48, lit)), smoothstep(-0.05, 0.02, lit));
  const body = mix(plate.mul(tone).mul(skin.z.mul(0.75).add(0.25)).mul(tint.rgb), vec3(1.5, 0.16, 0.2).add(plate.g.mul(1.4)), hot);
  m.colorNode = mix(mix(body, color(FAR), clamp(tint.a.negate(), 0, 1)), vec3(1, 0.96, 0.98), clamp(tint.a, 0, 1).mul(0.85));
  return m;
}

/**
 * Pure light: tinted on its outer skin, white-hot in the middle. The extra
 * number colours the middle too, for lights whose colour is the message.
 */
export function lightMaterial(): THREE.Material {
  const m = new THREE.MeshBasicNodeMaterial({ fog: false });
  const look: Shader = attribute('look', 'vec4');
  const tint: Shader = attribute('tint', 'vec4');
  m.colorNode = mix(look.rgb.mul(tint.rgb), look.rgb, step(1.5, look.a).mul(float(1).sub(tint.a)));
  return m;
}

/**
 * Painted fire. The extra number is its heat: 1 is white, then yellow, coral
 * and at 0 plum smoke, always hottest in the middle. Below 0 it is plain dust
 * in the copy's own colour.
 */
export function puffMaterial(): THREE.Material {
  const m = new THREE.MeshBasicNodeMaterial({ fog: false });
  const tint: Shader = attribute('tint', 'vec4');
  const n = normalize(normalWorld);
  const facing = max(dot(n, normalize(cameraPosition.sub(positionWorld))), 0);
  const lit = smoothstep(0.1, 0.16, dot(n, key));
  const v = tint.a.mul(1.25).add(facing.mul(0.62)).sub(0.42);
  const over = (edge: number): Shader => smoothstep(edge, edge + 0.03, v);
  const smoke = mix(color(0x3b2347), color(0x7c4a66), lit);
  const fire = mix(mix(mix(mix(smoke, color(0xa8324a), over(0.1)), color(0xff6a42), over(0.28)), color(0xffc25e), over(0.62)), color(0xfff6df), over(0.88));
  const dust = tint.rgb.mul(mix(vec3(0.66, 0.56, 0.78), vec3(1, 1, 1), lit));
  m.colorNode = mix(fire, dust, step(tint.a, -0.01));
  return m;
}

/** What a flat quad shows. */
export const QUAD = { eye: 0, orb: 1, ring: 2, glow: 3, iris: 4, alarm: 5, bubble: 6, badge: 7, pane: 8, solid: 9 } as const;

/**
 * All the flat, glowing, see-through things in one draw call: eyes, enemy
 * shots, shock rings, power-ups. The extra number is how solid it is.
 */
export function quadMaterial(): THREE.Material {
  const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide });
  const tint: Shader = attribute('tint', 'vec4');
  const style: Shader = attribute('style', 'vec2');
  const p: Shader = positionGeometry.xy;
  const r: Shader = length(p);
  const phase: Shader = style.y;
  const is = (kind: number): Shader => step(abs(style.x.sub(kind)), 0.5);
  /** 1 inside radius `at`, with one soft pixel or so of edge. */
  const within = (at: Shader | number): Shader => float(1).sub(smoothstep(float(at).sub(0.025), float(at).add(0.025), r));
  const white = vec3(1, 0.97, 0.92);
  const plum = color(0x2a0f26);
  const rgb = tint.rgb;
  const halo = clamp(float(1).sub(r), 0, 1);

  const eye = mix(mix(mix(rgb, plum, within(0.62)), rgb, within(0.5)), white, within(0.2));
  const eyeAlpha = max(within(0.62), halo.pow(1.6).mul(1.3));

  const orb = mix(mix(mix(rgb, plum, within(0.84)), rgb, within(0.66)), white, within(0.3));
  const orbAlpha = max(within(0.84), halo.mul(2.5));

  const ringAlpha = within(0.97).mul(float(1).sub(within(phase)));
  const glowAlpha = halo.pow(2);

  // Rings of light around a white heart. One ring is cut into turning dashes.
  const spin = atan(p.y, p.x).div(Math.PI * 2);
  const dashes = step(0.3, fract(spin.mul(12).add(clock.mul(0.7))));
  const beat = sin(clock.mul(9)).mul(0.02);
  const band = (from: number, to: number): Shader => within(to).mul(float(1).sub(within(from)));
  const lights = clamp(band(0.32, 0.42).add(band(0.5, 0.6).mul(dashes)).add(band(0.68, 0.76)), 0, 1);
  const iris = mix(mix(mix(rgb, color(0x4a1024), within(0.8)), rgb.mul(1.1).add(0.06), lights), white, within(beat.add(0.24)));
  const irisAlpha = max(within(0.8), halo.mul(1.6));

  // Stripes that slide across a pane as a boss beam charges.
  const stripes = step(0.5, fract(p.x.add(p.y).mul(2.4).sub(clock.mul(1.6))));
  const alarmAlpha = float(0.22).add(stripes.mul(0.16));

  // A thin skin that is almost clear in the middle, with one bright glint.
  const glint = smoothstep(0.55, 0.6, p.y.sub(p.x).mul(0.72)).mul(within(0.86));
  const bubbleAlpha = within(0.97).mul(r.pow(6).mul(0.8).add(0.05).add(glint.mul(0.22)).add(band(0.9, 0.96).mul(0.4)));

  // A dark medal with a thin bright rim, so its sign shows on any background.
  const badge = mix(mix(rgb, white, band(0.6, 0.67).mul(0.4)), plum, within(0.6));
  const badgeAlpha = max(max(within(0.6).mul(0.6), band(0.6, 0.67)), halo.pow(1.5).mul(1.5).mul(float(1).sub(within(0.6))));

  // A gate's pane: light gathers at its edges and one band sweeps upwards.
  const q = p.abs();
  const sweep = step(0.9, fract(p.y.mul(0.5).add(q.x.mul(0.12)).sub(clock.mul(0.6))));
  const paneAlpha = float(0.1).add(max(q.x.pow(5), q.y.pow(9)).mul(0.45)).add(sweep.mul(0.2));

  const kinds: [number, Shader, Shader][] = [
    [QUAD.eye, eye, eyeAlpha], [QUAD.orb, orb, orbAlpha], [QUAD.ring, rgb, ringAlpha], [QUAD.glow, rgb, glowAlpha],
    [QUAD.iris, iris, irisAlpha], [QUAD.alarm, rgb, alarmAlpha],
    [QUAD.bubble, rgb, bubbleAlpha], [QUAD.badge, badge, badgeAlpha],
    [QUAD.pane, rgb, paneAlpha], [QUAD.solid, rgb, float(1)],
  ];
  let colour: Shader = vec3(0, 0, 0);
  let alpha: Shader = float(0);
  for (const [kind, c, a] of kinds) {
    colour = colour.add(c.mul(is(kind)));
    alpha = alpha.add(a.mul(is(kind)));
  }
  m.colorNode = colour;
  m.opacityNode = clamp(alpha, 0, 1).mul(tint.a);
  return m;
}

/** A flat square from -1 to 1. */
export function quadGeometry(): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(2, 2);
  g.deleteAttribute('uv');
  return g;
}

// Lights get stretched a lot, so their outlines must not push past the ends.
const trim = ([x, y, z]: Vec3): Vec3 => [x, y, Math.max(-0.5, Math.min(0.5, z))];

/** A bar of light along z, one metre each way: a hot core in a tinted skin. */
export function barGeometry(): THREE.BufferGeometry {
  return new Carver()
    .crystal([[-0.5, 0.2, 0.2], [0.5, 0.2, 0.2]], { sides: 6, colour: 0xffffff, glow: true, rim: 0.3, rimColour: 0xffffff, place: trim })
    .geometry();
}

/** A long spark along z, pointed at both ends. */
export function boltGeometry(): THREE.BufferGeometry {
  return new Carver()
    .crystal([[-0.42, 0, 0], [-0.24, 0.24, 0.24], [0.14, 0.26, 0.26], [0.42, 0, 0]], { colour: 0xffffff, glow: true, rim: 0.25, rimColour: 0xffffff, place: trim })
    .geometry();
}

/** A cut gem. Uneven facets make it sparkle as it spins. */
export function gemGeometry(): THREE.BufferGeometry {
  const c = new Carver();
  c.crystal([[-1, 0, 0], [0.12, 0.62, 0.62], [1, 0, 0]], { colour: 0xffffff, rim: 0.1, rimColour: 0x2a6a62, place: ([x, y, z]) => [x, z, y] });
  const g = c.geometry();
  const look = g.getAttribute('look');
  const shades = [1, 0.7, 0.88, 0.56];
  for (let i = 0; i < look.count; i++) {
    if (look.getW(i) === LIT) {
      const s = shades[Math.floor(i / 3) % 4]!;
      look.setXYZ(i, s + (s === 1 ? 0.5 : 0), s, s + (s === 1 ? 0.4 : 0));
    }
  }
  return g;
}

/** A lumpy ball with smooth shading, so its bands of colour stay round. */
export function puffGeometry(): THREE.BufferGeometry {
  const g = new THREE.IcosahedronGeometry(1, 1);
  const p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const [x, y, z] = [p.getX(i), p.getY(i), p.getZ(i)];
    const lump = 1 + 0.14 * Math.sin(x * 5 + y * 3) * Math.cos(z * 4 - y * 2);
    g.getAttribute('normal').setXYZ(i, x, y, z);
    p.setXYZ(i, x * lump, y * lump, z * lump);
  }
  g.deleteAttribute('uv');
  return g;
}

/** A broken lump of stone or shell. */
export function chunkGeometry(): THREE.BufferGeometry {
  return new Carver()
    .crystal([[-0.6, 0.2, 0.3], [-0.1, 0.55, 0.45, 0.05, 0], [0.5, 0.25, 0.2, -0.1, 0.12]], { sides: 5, colour: 0xffffff, rim: 0 })
    .geometry();
}
