// Pictures of free flight at iPhone size, from a build.
// Usage: node scripts/look-roam.mjs <build folder> <picture folder> [webgpu]
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import { preview } from 'vite';
const { chromium } = createRequire(import.meta.url)('playwright');
const [dist = 'dist', out = 'artifacts/roam', gpu] = process.argv.slice(2);
/** Never leaves a stuck browser behind. */
const giveUp = () => setTimeout(() => { console.log('Gave up after 80 s'); process.exit(1); }, 80_000).unref();
mkdirSync(out, { recursive: true });
const server = await preview({ build: { outDir: dist }, preview: { port: gpu ? 4191 : 4190, strictPort: true } });
giveUp();
const browser = await chromium.launch({ args: gpu ? ['--enable-unsafe-webgpu', '--use-webgpu-adapter=swiftshader', '--use-angle=vulkan', '--use-vulkan=swiftshader', '--enable-features=Vulkan', '--disable-vulkan-surface'] : ['--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 430, height: 932 }, deviceScaleFactor: gpu ? 0.35 : 1, hasTouch: true, isMobile: true });
page.on('console', (m) => ['error', 'warning'].includes(m.type()) && !/ReadPixels/.test(m.text()) && console.log(m.type(), m.text().slice(0, 700)));
page.on('pageerror', (e) => console.log('PAGE', e.stack));
await page.goto(`http://localhost:${gpu ? 4191 : 4190}/untitledspacerunner/roam/?debug&seed=7${gpu ? '' : '&webgl2'}`);
await page.getByText('Tap to fly').waitFor();
await page.waitForTimeout(600);
const shoot = async (name) => {
  await page.waitForTimeout(250);
  await page.screenshot({ path: `${out}/${name}.png` });
  if (gpu) writeFileSync(`${out}/${name}-drawn.png`, Buffer.from((await page.evaluate(() => window.__capture())).split(',')[1], 'base64'));
};
/** Runs the rules quickly, then freezes them for the picture. */
const skip = (seconds, setup = '') => page.evaluate(([s, code]) => {
  const g = window.__game, step = Object.getPrototypeOf(g).step;
  if (g.phase !== 'running') { g.start(7); window.__view.reset(g); }
  new Function('g', code)(g);
  for (let i = 0; i < s * 60; i++) {
    if (g.phase === 'choosing') { if (window.__stop) break; g.choose(0); }
    if (window.__goal) { const x = window.__goal.x - g.x, z = window.__goal.z - g.z, n = Math.hypot(x, z) || 1; g.steer({ x: x / n, z: z / n }); }
    g.hull = 5;
    step.call(g, 1 / 60);
    if (i < s * 60 - 14) g.effects.length = 0;
  }
  g.step = () => {};
  document.dispatchEvent(new Event('x'));
}, [seconds, setup]);
await shoot('0-start');
await page.touchscreen.tap(215, 700);
const all = "Object.keys(g.build).forEach((k) => (g.build[k] = 0));";
await skip(4); await shoot('1-calm');
await skip(16, 'window.__goal = { x: 210, z: -330 };'); await shoot('2-early');
await skip(40, `${all} Object.assign(g.build, { ember: 3, undertow: 2, keg: 2 }); window.__goal = { x: -420, z: -260 };`); await shoot('3-combo');
await skip(30, `${all} Object.assign(g.build, { arc: 3, moons: 3, frost: 2, ricochet: 2, echo: 2 }); g.time = 200; window.__goal = { x: -900, z: 180 };`); await shoot('4-storm');
await skip(5, `${all} Object.assign(g.build, { star: 2, undertow: 3, hearts: 3, meteor: 3, turncoat: 3 }); g.dodge(1, 0);`); await shoot('5-more');
await skip(9, 'g.enemies = []; g.x = 1150; g.z = -960; window.__goal = { x: 1110, z: -985 };'); await shoot('6-warden');
await skip(1, 'g.enemies = []; g.x = -1240 + 30; g.z = -620 + 90; window.__goal = { x: -1240, z: -620 }; g.time = 20;'); await shoot('7-hollow');
await page.evaluate(() => { const g = window.__game; Object.keys(g.build).forEach((k) => (g.build[k] = 0)); g.build.ember = 2; g.phase = 'running'; g.deal(); }); await shoot('8-cards');
await page.evaluate(() => { const g = window.__game; g.choose(0); Object.assign(g.build, { arc: 2, moons: 1 }); g.loot = 14; delete g.step; g.homing = 0.02; }); await page.waitForTimeout(600); await shoot('9-home');
await browser.close(); await server.close();
process.exit(0);
