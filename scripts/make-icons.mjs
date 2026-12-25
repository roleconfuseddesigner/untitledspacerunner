// Draws the Home Screen icon. Run only when the icon changes: npm run icons
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');

const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="100%" height="100%">
<rect width="512" height="512" fill="#8a90a3"/>
<path d="M176 300 L20 512 H118 L206 300Z M336 300 L492 512 H394 L306 300Z" fill="#ff2342"/>
<path d="M256 112 L298 238 L452 328 L330 312 L306 340 H206 L182 312 L60 328 L214 238Z" fill="#1b1c24"/>
<path d="M256 112 L298 238 L256 330 L214 238Z" fill="#33343f"/>
<path d="M176 292h36v22h-36z M300 292h36v22h-36z" fill="#ffb3b0"/></svg>`;

const browser = await chromium.launch();
for (const [name, size] of [['apple-touch-icon', 180], ['icon-192', 192], ['icon-512', 512]]) {
  const page = await browser.newPage({ viewport: { width: size, height: size } });
  await page.setContent(`<style>body{margin:0}svg{display:block}</style>${svg}`);
  await page.screenshot({ path: `public/${name}.png` });
}
await browser.close();
