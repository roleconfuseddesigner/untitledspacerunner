import { describe, expect, it } from 'vitest';
import { Matrix4, PerspectiveCamera, Scene, Vector3 } from 'three';
import { Course } from '../src/sim/course';
import { placeOnFrame } from '../src/sim/track';
import { defaultTuning } from '../src/sim/tuning';
import { PUFF_GAP, Puffs } from '../src/render/clouds';
import { skySun, SUN_DIRECTION } from '../src/render/look';
import { Sky } from '../src/render/sky';

describe('the sky', () => {
  it('keeps loose clouds out of the flight path, on every curve', () => {
    const puffs = new Puffs();
    const camera = new PerspectiveCamera();
    const m = new Matrix4();
    const p = new Vector3();
    let closest = Infinity;
    for (let seed = 1; seed <= 8; seed++) {
      const { track } = new Course(seed, defaultTuning());
      for (let s = 100; s < 1800; s += 13) {
        const origin = track.frame(s).pos;
        const from = placeOnFrame(track.frame(s - 11), 0, 2.9);
        const to = placeOnFrame(track.frame(s + 26), 0, 2.8);
        camera.position.set(from[0] - origin[0], from[1] - origin[1], from[2] - origin[2]);
        camera.lookAt(to[0] - origin[0], to[1] - origin[1], to[2] - origin[2]);
        puffs.update(camera, s);
        const line = Array.from({ length: 70 }, (_, i) => track.frame(s + i * 4).pos);
        for (let i = 0; i < puffs.mesh.count; i++) {
          puffs.mesh.getMatrixAt(i, m);
          p.setFromMatrixPosition(m);
          const size = p.clone().setFromMatrixColumn(m, 0).length();
          for (const c of line) {
            const gap = Math.hypot(p.x + origin[0] - c[0], p.y + origin[1] - c[1], p.z + origin[2] - c[2]);
            closest = Math.min(closest, gap - size / 2);
          }
        }
      }
    }
    expect(closest).toBeGreaterThan(PUFF_GAP);
  });

  it('turns part of the way with the camera, and starts afresh with each run', () => {
    const sky = new Sky(new Scene() as never);
    const camera = new PerspectiveCamera();
    const sunAt = (): number => Math.atan2((skySun.value as Vector3).x, -(skySun.value as Vector3).z);
    const ahead = Math.atan2(SUN_DIRECTION.x, -SUN_DIRECTION.z);
    sky.update(camera, 0.5, 1, 78, [0, 0, -78]);
    expect(sunAt() - ahead).toBeGreaterThan(0.1);
    expect(sunAt() - ahead).toBeLessThan(0.4);
    sky.update(camera, 0, 0, 0, [0, 0, 0]);
    expect(sunAt()).toBeCloseTo(ahead);
  });
});
