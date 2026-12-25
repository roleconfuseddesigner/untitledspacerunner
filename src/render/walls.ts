import * as THREE from 'three/webgpu';
import {
  abs, attribute, cameraPosition, clamp, color, exp, float, Fn, floor, fract, fwidth, max, min, mix, normalGeometry,
  positionGeometry, positionView, positionWorld, round, select, sign, sin, smoothstep, texture, uv, varying, vec2, vec3,
} from 'three/tsl';
import {
  BLOCK_HALF_X, BLOCK_HALF_Y, LANE_X, LANE_Y, ROW_DEPTH, type Block as Obstacle, type Course, type Row,
} from '../sim/course';
import { Rng } from '../sim/rng';
import type { Frame, Vec3 } from '../sim/track';
import { BoxBatch, boxOnFrame, type Box } from './boxes';
import { skyColour } from './look';

/** Pillars and beams run past the playfield, so the edges look closed. */
const OVERHANG_X = 4;
const OVERHANG_Y = 12;
/** Blocks stay clear of the haze for longer than the scenery does. */
const HAZE = { near: 120, far: 460 } as const;
/** The crack pattern repeats after this many metres. */
const TILE = 8;

// Three's shader types are stricter than the shaders.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Shader = any;

interface Block {
  obstacle: Obstacle;
  box: Box;
  size: Vec3;
  /** 0 to 1, so no two blocks crack the same way. */
  seed: number;
  x: number;
  y: number;
  halfX: number;
  halfY: number;
}

/** Boxes that also tell the shader their real size, so detail never stretches. */
class Slabs {
  private readonly batch: BoxBatch;
  private readonly size: THREE.InstancedBufferAttribute;
  private readonly state: THREE.InstancedBufferAttribute;
  private count = 0;

  constructor(scene: THREE.Scene, private readonly max: number, material: THREE.Material) {
    const geometry = new THREE.BoxGeometry(1, 1, 1);
    this.size = new THREE.InstancedBufferAttribute(new Float32Array(max * 3), 3);
    this.state = new THREE.InstancedBufferAttribute(new Float32Array(max * 2), 2);
    for (const [name, a] of [['size', this.size], ['state', this.state]] as const) {
      geometry.setAttribute(name, a.setUsage(THREE.DynamicDrawUsage));
    }
    this.batch = new BoxBatch(max, material, false, geometry);
    scene.add(this.batch.mesh);
  }

  begin(): void {
    this.count = 0;
    this.batch.begin();
  }

  add(b: Block, origin: Vec3): void {
    if (this.count >= this.max) return;
    this.size.setXYZ(this.count, ...b.size);
    this.state.setXY(this.count++, b.seed, b.obstacle.flash > 0 ? 1 : 0);
    this.batch.add(b.box, origin);
  }

  end(): void {
    this.batch.end();
    this.size.needsUpdate = this.state.needsUpdate = true;
  }
}

/** The obstacles you must dodge or shoot. Pale stone is solid. Peach breaks. */
export class Walls {
  private readonly solid: Slabs;
  private readonly breakable: Slabs;
  private blocks = new WeakMap<Row, Block[]>();

  constructor(scene: THREE.Scene) {
    this.solid = new Slabs(scene, 120, stone());
    this.breakable = new Slabs(scene, 120, crystal());
  }

  reset(): void {
    this.blocks = new WeakMap();
  }

  /** `eye` is the camera's place off centre, to hide blocks it passes through. */
  draw(course: Course, s: number, from: number, to: number, origin: Vec3, eye: { x: number; y: number }): void {
    this.solid.begin();
    this.breakable.begin();
    for (const row of course.rows) {
      if (row.s > to) break;
      if (row.s < from || row.cleared) continue;
      for (const b of this.blocksFor(course, row)) {
        const { hp } = b.obstacle;
        if (hp <= 0) continue;
        const passed = row.s < s - 3;
        const inWay = Math.abs(eye.x - b.x) < b.halfX + 0.8 && Math.abs(eye.y - b.y) < b.halfY + 0.8;
        if (!(passed && inWay)) (Number.isFinite(hp) ? this.breakable : this.solid).add(b, origin);
      }
    }
    this.solid.end();
    this.breakable.end();
  }

  private blocksFor(course: Course, row: Row): Block[] {
    let list = this.blocks.get(row);
    if (!list) {
      const f = course.track.frame(row.s, row.route);
      list = row.shapes.map((h, i) => this.toBlock(h, f, (row.s * 0.137 + i * 0.37) % 1));
      this.blocks.set(row, list);
    }
    return list;
  }

  private toBlock(h: Obstacle, f: Frame, seed: number): Block {
    const tall = h.r0 === -1 && h.r1 === 1;
    const wide = h.c0 === -1 && h.c1 === 1;
    const halfX = ((h.c1 - h.c0) * LANE_X) / 2 + BLOCK_HALF_X + 0.12 + (wide ? OVERHANG_X : 0);
    const halfY = ((h.r1 - h.r0) * LANE_Y) / 2 + BLOCK_HALF_Y + 0.12 + (tall ? OVERHANG_Y : 0);
    const x = ((h.c0 + h.c1) / 2) * LANE_X;
    const y = ((h.r0 + h.r1) / 2) * LANE_Y;
    const size: Vec3 = [halfX * 2, halfY * 2, ROW_DEPTH];
    return { obstacle: h, box: boxOnFrame(f, x, y, ...size), size, seed, x, y, halfX, halfY };
  }
}

/** What both materials share: where we are on this face of the block, in metres. */
function onFace(): { at: Shader; half: Shader; edge: Shader; pixel: Shader; front: Shader; top: Shader; under: Shader; away: Shader } {
  const size: Shader = attribute('size', 'vec3');
  const n: Shader = normalGeometry;
  const face: Shader = select(abs(n.x).greaterThan(0.5), size.zy, select(abs(n.y).greaterThan(0.5), size.xz, size.xy));
  const half: Shader = varying(face.mul(0.5));
  const at: Shader = varying((uv() as Shader).sub(0.5).mul(face));
  const inset = half.sub(abs(at));
  const step = fwidth(at) as Shader;
  return {
    at, half,
    /** Metres to the nearest edge, sideways and up. */
    edge: inset,
    pixel: max(step.x, step.y),
    front: varying(max(n.z, 0)),
    top: varying(max(n.y, 0)),
    under: varying(max(n.y.negate(), 0)),
    /** 0 at the player's end of a side face, 1 at the sunlit far end. */
    away: varying(float(0.5).sub(positionGeometry.z)),
  };
}

/** A crisp line that never gets thinner than a pixel, so it survives distance. */
const line = (distance: Shader, width: number, pixel: Shader): Shader =>
  clamp(max(float(width), pixel.mul(0.55)).sub(abs(distance)).div(pixel).add(0.5), 0, 1);

/**
 * The bevel is painted on, not modelled: the outline stays exactly the box
 * that players judge gaps by. Light from the upper left, shade lower right.
 */
const bevel = (edge: Shader, at: Shader): Shader => {
  const nearest = min(edge.x, edge.y);
  const tone = select(edge.y.lessThan(edge.x), sign(at.y), sign(at.x).mul(-0.45));
  return tone.mul(smoothstep(0.15, 0.12, nearest));
};

function finish(m: THREE.MeshBasicNodeMaterial, shade: () => Shader): THREE.Material {
  m.colorNode = Fn(() => {
    const haze = smoothstep(HAZE.near, HAZE.far, (positionView as Shader).z.negate());
    return mix(shade(), skyColour((positionWorld as Shader).sub(cameraPosition)), haze);
  })();
  return m;
}

/** Solid: carved ivory slabs, cut into panels with a framed border. */
function stone(): THREE.Material {
  return finish(new THREE.MeshBasicNodeMaterial({ fog: false }), () => {
    const { at, half, edge, pixel, front, top, under, away } = onFace();
    const nearest = min(edge.x, edge.y);
    // Panels run along whichever way the slab is longer.
    const wide = half.x.greaterThan(half.y);
    const long = select(wide, half.x, half.y).mul(2);
    const count = max(round(long.div(9)), 1);
    const spot = select(wide, at.x, at.y).div(long).add(0.5).mul(count);
    const joint = abs(fract(spot.add(0.5)).sub(0.5)).mul(long).div(count);
    const seed: Shader = (attribute('state', 'vec2') as Shader).x;
    const tone = fract(sin(floor(spot).add(seed.mul(57)).mul(12.9898)).mul(437.58));

    const sides = mix(color(0xa58fbd), color(0xf6c3b0), smoothstep(0.15, 1, away));
    let c: Shader = mix(sides, color(0xf7eee0), front);
    c = mix(c, color(0xfffaf0), top);
    c = mix(c, color(0x8674ad), under);
    const inside = nearest.greaterThan(0.55).select(1, 0);
    c = c.mul(float(1).sub(tone.mul(0.07).mul(inside)));
    // Cooler towards the bottom, so tall pillars have weight.
    c = c.mul(mix(vec3(0.86, 0.82, 0.95), vec3(1), smoothstep(-1, 0.4, at.y.div(half.y))));
    const cut = max(line(nearest.sub(0.55), 0.035, pixel), line(joint.sub(0.3), 0.035, pixel).mul(inside));
    c = mix(c, color(0x5f4c78), cut.mul(0.8));
    return c.add(bevel(edge, at).mul(vec3(0.16, 0.15, 0.13)));
  });
}

/** Breakable: glowing peach crystal, shot through with dark cracks. */
function crystal(): THREE.Material {
  const cracks = crackTexture();
  return finish(new THREE.MeshBasicNodeMaterial({ fog: false }), () => {
    const { at, half, edge, pixel, front, top, under } = onFace();
    const state: Shader = attribute('state', 'vec2');
    const nearest = min(edge.x, edge.y);
    const shard: Shader = texture(cracks, at.div(TILE).add(vec2(state.x, state.x.mul(7.3))));

    let c: Shader = mix(color(0xd9543f), color(0xffb692), shard.r);
    c = mix(c.mul(vec3(0.78, 0.6, 0.72)), c, max(front, top));
    c = c.mul(mix(vec3(1), vec3(0.75, 0.55, 0.75), under));
    // Light from inside: strongest in the middle, and along the cracks.
    const middle = exp(at.div(half).dot(at.div(half)).mul(-1.6));
    c = c.add(vec3(0.3, 0.17, 0.09).mul(middle.mul(0.6).add(shard.b.mul(0.7))));
    c = mix(c, color(0x7c1f3f), shard.g.mul(0.92));
    // A dark outline keeps peach from melting into a peach sky.
    c = mix(c, color(0x8f2b45), line(nearest, 0.09, pixel));
    c = c.add(bevel(edge, at).mul(0.1));
    return mix(c, vec3(1, 0.98, 0.95), state.y);
  });
}

/**
 * Shattered shapes, worked out once into a small repeating picture so the
 * phone only has to look them up. Red: each shard's tone. Green: the cracks.
 * Blue: the glow beside them.
 */
function crackTexture(): THREE.DataTexture {
  const size = 192;
  const cells = 4;
  const rng = new Rng(31);
  const wrap = (i: number): number => ((i % cells) + cells) % cells;
  const seeds = Array.from({ length: cells * cells }, () => ({
    x: rng.range(0.08, 0.92), y: rng.range(0.08, 0.92), tone: rng.range(0.15, 0.85), turn: rng.range(0, 6.28),
  }));
  const data = new Uint8Array(size * size * 4);
  const soft = (a: number, b: number, v: number): number => {
    const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
    return t * t * (3 - 2 * t);
  };
  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      const x = (px / size) * cells;
      const y = (py / size) * cells;
      const near: { x: number; y: number; d: number; tone: number }[] = [];
      for (let j = -2; j <= 2; j++) {
        for (let i = -2; i <= 2; i++) {
          const cx = Math.floor(x) + i;
          const cy = Math.floor(y) + j;
          const s = seeds[wrap(cy) * cells + wrap(cx)]!;
          // Squashed at a slant, so the shards come out long and sharp.
          const fx = cx + s.x - x;
          const fy = cy + s.y - y;
          const dx = (fx * 0.8 + fy * 0.6) * 0.62;
          const dy = (fy * 0.8 - fx * 0.6) * 1.15;
          near.push({ x: dx, y: dy, d: dx * dx + dy * dy, tone: s.tone - (dx * Math.cos(s.turn) + dy * Math.sin(s.turn)) * 0.55 });
        }
      }
      const own = near.reduce((a, b) => (b.d < a.d ? b : a));
      let border = 9;
      for (const o of near) {
        if (o === own) continue;
        const gap = Math.hypot(o.x - own.x, o.y - own.y);
        border = Math.min(border, (o.d - own.d) / (2 * gap));
      }
      const metres = (border * TILE) / cells;
      data.set([
        Math.min(1, Math.max(0, own.tone)) * 255, (1 - soft(0.02, 0.07, metres)) * 255, (1 - soft(0.05, 0.5, metres)) * 255, 255,
      ], (py * size + px) * 4);
    }
  }
  const t = new THREE.DataTexture(data, size, size);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}
