// contact.mjs <coversDir> <out.png> [names]: cover concepts side by side, each with its three sizes.
// names defaults to A,B,C (files cover-<name>-<size>.png); pass `final` for the chosen cover alone.
import { launch, sleep } from './cdp.mjs';
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
const [dir, out, namesArg] = process.argv.slice(2);
const names = (namesArg || 'A,B,C').split(',');
const label = (c) => (c === 'final' ? 'Final cover: C, Night market' : `Concept ${c}`);
const abs = resolve(dir);
const font = resolve('../../src/assets/fonts/GochiHand-Regular.ttf');
const col = (c) => `<div class="col"><h2>${label(c)}</h2>
  <img class="l" src="file://${abs}/cover-${c}-landscape.png">
  <div class="row"><img class="p" src="file://${abs}/cover-${c}-portrait.png"><img class="s" src="file://${abs}/cover-${c}-square.png"></div></div>`;
const html = `<!doctype html><meta charset="utf-8"><style>
@font-face{font-family:G;src:url('file://${font}')}
body{margin:0;background:#f3ead7;font-family:G;color:#23212b}
.wrap{display:flex;gap:40px;padding:30px 40px 40px}
.col{width:960px} h2{font-size:64px;margin:0 0 16px;font-weight:normal}
img{display:block;box-shadow:0 3px 10px rgba(0,0,0,.25)} .l{width:960px;height:540px}
.row{display:flex;gap:20px;margin-top:20px;align-items:flex-start} .p{height:600px;width:400px} .s{height:540px;width:540px}
</style><div class="wrap">${names.map(col).join('')}</div>`;
const htmlFile = resolve(dir, 'contact.html');
writeFileSync(htmlFile, html);
const b = await launch();
try {
  const p = await b.page(80 + names.length * 960 + (names.length - 1) * 40, 1320);
  await p.goto('file://' + htmlFile);
  await p.eval('document.fonts.ready.then(()=>1)');
  await sleep(500);
  writeFileSync(out, await p.shot());
} finally { b.close(); }
