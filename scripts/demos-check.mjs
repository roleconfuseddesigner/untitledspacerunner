// Plays the new core and the four demos from the production build in headless Chrome, with touches.
// Usage: npm run build && npm run check:demos   (needs Playwright)
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { preview } from 'vite';
const { chromium } = createRequire(import.meta.url)('playwright');
const GPU = ['--enable-unsafe-webgpu', '--use-webgpu-adapter=swiftshader', '--use-angle=vulkan', '--use-vulkan=swiftshader', '--enable-features=Vulkan', '--disable-vulkan-surface'];
mkdirSync('artifacts', { recursive: true });
// A busy computer needs more patience: LIMIT=300 waits three times as long for everything.
const limit = Number(process.env.LIMIT ?? 100), patience = Math.max(1, limit / 100);
setTimeout(() => { console.log(`Gave up after ${limit} s`); process.exit(1); }, limit * 1000).unref();
const port = Number(process.env.PORT ?? 4188);
const server = await preview({ preview: { port, strictPort: true } });
const url = `http://localhost:${port}/untitledspacerunner/`;
const problems = [], requests = [];
const until = (page, fn, arg) => page.waitForFunction(fn, arg, { timeout: 25_000 * patience, polling: 30 });

async function open(browser, path, options = {}) {
  const context = await browser.newContext({ viewport: { width: 430, height: 932 }, hasTouch: true, isMobile: true, deviceScaleFactor: 0.5, serviceWorkers: 'block', ...options });
  const page = await context.newPage();
  page.setDefaultTimeout(20_000 * patience);
  page.on('console', (m) => ['error', 'warning'].includes(m.type()) && !/ReadPixels|registration blocked by Playwright/.test(m.text()) && problems.push(m.text()));
  page.on('pageerror', (e) => problems.push(String(e)));
  page.on('request', (r) => requests.push(r.url()));
  await page.goto(url + path);
  await until(page, () => document.body.dataset.ready);
  return { page, context, cdp: await context.newCDPSession(page) };
}

const home = (page) => until(page, () => window.__voyage?.stage === 'city' && !document.querySelector('#city').hidden);
/** Losing, landing, someone coming home, a part, a rumour, sunset, test saves, and all of it still there next time. */
async function city(name) {
  const browser = await chromium.launch({ args: name === 'webgpu' ? GPU : ['--enable-unsafe-swiftshader'] });
  const { page } = await open(browser, `demos/?debug&seed=7${name === 'webgpu' ? '' : '&webgl2'}`);
  const kept = (key = 'untitled-flight:home') => page.evaluate((k) => JSON.parse(localStorage.getItem(k)), key);
  const tap = (what) => page.locator(what).first().tap({ force: true });
  const seen = (what, on = true) => until(page, ([w, o]) => { const e = document.querySelector(w); return !!e && e.getClientRects().length > 0 === o || (!e && !o); }, [what, on]);
  await home(page);
  // Alone, in the dark: a name, a lever, and nothing else to press.
  assert.equal(await page.locator('#places button, #folk button, #slot button').count(), 0);
  await page.evaluate(() => { window.__state().home.runs = 1; window.__away(); });
  // Someone waits in a cage. Shoot it open, and they are safe before you are home.
  await page.evaluate(() => { const g = window.__game; g.blocks = []; g.cage = { s: g.s, holds: 'ines' }; });
  await until(page, () => window.__game.foes.some((e) => e.holds === 'ines'));
  await page.evaluate(() => { const g = window.__game; g.strike(g.foes.find((e) => e.holds === 'ines'), 1e9); });
  await seen('#met');
  assert.match(await page.locator('#met').innerText(), /Ines/);
  assert.deepEqual((await kept()).freed, ['ines']);
  // Lose: into the cloud, out of it again, and down on the pad.
  await page.evaluate(() => { const g = window.__game; g.saved = 400; g.loot = { cores: 1 }; g.titans = 1; while (g.phase === 'running') { g.safe = 0; g.hurt('Rock', { x: g.x, y: g.y, d: 0 }); } });
  await until(page, () => window.__voyage.stage === 'fall');
  await until(page, () => window.__voyage.stage === 'land' && window.__voyage.t > 1.6);
  writeFileSync(`artifacts/demo-${name}-landing.png`, await page.screenshot());
  await home(page);
  const paper = await page.locator('#slip').innerText();
  assert.match(paper, /in the air[^]*\+4\d\d[^]*Drowned City is open/);
  assert.deepEqual((({ cores, runs, freed, downs }) => ({ cores, runs, freed, downs }))(await kept()), { cores: 1, runs: 2, freed: ['ines'], downs: 1 });
  // What she brought, told once.
  assert.match(await page.locator('#sheet .note').innerText(), /Ines is home[^]*workshop/);
  await tap('#sheet .note');
  await seen('[data-place="workshop"]');
  assert.deepEqual((await kept()).told, ['ines']);
  await tap('[data-place="workshop"]');
  await seen('[data-fit]');
  assert.equal(await page.locator('[data-part]').count(), 2);
  const id = await page.locator('[data-part]').nth(1).getAttribute('data-part');
  await page.locator('[data-part]').nth(1).tap({ force: true });
  await page.waitForTimeout(400);
  writeFileSync(`artifacts/demo-${name}-workshop.png`, await page.screenshot());
  await tap(`[data-fit="${id}"]`);
  await until(page, (p) => window.__state().home.owned[0] === p && window.__state().home.cores === 0, id);
  await tap('[data-close]');
  // Three rumours once Odile is home. The one you pick goes in the slot.
  await page.evaluate(() => { const h = window.__state().home; h.freed.push('seven', 'odile', 'brask'); h.told = [...h.freed]; window.__set(JSON.stringify(h)); });
  await seen('#slot button');
  await tap('#slot button');
  await until(page, () => document.querySelectorAll('.rumour').length === 3);
  await page.locator('.rumour').nth(1).tap({ force: true });
  await seen('#slot .full img');
  const [slot, wings] = id.split('-').reverse();
  // Pull the lever.
  const box = await page.locator('#go').boundingBox(), x = box.x + box.width / 2, y = box.y + 40, cdp = await page.context().newCDPSession(page);
  const touch = (type, dy) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y: y + dy, id: 1 }] });
  // Halfway is a change of mind.
  await touch('touchStart', 0); await touch('touchMove', 20); await touch('touchMove', 40); await touch('touchEnd');
  await page.waitForTimeout(500);
  assert.equal(await page.evaluate(() => window.__voyage.stage), 'city');
  await touch('touchStart', 0); for (const dy of [20, 45, 70, 90]) await touch('touchMove', dy); await touch('touchEnd');
  await until(page, () => window.__game.phase === 'running');
  assert.ok(await page.evaluate(([s, w]) => { const g = window.__game; return g.worn[s] === w && g.freed.length === 4 && g.stage === 1 && g.opened.length === 2; }, [slot, wings]));
  // The sun sets, and the road leads home.
  await page.evaluate(() => { const g = window.__game; g.carried = 50; g.time = 599.9; });
  await until(page, () => window.__game.homeward);
  await until(page, () => window.__voyage.stage === 'land');
  await home(page);
  assert.match(await page.locator('#slip').innerText(), /Home with the sun/);
  assert.ok((await kept()).best >= 599);
  // Everything is still there after a restart. A pause leads home too.
  await page.reload();
  await until(page, () => document.body.dataset.ready);
  await home(page);
  assert.ok(await page.evaluate(() => window.__state().home.freed.length === 4 && window.__state().home.owned.length === 1 && window.__state().home.runs === 3 && window.__state().home.rumour));
  await page.locator('#go').tap({ force: true });
  await until(page, () => window.__game.phase === 'running' && window.__game.time > 0.1);
  await page.locator('#pause').tap({ force: true });
  await page.locator('#swap').tap({ force: true });
  await until(page, () => window.__voyage.stage === 'land');
  // A touch hurries it along.
  await page.touchscreen.tap(215, 500);
  await home(page);
  console.log(`${name} city: ok`);
  await browser.close();
}

/** Jumping to a test save and back. Your own city stays as it was, and the old save is read once. */
async function saves(name) {
  const browser = await chromium.launch({ args: name === 'webgpu' ? GPU : ['--enable-unsafe-swiftshader'] });
  const context = await browser.newContext({ viewport: { width: 430, height: 932 }, hasTouch: true, isMobile: true, deviceScaleFactor: 0.5, serviceWorkers: 'block' }), page = await context.newPage();
  page.setDefaultTimeout(20_000 * patience);
  page.on('pageerror', (e) => problems.push(String(e)));
  page.on('request', (r) => requests.push(r.url()));
  const OLD = '{"light":50,"ore":9,"cores":2,"built":["storm","dock"],"best":300,"runs":12,"downs":8,"owned":["halberd-hull"],"worn":{"hull":"halberd"}}';
  await page.addInitScript((o) => { if (!localStorage.getItem('untitled-flight:core:home')) localStorage.setItem('untitled-flight:core:home', o); }, OLD);
  await page.goto(`${url}demos/?debug&seed=7${name === 'webgpu' ? '' : '&webgl2'}`);
  await until(page, () => document.body.dataset.ready);
  const kept = (key = 'untitled-flight:home') => page.evaluate((k) => JSON.parse(localStorage.getItem(k)), key);
  const tap = (what) => page.locator(what).first().tap({ force: true });
  await home(page);
  const mine = await kept();
  assert.deepEqual([mine.light, mine.runs, mine.worn.hull, mine.freed.includes('teo')], [2570, 12, 'halberd', true]);
  assert.equal(await page.evaluate(() => localStorage.getItem('untitled-flight:core:home')), OLD);
  await page.waitForTimeout(500);
  await tap('#more');
  await tap('[data-test="4"]');
  await until(page, () => document.querySelector('[data-place="tower"]'));
  assert.equal((await kept('untitled-flight:home:test')).freed.length, 20);
  // A sign has no place until the new city is first drawn, which is slow without a graphics card.
  await until(page, () => document.querySelector('[data-place="tower"]').style.transform !== '');
  await tap('[data-place="tower"]');
  await tap('[data-sky="1"]');
  await until(page, () => window.__state().home.sky === 1);
  await tap('[data-close]');
  await page.reload();
  await until(page, () => document.body.dataset.ready);
  await home(page);
  assert.ok(await page.evaluate(() => window.__state().trying && window.__state().home.freed.length === 20));
  assert.deepEqual(await kept(), mine);
  await tap('#more');
  await tap('[data-test="-1"]');
  await until(page, () => !window.__state().trying);
  assert.deepEqual(await kept(), mine);
  assert.equal(await kept('untitled-flight:home:test'), null);
  console.log(`${name} saves: ok`);
  await browser.close();
}

/** `part` is 'core' for the game itself, or 'old' for the four rough games it grew out of. */
async function play(gpu, part) {
  const name = gpu, look = part === 'core';
  const browser = await chromium.launch({ args: gpu === 'webgpu' ? GPU : ['--enable-unsafe-swiftshader'] });
  const { page, cdp } = await open(browser, `demos/?debug&seed=7${gpu === 'webgpu' ? '' : '&webgl2'}`);
  const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 1 }] });
  const tap = async () => Promise.all([touch('touchStart', 215, 640), touch('touchEnd')]);
  const phase = () => page.evaluate(() => window.__game.phase);
  const calm = () => page.evaluate(() => { const g = window.__game; g.kept ??= g.blocks; g.blocks = []; g.safe = 1e9; g.bullets = []; });

  for (const [i, demo] of (look ? ['core'] : ['tail', 'wear', 'streak', 'wake']).entries()) {
    await home(page);
    if (look) {
      const still = await page.evaluate(() => window.__game.s);
      assert.equal(still, 0);
      await page.locator('#go').tap({ force: true });
      await until(page, () => window.__voyage.stage === 'launch' && window.__game.s > 5);
      writeFileSync(`artifacts/demo-${name}-launch.png`, await page.screenshot());
    } else {
      await page.locator('#more').tap({ force: true });
      await page.locator(`#demos button`).nth(i).tap({ force: true });
    }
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
    // Sent together: a slow computer must not turn a double tap into two single ones.
    await Promise.all([tap(), tap()]);
    await until(page, () => window.__game.rest.double > 0);
    // A pause to choose: a stray tap does nothing, a real one picks.
    if (demo === 'core') {
      // The number is on the glass, right on the prize.
      await page.evaluate(() => { const g = window.__game, p = g.pickups[2]; g.weapons = []; if (g.phase === 'choosing') g.choose(0); Object.assign(p, { gone: false, kind: 'light', x: g.x, y: g.y, s: g.s + 150 }); });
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
      await page.evaluate(() => { const g = window.__game; g.power = 0; g.breath = 9; g.opened = [0, 4, 5]; g.s = g.length - 520; });
      await until(page, () => document.querySelectorAll('#tags .way').length === 3);
      await page.waitForTimeout(150);
      writeFileSync(`artifacts/demo-${name}-core-parting.png`, await page.screenshot());
      // Take the turn.
      await page.evaluate(() => { const g = window.__game, w = g.parting.ways[0]; g.carried = 33.5; window.__land = w.land; const go = setInterval(() => { if (!g.parting) clearInterval(go); else { if (g.phase === 'choosing') g.choose(0); g.x = w.x; g.y = w.y; } }, 5); });
      await until(page, () => window.__game.stage === 2);
      assert.ok(await page.evaluate(() => window.__game.land === window.__land && window.__game.saved >= 33));
      await until(page, () => JSON.parse(localStorage.getItem('untitled-flight:home') ?? '{}').light >= 33);
      await page.waitForTimeout(500);
      // The new stretch is drawn with the next frame, which can take a while on a busy computer.
      const same = await until(page, () => {
        // Every rule has something drawn for it, exactly as high as it is.
        const g = window.__game, r = window.__view.route, p = r.solid.geometry.getAttribute('position').array;
        return r.parts.length === g.blocks.length && g.blocks.every((b, i) => {
          if (b.kind === 'geyser' || b.kind === 'fall' || b.worm) return true;
          // The worlds draw their own machines.
          if (['leg', 'works', 'coil', 'drum', 'pylon', 'strut'].includes(b.kind)) return true;
          let low = Infinity, high = -Infinity;
          for (let k = r.parts[i].from; k < r.parts[i].to; k++) { low = Math.min(low, p[k * 3 + 1]); high = Math.max(high, p[k * 3 + 1]); }
          return high >= Math.min(b.y1, 49) - 0.7 && low <= Math.max(b.y0, -23.5) + 0.7 && (b.y1 > 48 || high < b.y1 + 3);
        });
      }).then(() => true, () => false);
      assert.ok(same, 'the picture and the rules disagree about the stones');
      if (await phase() === 'choosing') await page.evaluate(() => window.__game.choose(0));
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
    await home(page);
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
  await until(page, () => window.__voyage?.stage === 'city');
  // The other look, chosen under More, needs a fresh start. It has to work offline, and be kept.
  const { drawn } = await page.evaluate(() => ({ drawn: window.__view.drawn }));
  await page.locator('#more').tap({ force: true });
  await page.locator('#look').tap({ force: true });
  await until(page, (was) => document.body.dataset.ready && window.__voyage?.stage === 'city' && window.__view.drawn === !was, drawn);
  await page.reload();
  await until(page, () => document.body.dataset.ready && window.__voyage?.stage === 'city');
  assert.equal(await page.evaluate(() => window.__view.drawn), !drawn);
  await page.locator('#go').tap({ force: true });
  await until(page, () => window.__game?.time > 0.5);
  console.log('offline: ok');
  await browser.close();
}

const what = process.argv[2];
// One of: core-webgl2, core-webgpu, city-webgl2, city-webgpu, saves-webgl2, saves-webgpu, old-webgl2, old-webgpu, offline. Or nothing, for all of them.
for (const one of what ? [what] : ['core-webgl2', 'core-webgpu', 'city-webgl2', 'city-webgpu', 'saves-webgl2', 'saves-webgpu', 'old-webgl2', 'old-webgpu', 'offline']) await (one === 'offline' ? offline() : one.startsWith('city') ? city(one.slice(5)) : one.startsWith('saves') ? saves(one.slice(6)) : play(...one.split('-').reverse()));
await server.close();
const outside = requests.filter((r) => !r.startsWith(url) && !/^(data|blob):/.test(r));
console.log('Requests to other addresses:', outside.length, 'console problems:', [...new Set(problems)].map((p) => p.slice(0, 300)));
process.exit(outside.length || problems.length ? 1 : 0);
