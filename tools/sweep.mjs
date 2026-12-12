#!/usr/bin/env node
// sweep.mjs: random search over the tuning numbers, scored against the
// concept's balance targets (CONCEPT §17). Prints the best configs.
//
//   node tools/sweep.mjs --configs 150 --n 150 [--seed 7]
//
// It mutates BAL / LEVELS in memory only; copy a winner into src/core/data.js
// by hand, then confirm with tools/balance.mjs at full size.

import { BAL, LEVELS } from '../src/core/data.js';
import { runOne, summarize } from './balance.mjs';

const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, a, i, arr) => {
    if (a.startsWith('--')) acc.push([a.slice(2), arr[i + 1] && !arr[i + 1].startsWith('--') ? arr[i + 1] : true]);
    return acc;
  }, []),
);
const CONFIGS = Number(args.configs || 120);
const N = Number(args.n || 150);
let seed = Number(args.seed || 7);
const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
const pick = (a) => a[Math.floor(rnd() * a.length)];
const range = (a, b, step = 0.05) => Math.round((a + rnd() * (b - a)) / step) * step;

const SPACE = () => ({
  pdK: range(0.3, 1.6),
  pdR: range(0.3, 0.8),
  pdT: range(1.0, 1.6),
  pdS: range(0.9, 2.0),
  pdP: range(0.1, 0.5),
  pdExp: range(0.4, 1.0),
  townK: range(0, 0.8),
  dealK: range(1.5, 3.5, 0.25),
  dealBase: pick([8, 12, 16, 20]),
  l1fee: pick([[6, 2, 2], [8, 2, 2], [6, 3, 2], [8, 3, 2], [10, 2, 2], [6, 2, 3], [10, 3, 2]]),
  l3fee: pick([[6, 2, 4], [6, 2, 5], [5, 2, 4], [6, 1, 3], [8, 2, 5], [5, 1, 2], [4, 2, 4], [5, 2, 3], [6, 3, 5]]),
});

function apply(c) {
  for (const k of ['pdK', 'pdR', 'pdT', 'pdS', 'pdP', 'pdExp', 'townK', 'dealK', 'dealBase']) BAL[k] = c[k];
  LEVELS[1].fee = { start: c.l1fee[0], step: c.l1fee[1], every: c.l1fee[2] };
  LEVELS[3].fee = { start: c.l3fee[0], step: c.l3fee[1], every: c.l3fee[2] };
  LEVELS[4].fee = LEVELS[3].fee;
}

function evaluate(n) {
  const run = (level, bot) => {
    const runs = [];
    for (let i = 0; i < n; i++) runs.push(runOne(level, 5000 + i, bot));
    return summarize(level, runs);
  };
  const L1 = { smart: run(1, 'smart'), cheat: run(1, 'cheat'), fair: run(1, 'fair') };
  const L3 = {
    smart: run(3, 'smart'), smartNoWeather: run(3, 'smartNoWeather'), fairWeather: run(3, 'fairWeather'),
    cheat: run(3, 'cheat'), careless: run(3, 'careless'), market: run(3, 'market'),
  };
  const pen = [];
  const band = (name, v, lo, hi, w = 1) => {
    const d = v < lo ? lo - v : v > hi ? v - hi : 0;
    if (d) pen.push([name, +(w * d).toFixed(3)]);
  };
  band('L1 smart win', L1.smart.win, 0.5, 0.65, 3);
  band('L1 cheat win', L1.cheat.win, 0, Math.min(0.25, L1.smart.win - 0.2), 2);
  band('L1 first bust 6-9', L1.smart.firstBustIn6to9, 0.45, 1, 2);
  band('L1 any bust', L1.smart.anyBust, 0.85, 1, 1);
  band('L3 smart win', L3.smart.win, 0.35, 0.5, 3);
  band('L3 smart bust', L3.smart.bust, 0, 0.3, 1);
  band('L3 cheat win', L3.cheat.win, 0, 0.15, 2);
  band('L3 careless bust', L3.careless.bust, 0.8, 1, 1);
  band('L3 noWeather bust', L3.smartNoWeather.bust, 0, 0.5, 1);
  band('L3 market win', L3.market.win, 0, L3.smart.win - 0.15, 1);
  L3.smart.bustsPerSeason.forEach((x, i) => band(`L3 busts S${i + 1}`, x, 1, 3, 0.5));
  band('L3 survivors', L3.smart.survivors, 2, 4, 0.5);
  band('L3 early win', L3.smart.earlyWin, 0.02, 0.15, 1);
  const surv = Object.values(L3.smart.types).map((t) => t.survive);
  band('L3 min type survival', Math.min(...surv), 0.08, 1, 1);
  const topMax = Math.max(...Object.values(L3.smart.types).map((t) => t.topShare));
  band('L3 top type share', topMax, 0, 0.4, 2);
  const ws = L3.smart.worth - L3.smartNoWeather.worth;
  const rs = L3.smart.worth - L3.fairWeather.worth;
  band('L3 swing ratio', Math.log(Math.max(1, ws) / Math.max(1, rs)), -0.5, 0.5, 1);
  const score = pen.reduce((s, [, v]) => s + v, 0);
  return { score, pen, L1, L3, topMax, ws, rs };
}

const results = [];
for (let i = 0; i < CONFIGS; i++) {
  const c = SPACE();
  apply(c);
  const e = evaluate(N);
  results.push({ c, ...e });
  process.stderr.write(`${i + 1}/${CONFIGS} score ${e.score.toFixed(2)}\n`);
}
results.sort((a, b) => a.score - b.score);
for (const r of results.slice(0, 6)) {
  console.log('\nscore', r.score.toFixed(3), JSON.stringify(r.c));
  console.log('  penalties', JSON.stringify(r.pen));
  console.log(
    `  L1 smart ${r.L1.smart.win.toFixed(2)} cheat ${r.L1.cheat.win.toFixed(2)} fair ${r.L1.fair.win.toFixed(2)} first6-9 ${r.L1.smart.firstBustIn6to9.toFixed(2)} | ` +
      `L3 smart ${r.L3.smart.win.toFixed(2)}/${r.L3.smart.bust.toFixed(2)} noW ${r.L3.smartNoWeather.win.toFixed(2)}/${r.L3.smartNoWeather.bust.toFixed(2)} ` +
      `cheat ${r.L3.cheat.win.toFixed(2)} careless bust ${r.L3.careless.bust.toFixed(2)} market ${r.L3.market.win.toFixed(2)} ` +
      `seasons ${r.L3.smart.bustsPerSeason.map((x) => x.toFixed(1)).join('/')} surv ${r.L3.smart.survivors.toFixed(1)} top ${r.topMax.toFixed(2)} swings ${Math.round(r.ws)}/${Math.round(r.rs)}`,
  );
}
