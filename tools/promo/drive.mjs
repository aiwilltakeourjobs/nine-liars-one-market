// drive.mjs: shared helpers to load a save into the game and act like a player.
import { readFileSync } from 'node:fs';
export const GAME = 'http://127.0.0.1:8731/dist/index.html?muteAudio=true';
export async function loadSave(p, file) {
  const save = readFileSync(file, 'utf8');
  // Run without the CrazyGames SDK (saves then live in localStorage, and no SDK overlay can appear).
  await p.s('Network.enable');
  await p.s('Network.setBlockedURLs', { urls: ['*sdk.crazygames.com*'] });
  const prog = JSON.stringify({ v: 1, level: 5, unlocked: 5, wins: { 1: 1, 2: 1 }, best: { 1: 1, 2: 1 }, hints: { dawn: 1, offer: 1, night: 1, market: 1 }, sound: false });
  await p.goto(GAME);
  await p.eval(`localStorage.clear(); localStorage.setItem('nine-liars-one-market:save', ${JSON.stringify(save)}); localStorage.setItem('nine-liars-one-market:progress', ${JSON.stringify(prog)}); 1`);
  await p.goto(GAME);
  await new Promise((r) => setTimeout(r, 1200));
  await p.eval(`document.querySelector('[data-act=continue]').click(); 1`);
}
/** Click a [data-act] element (by selector) through the page, like a tap. */
export const click = (p, sel) => p.eval(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return 'missing ' + ${JSON.stringify(sel)}; e.scrollIntoView({block:'nearest'}); e.click(); return 'ok'; })()`);
