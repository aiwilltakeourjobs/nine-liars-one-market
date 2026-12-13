// covers.mjs <outDir> [concepts]: render every concept at the three CrazyGames sizes.
// Needs a static server on the repo root: python3 -m http.server 8731 --directory <repo>
import { launch, sleep } from './cdp.mjs';
import { writeFileSync, mkdirSync } from 'node:fs';
const out = process.argv[2] || 'covers';
const concepts = (process.argv[3] || 'A,B,C').split(',');
const SIZES = [['landscape', 1920, 1080], ['portrait', 800, 1200], ['square', 800, 800]];
mkdirSync(out, { recursive: true });
const b = await launch();
try {
  for (const c of concepts) for (const [name, w, h] of SIZES) {
    const p = await b.page(w, h);
    const logs = [];
    b.listeners.add((m) => { if (m.sessionId === p.sessionId && (m.method === 'Runtime.exceptionThrown' || m.method === 'Runtime.consoleAPICalled')) logs.push(JSON.stringify(m.params).slice(0, 400)); });
    await p.goto(`http://127.0.0.1:8731/tools/promo/cover.html?c=${c}&w=${w}&h=${h}`);
    for (let i = 0; i < 50 && !(await p.eval('!!window.coverReady')); i++) await sleep(100);
    if (logs.length) console.log(c, name, logs.join('\n'));
    await sleep(200);
    const file = `${out}/cover-${c}-${name}.png`;
    writeFileSync(file, await p.shot());
    console.log(file);
  }
} finally { b.close(); }
