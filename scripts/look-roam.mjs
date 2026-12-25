// Pictures of free flight at iPhone size, from a build.
// Usage: node scripts/look-roam.mjs <build folder> <picture folder> [webgpu]
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import { preview } from 'vite';
const { chromium } = createRequire(import.meta.url)('playwright');
const [dist = 'dist', out = 'artifacts/roam', gpu] = process.argv.slice(2);
const port = Number(process.env.PORT ?? (gpu ? 4191 : 4190));
mkdirSync(out, { recursive: true });
// Never leaves a stuck browser behind.
setTimeout(() => { console.log('Gave up after 80 s'); process.exit(1); }, 80_000).unref();
const server = await preview({ build: { outDir: dist }, preview: { port, strictPort: true } });
const browser = await chromium.launch({ args: gpu ? ['--enable-unsafe-webgpu', '--use-webgpu-adapter=swiftshader', '--use-angle=vulkan', '--use-vulkan=swiftshader', '--enable-features=Vulkan', '--disable-vulkan-surface'] : ['--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 430, height: 932 }, deviceScaleFactor: gpu ? 0.5 : 1, hasTouch: true, isMobile: true });
page.on('console', (m) => ['error', 'warning'].includes(m.type()) && !/ReadPixels/.test(m.text()) && console.log(m.type(), m.text().slice(0, 900)));
page.on('pageerror', (e) => console.log('PAGE', e.stack));
await page.goto(`http://localhost:${port}/untitledspacerunner/roam/?debug&seed=7${gpu ? '' : '&webgl2'}`);
await page.getByText('Tap to fly').waitFor();
await page.waitForTimeout(500);
const shoot = async (name) => {
  if (!name.includes('ink')) await page.waitForTimeout(200);
  if (gpu) writeFileSync(`${out}/${name}.png`, Buffer.from((await page.evaluate(() => window.__capture())).split(',')[1], 'base64'));
  else await page.screenshot({ path: `${out}/${name}.png` });
};
/** Runs the rules quickly from a place on the map, drawing the last moments so trails and sparks are real. */
const fly = (seconds, setup) => page.evaluate(([time, code]) => {
  const g = window.__game, step = Object.getPrototypeOf(g).step;
  if (g.phase !== 'running') { g.start(7); window.__view.reset(g); }
  g.enemies = []; g.bullets = []; g.worms = []; g.rays = []; g.notes = []; g.falling.clear(); g.smashed.clear(); g.heading = 0; g.sleep = 0;
  window.__pilot = () => {};
  new Function('g', code)(g);
  window.__view.reset(g);
  const n = Math.round(time * 60);
  for (let i = 0; i < n; i++) {
    if (g.phase === 'choosing') g.choose(0);
    g.hull = 4; g.time = Math.max(g.time, 20);
    window.__pilot(g, i / 60);
    step.call(g, 1 / 60);
    // No blinking in pictures.
    if (i > n - 50) g.safe = 0;
    if (i > n - 50) window.__view.draw(g, 1 / 60, true);
    else g.effects.length = 0;
  }
  g.step = () => {};
}, [seconds, setup]);
const none = "Object.keys(g.build).forEach((k) => (g.build[k] = 0));";
if (!process.env.ONLY || process.env.ONLY.startsWith('0')) await shoot('0-start');
await page.touchscreen.tap(215, 700);
const at = (x, y, s, heading = 0) => `Object.assign(g, { x: ${x}, y: ${y}, s: ${s}, heading: ${heading}, safe: 99 });`;
const asleep = 'g.sleep = 500;';
const shots = [
  ['1-gorge', 1.5, at(0, 24, -860) + asleep.replace('500', '0')],
  ['10-tower', 1, at(-20, 60, -560)],
  ['11-turn', 1, at(700, 40, 300, 1.2) + asleep + `window.__pilot = (g) => g.steer({ x: -0.9, y: 0 });`],
  ['2-wide', 3, at(700, 60, 300, 1) + asleep],
  ['3-high', 3, at(-900, 118, 900, 2.4) + asleep],
  ['4-low', 3, at(1300, 8, -700, -0.8) + asleep],
  ['5-far', 3, at(-1500, 34, -1500, 3.6) + asleep],
  ['6-warden', 7, at(0, 40, -400)],
  ['60-rays', 9, at(0, 40, -400) + `window.__pilot = (g, t) => { const w = g.enemies.find((e) => e.kind === 'warden'); if (w && t > 6) w.age = 6 + (t % 2); };`],
  ['7-fight', 6, `${none} Object.assign(g.build, { arc: 2, frost: 2, moons: 2 });` + at(900, 50, -1500, 0.5) + asleep],
  ['70-fire', 6, `${none} Object.assign(g.build, { ember: 2, keg: 2, undertow: 1 });` + at(-900, 40, -900, -1.5) + asleep],
  ['71-worms', 7, at(1500, 30, 1500, 2) + asleep + 'g.flown = 3000;'],
  ['8-drive', 4, at(-600, 40, 1500, 1) + asleep + `window.__pilot = (g, t) => { if (t > 1 && g.drive <= 0) { g.heat = 99; g.warm(5); } };`],
  ['80-enemies', 0.6, at(0, 40, -1500, 3.1) + asleep + `['leech', 'rammer', 'spitter', 'turret', 'brood', 'net'].forEach((k, i) => { const e = g.add(k, (i % 3 - 1) * 11, 34 + Math.floor(i / 3) * 13, 34); if (e) { e.ox = (i % 3 - 1) * 11; e.oy = Math.floor(i / 3) * 13 - 6; e.od = 34; } }); g.build.arc = 0;`],
  ['9-home', 1.5, at(0, 40, -1480) + asleep],
];
const only = process.env.ONLY?.split(',').filter((o) => o !== '0');
for (const [name, seconds, setup] of shots) if (!only || only.some((o) => name.startsWith(o))) { await fly(seconds, setup); await shoot(name); }
if (!only) {
  await page.evaluate(() => { const g = window.__game; g.phase = 'running'; g.owed = [2]; g.deal(); });
  await shoot('91-cards');
}
console.log(JSON.stringify(await page.evaluate(() => { const { drawCalls, triangles } = window.__view.renderer.info.render; return { drawCalls, triangles }; })));
await browser.close(); await server.close();
process.exit(0);
