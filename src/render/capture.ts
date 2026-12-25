import * as THREE from 'three/webgpu';
import type { Graphics } from './renderer';

// WebGPU returns rows padded to 256 bytes, and 448 pixels needs no padding.
const WIDTH = 448;
const HEIGHT = 972;

/**
 * Test hook, only used with ?debug. Draws off screen and returns a PNG.
 * Headless Chrome can run WebGPU but can't show it, so screenshots are blank.
 */
export async function capture(graphics: Graphics, draw: () => void): Promise<string> {
  const { renderer } = graphics;
  const target = new THREE.RenderTarget(WIDTH, HEIGHT, { samples: 4 });
  renderer.setRenderTarget(target);
  draw();
  renderer.setRenderTarget(null);
  const pixels = await renderer.readRenderTargetPixelsAsync(target, 0, 0, WIDTH, HEIGHT);
  target.dispose();

  const canvas = document.createElement('canvas');
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  const g = canvas.getContext('2d')!;
  const image = g.createImageData(WIDTH, HEIGHT);
  const toScreen = (v: number): number => 255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);
  for (let y = 0; y < HEIGHT; y++) {
    const from = graphics.name === 'WebGL2' ? HEIGHT - 1 - y : y;
    for (let x = 0; x < WIDTH; x++) {
      const i = (y * WIDTH + x) * 4;
      const j = (from * WIDTH + x) * 4;
      for (let c = 0; c < 3; c++) image.data[i + c] = toScreen(Number(pixels[j + c]) / 255);
      image.data[i + 3] = 255;
    }
  }
  g.putImageData(image, 0, 0);
  return canvas.toDataURL('image/png');
}
