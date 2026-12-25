import * as THREE from 'three/webgpu';
import type { Game } from '../sim/game';
import { approach, clamp, lerp } from '../sim/maths';
import { Rng } from '../sim/rng';
import { threatOf, type Threat } from '../sim/threat';
import { placeOnFrame, type Frame, type Route, type Vec3 } from '../sim/track';
import { Battle } from './battle';
import { BoxBatch, boxOnFrame } from './boxes';
import { hazeNode, paint, PALETTE } from './look';
import { Post } from './post';
import { Quality } from './quality';
import { Reticle } from './reticle';
import { ENGINE, Ship } from './ship';
import { Sky } from './sky';
import { Trail, type TrailPoint } from './trails';
import { Walls } from './walls';
import { World } from './world';

const VIEW_DISTANCE = 460;
/** How closely the camera and its aim follow the ship off centre, 0 to 1. */
const FOLLOW = { x: 0.78, y: 0.88 } as const;
const LOOK_FOLLOW = { x: 0.62, y: 0.8 } as const;
const LOOK_AHEAD = 26;
/** The furthest the camera may trail its ideal spot, in metres. */
const LEASH = 0.95;
const TRAIL_LENGTH = 34;
const MAX_PIXEL_RATIO = 2;

interface Shard {
  mesh: THREE.Mesh;
  velocity: THREE.Vector3;
  spin: THREE.Vector3;
}

/** Draws the game. It reads the rules and never changes them. */
export class View {
  readonly camera = new THREE.PerspectiveCamera(68, 0.46, 0.1, 700);
  private readonly scene = new THREE.Scene();
  private readonly ship = new Ship();
  private readonly trails = [new Trail(), new Trail()];
  private readonly sky: Sky;
  private readonly world: World;
  private readonly walls: Walls;
  private readonly signs = new BoxBatch(24, new THREE.MeshBasicMaterial({ color: 0xffffff, depthTest: false }));
  private readonly dust = new BoxBatch(90, new THREE.MeshBasicMaterial({ color: 0xe8e9ef }));
  private readonly reticle: Reticle;
  private readonly post: Post | null;
  private readonly shards: Shard[] = [];
  private readonly dustSpots: { s: number; x: number; y: number }[] = [];

  private readonly battle: Battle;
  private course: Game['course'] | null = null;
  private path: { s: number; x: number; y: number; route: Route }[] = [];
  private cam = { x: 0, y: 0, roll: 0, lookX: 0, lookY: 0, boost: 0 };
  private lean = { roll: 0, pitch: 0 };
  private crashTime = 0;
  private hits = 0;
  private readonly quality = new Quality();
  private size = { width: 1, height: 1 };
  private readonly calm = matchMedia('(prefers-reduced-motion: reduce)');

  /** `polish` adds glow and grading. Tests have no real graphics, so they skip it. */
  constructor(private readonly renderer: THREE.WebGPURenderer, { polish = false } = {}) {
    this.post = polish ? new Post(renderer) : null;
    this.scene.fogNode = hazeNode(70, VIEW_DISTANCE);
    this.sky = new Sky(this.scene);
    this.world = new World(this.scene);
    this.walls = new Walls(this.scene);
    this.reticle = new Reticle(this.scene);
    this.scene.add(this.signs.mesh, this.dust.mesh);
    this.scene.add(this.ship.group, ...this.trails.map((t) => t.group));

    this.battle = new Battle(this.scene);
    // Both fork signs must show, even when a tower is in the way.
    this.signs.mesh.renderOrder = 1;

    const rng = new Rng(9);
    const dark = paint({ color: PALETTE.hullLight, haze: false });
    for (let i = 0; i < 14; i++) {
      const mesh = new THREE.Mesh(new THREE.TetrahedronGeometry(rng.range(0.2, 0.6)), dark);
      mesh.visible = false;
      this.scene.add(mesh);
      this.shards.push({
        mesh,
        velocity: new THREE.Vector3(rng.range(-9, 9), rng.range(-3, 10), rng.range(-4, 12)),
        spin: new THREE.Vector3(rng.range(-8, 8), rng.range(-8, 8), rng.range(-8, 8)),
      });
    }
    for (let i = 0; i < 80; i++) {
      const a = rng.range(0, 6.28);
      const d = rng.range(7, 22);
      this.dustSpots.push({ s: rng.range(0, 200), x: Math.cos(a) * d, y: Math.sin(a) * d * 0.8 });
    }
  }

  resize(width: number, height: number): void {
    this.size = { width, height };
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, MAX_PIXEL_RATIO) * this.quality.scale);
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
  }

  /** `blend` is how far we are between the last two rule steps, 0 to 1. */
  draw(game: Game, blend: number, dt: number, showAim: boolean): void {
    if (game.course !== this.course) this.newRun(game);
    if (game.phase === 'running' && this.quality.frame(dt * 1000)) this.resize(this.size.width, this.size.height);
    const course = game.course;
    const track = course.track;
    const s = lerp(game.previous.s, game.s, blend);
    const x = lerp(game.previous.x, game.x, blend);
    const y = lerp(game.previous.y, game.y, blend);
    const crashed = game.phase === 'crashed';
    this.crashTime = crashed ? this.crashTime + dt : 0;

    const frame = track.frame(s, game.route);
    const origin = frame.pos;
    this.moveCamera(game, s, x, y, origin, dt);
    this.placeShip(game, frame, x, y, origin, dt, crashed);
    this.drawTrails(game, s, x, y, origin, crashed);

    const behind = s - game.tuning.cameraDistance - 12;
    course.extendTo(s + VIEW_DISTANCE);
    this.walls.draw(course, s, behind, s + VIEW_DISTANCE, origin, this.camOffset);
    this.world.draw(behind - 20, s + VIEW_DISTANCE, origin, game.time);
    this.drawSigns(game, origin);
    this.drawDust(game, s, origin);
    this.battle.draw(game, s, x, y, origin, dt);
    this.sky.update(this.camera, track.yaw(s), game.time, s, origin);

    const threat = threatOf(game);
    this.reticle.draw(game, threat, x, y, s, origin, dt, showAim && !crashed);
    if (!this.post) return this.renderer.render(this.scene, this.camera);
    this.setMood(game, threat, dt);
    this.post.render(this.scene, this.camera);
  }

  /** Feeds the fight into the screen effects. */
  private setMood(game: Game, threat: Threat, dt: number): void {
    const { mood } = this.post!;
    const calm = this.calm.matches ? 0.25 : 1;
    if (game.hits > this.hits) mood.hurt = 1;
    this.hits = game.hits;
    mood.hurt = Math.max(0, mood.hurt - dt * 2.2);
    mood.flash = Math.max(0, mood.flash - dt * 7);
    mood.rush = calm * clamp((game.speed - 70) / 110 + this.cam.boost * 0.6, 0, 1);
    const near = Math.max(threat.wall ? clamp(1 - threat.wallIn / 0.8, 0, 1) : 0, threat.beam ? 0.7 : 0);
    const danger = game.phase === 'running' ? near : 0;
    mood.danger += (danger - mood.danger) * approach(dt, danger > mood.danger ? 0.04 : 0.09);
  }

  private camOffset = { x: 0, y: 0 };

  private newRun(game: Game): void {
    this.course = game.course;
    this.world.reset(game.course);
    this.battle.reset();
    this.walls.reset();
    this.path = [];
    this.cam = { x: 0, y: 0, roll: 0, lookX: 0, lookY: 0, boost: 0 };
    this.lean = { roll: 0, pitch: 0 };
    this.crashTime = 0;
    this.hits = game.hits;
  }

  private moveCamera(game: Game, s: number, x: number, y: number, origin: Vec3, dt: number): void {
    const t = game.tuning;
    const k = approach(dt, t.cameraLag);
    const c = this.cam;
    c.x += (x * FOLLOW.x - c.x) * k;
    c.y += (y * FOLLOW.y - c.y) * k;
    c.lookX += (x * LOOK_FOLLOW.x - c.lookX) * approach(dt, t.cameraLag * 1.6);
    c.lookY += (y * LOOK_FOLLOW.y - c.lookY) * approach(dt, t.cameraLag * 1.6);
    c.x = clamp(c.x, x * FOLLOW.x - LEASH, x * FOLLOW.x + LEASH);
    c.y = clamp(c.y, y * FOLLOW.y - LEASH, y * FOLLOW.y + LEASH);
    c.lookX = clamp(c.lookX, x * LOOK_FOLLOW.x - LEASH, x * LOOK_FOLLOW.x + LEASH);
    c.lookY = clamp(c.lookY, y * LOOK_FOLLOW.y - LEASH, y * LOOK_FOLLOW.y + LEASH);
    c.boost += (game.boost - c.boost) * approach(dt, 0.12);

    const back = t.cameraDistance * (1 + 0.1 * c.boost);
    const lift = 2.9;
    this.camOffset = { x: c.x, y: c.y + lift };
    const from = game.course.track.frame(s - back, game.route, t.cameraRoll);
    const to = game.course.track.frame(s + LOOK_AHEAD, game.route, t.cameraRoll);
    const p = placeOnFrame(from, c.x, c.y + lift);
    const q = placeOnFrame(to, c.lookX, c.lookY + 2.8);
    const cam = this.camera;
    cam.position.set(p[0] - origin[0], p[1] - origin[1], p[2] - origin[2]);
    if (this.battle.shake > 0 && this.crashTime === 0 && !this.calm.matches) {
      const kick = 0.35 * this.battle.shake ** 2;
      cam.position.x += Math.sin(game.time * 90) * kick;
      cam.position.y += Math.cos(game.time * 77) * kick;
    }
    if (this.crashTime > 0 && !this.calm.matches) {
      const shake = 0.5 * Math.exp(-this.crashTime * 9);
      cam.position.x += Math.sin(this.crashTime * 95) * shake;
      cam.position.y += Math.cos(this.crashTime * 80) * shake;
    }
    c.roll = approach(dt, t.cameraLag * 2) * ((x - c.x / FOLLOW.x) * -0.02 - c.roll) + c.roll;
    const cr = Math.cos(c.roll), sr = Math.sin(c.roll);
    cam.up.set(
      from.up[0] * cr - from.right[0] * sr,
      from.up[1] * cr - from.right[1] * sr,
      from.up[2] * cr - from.right[2] * sr,
    );
    cam.lookAt(q[0] - origin[0], q[1] - origin[1], q[2] - origin[2]);
    const wide = this.calm.matches ? 0.3 : 1;
    const fov = t.fov + t.boostFov * c.boost * wide;
    if (Math.abs(cam.fov - fov) > 0.01) {
      cam.fov = fov;
      cam.updateProjectionMatrix();
    }
  }

  private placeShip(game: Game, f: Frame, x: number, y: number, origin: Vec3, dt: number, crashed: boolean): void {
    const rate = game.phase === 'running' ? 120 : 0;
    const vx = (game.x - game.previous.x) * rate;
    const vy = (game.y - game.previous.y) * rate;
    const k = approach(dt, 0.05);
    this.lean.roll += (clamp(vx * -0.022, -0.75, 0.75) - this.lean.roll) * k;
    this.lean.pitch += (clamp(vy * 0.014, -0.4, 0.4) - this.lean.pitch) * k;

    const p = placeOnFrame(f, x, y);
    const g = this.ship.group;
    this.orient(g, f, p, origin);
    g.rotateX(this.lean.pitch);
    g.rotateZ(this.lean.roll);
    g.visible = !crashed;
    const charging = game.mode === 'drag' ? clamp(game.dashCooldown / 0.2, 0, 1) : 0;
    // Blinks while recovering from a hit.
    this.ship.setState(game.invulnerable > 0 && Math.floor(game.invulnerable * 12) % 2 === 0, charging);

    this.shards.forEach(({ mesh, velocity, spin }) => {
      mesh.visible = crashed && this.crashTime < 1.6;
      if (!mesh.visible) return;
      const t = this.crashTime;
      const q = placeOnFrame(f, x + velocity.x * t, y + velocity.y * t - 5 * t * t, -velocity.z * t);
      mesh.position.set(q[0] - origin[0], q[1] - origin[1], q[2] - origin[2]);
      mesh.rotation.set(spin.x * t, spin.y * t, spin.z * t);
    });
  }

  private readonly engine = new THREE.Vector3();
  private readonly basis = new THREE.Matrix4();

  private orient(o: THREE.Object3D, f: Frame, p: Vec3, origin: Vec3): void {
    this.basis.set(
      f.right[0], f.up[0], -f.forward[0], 0,
      f.right[1], f.up[1], -f.forward[1], 0,
      f.right[2], f.up[2], -f.forward[2], 0,
      0, 0, 0, 1,
    );
    o.quaternion.setFromRotationMatrix(this.basis);
    o.position.set(p[0] - origin[0], p[1] - origin[1], p[2] - origin[2]);
  }

  /** Trails follow where the ship has actually been, not just its position. */
  private drawTrails(game: Game, s: number, x: number, y: number, origin: Vec3, crashed: boolean): void {
    for (const t of this.trails) t.group.visible = !crashed;
    if (crashed) return;
    const last = this.path[this.path.length - 1];
    if (!last || s > last.s) this.path.push({ s, x, y, route: game.route });
    const length = TRAIL_LENGTH * (1 + 0.6 * this.cam.boost);
    while (this.path.length > 2 && this.path[1]!.s < s - length - 4) this.path.shift();

    // Points near the ship are pulled onto the real engines, which roll and
    // pitch with it. Further back the trail keeps its own path.
    this.ship.group.updateMatrixWorld();
    const pull: Vec3[] = [];
    const sides: TrailPoint[][] = [[], []];
    let i = this.path.length - 1;
    for (let n = 0; n < Trail.points; n++) {
      const at = s - ENGINE.z - (n / (Trail.points - 1)) * length;
      while (i > 0 && this.path[i - 1]!.s >= at) i--;
      const b = this.path[i]!;
      const a = this.path[i - 1] ?? b;
      const k = b.s > a.s ? clamp((at - a.s) / (b.s - a.s), 0, 1) : 0;
      const px = lerp(a.x, b.x, k);
      const py = lerp(a.y, b.y, k);
      const f = game.course.track.frame(at, b.route);
      [-1, 1].forEach((side, j) => {
        const centre = placeOnFrame(f, px + side * ENGINE.x, py + ENGINE.y);
        if (n === 0) {
          const e = this.engine.set(side * ENGINE.x, ENGINE.y, ENGINE.z).applyMatrix4(this.ship.group.matrixWorld);
          pull[j] = [e.x + origin[0] - centre[0], e.y + origin[1] - centre[1], e.z + origin[2] - centre[2]];
        }
        const k = (1 - n / (Trail.points - 1)) ** 5;
        for (let q = 0; q < 3; q++) centre[q]! += pull[j]![q]! * k;
        sides[j]!.push({ centre, right: f.right });
      });
    }
    this.trails.forEach((t, j) => t.update(sides[j]!, origin));
  }

  /** Big arrows over each branch, readable from the moment the signpost shows. */
  private drawSigns(game: Game, origin: Vec3): void {
    const { fork, forkNotice, track } = game.course;
    this.signs.begin();
    if (game.s > forkNotice - 60 && game.s < fork.start + 10) {
      const f = track.frame(fork.start + 30, 0, 0);
      for (const side of [-1, 1]) {
        for (let n = 0; n < 2; n++) {
          for (const half of [-1, 1]) {
            const tilt = -half * side * 0.8;
            const c = Math.cos(tilt), q = Math.sin(tilt);
            const turned: Frame = {
              ...f,
              right: f.right.map((v, i) => v * c + f.up[i]! * q) as Vec3,
              up: f.up.map((v, i) => v * c - f.right[i]! * q) as Vec3,
            };
            const p = placeOnFrame(f, side * (8 + n * 5), 14 + half * 2.3);
            this.signs.add(boxOnFrame({ ...turned, pos: p }, 0, 0, 7.6, 1.5, 1), origin);
          }
        }
      }
    }
    this.signs.end();
  }

  /** Specks that stretch with speed. They stay outside the playfield. */
  private drawDust(game: Game, s: number, origin: Vec3): void {
    this.dust.begin();
    const length = 0.4 + 2.2 * (game.speed / 100) + 7 * this.cam.boost;
    const width = 0.05 + 0.03 * this.cam.boost;
    for (const d of this.dustSpots) {
      const at = s - 10 + ((((d.s - s) % 200) + 200) % 200);
      const f = this.course!.track.frame(at, game.route);
      this.dust.add(boxOnFrame(f, d.x, d.y, width, width, length), origin);
    }
    this.dust.end();
  }
}
