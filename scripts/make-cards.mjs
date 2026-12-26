// Paints the paper and banners: npm run cards. The pictures are hand painted now (see cut-cards.py),
// so one is only drawn by code if you name it: npm run cards titan.
// The town and its people are drawn here too: npm run cards town
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import { createServer } from 'vite';
const { chromium } = createRequire(import.meta.url)('playwright');

const only = process.argv.slice(2), out = 'src/demos/art';
mkdirSync(out, { recursive: true });
const server = await createServer({ configFile: false, root: process.cwd(), server: { port: 4260, strictPort: true, hmr: false }, logLevel: 'error', appType: 'custom', plugins: [{ name: 'page', configureServer(s) { s.middlewares.use('/studio', (_, r) => { r.setHeader('content-type', 'text/html'); r.end('<!doctype html><svg width="0" height="0"><filter id="hand" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency=".018" numOctaves="3" seed="4"/><feDisplacementMap in="SourceGraphic" scale="13" xChannelSelector="R" yChannelSelector="G"/></filter></svg><script type="module">window.studio = await import("/scripts/cards/paint.js")</script>'); }); } }] });
await server.listen();
const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] }), page = await browser.newPage();
page.on('pageerror', (e) => console.log(String(e)));
await page.goto('http://localhost:4260/studio');
await page.waitForFunction(() => window.studio, null, { timeout: 40_000 });
const save = (name, data) => { const b = Buffer.from(data.split(',')[1], 'base64'); writeFileSync(`${out}/${name}.webp`, b); return b.length; };
let total = 0;
for (const name of await page.evaluate(() => Object.keys(window.studio.LIST))) if (only.includes(name)) total += save(name, await page.evaluate(async (n) => window.studio.webp(await window.studio.picture(n), 340), name));
for (const [name, [, , w]] of Object.entries(await page.evaluate(() => window.studio.CUTOUTS))) if (only.includes(name) || only.includes('town')) total += save(name, await page.evaluate(([n, w]) => window.studio.webp(window.studio.cutout(n), w), [name, w]));
const SHEETS = { 'paper-1': [440, 900, {}], 'paper-2': [440, 900, {}], 'paper-3': [440, 900, {}], 'paper-gold': [440, 900, { gold: true }], strip: [1000, 220, { frame: false, rough: 8 }], button: [1000, 200, { rough: 3, folds: 1 }], chit: [220, 220, { frame: false, edge: 18, rough: 4, folds: 1 }], postcard: [1000, 520, {}] };
for (const [name, [w, h, o]] of Object.entries(SHEETS)) if (!only.length || only.includes(name)) total += save(name, await page.evaluate(([n, w, h, o]) => window.studio.webp(window.studio.paper(n, w, h, o), Math.round(w * 0.9), 0.8), [name, w, h, o]));
console.log(`${Math.round(total / 1024)} KB`);
await browser.close();
await server.close();
process.exit(0);
