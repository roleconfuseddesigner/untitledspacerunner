import * as THREE from 'three/webgpu';
import { Post } from '../render/post';
import { Quality } from '../render/quality';
import { ENGINE, Ship } from '../render/ship';
import { Trail, type TrailPoint } from '../render/trails';
import { approach, clamp, lerp } from '../sim/maths';
import type { Vec3 } from '../sim/track';
import { Actors, HOVER } from './actors';
import { Fittings } from './fittings';
import { Fx } from './fx';
import type { Planet } from './planet';
import type { Roam } from './roam';
import { shipAt, World } from './world';

const SIZE = 2;
/** High and far back, so you can see what is chasing you. */
const BACK = 47;
const HIGH = 47;
const PITCH = 0.59;

/** Draws the planet and everything on it. Never changes the rules. */
export class RoamView {
  /** Which way the camera looks. Controls are relative to this. */
  yaw = 0;
  readonly camera = new THREE.PerspectiveCamera(72, 1, 1, 1400);
  readonly fx: Fx;
  private readonly scene = new THREE.Scene();
  private readonly world: World;
  private readonly actors: Actors;
  private readonly ship = new Ship();
  private readonly fittings: Fittings;
  private readonly trails = [new Trail(), new Trail()] as const;
  private readonly post: Post;
  private readonly quality = new Quality();
  private past: { x: number; y: number; z: number; a: number; roll: number }[] = [];
  private y = 10;
  private ground = 6;
  private bank = 0;
  private lastHeading = 0;
  private time = 0;
  private wide = 1;
  private size = { w: 1, h: 1 };
  private hurt = 0;
  private punch = 0;
  private home = 0;

  constructor(private readonly renderer: THREE.WebGPURenderer, private readonly planet: Planet) {
    this.world = new World(this.scene, planet);
    this.actors = new Actors(this.scene, planet);
    this.fx = new Fx(this.scene, planet);
    this.ship.group.scale.setScalar(SIZE);
    this.fittings = new Fittings(this.ship.group);
    this.scene.add(this.ship.group, ...this.trails.map((t) => t.group));
    this.post = new Post(renderer);
  }

  resize(w: number, h: number): void {
    this.size = { w, h };
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2) * this.quality.scale);
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  /** Start a run looking out over the planet from home. */
  reset(g: Roam): void {
    this.yaw = g.heading;
    this.lastHeading = g.heading;
    this.past = [];
    this.ground = this.planet.height(g.x, g.z);
    this.y = this.ground + HOVER;
    this.fx.reset();
    this.hurt = this.punch = 0;
  }

  /** `dt` is 0 while the rules stand still, so only the sparks move. */
  draw(g: Roam, dt: number, moving: boolean): void {
    if (this.quality.frame(moving ? dt * 1000 : 0)) this.resize(this.size.w, this.size.h);
    this.time += dt;
    const turn = angle(g.heading - this.yaw);
    // Follows your turns, but when you fly back at the camera it stays put and
    // lets you see what you are running from.
    if (moving) this.yaw += Math.sin(turn) * (Math.abs(turn) > 2.2 ? 0.25 : 1.15) * dt;
    if (g.effects.some((e) => e.kind === 'hurt')) this.hurt = 1;
    this.hurt = Math.max(0, this.hurt - dt * 1.6);
    this.punch = lerp(this.punch, g.rolling > 0 ? 1 : 0, approach(dt, g.rolling > 0 ? 0.05 : 0.25));
    this.home = lerp(this.home, g.homing > 0 ? 1 : 0, approach(dt, 0.6));

    const low = this.planet.height(g.x, g.z);
    this.ground = lerp(this.ground, low, approach(dt, 0.55));
    this.y = Math.max(low + HOVER * 0.7, lerp(this.y, low + HOVER, approach(dt, 0.09)));
    this.placeShip(g, dt);

    const { camera, fx } = this;
    const s = Math.sin(this.yaw), c = Math.cos(this.yaw);
    this.wide = lerp(this.wide, 1 + Math.min(0.2, g.threat * 0.03), approach(dt, 2));
    const far = this.wide * (1 - this.home * 0.1);
    const shake = fx.shake ** 2 * 2.2;
    camera.position.set(
      -s * BACK * far + Math.sin(this.time * 71) * shake,
      this.ground + HIGH * far + Math.sin(this.time * 83) * shake,
      c * BACK * far + Math.sin(this.time * 61) * shake,
    );
    camera.rotation.set(-PITCH, -this.yaw, Math.sin(this.time * 47) * shake * 0.004, 'YXZ');
    const fov = 72 + this.punch * 5;
    if (Math.abs(camera.fov - fov) > 0.01) {
      camera.fov = fov;
      camera.updateProjectionMatrix();
    }
    camera.updateMatrixWorld();

    shipAt.value.set(0, this.y, 0);
    this.world.update(g.x, g.z, camera.position);
    this.actors.update(g, this.time);
    fx.update(g, this.time, dt);
    const { mood } = this.post;
    mood.flash = fx.flash * 0.5;
    mood.hurt = Math.max(this.hurt, g.hull === 1 && g.phase === 'running' ? 0.28 + 0.12 * Math.sin(this.time * 6) : 0);
    mood.rush = this.punch * 0.8;
    mood.danger = g.homing > 0 ? 0.5 : 0;
    this.post.render(this.scene, camera);
  }

  private placeShip(g: Roam, dt: number): void {
    const { group } = this.ship;
    if (dt > 0) {
      const rate = clamp(angle(g.heading - this.lastHeading) / dt, -6, 6);
      this.bank = lerp(this.bank, -rate * 0.17, approach(dt, 0.1));
      this.lastHeading = g.heading;
    }
    // One full roll per dodge.
    const spin = g.rolling > 0 ? (1 - g.rolling / 0.26) * Math.PI * 2 : 0;
    const roll = clamp(this.bank, -0.95, 0.95) - spin;
    group.position.set(0, this.y, 0);
    group.rotation.set(0, -g.heading, roll, 'YXZ');
    group.visible = g.phase !== 'dead';
    this.ship.setState(g.safe > 0 && g.rolling <= 0 && Math.sin(this.time * 38) > 0, clamp(g.rollRest / 0.85, 0, 1));
    this.fittings.update(g.build, this.time);

    if (dt > 0) this.past.unshift({ x: g.x, y: this.y, z: g.z, a: g.heading, roll });
    if (this.past.length > 70) this.past.pop();
    const p = this.past;
    this.trails.forEach((t, k) => {
      const side = k ? 1 : -1;
      t.group.visible = p.length > 2 && group.visible;
      if (p.length < 3) return;
      const points: TrailPoint[] = Array.from({ length: Trail.points }, (_, i) => {
        const h = p[Math.min(p.length - 1, Math.round((i / (Trail.points - 1)) * 27))]!;
        const c = Math.cos(h.a), s = Math.sin(h.a);
        const out = side * ENGINE.x * SIZE, back = ENGINE.z * SIZE;
        const x = out * Math.cos(h.roll);
        return { centre: [h.x + x * c - back * s, h.y + out * Math.sin(h.roll) - 0.05, h.z + x * s + back * c] as Vec3, right: [c, 0, s] as Vec3 };
      });
      t.update(points, [g.x, 0, g.z]);
    });
  }
}

const angle = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));
