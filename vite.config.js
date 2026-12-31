// Vite config shared by every starter.
//
// In the template repo the game lives in starters/<engine>/ and scripts/dev.mjs
// or scripts/build.mjs set STARTER=<engine>. In a game repo (after
// `npm run new-game`) the game lives at the repo root and STARTER is unset.
//
// Every starter imports the CrazyGames layer as `import cg from '@cg'`, which
// always resolves to the one shared src/cg.js.

import { defineConfig } from 'vite';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const starter = process.env.STARTER;
const root = starter ? path.join(HERE, 'starters', starter) : HERE;

// `npm run build:web` (mode 'web') is the version for GitHub Pages: no CrazyGames SDK, no ads.
// __WEB__ switches the SDK off in src/cg.js; this plugin takes its script tag out of the page.
const FAVICON = "data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100'><text y='.9em' font-size='90'>🤥</text></svg>";
const DESCRIPTION = 'A year of trading against stick-figure liars. Trade fair, cheat, or catch the cheaters. Free in your browser.';
const webPage = {
  name: 'web-page',
  transformIndexHtml: {
    order: 'pre',
    handler(html) {
      const out = html.replace(/\s*<!-- CrazyGames SDK[\s\S]*?<\/script>/, '');
      if (/crazygames/i.test(out)) throw new Error('index.html still mentions CrazyGames');
      return out.replace('</title>', `</title>\n    <meta name="description" content="${DESCRIPTION}" />\n    <link rel="icon" href="${FAVICON}" />`);
    },
  },
};

export default defineConfig(({ mode }) => ({
  define: { __WEB__: JSON.stringify(mode === 'web') },
  plugins: mode === 'web' ? [webPage] : [],
  root,
  base: './', // relative URLs in the built index.html (CrazyGames requires relative paths)
  publicDir: 'public', // copied as-is: public/assets/x.png -> dist/assets/x.png
  resolve: {
    alias: [{ find: /^@cg$/, replacement: path.join(HERE, 'src/cg.js') }],
  },
  server: { host: '127.0.0.1', port: 8080 }, // 127.0.0.1 => SDK 'local' mode (demo ads)
  preview: { host: '127.0.0.1', port: 8080 },
  build: {
    outDir: path.join(HERE, 'dist'),
    emptyOutDir: true,
    assetsDir: 'bundle', // Vite's JS/CSS go to dist/bundle/, your files stay in dist/assets/
    chunkSizeWarningLimit: 2048, // Phaser alone is ~1.2 MB minified; that's expected
    sourcemap: false,
  },
}));
