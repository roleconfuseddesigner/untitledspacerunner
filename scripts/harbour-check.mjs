// Plays the harbour test from the production build in headless Chrome.
// Usage: npm run build && node scripts/harbour-check.mjs [webgl2-1 to webgl2-3 | webgpu-1 to webgpu-3 | offline]   (needs Playwright)
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import assert from 'node:assert/strict';
import { preview } from 'vite';
const { chromium } = createRequire(import.meta.url)('playwright');
const GPU = ['--enable-unsafe-webgpu', '--use-webgpu-adapter=swiftshader', '--use-angle=vulkan', '--use-vulkan=swiftshader', '--enable-features=Vulkan', '--disable-vulkan-surface'];
mkdirSync('artifacts', { recursive: true });
const port = Number(process.env.PORT ?? 4310), url = `http://localhost:${port}/untitledspacerunner/`, problems = [], requests = [];
setTimeout(() => { console.log('Gave up'); process.exit(1); }, process.argv[2] ? 110_000 : 600_000).unref();
const server = await preview({ preview: { port, strictPort: true } });
const until = (page, fn, arg) => page.waitForFunction(fn, arg, { timeout: 40_000, polling: 40 });
const watch = (page) => {
  page.setDefaultTimeout(40_000);
  page.on('console', (m) => ['error', 'warning'].includes(m.type()) && !/ReadPixels|registration blocked by Playwright/.test(m.text()) && problems.push(m.text()));
  page.on('pageerror', (e) => problems.push(String(e.stack ?? e)));
  page.on('request', (r) => requests.push(r.url()));
};

/** Three independent parts, as drawing without a graphics card is slow. */
async function play(name, part) {
  const browser = await chromium.launch({ args: name === 'webgpu' ? GPU : ['--enable-unsafe-swiftshader'] });
  const page = await (await browser.newContext({ viewport: { width: 430, height: 932 }, hasTouch: true, isMobile: true, deviceScaleFactor: 0.5, serviceWorkers: 'block' })).newPage();
  watch(page);
  const tap = (what) => page.locator(what).first().tap({ force: true }), shot = (n) => page.screenshot({ path: `artifacts/harbour-${name}-${n}.png` });
  const books = () => page.evaluate(() => JSON.parse(JSON.stringify(window.__books())));
  const city = async () => { await until(page, () => window.__voyage.stage === 'city' && !document.getElementById('yard').hidden); await page.waitForTimeout(550); };
  await page.goto(`${url}harbour/?debug&seed=7${name === 'webgpu' ? '' : '&webgl2'}`);
  await until(page, () => document.body.dataset.ready);
  await city();
  if (part === 1) {
  assert.equal(await page.locator('[data-fly]').count(), 1);
  await shot('1-empty');

  // Fly out with a thumb, bring something home, and get paid.
  await tap('[data-fly="0"]');
  await until(page, () => window.__voyage.stage === 'run' && window.__game.time > 0.4);
  const cdp = await page.context().newCDPSession(page), touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 1 }] });
  const x = await page.evaluate(() => window.__game.x);
  await touch('touchStart', 215, 640);
  for (let i = 1; i <= 6; i++) { await page.waitForTimeout(30); await touch('touchMove', 215 + i * 9, 640); }
  await until(page, (from) => window.__game.x > from + 3, x);
  await touch('touchEnd');
  await shot('2-out');
  await page.evaluate(() => Object.assign(window.__game, { carried: 130, time: 61.6, safe: 99 }));
  await until(page, () => window.__voyage.stage === 'land');
  let b = await books();
  assert.ok(b.coins >= 130 && b.best[0] === b.coins && b.day === 1, 'paid the moment the trip ends');
  await city();
  await page.waitForTimeout(900);
  await shot('3-paid');

  // One tap asks, the second buys. Then the pilot flies when you do.
  await tap('[data-buy="pilot0"]');
  assert.equal((await books()).hired[0], false);
  await tap('[data-buy="pilot0"]');
  assert.equal((await books()).hired[0], true);
  await page.reload();
  await until(page, () => document.body.dataset.ready);
  assert.equal((await books()).hired[0], true);
  }
  if (part === 2) {
  await page.evaluate(() => window.__set({ coins: 700, best: [130, 0, 0], hired: [true, false, false], day: 1 }));
  for (const what of ['drones', 'dry', 'dock']) for (let i = 0; i < 2; i++) await tap(`[data-buy="${what}"]`);
  const b = await books(), best = 130;
  assert.deepEqual([b.coins, b.built.length, b.wanted], [30, 3, 1]);
  await shot('4-built');

  // Halfway out, turn back: half your trip, half your pilot's.
  await page.waitForTimeout(200);
  await tap('[data-fly="1"]');
  await until(page, () => window.__voyage.stage === 'run' && window.__game.time > 0.3);
  assert.deepEqual(await page.evaluate(() => [window.__game.land, window.__game.hull, window.__game.drones.length, window.__game.rate]), [4, 4, 2, 2.2]);
  await shot('5-drowned');
  await page.evaluate(() => Object.assign(window.__game, { carried: 40, time: 31, safe: 99 }));
  await tap('#pause');
  const carried = await page.evaluate(() => Math.floor(window.__game.carried));
  await tap('#home');
  const c = await books();
  assert.ok(Math.abs(c.coins - 30 - carried * 2 - best / 2) < 4, `turned back: ${c.coins}`);
  await city();

  // A crash costs half of what is on board, and you still come home.
  await tap('[data-fly="0"]');
  await until(page, () => window.__voyage.stage === 'run' && window.__game.time > 0.3);
  await page.evaluate(() => { const g = window.__game; const b = g.blocks.find((o) => o.s0 > g.s + 60 && !o.cleared && o.y1 - o.y0 > 6 && o.x1 > -20 && o.x0 < 20); Object.assign(g, { safe: 0, hull: 1, carried: 100, s: b.s0 - 6, x: Math.max(-20, Math.min(20, (b.x0 + b.x1) / 2)), y: Math.max(3, (b.y0 + Math.min(b.y1, 40)) / 2) }); });
  await until(page, () => window.__game.phase === 'lost' || window.__voyage.stage === 'fall');
  await city();
  assert.equal(await page.evaluate(() => window.__diary().crashes), 1);

  assert.match(await page.evaluate(() => { document.getElementById('more').click(); return document.getElementById('lead').textContent; }), /2 trips, 1 crash, 1 turned back/);
  }
  if (part === 3) {
  // The end, and the notes.
  await page.evaluate(() => window.__set({ coins: 11000, built: ['dock', 'drones', 'market', 'dry', 'yard', 'rockets', 'light', 'bank'], best: [90, 200, 380], hired: [true, true, true] }));
  await shot('6-late');
  for (let i = 0; i < 2; i++) await tap('[data-buy="tower"]');
  assert.equal((await books()).lit, true);
  await tap('#more');
  await page.waitForTimeout(100);
  await shot('7-notes');
  await tap('#back');
  await tap('[data-fly="2"]');
  await until(page, () => window.__voyage.stage === 'run' && window.__game.time > 1.5);
  await shot('8-storm');
  }
  await browser.close();
  console.log(`${name} part ${part}: ok`);
}
async function offline() {
  const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] }), context = await browser.newContext({ viewport: { width: 430, height: 932 }, hasTouch: true, isMobile: true, deviceScaleFactor: 0.5 }), page = await context.newPage();
  watch(page);
  await page.goto(`${url}harbour/?debug&webgl2`);
  await until(page, () => document.body.dataset.ready && navigator.serviceWorker.controller);
  await context.setOffline(true);
  await page.reload();
  await until(page, () => document.body.dataset.ready && !document.getElementById('yard').hidden);
  await page.locator('[data-fly="0"]').tap({ force: true });
  await until(page, () => window.__voyage.stage === 'run' && window.__game.time > 0.5);
  await browser.close();
  console.log('offline: ok');
}
for (const one of process.argv[2] ? [process.argv[2]] : ['webgl2-1', 'webgl2-2', 'webgl2-3', 'webgpu-1', 'webgpu-2', 'webgpu-3', 'offline']) await (one === 'offline' ? offline() : play(one.split('-')[0], Number(one.split('-')[1])));
await server.close();
const outside = requests.filter((r) => !r.startsWith(url) && !/^(data|blob):/.test(r));
console.log('Requests to other addresses:', outside.length, 'console problems:', [...new Set(problems)].map((p) => p.slice(0, 300)));
process.exit(outside.length || problems.length ? 1 : 0);
