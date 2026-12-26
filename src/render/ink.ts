import * as THREE from 'three/webgpu';
import { cameraPosition, dot, float, length, log2, max, mix, normalize, normalWorld, output, positionWorld, smoothstep, vec3, vec4 } from 'three/tsl';
import type { Shader } from './look';

// The drawn look, after French "clear line" comics: flat colour, two tones and
// one even pen line. The line needs to know where one surface ends and the next
// begins. Every solid thing leaves that in the picture's spare fourth channel,
// so the scene is never drawn twice and no second picture is kept.

/** Beyond this many metres nothing gets a line. The haze does the work there. */
const FAR = 520;
/** How much a change of distance counts, next to a change of angle. */
const DEPTH = 0.3;
/** What the empty sky holds. */
export const PAPER = 1;

/**
 * One number for "which surface is this". It jumps where a surface turns a
 * corner or something else stands behind it, and changes evenly along a flat face.
 * Both jumps shrink with distance, so far lines fade by themselves.
 */
const surface = (face: Shader | null): Shader => {
  const away = max(length(positionWorld.sub(cameraPosition)), 1) as Shader, near = smoothstep(FAR * 0.55, 40, away) as Shader;
  // Uneven weights, so two faces rarely share a number by chance.
  const turn = (face ?? dot(normalize(normalWorld), vec3(0.31, 0.53, 0.19))) as Shader;
  return float(PAPER).add(max(log2(float(FAR).div(away)), 0).mul(DEPTH)).add(turn.add(1).mul(0.5).mul(near)) as Shader;
};

const ALREADY = new WeakSet<THREE.Material>();
/** How a material takes part. `glow` never gets a line; a number is one flat surface, whatever its shape. */
export type Pen = 'glow' | number;

/** Prepares everything in `root` for the pen. See-through things leave the lines behind them alone. */
export function ink(root: THREE.Object3D): void {
  root.traverse((o) => {
    const m = (o as THREE.Mesh).material as THREE.NodeMaterial | undefined;
    if (!m || ALREADY.has(m)) return;
    ALREADY.add(m);
    const pen = m.userData.pen as Pen | undefined;
    if (!m.transparent && pen !== 'glow') {
      m.outputNode = vec4((output as Shader).rgb, surface(pen === undefined ? null : float(pen) as Shader));
      return;
    }
    const added = m.blending === THREE.AdditiveBlending;
    m.blending = THREE.CustomBlending;
    m.blendSrc = m.transparent ? THREE.SrcAlphaFactor : THREE.OneFactor;
    m.blendDst = added ? THREE.OneFactor : m.transparent ? THREE.OneMinusSrcAlphaFactor : THREE.ZeroFactor;
    m.blendSrcAlpha = THREE.ZeroFactor;
    m.blendDstAlpha = THREE.OneFactor;
  });
}

/** Two flat tones with a clean cut between them. */
export const band = (shade: Shader, lit: Shader, at: Shader, cut = 0.5): Shader => mix(shade, lit, smoothstep(cut - 0.015, cut + 0.015, at)) as Shader;
