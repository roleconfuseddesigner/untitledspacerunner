import { beforeAll, describe, expect, it, vi } from 'vitest';
import { Vector3 } from 'three';
import type { WebGPURenderer } from 'three/webgpu';
import { Game, STEP_SECONDS } from '../src/sim/game';
import { placeOnFrame } from '../src/sim/track';
import { defaultTuning } from '../src/sim/tuning';
import { Bot } from './bot';

let View: typeof import('../src/render/view').View;
beforeAll(async () => {
  vi.stubGlobal('window', { devicePixelRatio: 3 });
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
  ({ View } = await import('../src/render/view'));
});

const fakeRenderer = { render() {}, setPixelRatio() {}, setSize() {} } as unknown as WebGPURenderer;

describe('framing on a 430 x 932 screen', () => {
  it.each(['flick', 'combo'] as const)('%s: keeps the ship and the next obstacles on screen, on every curve', (mode) => {
    let ship = 0;
    let soon = 0;
    const low = { min: 1, max: -1 };
    const v = new Vector3();
    for (let seed = 1; seed <= 6; seed++) {
      const game = new Game(seed, mode, defaultTuning(), { combat: false });
      const view = new View(fakeRenderer);
      view.resize(430, 932);
      const bot = new Bot(game, 300);
      game.start(seed);
      for (let i = 0; game.s < 7000 && game.phase === 'running'; i++) {
        bot.update(game.time * 1000);
        game.step();
        if (i % 4) continue;
        view.draw(game, 1, STEP_SECONDS * 4, true);
        if (i % 12) continue;
        view.camera.updateMatrixWorld();
        const origin = game.course.track.frame(game.s, game.route).pos;
        const seen = (s: number, x: number, y: number): Vector3 => {
          const p = placeOnFrame(game.course.track.frame(s, game.route), x, y);
          return v.set(p[0] - origin[0], p[1] - origin[1], p[2] - origin[2]).project(view.camera);
        };
        const at = seen(game.s, game.x, game.y);
        ship = Math.max(ship, Math.abs(at.x));
        low.min = Math.min(low.min, at.y);
        low.max = Math.max(low.max, at.y);
        for (const row of game.rowsAhead(game.s + game.speed * 1.5)) {
          const ahead = (row.s - game.s) / game.speed;
          if (ahead < 0.7) continue;
          for (const x of [-4.4, 0, 4.4]) soon = Math.max(soon, Math.abs(seen(row.s, x, 0).x));
        }
      }
      expect(game.phase).toBe('running');
    }
    expect(ship).toBeLessThan(0.8);
    expect(soon).toBeLessThan(1);
    expect(low.max).toBeLessThan(-0.1);
    expect(low.min).toBeGreaterThan(-0.7);
  }, 60_000);

  it('draws a whole fight without changing it', () => {
    const plain = new Game(4, 'combo', defaultTuning());
    const drawn = new Game(4, 'combo', defaultTuning());
    const view = new View(fakeRenderer);
    view.resize(430, 932);
    for (const g of [plain, drawn]) {
      g.start(4);
      g.shields = 1e6;
      Object.assign(g.combat.levels, { spread: 3, rapid: 3, seeker: 3, drone: 3, ram: 3, pulse: 3 });
    }
    for (let i = 0; i < 120 * 40; i++) {
      if (plain.phase === 'choosing') for (const g of [plain, drawn]) g.choose(0);
      plain.step();
      drawn.step();
      if (i % 4 === 0) view.draw(drawn, 1, STEP_SECONDS * 4, true);
    }
    expect([drawn.s, drawn.x, drawn.hits, drawn.combat.kills]).toEqual([plain.s, plain.x, plain.hits, plain.combat.kills]);
  }, 30_000);
});
