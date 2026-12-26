// Saves one frame of the red canyon, without the ship, to sit behind the menus. Build first: npm run backdrop
import { createRequire } from 'node:module';
import { writeFileSync } from 'node:fs';
import { preview } from 'vite';
const { chromium } = createRequire(import.meta.url)('playwright');
const server = await preview({ preview: { port: 4261, strictPort: true } });
const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] });
const page = await (await browser.newContext({ viewport: { width: 430, height: 932 }, deviceScaleFactor: 2, serviceWorkers: 'block' })).newPage();
await page.goto('http://localhost:4261/untitledspacerunner/demos/?debug&webgl2&seed=7&canyon&demo=core');
await page.waitForFunction(() => window.__game, null, { timeout: 30_000 });
const data = await page.evaluate(async (metres) => {
  const g = window.__game, v = window.__view;
  while (g.s < metres) { if (g.phase === 'choosing') g.choose(0); g.safe = 9; g.hull = 3; g.x = 0; g.y = 24; g.step(); }
  Object.assign(g, { foes: [], shots: [], bullets: [], pickups: [], weapons: [], drones: [], phase: 'lost', blame: null, x: 0, y: 24, vx: 0, vy: 0, speed: 60, safe: 0 });
  g.effects.length = 0;
  for (let i = 0; i < 60; i++) { g.effects.length = 0; v.draw(g, 0.05, false); }
  const i = new Image(); i.src = await window.__capture(); await i.decode();
  const c = document.createElement('canvas'); c.width = 640; c.height = Math.round((i.height * 640) / i.width); const x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(i, 0, 0, c.width, c.height);
  return c.toDataURL('image/webp', 0.8);
}, Number(process.argv[2] ?? 1000));
const b = Buffer.from(data.split(',')[1], 'base64');
writeFileSync('src/demos/art/backdrop.webp', b);
console.log(`${Math.round(b.length / 1024)} KB`);
await browser.close(); await server.close(); process.exit(0);
