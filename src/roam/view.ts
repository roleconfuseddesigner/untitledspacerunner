import * as THREE from 'three/webgpu';
import { Post } from '../render/post';
import { Quality } from '../render/quality';
import { ENGINE, Ship } from '../render/ship';
import { Trail, type TrailPoint } from '../render/trails';
import { approach, clamp, lerp } from '../sim/maths';
import type { Vec3 } from '../sim/track';
import { Actors } from './actors';
import { Fittings } from './fittings';
import { Fx } from './fx';
import type { Planet } from './planet';
import { ROLL, type Roam } from './roam';
import { bend, FAR, setBend, shipAt, veer, World } from './world';

const SIZE = 1.12;
/** Low and close behind, so you feel every bank and dive. */
const BACK = 11.5;
const HIGH = 3.3;

/** Draws the planet and everything on it. Never changes the rules. */
export class RoamView {
  readonly camera = new THREE.PerspectiveCamera(80, 1, 0.5, FAR + 400);
  readonly fx: Fx;
  private readonly scene = new THREE.Scene();
  private readonly world: World;
  private readonly actors: Actors;
  private readonly ship = new Ship();
  private readonly fittings: Fittings;
  private readonly trails = [new Trail(), new Trail()] as const;
  private readonly post: Post;
  private readonly quality = new Quality();
  private past: { x: number; y: number; s: number; roll: number }[] = [];
  private cam = { x: 0, y: 24, roll: 0, yaw: 0, pitch: 0 };
  private bank = 0;
  private way = { pitch: 0, yaw: 0 };
  /** Your sideways and upward speed, smoothed, for leaning. */
  private lean = { x: 0, y: 0 };
  private time = 0;
  private size = { w: 1, h: 1 };
  private hurt = 0;
  private punch = 0;
  private drive = 0;

  constructor(private readonly renderer: THREE.WebGPURenderer, private readonly planet: Planet) {
    this.world = new World(this.scene, planet);
    this.actors = new Actors(this.scene);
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

  reset(g: Roam): void {
    this.past = [];
    this.cam = { x: g.x, y: g.y, roll: 0, yaw: 0, pitch: 0 };
    this.fx.reset();
    this.hurt = this.punch = this.drive = this.bank = 0;
    this.lean = { x: 0, y: 0 };
  }

  /** `dt` is 0 while the rules stand still, so only the sparks move. */
  draw(g: Roam, dt: number, moving: boolean): void {
    if (this.quality.frame(moving ? dt * 1000 : 0)) this.resize(this.size.w, this.size.h);
    this.time += dt;
    setBend(g.s);
    // The way the world runs just ahead: ship and camera point along it.
    this.way = { pitch: Math.atan2(-bend(0, -46), 46), yaw: Math.atan2(-veer(-46), 46) };
    if (g.effects.some((e) => e.kind === 'hurt')) this.hurt = 1;
    this.hurt = Math.max(0, this.hurt - dt * 1.6);
    this.punch = lerp(this.punch, g.rolling > 0 ? 1 : 0, approach(dt, g.rolling > 0 ? 0.04 : 0.22));
    this.drive = lerp(this.drive, g.drive > 0 ? 1 : 0, approach(dt, 0.14));
    this.placeShip(g, dt);

    const { camera, cam, fx } = this;
    // The camera trails behind and leans into turns, so the ship swings about the glass.
    if (dt > 0) {
      cam.x = lerp(cam.x, g.x, approach(dt, 0.06));
      cam.y = lerp(cam.y, g.y, approach(dt, 0.07));
      cam.roll = lerp(cam.roll, clamp(this.lean.x * -0.0042, -0.3, 0.3), approach(dt, 0.1));
      cam.yaw = lerp(cam.yaw, clamp(this.lean.x * -0.0016, -0.12, 0.12), approach(dt, 0.12));
      cam.pitch = lerp(cam.pitch, clamp(this.lean.y * 0.0025, -0.12, 0.12), approach(dt, 0.12));
    }
    const shake = fx.shake ** 2 * 0.8 + this.drive * 0.045 + g.skim * 0.06;
    const back = BACK - this.drive * 2.6 + this.punch * 1.2;
    // The ship leads, the camera follows, but never so far that it leaves the glass.
    const soft = (v: number, most: number): number => most * Math.tanh(v / most);
    const x = soft(cam.x - g.x, 2.5), y = g.y + HIGH + soft(cam.y - g.y, 2.4);
    // Never inside the hill behind you.
    const floor = this.planet.height(g.x + x, g.s - back) + 1.6;
    camera.position.set(x + veer(back) + Math.sin(this.time * 71) * shake, Math.max(y, floor) - bend(0, back) + Math.sin(this.time * 83) * shake, back + Math.sin(this.time * 61) * shake);
    camera.rotation.set(-0.04 + cam.pitch + this.way.pitch, cam.yaw + this.way.yaw, cam.roll + Math.sin(this.time * 47) * shake * 0.02, 'YXZ');
    camera.fov = 80 + Math.min(9, (g.speed - 78) * 0.13) + this.drive * 13 + this.punch * 5;
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();

    shipAt.value.set(0, g.y, 0);
    this.world.update(g, camera.position, this.time);
    this.actors.update(g, this.time);
    fx.update(g, this.time, dt);
    const { mood } = this.post;
    mood.flash = fx.flash * 0.45;
    mood.ink = moving ? fx.ink : 0;
    mood.hurt = Math.max(this.hurt, g.hull === 1 && g.phase === 'running' ? 0.28 + 0.12 * Math.sin(this.time * 6) : 0);
    mood.rush = Math.max(this.punch * 0.8, this.drive);
    mood.lines = clamp((g.speed - 74) / 60, 0, 0.55) + this.drive * 0.5 + this.punch * 0.4 + g.skim * 0.25;
    mood.danger = Math.min(1, g.latched * 0.35);
    this.post.render(this.scene, camera);
  }

  private placeShip(g: Roam, dt: number): void {
    const { group } = this.ship;
    if (dt > 0) {
      this.lean.x = lerp(this.lean.x, g.vx, approach(dt, 0.045));
      this.lean.y = lerp(this.lean.y, g.vy, approach(dt, 0.045));
      this.bank = lerp(this.bank, clamp(-this.lean.x * 0.0165, -1.05, 1.05), approach(dt, 0.03));
    }
    // One full barrel roll per dodge.
    const spin = g.rolling > 0 ? (1 - g.rolling / ROLL.time) * Math.PI * 2 * (g.roll.x < 0 ? 1 : -1) : 0;
    const roll = this.bank + spin;
    group.position.set(0, g.y, 0);
    group.rotation.set(clamp(this.lean.y * 0.0105, -0.5, 0.5) + this.way.pitch, clamp(-this.lean.x * 0.0055, -0.4, 0.4) + this.way.yaw, roll, 'YXZ');
    group.visible = g.phase !== 'dead';
    this.ship.setState(g.safe > 0 && g.rolling <= 0 && g.drive <= 0 && Math.sin(this.time * 38) > 0, clamp(g.rollRest / ROLL.rest, 0, 1));
    this.fittings.update(g.build, this.time);

    if (dt > 0) this.past.unshift({ x: g.x, y: g.y, s: g.s, roll });
    if (this.past.length > 40) this.past.pop();
    const p = this.past;
    this.trails.forEach((t, k) => {
      const side = k ? 1 : -1;
      t.group.visible = p.length > 2 && group.visible;
      if (p.length < 3) return;
      const points: TrailPoint[] = Array.from({ length: Trail.points }, (_, i) => {
        const h = p[Math.min(p.length - 1, Math.round((i / (Trail.points - 1)) * 24))]!;
        const out = side * ENGINE.x * SIZE;
        // A long ribbon that keeps the shape of your last turns.
        const z = (g.s - h.s) * 0.55 + ENGINE.z * SIZE;
        return { centre: [h.x + veer(z) + out * Math.cos(h.roll), h.y - bend(0, z) + out * Math.sin(h.roll), z] as Vec3, right: [Math.cos(h.roll) * 0.5, Math.sin(h.roll) * 0.5, 0] as Vec3 };
      });
      t.update(points, [g.x, 0, 0]);
    });
  }
}
