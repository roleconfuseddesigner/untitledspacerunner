import * as THREE from 'three/webgpu';
import { abs, attribute, color, exp, float, Fn, length, max, mix, positionLocal, positionView, sin, smoothstep, texture, time, uniform, vec2, vec3, vec4 } from 'three/tsl';
import type { Vec3 } from '../sim/track';
import { PALETTE } from './look';
import { noiseTexture } from './noise';

const POINTS = 30;
/** Half the ribbon's width in metres. It widens from the engine to the far end. */
const width = (along: number): number => 0.62 + 1.5 * along;

export interface TrailPoint {
  centre: Vec3;
  right: Vec3;
}

/**
 * One engine's beam: a white-hot core, a crimson body and a soft glow. All of
 * it is one flat ribbon, painted across its width by the shader, so the beams
 * never stack up see-through layers.
 */
export class Trail {
  static readonly points = POINTS;
  readonly group = new THREE.Group();
  private readonly position = new THREE.BufferAttribute(new Float32Array(POINTS * 6), 3);
  /** Metres flown, so the streaks run only when the ship does. */
  private readonly flown = uniform(0);
  private last: Vec3 | null = null;
  /** Where the flame leaves the engine. */
  private readonly from = uniform(new THREE.Vector3());

  private readonly dye = uniform(new THREE.Vector3(1, 1, 1));
  private readonly dyed = uniform(0);
  /** Another colour for the drawn flame. 0 is its own. */
  colour(c: number): void {
    this.dyed.value = c ? 1 : 0;
    const { r, g, b } = new THREE.Color(c || 0xffffff);
    (this.dye.value as THREE.Vector3).set(r, g, b);
  }

  /** `drawn` is torn painted flame instead of a clean beam. */
  constructor(private readonly drawn = false) {
    const geometry = new THREE.BufferGeometry();
    const place = new Float32Array(POINTS * 4);
    const index: number[] = [];
    for (let i = 0; i < POINTS; i++) {
      const along = i / (POINTS - 1);
      place.set([-width(along), along, width(along), along], i * 4);
      if (i > 0) index.push(i * 2 - 2, i * 2 - 1, i * 2, i * 2 - 1, i * 2 + 1, i * 2);
    }
    this.position.setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('position', this.position);
    geometry.setAttribute('place', new THREE.BufferAttribute(place, 2));
    geometry.setIndex(index);
    const mesh = new THREE.Mesh(geometry, drawn ? this.flame() : this.material());
    mesh.frustumCulled = false;
    mesh.renderOrder = 1;
    this.group.add(mesh);
  }

  update(points: readonly TrailPoint[], origin: Vec3): void {
    const a = this.position.array as Float32Array;
    points.forEach(({ centre, right }, i) => {
      const w = width(i / (POINTS - 1)) * (this.drawn ? 1.7 : 1);
      for (let k = 0; k < 3; k++) {
        a[i * 6 + k] = centre[k]! - origin[k]! - right[k]! * w;
        a[i * 6 + 3 + k] = centre[k]! - origin[k]! + right[k]! * w;
      }
    });
    this.position.needsUpdate = true;
    const from = points[0]!.centre;
    (this.from.value as THREE.Vector3).set(from[0] - origin[0], from[1] - origin[1], from[2] - origin[2]);
    const l = this.last ?? origin;
    // Slower than the ship really flies: at full speed the streaks would strobe.
    const moved = Math.hypot(origin[0] - l[0], origin[1] - l[1], origin[2] - l[2]);
    this.flown.value = (this.flown.value + Math.min(moved, 5) * 0.12) % 1000;
    this.last = [...origin];
  }

  private flame(): THREE.Material {
    const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false });
    m.colorNode = Fn(() => {
      // Real metres across and behind the engine, so the tears keep their size at any speed.
      const place = attribute<'vec2'>('place', 'vec2'), x = place.x.mul(1.05), back = length(positionLocal.sub(this.from)), run = time.mul(3.1);
      const lick = texture(noiseTexture(), vec2(x.mul(0.13).add(0.3), back.mul(0.036).sub(run.mul(0.5)))) as unknown as ReturnType<typeof vec4>;
      const fine = texture(noiseTexture(), vec2(x.mul(0.34), back.mul(0.09).sub(run))) as unknown as ReturnType<typeof vec4>;
      const half = smoothstep(0, 16, back).mul(0.95).add(0.24), torn = lick.r.sub(0.5).mul(2).add(fine.r.sub(0.5).mul(1.2)).mul(smoothstep(0.5, 7, back));
      // How far in from the ragged edge. Three flat colours, each cut clean.
      const inside = half.sub(abs(x)).div(half).add(torn), cooling = exp(back.mul(-0.42));
      const body = smoothstep(0.02, 0.1, inside), mid = smoothstep(0.42, 0.48, inside), core = smoothstep(0.8, 0.86, inside.add(cooling.mul(0.4)));
      const own = mix(mix(color(0xcf6470), color(0xff9c90), mid), mix(color(0xffc8b8), vec3(1.7, 1.35, 1.2), cooling), core);
      const dye = this.dye, paint = mix(own, mix(mix(dye.mul(0.72), mix(dye, vec3(1), 0.3), mid), mix(mix(dye, vec3(1), 0.65), vec3(1.6), cooling), core), this.dyed);
      const glow = exp(max(abs(x).sub(0.2), 0).mul(-4)).mul(cooling).mul(0.5);
      const gone = smoothstep(11, 27, back.add(lick.r.sub(0.5).mul(13))).oneMinus();
      // It thins out right in front of your eyes, so it never hides the way.
      const clear = smoothstep(3, 9, positionView.z.negate());
      return vec4(paint, max(body.mul(gone).mul(0.9), glow).mul(clear));
    })();
    return m;
  }

  private material(): THREE.Material {
    const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false });
    m.colorNode = Fn(() => {
      // Metres from the middle, and 0 to 1 along the length. Real metres keep
      // the lines straight where the ribbon widens.
      const place = attribute<'vec2'>('place', 'vec2');
      const along = place.y;
      const x = abs(place.x);
      const half = along.mul(0.8).add(0.18);
      const across = x.div(half);

      const body = smoothstep(0.95, 1.05, across).oneMinus();
      const glow = exp(max(x.sub(half), 0).mul(-6)).mul(smoothstep(0.5, 1, x.div(along.mul(1.5).add(0.62))).oneMinus()).mul(0.4);
      // White at the engine, cooling to coral and then crimson.
      const cooling = exp(along.mul(-11));
      const heat = exp(across.mul(across).mul(-8)).mul(cooling.mul(0.5).add(0.5));
      const pulse = sin(along.mul(30).sub(this.flown)).mul(0.08).add(1);
      const deep = mix(color(0xe01a45), color(PALETTE.crimson), cooling);
      const warm = mix(deep, color(0xff8a86), smoothstep(0, 0.42, heat.mul(pulse)));
      const hot = mix(warm, mix(color(0xff9f9a), vec3(1, 0.96, 0.93), cooling), smoothstep(0.36, 0.75, heat.mul(pulse)));

      // Fine bright lines run beside the core and just outside the body.
      const thin = (at: number, thick: number) => smoothstep(thick * 0.4, thick, abs(place.x.div(half).sub(at))).oneMinus();
      const lines = max(max(thin(0.82, 0.05), thin(-0.74, 0.035)).mul(0.8), max(thin(-1.32, 0.05), thin(1.6, 0.04)).mul(0.6));
      const paint = mix(hot, color(0xffa39f), lines.mul(0.65));

      // Further back the beam breaks up into streaks.
      const gaps = sin(place.x.div(half).mul(23)).mul(sin(place.x.div(half).mul(9).add(1.3))).mul(0.5).add(0.5);
      const broken = smoothstep(0.12, 0.7, along).mul(gaps).mul(0.85);
      const fade = float(1).sub(along).pow(1.3);
      return vec4(paint, max(max(body.mul(0.9), glow), lines.mul(0.6)).mul(fade).mul(float(1).sub(broken)));
    })();
    return m;
  }
}
