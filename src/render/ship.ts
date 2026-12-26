import * as THREE from 'three/webgpu';
import {
  abs, attribute, cameraPosition, clamp, color, dot, exp, float, Fn, length, mix, normalize, normalWorld, positionGeometry,
  positionWorld, smoothstep, texture, time, uniform, vec3, vec4,
} from 'three/tsl';
import { PLAIN, type Worn } from '../demos/frames';
import shipsUrl from './art/ships.webp';
import { PALETTE } from './look';
import { DATA, PARTS } from './ships-data';

export const CRIMSON = PALETTE.crimson;
/** Engine positions on the ship, shared with the trails. */
export const ENGINE = { x: 0.43, y: -0.02, z: 1.25 } as const;

/** The parts, modelled in Blender from the art team's drawings, as one long run of bytes. */
const bytes = Uint8Array.from(atob(DATA), (c) => c.charCodeAt(0));
/** Any hull with any wings and any engine, as one mesh. */
export function buildShip({ hull, wings, engine }: Worn): THREE.BufferGeometry {
  const parts = ([`${hull}-hull`, `${wings}-wings`, `${engine}-engine`] as const).map((k) => PARTS[k]), all = parts.reduce((n, p) => n + p[1], 0);
  const place = new Float32Array(all * 3), normal = new Float32Array(all * 3), skin = new Float32Array(all * 3), index: number[] = [];
  let n = 0;
  for (const [at, corners, indices] of parts) {
    const v = new DataView(bytes.buffer, at);
    for (let i = 0; i < corners; i++) {
      const from = i * 14, to = (n + i) * 3;
      for (let k = 0; k < 3; k++) {
        place[to + k] = v.getInt16(from + k * 2, true) / 6000;
        normal[to + k] = v.getInt8(from + 6 + k) / 127;
      }
      skin[to] = v.getUint16(from + 10, true) / 65535;
      skin[to + 1] = v.getUint16(from + 12, true) / 65535;
      skin[to + 2] = v.getUint8(from + 9) / 255;
    }
    for (let i = 0; i < indices; i++) index.push(n + v.getUint16(corners * 14 + i * 2, true));
    n += corners;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(place, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
  /** Where it is on the painting, and how much sky it sees. */
  g.setAttribute('skin', new THREE.BufferAttribute(skin, 3));
  g.setIndex(index);
  return g;
}
let painted: THREE.Texture | null = null;
const shipTexture = (): THREE.Texture => {
  if (painted) return painted;
  painted = new THREE.TextureLoader().load(shipsUrl);
  painted.colorSpace = THREE.SRGBColorSpace;
  painted.flipY = false;
  painted.anisotropy = 4;
  return painted;
};

/** Hot discs in the engines, with a soft halo. White middle, crimson edge. */
function buildCores(material: THREE.Material): THREE.Mesh {
  const rings: [number, number, number][] = [[0, 0, 1], [0.07, 0.05, 1], [0.14, 0.6, 1], [0.19, 1, 1], [0.195, 1, 0.38], [0.58, 1, 0]];
  const position: number[] = [];
  const heat: number[] = [];
  for (const side of [-1, 1]) {
    for (let r = 1; r < rings.length; r++) {
      const corner = (ring: number, i: number): void => {
        const [size, cool, alpha] = rings[ring]!;
        const a = (i / 6) * Math.PI * 2;
        position.push(side * ENGINE.x + Math.cos(a) * size, ENGINE.y + Math.sin(a) * size * 0.82, ENGINE.z + 0.01);
        heat.push(cool, alpha);
      };
      for (let i = 0; i < 6; i++) for (const [ring, step] of [[r - 1, i], [r, i], [r, i + 1], [r - 1, i], [r, i + 1], [r - 1, i + 1]] as const) corner(ring, step);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  g.setAttribute('heat', new THREE.Float32BufferAttribute(heat, 2));
  const mesh = new THREE.Mesh(g, material);
  mesh.renderOrder = 3;
  return mesh;
}

export class Ship {
  readonly group = new THREE.Group();
  private readonly pale = uniform(0);
  private readonly power = uniform(1);

  private readonly hull: THREE.Mesh;
  private worn = '';
  constructor(private readonly drawn = false) {
    this.hull = new THREE.Mesh(buildShip(PLAIN), this.hullMaterial());
    this.group.add(this.hull, buildCores(this.coreMaterial()));
  }
  /** Puts other pieces on. */
  wear(w: Worn): void {
    const now = `${w.hull} ${w.wings} ${w.engine}`;
    if (now === this.worn) return;
    this.worn = now;
    this.hull.geometry.dispose();
    this.hull.geometry = buildShip(w);
  }

  /** Pale while invulnerable. Engines dim while the dash recharges. */
  setState(invulnerable: boolean, charging: number): void {
    this.pale.value = invulnerable ? 1 : 0;
    this.power.value = 1 - 0.55 * charging;
  }

  /** The painted plates, lit by the low sun, with a warm rim and the engines' own red light. */
  private hullMaterial(): THREE.Material {
    const m = new THREE.MeshBasicNodeMaterial({ fog: false });
    m.colorNode = Fn(() => {
      const skin = attribute<'vec3'>('skin', 'vec3'), n = normalize(normalWorld), toEye = normalize(cameraPosition.sub(positionWorld));
      const plate = (texture(shipTexture(), skin.xy) as unknown as ReturnType<typeof vec4>).rgb, sky = skin.z;
      const facing = dot(n, normalize(vec3(-0.6, 0.76, 0.2)));
      // Three flat tones, like the drawings: shadow, body and where the sun falls.
      const tone = mix(vec3(0.3, 0.23, 0.36), mix(vec3(0.78, 0.68, 0.72), vec3(1.28, 1.14, 1.02), smoothstep(0.5, 0.56, facing)), smoothstep(-0.02, 0.05, facing));
      const edge = smoothstep(0.72, 0.95, float(1).sub(clamp(dot(n, toEye), 0, 1))).mul(clamp(n.y.mul(0.8).add(0.35), 0, 1));
      const near = exp(length(vec3(abs(positionGeometry.x), positionGeometry.yz).sub(vec3(ENGINE.x, ENGINE.y, ENGINE.z))).mul(-3.4)).mul(this.power);
      const lit = plate.mul(tone).mul(sky.mul(0.75).add(0.25)).add(color(PALETTE.glow).mul(edge).mul(sky).mul(0.4)).add(color(CRIMSON).mul(near).mul(0.4));
      return mix(lit, this.drawn ? color(0xe8e4f4) : color(0xd9d3e6), this.pale.mul(this.drawn ? 0.45 : 0.8));
    })();
    return m;
  }

  private coreMaterial(): THREE.Material {
    const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false });
    const heat = attribute<'vec2'>('heat', 'vec2');
    // A quick, slight flicker keeps the engines alive.
    const flicker = time.mul(47).sin().mul(time.mul(31).sin()).mul(0.08).add(0.95).mul(this.power);
    const hot = mix(vec3(1, 0.94, 0.9), color(CRIMSON), heat.x);
    m.colorNode = vec4(hot.mul(flicker), heat.y);
    return m;
  }
}
