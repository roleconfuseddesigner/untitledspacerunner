// Plays free flight from the production build in headless Chrome.
// Usage: npm run build && npm run check:roam   (needs Playwright)
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { preview } from 'vite';
const { chromium } = createRequire(import.meta.url)('playwright');
const GPU = ['--enable-unsafe-webgpu', '--use-webgpu-adapter=swiftshader', '--use-angle=vulkan', '--use-vulkan=swiftshader', '--enable-features=Vulkan', '--disable-vulkan-surface'];
mkdirSync('artifacts', { recursive: true });
setTimeout(() => { console.log('Gave up after 80 s'); process.exit(1); }, 80_000).unref();
let server = await preview({ preview: { port: 4187, strictPort: true } });
const url = 'http://localhost:4187/untitledspacerunner/';
const problems = [], requests = [];

async function open(browser, path, options = {}) {
  const context = await browser.newContext({ viewport: { width: 430, height: 932 }, hasTouch: true, isMobile: true, deviceScaleFactor: 0.5, serviceWorkers: 'block', ...options });
  const page = await context.newPage();
  page.setDefaultTimeout(20_000);
  page.on('console', (m) => ['error', 'warning'].includes(m.type()) && !/ReadPixels|registration blocked by Playwright/.test(m.text()) && problems.push(m.text()));
  page.on('pageerror', (e) => problems.push(String(e)));
  page.on('request', (r) => requests.push(r.url()));
  await page.goto(url + path);
  await page.getByText('Tap to fly').waitFor();
  return { page, context, cdp: await context.newCDPSession(page) };
}
const until = (page, fn, arg) => page.waitForFunction(fn, arg, { timeout: 25_000, polling: 30 });
const phase = (page) => page.evaluate(() => window.__game.phase);

async function play(name) {
  const browser = await chromium.launch({ args: name === 'webgpu' ? GPU : ['--enable-unsafe-swiftshader'] });
  const { page, context, cdp } = await open(browser, `roam/?debug&seed=7${name === 'webgpu' ? '' : '&webgl2'}`);
  const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 1 }] });
  await page.touchscreen.tap(215, 520);
  assert.equal(await phase(page), 'running');

  // Slide up and to the right: the ship moves with the thumb.
  const { x, y } = await page.evaluate(() => { window.__game.safe = 60; return { x: window.__game.x, y: window.__game.y }; });
  await touch('touchStart', 215, 640);
  for (let i = 1; i <= 6; i++) { await page.waitForTimeout(40); await touch('touchMove', 215 + i * 7, 640 - i * 7); }
  await until(page, (from) => window.__game.x > from.x + 4 && window.__game.y > from.y + 4, { x, y });
  await touch('touchEnd');

  // Hold to one side: the ship really turns, and stops when you come back.
  const was = await page.evaluate(() => window.__game.heading);
  await touch('touchStart', 215, 640);
  for (let i = 1; i <= 8; i++) { await page.waitForTimeout(40); await touch('touchMove', 215 + i * 12, 640); }
  await until(page, (h) => window.__game.heading > h + 0.8, was);
  await touch('touchEnd');
  await until(page, () => Math.abs(window.__game.turning) < 0.02);

  // Flick to dodge. Sent without waiting, as a slow test machine would stretch it.
  const sent = [touch('touchStart', 215, 640), touch('touchMove', 180, 640), touch('touchMove', 140, 640), touch('touchEnd')];
  await Promise.all(sent);
  await until(page, () => window.__game.rollRest > 0);

  // Level up: a stray tap must not choose, and a tap on a card must.
  await page.evaluate(() => (window.__game.owed = [1]));
  await until(page, () => window.__game.phase === 'choosing');
  await page.waitForTimeout(500);
  await page.touchscreen.tap(215, 120);
  assert.equal(await phase(page), 'choosing');
  await page.locator('.card').nth(1).tap();
  await until(page, () => window.__game.phase === 'running');
  assert.equal(await page.evaluate(() => Object.values(window.__game.build).reduce((a, b) => a + b)), 1);

  // A picture of a real fight, and proof that it isn't blank.
  await page.evaluate(() => { const g = window.__game; g.level = 900; /* No more cards from here. */ g.x = 0; g.s = -700; g.y = 40; g.heading = 0; g.flown = 5000; g.sleep = 0; g.time = 60; g.heat = 60; g.safe = 60; Object.assign(g.build, { ember: 2, undertow: 2, keg: 2, arc: 1 }); });
  await until(page, () => window.__game.flown > 5350 && window.__game.enemies.some((e) => e.kind === 'warden'));
  // The phone's budget for one frame, glow included.
  const cost = await page.evaluate(() => { const { drawCalls, triangles } = window.__view.renderer.info.render; return { drawCalls, triangles }; });
  assert.ok(cost.drawCalls > 10 && cost.drawCalls < 65 && cost.triangles < 150_000, JSON.stringify(cost));
  console.log(name, cost);
  const data = await page.evaluate(() => window.__capture());
  writeFileSync(`artifacts/roam-${name}-drawn.png`, Buffer.from(data.split(',')[1], 'base64'));
  assert.ok(data.length > 90_000, 'picture looks blank');

  // Pause, resume, then leave the app.
  await page.locator('#pause').tap();
  assert.equal(await phase(page), 'paused');
  await page.locator('#steering').tap();
  await page.getByText('Steering: sharp').waitFor();
  assert.equal(await phase(page), 'paused');
  await page.screenshot({ path: `artifacts/roam-${name}-paused.png` });
  await page.touchscreen.tap(215, 420);
  assert.equal(await phase(page), 'running');
  await page.evaluate(() => window.dispatchEvent(new Event('blur')));
  assert.equal(await phase(page), 'paused');
  await page.touchscreen.tap(215, 420);

  // Home: through the ring, and the ship keeps its parts after a reload.
  await page.evaluate(() => { const g = window.__game; Object.assign(g, { loot: 16, safe: 60, s: -1240, x: 0, y: 44, heading: 0, flown: 9000, enemies: [], bullets: [] }); });
  await page.getByText('Home safe').waitFor();
  await page.getByText('Discovered: Hungry Hearts').waitFor();
  await page.screenshot({ path: `artifacts/roam-${name}-home.png` });
  await page.reload();
  await page.getByText('Tap to fly').waitFor();
  await page.touchscreen.tap(215, 520);
  await until(page, () => window.__game.phase === 'running');
  assert.equal(await page.evaluate(() => window.__game.build.ember), 2);

  // Death: the ship is gone for good.
  await page.evaluate(() => { const g = window.__game; g.hull = 1; g.safe = 0; g.drive = 0; g.hurt(); });
  await page.getByText('Ship lost').waitFor();
  await page.waitForTimeout(700);
  await page.touchscreen.tap(215, 420);
  await until(page, () => window.__game.phase === 'running');
  assert.equal(await page.evaluate(() => window.__game.build.ember), 0);
  console.log(`${name}: ok`);
  await context.close();
  await browser.close();
}

await Promise.all([play('webgl2'), play('webgpu')]);

// Load the first game once, cut the network, and open both games.
const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] });
const { page, context } = await open(browser, '?debug&webgl2', { serviceWorkers: 'allow' });
await page.locator('#other').waitFor();
await page.evaluate(() => navigator.serviceWorker.ready);
await until(page, () => navigator.serviceWorker.controller !== null);
await server.close();
server = null;
await context.setOffline(true);
const off = await context.newPage();
off.on('pageerror', (e) => problems.push(`offline ${e}`));
await off.goto(`${url}roam/?debug&webgl2`);
await off.getByText('Tap to fly').waitFor();
await off.touchscreen.tap(215, 520);
await until(off, () => window.__game.time > 1);
await off.goto(`${url}?debug&webgl2`);
await off.locator('#other').tap();
await off.waitForURL(/demos\/$/);
await off.getByText('The new core').waitFor();
await off.getByText('Earlier versions').tap();
await off.getByText('Free flight').tap();
await off.waitForURL(/roam\/$/);
await off.getByText('Play the first game').waitFor();
console.log('offline, and moving between games: ok');
await browser.close();
const outside = requests.filter((r) => !r.startsWith(url) && !/^(data|blob):/.test(r));
console.log('Requests to other addresses:', outside.length, 'console problems:', [...new Set(problems)].map((p) => p.slice(0, 300)));
process.exit(outside.length || problems.length ? 1 : 0);
