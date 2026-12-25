import * as THREE from 'three/webgpu';
import {
  abs, attribute, cameraProjectionMatrix, cameraViewMatrix, clamp, color, cos, exp, float, Fn, If, length, max, min, mix,
  positionGeometry, select, sin, smoothstep, texture, varying, varyingProperty, vec2, vec3, vec4,
} from 'three/tsl';
import type { Vec3 } from '../sim/track';
import type { Shader } from '../render/look';
import { noiseTexture } from '../render/noise';

// Everything that burns, glows or streaks. Two batches draw it all: cards are
// round things that always face you, streaks are lines with a hot end.
//
// Both use one blend: what is already there is dimmed by alpha, then the colour
// is added on top. So light (alpha 0) and smoke (alpha 1) share a draw call.

/** What a card shows. */
export const CARD = { fire: 0, smoke: 1, glow: 2, star: 3, ring: 4, mist: 5 } as const;
/** What a streak shows. */
export const STREAK = { hot: 0, comet: 1, soft: 2 } as const;

/** A colour as plain light, so it can go past 1 and glow. */
export type Light = readonly [number, number, number];
export function light(hex: number, power = 1): Light {
  const c = new THREE.Color(hex);
  return [c.r * power, c.g * power, c.b * power];
}

/** Copies of one flat square, each with its own row of numbers. */
class Batch {
  readonly mesh: THREE.Mesh;
  private readonly geometry = new THREE.InstancedBufferGeometry();
  private readonly rows: THREE.InstancedBufferAttribute[];
  private count = 0;

  constructor(scene: THREE.Scene, private readonly max: number, names: readonly string[], material: THREE.Material, order: number) {
    this.geometry.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    this.geometry.setIndex([0, 1, 2, 0, 2, 3]);
    this.rows = names.map((name) => {
      const row = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4).setUsage(THREE.DynamicDrawUsage) as THREE.InstancedBufferAttribute;
      this.geometry.setAttribute(name, row);
      return row;
    });
    this.geometry.instanceCount = 0;
    this.mesh = new THREE.Mesh(this.geometry, material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = order;
    this.mesh.visible = false;
    scene.add(this.mesh);
  }

  begin(): void {
    this.count = 0;
  }

  put(...values: number[]): void {
    if (this.count >= this.max) return;
    const at = this.count++ * 4;
    for (let i = 0; i < values.length; i++) (this.rows[i >> 2]!.array as Float32Array)[at + (i & 3)] = values[i]!;
  }

  end(): void {
    this.geometry.instanceCount = this.count;
    this.mesh.visible = this.count > 0;
    if (this.count > 0) for (const row of this.rows) row.needsUpdate = true;
  }
}

function blended(): THREE.MeshBasicNodeMaterial {
  const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide });
  m.blending = THREE.CustomBlending;
  m.blendSrc = THREE.OneFactor;
  m.blendDst = THREE.OneMinusSrcAlphaFactor;
  return m;
}

/** From soot, through coral and orange, to white hot. Above 1 it glows. */
const flame = (heat: Shader): Shader => {
  const over = (from: number, to: number): Shader => smoothstep(from, to, heat);
  let c: Shader = mix(color(0x2c1628), color(0x8c1f34), over(0.02, 0.2));
  c = mix(c, color(0xff4326).mul(1.5), over(0.18, 0.36));
  c = mix(c, color(0xff8426).mul(2.3), over(0.38, 0.56));
  c = mix(c, color(0xffc04a).mul(3.2), over(0.6, 0.78));
  return mix(c, color(0xfff0c4).mul(6), over(0.86, 1.12));
};

/** Each card: where and how big, its light and strength, then kind, age, seed and turn. */
function cardMaterial(): THREE.Material {
  const m = blended();
  const place: Shader = attribute('place', 'vec4');
  const corner: Shader = positionGeometry.xy;
  const middle: Shader = cameraViewMatrix.mul(vec4(place.xyz, 1));
  // Depth is taken from nearer the camera, so the ground never slices through.
  const near: Shader = float(1).sub(min(place.w.div(middle.z.negate().max(1)), 0.6));
  m.vertexNode = cameraProjectionMatrix.mul(vec4(vec3(middle.xy.add(corner.mul(place.w)), middle.z).mul(near), 1));

  const p: Shader = varying(corner);
  const tint: Shader = varying(attribute('glow', 'vec4'));
  const style: Shader = varying(attribute('style', 'vec4'));
  m.colorNode = Fn(() => {
    const kind = style.x, age = style.y, seed = style.z;
    const c: Shader = cos(style.w), s: Shader = sin(style.w);
    const q: Shader = vec2(p.x.mul(c).sub(p.y.mul(s)), p.x.mul(s).add(p.y.mul(c)));
    const r: Shader = length(p);
    // Read first: a phone may not look up a picture inside a branch.
    const spot = vec2(seed.mul(0.37), seed.mul(0.71));
    const wide: Shader = texture(noiseTexture(), q.mul(0.15).add(spot).add(vec2(0, age.mul(0.06))));
    const fine: Shader = texture(noiseTexture(), q.mul(0.33).add(spot.yx).add(vec2(wide.r.mul(0.08), age.mul(-0.1))));
    // Round lobes with dark creases between them, like real billowing fire.
    const lobes = wide.g.mul(0.6).add(fine.g.mul(0.4));
    const thick = float(1).sub(r.mul(0.92)).sub(float(1).sub(lobes).mul(0.32)).sub(wide.r.sub(0.5).mul(0.5));
    const out: Shader = vec4(0, 0, 0, 0).toVar();

    If(kind.lessThan(0.5), () => {
      // It eats itself away from the outside in, and from every crease.
      const gone = age.mul(age).mul(0.75);
      const solid = smoothstep(gone, gone.add(0.09), thick.add(fine.b.sub(0.5).mul(0.22)));
      const heat = thick.mul(1.15).add(lobes.mul(0.42)).add(fine.r.sub(0.5).mul(0.3)).sub(p.y.mul(0.16)).add(0.22).sub(age.mul(1.35));
      const a = solid.mul(tint.a);
      out.assign(vec4(flame(heat).mul(tint.rgb).mul(a), a.mul(0.92)));
    }).ElseIf(kind.lessThan(1.5), () => {
      const gone = age.mul(0.55);
      const solid = smoothstep(gone, gone.add(0.4), thick.add(0.1));
      const lit = smoothstep(0.1, 1, p.y.mul(0.55).add(lobes.mul(0.9)).sub(0.05));
      const ember = float(1).sub(age).pow(5).mul(float(1).sub(lobes)).mul(1.8);
      const a = solid.mul(tint.a);
      out.assign(vec4(mix(color(0x23152c), color(0x8d6283), lit).mul(tint.rgb).add(color(0xff5a30).mul(ember)).mul(a) as Shader, a));
    }).ElseIf(kind.lessThan(2.5), () => {
      const k = clamp(float(1).sub(r), 0, 1);
      out.assign(vec4(tint.rgb.mul(k.mul(k).mul(tint.a)), 0));
    }).ElseIf(kind.lessThan(3.5), () => {
      // A white heart with long uneven spikes.
      const ray = (x: Shader, y: Shader): Shader => exp(abs(x).mul(-26)).mul(exp(abs(y).mul(-3.4)));
      const slant = vec2(q.x.add(q.y), q.x.sub(q.y)).mul(0.707);
      const k = exp(r.mul(-7)).mul(1.6).add(ray(q.x, q.y)).add(ray(q.y, q.x).mul(0.7)).add(ray(slant.x, slant.y).mul(0.35)).mul(smoothstep(1, 0.5, r));
      out.assign(vec4(tint.rgb.mul(k.mul(tint.a)), clamp(k, 0, 1).mul(tint.a).mul(0.5)));
    }).ElseIf(kind.greaterThan(4.5), () => {
      // Spray and low cloud: soft lobes, pink where the light lands on top.
      const solid = smoothstep(0, 0.34, thick.add(0.06).sub(age.mul(0.3)));
      const lit = smoothstep(0.15, 0.95, p.y.mul(0.5).add(wide.r.mul(0.5).add(lobes.mul(0.35))).add(0.1));
      const a = solid.mul(tint.a);
      out.assign(vec4(mix(color(0x80698f), color(0xf0bcc6), lit).mul(tint.rgb).mul(a) as Shader, a));
    }).Else(() => {
      // A thin shell of light, torn by the noise, with a faint push of air inside.
      const w = mix(float(0.075), float(0.022), age);
      const off = r.sub(0.88).div(w);
      const shell = exp(off.mul(off).negate()).mul(wide.r.mul(1.3).add(0.25));
      const air = smoothstep(0.35, 0.88, r).mul(smoothstep(0.9, 0.86, r)).mul(0.1);
      out.assign(vec4(tint.rgb.mul(shell.add(air).mul(tint.a)), shell.mul(tint.a).mul(0.35)));
    });
    return out;
  })();
  return m;
}

/** Each streak: its tail and tail width, its head and head width, its light and strength, then kind and seed. */
function streakMaterial(): THREE.Material {
  const m = blended();
  const from: Shader = attribute('tail', 'vec4');
  const to: Shader = attribute('head', 'vec4');
  const corner: Shader = positionGeometry.xy;
  const place: Shader = varyingProperty('vec3', 'streakPlace');

  m.vertexNode = Fn(() => {
    // Turned to face you in screen space, with a round end past each point.
    const a: Shader = cameraViewMatrix.mul(vec4(from.xyz, 1)).xyz.toVar();
    const b: Shader = cameraViewMatrix.mul(vec4(to.xyz, 1)).xyz.toVar();
    // Cut off anything behind the lens, or it would turn inside out.
    const near = float(-0.6);
    const along = b.z.sub(a.z);
    const cut = near.sub(a.z).div(select(abs(along).lessThan(0.0001), float(0.0001), along));
    const meet = mix(a, b, clamp(cut, 0, 1)).toVar();
    a.assign(select(a.z.greaterThan(near), meet, a));
    b.assign(select(b.z.greaterThan(near), meet, b));
    const line: Shader = b.xy.div(b.z.negate()).sub(a.xy.div(a.z.negate()));
    const long = length(line);
    const way = select(long.greaterThan(0.00001), line.div(max(long, 0.00001)), vec2(0, 1));
    const side = vec2(way.y.negate(), way.x);
    const head = corner.y.greaterThan(0);
    const end: Shader = select(head, b, a);
    // Never thinner than about a pixel, so far shots don't flicker.
    const w = max(select(head, to.w, from.w), end.z.mul(-0.0022));
    const mean = max(max(from.w, to.w), min(a.z, b.z).mul(-0.0022));
    const reach = long.mul(max(a.z, b.z).negate()).div(mean);
    place.assign(vec3(corner.x, select(head, reach.add(1), float(-1)), reach));
    return cameraProjectionMatrix.mul(vec4(end.xy.add(way.mul(corner.y).add(side.mul(corner.x)).mul(w)), min(end.z, near), 1));
  })();

  const tint: Shader = varying(attribute('glow', 'vec4'));
  const style: Shader = varying(attribute('style', 'vec4'));
  m.colorNode = Fn(() => {
    const u = place.x, v = place.y, reach = max(place.z, 0.001);
    const t = clamp(v.div(reach), 0, 1);
    // 0 on the line, 1 at its rounded edge.
    const off = max(max(v.sub(reach), v.negate()), 0);
    const d: Shader = length(vec2(u, off));
    const grain: Shader = texture(noiseTexture(), vec2(u.mul(0.09).add(style.y), v.mul(0.035).sub(style.z)));
    const out: Shader = vec4(0, 0, 0, 0).toVar();
    If(style.x.lessThan(0.5), () => {
      const taper = t.mul(0.75).add(0.25);
      const x = d.div(taper);
      const core = smoothstep(0.3, 0.16, x).mul(t.mul(0.7).add(0.3));
      const sheath = exp(x.mul(x).mul(-4.5)).mul(smoothstep(1, 0.7, d)).mul(t);
      const a = tint.a;
      out.assign(vec4(tint.rgb.mul(sheath).add(mix(tint.rgb, vec3(1, 1, 1).mul(max(tint.r, max(tint.g, tint.b))), 0.75).mul(core.mul(1.8))).mul(a), clamp(core.add(sheath.mul(0.55)), 0, 1).mul(a)));
    }).ElseIf(style.x.lessThan(1.5), () => {
      // A dark halo first, so the hot part shows on a bright sky too.
      const x = d.div(t.mul(0.72).add(0.28));
      const flicker = grain.r.sub(0.5).mul(float(1).sub(t)).mul(0.9);
      const halo = smoothstep(1, 0.62, d).mul(t.mul(t)).mul(0.72);
      const body = smoothstep(0.66, 0.56, x.add(flicker)).mul(smoothstep(0, 0.35, t));
      const heart = smoothstep(0.27, 0.17, x).mul(smoothstep(0.45, 0.9, t));
      const skin = mix(color(0xd3122e).mul(1.3), color(0xff3d2a).mul(3.4), t.mul(t));
      const hot = mix(skin, vec3(4.2, 3.2, 2.6), heart);
      out.assign(vec4(mix(color(0x1d0716), hot, body).mul(max(halo, body)).mul(tint.a) as Shader, max(halo, body).mul(tint.a)));
    }).Else(() => {
      const a = float(1).sub(d.mul(d)).max(0).mul(grain.r.mul(1.1).add(0.15)).mul(mix(style.w, float(1), t)).mul(tint.a);
      out.assign(vec4(tint.rgb.mul(a), a.mul(0.8)));
    });
    return out;
  })();
  return m;
}

/** Draws every flame, glow, spark, tracer and curl of smoke in two draw calls. */
export class Fire {
  private readonly cards: Batch;
  private readonly streaks: Batch;

  constructor(scene: THREE.Scene) {
    this.cards = new Batch(scene, 520, ['place', 'glow', 'style'], cardMaterial(), 2);
    this.streaks = new Batch(scene, 900, ['tail', 'head', 'glow', 'style'] /* Not `from`: WebGPU reserves that word. */, streakMaterial(), 3);
  }

  begin(): void {
    this.cards.begin();
    this.streaks.begin();
  }

  /** `at` is relative to the origin. `turn` and `seed` make each one different. */
  card(kind: number, at: Vec3, size: number, glow: Light, power: number, age = 0, seed = 0, turn = 0): void {
    this.cards.put(at[0], at[1], at[2], size, glow[0], glow[1], glow[2], power, kind, age, seed, turn);
  }

  /** `old` is how much of a soft streak's tail still shows. */
  streak(kind: number, tail: Vec3, head: Vec3, thinEnd: number, thickEnd: number, glow: Light, power: number, seed = 0, old = 1, slide = 0): void {
    this.streaks.put(tail[0], tail[1], tail[2], thinEnd, head[0], head[1], head[2], thickEnd, glow[0], glow[1], glow[2], power, kind, seed, slide, old);
  }

  end(): void {
    this.cards.end();
    this.streaks.end();
  }
}
