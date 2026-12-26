import * as THREE from 'three/webgpu';
import { abs, atan, clamp, color, dot, float, fract, length, max, mix, screenCoordinate, sin, smoothstep, step, texture, time, uniform, uv, vec2, vec3, vec4 } from 'three/tsl';
import { PAPER } from './ink';
import type { Shader } from './look';
import { noiseTexture } from './noise';

/** The glow is built from smaller and smaller copies of the picture. */
const LEVELS = 5;
/** The first copy is a quarter of the screen each way, which keeps it cheap. */
const FIRST = 4;
const SAMPLES = 4;
/** How far the pen reaches to each side, in points on a phone 932 tall. */
const NIB = 0.5;

/** What the fight asks of the screen, each 0 to 1. */
export interface Mood {
  /** White-hot, for the biggest hits. */
  flash: number;
  /** Red at the edges after you are hit. */
  hurt: number;
  /** Streaks towards the edges at speed. */
  rush: number;
  /** Red creeping in while something is about to hit you. */
  danger: number;
  /** A black and white comic frame, for the biggest hits. */
  ink: number;
  /** Drawn speed lines at the edges. */
  lines: number;
  /** Time runs slow: colour drains to a cold violet, and only what glows stays warm. */
  still: number;
  /** White cloud over everything. */
  cloud: number;
  /** Seen through water: everything sways a little. */
  soak: number;
  /** Where a sheet of water runs over the glass, from 0 at the foot to 1 at the top, or below 0 for none. */
  tide: number;
}

const quad = (node: Shader): THREE.QuadMesh => {
  const m = new THREE.NodeMaterial();
  m.fragmentNode = node;
  m.depthTest = m.depthWrite = false;
  return new THREE.QuadMesh(m);
};

/**
 * Turns the plain picture into the final one: glow around anything brighter
 * than white, deep contrast, dark corners and streaks at speed.
 *
 * It replaces the copy Three.js makes for every frame anyway, so the only
 * extra cost is the glow, which works on small pictures.
 */
export class Post {
  readonly mood: Mood = { flash: 0, hurt: 0, rush: 0, danger: 0, ink: 0, lines: 0, still: 0, cloud: 0, soak: 0, tide: -1 };
  private readonly scene: THREE.RenderTarget;
  private readonly down: THREE.RenderTarget[] = [];
  private readonly up: THREE.RenderTarget[] = [];
  private readonly downQuads: THREE.QuadMesh[] = [];
  private readonly upQuads: THREE.QuadMesh[] = [];
  private readonly final: THREE.QuadMesh;
  private readonly texels: { value: THREE.Vector2 }[] = [];
  private readonly encode = uniform(1);
  private readonly flash = uniform(0);
  private readonly hurt = uniform(0);
  private readonly rush = uniform(0);
  private readonly danger = uniform(0);
  private readonly ink = uniform(0);
  private readonly lines = uniform(0);
  private readonly still = uniform(0);
  private readonly cloud = uniform(0);
  private readonly soak = uniform(0);
  private readonly tide = uniform(-1);
  private readonly size = new THREE.Vector2();
  private readonly seen = new THREE.Vector2();

  /** One step of the pen, in the picture's own measure. */
  private readonly nib = uniform(new THREE.Vector2());

  /** Flat colour and pen lines, for scenes prepared with `ink`. */
  drawn = false;
  private drawing: THREE.QuadMesh | null = null;

  constructor(private readonly renderer: THREE.WebGPURenderer) {
    const options = { type: THREE.HalfFloatType, depthBuffer: false } as const;
    this.scene = new THREE.RenderTarget(1, 1, { type: THREE.HalfFloatType, samples: SAMPLES });
    for (let i = 0; i < LEVELS; i++) this.down.push(new THREE.RenderTarget(1, 1, options));
    for (let i = 0; i < LEVELS - 1; i++) this.up.push(new THREE.RenderTarget(1, 1, options));

    const texel = (): Shader => {
      const u = uniform(new THREE.Vector2());
      this.texels.push(u as unknown as { value: THREE.Vector2 });
      return u;
    };
    const around = (t: THREE.Texture, step: Shader, reach: number): Shader => {
      const at = (x: number, y: number): Shader => (texture(t, uv().add(vec2(x, y).mul(step).mul(reach))) as Shader).rgb;
      return [at(-1, -1), at(1, -1), at(-1, 1), at(1, 1)];
    };

    // Shrink: keep only what is brighter than white, then halve four times.
    let from: THREE.RenderTarget = this.scene;
    for (let i = 0; i < LEVELS; i++) {
      const taps: Shader[] = around(from.texture, texel(), 1);
      const hot = (c: Shader): Shader => {
        const top = max(c.r, max(c.g, c.b));
        // Capped, so one tiny spark can't flicker across the whole screen.
        return clamp(c, 0, 12).mul(smoothstep(0.82, 1.5, top));
      };
      const all = taps.map((c) => (i === 0 ? hot(c) : c)).reduce((a: Shader, b: Shader) => a.add(b)) as Shader;
      this.downQuads.push(quad(vec4(all.mul(0.25), 1)));
      from = this.down[i]!;
    }
    // Grow back, adding each size on the way, so light has a core and a wide halo.
    for (let i = LEVELS - 2; i >= 0; i--) {
      const wide = i === LEVELS - 2 ? this.down[LEVELS - 1]! : this.up[i + 1]!;
      // Eight reads in a circle, so a small light gets a round halo, not a square one.
      const step = texel();
      const ring = (reach: number, turn: number): Shader => [0, 1, 2, 3].map((k) => {
        const a = (k * Math.PI) / 2 + turn;
        return (texture(wide.texture, uv().add(vec2(Math.cos(a) * reach, Math.sin(a) * reach).mul(step))) as Shader).rgb;
      }).reduce((a: Shader, b: Shader) => a.add(b));
      const soft = ring(0.75, Math.PI / 4).mul(2).add(ring(1.5, 0)).div(12);
      const own = (texture(this.down[i]!.texture, uv()) as Shader).rgb;
      this.upQuads.push(quad(vec4(own.mul(0.55).add(soft.mul(0.85)), 1)));
    }
    this.final = quad(this.grade());
  }

  private grade(): Shader {
    const at: Shader = uv();
    const out = at.sub(0.5);
    const far = length(out.mul(vec2(0.8, 1.15)));
    // Pulled towards the middle more at the edges, so what matters stays sharp.
    const pull = out.mul(smoothstep(0.2, 0.75, far)).mul(this.rush.mul(0.05).add(this.hurt.mul(0.05)).add(0.004));
    const tap = (k: number): Shader => (texture(this.scene.texture, at.sub(pull.mul(k))) as Shader).rgb;
    const a = tap(0), b = tap(1), c = tap(2), d = tap(3);
    // Red leads and blue lags, which gives a slight lens fringe at speed.
    const picture = vec3(
      a.r.mul(0.4).add(b.r.mul(0.3)).add(c.r.mul(0.2)).add(d.r.mul(0.1)),
      a.g.add(b.g).add(c.g).add(d.g).mul(0.25),
      a.b.mul(0.1).add(b.b.mul(0.2)).add(c.b.mul(0.3)).add(d.b.mul(0.4)),
    );
    const glow = (texture(this.up[0]!.texture, at) as Shader).rgb;
    let light: Shader = picture.add(glow.mul(0.95));

    const corner = smoothstep(0.32, 0.82, far);
    light = light.mul(mix(vec3(1), vec3(0.42, 0.34, 0.56), corner));
    const warn = max(this.hurt, this.danger.mul(0.35));
    light = mix(light, light.mul(vec3(0.7, 0.35, 0.4)).add(vec3(1.1, 0.04, 0.06).mul(corner)), warn.mul(smoothstep(0.24, 0.7, far)));
    light = light.add(vec3(1.4, 1.15, 1).mul(this.flash).mul(float(1).sub(far.mul(0.6))));

    // A film-like curve: rich shadows, and very hot colours burn out to white.
    const x = light.mul(0.72);
    const curve: Shader = clamp(x.mul(x.mul(2.51).add(0.03)).div(x.mul(x.mul(2.43).add(0.59)).add(0.14)), 0, 1);
    const grey: Shader = dot(curve, vec3(0.2126, 0.7152, 0.0722));
    // Shadows lean indigo and colours a little richer than life.
    const rich = clamp(mix(vec3(grey), curve, 1.16), 0, 1);
    const toned = rich.add(color(0x2a1f5c).mul(float(1).sub(smoothstep(0, 0.22, grey))).mul(0.12));
    // Pen strokes towards the middle, redrawn twelve times a second.
    const turn: Shader = (atan as Shader)(out.y, out.x);
    const ray = texture(noiseTexture(), vec2(turn.mul(16 / 6.28319), (time as Shader).mul(12).floor().mul(0.137))) as Shader;
    const stroke: Shader = smoothstep(0.6, 0.72, ray.a.add(far.sub(0.6).mul(0.7))).mul(smoothstep(0.34, 0.7, far)).mul(this.lines);
    // Slowed: cold and pale, but hot colours stay hot, so danger is easier to see than ever.
    const heat = smoothstep(0.12, 0.4, toned.r.sub(max(toned.g, toned.b))) as Shader, cold = vec3(grey).mul(vec3(0.62, 0.8, 1.16)).add(vec3(0.03, 0.05, 0.11)) as Shader;
    const slowed = mix(toned, mix(cold, toned.mul(1.12), heat), this.still.mul(0.86)) as Shader;
    const cloudy = mix(slowed, vec3(0.93, 0.74, 0.74).add(ray.a.mul(0.02)), this.cloud) as Shader;
    const inked = mix(cloudy, vec3(1, 0.93, 0.8), stroke.mul(0.42)) as Shader;
    const comic: Shader = mix(inked, mix(vec3(0.004, 0, 0.012), vec3(1, 0.97, 0.94), smoothstep(0.1, 0.14, dot(inked, vec3(0.3, 0.5, 0.2)))), step(0.45, this.ink)) as Shader;
    const srgb = mix(comic.mul(12.92), comic.pow(1 / 2.4).mul(1.055).sub(0.055), smoothstep(0.003, 0.0032, comic));
    // Tiny speckle hides bands in smooth sky.
    const speck: Shader = (fract((sin(dot(screenCoordinate.xy, vec2(12.9898, 78.233))) as Shader).mul(43758.5453)) as Shader).sub(0.5).div(160);
    return vec4((mix(comic, srgb, this.encode) as Shader).add(speck).clamp(0, 1), 1);
  }

  /** The drawn look: clean colour as it was mixed, and one even line around everything. */
  private draw(): Shader {
    const raw: Shader = uv(), t = time as Shader, wave = raw.x.mul(9).add(t.mul(7)).sin().mul(0.022).add(raw.x.mul(23).sub(t.mul(11)).sin().mul(0.01)) as Shader;
    // The edge of the water as it runs over the glass, and the bright bend just behind it.
    const edge = abs(raw.y.sub(this.tide).add(wave)) as Shader, sheet = smoothstep(0.16, 0, edge).mul(step(0, this.tide)) as Shader;
    const at: Shader = raw.add(vec2(raw.y.mul(21).add(t.mul(2.6)).sin(), raw.x.mul(17).sub(t.mul(2.1)).sin()).mul(this.soak.mul(0.003))).add(vec2(raw.x.mul(40).sin().mul(0.012), 0.05).mul(sheet)).clamp(0, 1);
    const out = raw.sub(0.5) as Shader, far = length(out.mul(vec2(0.8, 1.15))) as Shader;
    const read = (x: number, y: number): Shader => texture(this.scene.texture, at.add(vec2(x, y).mul(this.nib as unknown as Shader))) as Shader;
    const here = read(0, 0), glow = (texture(this.up[0]!.texture, at) as Shader).rgb as Shader;
    let light = here.rgb.add(glow.mul(0.45)) as Shader;
    const warn = max(this.hurt, this.danger.mul(0.35)) as Shader, corner = smoothstep(0.32, 0.82, far) as Shader;
    light = mix(light, light.mul(vec3(0.8, 0.4, 0.42)).add(vec3(0.8, 0.02, 0.05).mul(corner)), warn.mul(smoothstep(0.24, 0.7, far)));
    light = light.add(vec3(1.4, 1.15, 1).mul(this.flash).mul(float(1).sub(far.mul(0.6))));
    // On a flat face the two sides cancel out. At a corner or an outline they don't.
    const jump = abs(read(-1, 0).a.add(read(1, 0).a).sub(here.a.mul(2))).add(abs(read(0, -1).a.add(read(0, 1).a).sub(here.a.mul(2)))) as Shader;
    // Light is never drawn on, so shots and engines stay clean.
    const pen = smoothstep(0.035, 0.1, jump).mul(smoothstep(1.5, 1.05, max(here.r, here.g, here.b))) as Shader;
    // The low sun runs along every upper edge that stands in front of something far.
    const lip = smoothstep(0.12, 0.4, here.a.sub(read(-1.6, 2.6).a)).mul(smoothstep(0.02, 0.3, dot(here.rgb, vec3(0.33)))) as Shader;
    light = light.add(vec3(1, 0.5, 0.22).mul(lip).mul(dot(here.rgb, vec3(0.33)).add(0.1)).mul(0.9)) as Shader;
    light = mix(light, vec3(0.8, 0.93, 0.95), smoothstep(0.016, 0.006, edge).mul(step(0, this.tide)).mul(0.75)).add(vec3(0.05, 0.12, 0.12).mul(sheet)) as Shader;
    // Dark corners, and a gentle curve that keeps blacks deep.
    light = light.mul(mix(vec3(1), vec3(0.5, 0.42, 0.56), corner));
    const x = light.mul(1.12) as Shader, rolled = x.div(x.mul(0.42).add(0.72)) as Shader, deep = mix(rolled.mul(rolled).mul(1.5), rolled, smoothstep(0, 0.3, rolled)) as Shader;
    const flat = clamp(deep, 0, 1) as Shader, grey = dot(flat, vec3(0.2126, 0.7152, 0.0722)) as Shader;
    const lined = mix(flat, flat.mul(0.14).add(vec3(0.006, 0.003, 0.01)), pen.mul(0.8)) as Shader;
    const turn: Shader = (atan as Shader)(out.y, out.x), ray = texture(noiseTexture(), vec2(turn.mul(16 / 6.28319), (time as Shader).mul(12).floor().mul(0.137))) as Shader;
    const stroke = smoothstep(0.6, 0.72, ray.a.add(far.sub(0.6).mul(0.7))).mul(smoothstep(0.34, 0.7, far)).mul(this.lines).mul(this.rush.mul(0.3)) as Shader;
    const heat = smoothstep(0.12, 0.4, lined.r.sub(max(lined.g, lined.b))) as Shader, cold = vec3(grey).mul(vec3(0.62, 0.8, 1.16)).add(vec3(0.03, 0.05, 0.11)).mul(pen.mul(-0.8).add(1)) as Shader;
    const slowed = mix(lined, mix(cold, lined.mul(1.12), heat), this.still.mul(0.86)) as Shader;
    const cloudy = mix(slowed, vec3(0.93, 0.74, 0.74), this.cloud) as Shader, streaked = mix(cloudy, vec3(1, 0.93, 0.8), stroke.mul(0.42)) as Shader;
    const comic = mix(streaked, mix(vec3(0.004, 0, 0.012), vec3(1, 0.97, 0.94), smoothstep(0.2, 0.24, dot(streaked, vec3(0.3, 0.5, 0.2)))), step(0.45, this.ink)) as Shader;
    const srgb = mix(comic.mul(12.92), comic.pow(1 / 2.4).mul(1.055).sub(0.055), smoothstep(0.003, 0.0032, comic)) as Shader;
    return vec4((mix(comic, srgb, this.encode) as Shader).clamp(0, 1), 1);
  }

  private fit(): void {
    this.renderer.getDrawingBufferSize(this.size);
    if (this.size.equals(this.seen)) return;
    this.seen.copy(this.size);
    const { x, y } = this.size;
    this.scene.setSize(x, y);
    // The same line on every screen: about as wide as a fine pen on a phone.
    this.nib.value.set(NIB * y / 932 / x, NIB / 932);
    const sizes = this.down.map((_, i) => [Math.max(2, Math.round(x / (FIRST << i))), Math.max(2, Math.round(y / (FIRST << i)))] as const);
    this.down.forEach((t, i) => t.setSize(...sizes[i]!));
    this.up.forEach((t, i) => t.setSize(...sizes[i]!));
    // How far apart to read. One step in the picture being read from.
    const from = [[x, y] as const, ...sizes.slice(0, -1)];
    from.forEach(([w, h], i) => this.texels[i]!.value.set(1 / w, 1 / h));
    for (let i = LEVELS - 2, n = LEVELS; i >= 0; i--, n++) this.texels[n]!.value.set(1 / sizes[i + 1]![0], 1 / sizes[i + 1]![1]);
  }

  render(scene: THREE.Scene, camera: THREE.Camera): void {
    const { renderer, mood } = this;
    this.fit();
    for (const k of ['flash', 'hurt', 'rush', 'danger', 'ink', 'lines', 'still', 'cloud', 'soak', 'tide'] as const) this[k].value = mood[k];
    const target = renderer.getRenderTarget();
    const space = renderer.outputColorSpace;
    // This class does the final colour step, so Three.js mustn't do it too.
    renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
    this.encode.value = target === null ? 1 : 0;

    renderer.setRenderTarget(this.scene);
    const clear = renderer.getClearAlpha();
    if (this.drawn) renderer.setClearAlpha(PAPER);
    renderer.render(scene, camera);
    renderer.setClearAlpha(clear);
    this.downQuads.forEach((q, i) => {
      renderer.setRenderTarget(this.down[i]!);
      q.render(renderer);
    });
    this.upQuads.forEach((q, n) => {
      renderer.setRenderTarget(this.up[LEVELS - 2 - n]!);
      q.render(renderer);
    });
    renderer.setRenderTarget(target);
    (this.drawn ? (this.drawing ??= quad(this.draw())) : this.final).render(renderer);
    renderer.outputColorSpace = space;
  }
}
