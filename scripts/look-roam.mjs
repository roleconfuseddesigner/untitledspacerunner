// Pictures of free flight at iPhone size, from a build.
// Usage: node scripts/look-roam.mjs <build folder> <picture folder> [webgpu]
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import { preview } from 'vite';
const { chromium } = createRequire(import.meta.url)('playwright');
const [dist = 'dist', out = 'artifacts/roam', gpu] = process.argv.slice(2);
const port = gpu ? 4191 : 4190;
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
/** Runs the rules quickly from metre `s`, drawing the last moments so trails and sparks are real. */
const fly = (seconds, setup) => page.evaluate(([time, code]) => {
  const g = window.__game, step = Object.getPrototypeOf(g).step;
  if (g.phase !== 'running') { g.start(7); window.__view.reset(g); }
  g.enemies = []; g.bullets = []; g.worms = []; g.rays = []; g.notes = []; g.falling.clear(); g.smashed.clear(); g.prizeFrom = 0;
  window.__pilot = () => {};
  new Function('g', code)(g);
  window.__view.reset(g);
  const n = Math.round(time * 60);
  for (let i = 0; i < n; i++) {
    if (g.phase === 'choosing') g.choose(0);
    g.hull = 4; g.time = Math.max(g.time, 20);
    window.__pilot(g, i / 60);
    step.call(g, 1 / 60);
    if (i > n - 50) window.__view.draw(g, 1 / 60, true);
    else g.effects.length = 0;
  }
  g.step = () => {};
}, [seconds, setup]);
const none = "Object.keys(g.build).forEach((k) => (g.build[k] = 0));";
const follow = (path) => `window.__pilot = (g) => { const at = (${path})(g.s + 45); g.steer({ x: Math.max(-1, Math.min(1, (at[0] - g.x) / 14)), y: Math.max(-1, Math.min(1, (at[1] - g.y) / 10)) }); };`;
await shoot('0-start');
await page.touchscreen.tap(215, 700);
const shots = [
  ['1-coast', 3, `g.s = 200;`],
  ['10-stacks', 4, `g.s = 160; g.y = 30; g.safe = 99;`],
  ['11-grove', 6, `g.s = 190; g.x = 70; g.y = 44; g.safe = 99;`],
  ['2-canyon', 5, `g.s = 1150; g.x = 0; g.y = 20; g.safe = 99; ${follow("(s) => [Math.sin(s * 0.00052360 * 11 + 2.1) * 62 + Math.sin(s * 0.00052360 * 27 + 4) * 22, 20]")}`],
  ['20-mouth', 1, `g.s = 2230; g.x = 170; g.y = 24; g.safe = 99;`],
  ['21-hollow', 4, `g.s = 2400; g.x = 0; g.y = 20; g.safe = 99; ${follow('(s) => [Math.sin(s * 0.011 + 1) * 30 + 6, 20]')}`],
  ['22-hollow', 7, `g.s = 2400; g.x = 60; g.y = 20; g.safe = 99; ${follow('(s) => [Math.sin(s * 0.011 + 1) * 30 + 6, 20]')}`],
  ['3-bones', 5, `${none} g.build.ember = 2; g.build.keg = 1; g.s = 3500; g.x = 10; g.y = 18; g.safe = 99; ${follow("(s) => [10 + Math.sin(s * 0.00052360 * 9 + 1.7) * 55 + Math.sin(s * 0.00052360 * 31 + 1) * 14, 17]")}`],
  ['4-city', 6, `${none} Object.assign(g.build, { arc: 2, frost: 2, moons: 2 }); g.s = 5700; g.y = 30; g.safe = 99; ${follow("(s) => [Math.sin(s * 0.004) * 70, 30]")}`],
  ['5-drive', 4, `g.s = 6000; g.y = 30; g.heat = 99; ${follow("(s) => [Math.sin(s * 0.004) * 70 + 20, 26]")} const p = window.__pilot; window.__pilot = (g, t) => { p(g); if (t > 1 && g.drive <= 0) { g.heat = 99; g.warm(5); } };`],
  ['6-worms', 6, `${none} Object.assign(g.build, { undertow: 2, star: 2, hearts: 1 }); g.s = 7800; g.x = 0; g.y = 24; g.safe = 99;`],
  ['7-warden', 9, `g.s = 9000; g.x = 0; g.y = 30; g.safe = 99;`],
  ['8-rays', 10, `g.s = 9000; g.x = 0; g.y = 40; g.safe = 99; window.__pilot = (g, t) => { const w = g.enemies.find((e) => e.kind === 'warden'); if (w && t > 7) w.age = 6 + (t % 2); };`],
  ['90-leech', 2, `${none} g.s = 300; g.y = 26; window.__pilot = (g, t) => { if (t > 1.3 && !g.latched) for (let i = 0; i < 3; i++) g.add('leech', g.x, g.y, 6 + i * 6); if (Math.abs(t - 1.6) < 0.01) { const e = g.add('rammer', g.x + 14, g.y + 12, 48); e.mode = 'aim'; e.timer = 0.5; e.aim = { x: g.x, y: g.y, d: 0 }; } };`],
  ['92-ink', 1, `g.s = 5700; g.y = 30; g.heat = 99; window.__pilot = (g, t) => { if (t < 0.02) g.warm(5); if (t > 0.98) g.fx('smash', { x: g.x + 3, y: g.y + 2, d: 9 }, 4); };`],
  ['93-slide', 1, `g.s = 1150; g.x = 0; g.y = 30; g.safe = 99; window.__pilot = (g, t) => { if (t > 0.8) g.drag(3, 1.6); };`],
  ['9-home', 3, `g.s = 11450; g.x = 30; g.y = 30; g.safe = 99;`],
];
const only = process.env.ONLY?.split(',');
for (const [name, seconds, setup] of shots) if (!only || only.some((o) => name.startsWith(o))) { await fly(seconds, setup); await shoot(name); }
if (!only) {
  await page.evaluate(() => { const g = window.__game; g.phase = 'running'; g.owed = [2]; g.deal(); });
  await shoot('91-cards');
}
console.log(JSON.stringify(await page.evaluate(() => { const { drawCalls, triangles } = window.__view.renderer.info.render; return { drawCalls, triangles }; })));
await browser.close(); await server.close();
process.exit(0);
