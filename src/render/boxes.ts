import * as THREE from 'three/webgpu';
import type { Frame, Vec3 } from '../sim/track';
import { placeOnFrame } from '../sim/track';

/** Twelve numbers: three scaled axes, then a world position. */
export type Box = Float64Array;

const UP: Vec3 = [0, 1, 0];

export function boxOnFrame(f: Frame, x: number, y: number, w: number, h: number, d: number): Box {
  return makeBox(placeOnFrame(f, x, y), f.right, f.up, f.forward, w, h, d);
}

/** A box that stands upright in the world, turned to face along the track. */
export function boxUpright(f: Frame, x: number, y: number, w: number, h: number, d: number): Box {
  const n = Math.hypot(f.forward[0], f.forward[2]);
  const forward: Vec3 = [f.forward[0] / n, 0, f.forward[2] / n];
  const right: Vec3 = [-forward[2], 0, forward[0]];
  const pos: Vec3 = [f.pos[0] + right[0] * x, f.pos[1] + y, f.pos[2] + right[2] * x];
  return makeBox(pos, right, UP, forward, w, h, d);
}

function makeBox(p: Vec3, right: Vec3, up: Vec3, forward: Vec3, w: number, h: number, d: number): Box {
  return Float64Array.of(
    right[0] * w, right[1] * w, right[2] * w,
    up[0] * h, up[1] * h, up[2] * h,
    -forward[0] * d, -forward[1] * d, -forward[2] * d,
    p[0], p[1], p[2],
  );
}

/** Many boxes drawn in one go, positioned relative to a moving origin. */
export class BoxBatch {
  readonly mesh: THREE.InstancedMesh;
  private count = 0;
  private readonly colour = new THREE.Color();

  constructor(
    private readonly max: number, material: THREE.Material, private readonly coloured = false,
    geometry: THREE.BufferGeometry = new THREE.BoxGeometry(1, 1, 1),
  ) {
    this.mesh = new THREE.InstancedMesh(geometry, material, max);
    if (coloured) {
      this.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(max * 3).fill(1), 3);
      this.mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
    }
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
  }

  begin(): void {
    this.count = 0;
  }

  add(b: Box, origin: Vec3, colour = 0xffffff): void {
    if (this.count >= this.max) return;
    if (this.coloured) this.colour.setHex(colour).toArray(this.mesh.instanceColor!.array, this.count * 3);
    const m = this.mesh.instanceMatrix.array as Float32Array;
    const o = this.count++ * 16;
    m[o] = b[0]!; m[o + 1] = b[1]!; m[o + 2] = b[2]!; m[o + 3] = 0;
    m[o + 4] = b[3]!; m[o + 5] = b[4]!; m[o + 6] = b[5]!; m[o + 7] = 0;
    m[o + 8] = b[6]!; m[o + 9] = b[7]!; m[o + 10] = b[8]!; m[o + 11] = 0;
    m[o + 12] = b[9]! - origin[0]; m[o + 13] = b[10]! - origin[1]; m[o + 14] = b[11]! - origin[2]; m[o + 15] = 1;
  }

  end(): void {
    // Unused slots shrink to nothing. Cheaper to reason about than resizing.
    const m = this.mesh.instanceMatrix.array as Float32Array;
    m.fill(0, this.count * 16);
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.coloured) this.mesh.instanceColor!.needsUpdate = true;
  }
}

/**
 * Stands a ready-made shape upright beside the track. `yaw` turns it away from
 * facing the player, in radians.
 */
export function placeUpright(f: Frame, x: number, y: number, yaw: number, scale: Vec3): Box {
  const n = Math.hypot(f.forward[0], f.forward[2]);
  const [bx, bz] = [-f.forward[0] / n, -f.forward[2] / n];
  const [rx, rz] = [bz, -bx];
  const c = Math.cos(yaw), q = Math.sin(yaw);
  return Float64Array.of(
    (rx * c + bx * q) * scale[0], 0, (rz * c + bz * q) * scale[0],
    0, scale[1], 0,
    (bx * c - rx * q) * scale[2], 0, (bz * c - rz * q) * scale[2],
    f.pos[0] + rx * x, f.pos[1] + y, f.pos[2] + rz * x,
  );
}

/** Tips an evenly scaled box over, about the world's x and z axes. */
export function tipBox(b: Box, aboutX: number, aboutZ: number): Box {
  const cx = Math.cos(aboutX), sx = Math.sin(aboutX), cz = Math.cos(aboutZ), sz = Math.sin(aboutZ);
  const out = Float64Array.from(b);
  for (const o of [0, 3, 6]) {
    const x = b[o]!;
    const y = b[o + 1]! * cx - b[o + 2]! * sx;
    out[o] = x * cz - y * sz;
    out[o + 1] = x * sz + y * cz;
    out[o + 2] = b[o + 1]! * sx + b[o + 2]! * cx;
  }
  return out;
}
