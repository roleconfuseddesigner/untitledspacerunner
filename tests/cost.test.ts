import { expect, it, vi } from 'vitest';
import type { InstancedMesh, Mesh, Object3D } from 'three';
import type { WebGPURenderer } from 'three/webgpu';
import { Game } from '../src/sim/game';
import { defaultTuning } from '../src/sim/tuning';

// A phone can only draw so much. This can't measure frame rate, but it stops
// the amount of work growing without anyone noticing.
it('stays inside the drawing budget through a long, busy run', async () => {
  vi.stubGlobal('window', { devicePixelRatio: 3 });
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
  const { View } = await import('../src/render/view');
  let scene: Object3D | null = null;
  const view = new View({ render: (s: Object3D) => { scene = s; }, setPixelRatio() {}, setSize() {} } as unknown as WebGPURenderer);
  view.resize(430, 932);
  const game = new Game(7, 'combo', defaultTuning());
  game.start(7);
  let calls = 0;
  let triangles = 0;
  for (let i = 0; i < 60 * 180; i++) {
    game.shields = 99;
    if (game.phase === 'choosing') game.choose(i % 3);
    game.step();
    game.step();
    if (i % 6) continue;
    view.draw(game, 1, 1 / 10, true);
    let c = 0;
    let t = 0;
    scene!.traverseVisible((o) => {
      const mesh = o as Mesh;
      if (!mesh.isMesh) return;
      const { index, attributes } = mesh.geometry;
      const copies = (mesh as InstancedMesh).isInstancedMesh ? (mesh as InstancedMesh).count : 1;
      if (copies > 0) c++;
      t += ((index ?? attributes.position!).count / 3) * copies;
    });
    calls = Math.max(calls, c);
    triangles = Math.max(triangles, t);
  }
  expect(calls).toBeLessThan(65);
  expect(triangles).toBeLessThan(150_000);
}, 60_000);
