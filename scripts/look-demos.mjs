// Pictures of the four demos. Usage: node scripts/look-demos.mjs <folder> demo:metres ...
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import { preview } from 'vite';
const { chromium } = createRequire(import.meta.url)('playwright');
const [out, ...shots] = process.argv.slice(2), port = Number(process.env.PORT ?? 4190);
mkdirSync(out, { recursive: true });
setTimeout(() => { console.log('Gave up after 85 s'); process.exit(1); }, 85_000).unref();
const server = await preview({ preview: { port, strictPort: true } });
const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] });
const page = await (await browser.newContext({ viewport: { width: 430, height: 932 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1, serviceWorkers: 'block' })).newPage();
page.setDefaultTimeout(30_000);
page.on('console', (m) => ['error', 'warning'].includes(m.type()) && !/ReadPixels|registration blocked/.test(m.text()) && console.log(m.text()));
page.on('pageerror', (e) => console.log(String(e)));
let open = '';
for (const shot of shots) {
  const [demo, metres, extra = ''] = shot.split(':');
  if (demo !== open) {
    await page.goto(`http://localhost:${port}/untitledspacerunner/demos/?debug&webgl2&seed=7${demo === 'menu' ? '' : `&demo=${demo}`}`);
    await page.waitForFunction((d) => document.body.dataset.ready && (d === 'menu' || window.__game), demo);
    open = demo;
  }
  if (demo !== 'menu') await page.evaluate(([to, extra]) => {
    const g = window.__game;
    // A simple autopilot: head for the roomiest nearby spot.
    for (let t = 0; t < 9000 && g.s < to && !['won', 'lost'].includes(g.phase); t++) {
      if (g.phase === 'paused') g.resume();
      if (g.phase === 'choosing') { if (extra === 'ask') break; g.choose(Math.min(1, g.choice.options.length - 1)); }
      if (t % 10 === 0) {
        let best = -1, aim = [g.x, g.y];
        for (let x = -24; x <= 24; x += 4) for (let y = 6; y <= 32; y += 4) {
          let room = 9;
          for (const d of [12, 30, 48, 66]) room = Math.min(room, g.room(x, y, g.s + d).gap, g.half(g.s + d) - Math.abs(x));
          const c = room - Math.hypot(x - g.x, y - g.y) * 0.12 - Math.abs(y - 18) * 0.04;
          if (c > best) { best = c; aim = [x, y]; }
        }
        const r = g.runes?.find((o) => !o.lit && o.s > g.s && o.s < g.s + 110);
        g.aim_ = r ? [r.x, r.y] : aim;
      }
      g.hull = 4; g.safe = Math.max(g.safe, 0.02);
      g.drag((g.aim_[0] - g.x) * 0.06, (g.aim_[1] - g.y) * 0.06);
      if (extra === 'cash' && g.s > to - 14) { g.double(); extra = ''; }
      if (extra === 'ring' && g.s > to - 22) { g.flick(0, 1); extra = ''; }
      if (extra === 'whip' && g.s > to - 22) g.drag(1.5, 0.5);
      g.step();
      if (t % 4 === 0) window.__view.sparks.hear(g);
      g.effects.length = 0;
    }
  }, [Number(metres), extra]);
  // A few real frames, so sparks and the camera settle.
  await page.waitForTimeout(demo === 'menu' ? 300 : 700);
  await page.screenshot({ path: `${out}/${shot.replace(/:/g, '-')}.png` });
}
writeFileSync(`${out}/done.txt`, 'ok');
await browser.close();
await server.close();
process.exit(0);
