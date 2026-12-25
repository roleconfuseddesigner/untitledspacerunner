import * as THREE from 'three/webgpu';
import {
  asin, atan, attribute, cameraPosition, clamp, color, dot, float, max, mix, normalize, positionLocal,
  positionWorld, smoothstep, sqrt, texture, uniform, varying, vec2, vec3,
} from 'three/tsl';
import { Rng } from '../sim/rng';
import { BANK, bankTexture, celCloud, CloudSea, Puffs, seaTexture } from './clouds';
import { PALETTE, skyColour, skySun, SUN_DIRECTION, type Shader } from './look';

/**
 * How much of each turn the sky follows, 0 to 1. At 0 the moon would slide out
 * of the narrow picture. At 1 it would look stuck to the screen.
 */
const FOLLOW = 0.55;

const degrees = Math.PI / 180;

/** The great moon: right of ahead, above the horizon, and radius, in degrees. */
const MOON = [11.5, 16.5, 10] as const;

/** A direction in the sky. Angles are in degrees: right of ahead, and above the horizon. */
function towards(across: number, up: number): THREE.Vector3 {
  const a = across * degrees, u = up * degrees;
  return new THREE.Vector3(Math.sin(a) * Math.cos(u), Math.sin(u), -Math.cos(a) * Math.cos(u));
}

/** A ball far away, drawn flat onto the sky. `spot` is -1 to 1 across its face. */
function disc(d: Shader, across: number, up: number, radius: number): { spot: Shader; r: Shader; face: Shader } {
  const centre = towards(across, up);
  const right = new THREE.Vector3().crossVectors(centre, THREE.Object3D.DEFAULT_UP).normalize();
  const above = new THREE.Vector3().crossVectors(right, centre);
  const size = Math.sin(radius * degrees);
  const spot = vec2(dot(d, vec3(right)), dot(d, vec3(above))).div(size) as Shader;
  const r = spot.length();
  return { spot, r, face: vec3(spot, sqrt(max(float(1).sub(r.mul(r)), 0))) };
}

/**
 * Everything too far away to reach. The sun, moons and horizon clouds are
 * worked out in one pass over the dome, so they cost no extra layers.
 */
export class Sky {
  private readonly far = new THREE.Group();
  private readonly sea = new CloudSea();
  private readonly puffs = new Puffs();
  private readonly drift = uniform(0);
  private readonly up = new THREE.Vector3(0, 1, 0);
  private time = 0;
  private travelled = 0;
  private x = 0;
  private z = 0;

  constructor(scene: THREE.Scene) {
    const m = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide, fog: false, depthWrite: false, depthTest: false });
    m.colorNode = this.paintDome();
    const dome = new THREE.Mesh(new THREE.SphereGeometry(500, 48, 32), m);
    dome.renderOrder = -10;

    // Drawn straight after the dome, so everything in the world covers it.
    const line = new THREE.MeshBasicNodeMaterial({ fog: false, depthWrite: false, depthTest: false, blending: THREE.CustomBlending });
    line.colorNode = attribute('tint', 'vec4') as Shader;
    const ring = new THREE.Mesh(ringAndStars(), line);
    ring.renderOrder = -9;

    for (const mesh of [dome, ring]) mesh.frustumCulled = false;
    this.far.add(dome, ring);
    scene.add(this.far, this.sea.mesh, this.puffs.mesh);
  }

  private paintDome(): Shader {
    const d = normalize(positionLocal) as Shader;
    const across = varying(atan(positionLocal.x, positionLocal.z.negate())) as Shader;
    const up = varying(asin(clamp(normalize(positionLocal).y, -1, 1))) as Shader;
    const base = skyColour(positionWorld.sub(cameraPosition));
    const noise = seaTexture();
    const sun = SUN_DIRECTION;
    const nearSun = clamp(dot(d, vec3(sun)), 0, 1) as Shader;
    const fourth = nearSun.mul(nearSun).mul(nearSun).mul(nearSun);
    const warm = fourth.mul(fourth).mul(fourth);

    // Long thin streaks of high cloud, pink from below.
    const streak = (texture(noise, vec2(across.mul(0.55).add(this.drift.mul(0.4)), up.mul(3.4).add(across.mul(0.35)))) as Shader).a;
    const streaks = smoothstep(0.56, 0.62, streak).mul(0.5).add(smoothstep(0.66, 0.7, streak).mul(0.5))
      .mul(smoothstep(0.03, 0.12, up)).mul(smoothstep(0.42, 0.2, up));
    let sky = mix(base, mix(color(0xb98abf), color(0xffc3a0), warm), streaks.mul(0.42)) as Shader;

    // The sun: a hard bright core inside two soft rings of light.
    const fromSun = sqrt(nearSun.oneMinus().mul(2)).div(degrees);
    sky = sky.add(color(0xffb98a).mul(smoothstep(9, 1.2, fromSun).pow(2).mul(0.55)));
    sky = mix(sky, color(0xfff3dc), smoothstep(1.62, 1.5, fromSun));

    // The great moon. Its foot dissolves into the dusk.
    const moon = disc(d, ...MOON);
    const bulge = moon.spot.mul(moon.face.z.oneMinus().mul(0.5).add(0.75)) as Shader;
    const bands = (texture(noise, vec2(bulge.x.mul(0.1).add(bulge.y.mul(0.05)).add(0.13), bulge.y.mul(0.46).sub(bulge.x.mul(0.2)))) as Shader).a;
    const lightOnMoon = dot(moon.face, vec3(new THREE.Vector3(-0.78, 0.28, 0.42).normalize())).add(bands.sub(0.5).mul(0.22)) as Shader;
    const day = smoothstep(0, 0.05, lightOnMoon).mul(0.45).add(smoothstep(0.36, 0.42, lightOnMoon).mul(0.55)) as Shader;
    const marks = smoothstep(0.5, 0.55, bands).mul(0.5).add(smoothstep(0.62, 0.66, bands).mul(0.5));
    const surface = mix(
      mix(color(0x5d609c), color(0x545594), marks),
      mix(color(0xdcc4dc), color(0xb79ac6), marks), day,
    );
    const limb = smoothstep(0.9, 0.985, moon.r).mul(smoothstep(-0.1, 0.35, lightOnMoon));
    const moonShown = smoothstep(1.004, 0.992, moon.r).mul(smoothstep(0.11, 0.26, up)).mul(day.mul(0.35).add(0.6));
    sky = mix(sky, mix(surface, color(0xfff1ea), limb), moonShown);

    const small = disc(d, -6, 19, 1.3);
    const smallDay = smoothstep(0.02, 0.1, dot(small.face, vec3(new THREE.Vector3(-0.78, 0.3, -0.22).normalize())));
    sky = mix(sky, mix(color(0x6a6ba6), color(0xf6dfe4), smallDay), smoothstep(1.03, 0.95, small.r).mul(0.85));

    // Two rows of cumulus. The far one is half lost in the haze.
    const bank = bankTexture(Math.atan2(sun.x, -sun.z), Math.asin(sun.y));
    const u = across.div(BANK.width).add(0.5);
    const v = up.sub(BANK.low).div(BANK.high - BANK.low);
    const back = texture(bank, vec2(u.add(this.drift.mul(0.35)), v)) as Shader;
    const front = texture(bank, vec2(u.sub(this.drift), v)) as Shader;
    const sinking = smoothstep(-0.02, 0.11, up);
    const lit = mix(color(0xf2a9b0), color(0xffd9b0), warm);
    const backPaint = celCloud(back.g, color(0x8d79b4), color(0xc48db4), lit);
    sky = mix(sky, backPaint, smoothstep(0.46, 0.54, back.r).mul(sinking).mul(0.62));
    const frontPaint = celCloud(front.a, mix(color(0x6a5c9c), color(0x9a6f9e), warm), mix(color(0xa877a8), color(0xe08f98), warm), lit);
    // A thin bright line where the sun catches the outline.
    const outline = smoothstep(0.86, 0.6, front.b).mul(smoothstep(0.5, 0.62, front.a));
    const frontColour = mix(frontPaint, mix(color(0xffcdb8), color(PALETTE.sun), warm), outline.mul(0.8));
    return mix(sky, frontColour, smoothstep(0.46, 0.54, front.b).mul(sinking.mul(0.94)));
  }

  /** `heading` is the camera's yaw in radians. `time` is run time in seconds. */
  update(camera: THREE.Camera, heading: number, time: number): void {
    const turn = heading * FOLLOW;
    this.far.position.copy(camera.position);
    this.far.rotation.y = -turn;
    (skySun.value as THREE.Vector3).copy(SUN_DIRECTION).applyAxisAngle(this.up, -turn);
    this.drift.value = time * 0.00016;

    if (time < this.time) this.travelled = this.x = this.z = 0;
    // The sky isn't told how far the ship has flown, so it works it out from
    // the usual speeds. Nothing in the clouds lines up with the track.
    const step = (time - this.time) * (time < this.time ? 0 : 78 + 47 * Math.min(1, this.travelled / 9000));
    this.time = time;
    this.travelled += step;
    this.x += Math.sin(heading) * step;
    this.z -= Math.cos(heading) * step;
    this.sea.update(heading, this.x, this.z);
    this.puffs.update(camera, this.travelled);
  }
}

/** Sizes in metres, turns in radians, and gaps in degrees round the ring. */
const RING = {
  centre: [-13, 8] as const,
  lean: [0.25, 0.75, -0.5] as const,
  radius: 170,
  wide: 6,
  thick: 1.5,
  gaps: [[60, 72], [120, 126], [204, 219], [300, 321]] as const,
};
const EDGE = 0xf7bdb8;

/** A vast ruined ring round the sky, in pieces, and a few stars above it. One mesh, coloured by corner. */
function ringAndStars(): THREE.BufferGeometry {
  const rng = new Rng(5);
  const spots: number[] = [];
  const tints: number[] = [];
  const tint = new THREE.Color();
  const corner = (p: THREE.Vector3, hex: number, alpha: number): void => {
    spots.push(p.x, p.y, p.z);
    tint.setHex(hex);
    tints.push(tint.r, tint.g, tint.b, alpha);
  };

  // The ring stands far ahead, leaning, so we see it as a long open curve.
  const centre = towards(...RING.centre).multiplyScalar(330);
  const lean = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(...RING.lean));
  const at = (a: number, out: number, side: number): THREE.Vector3 =>
    new THREE.Vector3(Math.cos(a) * (RING.radius + out), Math.sin(a) * (RING.radius + out), side).applyMatrix4(lean).add(centre);
  const pieces: { from: number; to: number; loose: number; first: boolean; last: boolean }[] = [];
  for (let a = 0; a < 360; a += 3) {
    const gap = RING.gaps.find(([from, to]) => a + 3 > from && a < to);
    const seam = a % 24 === 0, end = (a + 3) % 24 === 0;
    if (!gap) pieces.push({ from: a + (seam ? 0.25 : 0), to: a + 3, loose: 0, first: seam || RING.gaps.some((g) => g[1] === a), last: end || RING.gaps.some((g) => g[0] === a + 3) });
    // Broken chunks still hang where the ring used to be.
    else if (rng.next() < 0.5) pieces.push({ from: a + rng.range(0.3, 1), to: a + rng.range(1.5, 2.4), loose: rng.range(-8, 8), first: true, last: true });
  }
  // Far pieces first, because nothing here uses the depth buffer.
  const depth = (p: { from: number }): number => at(p.from * degrees, 0, 0).lengthSq();
  pieces.sort((p, q) => depth(q) - depth(p));
  for (const { from, to, loose, first, last } of pieces) {
    const c = [from, to].flatMap((deg) => ([[-1, -1], [1, -1], [1, 1], [-1, 1]] as const).map(([o, s]) =>
      at(deg * degrees, o * RING.thick + loose, s * RING.wide + loose * 0.4)));
    // Shaded faces, with a bright line down both edges.
    const faces: [number[], number][] = [
      [[0, 4, 5, 1], EDGE], [[2, 6, 7, 3], EDGE], [[1, 5, 6, 2], 0x7d74ab], [[3, 7, 4, 0], 0x9a86c0],
    ];
    if (first) faces.push([[0, 1, 2, 3], EDGE]);
    if (last) faces.push([[7, 6, 5, 4], EDGE]);
    for (const [q, hex] of faces) {
      const [a, b, e, f] = q.map((i) => c[i]!) as [THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3];
      // The low parts sink into the glow on the horizon.
      for (const p of [a, b, e, a, e, f]) corner(p, hex, 0.8 * THREE.MathUtils.smoothstep(p.y / p.length(), 0.08, 0.34));
    }
  }

  const moon = towards(MOON[0], MOON[1]);
  const side = new THREE.Vector3(), other = new THREE.Vector3();
  for (let i = 0; i < 44; i++) {
    const p = towards(rng.range(-50, 50), 16 + 60 * rng.next() ** 1.2);
    const size = rng.range(0.28, 0.62) * (i % 9 === 0 ? 1.7 : 1);
    const alpha = rng.range(0.45, 0.95);
    if (p.angleTo(moon) < (MOON[2] + 1) * degrees) continue;
    p.multiplyScalar(400);
    side.crossVectors(p, THREE.Object3D.DEFAULT_UP).setLength(size);
    other.crossVectors(side, p).setLength(size * 1.5);
    const [w, n, e, s] = [p.clone().sub(side), p.clone().add(other), p.clone().add(side), p.clone().sub(other)];
    for (const q of [w, s, e, w, e, n]) corner(q!, 0xf4ecff, alpha);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(spots, 3));
  g.setAttribute('tint', new THREE.Float32BufferAttribute(tints, 4));
  return g;
}
