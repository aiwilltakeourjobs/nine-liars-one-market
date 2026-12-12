#!/usr/bin/env node
// tune.mjs: try tuning overrides without editing data.js.
//   node tools/tune.mjs '{"BAL":{"caughtPay":0.4},"TYPES":{"shark":{"gen":1.25}},"LEVELS":{"1":{"genBonus":0}}}' 1,3 400 smart,market
import { BAL, TYPES, LEVELS } from '../src/core/data.js';
import { runOne, summarize } from './balance.mjs';

const [json = '{}', lv = '1,2,3', n = '400', bots = 'smart,smartHonest,smartNoInspect,greedy,market,fair,cheat,careless'] = process.argv.slice(2);
const o = JSON.parse(json);
Object.assign(BAL, o.BAL || {});
for (const [k, v] of Object.entries(o.TYPES || {})) Object.assign(TYPES[k], v);
for (const [k, v] of Object.entries(o.LEVELS || {})) Object.assign(LEVELS[k], v);
const pct = (x) => (100 * x).toFixed(0).padStart(3) + '%';
for (const level of lv.split(',').map(Number)) {
  const line = [];
  for (const b of bots.split(',')) {
    const runs = [];
    for (let i = 0; i < Number(n); i++) runs.push(runOne(level, 1000 + i, b));
    const s = summarize(level, runs);
    line.push(`${b} ${pct(s.win)} t2${pct(s.top2)} b${pct(s.bust)} w${Math.round(s.worth)} d${pct(s.dealShare)}${b === 'smart' ? ` early${pct(s.earlyWin)} bps ${s.bustsPerSeason.map((x) => x.toFixed(1)).join('/')} first${s.firstBustMedian}` : ''}`);
  }
  console.log(`L${level}: ` + line.join(' | '));
}
