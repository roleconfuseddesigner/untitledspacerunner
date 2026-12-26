// What each look costs to draw, at the same places. The times come from a slow software renderer: compare the two, never read them as a phone's.
// Build first. Usage: node scripts/look-cost.mjs [metres ...]
import { createRequire } from 'node:module';
import { preview } from 'vite';
const { chromium } = createRequire(import.meta.url)('playwright');
setTimeout(() => { console.log('Gave up after 85 s'); process.exit(1); }, 85_000).unref();
const server = await preview({ preview: { port: 4193, strictPort: true } }), spots = process.argv.slice(2).map(Number);
const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] });
for (const look of ['painted', 'drawn', 'painted', 'drawn']) {
  const page = await (await browser.newContext({ viewport: { width: 430, height: 932 }, serviceWorkers: 'block' })).newPage();
  page.on('pageerror', (e) => console.log(String(e)));
  await page.goto(`http://localhost:4193/untitledspacerunner/demos/?debug&webgl2&seed=7&demo=core&look=${look}`);
  await page.waitForFunction(() => document.body.dataset.ready && window.__game);
  const seen = await page.evaluate((spots) => {
    window.__away();
    const g = window.__game, v = window.__view, gl = document.querySelector('canvas').getContext('webgl2'), one = new Uint8Array(4), out = [];
    window.requestAnimationFrame = () => 0;
    const draw = () => { v.draw(g, 0.016, true); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, one); };
    for (const to of spots) {
      for (let i = 0; i < 9000 && g.s < to; i++) { if (g.phase === 'choosing') g.choose(0); g.safe = 9; g.hull = 3; g.x = 0; g.y = 20; g.step(); g.effects.length = 0; }
      g.foes = []; g.bullets = [];
      for (let i = 0; i < 4; i++) draw();
      const { info } = v.renderer, before = { ...info.render };
      draw();
      const drawCalls = info.render.drawCalls - before.drawCalls, triangles = info.render.triangles - before.triangles;
      const times = Array.from({ length: 9 }, () => { const t = performance.now(); draw(); return performance.now() - t; }).sort((a, b) => a - b);
      out.push({ at: Math.round(g.s), drawCalls, triangles, ms: Math.round(times[4]) });
    }
    return out;
  }, spots.length ? spots : [300, 800, 1300, 1900]);
  console.log(look.padEnd(8), seen.map((o) => `${o.at} m: ${o.drawCalls} calls, ${Math.round(o.triangles / 1000)}k triangles, ${o.ms} ms`).join(' | '));
  await page.close();
}
await browser.close();
await server.close();
process.exit(0);
