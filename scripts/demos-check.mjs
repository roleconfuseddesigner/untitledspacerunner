// Plays the new core and the four demos from the production build in headless Chrome, with touches.
// Usage: npm run build && npm run check:demos   (needs Playwright)
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { preview } from 'vite';
const { chromium } = createRequire(import.meta.url)('playwright');
const GPU = ['--enable-unsafe-webgpu', '--use-webgpu-adapter=swiftshader', '--use-angle=vulkan', '--use-vulkan=swiftshader', '--enable-features=Vulkan', '--disable-vulkan-surface'];
mkdirSync('artifacts', { recursive: true });
setTimeout(() => { console.log('Gave up after 100 s'); process.exit(1); }, 100_000).unref();
const port = Number(process.env.PORT ?? 4188);
const server = await preview({ preview: { port, strictPort: true } });
const url = `http://localhost:${port}/untitledspacerunner/`;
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

/** `look` is 'canyon' for the painted look, which only the core has. */
async function play(gpu, look = '') {
  const name = look ? `${look}-${gpu}` : gpu, title = look ? 'The red canyon' : 'The new core';
  const browser = await chromium.launch({ args: gpu === 'webgpu' ? GPU : ['--enable-unsafe-swiftshader'] });
  const { page, cdp } = await open(browser, `demos/?debug&seed=7${look && `&${look}`}${gpu === 'webgpu' ? '' : '&webgl2'}`);
  const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 1 }] });
  const tap = async () => Promise.all([touch('touchStart', 215, 640), touch('touchEnd')]);
  const phase = () => page.evaluate(() => window.__game.phase);
  const calm = () => page.evaluate(() => { const g = window.__game; g.kept ??= g.blocks; g.blocks = []; g.safe = 1e9; g.bullets = []; });

  for (const [i, demo] of (look ? ['core'] : ['core', 'tail', 'wear', 'streak', 'wake']).entries()) {
    if (i) { if (await page.locator('#past').isHidden()) await page.locator('#older').tap({ force: true }); await page.locator(`#demos button`).nth(i - 1).tap({ force: true }); }
    else await page.locator('#list button').tap({ force: true });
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
    await page.evaluate(() => { const g = window.__game; if (g.points !== undefined) { g.points = 100; g.times = 5; } if (g.parts?.length === 0) g.bolt('cannon', 1, 0); if (g.runes) g.s = g.runes.find((r) => !r.lit && r.s > g.s + 40).s - 200; if (g.pickups) Object.assign(g, { special: { id: 'nova', n: 1 }, ready: 1 }); g.rest.double = 0; });
    await tap();
    await tap();
    await until(page, () => window.__game.rest.double > 0);
    // A pause to choose: a stray tap does nothing, a real one picks.
    if (demo === 'core') {
      // The number is on the glass, right on the prize.
      await page.evaluate(() => { const g = window.__game, p = g.pickups[2]; g.weapons = []; Object.assign(p, { kind: 'light', x: g.x, y: g.y, s: g.s + 150 }); });
      await until(page, () => [...document.querySelectorAll('#tags b')].some((b) => b.className !== 'mine' && /\+(1[2-9]|[2-9]\d)/.test(b.textContent)));
      await until(page, () => window.__game.pickups[2].gone);
      if (await phase() === 'running') await page.evaluate(() => { const g = window.__game; g.power = 99; g.breath = 0; });
    } else if (demo === 'tail') {
      if (await phase() === 'running') await page.evaluate(() => window.__game.place('wind'));
    } else if (demo === 'streak') await page.evaluate(() => { const g = window.__game; g.score = 5000; g.s = g.length / 5 - 4; });
    if (demo !== 'wear') {
      await until(page, () => window.__game.phase === 'choosing');
      await page.waitForTimeout(450);
      await page.touchscreen.tap(215, 60);
      assert.equal(await phase(), 'choosing');
      await page.screenshot({ path: `artifacts/demo-${name}-${demo}-ask.png` });
      await page.locator('#ask button').nth(1).tap({ force: true });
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
    // Stand in front of each living thing with it and without it: if the picture is the same, it's an invisible wall.
    if (look) for (const kind of ['geyser', 'fall', 'worm', 'tree', 'bridge', 'log', 'island', 'gate', 'rock']) {
      const seen = await page.evaluate(async (kind) => {
        const g = window.__game, v = window.__view, was = { s: g.s, x: g.x, y: g.y, phase: g.phase }, b = g.kept.find((o) => o.kind === kind);
        g.phase = 'paused'; g.blocks = g.kept; g.foes = []; g.effects.length = 0; g.x = 0; g.y = 20;
        const shot = async () => { for (let i = 0; i < 2; i++) v.draw(g, 0, false); const i = new Image(); i.src = await window.__capture(); await i.decode(); const c = document.createElement('canvas'); c.width = 108; c.height = 233; const x = c.getContext('2d'); x.drawImage(i, 0, 0, 108, 233); return x.getImageData(0, 0, 108, 233).data; };
        g.s = b.s0 - 75;
        const a = await shot(); b.cleared = true; g.blocks.forEach((o) => { if (Math.abs(o.s0 - b.s0) < 50) { o.cleared = true; g.smashed.add(o.id); } });
        const c = await shot(); let n = 0;
        for (let i = 0; i < a.length; i += 4) if (Math.abs(a[i] - c[i]) + Math.abs(a[i + 1] - c[i + 1]) + Math.abs(a[i + 2] - c[i + 2]) > 40) n++;
        g.blocks = []; Object.assign(g, was);
        return n / (a.length / 4);
      }, kind);
      assert.ok(seen > 0.015, `${kind} can't be seen: ${seen}`);
    }
    // Pause, carry on, finish, and pick another.
    if (await phase() === 'choosing') await page.evaluate(() => window.__game.choose(0));
    await until(page, () => window.__game.phase === 'running');
    await page.waitForTimeout(60);
    await page.locator('#pause').tap({ force: true });
    await until(page, () => window.__game.phase === 'paused');
    await page.locator('#again').tap({ force: true });
    await until(page, () => window.__game.phase === 'running');
    if (demo === 'core') {
      // The road goes on, and what you see is still what you hit.
      await page.evaluate(() => { const g = window.__game; g.power = 0; g.breath = 9; g.s = g.length - 520; });
      await until(page, () => document.querySelectorAll('#tags .way').length === 2);
      await page.waitForTimeout(150);
      writeFileSync(`artifacts/demo-${name}-core-parting.png`, await page.screenshot());
      // Take the turn.
      await page.evaluate(() => { const g = window.__game, w = g.parting.ways[0]; g.carried = 33.5; window.__land = w.land; const go = setInterval(() => { if (!g.parting) clearInterval(go); else { if (g.phase === 'choosing') g.choose(0); g.x = w.x; g.y = w.y; } }, 5); });
      await until(page, () => window.__game.stage === 2);
      assert.ok(await page.evaluate(() => window.__game.land === window.__land && window.__game.saved >= 33));
      await until(page, () => JSON.parse(localStorage.getItem('untitled-flight:core:home') ?? '{}').light >= 33);
      await page.waitForTimeout(500);
      const same = await page.evaluate(() => {
        if (window.__game.wild) {
          // Every rule has something drawn for it, exactly as high as it is.
          const g = window.__game, r = window.__view.route, p = r.solid.geometry.getAttribute('position').array;
          return r.parts.length === g.blocks.length && g.blocks.every((b, i) => {
            if (b.kind === 'geyser' || b.kind === 'fall' || b.worm) return true;
            let low = Infinity, high = -Infinity;
            for (let k = r.parts[i].from; k < r.parts[i].to; k++) { low = Math.min(low, p[k * 3 + 1]); high = Math.max(high, p[k * 3 + 1]); }
            return high >= Math.min(b.y1, 49) - 0.7 && low <= b.y0 + 0.7 && (b.y1 > 48 || high < b.y1 + 2);
          });
        }
        const g = window.__game, m = window.__view.route.blocks, a = m.instanceMatrix.array;
        return m.count === g.blocks.length && g.blocks.every((b, i) => Math.abs(a[i * 16 + 5] - (b.y1 - b.y0)) < 0.01 && Math.abs(a[i * 16 + 13] - (b.y0 + b.y1) / 2) < 0.01);
      });
      assert.ok(same, 'the picture and the rules disagree about the stones');
      if (await phase() === 'choosing') await page.evaluate(() => window.__game.choose(0));
      // Lose, bring light home, and build with it.
      await page.evaluate(() => { const g = window.__game; g.saved = 400; while (g.phase === 'running') { g.safe = 0; g.hurt('Rock', { x: g.x, y: g.y, d: 0 }); } });
      await page.getByText('Run over').waitFor();
      await page.waitForTimeout(600);
      await page.locator('#end [data-build="storm"]').tap({ force: true });
      await until(page, () => document.querySelectorAll('#end .town path.lit').length === 1);
      assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem('untitled-flight:core:home')).built), ['storm']);
      await page.locator('#again').tap({ force: true });
      await until(page, () => window.__game.phase === 'running' && window.__game.s < 400);
      assert.ok(await page.evaluate(() => window.__game.has('storm') && window.__game.fresh === 'storm' && window.__game.stage === 1));
      // The sun sets, and you glide home over your town.
      await page.evaluate(() => { const g = window.__game; g.carried = 50; g.time = 599.9; });
      await until(page, () => window.__game.homeward && window.__game.s > 60);
      writeFileSync(`artifacts/demo-${name}-core-home.png`, await page.screenshot());
      await page.getByText('You made it', { exact: true }).waitFor();
      assert.ok(await page.evaluate(() => window.__game.haul >= 100 && window.__game.blocks.length === 0));
      await page.waitForTimeout(500);
      await page.locator('#again').tap({ force: true });
      await until(page, () => window.__game.phase === 'running' && !window.__game.homeward);
      await page.locator('#pause').tap({ force: true });
      await page.locator('#swap').tap({ force: true });
      await page.getByRole('heading', { name: title }).waitFor();
      // The town: Molt makes armour from what you broke, and it's worn on the next run.
      await page.evaluate(() => { const k = 'untitled-flight:core:home', h = JSON.parse(localStorage.getItem(k)); Object.assign(h, { light: 500, parts: { claw: 3, horn: 0, heart: 0 }, feats: ['comet'] }); localStorage.setItem(k, JSON.stringify(h)); });
      await page.reload();
      await until(page, () => document.body.dataset.ready);
      await page.locator('[data-who="molt"]').tap({ force: true });
      // The cards have to land before a finger can hit one.
      await page.waitForTimeout(700);
      await page.locator('[data-forge="wings"]').tap({ force: true });
      await until(page, () => JSON.parse(localStorage.getItem('untitled-flight:core:home')).armour[0] === 'wings');
      await page.locator('#back').tap({ force: true });
      await page.locator('#visit').waitFor({ state: 'hidden' });
      await page.locator('[data-who="liar"]').tap({ force: true });
      await until(page, () => document.querySelectorAll('#visit [data-tale]').length === 6);
      await page.waitForTimeout(500);
      writeFileSync(`artifacts/demo-${name}-core-liar.png`, await page.screenshot());
      await page.locator('#back').tap({ force: true });
      await page.locator('#visit').waitFor({ state: 'hidden' });
      await page.locator('#list button').tap({ force: true });
      await until(page, () => window.__game?.phase === 'running');
      assert.ok(await page.evaluate(() => window.__game.armour[0] === 'wings' && window.__game.strikes === 1));
      await page.locator('#pause').tap({ force: true });
      await page.locator('#swap').tap({ force: true });
      await page.getByRole('heading', { name: title }).waitFor();
      console.log(`${name} core: ok`, JSON.stringify(cost));
      continue;
    }
    await page.evaluate(() => { const g = window.__game; if (g.section !== undefined) Object.assign(g, { section: 4, score: 99999 }); g.s = g.length - 2; });
    await until(page, () => ['won', 'choosing'].includes(window.__game.phase));
    if (await phase() === 'choosing') { await page.waitForTimeout(450); await page.locator('#ask button').first().tap({ force: true }); }
    await page.getByText('You made it').waitFor();
    await page.waitForTimeout(600);
    if (demo === 'wake') assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('untitled-flight:demos:awake')).length), 1);
    // Straight back in, then out to the menu.
    await page.locator('#again').tap({ force: true });
    await until(page, () => window.__game.phase === 'running' && window.__game.s < 400);
    await page.locator('#pause').tap({ force: true });
    await page.locator('#swap').tap({ force: true });
    await page.getByRole('heading', { name: title }).waitFor();
    console.log(`${name} ${demo}: ok`, JSON.stringify(cost));
  }
  await browser.close();
}

async function offline(look = '') {
  const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] });
  const { page, context } = await open(browser, `demos/?debug&webgl2${look && `&${look}`}`, { serviceWorkers: 'allow' });
  await page.evaluate(() => navigator.serviceWorker.ready);
  await until(page, () => navigator.serviceWorker.controller !== null);
  await context.setOffline(true);
  await page.reload();
  await until(page, () => document.body.dataset.ready);
  await page.locator('#list button').first().tap({ force: true });
  await until(page, () => window.__game?.time > 0.5);
  console.log(`offline ${look}: ok`);
  await browser.close();
}

const what = process.argv[2];
if (what) await (what.startsWith('offline') ? offline(what.slice(8)) : play(...what.split('-').reverse()));
else { await play('webgl2'); await play('webgpu'); await offline(); await play('webgl2', 'canyon'); await play('webgpu', 'canyon'); await offline('canyon'); }
await server.close();
const outside = requests.filter((r) => !r.startsWith(url) && !/^(data|blob):/.test(r));
console.log('Requests to other addresses:', outside.length, 'console problems:', [...new Set(problems)].map((p) => p.slice(0, 300)));
process.exit(outside.length || problems.length ? 1 : 0);
