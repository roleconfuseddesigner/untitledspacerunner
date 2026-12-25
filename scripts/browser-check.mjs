// Plays the production build in headless Chrome at iPhone size.
// Usage: npm run build && npm run check:browser   (needs Playwright)
// Add webgl2, webgpu or offline to run one part. By default all run at once.
// Screenshots go to artifacts/, which is not committed.
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { preview } from 'vite';
const { chromium } = createRequire(import.meta.url)('playwright');

const began = Date.now();
const PARTS = ['webgl2', 'webgpu', 'offline'];
const part = process.argv[2];
if (!part) {
  const runs = PARTS.map((p) => new Promise((done) => {
    spawn(process.execPath, [fileURLToPath(import.meta.url), p], { stdio: 'inherit' }).on('exit', done);
  }));
  process.exit((await Promise.all(runs)).every((code) => code === 0) ? 0 : 1);
}

mkdirSync('artifacts', { recursive: true });
const port = 4180 + PARTS.indexOf(part);
let server = await preview({ preview: { port, strictPort: true } });
const url = `http://localhost:${port}/untitledspacerunner/`;
// WebGPU needs these flags to survive without a screen. The offline part runs
// without them on purpose: WebGPU then breaks, which tests the switch to WebGL2.
const SOFTWARE_GPU = ['--enable-unsafe-webgpu', '--use-webgpu-adapter=swiftshader'];
const NO_DISPLAY = ['--use-angle=vulkan', '--use-vulkan=swiftshader', '--enable-features=Vulkan', '--disable-vulkan-surface'];
const browser = await chromium.launch({ args: part === 'webgpu' ? [...SOFTWARE_GPU, ...NO_DISPLAY] : SOFTWARE_GPU });
const problems = [];
let closing = false;
// Caused by taking screenshots, not by the game.
const HARMLESS = /GPU stall due to ReadPixels/;
const requests = [];

async function open(query, options = {}) {
  const context = await browser.newContext({ viewport: { width: 430, height: 932 }, hasTouch: true, isMobile: true,
    // Software WebGPU is slow, so draw fewer pixels.
    deviceScaleFactor: part === 'webgpu' ? 0.35 : 1, ...options });
  const page = await context.newPage();
  await page.addInitScript(() => {
    const ask = globalThis.GPUAdapter?.prototype.requestDevice;
    if (ask) GPUAdapter.prototype.requestDevice = async function (...a) {
      return (window.__device = await ask.apply(this, a));
    };
  });
  page.on('console', (m) => ['error', 'warning'].includes(m.type()) && !HARMLESS.test(m.text()) && problems.push(`${query} ${closing ? '(while closing) ' : ''}${m.text()}`));
  page.on('pageerror', (e) => problems.push(`${query} ${e}`));
  page.on('request', (r) => requests.push(r.url()));
  await page.goto(url + query);
  await page.getByText('Tap to fly').waitFor();
  return { page, context, cdp: await context.newCDPSession(page) };
}

/** Saves what the game really drew, and fails if it is a blank picture. */
async function capture(page, path) {
  const data = await page.evaluate(() => window.__capture());
  const png = Buffer.from(data.split(',')[1], 'base64');
  writeFileSync(path, png);
  const colours = await page.evaluate(async (src) => {
    const img = new Image();
    img.src = src;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = 43;
    c.height = 93;
    const g = c.getContext('2d');
    g.drawImage(img, 0, 0, 43, 93);
    const d = g.getImageData(0, 0, 43, 93).data;
    const seen = new Set();
    let crimson = 0;
    for (let i = 0; i < d.length; i += 4) {
      seen.add((d[i] >> 4) * 256 + (d[i + 1] >> 4) * 16 + (d[i + 2] >> 4));
      if (d[i] > 190 && d[i + 1] < 110 && d[i + 2] < 130) crimson++;
    }
    return { seen: seen.size, crimson };
  }, data);
  assert.ok(colours.seen > 15 && colours.crimson > 2, `${path} looks blank: ${JSON.stringify(colours)}`);
}

const phase = (page) => page.evaluate(() => window.__game.phase);
const until = (page, fn, arg) => page.waitForFunction(fn, arg, { timeout: 30_000, polling: 30 }).catch(async (error) => {
  // Say what the game was doing, or a timeout is impossible to read.
  const state = await page.evaluate(() => {
    const g = window.__game;
    return JSON.stringify({
      phase: g.phase, s: Math.round(g.s), time: g.time.toFixed(1), shields: g.shields, waves: g.course.waves.slice(0, 3).map(Math.round),
      enemies: g.combat.enemies.map((e) => `${e.kind}@${Math.round(e.d)}`), fps: document.getElementById('fps').textContent,
      card: document.getElementById('title').textContent,
    });
  });
  throw new Error(`${error.message}\nWaiting for: ${fn}\nGame: ${state}`);
});

async function swipe(cdp, x, y, dx, dy, { steps = 4, wait = 12 } = {}) {
  const at = (px, py) => [{ x: px, y: py, id: 1 }];
  // Sent without waiting for replies: a slow test machine would otherwise
  // stretch a quick flick into a slow one.
  const sent = [];
  const send = (type, touchPoints) => sent.push(cdp.send('Input.dispatchTouchEvent', { type, touchPoints }));
  send('touchStart', at(x, y));
  for (let i = 1; i <= steps; i++) {
    await new Promise((r) => setTimeout(r, wait));
    send('touchMove', at(x + (dx * i) / steps, y + (dy * i) / steps));
  }
  send('touchEnd', []);
  await Promise.all(sent);
}

/** Skips to just past the first obstacle after s, staying on the same route. */
const skipTo = (page, s) => page.evaluate((v) => {
  const g = window.__game;
  g.course.extendTo(v + 500);
  g.s = g.course.rows.find((r) => r.s > v && (r.route === 0 || r.route === g.route)).s + 4;
}, s);

/** Steers to the nearest gap, so long flights can be photographed. */
const autopilot = (page) => page.evaluate(() => {
  const g = window.__game;
  clearInterval(window.__auto);
  window.__auto = setInterval(() => {
    if (g.phase !== 'running') return;
    const row = g.rowsAhead(g.s + 300).find((r) => r.s + 3 > g.s);
    if (!row) return;
    const c = Math.round(g.targetX / 4.4), r = Math.round(g.targetY / 3.6);
    let best = null, cost = 99;
    for (let i = 0; i < 9; i++) {
      const gc = (i % 3) - 1, gr = Math.floor(i / 3) - 1, d = Math.abs(gc - c) + Math.abs(gr - r);
      if (!row.blocked[i] && d < cost) { best = [gc, gr]; cost = d; }
    }
    if (best[0] !== c) g.flick(best[0] - c, 0);
    if (best[1] !== r) g.flick(0, best[1] - r);
  }, 25);
});

for (const [name, query] of [['webgl2', '?debug&seed=7&webgl2'], ['webgpu', '?debug&seed=7']].filter(([n]) => n === part)) {
  const { page, context, cdp } = await open(query);
  await page.screenshot({ path: `artifacts/${name}-1-start.png` });
  await page.touchscreen.tap(215, 500);
  assert.equal(await phase(page), 'running');

  // Real touches, including one that starts on the pause button.
  await swipe(cdp, 215, 600, 60, 0);
  assert.equal(await page.evaluate(() => window.__game.targetX), 4.4);
  const pause = await page.locator('#pause').boundingBox();
  await swipe(cdp, pause.x + 22, pause.y + 22, -60, 0);
  await page.waitForTimeout(80);
  assert.equal(await phase(page), 'running');
  assert.equal(await page.evaluate(() => window.__game.targetX), 0);

  await autopilot(page);
  // Plenty of shields, so the whole tour can be photographed.
  await page.evaluate(() => (window.__game.shields = 60));
  // The rules stand still while a picture is taken, so a slow test machine
  // can't fly past the next thing on the tour.
  const shoot = async (shot) => {
    await page.evaluate(() => (window.__game.step = () => {}));
    await page.screenshot({ path: `artifacts/${name}-${shot}.png` });
    await capture(page, `artifacts/${name}-${shot}-drawn.png`);
    await page.evaluate(() => delete window.__game.step);
  };
  await until(page, () => window.__game.combat.enemies.some((e) => e.d < 60));
  await shoot('2-swarm');
  await until(page, () => window.__game.combat.door && window.__game.combat.door.s - window.__game.s < 110);
  await shoot('3-gate');

  // Level up: a stray tap or flick must not choose, a tap on a card must.
  await page.evaluate(() => (window.__game.combat.owed = 1));
  await until(page, () => window.__game.phase === 'choosing');
  await page.touchscreen.tap(215, 700);
  assert.equal(await phase(page), 'choosing', 'a tap straight away is ignored');
  await page.waitForTimeout(500);
  await shoot('3-level-up');
  await swipe(cdp, 215, 600, 90, 0);
  await page.waitForTimeout(80);
  assert.equal(await phase(page), 'choosing', 'a flick is not a choice');
  await page.evaluate(() => (window.__game.combat.gold = 50));
  const cards = await page.evaluate(() => window.__game.combat.choice.offers.join());
  await page.locator('#reroll').tap();
  await until(page, (old) => window.__game.combat.choice.offers.join() !== old, cards);
  await page.waitForTimeout(500);
  await page.locator('.card').nth(1).tap();
  await until(page, () => window.__game.phase === 'running' && window.__game.combat.upgradesTaken > 0);
  // The rest of the tour flies on without stopping for cards.
  await page.evaluate(() => {
    const g = window.__game;
    setInterval(() => { if (g.phase === 'running') g.combat.owed = 0; else if (g.phase === 'choosing') g.choose(0); }, 20);
  });
  await skipTo(page, await page.evaluate(() => window.__game.course.rows[0].s - 20));
  await page.waitForTimeout(300);
  await shoot('4-walls');
  await page.evaluate(() => (window.__game.s = window.__game.course.waves[1] - 5));
  // A strong build can shoot them down on the way in, so this one is made to last.
  await until(page, () => { const e = window.__game.combat.enemies.filter((o) => o.kind === 'shooter'); e.forEach((o) => (o.hp = o.maxHp = 1e6)); return e.some((o) => o.d < 55); });
  await page.evaluate(() => window.__game.combat.enemies.forEach((e) => (e.charge = Math.min(e.charge, 0.05))));
  await until(page, () => window.__game.combat.bullets.length > 0);
  await shoot('5-shooter');
  await until(page, () => window.__game.forkAhead);
  await page.waitForTimeout(500);
  await shoot('6-fork');
  await until(page, () => window.__game.s > window.__game.course.fork.start + 70);

  // Jump to the boss with a strong build.
  await page.evaluate(() => {
    const g = window.__game;
    for (let s = g.s; g.course.bossAt === null; s += 500) g.course.extendTo(s);
    g.route = 0;
    g.s = g.course.bossAt - 5;
    Object.assign(g.combat.levels, { spread: 2, rapid: 2, drone: 2, seeker: 1 });
  });
  await until(page, () => window.__game.combat.enemies.some((e) => e.kind === 'pod'));
  await page.waitForTimeout(400);
  await shoot('7-boss');
  await until(page, () => window.__game.combat.beams.some((b) => b.warn < 0.4));
  await shoot('8-boss-beam');
  await until(page, () => window.__game.combat.beams.some((b) => b.warn <= 0));
  await shoot('8-boss-beam-live');
  await page.evaluate(() => window.__game.combat.enemies.forEach((e) => e.kind === 'pod' && (e.hp = 1)));
  await until(page, () => window.__game.combat.enemies.some((e) => e.kind === 'core' && !e.shut));
  await page.waitForTimeout(900);
  await shoot('9-boss-core');
  await page.evaluate(() => window.__game.combat.enemies.forEach((e) => e.kind === 'core' && (e.hp = 1)));
  await until(page, () => window.__game.combat.bossesBeaten === 1);
  await page.waitForTimeout(500);
  await shoot('10-boss-down');
  await until(page, () => window.__game.combat.boss === null && window.__game.course.bossAt === null);

  // Pause button, resume, then leaving the app.
  await page.touchscreen.tap(pause.x + 22, pause.y + 22);
  await until(page, () => window.__game.phase === 'paused');
  await page.screenshot({ path: `artifacts/${name}-11-paused.png` });
  await page.touchscreen.tap(215, 400);
  assert.equal(await phase(page), 'running');
  await page.evaluate(() => window.dispatchEvent(new Event('blur')));
  assert.equal(await phase(page), 'paused');
  await page.touchscreen.tap(215, 400);

  // Crash, then time the restart from tap to the next drawn frame.
  await page.evaluate(() => {
    clearInterval(window.__auto);
    window.__game.shields = 1;
    window.__game.combat.powers = [];
  });
  await until(page, () => window.__game.phase === 'crashed');
  await page.waitForTimeout(300);
  await page.screenshot({ path: `artifacts/${name}-12-crashed.png` });
  const before = Date.now();
  await page.touchscreen.tap(215, 500);
  await until(page, () => window.__game.phase === 'running' && window.__game.s > 0);
  const restart = Date.now() - before;
  assert.ok(restart < 1000, `restart took ${restart} ms`);

  // Hidden panel: hold the distance counter.
  const score = await page.locator('#score').boundingBox();
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: score.x + 40, y: score.y + 20, id: 1 }] });
  await page.waitForTimeout(1200);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  assert.ok(await page.locator('#panel').isVisible());
  assert.equal(await phase(page), 'paused');
  await page.screenshot({ path: `artifacts/${name}-13-panel.png` });
  const graphics = await page.locator('#panel').getByText('Now using').textContent();
  await page.getByRole('button', { name: 'Copy settings' }).tap();
  await page.waitForTimeout(100);
  assert.ok((await page.locator('#panel textarea').count()) === 1 || (await page.getByText('Copied').count()) === 1);
  for (const mode of ['Drag', 'Combo']) {
    await page.getByRole('button', { name: mode, exact: true }).tap();
    assert.equal(await page.evaluate(() => window.__game.mode), mode.toLowerCase());
  }
  await page.getByRole('button', { name: 'Done' }).tap();

  // Combo: a slow slide rests between tracks.
  await page.touchscreen.tap(215, 300);
  await page.evaluate(() => window.__game.course.rows.forEach((r) => (r.cleared = true)));
  await swipe(cdp, 215, 600, 45, 0, { steps: 10, wait: 50 });
  await page.waitForTimeout(300);
  const rest = await page.evaluate(() => window.__game.x);
  assert.ok(rest > 1 && rest < 3, `rests between tracks, got ${rest}`);
  await page.screenshot({ path: `artifacts/${name}-14-combo-between.png` });
  await page.evaluate(() => window.dispatchEvent(new Event('blur')));

  // Drag mode: steer, then dash.
  await page.evaluate(() => window.__game.setMode('drag'));
  await page.touchscreen.tap(215, 300);
  await page.evaluate(() => window.__game.course.rows.forEach((r) => (r.cleared = true)));
  const start = await page.evaluate(() => window.__game.targetX);
  await swipe(cdp, 215, 600, -40, 0, { steps: 8, wait: 40 });
  const moved = (await page.evaluate(() => window.__game.targetX)) - start;
  assert.ok(Math.abs(moved + 1.8) < 0.05, `drag moved ${moved}`);
  // Count dashes, as a slow test machine may miss the brief dash itself.
  await page.evaluate(() => {
    const g = window.__game, flick = g.flick.bind(g);
    window.__dashes = 0;
    g.flick = (dx, dy) => {
      flick(dx, dy);
      if (g.invulnerable > 0) window.__dashes++;
    };
  });
  await until(page, () => window.__game.dashCooldown === 0);
  await swipe(cdp, 215, 600, 90, 0, { steps: 3, wait: 8 });
  assert.equal(await page.evaluate(() => window.__dashes), 1, 'dash fired');
  await page.screenshot({ path: `artifacts/${name}-15-drag-dash.png` });
  assert.ok(graphics.includes(name === 'webgpu' ? 'WebGPU' : 'WebGL2'), graphics);

  // Take the graphics away, as iOS sometimes does.
  await page.waitForTimeout(500);
  await page.evaluate((gpu) => {
    if (gpu) window.__device.destroy();
    else document.querySelector('canvas').getContext('webgl2').getExtension('WEBGL_lose_context').loseContext();
  }, name === 'webgpu');
  await page.getByText('Tap to reload').waitFor();
  await page.touchscreen.tap(215, 300);
  await page.getByText('Tap to fly').waitFor();
  console.log(`${name}: ok. ${graphics} Restart ${restart} ms.`);
  closing = true;
  await context.close();
}

// Offline: load once, stop the server, cut the network, open again.
if (part === 'offline') {
  const broken = await open('?debug');
  await broken.page.waitForURL(/webgl2/);
  await broken.page.getByText('Tap to fly').waitFor();
  await broken.page.touchscreen.tap(215, 500);
  await capture(broken.page, 'artifacts/fallback-drawn.png');
  await broken.context.close();
  console.log('broken WebGPU switches to WebGL2: ok');
  problems.length = 0; // That first load is meant to complain.

  const { page, context } = await open('?debug&webgl2', { serviceWorkers: 'allow' });
  await page.evaluate(() => navigator.serviceWorker.ready);
  await until(page, () => navigator.serviceWorker.controller !== null);
  await server.close();
  server = null;
  await context.setOffline(true);
  const again = await context.newPage();
  again.on('pageerror', (e) => problems.push(`offline ${e}`));
  await again.goto(`${url}?debug&webgl2`);
  await again.getByText('Tap to fly').waitFor();
  await again.touchscreen.tap(215, 500);
  await until(again, () => window.__game.s > 40);
  await again.screenshot({ path: 'artifacts/offline.png' });
  console.log('offline: ok');
}

const outside = requests.filter((r) => !r.startsWith(url) && !/^(data|blob):/.test(r));
console.log(`${part}: ${Math.round((Date.now() - began) / 1000)} s. Requests to other addresses:`, outside.length, outside, 'console problems:', [...new Set(problems)]);
await browser.close();
await server?.close();
process.exit(outside.length || problems.length ? 1 : 0);
