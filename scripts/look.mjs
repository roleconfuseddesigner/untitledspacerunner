// Quick pictures of key moments, for judging the art. Not a test.
// Usage: node scripts/look.mjs [port] [moment ...]   (needs Playwright)
// Pictures go to artifacts/look-*.png, which are not committed.
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import { createServer } from 'vite';
const { chromium } = createRequire(import.meta.url)('playwright');

const [port = '4300', ...only] = process.argv.slice(2);
const MOMENTS = {
  cruise: (g, go) => go(5.2),
  swarm: (g, go) => go(4, () => g.combat.enemies.some((e) => e.d < 45)),
  gate: (g, go) => go(12, () => g.combat.gate && g.combat.gate.s - g.s < 90),
  walls: (g, go) => { g.s = g.course.rows[0].s - 60; go(0.1); },
  armoured: (g, go) => { g.course.extendTo(6000); g.s = g.course.waves[2] - 2; go(5, () => g.combat.enemies.some((e) => e.kind === 'armoured' && e.d < 60)); go(1.5); },
  fork: (g, go) => { g.s = g.course.forkNotice; go(0.9); },
  route: (g, go) => { g.s = g.course.fork.start - 20; g.flick(1, 0); go(7); },
  later: (g, go) => { g.course.extendTo(6000); g.s = 5200; go(1.2); },
  build: (g, go) => { Object.assign(g.combat.levels, { spread: 3, rapid: 3, seeker: 3, drone: 3, ram: 2, boost: 2 }); g.course.extendTo(6000); g.s = 4300; go(4); },
  boss: (g, go, boss) => { boss(); go(4.2); },
  beam: (g, go, boss) => { boss(); go(20, () => g.combat.beams.some((b) => b.warn < 0.3)); },
  core: (g, go, boss) => { boss(); go(3); for (const e of g.combat.enemies) if (e.kind === 'pod') e.hp = 0; go(1.2); },
  down: (g, go, boss) => { boss(); go(3); for (const e of g.combat.enemies) if (e.kind === 'pod') e.hp = 0; go(0.5); for (const e of g.combat.enemies) if (e.kind === 'core') e.hp = 0.1; go(3, () => g.combat.bossesBeaten); go(0.6); },
};

mkdirSync('artifacts', { recursive: true });
const server = await createServer({ server: { port: Number(port), strictPort: true, hmr: false, watch: null }, logLevel: 'silent' });
await server.listen();
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 430, height: 932 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1 });
let moment = 'start';
const said = new Set();
// Each problem once, with the moment it happened in.
const say = (text) => {
  if (/ReadPixels/.test(text) || said.has(text)) return;
  said.add(text);
  console.log(`[${moment}] ${text.slice(0, 600)}`);
};
page.on('console', (m) => ['error', 'warning'].includes(m.type()) && say(m.text()));
page.on('pageerror', (e) => say(e.stack ?? String(e)));
const wanted = Object.keys(MOMENTS).filter((m) => only.length === 0 || only.includes(m));
await page.goto(`http://localhost:${port}/untitledspacerunner/?debug&seed=7&webgl2`);
await page.getByText('Tap to fly').waitFor();
if (only.length === 0 || only.includes('start')) {
  await page.waitForTimeout(500);
  await page.screenshot({ path: 'artifacts/look-start.png' });
}
await page.touchscreen.tap(215, 300);
for (const name of wanted) {
  moment = name;
  await page.evaluate(`{
    const g = window.__game;
    delete g.step;
    g.start(7);
    g.shields = 1e6;
    const go = (seconds, until) => { for (let i = 0; i < seconds * 120 && !(until && until()); i++) g.step(); };
    const boss = () => {
      for (let s = g.s; g.course.bossAt === null; s += 500) g.course.extendTo(s);
      Object.assign(g.combat.levels, { spread: 2, rapid: 2, drone: 2, seeker: 1 });
      g.s = g.course.bossAt;
    };
    (${MOMENTS[name]})(g, go, boss);
    g.shields = 3;
    // Hold the rules still while the camera settles and the picture is taken.
    g.step = () => {};
  }`);
  await page.waitForTimeout(700);
  await page.screenshot({ path: `artifacts/look-${name}.png` });
}
await browser.close();
await server.close();
