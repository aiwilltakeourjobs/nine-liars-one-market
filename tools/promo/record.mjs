// record.mjs: capture the preview-video clips from the real game with Chrome's screencast.
// node record.mjs <statesDir> <outDir> <cssW> <cssH> <dsf>
// Each clip is a folder of JPEG frames plus their timestamps; cut.mjs turns them into the video.
import { launch, sleep } from './cdp.mjs';
import { loadSave, click } from './drive.mjs';
import { writeFileSync, mkdirSync, rmSync } from 'node:fs';
const [states, out, cw, ch, dsf] = process.argv.slice(2);
const W = +cw, H = +ch, S = +dsf;

function recorder(b, p) {
  let dir = null, frames = [], t0 = 0;
  b.listeners.add((m) => {
    if (m.method !== 'Page.screencastFrame' || m.sessionId !== p.sessionId) return;
    p.s('Page.screencastFrameAck', { sessionId: m.params.sessionId }).catch(() => {});
    if (!dir) return;
    const n = frames.length;
    const file = `${dir}/f${String(n).padStart(5, '0')}.jpg`;
    writeFileSync(file, Buffer.from(m.params.data, 'base64'));
    frames.push({ file, t: m.params.metadata.timestamp });
  });
  return {
    async start(name) {
      dir = `${out}/${name}`;
      rmSync(dir, { recursive: true, force: true });
      mkdirSync(dir, { recursive: true });
      frames = [];
      t0 = Date.now() / 1000;
      await p.s('Page.startScreencast', { format: 'jpeg', quality: 92, maxWidth: Math.round(W * S), maxHeight: Math.round(H * S), everyNthFrame: 1 });
    },
    async stop() {
      const tEnd = Date.now() / 1000;
      await p.s('Page.stopScreencast');
      writeFileSync(`${dir}/frames.json`, JSON.stringify({ t0, tEnd, frames }));
      console.log(dir, frames.length, 'frames', (tEnd - t0).toFixed(2) + 's');
      dir = null;
    },
  };
}

// Smoothly bring an element into view, then tap it.
async function tap(p, sel, pause = 450) {
  await p.eval(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (e) e.scrollIntoView({ block: 'center', behavior: 'smooth' }); return 1; })()`);
  await sleep(pause);
  const r = await click(p, sel);
  if (r !== 'ok') throw new Error(r);
}
const offScreen = (p, js) => p.eval(`(() => { ${js}; document.querySelector('[data-act=tab][data-tab=today]')?.click(); return 1; })()`);

const b = await launch();
try {
  const p = await b.page(W, H);
  await p.s('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: S, mobile: false });
  const rec = recorder(b, p);

  // 1. Morning: the lane comes to your stall; you count the shifty one's goods and catch the trick.
  await loadSave(p, `${states}/catch.json`);
  await sleep(2600); // dawn banner fades
  const shifty = JSON.parse((await import('node:fs')).readFileSync(`${states}/catch.info.json`, 'utf8')).offer;
  await rec.start('1-catch');
  await sleep(300);
  await p.eval('nlom.next(); 1');
  await sleep(2700);
  await tap(p, `[data-act=inspect][data-id="${shifty}"]`, 650);
  await sleep(1800);
  await rec.stop();
  // 2. The honest deals and the night: coins come in.
  const rest = await p.eval(`nlom.st.offers.filter(o => !o.answer && !o.later).map(o => o.id)`);
  await p.eval(`document.getElementById('page').scrollTo({ top: 0 }); 1`);
  await rec.start('2-night');
  for (const id of rest) { await tap(p, `[data-act=answer][data-id="${id}"][data-how=fair]`, 350); await sleep(450); }
  await tap(p, '[data-act=next]', 200);
  await sleep(3000);
  await rec.stop();
  console.log('catch night', await p.eval(`JSON.stringify({ worth: nlom.E.netWorth(nlom.st, nlom.E.player(nlom.st)), ledger: nlom.st.ledger.map(e => e.kind) })`));

  // 3. Your own cheat gets caught, and your name drops.
  await loadSave(p, `${states}/caught.json`);
  await sleep(2600);
  await p.eval('nlom.next(); 1');
  await sleep(3200);
  const plan = JSON.parse(await p.eval(`JSON.stringify(window.__plan || null)`) || 'null');
  void plan;
  const caughtInfo = JSON.parse(await (await import('node:fs')).promises.readFile(`${states}/caught.info.json`, 'utf8'));
  await rec.start('3-caught');
  await tap(p, `[data-act=cheat-open][data-id="${caughtInfo.offer}"]`, 400);
  await sleep(700);
  await tap(p, `[data-act=answer][data-id="${caughtInfo.offer}"][data-how=cheat][data-method=${caughtInfo.method}]`, 400);
  await sleep(500);
  const rest3 = await p.eval(`nlom.st.offers.filter(o => !o.answer && !o.later).map(o => o.id)`);
  for (const id of rest3) await offScreen(p, `nlom.E.answer(nlom.st, ${id}, 'fair') || nlom.E.answer(nlom.st, ${id}, 'no')`);
  await tap(p, '[data-act=next]', 200);
  await sleep(5200);
  await rec.stop();
  console.log('caught night', await p.eval(`JSON.stringify(nlom.st.ledger.map(e => e.kind + (e.caught ? '!' : '')))`));

  // 4. The last night: you win, the lane cheers.
  await loadSave(p, `${states}/final.json`);
  await sleep(2600);
  await p.eval('nlom.next(); 1');
  await sleep(3000);
  const rest4 = await p.eval(`nlom.st.offers.filter(o => !o.answer && !o.later).map(o => o.id)`);
  for (const id of rest4) await offScreen(p, `nlom.E.answer(nlom.st, ${id}, 'fair') || nlom.E.answer(nlom.st, ${id}, 'no')`);
  await p.eval('nlom.next(); 1'); // close for the night
  await sleep(2600);
  console.log('final night', await p.eval(`JSON.stringify({ phase: nlom.st.phase, result: nlom.st.result })`));
  await rec.start('4-win');
  await sleep(300);
  await tap(p, '[data-act=next]', 100);
  await sleep(4200);
  await rec.stop();
  writeFileSync(`${out}/last.png`, await p.shot());
} finally { b.close(); }
