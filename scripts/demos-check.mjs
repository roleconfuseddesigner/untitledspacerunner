// Plays the four demos from the production build in headless Chrome, with touches.
// Usage: npm run build && npm run check:demos   (needs Playwright)
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { preview } from 'vite';
const { chromium } = createRequire(import.meta.url)('playwright');
const GPU = ['--enable-unsafe-webgpu', '--use-webgpu-adapter=swiftshader', '--use-angle=vulkan', '--use-vulkan=swiftshader', '--enable-features=Vulkan', '--disable-vulkan-surface'];
mkdirSync('artifacts', { recursive: true });
setTimeout(() => { console.log('Gave up after 100 s'); process.exit(1); }, 100_000).unref();
const server = await preview({ preview: { port: 4188, strictPort: true } });
const url = 'http://localhost:4188/untitledspacerunner/';
const problems = [], requests = [];
const until = (page, fn, arg) => page.waitForFunction(fn, arg, { timeout: 25_000, polling: 30 });

async function open(browser, path, options = {}) {
  const context = await browser.newContext({ viewport: { width: 430, height: 932 }, hasTouch: true, isMobile: true, deviceScaleFactor: 0.5, serviceWorkers: 'block', ...options });
  const page = await context.newPage();
  page.setDefaultTimeout(20_000);
  page.on('console', (m) => ['error', 'warning'].includes(m.type()) && !/ReadPixels|registration blocked by Playwright/.test(m.text()) && problems.push(m.text()));
  page.on('pageerror', (e) => problems.push(String(e)));
  page.on('request', (r) => requests.push(r.url()));
  await page.goto(url + path);
  await until(page, () => document.body.dataset.ready);
  return { page, context, cdp: await context.newCDPSession(page) };
}

async function play(name) {
  const browser = await chromium.launch({ args: name === 'webgpu' ? GPU : ['--enable-unsafe-swiftshader'] });
  const { page, cdp } = await open(browser, `demos/?debug&seed=7${name === 'webgpu' ? '' : '&webgl2'}`);
  const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 1 }] });
  const tap = async () => Promise.all([touch('touchStart', 215, 640), touch('touchEnd')]);
  const phase = () => page.evaluate(() => window.__game.phase);
  const calm = () => page.evaluate(() => { const g = window.__game; g.blocks = []; g.safe = 1e9; g.bullets = []; });

  for (const [i, demo] of ['tail', 'wear', 'streak', 'wake'].entries()) {
    await page.locator('#list button').nth(i).tap();
    await until(page, () => window.__game?.phase === 'running' && window.__game.time > 0.1);
    await calm();
    // Slide: the ship goes with the thumb.
    const from = await page.evaluate(() => ({ x: window.__game.x, y: window.__game.y }));
    await touch('touchStart', 215, 640);
    for (let k = 1; k <= 6; k++) { await page.waitForTimeout(40); await touch('touchMove', 215 + k * 7, 640 - k * 7); }
    await until(page, (f) => window.__game.x > f.x + 3 && window.__game.y > f.y + 2, from);
    await touch('touchEnd');
    // Flick up: a loop.
    await page.waitForTimeout(300);
    await Promise.all([touch('touchStart', 215, 640), touch('touchMove', 215, 600), touch('touchMove', 215, 560), touch('touchEnd')]);
    await until(page, () => window.__game.rest.loop > 0);
    // Double tap does this demo's own thing.
    await page.evaluate(() => { const g = window.__game; if (g.points !== undefined) { g.points = 100; g.times = 5; } if (g.parts?.length === 0) g.bolt('cannon', 1, 0); if (g.runes) g.s = g.runes.find((r) => !r.lit && r.s > g.s + 40).s - 200; g.rest.double = 0; });
    await tap();
    await tap();
    await until(page, () => window.__game.rest.double > 0);
    // A pause to choose: a stray tap does nothing, a real one picks.
    if (demo === 'tail') {
      if (await phase() === 'running') await page.evaluate(() => window.__game.place('wind'));
    } else if (demo === 'streak') await page.evaluate(() => { const g = window.__game; g.score = 5000; g.s = g.length / 5 - 4; });
    if (demo !== 'wear') {
      await until(page, () => window.__game.phase === 'choosing');
      await page.waitForTimeout(450);
      await page.touchscreen.tap(215, 60);
      assert.equal(await phase(), 'choosing');
      await page.screenshot({ path: `artifacts/demo-${name}-${demo}-ask.png` });
      await page.locator('#ask button').nth(1).tap();
      await until(page, () => window.__game.phase === 'running');
    }
    // A busy moment: what a frame costs, and a picture that isn't blank.
    await page.evaluate(() => { const g = window.__game; g.safe = 1e9; for (const k of ['gunner', 'ram', 'mite', 'mite']) g.flock(k, 3, 'cannon'); g.foes.forEach((e) => (e.d = 70)); });
    await page.waitForTimeout(500);
    const cost = await page.evaluate(() => { const { drawCalls, triangles } = window.__view.renderer.info.render; return { drawCalls, triangles }; });
    assert.ok(cost.drawCalls > 8 && cost.drawCalls < 65 && cost.triangles < 150_000, JSON.stringify(cost));
    const data = await page.evaluate(() => window.__capture());
    writeFileSync(`artifacts/demo-${name}-${demo}-drawn.png`, Buffer.from(data.split(',')[1], 'base64'));
    assert.ok(data.length > 60_000, 'picture looks blank');
    // Pause, carry on, finish, and pick another.
    if (await phase() === 'choosing') await page.evaluate(() => window.__game.choose(0));
    await until(page, () => window.__game.phase === 'running');
    await page.waitForTimeout(60);
    await page.locator('#pause').tap();
    await until(page, () => window.__game.phase === 'paused');
    await page.locator('#again').tap();
    await until(page, () => window.__game.phase === 'running');
    await page.evaluate(() => { const g = window.__game; if (g.section !== undefined) Object.assign(g, { section: 4, score: 99999 }); g.s = g.length - 2; });
    await until(page, () => ['won', 'choosing'].includes(window.__game.phase));
    if (await phase() === 'choosing') { await page.waitForTimeout(450); await page.locator('#ask button').first().tap(); }
    await page.getByText('You made it').waitFor();
    await page.waitForTimeout(600);
    if (demo === 'wake') assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('untitled-flight:demos:awake')).length), 1);
    // Straight back in, then out to the menu.
    await page.locator('#again').tap();
    await until(page, () => window.__game.phase === 'running' && window.__game.s < 400);
    await page.locator('#pause').tap();
    await page.locator('#swap').tap();
    await page.getByText('Four rough demos').waitFor();
    console.log(`${name} ${demo}: ok`, JSON.stringify(cost));
  }
  await browser.close();
}

async function offline() {
  const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] });
  const { page, context } = await open(browser, 'demos/?debug&webgl2', { serviceWorkers: 'allow' });
  await page.evaluate(() => navigator.serviceWorker.ready);
  await until(page, () => navigator.serviceWorker.controller !== null);
  await context.setOffline(true);
  await page.reload();
  await until(page, () => document.body.dataset.ready);
  await page.locator('#list button').first().tap();
  await until(page, () => window.__game?.time > 0.5);
  console.log('offline: ok');
  await browser.close();
}

const what = process.argv[2];
if (what) await (what === 'offline' ? offline() : play(what));
else { await play('webgl2'); await play('webgpu'); await offline(); }
await server.close();
const outside = requests.filter((r) => !r.startsWith(url) && !/^(data|blob):/.test(r));
console.log('Requests to other addresses:', outside.length, 'console problems:', [...new Set(problems)].map((p) => p.slice(0, 300)));
process.exit(outside.length || problems.length ? 1 : 0);
