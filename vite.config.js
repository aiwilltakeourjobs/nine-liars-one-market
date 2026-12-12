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

export default defineConfig({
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
});
