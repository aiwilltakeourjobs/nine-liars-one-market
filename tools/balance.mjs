#!/usr/bin/env node
// balance.mjs: headless balance simulator. Plays thousands of years with
// simple player strategies and prints the numbers BALANCE.md tracks.
//
//   node tools/balance.mjs                     levels 1, 2, 3, 5, 10, 2000 runs each
//   node tools/balance.mjs --level 3 --n 5000
//   node tools/balance.mjs --bots smart,cheat --level 1
//   node tools/balance.mjs --json > out.json
//
// Every bot plays the same seeds, so differences between bots are paired.

import { newGame, startWeek, openDay, endDay, playerBust, player, priceOf, rulesOf, riskBand, COINS } from '../src/core/engine.js';
import { pathToFileURL } from 'node:url';
import { TYPES } from '../src/core/data.js';
import { BOTS } from './sim/bots.mjs';

const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, a, i, arr) => {
    if (a.startsWith('--')) acc.push([a.slice(2), arr[i + 1] && !arr[i + 1].startsWith('--') ? arr[i + 1] : true]);
    return acc;
  }, []),
);

const N = Number(args.n || 2000);
const LEVELS = args.level ? String(args.level).split(',').map(Number) : [1, 2, 3, 5, 10];
const BOT_NAMES = args.bots
  ? String(args.bots).split(',')
  : ['smart', 'smartShop', 'smartHonest', 'smartNoInspect', 'smartNoMarket', 'smartMeek', 'greedy', 'onlyLight', 'onlyWater', 'onlySwap', 'onlyIou', 'waterWarm', 'market', 'fair', 'cheat', 'careless', 'coin'];

/** Play one run. Returns a record of what happened. */
export function runOne(level, seed, botName) {
  const st = newGame({ level, seed });
  const bot = BOTS[botName];
  const rules = rulesOf(st);
  const dealByType = {}; // net coins you made from deals with each hidden type
  const busts = []; // week of each rival bankruptcy
  const cal = []; // { method, risk, caught } for every cheat whose outcome is known
  const seenIds = new Set();
  const collect = () => {
    for (const t of st.traders) {
      for (const h of t.history) {
        if (h.you !== 'cheat' || h.pending || h.risk == null || seenIds.has(h.id)) continue;
        seenIds.add(h.id);
        cal.push({ method: h.method || 'light', risk: h.risk, caught: !!h.caught });
      }
    }
  };
  const mark = Math.floor((rules.weeks * 2) / 3);
  let lead = null; // at 2/3 of the level: { id, margin } of whoever is richest
  const topOf = () => {
    const al = st.traders.filter((t) => !t.bankrupt).sort((a, b) => b.worth - a.worth);
    return al.length ? { id: al[0].id, margin: al[1] ? al[0].worth / Math.max(1, al[1].worth) : 9 } : null;
  };
  while (!st.result) {
    startWeek(st);
    if (st.result) break;
    openDay(st);
    bot(st);
    endDay(st);
    for (const e of st.ledger) {
      if (e.kind === 'deal') {
        const t = st.traders[e.rival];
        const got = e.got * (e.give.good === COINS ? 1 : priceOf(st, e.give.good));
        const paid = e.sent * (e.want.good === COINS ? 1 : priceOf(st, e.want.good));
        dealByType[t.type] = (dealByType[t.type] || 0) + got - paid;
      }
      if (e.kind === 'bust') busts.push(st.week);
    }
    if (st.pendingBust) playerBust(st);
    else if (bot.night && !st.result) bot.night(st);
    collect();
    if (st.week === mark && !st.result) lead = topOf();
  }
  const fin = topOf();
  const p = player(st);
  const rivalsAlive = st.traders.filter((t) => !t.isPlayer && !t.bankrupt);
  const topRival = [...rivalsAlive].sort((a, b) => b.worth - a.worth)[0] || null;
  const gross = (p.bankrupt ? 0 : p.worth) - st.stats.startWorth + st.stats.feesPaid;
  return {
    top2: !p.bankrupt && st.result.place <= 2,
    dealGain: st.stats.dealGain,
    gross,
    cal,
    heat: st.heat,
    win: st.result.win,
    bust: p.bankrupt,
    bustWeek: p.bankrupt ? p.outWeek : 0,
    place: st.result.place,
    worth: p.bankrupt ? 0 : p.worth,
    weeks: rules.weeks,
    endWeek: st.result.week,
    busts,
    survivors: rivalsAlive.length,
    types: st.traders.filter((t) => !t.isPlayer).map((t) => ({ type: t.type, alive: !t.bankrupt })),
    topRivalType: topRival ? topRival.type : null,
    rivalWorth: rivalsAlive.length ? Math.max(...rivalsAlive.map((t) => t.worth)) : 0,
    dealByType,
    stats: st.stats,
    lead, // null when the level ended before 2/3
    leadHeld: lead && fin ? lead.id === fin.id : null,
    youLed: lead ? lead.id === 0 : null,
  };
}

const pct = (x) => (100 * x).toFixed(0) + '%';
const mean = (a) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : 0);
const median = (a) => {
  if (!a.length) return 0;
  const s = [...a].sort((x, y) => x - y);
  return s[Math.floor(s.length / 2)];
};

export function summarize(level, runs) {
  const weeks = runs[0].weeks;
  const out = {
    level,
    n: runs.length,
    win: mean(runs.map((r) => +r.win)),
    bust: mean(runs.map((r) => +r.bust)),
    worth: mean(runs.map((r) => r.worth)),
    place: mean(runs.map((r) => r.place)),
    medianBustWeek: median(runs.filter((r) => r.bust).map((r) => r.bustWeek)),
    survivors: mean(runs.filter((r) => !r.bust && r.endWeek >= weeks).map((r) => r.survivors)),
    earlyWin: mean(runs.map((r) => +(r.win && r.endWeek < weeks))),
    topRivalWorth: mean(runs.filter((r) => r.endWeek >= weeks).map((r) => r.rivalWorth)),
  };
  // Rival bankruptcies per 13-week season (only runs where you lasted the whole time).
  const full = runs.filter((r) => !r.bust);
  out.bustsPerSeason = [0, 1, 2, 3].slice(0, Math.ceil(weeks / 13)).map((s) => mean(full.map((r) => r.busts.filter((w) => w > s * 13 && w <= (s + 1) * 13).length)));
  const firsts = full.map((r) => r.busts[0]).filter(Boolean);
  out.firstBustMedian = median(firsts);
  out.firstBustIn6to9 = mean(full.map((r) => +(r.busts[0] >= 6 && r.busts[0] <= 9)));
  out.anyBust = mean(full.map((r) => +(r.busts.length > 0)));
  // Deal profit by hidden type.
  const byType = {};
  for (const r of runs) for (const [t, v] of Object.entries(r.dealByType)) (byType[t] ||= []).push(v);
  out.dealByType = Object.fromEntries(Object.entries(byType).map(([t, v]) => [t, Math.round((mean(v) * v.length) / runs.length)]));
  // Rival type survival and top-rival share.
  const tc = {};
  for (const r of runs) {
    for (const x of r.types) {
      tc[x.type] ||= { n: 0, alive: 0, top: 0 };
      tc[x.type].n++;
      tc[x.type].alive += +x.alive;
    }
    if (r.topRivalType && r.endWeek >= weeks) tc[r.topRivalType].top++;
  }
  const finished = runs.filter((r) => r.endWeek >= weeks && r.topRivalType).length;
  out.types = Object.fromEntries(Object.entries(tc).map(([t, c]) => [t, { survive: c.alive / c.n, topShare: c.top / Math.max(1, finished), seen: c.n }]));
  out.cheatsCaught = mean(runs.map((r) => (r.stats.cheats ? r.stats.caught / r.stats.cheats : 0)));
  out.top2 = mean(runs.map((r) => +r.top2));
  // Where the money came from (runs you survived): deals vs everything else, before fees.
  const surv = runs.filter((r) => !r.bust);
  const dg = surv.reduce((a, r) => a + r.dealGain, 0);
  const gr = surv.reduce((a, r) => a + r.gross, 0);
  out.dealShare = gr > 0 ? dg / gr : 0;
  out.dealGain = surv.length ? dg / surv.length : 0;
  out.gross = surv.length ? gr / surv.length : 0;
  out.cheatRate = mean(runs.map((r) => (r.stats.cheats + r.stats.fair ? r.stats.cheats / (r.stats.cheats + r.stats.fair) : 0)));
  out.inspected = mean(runs.map((r) => r.stats.inspected));
  out.exposed = mean(runs.map((r) => r.stats.exposed));
  // Risk shown vs what happened, by method and band.
  const calOut = {};
  for (const r of runs) {
    for (const c of r.cal) {
      const k = `${c.method}:${riskBand(c.risk)}`;
      (calOut[k] ||= { n: 0, caught: 0, shown: 0 });
      calOut[k].n++;
      calOut[k].caught += +c.caught;
      calOut[k].shown += c.risk;
    }
  }
  out.cal = Object.fromEntries(Object.entries(calOut).map(([k, v]) => [k, { n: v.n, caught: v.caught / v.n, shown: v.shown / v.n }]));
  // Each method: uses per year, how often caught, coins it made over dealing fair (after fines).
  const ms = {};
  for (const r of runs) {
    for (const [m, v] of Object.entries(r.stats.m)) {
      (ms[m] ||= { n: 0, caught: 0, extra: 0 });
      ms[m].n += v.n;
      ms[m].caught += v.caught;
      ms[m].extra += v.extra;
    }
  }
  out.methods = Object.fromEntries(Object.entries(ms).map(([m, v]) => [m, { perYear: v.n / runs.length, caught: v.n ? v.caught / v.n : 0, perUse: v.n ? v.extra / v.n : 0, perYearCoins: v.extra / runs.length }]));
  out.heat = mean(runs.map((r) => r.heat));
  // The 2/3 mark: whoever leads then, how often do they finish on top? (long levels only)
  const led = runs.filter((r) => r.lead);
  out.leadN = led.length;
  out.leaderLoses = led.length ? mean(led.map((r) => +!r.leadHeld)) : null;
  const big = led.filter((r) => r.lead.margin >= 1.3);
  out.bigLeaderLoses = big.length ? mean(big.map((r) => +!r.leadHeld)) : null;
  out.bigLeadShare = led.length ? big.length / led.length : 0;
  const you = led.filter((r) => r.youLed);
  out.youLedLose = you.length ? mean(you.map((r) => +!r.win)) : null;
  out.youLedShare = led.length ? you.length / led.length : 0;
  // What share of cheats each method takes.
  const tot = Object.values(ms).reduce((a, v) => a + v.n, 0);
  out.methodShare = Object.fromEntries(Object.entries(ms).map(([m, v]) => [m, tot ? v.n / tot : 0]));
  out.confronts = mean(runs.map((r) => r.stats.confronts));
  out.refunds = mean(runs.map((r) => r.stats.refunds));
  return out;
}

function printLevel(level, byBot) {
  const first = Object.values(byBot)[0];
  console.log(`\n=== Level ${level} (${first.n} runs per bot, ${first.level}) ===`);
  console.log('bot             win  top2   bust  medBustWk  meanWorth  place  earlyWin  dealShare  cheat%  caught%  insp  heat');
  for (const [b, s] of Object.entries(byBot)) {
    console.log(
      `${b.padEnd(15)} ${pct(s.win).padStart(4)} ${pct(s.top2).padStart(5)}  ${pct(s.bust).padStart(5)}  ${String(s.medianBustWeek || '-').padStart(9)}  ${String(Math.round(s.worth)).padStart(9)}  ${s.place.toFixed(2).padStart(5)}  ${pct(s.earlyWin).padStart(8)}  ${pct(s.dealShare).padStart(9)}  ${pct(s.cheatRate).padStart(6)}  ${pct(s.cheatsCaught).padStart(7)}  ${s.inspected.toFixed(1).padStart(4)}  ${s.heat.toFixed(1).padStart(4)}`,
    );
  }
  console.log('cheat methods (uses per year / caught / coins over fair per use, after fines / coins per year):');
  for (const b of ['smart', 'greedy', 'cheat', 'onlyLight', 'onlyWater', 'onlySwap', 'onlyIou']) {
    if (!byBot[b]) continue;
    const parts = Object.entries(byBot[b].methods)
      .filter(([, v]) => v.perYear > 0.05)
      .map(([m, v]) => `${m} ${v.perYear.toFixed(1)}/${pct(v.caught)}/${v.perUse >= 0 ? '+' : ''}${v.perUse.toFixed(1)}/${Math.round(v.perYearCoins)}`);
    console.log(`  ${b.padEnd(10)} ${parts.join('   ') || '-'}`);
  }
  if (byBot.smart) console.log(`smart's cheats by method: ${Object.entries(byBot.smart.methodShare).map(([m, v]) => `${m} ${pct(v)}`).join(' · ')}`);
  for (const b of ['smart', 'smartHonest', 'fair']) {
    const s = byBot[b];
    if (!s || !s.leadN) continue;
    console.log(`lead at 2/3 (${b} runs, n=${s.leadN}): leader loses ${pct(s.leaderLoses)}; leading by 30%+ (${pct(s.bigLeadShare)} of runs) loses ${s.bigLeaderLoses == null ? '-' : pct(s.bigLeaderLoses)}; you led ${pct(s.youLedShare)} and still lost ${s.youLedLose == null ? '-' : pct(s.youLedLose)}`);
  }
  if (byBot.coin) {
    console.log('risk shown -> caught (coin bot, by method and band):');
    for (const m of ['light', 'water', 'swap', 'iou']) {
      const row = ['low', 'medium', 'high']
        .map((band) => byBot.coin.cal[`${m}:${band}`])
        .map((c, i) => (c ? `${['low', 'med', 'high'][i]} ${pct(c.shown)}->${pct(c.caught)} (n=${c.n})` : ''))
        .filter(Boolean);
      if (row.length) console.log(`  ${m.padEnd(6)} ${row.join('   ')}`);
    }
  }
  if (byBot.smart) console.log(`smart confronts ${byBot.smart.confronts.toFixed(1)} a year, ${byBot.smart.refunds.toFixed(1)} refunds`);
  const ref = byBot.smart || first;
  console.log(`richest rival at the end (smart runs): ${Math.round(ref.topRivalWorth)} coins`);
  console.log(`rival bankruptcies per season (smart runs): ${ref.bustsPerSeason.map((x) => x.toFixed(2)).join(' / ')}; survivors at the end: ${ref.survivors.toFixed(2)}`);
  console.log(`first rival bankruptcy: median week ${ref.firstBustMedian}, in weeks 6-9: ${pct(ref.firstBustIn6to9)}, any at all: ${pct(ref.anyBust)}`);
  console.log('rival types (smart runs): survive / top rival share');
  for (const [t, v] of Object.entries(ref.types).sort((a, b) => b[1].topShare - a[1].topShare)) {
    console.log(`  ${TYPES[t].name.padEnd(17)} ${pct(v.survive).padStart(4)} / ${pct(v.topShare).padStart(4)}`);
  }
  if (byBot.cheat && byBot.fair) {
    console.log('deal profit per year by type (coins): always-fair vs always-cheat');
    const types = new Set([...Object.keys(byBot.fair.dealByType), ...Object.keys(byBot.cheat.dealByType)]);
    for (const t of types) {
      console.log(`  ${TYPES[t].name.padEnd(17)} fair ${String(byBot.fair.dealByType[t] ?? 0).padStart(5)}   cheat ${String(byBot.cheat.dealByType[t] ?? 0).padStart(5)}`);
    }
  }
  if (byBot.smart) {
    console.log(`smart: gained ${Math.round(byBot.smart.gross)} before fees, ${Math.round(byBot.smart.dealGain)} of it from rival deals (${pct(byBot.smart.dealShare)})`);
  }
}

// ---------------------------------------------------------------------------

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const all = {};
  for (const level of LEVELS) {
    const byBot = {};
    for (const b of BOT_NAMES) {
      const runs = [];
      for (let i = 0; i < N; i++) runs.push(runOne(level, 1000 + i, b));
      byBot[b] = summarize(level, runs);
    }
    all[level] = byBot;
    if (!args.json) printLevel(level, byBot);
  }
  if (args.json) console.log(JSON.stringify(all, null, 1));
}
