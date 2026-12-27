import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { defineConfig } from 'vitest/config';
import type { Plugin } from 'vite';

// Must match the repo name exactly, for GitHub Pages.
const BASE = '/untitledspacerunner/';

/** Lists every built file in the offline worker, with a version from their contents. */
function offline(): Plugin {
  return {
    name: 'offline',
    apply: 'build',
    enforce: 'post',
    generateBundle(_, bundle) {
      const hash = createHash('sha256');
      const names = Object.values(bundle).map((f) => {
        hash.update(f.type === 'chunk' ? f.code : f.source);
        return f.fileName;
      });
      const files = readdirSync('public').sort();
      for (const f of files) hash.update(readFileSync(`public/${f}`));
      // Pages are saved under the address people open.
      const list = ['./', ...names.map((n) => n.replace(/index\.html$/, '')).filter(Boolean), ...files];
      const template = readFileSync('src/platform/sw.template.js', 'utf8');
      const source = template
        .replace('__VERSION__', hash.digest('hex').slice(0, 12))
        .replace('__FILES__', JSON.stringify(list));
      this.emitFile({ type: 'asset', fileName: 'sw.js', source });
    },
  };
}

export default defineConfig({
  base: BASE,
  define: { __BUILD__: JSON.stringify((process.env.GITHUB_SHA ?? 'local').slice(0, 7)) },
  build: { rollupOptions: { input: ['index.html', 'roam/index.html', 'demos/index.html', 'harbour/index.html'] }, target: 'es2022', chunkSizeWarningLimit: 1500 },
  plugins: [offline()],
  test: { include: ['tests/**/*.test.ts'] },
});
