import * as THREE from 'three/webgpu';
import { abs, atan, cameraPosition, clamp, color, cos, dot, exp, float, Fn, fract, max, mix, normalize, positionLocal, positionWorld, sin, smoothstep, step, texture, time, uniform, uv, vec2, vec3, vec4 } from 'three/tsl';
import type { Shader } from '../render/look';
import { noiseTexture } from '../render/noise';

// The sky and the air. Everything far away melts into `airAt`, so stone, water
// and sky always belong to one picture.

/** Light comes low from the moon's side, over your right shoulder as you start. */
export const KEY = new THREE.Vector3(0.62, 0.62, 0.48).normalize();
export const key: Shader = uniform(KEY);
export const FAR = 1050;
/** Where the ship is on the map, so mist and ripples stay put while you fly. */
export const origin = uniform(new THREE.Vector2());
const onMap = (at: Shader): Shader => at.xz.mul(vec2(1, -1)).add(origin);
const mixAlpha = (c: Shader, a: Shader): Shader => vec4(c, clamp(a, 0, 1));


/** Violet above, pink and glowing at the horizon, warmest behind the tower side. */
export const airAt: (d: Shader) => Shader = Fn(([way]: Shader[]) => {
  const d = normalize(way) as Shader, up = abs(d.y) as Shader;
  const warm = smoothstep(-0.5, 1, d.z.negate()) as Shader;
  const low = mix(color(0x9d8cb4), color(0xdf9fb4), warm) as Shader;
  const middle = mix(color(0x64618c), color(0x8a7098), warm) as Shader;
  const sky = mix(low, middle, smoothstep(0.015, 0.2, up)) as Shader;
  return mix(sky, mix(color(0x41446c), color(0x292c4a), smoothstep(0.42, 0.9, up)), smoothstep(0.14, 0.52, up));
});

/** Air thickens with distance, and glowing mist lies on the water in drifts. */
export const inAir = (paint: Shader, at: Shader = positionWorld): Shader => {
  const from = at.sub(cameraPosition) as Shader, away = from.length() as Shader;
  const drift: Shader = texture(noiseTexture(), onMap(at).mul(7 / 4096).add(vec2(at.y.mul(0.004), time.mul(0.003))));
  const lie = smoothstep(34, -6, abs(at.y).sub(drift.r.mul(34).sub(12))) as Shader;
  const thick = float(1).sub(exp(away.div(-560).mul(away.div(560).add(0.08)))) as Shader;
  const mist = lie.mul(smoothstep(110, 460, away)).mul(0.78) as Shader;
  const air = airAt(vec3(from.x, max(abs(from.y).mul(0.6), 1), from.z)) as Shader;
  return mix(paint, air.mul(mist.mul(0.12).add(1)), clamp(max(thick, mist), 0, 1));
};

/** Painted cumulus: soft masses with one lit edge, never a blur. */
const billow = (d: Shader, wide: number, tall: number, slide: number, from: number, to: number, thin = 0.62): [Shader, Shader] => {
  const around = atan(d.x, d.z.negate()).div(6.28319) as Shader;
  const p = vec2(around.mul(wide).add(slide), d.y.mul(tall)) as Shader;
  const warp: Shader = texture(noiseTexture(), p.mul(2.7).add(0.3));
  const q = p.add(vec2(warp.r, warp.a.mul(0.4)).sub(0.4).mul(0.055)) as Shader;
  const n: Shader = texture(noiseTexture(), q), lit: Shader = texture(noiseTexture(), q.add(vec2(0.022, 0.03)));
  const puff = n.r.mul(0.72).add(warp.r.mul(0.28)) as Shader;
  const band = smoothstep(from, from + 0.05, d.y).mul(smoothstep(to, to * 0.45, d.y)) as Shader;
  const edge = float(thin).sub(band.mul(0.24)) as Shader;
  return [smoothstep(edge, edge.add(0.055), puff).mul(smoothstep(0, 0.2, band)), smoothstep(-0.02, 0.13, n.r.sub(lit.r).add(d.y.mul(0.1)))];
};

/** How high the painted band of cloud reaches, as the height of a direction. */
const BAND = 0.66;

/**
 * Cloud banks and far broken cliffs, painted once onto one long picture. They
 * never change, so there is no reason to work them out again for every frame.
 */
export class Panorama {
  readonly target = new THREE.RenderTarget(4096, 1024, { depthBuffer: false });
  private painted = false;

  constructor() {
    this.target.texture.wrapS = THREE.RepeatWrapping;
  }

  paint(renderer: THREE.WebGPURenderer): void {
    if (this.painted) return;
    this.painted = true;
    const m = new THREE.NodeMaterial();
    m.depthTest = m.depthWrite = false;
    m.fragmentNode = Fn(() => {
      const spot = uv() as Shader, around = spot.x.mul(6.28319) as Shader, y = spot.y.mul(BAND) as Shader, flat = y.mul(y).oneMinus().sqrt() as Shader;
      const d = vec3((sin(around) as Shader).mul(flat), y, (cos(around) as Shader).mul(flat).negate()) as Shader, noise = noiseTexture();
      // Colour already weighed by how much it covers, so layers add up simply.
      let sum = vec4(0) as Shader;
      const over = (c: Shader, a: Shader): void => { sum = sum.mul(a.oneMinus()).add(vec4(c.mul(a), a)); };
      const [high, highLit] = billow(d, 3, 1.5, 0.1, 0.1, 0.62);
      over(mix(color(0x4c4c72), color(0xb193b4), highLit), high.mul(0.8));
      // Far towers and broken cliffs, paler the further they are.
      for (const [i, [count, tall, base]] of ([[150, 0.13, 0.012], [90, 0.11, 0.004]] as const).entries()) {
        const u = spot.x.mul(count) as Shader, cell = u.floor() as Shader;
        const pick: Shader = texture(noise, vec2(cell.mul(0.0371).add(i * 0.3), 0.37 + i * 0.2)), land: Shader = texture(noise, vec2(spot.x.mul(4), 0.1 + i * 0.41));
        const thin = smoothstep(0.5, 0.34, abs(fract(u).sub(0.5)).add(y.mul(1.1))) as Shader;
        const cliff = smoothstep(0.42, 0.47, land.r).mul(0.035).add(smoothstep(0.58, 0.63, land.r).mul(0.04)) as Shader;
        const crest = max(cliff, smoothstep(0.5, 0.95, pick.a).mul(tall).mul(thin)).add(base) as Shader;
        const tint = mix(airAt(d), color([0x8b6f9e, 0x6a5688][i]!), 0.42 + i * 0.2) as Shader;
        over(mix(airAt(d), tint, smoothstep(-0.02, 0.07, y)), smoothstep(crest.add(0.0018), crest, y));
      }
      const [low, lowLit] = billow(d, 4, 2, 0.45, -0.03, 0.36, 0.57);
      over(mix(color(0x7d6b95), color(0xf0b4b6), lowLit), low.mul(0.92));
      // Square root keeps the dark tones smooth in a small file.
      return vec4(sum.rgb.sqrt(), sum.a);
    })();
    const quad = new THREE.QuadMesh(m), before = renderer.getRenderTarget(), space = renderer.outputColorSpace;
    renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
    renderer.setRenderTarget(this.target);
    quad.render(renderer);
    renderer.setRenderTarget(before);
    renderer.outputColorSpace = space;
    m.dispose();
  }
}

export function dome(panorama: Panorama): THREE.Mesh {
  const m = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide, fog: false, depthWrite: false });
  m.colorNode = Fn(() => {
    const real = normalize(positionLocal) as Shader;
    // Below the horizon is the same sky again. The water shows it.
    const d = vec3(real.x, abs(real.y), real.z) as Shader, noise = noiseTexture();
    let sky = airAt(d) as Shader;
    const around = atan(d.x, d.z.negate()) as Shader;
    const star: Shader = texture(noise, vec2(around.mul(3.1), d.y.mul(9)));
    sky = sky.add(vec3(1, 0.95, 1).mul(smoothstep(0.95, 1, star.a).mul(smoothstep(0.3, 0.7, d.y)).mul(0.9)));

    // One enormous pale moon with a bright limb, and a small one beside it.
    const world = (x: number, y: number, z: number, size: number, glow: number): void => {
      const at = new THREE.Vector3(x, y, z).normalize();
      const right = new THREE.Vector3().crossVectors(at, new THREE.Vector3(0, 1, 0)).normalize(), up = new THREE.Vector3().crossVectors(right, at);
      const f = vec2(dot(d, vec3(right)), dot(d, vec3(up))).div(size) as Shader;
      const r = f.length().add(step(dot(d, vec3(at)), 0).mul(9)) as Shader;
      const face: Shader = texture(noise, f.mul(0.24).add(0.13));
      const limb = smoothstep(0.8, 1, r).mul(smoothstep(0.35, -0.9, f.x.add(f.y.mul(0.35)))) as Shader;
      const body = mix(color(0x555878), color(0x8582a4), smoothstep(0.44, 0.54, face.r.mul(0.8).add(face.a.mul(0.2)))) as Shader;
      const edge = smoothstep(0.86, 0.99, r).mul(smoothstep(0.1, -0.8, f.x.add(f.y.mul(0.35)))) as Shader;
      const lit = body.mul(limb.mul(0.55).add(0.8)).add(color(0xfbe3ea).mul(edge.mul(glow))) as Shader;
      sky = mix(sky, mix(sky, lit, mix(float(0.7), float(1), limb)), smoothstep(1.006, 0.994, r));
      sky = sky.add(color(0xe9c8e0).mul(exp(r.sub(1).max(0).mul(-7)).mul(smoothstep(0.99, 1.01, r)).mul(smoothstep(0.6, -0.8, f.x)).mul(0.16 * glow)));
    };
    world(0.4, 0.5, -1, 0.42, 0.75);
    world(0.42, 0.74, -1, 0.034, 0.5);
    world(-1, 0.42, 0.7, 0.2, 0.7);

    // Broken rings of something vast, crossing the whole sky.
    const ribbon = (nx: number, ny: number, nz: number, wide: number, c: number, power: number): void => {
      const off = dot(d, vec3(new THREE.Vector3(nx, ny, nz).normalize())) as Shader;
      const band = smoothstep(wide, wide * 0.86, abs(off)) as Shader;
      const lip = smoothstep(wide * 0.7, wide * 0.9, off).mul(band) as Shader;
      sky = mix(sky, mix(color(c), color(0xf6b9bf), lip.mul(0.75)), band.mul(star.r.mul(0.4).add(0.6)).mul(smoothstep(0.05, 0.3, d.y)).mul(power));
    };
    ribbon(0.82, 0.62, -0.1, 0.03, 0x8d5a86, 0.72);
    ribbon(-0.5, 0.74, -0.62, 0.018, 0xa8688c, 0.6);

    const far: Shader = texture(panorama.target.texture, vec2(around.div(6.28319), d.y.div(BAND).clamp(0.001, 0.999)));
    return sky.mul(far.a.oneMinus()).add(far.rgb.mul(far.rgb));
  })();
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(1500, 32, 24), m);
  mesh.frustumCulled = false;
  // Last of the solid things, so nothing is painted where stone will cover it.
  mesh.renderOrder = 5;
  return mesh;
}

/** Still water. Everything under it is a true mirror image, dimmed and rippled here. */
export function water(): THREE.Mesh {
  const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false });
  m.colorNode = Fn(() => {
    const at = positionWorld as Shader, from = at.sub(cameraPosition) as Shader, away = from.length() as Shader;
    const map = onMap(at) as Shader;
    const a: Shader = texture(noiseTexture(), map.mul(45 / 4096).add(vec2(time.mul(0.012), time.mul(0.007))));
    const b: Shader = texture(noiseTexture(), map.mul(192 / 4096).add(vec2(time.mul(-0.01), time.mul(0.017))));
    const c: Shader = texture(noiseTexture(), map.mul(10 / 4096));
    const steep = clamp(from.y.negate().div(away), 0, 1) as Shader;
    // Dark where you look down into it, pale where it catches the sky.
    const deep = mix(color(0x46436a), color(0x2b2946), smoothstep(0.35, 0.65, c.r)) as Shader;
    const pale = mix(color(0xd9a9c4), color(0xf4d0d8), b.r) as Shader;
    const wave = smoothstep(0.52, 0.68, a.r.mul(0.6).add(b.r.mul(0.4))).mul(smoothstep(320, 40, away)) as Shader;
    // Bright smears, always running towards you, as on wet glass.
    const way = normalize(from.xz) as Shader, run = vec2(dot(from.xz, vec2(way.y.negate(), way.x)), 0) as Shader;
    const turn = atan(way.x, way.y.negate()) as Shader;
    const smear: Shader = texture(noiseTexture(), vec2(turn.mul(6), away.mul(0.004).add(run.x)));
    const line = smoothstep(0.6, 0.78, smear.r.mul(0.7).add(a.r.mul(0.35))).mul(smoothstep(900, 90, away)) as Shader;
    const paint = mix(deep, pale, clamp(wave.mul(0.2).add(line.mul(0.55)), 0, 1)) as Shader;
    const cover = mix(float(0.24), float(0.72), smoothstep(0.02, 0.5, steep)).add(wave.mul(0.08)).add(line.mul(0.2)) as Shader;
    const far = smoothstep(80, 620, away) as Shader;
    return mix(mixAlpha(paint, cover), mixAlpha(inAir(paint), max(cover, 0.62)), far);
  })();
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(3000, 3000).rotateX(-Math.PI / 2), m);
  mesh.frustumCulled = false;
  mesh.renderOrder = -2;
  return mesh;
}
