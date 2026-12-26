// Walks through the city and takes pictures. Steps are tap:selector, wait:ms, shot:name, js:code or until:code.
// Usage: node scripts/look-city.mjs <folder> step ...   HOME_SAVE is a saved city, as text.
// GPU=1 runs WebGPU. Headless Chrome can't show that on a screenshot, so use cap:name there.
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import { preview } from 'vite';
const { chromium } = createRequire(import.meta.url)('playwright');
const [out, ...steps] = process.argv.slice(2), port = Number(process.env.PORT ?? 4290);
mkdirSync(out, { recursive: true });
setTimeout(() => { console.log('Gave up'); process.exit(1); }, 110000).unref();
const server = await preview({ preview: { port, strictPort: true } });
const browser = await chromium.launch({ args: process.env.GPU ? ['--enable-unsafe-webgpu', '--use-webgpu-adapter=swiftshader', '--use-angle=vulkan', '--use-vulkan=swiftshader', '--enable-features=Vulkan', '--disable-vulkan-surface'] : ['--enable-unsafe-swiftshader'] });
const ctx = await browser.newContext({ viewport: { width: Number(process.env.WIDE ?? 430), height: Number(process.env.TALL ?? 932) }, hasTouch: true, isMobile: true, deviceScaleFactor: Number(process.env.SHARP ?? 1), serviceWorkers: 'block' });
const page = await ctx.newPage();
page.setDefaultTimeout(9000);
page.on('console', (m) => ['error', 'warning'].includes(m.type()) && !/ReadPixels|registration blocked/.test(m.text()) && console.log(m.text()));
page.on('pageerror', (e) => console.log(String(e.stack ?? e)));
if (process.env.HOME_SAVE) await page.addInitScript((h) => localStorage.setItem('untitled-flight:core:home', h), process.env.HOME_SAVE);
await page.goto(`http://localhost:${port}/untitledspacerunner/demos/?debug${process.env.GPU ? '' : '&webgl2'}&seed=7${process.env.LOOK ?? ''}`);
await page.waitForFunction(() => document.body.dataset.ready);
for (const s of steps) {
  const i = s.indexOf(':'), k = s.slice(0, i), v = s.slice(i + 1), t0 = Date.now();
  if (k === 'tap') await page.locator(v).first().tap({ force: true });
  else if (k === 'wait') await page.waitForTimeout(Number(v));
  else if (k === 'shot') await page.screenshot({ path: `${out}/${v}.png` });
  else if (k === 'cap') writeFileSync(`${out}/${v}.png`, Buffer.from((await page.evaluate(() => window.__capture())).split(',')[1], 'base64'));
  else if (k === 'js') { const r = await page.evaluate(v); if (r !== undefined && r !== null) console.log(JSON.stringify(r)); }
  else if (k === 'until') await page.waitForFunction(v, null, { timeout: 12000, polling: 20 });
}
await browser.close();
await server.close?.();
process.exit(0);
