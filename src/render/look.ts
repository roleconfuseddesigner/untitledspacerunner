import * as THREE from 'three/webgpu';
import {
  cameraPosition, clamp, color, dot, exp, float, fog, Fn, max, mix, normalize, normalWorld, positionView, positionWorld,
  smoothstep, uniform, vec3,
} from 'three/tsl';

// The one place that decides how the world is lit. Everything solid uses
// paint(), and everything far away melts into skyColour(), so land and sky
// always match.

/** Violet dusk: warm light low ahead, cool shadows, crimson for your ship. */
export const PALETTE = {
  zenith: 0x28315f,
  high: 0x5e5f9c,
  mid: 0xc48bb4,
  glow: 0xffa68c,
  sun: 0xffe3c0,
  below: 0xa58bc0,
  deep: 0x6d6399,

  rock: 0x5b4a6e,
  rockWarm: 0x8a5a68,
  ruin: 0x6f6488,
  moss: 0x4c5a4a,
  water: 0xe8e4ff,
  cloud: 0xf3b9c4,
  cloudShade: 0x9a86bd,

  hull: 0x241c2b,
  hullLight: 0x43303f,
  crimson: 0xff2342,
  banner: 0xc7213c,
} as const;

/** Points at the sun. The track mostly heads towards -z, so it sits ahead. */
export const SUN_DIRECTION = new THREE.Vector3(0.16, 0.13, -1).normalize();
const sunDirection = uniform(SUN_DIRECTION);
/** Where the sun is drawn. The sky lags behind turns, so this drifts a little from the light. */
export const skySun = uniform(SUN_DIRECTION.clone());

// Three's shader types are stricter than the shaders. This is the one place
// that loosens them.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Shader = any;

/** The sky's base colour in any direction. Haze uses it too. */
export const skyColour: (direction: Shader) => Shader = Fn(([direction]: Shader[]) => {
  const d = normalize(direction);
  const up = d.y;
  const toSun = clamp(dot(d, skySun), 0, 1);
  const warm = toSun.pow(5);
  const horizon = mix(color(PALETTE.mid), color(PALETTE.glow), warm);
  const sky = mix(
    mix(horizon, color(PALETTE.high), smoothstep(0.02, 0.32, up)),
    color(PALETTE.zenith), smoothstep(0.24, 0.68, up),
  );
  const under = mix(color(PALETTE.below), color(PALETTE.deep), smoothstep(0.1, 0.8, up.negate()));
  const base = mix(sky, mix(under, horizon, warm.mul(0.6)), smoothstep(0.02, -0.12, up));
  return base.add(color(PALETTE.sun).mul(toSun.pow(60).mul(0.35)));
});

export interface PaintOptions {
  /** Base colour. Instance colours multiply it. */
  color?: number;
  /** 0 to 1: how much the low sun catches the edges. */
  rim?: number;
  /** 0 to 1: how bright the shaded side stays. */
  fill?: number;
  /** Off for things that must stay crisp, like the ship. */
  haze?: boolean;
  flat?: boolean;
  side?: THREE.Side;
}

/**
 * Painted shading: a cool shadow, a warm light and one soft step between them,
 * with a bright edge where the sun sits behind. No textures or shadow maps, so
 * it is cheap on a phone.
 */
export function paint({ color: base = 0xffffff, rim = 0.5, fill = 0.5, haze = true, flat = true, side = THREE.FrontSide }: PaintOptions = {}): THREE.MeshBasicNodeMaterial {
  const m = new THREE.MeshBasicNodeMaterial({ color: base, side, fog: haze });
  (m as Shader).flatShading = flat;
  const n = normalize(normalWorld);
  const toEye = normalize(cameraPosition.sub(positionWorld));
  // The light comes from ahead, so lift it: otherwise all you see is shade.
  const key = normalize(sunDirection.add(vec3(-0.75, 0.95, 0.55)));
  const lit = smoothstep(-0.05, 0.75, dot(n, key));
  const top = smoothstep(0.2, 1, n.y);
  const shade = mix(vec3(0.46, 0.42, 0.78), vec3(0.72, 0.64, 1), float(fill));
  const light = (mix(shade, vec3(1.45, 1.1, 1.02), lit) as Shader).add(vec3(0.16, 0.1, 0.2).mul(top));
  const edge = clamp(float(1).sub(max(dot(n, toEye), 0)), 0, 1).pow(3).mul(clamp(dot(n, sunDirection).mul(0.5).add(0.6), 0, 1));
  m.colorNode = color(base).mul(light).add(color(PALETTE.glow).mul(edge).mul(rim));
  return m;
}

/** Haze thickens with distance, and faster below the track, like a cloud sea. */
export function hazeNode(near: number, far: number): Shader {
  const away = positionView.z.negate();
  const distance = smoothstep(near, far, away);
  const depth = clamp(positionWorld.y.add(26).negate().div(70), 0, 1).mul(float(1).sub(exp(away.div(-90))));
  return fog(skyColour(positionWorld.sub(cameraPosition)), clamp(max(distance.pow(0.8), depth), 0, 1));
}
