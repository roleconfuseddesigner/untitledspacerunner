import * as THREE from 'three/webgpu';
import { abs, cameraPosition, dot, float, Fn, instanceIndex, length, max, mix, normalize, normalWorld, positionWorld, smoothstep, step, texture, time, uniform, uv, vec2, vec3, vec4 } from 'three/tsl';
import { band } from '../render/ink';
import type { Shader } from '../render/look';
import { noiseTexture } from '../render/noise';
import type { Pose } from '../render/parts';
import { CARD, light, STREAK } from '../roam/fire';
import { clamp, lerp } from '../sim/maths';
import { Rng } from '../sim/rng';
import type { Vec3 } from '../sim/track';
import { type Canyon, Crowd } from './canyon';
import { type Core, PICKUPS } from './core';
import { BED, type Choir, Drowned, SURFACE, WAVE } from './drowned';
import type { Foe } from './flight';
import type { RealmView, Stage } from './realmview';
import { BRASS, CLOTH, IRON, LAMP, MOSS, PLATE, Smith } from './walker';

// The Drowned City: the water from both sides, what stands in it, what swims in
// it, and the great organ that flies out of it.

/** The street at the bottom. */
const STREET = BED - 6;
const FOAM = light(0xe8f2f4, 1), TEAL = light(0x8ff0e4, 1.1), WARN = light(0xff2a48, 2.2), GOLD = light(0xffc070, 1.8);

export class DrownedView implements RealmView {
  private readonly group = new THREE.Group();
  private readonly canyon: Canyon;
  private readonly towers: Crowd;
  private readonly houses: Crowd;
  private readonly top: THREE.Mesh;
  private readonly bed: THREE.Mesh;
  private readonly fish: THREE.InstancedMesh;
  private readonly shafts: THREE.InstancedMesh;
  private readonly waves: THREE.Mesh[];
  private readonly organ: Organ;
  /** Where its shadow lies on the water, which way it points, and how dark it is. */
  private readonly shade = uniform(new THREE.Vector4());
  private readonly turn = uniform(new THREE.Vector2(1, 0));
  private readonly pose = new Float64Array(12);
  private readonly m = new THREE.Matrix4();
  private readonly schools: { x: number; y: number; s: number; fish: Vec3[] }[] = [];
  /** How far the camera is pulled under with you, and how wet the glass is. */
  private sink = 0;
  private soak = 0;
  private tide = -1;
  private was = false;
  private glint = 0;

  constructor(private readonly stage: Stage) {
    const { scene, route } = stage, canyon = this.canyon = route.painter!, iron = canyon.ironLook();
    this.towers = new Crowd(scene, tower(), iron, 40, 760);
    this.houses = new Crowd(scene, house(), iron, 44, 330);
    const flat = (): THREE.BufferGeometry => new THREE.PlaneGeometry(2100, 2100).rotateX(-Math.PI / 2);
    this.top = new THREE.Mesh(flat(), this.topLook());
    this.bed = new THREE.Mesh(flat(), this.bedLook());
    this.top.renderOrder = 4;
    this.fish = new THREE.InstancedMesh(minnow(), this.fishLook(), 110);
    this.shafts = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).translate(0, -0.5, 0), this.shaftLook(), 9);
    this.shafts.renderOrder = 5;
    this.waves = [0, 1].map(() => new THREE.Mesh(crest(), this.waveLook()));
    this.organ = new Organ(iron);
    for (const o of [this.top, this.bed, this.fish, this.shafts, ...this.waves]) o.frustumCulled = false;
    this.group.add(this.top, this.bed, this.fish, this.shafts, ...this.waves, this.organ.group);
    scene.add(this.group);
    const rng = new Rng(9);
    for (let i = 0; i < 5; i++) this.schools.push({ x: 0, y: 0, s: -1e3, fish: Array.from({ length: 22 }, () => [rng.range(-5, 5), rng.range(-1.6, 1.6), rng.range(-9, 9)]) });
  }

  show(on: boolean): void {
    this.group.visible = this.towers.mesh.visible = this.houses.mesh.visible = on;
    if (on) return;
    Object.assign(this.stage.post.mood, { soak: 0, tide: -1 });
    for (const c of [this.towers, this.houses]) c.clear();
  }

  reset(g: Core): void {
    const { route } = this.stage, end = g.length + 900, rng = new Rng(g.leg * 41 + 7), at = (s: number, x: number, y: number): Pose => route.pose(new Float64Array(12), s, x, y);
    const edge = (s: number): number => Math.max(...[-16, 0, 16].map((d) => g.half(s + d) + g.verge(s + d)));
    for (const c of [this.towers, this.houses]) c.clear();
    this.sink = this.soak = 0;
    this.tide = -1;
    this.was = false;
    for (const o of this.schools) o.s = -1e3;
    for (const side of [-1, 1]) {
      // An avenue of towers, near ones clear of your way, and taller ones behind.
      for (let s = -40; s < end; s += rng.range(66, 104)) this.towers.add(s, at(s, side * (edge(s) + rng.range(15, 26)), STREET), [0, 0, 0], rng.range(0, 6), [rng.range(0.8, 1.05), rng.range(0.6, 1.05), rng.range(0.8, 1.05)]);
      for (let s = 10; s < end; s += rng.range(120, 210)) {
        const k = rng.range(1.5, 2.3);
        this.towers.add(s, at(s, side * (edge(s) + rng.range(70, 170)), STREET), [0, 0, 0], rng.range(0, 6), [k, rng.range(1.1, 1.8), k]);
      }
      // Houses along the sunken street. Their arches face your way through.
      for (let s = -30; s < end; s += rng.range(27, 36)) this.houses.add(s, at(s, side * (edge(s) + rng.range(4, 8)), STREET), [0, 0, 0], side > 0 ? -Math.PI / 2 : Math.PI / 2, [1, rng.range(0.55, 1.08), 1]);
    }
    for (const c of [this.towers, this.houses]) c.sort();
  }

  update(g: Core, dt: number, time: number): void {
    if (!(g.realm instanceof Drowned)) return;
    const { camera, post, sparks, route } = this.stage, { water } = this.canyon, sea = g.realm, none = new Set<number>();
    // You and your camera go through the surface together, so it is one clean moment.
    const over = camera.position.y - (SURFACE - 0.9), want = g.y < SURFACE - 0.4 && over > 0 ? over : g.y < SURFACE && over > 0 ? this.sink : 0;
    this.sink = lerp(this.sink, want, dt > 0 ? 1 - Math.exp(-dt / 0.05) : 1);
    camera.position.y -= this.sink;
    camera.updateMatrixWorld();
    // Its lines fade with it: what the water hides has no outline either.
    const skin = this.top.material as THREE.Material;
    skin.blendSrcAlpha = THREE.OneFactor;
    skin.blendDstAlpha = THREE.OneMinusSrcAlphaFactor;
    const eye = camera.position, wet = eye.y < SURFACE;
    if (wet !== this.was && dt > 0) {
      this.was = wet;
      this.tide = wet ? 0 : 1;
      this.soak = wet ? 5 : 4;
    }
    // Going down, the water climbs the glass. Coming up, it runs off.
    if (this.tide >= 0) this.tide += (wet ? 1 : -1) * dt * 4.2;
    if (this.tide > 1.1 || this.tide < 0) this.tide = -1;
    this.soak = lerp(this.soak, wet ? 1 : 0, 1 - Math.exp(-dt / 0.16));
    post.mood.soak = this.soak;
    post.mood.tide = this.tide;
    water.deep.value = lerp(water.deep.value as number, wet ? 1 : 0, dt > 0 ? 1 - Math.exp(-dt / 0.035) : 1);
    water.dark.value = sea.dark;
    this.towers.show(g.s, none);
    this.houses.show(g.s, none);
    this.top.position.set(eye.x, SURFACE, eye.z);
    this.bed.position.set(eye.x, STREET, eye.z);
    this.bed.visible = true;

    this.swim(g, dt, time, wet);
    this.beams(g, wet, sea.dark);
    const waves = sea.waves;
    this.waves.forEach((o, i) => {
      const w = waves[i];
      o.visible = !!w && w.d > -12;
      if (!w) return;
      route.pose(this.pose, g.s + w.d, w.side === 0 ? 0 : w.side * 18, SURFACE);
      const rise = clamp((74 - w.d) / 12, 0.2, 1), h = (WAVE.high - SURFACE) * rise;
      this.put(o, w.side === 0 ? g.half(g.s) * 2 + 30 : 44, h, 1);
    });
    this.sparkle(g, dt, wet, sea);
    const e = g.foes.find((o) => o.holds === sea.boss.id);
    // At first it is only a shadow, unless you are down there with it.
    this.organ.group.visible = !!e && (wet || !g.coming || e.y > 0);
    this.shade.value.w = 0;
    if (e) {
      route.pose(this.pose, g.s + e.d, e.x, e.y);
      this.organ.update(g, e, sea.boss, this.pose, dt, time);
      this.turn.value.set(this.pose[0]!, this.pose[2]!);
      this.shade.value.set(this.pose[9]!, this.pose[11]!, 1, clamp((SURFACE + 6 - e.y) / 8, 0, 1) * 0.85);
      if (sea.boss.wing && dt > 0) {
        // The wing is up. The water it will strike shows a red line first.
        for (let i = 0; i < 3; i++) sparks.bit(STREAK.hot, sea.boss.wing.side * (4 + Math.random() * 28), SURFACE + 0.5, g.s + e.d - 6 - Math.random() * 50, 0.22, 0.3, 0.1, WARN, g.speed, 0, 5, true);
      }
    }
  }

  private put(o: THREE.Object3D, w: number, h: number, l: number): void {
    const p = this.pose;
    o.matrixAutoUpdate = false;
    o.matrix.set(p[0]! * w, 0, p[6]! * l, p[9]!, p[1]! * w, h, p[7]! * l, p[10]!, p[2]! * w, 0, p[8]! * l, p[11]!, 0, 0, 0, 1);
    o.matrixWorldNeedsUpdate = true;
  }

  /** Shoals keep to the sides and turn away as you pass. */
  private swim(g: Core, dt: number, time: number, wet: boolean): void {
    this.fish.visible = wet;
    let n = 0;
    for (const [k, o] of this.schools.entries()) {
      if (o.s < g.s - 12) Object.assign(o, { s: g.s + 90 + k * 34 + Math.random() * 60, x: (k % 2 ? 1 : -1) * (7 + Math.random() * 14), y: lerp(BED + 3, SURFACE - 5, Math.random()) });
      o.s += g.speed * 0.35 * dt;
      const shy = clamp(1 - (o.s - g.s) / 45, 0, 1);
      if (wet) for (const [i, [x, y, z]] of o.fish.entries()) {
        const sway = Math.sin(time * 2.2 + z * 0.5 + k) * 1.2, away = shy * shy * Math.sign(o.x) * 12;
        this.stage.route.pose(this.pose, o.s + z, o.x + x * (1 + shy) + sway + away, Math.min(SURFACE - 1, o.y + y * (1 + shy) + Math.sin(time * 3 + i) * 0.25));
        const p = this.pose, a = Math.sin(time * 9 + i * 2) * 0.22 + Math.cos(time * 2.2 + z * 0.5 + k) * 0.16, c = Math.cos(a), q = Math.sin(a), size = 0.7 + (i % 5) * 0.09;
        this.m.set((p[0]! * c - p[6]! * q) * size, 0, (p[0]! * q + p[6]! * c) * size, p[9]!, 0, size, 0, p[10]!, (p[2]! * c - p[8]! * q) * size, 0, (p[2]! * q + p[8]! * c) * size, p[11]!, 0, 0, 0, 1);
        this.fish.setMatrixAt(n++, this.m);
      }
    }
    this.fish.count = n;
    this.fish.instanceMatrix.needsUpdate = true;
  }

  private beams(g: Core, wet: boolean, dark: number): void {
    this.shafts.visible = wet && dark < 0.97;
    if (!wet) return;
    const LONG = 30, first = Math.floor(g.s / LONG);
    for (let i = 0; i < this.shafts.count; i++) {
      const j = first + 1 + i, x = (Math.sin(j * 91.7) * 0.5) * 60, w = 5 + 4 * Math.sin(j * 7.3), p = this.stage.route.pose(this.pose, j * LONG, x, SURFACE);
      // Leaning with the sun, and always facing you.
      this.m.set(p[0]! * w, p[0]! * 9, 0, p[9]!, 0, 30, 0, p[10]!, p[2]! * w, p[2]! * 9, 1, p[11]!, 0, 0, 0, 1);
      this.shafts.setMatrixAt(i, this.m);
    }
    this.shafts.instanceMatrix.needsUpdate = true;
  }

  /** Spray, bubbles, and glints over what lies below. */
  private sparkle(g: Core, dt: number, wet: boolean, sea: Drowned): void {
    const { sparks } = this.stage, any = Math.random;
    for (const e of g.effects) {
      const s = g.s + e.d, on = g.speed * (e.d < 20 ? 0.85 : 0.1);
      if (e.kind === 'splash') {
        const n = Math.round(10 + e.size * 12);
        for (let i = 0; i < n; i++) {
          const a = any() * Math.PI * 2, r = 0.4 + any() * 0.6;
          sparks.bit(STREAK.hot, e.x + Math.cos(a) * e.size, SURFACE + 0.3, s + Math.sin(a) * e.size, 0.4 + any() * 0.5, 0.16 + any() * 0.12, 0, FOAM, on + Math.sin(a) * r * 14, Math.cos(a) * r * 12 * (0.6 + e.size * 0.4), (16 + any() * 26) * (0.5 + e.size * 0.3), true);
        }
        for (let i = 0; i < 3 + e.size * 2; i++) sparks.bit(CARD.mist, e.x + (any() - 0.5) * e.size * 6, SURFACE + 1 + any() * e.size, s + 4 + any() * 5, 0.7, 1.5 * e.size, 4.4 * e.size, [0.62, 0.7, 0.74], on, (any() - 0.5) * 12, 5 + any() * 9);
        sparks.bit(CARD.ring, e.x, SURFACE + 1, s + 3, 0.45, 2, 7 + e.size * 6, FOAM, on);
        sparks.shake = Math.max(sparks.shake, Math.min(0.9, e.size * 0.22));
        if (e.d < 20) sparks.flash = Math.max(sparks.flash, e.size * 0.07);
      } else if (e.kind === 'dip') {
        for (let i = 0; i < 4 + e.size * 9; i++) sparks.bit(STREAK.hot, e.x + (any() - 0.5) * 2, SURFACE + 0.2, s, 0.35, 0.14, 0, FOAM, on, (any() - 0.5) * 16 * e.size, 8 + any() * 14, true);
        // The air you take down with you.
        if (e.size > 1) for (let i = 0; i < 16; i++) sparks.bit(CARD.ring, e.x + (any() - 0.5) * 5, SURFACE - 1 - any() * 5, s + any() * 16, 0.8, 0.1 + any() * 0.35, 0.3, TEAL, g.speed * 0.7, (any() - 0.5) * 5, 5 + any() * 7);
      } else if (e.kind === 'swash') for (let i = 0; i < 26; i++) sparks.bit(CARD.mist, (e.x ? Math.sign(e.x) * (any() * 34) : (any() - 0.5) * 66), SURFACE + 2, s, 0.8, 3, 12, [0.6, 0.68, 0.72], -20, 0, 10 + any() * 12);
      else if (e.kind === 'note') {
        sparks.bit(CARD.ring, e.x, e.y + 3, s + 3, 0.5, 3, 12, GOLD, g.speed);
        for (let i = 0; i < 5; i++) sparks.bit(CARD.glow, e.x + (i - 2) * 2.2, e.y + 1 - Math.abs(i - 2) * 1.5, s + 3, 0.2, 1.4, 0.6, GOLD, g.speed, 0, 10);
      } else if (e.kind === 'heart') sparks.bit(CARD.ring, e.x, e.y - 3, s - 10, 0.5, 14, 3, WARN, g.speed);
    }
    if (dt <= 0) return;
    if (wet) {
      // Two strings of bubbles from your engines, and slow ones that say how fast you are.
      for (const side of [-1, 1]) if (any() < 0.6) sparks.bit(CARD.ring, g.x + side * 0.9, g.y, g.s - 3, 0.6, 0.12, 0.34, TEAL, g.speed * 0.25, (any() - 0.5) * 2, 3 + any() * 3);
      if (any() < 0.5) sparks.bit(CARD.ring, (any() - 0.5) * 44, lerp(BED, SURFACE, any()), g.s + 150, 1.1, 0.14, 0.24, TEAL, 0, 0, 3);
      return;
    }
    if (sea.frenzy > 0 && any() < 0.8) sparks.bit(STREAK.hot, g.x + (any() - 0.5) * 4, g.y - 0.4, g.s - 1, 0.35, 0.12, 0, FOAM, g.speed * 0.6, 0, -4, true);
    if ((this.glint -= dt) > 0) return;
    this.glint = 0.12;
    for (const p of g.pickups) if (!p.gone && p.y < SURFACE && p.s > g.s + 14 && p.s < g.s + 260 && any() < 0.6) {
      const c = light(PICKUPS[p.kind].colour, 1.7);
      sparks.bit(CARD.star, p.x + (any() - 0.5) * 6, SURFACE + 0.5, p.s + (any() - 0.5) * 8, 0.5, 0.8, 3.2, c, 0, 0, 0.6);
      sparks.bit(CARD.glow, p.x, SURFACE + 0.3, p.s, 0.4, 4.5, 3, light(PICKUPS[p.kind].colour, 0.5), 0);
    }
  }

  // ---- Looks ----

  /** The surface. From above it holds the sky. From below it is a bright skin you can half see through. */
  private topLook(): THREE.Material {
    const m = new THREE.MeshBasicNodeMaterial({ fog: false, transparent: true, side: THREE.DoubleSide, depthWrite: false }), { tint, water } = this.canyon;
    m.colorNode = Fn(() => {
      const p = positionWorld.xz as Shader, to = positionWorld.sub(cameraPosition) as Shader, away = length(to) as Shader, look = to.div(away) as Shader, drift = vec2(time.mul(0.004), time.mul(0.0024)) as Shader;
      const ripple: Shader = texture(noiseTexture(), vec2(p.x.div(30), p.y.div(110)).add(drift.mul(6))), swell: Shader = texture(noiseTexture(), vec2(p.x.div(120), p.y.div(300)).sub(drift.mul(3)));
      const graze = float(1).sub(abs(look.y)).clamp(0, 1).pow(3) as Shader;
      const held = mix(mix(tint.shade, tint.high, 0.12), mix(tint.high, this.canyon.air(to), 0.5).mul(0.9), graze.mul(0.95).add(ripple.r.sub(0.5).mul(0.35)).clamp(0, 1)) as Shader;
      // Long broken pieces of the evening, lying on the water.
      const shine = smoothstep(0.55, 0.57, ripple.r.mul(0.66).add(swell.b.mul(0.38))) as Shader, fleck = smoothstep(0.66, 0.68, ripple.b.mul(0.6).add(swell.r.mul(0.5))) as Shader;
      let paint = mix(held, mix(tint.haze, tint.glow, swell.r), shine.mul(smoothstep(0.3, 0.75, graze)).mul(0.62)) as Shader;
      paint = mix(paint, tint.cloud.mul(0.85), fleck.mul(0.5).mul(smoothstep(260, 40, away)));
      // The great shadow, far bigger than anything has a right to be.
      const off = p.sub(this.shade.xy) as Shader, u = dot(off, this.turn).abs().add(ripple.r.sub(0.5).mul(4)) as Shader, v = dot(off, vec2(this.turn.y.negate(), this.turn.x)).add(ripple.b.sub(0.5).mul(4)) as Shader;
      const wing = smoothstep(1.5, -1.5, v.add(2).abs().sub(float(13).mul(float(1).sub(u.div(33).pow(2))))) as Shader, tail = smoothstep(1.6, 0.4, u).mul(step(v, 0)).mul(step(-44, v)) as Shader;
      const beast = max(wing.mul(step(u, 33)), tail).mul(this.shade.w) as Shader;
      paint = mix(paint, tint.dark.mul(0.35), beast);
      const above = mix(paint, this.canyon.air(to), smoothstep(140, 760, away).pow(0.8)) as Shader;
      // Close by you see down into it, so nothing under there is a trap.
      const clear = mix(smoothstep(10, 85, away).mul(0.5).add(0.42), float(0.97), max(beast.mul(0.85), max(shine.mul(graze), smoothstep(0.75, 0.95, graze)))) as Shader;
      const net = smoothstep(0.06, 0.02, abs(ripple.r.sub(0.5))).mul(smoothstep(90, 25, away)) as Shader, skin = mix(vec3(0.05, 0.3, 0.32), vec3(0.5, 0.86, 0.84), net.mul(0.3)).mul(water.dark.mul(-0.8).add(1)) as Shader;
      const murk = this.canyon.murk(to) as Shader, below = mix(skin, murk, smoothstep(24, 190, away)) as Shader, veil = mix(net.mul(0.08).add(0.56), float(1), smoothstep(20, 130, away)) as Shader;
      return mix(vec4(above, clear), vec4(below, veil), step(0.5, water.deep));
    })();
    return m;
  }
  private bedLook(): THREE.Material {
    const m = new THREE.MeshBasicNodeMaterial({ fog: false }), { canyon } = this;
    m.userData.pen = 0.9;
    m.colorNode = Fn(() => {
      const p = positionWorld.xz as Shader, big: Shader = texture(noiseTexture(), p.div(90)), small: Shader = texture(noiseTexture(), vec2(p.x.div(14), p.y.div(40)));
      // Sand over old paving. The paving runs along your way, so speed is easy to feel.
      const slab = max(smoothstep(0.46, 0.49, p.x.div(9).fract().sub(0.5).abs()), smoothstep(0.47, 0.49, p.y.div(13).add(p.x.div(9).floor().mul(0.5)).fract().sub(0.5).abs())) as Shader;
      const sand = band(vec3(0.05, 0.075, 0.075), vec3(0.17, 0.2, 0.17), big.r.mul(0.7).add(small.r.mul(0.3)), 0.5) as Shader;
      return canyon.hazed(sand.mul(slab.mul(smoothstep(0.6, 0.4, big.r)).mul(-0.6).add(1)), 30, 400);
    })();
    return m;
  }
  private shaftLook(): THREE.Material {
    const m = new THREE.MeshBasicNodeMaterial({ fog: false, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending }), at = uv() as Shader;
    const flicker: Shader = texture(noiseTexture(), vec2(at.x.mul(0.3).add(float(instanceIndex).mul(0.137)), time.mul(0.02))), away = length(positionWorld.sub(cameraPosition)) as Shader;
    m.colorNode = vec4(vec3(0.2, 0.62, 0.6) as Shader, smoothstep(0.5, 0.18, at.x.sub(0.5).abs()).mul(at.y.pow(1.3)).mul(smoothstep(0.35, 0.6, flicker.r)).mul(smoothstep(10, 46, away)).mul(smoothstep(280, 120, away)).mul(float(1).sub(this.canyon.water.dark)).mul(0.2));
    return m;
  }
  private fishLook(): THREE.Material {
    const m = new THREE.MeshBasicNodeMaterial({ fog: false }), lit = normalize(normalWorld).y as Shader;
    m.userData.pen = 'glow';
    m.colorNode = Fn(() => this.canyon.hazed(band(vec3(0.16, 0.26, 0.3), vec3(0.9, 0.98, 1), lit, 0.05), 40, 300))();
    return m;
  }
  /** A wall of water, lit red along the top: that is the part that hurts. */
  private waveLook(): THREE.Material {
    const m = new THREE.MeshBasicNodeMaterial({ fog: false, side: THREE.DoubleSide }), at = uv() as Shader;
    const tear: Shader = texture(noiseTexture(), vec2(positionWorld.x.div(26), time.mul(0.3)));
    m.userData.pen = 0.4;
    m.colorNode = Fn(() => {
      const run: Shader = texture(noiseTexture(), vec2(positionWorld.x.div(9), at.y.mul(0.5).sub(time.mul(0.8)))), foam = smoothstep(0.42, 0.45, run.r.mul(0.6).add(at.y.mul(0.34))) as Shader;
      const body = mix(this.canyon.tint.shade.mul(at.y.mul(1.4).add(0.6)), this.canyon.tint.cloud, foam) as Shader;
      return mix(body, vec3(2.4, 0.26, 0.2), smoothstep(0.8, 0.84, at.y.add(tear.r.sub(0.5).mul(0.2))).mul(0.85));
    })();
    m.opacityNode = step(at.y.add(tear.r.sub(0.3).mul(0.22)), 0.98);
    m.alphaTest = 0.5;
    return m;
  }
}

// ---- Shapes ----

/** A dark window with a round head, set into a round wall. */
function windows(m: Smith, r: number, y: number, h: number, n: number, wide: number, x = 0, z = 0, stuff: number = IRON): void {
  for (let i = 0; i < n; i++) {
    const a = ((i + 0.5) / n) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a), at = (u: number, v: number): Vec3 => [x + c * r - s * u, y + v, z + s * r + c * u], heart: Vec3 = [x, y + h / 2, z];
    const rim: Vec3[] = [at(-wide, 0), at(wide, 0), at(wide, h * 0.62), at(wide * 0.62, h * 0.9), at(0, h), at(-wide * 0.62, h * 0.9), at(-wide, h * 0.62)];
    for (let k = 1; k < rim.length - 1; k++) m.face(rim[0]!, rim[k]!, rim[k + 1]!, heart, 0.7, stuff);
  }
}
/** A tall white tower in round storeys, its foot in the street and its head in the evening. */
function tower(): THREE.BufferGeometry {
  const m = new Smith(new Rng(17)), side = 12;
  m.turned(0, 0, [[-4, 11, 0], [26, 10, PLATE], [27.4, 11.6, PLATE], [29, 11.6, PLATE], [29.6, 9.4, IRON], [52, 9, PLATE], [53, 10.4, PLATE], [54.4, 10.4, PLATE], [55, 8, IRON], [78, 7.6, PLATE], [79, 9, PLATE], [80.2, 9, PLATE], [81, 6.4, IRON], [98, 6, PLATE], [99, 7.6, PLATE], [100, 7.6, PLATE], [107, 3.4, MOSS], [112, 0.4, MOSS]], side);
  windows(m, 10.7, 5, 14, 8, 1.7);
  windows(m, 9.45, 34, 13, 8, 1.6);
  windows(m, 8.05, 59, 13, 8, 1.4);
  windows(m, 6.4, 85, 9, 8, 1.1);
  m.turned(-10, 5, [[-4, 5, 0], [44, 4.6, PLATE], [45, 5.8, PLATE], [46, 5.8, PLATE], [52, 2.6, MOSS], [56, 0.2, MOSS]], 9);
  windows(m, 4.85, 30, 9, 6, 1, -10, 5);
  return m.banner(0, 74, 9.4, 5, 20).banner(-3, 50, -10.4, 6, 20).geometry();
}
/** A sunken house with an arcade in front. It looks along +z. */
function house(): THREE.BufferGeometry {
  const m = new Smith(new Rng(23)), W = 14.5, H = 21;
  m.box([0, H / 2, -7], [W, H / 2, 6], PLATE, 0.82).box([0, H, -6], [W + 1, 0.8, 7.4], PLATE, 1.05);
  for (let i = 0; i <= 4; i++) m.bar([-W + 1 + i * 6.75, 0, 0.6], [-W + 1 + i * 6.75, 10, 0.6], 0.95, 0.8, PLATE, { sides: 6 });
  m.box([0, 12.4, 0], [W, 1.2, 1.6], PLATE, 1);
  const arch = (x: number, y: number, w: number, h: number, z: number, stuff: number): void => {
    const r: Vec3[] = [[x - w, y, z], [x + w, y, z], [x + w, y + h * 0.6, z], [x + w * 0.6, y + h * 0.9, z], [x, y + h, z], [x - w * 0.6, y + h * 0.9, z], [x - w, y + h * 0.6, z]];
    for (let k = 1; k < r.length - 1; k++) m.face(r[0]!, r[k]!, r[k + 1]!, [x, y, z - 5], 0.8, stuff);
  };
  for (let i = 0; i < 4; i++) {
    const x = -W + 4.4 + i * 6.75;
    arch(x, 0, 2.3, 10, -0.9, i === 1 ? LAMP : IRON);
    arch(x, 14.4, 1.4, 5, -0.9, IRON);
  }
  // Part of the roof has gone.
  m.box([-6, H + 3, -7], [5, 2.6, 4], PLATE, 0.9, 0.7).bar([8, H, -6], [8, H + 7, -6], 1.4, 1, PLATE, { sides: 6 });
  return m.geometry();
}
function minnow(): THREE.BufferGeometry {
  const m = new Smith(new Rng(2)), nose: Vec3 = [0, 0, -1], tail: Vec3 = [0, 0, 0.7], ring: Vec3[] = [[0, 0.34, -0.2], [0.13, 0, -0.2], [0, -0.34, -0.2], [-0.13, 0, -0.2]];
  for (let i = 0; i < 4; i++) for (const e of [nose, tail]) m.face(ring[i]!, ring[(i + 1) % 4]!, e, [0, 0, 0], 1, 0);
  m.face([0, 0, 0.6], [0, 0.36, 1.1], [0, -0.36, 1.1], [1, 0, 0.8], 1, 0);
  m.face([0, 0, 0.6], [0, 0.36, 1.1], [0, -0.36, 1.1], [-1, 0, 0.8], 1, 0);
  return m.geometry();
}
/** A wall of water one unit wide and high, curling towards you. */
function crest(): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(1, 1, 24, 6).translate(0, 0.5, 0), p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i) * Math.min(1, 0.35 + (0.5 - Math.abs(p.getX(i))) * 9), x = p.getX(i);
    p.setZ(i, y * y * 4.5 + Math.sin(x * 21) * 0.7);
    p.setY(i, y * (0.86 + 0.14 * Math.sin(x * 17 + 1)) - 0.12);
  }
  return g;
}

// ---- The Low Choir ----

/** Half its span, and where the wings join on. */
const SPAN = 30, ROOT = 5;

class Organ {
  readonly group = new THREE.Group();
  private readonly all = new THREE.Group();
  private readonly wings: THREE.Mesh[];
  private readonly jaws: THREE.Mesh[];
  private readonly heart: THREE.Mesh;
  private readonly hot = uniform(0);
  private readonly hit = uniform(0);
  private bank = 0;
  private pitch = 0;
  private readonly flap = [0, 0];

  constructor(iron: THREE.Material) {
    const body = new THREE.Mesh(hull(), iron);
    this.wings = [-1, 1].map((side) => {
      const w = new THREE.Mesh(wing(side), iron);
      w.position.set(side * ROOT, 0, 0);
      return w;
    });
    this.jaws = [-1, 1].map((side) => {
      const j = new THREE.Mesh(jaw(side), iron);
      j.position.set(side * 3.4, -1.6, 9);
      return j;
    });
    const look = new THREE.MeshBasicNodeMaterial({ fog: false });
    look.userData.pen = 'glow';
    const facing = normalize(normalWorld).dot(normalize(cameraPosition.sub(positionWorld))).abs() as Shader;
    look.colorNode = mix(vec3(0.05, 0.004, 0.008), mix(vec3(2.6, 0.18, 0.12), vec3(3.4, 1.5, 0.9), facing.pow(3)) as Shader, this.hot as unknown as Shader).add(vec3(2, 1.6, 1.3).mul(this.hit));
    this.heart = new THREE.Mesh(new THREE.IcosahedronGeometry(2.9, 2), look);
    this.heart.position.set(0, -4.4, 11);
    this.all.add(body, ...this.wings, ...this.jaws, this.heart);
    this.group.add(this.all);
    this.group.matrixAutoUpdate = false;
    this.group.traverse((o) => { o.frustumCulled = false; });
  }

  update(g: Core, e: Foe, b: Choir, p: Float64Array, dt: number, time: number): void {
    // While it is only a shadow, even its tallest pipe stays under.
    const low = g.coming > 0 ? clamp((14 - e.y) / 16, 0, 1) * 15 : 0;
    this.group.matrix.set(p[0]!, 0, p[6]!, p[9]!, p[1]!, 1, p[7]!, p[10]! + 2 - low, p[2]!, 0, p[8]!, p[11]!, 0, 0, 0, 1);
    this.group.matrixWorldNeedsUpdate = true;
    const k = 1 - Math.exp(-dt / 0.16), swim = g.coming > 0;
    this.bank = lerp(this.bank, clamp(-e.vx * 0.03, -0.35, 0.35), k);
    // Nose up as it leaps, nose down as it dives.
    this.pitch = lerp(this.pitch, b.part === 'breach' ? (b.t < 1.2 ? -0.75 : 0.35) : b.part === 'dive' ? 0.6 : swim && e.y > 0 ? -0.5 : e.y > SURFACE ? 0.16 : -0.06, k);
    this.all.rotation.set(this.pitch, 0, this.bank);
    for (const i of [0, 1]) {
      const side = i ? 1 : -1, up = b.wing?.side === side ? 0.85 : b.part === 'breach' ? -0.35 + Math.sin(b.t * 5) * 0.3 : Math.sin(time * 1.7) * 0.13 + 0.06;
      this.flap[i] = lerp(this.flap[i]!, up, 1 - Math.exp(-dt / (b.wing ? 0.22 : 0.09)));
      this.wings[i]!.rotation.z = side * this.flap[i]!;
      this.jaws[i]!.rotation.set(0, 0, side * b.bare * 1.05);
    }
    this.hot.value = b.bare * (0.78 + 0.22 * Math.sin(time * 9));
    this.hit.value = b.bare * clamp(e.flash, 0, 1) * 0.5;
    this.heart.scale.setScalar(0.7 + b.bare * 0.3 + Math.sin(time * 9) * 0.04 * b.bare);
  }
}

/** One plate of the wing seen from above and below: bone on top, dark ribs beneath. It curls up at the tip. */
function wing(side: number): THREE.BufferGeometry {
  const m = new Smith(new Rng(side + 5)), N = 9, long = SPAN - ROOT;
  const height = (u: number): number => Math.sin(u * 2.4) * 1.6 + 9.5 * u ** 3.4, front = (u: number): number => 9 - 15 * u ** 1.8, back = (u: number): number => lerp(-11, -13.5, u) + 8.5 * u ** 4;
  const at = (u: number, v: number, drop = 0): Vec3 => [side * u * long, height(u) + Math.sin(v * Math.PI) * 1.3 * (1 - u) - drop, lerp(front(u), back(u), v)];
  const quad = (a: Vec3, b: Vec3, c: Vec3, d: Vec3, up: boolean, tone: number, stuff: number): void => {
    const heart: Vec3 = [(a[0] + c[0]) / 2, (a[1] + c[1]) / 2 + (up ? -50 : 50), (a[2] + c[2]) / 2];
    m.face(a, b, c, heart, tone, stuff);
    m.face(a, c, d, heart, tone, stuff);
  };
  const cuts = [0, 0.3, 0.62, 1];
  for (let i = 0; i < N; i++) {
    const a = i / N, b = (i + 1) / N;
    for (let j = 1; j < cuts.length; j++) {
      const p = cuts[j - 1]!, q = cuts[j]!, patch = j === 2 && (i === 5 || i === 6);
      quad(at(a, p), at(b, p), at(b, q), at(a, q), true, m.rng.range(0.86, 1.1), patch ? CLOTH : PLATE);
      quad(at(a, p, 1), at(b, p, 1), at(b, q, 1), at(a, q, 1), false, m.rng.range(0.9, 1.6), IRON);
    }
    // Scallops along the back edge, and a rib under each.
    const mid = (a + b) / 2, tip: Vec3 = [at(mid, 1)[0], at(mid, 1)[1] - 0.4, at(mid, 1)[2] - 3];
    quad(at(a, 1), at(b, 1), tip, at(a, 1), true, 1, PLATE);
    quad(at(a, 1, 0.9), at(b, 1, 0.9), tip, at(a, 1, 0.9), false, 1.2, IRON);
    m.bar(at(a, 0.04, 1.2), at(a, 0.96, 1.2), 0.42, 0.2, BRASS, { sides: 4 });
    // The thick leading edge is what you see coming at you.
    m.bar(at(a, 0), at(b, 0), lerp(1.7, 0.5, a), lerp(1.7, 0.5, b), PLATE, { sides: 7, tone: 1.05, ends: false });
  }
  return m.geometry();
}
/** Back, beak, domes, arcades, pipes, and a tuning fork for a tail. */
function hull(): THREE.BufferGeometry {
  const m = new Smith(new Rng(71));
  m.bar([0, 0, 10], [0, 0.4, -14], 6.4, 4.4, PLATE, { sides: 10, tone: 0.95 }).bar([0, -1.2, 9], [0, -1, -12], 6, 4, IRON, { sides: 10 });
  // The beak.
  m.bar([0, 0.6, 9], [0, -0.6, 17], 5.6, 3, PLATE, { sides: 9 }).bar([0, -0.6, 17], [0, -2.2, 23], 3, 0.3, PLATE, { sides: 9, tone: 1.06 });
  for (const s of [-1, 1]) m.box([s * 3.1, 0.9, 15], [0.6, 0.5, 1.1], LAMP);
  // A gallery with a dome on each shoulder, and the case the pipes stand in.
  m.box([0, 6.4, 1], [6.4, 1.6, 6.5], PLATE, 0.95, 0.94).box([0, 8.2, 1], [6.8, 0.4, 7], BRASS);
  for (let i = -2; i <= 2; i++) m.box([i * 2.4, 6.3, 7.6], [0.75, 1.1, 0.2], IRON, 0.7);
  for (const s of [-1, 1]) {
    m.turned(s * 10.5, 0, [[1, 3.4, 0], [5, 3.2, PLATE], [5.6, 3.8, BRASS], [6, 3.6, MOSS], [8, 3, MOSS], [9.6, 1.6, MOSS], [10.2, 0.4, MOSS], [12.4, 0.1, BRASS]], 10);
    windows(m, 3.5, 1.6, 3, 7, 0.7, s * 10.5, 0);
    m.turned(s * 5, -9, [[2, 2.4, 0], [6, 2.2, PLATE], [6.5, 2.7, BRASS], [8.6, 1.6, MOSS], [9.6, 0.2, MOSS]], 8);
  }
  const pipe = (x: number, z: number, y: number, h: number, r: number): void => {
    m.bar([x, y, z], [x, y + 1.6, z], r * 0.4, r, BRASS, { sides: 7 }).bar([x, y + 1.6, z], [x, y + h, z], r, r, BRASS, { sides: 7, tone: m.rng.range(0.85, 1.2), ends: false });
    m.bar([x, y + h - 0.02, z], [x, y + h, z], r * 1.16, r * 1.16, IRON, { sides: 7 }).box([x, y + 3.2, z + r], [r * 0.5, 0.5, 0.18], IRON, 0.6);
  };
  for (let i = -3; i <= 3; i++) pipe(i * 1.75, 2.5 - Math.abs(i) * 0.4, 8, 15 - Math.abs(i) * 2.1, 0.82);
  for (let i = -2; i <= 2; i++) pipe(i * 1.9, -2, 8, 18 - Math.abs(i) * 1.7, 0.8);
  for (const s of [-1, 1]) for (let i = 0; i < 4; i++) pipe(s * (7.6 + i * 1.6), -5, 2, 11.5 - i * 1.9, 0.68);
  // The tail, plate by plate, down to the fork.
  let from: Vec3 = [0, 0.4, -13];
  for (let i = 1; i <= 7; i++) {
    const to: Vec3 = [0, 0.4 + Math.sin(i * 0.6) * 1.3, -13 - i * 3.6], r = 3.9 * (1 - i / 9);
    m.bar(from, to, r + 0.5, r, PLATE, { sides: 7, tone: i % 2 ? 0.9 : 1.05 }).bar([to[0], to[1], to[2] + 0.5], to, r + 0.7, r + 0.7, BRASS, { sides: 7 });
    from = to;
  }
  for (const s of [-1, 1]) m.bar(from, [s * 2.4, from[1], from[2] - 3], 0.7, 0.7, BRASS, { sides: 6 }).bar([s * 2.4, from[1], from[2] - 3], [s * 2.4, from[1] + 1, from[2] - 15], 0.7, 0.55, BRASS, { sides: 6 });
  return m.geometry();
}
/** Half of the armour under its head. It swings out and up. */
function jaw(side: number): THREE.BufferGeometry {
  const m = new Smith(new Rng(side + 33)), x = (k: number): number => side * k - side * 3.4;
  const outer: Vec3[] = [[x(4.6), 0, 5], [x(4.8), 0, -4], [x(4), -4.6, -4], [x(4), -4.4, 5.6]], inner: Vec3[] = [[x(0), -6.8, 6], [x(0), -6.8, -4]], nose: Vec3 = [x(0), -3.4, 10];
  const heart: Vec3 = [x(1), -2.5, 1], quad = (a: Vec3, b: Vec3, c: Vec3, d: Vec3, tone: number, stuff: number): void => { m.face(a, b, c, heart, tone, stuff); m.face(a, c, d, heart, tone, stuff); };
  quad(outer[0]!, outer[1]!, outer[2]!, outer[3]!, 1, PLATE);
  quad(outer[3]!, outer[2]!, inner[1]!, inner[0]!, 0.92, PLATE);
  m.face(outer[0]!, outer[3]!, nose, heart, 1.06, PLATE);
  m.face(outer[3]!, inner[0]!, nose, heart, 0.98, PLATE);
  m.bar(outer[3]!, outer[2]!, 0.4, 0.4, BRASS, { sides: 5 }).bar(inner[0]!, inner[1]!, 0.45, 0.45, BRASS, { sides: 5 }).bar(outer[3]!, nose, 0.4, 0.25, BRASS, { sides: 5 });
  return m.geometry();
}
