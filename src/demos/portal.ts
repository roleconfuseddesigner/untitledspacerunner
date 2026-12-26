import * as THREE from 'three/webgpu';
import { abs, atan, cos, float, Fn, length, max, min, mix, sin, smoothstep, step, texture, time, uniform, uv, vec2, vec4 } from 'three/tsl';
import type { Shader } from '../render/look';
import { noiseTexture } from '../render/noise';
import { brokenRing, DRAWN, PALETTES, type Palette } from './canyon';
import { TURN, type Core } from './core';
import { leaves, skyline } from './paint';
import type { Route } from './route';

// A way into another land: a broken stone ring with that land inside it. The
// view in the ring is painted, not filmed, so it costs one flat card. Its
// layers slide against each other as you move, which is what makes it a window.

type Tints = Record<keyof Palette, Shader>;
/** How much bigger the card is than the way in, to leave room for the glow. */
const CARD = 1.36;

/** Bigger while it's far, so you can see into it in time to choose. Never smaller than the way in really is. */
export const swell = (d: number): number => 1 + Math.max(0, Math.min(1, (d - 50) / 190)) * 0.9;

class Portal {
  readonly group = new THREE.Group();
  private readonly ring: THREE.Mesh;
  private readonly tint = Object.fromEntries((Object.keys(PALETTES[0]!) as (keyof Palette)[]).map((k) => [k, uniform(new THREE.Color())])) as unknown as Tints;
  /** Where you are, seen from the ring. */
  private readonly from = uniform(new THREE.Vector2());
  private land = -1;
  constructor(scene: THREE.Scene, rock: THREE.Material, seed: number, private readonly drawn: boolean) {
    const card = new THREE.Mesh(new THREE.PlaneGeometry(2 * CARD, 2 * CARD), this.look(seed));
    this.ring = new THREE.Mesh(brokenRing(), rock);
    card.renderOrder = 4;
    card.frustumCulled = this.ring.frustumCulled = false;
    this.group.add(card, this.ring);
    this.group.visible = false;
    scene.add(this.group);
  }
  show(land: number, at: readonly [number, number, number], turn: number, size: number, from: { x: number; y: number }, t: number): void {
    if (land !== this.land) for (const k of Object.keys(this.tint) as (keyof Palette)[]) (this.tint[k] as unknown as { value: THREE.Color }).value.set((this.drawn ? DRAWN : PALETTES)[land]![k]);
    this.land = land;
    this.group.visible = true;
    this.group.position.set(...at);
    this.group.rotation.set(0, -turn, 0);
    this.group.scale.setScalar(size);
    this.ring.rotation.z = Math.sin(t * 0.35) * 0.16;
    this.from.value.set(from.x, from.y);
  }

  private look(seed: number): THREE.Material {
    const m = new THREE.MeshBasicNodeMaterial({ fog: false, transparent: true, depthWrite: false });
    m.colorNode = Fn(() => {
      const c = this.tint, out = uv().sub(0.5).mul(2 * CARD) as Shader, r = length(out) as Shader, t = time as Shader, by = this.from as unknown as Shader;
      const angle = atan(out.y, out.x) as Shader;
      // Near the rim the view is drawn round, like water at a drain.
      const twist = r.pow(7).mul(1.5) as Shader, q = vec2(out.x.mul(cos(twist)).sub(out.y.mul(sin(twist))), out.x.mul(sin(twist)).add(out.y.mul(cos(twist)))) as Shader;
      const v = q.mul(vec2(0.95, 0.95)) as Shader;
      // Far away: sky, sun, and the towers of that land.
      const sunAt = vec2(seed ? 0.3 : -0.3, 0.42).add(by.mul(0.03)) as Shader, near = length(v.sub(sunAt)) as Shader;
      const air = mix(c.haze, c.glow, smoothstep(1.2, 0, near).mul(0.8)) as Shader;
      let paint = mix(air, mix(c.high, c.zenith, smoothstep(0.3, 1.1, v.y)), smoothstep(-0.25, 0.75, v.y)) as Shader;
      paint = mix(paint, c.sun.mul(1.15), smoothstep(0.235, 0.22, near));
      const far: Shader = texture(skyline(), vec2(v.x.sub(by.x.mul(0.06)).mul(0.17).add(0.3 + seed * 0.37), v.y.add(0.42).sub(by.y.mul(0.05)).mul(0.62)));
      paint = mix(paint, mix(air, mix(c.high, c.rock, 0.55).mul(0.62), far.r.mul(0.95)), far.a.mul(step(-0.42, v.y)).mul(step(v.y, 1.1)));
      // The sea of cloud, rushing towards you.
      const line = float(-0.3).add(by.y.mul(0.05)) as Shader, down = max(line.sub(v.y), 0.001) as Shader, deep = float(0.16).div(down.add(0.05)) as Shader;
      const heap: Shader = texture(noiseTexture(), vec2(v.x.mul(deep).mul(0.42).add(seed * 0.4), deep.mul(0.3).add(t.mul(0.16))));
      paint = mix(paint, mix(mix(c.shade, c.cloud, smoothstep(0.3, 0.68, heap.r)), air, smoothstep(0.7, 2.6, deep)), smoothstep(0, 0.05, down));
      // Two islands with trees, nearer than the towers.
      const island = (x: number, y: number, size: number, slide: number, cell: number): void => {
        const p = v.sub(vec2(x, y).sub(by.mul(slide))).add(vec2(0, t.mul(0.7).add(x * 9).sin().mul(0.012))).div(size) as Shader;
        const jag: Shader = texture(noiseTexture(), p.mul(0.35).add(x));
        const stone = smoothstep(0.02, 0, abs(p.x).add(jag.r.sub(0.5).mul(0.22)).sub(p.y.add(0.95).mul(0.62))).mul(smoothstep(0.02, 0, p.y)) as Shader;
        paint = mix(paint, mix(c.dark, c.rock, smoothstep(-0.9, 0.1, p.y.sub(p.x.mul(0.5)).add(jag.r.sub(0.5)))).add(c.edge.mul(smoothstep(-0.14, 0, p.y).mul(0.2))), stone);
        const at = p.add(vec2(0.95, 0.12)).div(vec2(1.9, 1.15)) as Shader, inside = step(0.01, at.x).mul(step(at.x, 0.99)).mul(step(0.01, at.y)).mul(step(at.y, 0.99)) as Shader, crown: Shader = texture(leaves(), at.mul(0.5).add(vec2(cell, 0.5)));
        paint = mix(paint, mix(c.leaf, c.bloom, smoothstep(0.15, 0.75, crown.r)), smoothstep(0.3, 0.55, crown.a).mul(inside));
      };
      island(seed ? -0.36 : 0.34, 0.16, 0.24, 0.12, 0);
      island(seed ? 0.42 : -0.46, -0.1, 0.36, 0.2, 0.5);
      // Dark rock at both sides, nearest of all.
      const jag: Shader = texture(noiseTexture(), vec2(seed * 0.3 + 0.1, v.y.mul(0.55))), side = abs(v.x.add(by.x.mul(0.3))).add(jag.r.sub(0.5).mul(0.7)).sub(v.y.abs().mul(0.1)) as Shader;
      paint = mix(paint, mix(c.dark, c.rock, jag.g.mul(0.7)), smoothstep(0.84, 0.88, side));
      // The rim: torn light in the colour of that land.
      const tear: Shader = texture(noiseTexture(), vec2(angle.mul(0.318).add(t.mul(0.05)), r.mul(0.5).sub(t.mul(0.22))));
      const edge = float(1).add(tear.r.sub(0.5).mul(0.1)) as Shader, glow = smoothstep(0.17, 0, abs(r.sub(edge))) as Shader, halo = smoothstep(CARD, 1, r).pow(2).mul(tear.r.mul(0.9).add(0.15)) as Shader;
      const light = mix(c.glow, c.cloud, 0.3).mul(1.5) as Shader;
      paint = mix(paint, light, max(glow.pow(2), smoothstep(edge.sub(0.02), edge.add(0.02), r)));
      return vec4(paint, max(smoothstep(edge.add(0.03), edge, r), min(halo.mul(0.75).add(glow.pow(2)), 1)));
    })();
    return m;
  }
}

export class Portals {
  private readonly two: Portal[];
  constructor(scene: THREE.Scene, rock: THREE.Material, drawn = false) { this.two = [0, 1, 2].map((i) => new Portal(scene, rock, i, drawn)); }
  update(g: Core, route: Route, t: number): void {
    this.two.forEach((p, i) => {
      const w = g.parting?.ways[i];
      p.group.visible = false;
      if (!g.parting || !w || g.parting.s - g.s < -4) return;
      const d = g.parting.s - g.s, on = Math.hypot(w.x - g.x, w.y - g.y) < TURN, k = Math.max(0, Math.min(1, 1 - d / 90));
      // Lined up, it opens to swallow you, so you never see a cut.
      p.show(w.land, route.spot(g.parting.s, w.x, w.y), route.turn(g.parting.s), TURN * (swell(d) + (on ? 1.1 * k * k : 0)), { x: (g.x - w.x) / 30, y: (g.y - w.y) / 30 }, t);
    });
  }
}
