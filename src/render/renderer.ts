import * as THREE from 'three/webgpu';

export interface Graphics {
  renderer: THREE.WebGPURenderer;
  canvas: HTMLCanvasElement;
  name: 'WebGPU' | 'WebGL2';
}

/** WebGPU first, then WebGL2. `forceWebGL` skips straight to WebGL2. */
export async function createGraphics(host: HTMLElement, forceWebGL: boolean): Promise<Graphics> {
  const attempt = async (force: boolean): Promise<Graphics> => {
    // A canvas that failed with one system can't be reused for the other.
    const canvas = document.createElement('canvas');
    // Smooth edges happen in post.ts, before the picture reaches the screen.
    const renderer = new THREE.WebGPURenderer({ canvas, antialias: false, forceWebGL: force });
    await renderer.init();
    host.replaceChildren(canvas);
    const isWebGPU = (renderer.backend as { isWebGPUBackend?: boolean }).isWebGPUBackend === true;
    return { renderer, canvas, name: isWebGPU ? 'WebGPU' : 'WebGL2' };
  };
  if (forceWebGL) return attempt(true);
  try {
    return await attempt(false);
  } catch {
    return attempt(true);
  }
}

/** Calls back once if the phone takes the graphics away, for any reason. */
export function onGraphicsLost({ renderer }: Graphics, callback: () => void): void {
  let told = false;
  const tell = (): void => {
    if (!told) callback();
    told = true;
  };
  renderer.onDeviceLost = tell;
  // Three.js skips losses marked "destroyed". We never destroy it ourselves,
  // so to us that is a loss like any other.
  const { device } = renderer.backend as { device?: { lost: Promise<unknown> } };
  void device?.lost.then(tell);
}
