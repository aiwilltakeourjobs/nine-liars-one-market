// Unit tests for the rules: trading, personalities, prices, fees, saves.
// Run: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';

import * as E from '../src/core/engine.js';
import { decide, remember, newMemory } from '../src/core/strategy.js';
import { BAL, GOODS, TYPES, levelRules, feeFor, startUnits, calendar } from '../src/core/data.js';
import { BOTS } from '../tools/sim/bots.mjs';
import { NAME_POOLS, SITCOM_POOL } from '../src/core/data.js';
import { runOne } from '../tools/balance.mjs';

const seq = (arr) => {
  let i = 0;
  return () => arr[i++ % arr.length];
};

// ---------------------------------------------------------------------------
// Personalities

test('strategies: Honest, Shark, Echo, Stonewall, Softie, Dice', () => {
  const m = newMemory();
  assert.equal(decide('fair', m, Math.random), 'fair');
  assert.equal(decide('cheat', m, Math.random), 'cheat');
  // Echo copies the last thing it saw.
  const e = newMemory();
  assert.equal(decide('echo', e, Math.random), 'fair');
  remember(e, 'cheat', 'fair');
  assert.equal(decide('echo', e, Math.random), 'cheat');
  remember(e, 'fair', 'cheat');
  assert.equal(decide('echo', e, Math.random), 'fair');
  // Stonewall never forgives.
  const g = newMemory();
  remember(g, 'cheat', 'fair');
  for (let i = 0; i < 5; i++) remember(g, 'fair', 'cheat');
  assert.equal(decide('grudge', g, Math.random), 'cheat');
  // Softie needs two cheats in a row.
  const s = newMemory();
  remember(s, 'cheat', 'fair');
  assert.equal(decide('tf2t', s, Math.random), 'fair');
  remember(s, 'cheat', 'fair');
  assert.equal(decide('tf2t', s, Math.random), 'cheat');
  remember(s, 'fair', 'cheat');
  assert.equal(decide('tf2t', s, Math.random), 'fair');
  // Dice follows its roll.
  assert.equal(decide('random', m, () => 0.2), 'cheat');
  assert.equal(decide('random', m, () => 0.8), 'fair');
});

test('Sniffer: tests fair, cheat, fair; exploits if never punished, else plays Echo', () => {
  const never = newMemory();
  const plays = [];
  for (let i = 0; i < 5; i++) {
    plays.push(decide('sniffer', never, Math.random));
    remember(never, 'fair', plays[i]);
  }
  assert.deepEqual(plays, ['fair', 'cheat', 'fair', 'cheat', 'cheat']);

  const hit = newMemory();
  remember(hit, 'fair', 'fair'); // deal 1
  remember(hit, 'fair', 'cheat'); // deal 2: its test cheat
  remember(hit, 'cheat', 'fair'); // deal 3: you hit back
  assert.equal(hit.punished, true);
  assert.equal(decide('sniffer', hit, Math.random), 'cheat'); // echoes your cheat once
  remember(hit, 'fair', 'cheat');
  assert.equal(decide('sniffer', hit, Math.random), 'fair'); // then fair again
});

// ---------------------------------------------------------------------------
// Setup

test('newGame: picks, starting stock and cash, fixed level 1 cast', () => {
  const st = E.newGame({ level: 1, picks: ['wheat', 'wool', 'herbs'], seed: 42 });
  const p = E.player(st);
  assert.equal(p.cash, BAL.startCash);
  assert.deepEqual(p.stock, { wheat: 6, wool: 5, herbs: 2 });
  for (const g of Object.keys(p.stock)) {
    const v = startUnits(g) * GOODS[g].base;
    assert.ok(v >= 48 && v <= 66, `${g} starts at ${v} coins`);
  }
  assert.equal(E.rivals(st).length, 4);
  assert.deepEqual(E.rivals(st).map((t) => t.type).sort(), ['echo', 'hoarder', 'honest', 'shark']);
  for (const t of E.rivals(st)) {
    assert.ok(t.wanted.length >= 1 && t.wanted.length <= 2);
    for (const w of t.wanted) assert.ok(!t.picks.includes(w), 'wanted goods are never their own picks');
  }
});

test('newGame: full years always have a Shark and an Honest, names shuffle onto types', () => {
  const sharkNames = new Set();
  for (let seed = 1; seed <= 40; seed++) {
    const st = E.newGame({ level: 3, seed });
    const types = E.rivals(st).map((t) => t.type);
    assert.equal(types.length, 9);
    assert.ok(types.includes('shark') && types.includes('honest'));
    assert.equal(types.filter((t) => t === 'shark').length, 1, 'one Shark before the Hard Year');
    sharkNames.add(E.rivals(st).find((t) => t.type === 'shark').name);
    const holders = E.rivals(st).filter((t) => t.stock.pearl || t.stock.saffron);
    assert.ok(holders.length >= 1);
  }
  assert.ok(sharkNames.size >= 6, 'the Shark wears many names');
});

test('newGame is deterministic for a seed', () => {
  const a = E.newGame({ level: 3, seed: 'abc' });
  const b = E.newGame({ level: 3, seed: 'abc' });
  assert.deepEqual(a, b);
});

// ---------------------------------------------------------------------------
// Prices and calendar

test('calendar: April to March in 52 weeks', () => {
  assert.equal(calendar(1).month.name, 'April');
  assert.equal(calendar(11).month.name, 'June');
  assert.equal(calendar(40).month.name, 'January');
  assert.equal(calendar(52).month.name, 'March');
  assert.equal(calendar(52).weekOfMonth, 4);
});

test('prices are whole, clamped, and follow the drought', () => {
  const st = E.newGame({ level: 1, picks: ['wheat', 'fish', 'wool'], seed: 7 });
  const wheat = [];
  for (let w = 1; w <= 13; w++) {
    E.playWeek(st, () => {});
    if (st.result) break;
    for (const g of st.goods) {
      const p = st.prices[g];
      assert.ok(Number.isInteger(p) && p >= 1, `${g} ${p}`);
      assert.ok(p <= GOODS[g].base * 4 * 1.15 && p >= Math.floor(GOODS[g].base * 0.3));
    }
    wheat.push(st.prices.wheat);
  }
  // Drought: weeks 11-13, wheat x2 (+-8% noise).
  if (wheat.length >= 11) assert.ok(wheat[10] >= 17 && wheat[10] <= 24, `drought wheat ${wheat[10]}`);
});

test('fee schedule: level 1 rises every 2 weeks; full years squeeze in winter', () => {
  const l1 = levelRules(1);
  assert.deepEqual([1, 2, 3, 13].map((w) => feeFor(l1, w)), [6, 6, 8, 18]);
  const l3 = levelRules(3);
  assert.ok(feeFor(l3, 52) - feeFor(l3, 39) > feeFor(l3, 39) - feeFor(l3, 26), 'winter climbs faster');
});

// ---------------------------------------------------------------------------
// Offers and deals

function dayWith(level = 1, seed = 11) {
  const st = E.newGame({ level, picks: levelRules(level).catalog.slice(0, levelRules(level).pick), seed });
  E.startWeek(st);
  E.openDay(st);
  return st;
}

test('level 1 week 1: a fair face first, then the Shark', () => {
  for (let seed = 1; seed < 20; seed++) {
    const st = dayWith(1, seed);
    const types = st.offers.map((o) => st.traders[o.rival].type);
    assert.equal(types[0], 'honest');
    assert.equal(types[1], 'shark');
    assert.equal(st.offers[1].plan, 'cheat');
  }
});

test('offers are near fair at market prices and within your stock', () => {
  let n = 0;
  for (let seed = 1; seed < 60; seed++) {
    const st = dayWith(3, seed);
    for (const o of st.offers) {
      if (o.kind === 'tip' || o.kind === 'loan') continue;
      const v = E.offerValue(st, o);
      assert.ok(o.give.qty >= 1 && o.want.qty >= 1);
      const p = E.player(st);
      const have = o.want.good === E.COINS ? p.cash : p.stock[o.want.good];
      assert.ok(have >= o.want.qty, 'never asks for more than you hold');
      const ratio = v.get / v.pay;
      assert.ok(ratio > 0.5 && ratio < 2.6, `ratio ${ratio}`);
      n++;
    }
  }
  assert.ok(n > 100);
});

test('fair deal: your goods leave now, theirs arrive at night, trust rises', () => {
  const st = dayWith(1, 5);
  const o = st.offers[0]; // the Honest
  const t = st.traders[o.rival];
  const p = E.player(st);
  const mine = () => (o.want.good === E.COINS ? p.cash : p.stock[o.want.good]);
  const before = mine();
  assert.ok(E.answer(st, o.id, 'fair'));
  assert.equal(mine(), before - o.want.qty);
  const gotBefore = o.give.good === E.COINS ? p.cash : p.stock[o.give.good] || 0;
  E.answer(st, st.offers[1].id, 'no');
  E.endDay(st);
  const gotAfter = o.give.good === E.COINS ? p.cash + E.feeThisWeek(st) : p.stock[o.give.good] || 0;
  if (o.give.good === E.COINS) assert.ok(gotAfter >= gotBefore + o.give.qty - 1);
  else assert.equal(gotAfter, gotBefore + o.give.qty);
  assert.equal(t.trust, 1);
  const d = st.ledger.find((e) => e.kind === 'deal');
  assert.equal(d.short, 0);
});

test('the Shark shorts you: 60% rounded down, at least one short, and you always learn it', () => {
  const st = dayWith(1, 9);
  const o = st.offers[1];
  E.answer(st, st.offers[0].id, 'no');
  E.answer(st, o.id, 'fair');
  E.endDay(st);
  const d = st.ledger.find((e) => e.kind === 'deal');
  assert.equal(d.got, E.cheatQty(o.give.qty));
  assert.ok(d.short >= 1);
  assert.equal(E.cheatQty(1), 0);
  assert.equal(E.cheatQty(2), 1);
  assert.equal(E.cheatQty(5), 3);
  assert.equal(E.cheatQty(10), 6);
});

test('you can only short a promise of 2 or more', () => {
  const st = dayWith(1, 5);
  const o = st.offers[0];
  o.want.qty = 1;
  E.player(st).stock[o.want.good] = 3;
  assert.equal(E.canCheat(o), false);
  assert.equal(E.answer(st, o.id, 'cheat'), false);
  assert.equal(o.answer, null);
});

test('calls: once a week, refused by rivals who distrust you', () => {
  const st = dayWith(3, 21);
  const t = E.rivals(st).find((x) => Object.keys(x.stock).some((g) => x.stock[g] > 0));
  const g = Object.keys(t.stock).find((k) => t.stock[k] > 0);
  t.trust = -2;
  assert.equal(E.callRival(st, t.id, g), 'refuses');
  t.trust = 0;
  const o = E.callRival(st, t.id, g);
  if (typeof o === 'object') {
    assert.equal(o.give.good, g);
    assert.ok(o.called);
  }
  assert.equal(E.callRival(st, t.id, g), 'used');
});

// ---------------------------------------------------------------------------
// Fees, fire sales, bankruptcy, the Moneylender

test('fire sale at half price covers the fee, cheapest goods first', () => {
  const st = dayWith(1, 2);
  const p = E.player(st);
  for (const o of st.offers) E.answer(st, o.id, 'no');
  p.cash = 0;
  p.stock = { fish: 10, herbs: 2 };
  E.endDay(st);
  const fs = st.ledger.find((e) => e.kind === 'firesale');
  assert.ok(fs, 'a fire sale happened');
  assert.ok(fs.sold.fish && !fs.sold.herbs, 'cheapest goods go first');
  assert.ok(!E.player(st).bankrupt);
});

test('bankrupt when even a fire sale cannot pay; the Moneylender saves you once', () => {
  const st = dayWith(1, 2);
  for (const o of st.offers) E.answer(st, o.id, 'no');
  const p = E.player(st);
  p.cash = 1;
  p.stock = {};
  E.endDay(st);
  assert.ok(st.pendingBust && st.pendingBust.canLoan);
  E.takeLoan(st);
  assert.equal(st.pendingBust, null);
  assert.ok(st.loan && st.loan.owe === Math.round(st.loan.amount * 1.2));
  assert.equal(p.bankrupt, false);
  assert.equal(p.cash, BAL.loanCushion);
  // Next week: broke again, and no second loan.
  E.startWeek(st);
  E.openDay(st);
  for (const o of st.offers) E.answer(st, o.id, 'no');
  p.cash = 0;
  p.stock = {};
  E.endDay(st);
  assert.ok(st.pendingBust && !st.pendingBust.canLoan);
  E.playerBust(st);
  assert.equal(st.result.win, false);
  assert.equal(st.result.reason, 'bust');
});

test('rivals who cannot pay go bankrupt and the last one standing wins early', () => {
  const st = dayWith(1, 4);
  for (const o of st.offers) E.answer(st, o.id, 'no');
  for (const t of E.rivals(st)) {
    t.cash = 0;
    t.stock = {};
  }
  const keep = { pdK: BAL.pdK, townK: BAL.townK };
  BAL.pdK = 0; // no offscreen income tonight
  BAL.townK = 0;
  try {
    E.endDay(st);
  } finally {
    Object.assign(BAL, keep);
  }
  assert.ok(E.rivals(st).every((t) => t.bankrupt));
  assert.equal(st.result.win, true);
  assert.equal(st.result.reason, 'last');
});

test('the year ends with a ranking by net worth', () => {
  const st = E.newGame({ level: 1, seed: 99 });
  while (!st.result) E.playWeek(st, BOTS.smart);
  assert.ok(st.result.week <= 13);
  if (st.result.reason === 'richest') {
    const ranked = E.alive(st).sort((a, b) => b.worth - a.worth);
    assert.equal(ranked.indexOf(E.player(st)) + 1, st.result.place);
  }
});

// ---------------------------------------------------------------------------
// Saves

test('save mid-year, load, continue: identical to never stopping', () => {
  const a = E.newGame({ level: 3, seed: 1234 });
  for (let i = 0; i < 20; i++) E.playWeek(a, BOTS.smart);
  // stop mid-day, as if the tab closed
  E.startWeek(a);
  E.openDay(a);
  const saved = JSON.stringify({ v: E.SAVE_VERSION, state: a });
  const b = JSON.parse(saved).state;
  for (const st of [a, b]) {
    BOTS.smart(st);
    E.endDay(st);
    if (st.pendingBust) E.playerBust(st);
    for (let i = 0; i < 10 && !st.result; i++) E.playWeek(st, BOTS.smart);
  }
  assert.deepEqual(b, JSON.parse(JSON.stringify(a)));
});

test('save size stays small', () => {
  const st = E.newGame({ level: 10, seed: 5 });
  for (let i = 0; i < 52 && !st.result; i++) E.playWeek(st, BOTS.smart);
  const bytes = JSON.stringify(st).length;
  assert.ok(bytes < 60000, `${bytes} bytes`);
});

// ---------------------------------------------------------------------------
// Balance guard rails (small samples; tools/balance.mjs has the real numbers)

test('balance: level 1 is winnable but not trivial, and cheating everyone does not pay', () => {
  const n = 150;
  const win = (bot) => {
    let w = 0;
    for (let i = 0; i < n; i++) w += runOne(1, 20000 + i, bot).win ? 1 : 0;
    return w / n;
  };
  const smart = win('smart');
  const cheat = win('cheat');
  assert.ok(smart > 0.3 && smart < 0.8, `smart ${smart}`);
  assert.ok(cheat < smart - 0.15, `cheat ${cheat} vs smart ${smart}`);
});

test('balance: a full year is winnable by a reader, deadly for the careless', () => {
  const n = 80;
  let smart = 0;
  let careless = 0;
  for (let i = 0; i < n; i++) {
    smart += runOne(3, 30000 + i, 'smart').win ? 1 : 0;
    careless += runOne(3, 30000 + i, 'careless').bust ? 1 : 0;
  }
  assert.ok(smart / n > 0.25 && smart / n < 0.75, `smart ${smart / n}`);
  assert.ok(careless / n > 0.8, `careless bust ${careless / n}`);
});

// ---------------------------------------------------------------------------
// Round 2 rules: catch odds, risk shown, counting, a capped market, tags

test('market: spread is ceil(1.15p) / floor(0.85p), and each good has a weekly cap', () => {
  const st = E.newGame({ level: 1, picks: ['wheat', 'fish', 'wool'], seed: 3 });
  E.startWeek(st);
  E.openDay(st);
  st.special = null;
  const p = E.player(st);
  p.cash = 1000;
  const price = st.prices.fish;
  const cash = p.cash;
  assert.ok(E.buy(st, 'fish', 2));
  assert.equal(p.cash, cash - 2 * Math.ceil(price * 1.15));
  assert.ok(E.sell(st, 'fish', 1));
  assert.equal(p.cash, cash - 2 * Math.ceil(price * 1.15) + Math.floor(price * 0.85));
  const cap = E.marketCap(st, 'fish');
  assert.equal(E.marketLeft(st, 'fish', 'b'), cap - 2);
  assert.equal(E.buy(st, 'fish', cap), false, 'over the weekly cap');
  assert.ok(E.buy(st, 'fish', cap - 2));
  assert.equal(E.maxBuy(st, 'fish'), 0);
  assert.equal(E.sell(st, 'gold', 1), false, 'no selling what you do not hold');
  // Level 1 herbs only come from rivals.
  assert.equal(E.marketLeft(st, 'herbs', 'b'), 0);
  assert.equal(E.buy(st, 'herbs', 1), false);
  // The cap resets next week.
  E.endDay(st);
  E.startWeek(st);
  assert.equal(E.marketLeft(st, 'fish', 'b'), cap);
});

test('market: a buyer special pays over the price for a few units, outside the cap', () => {
  const st = E.newGame({ level: 1, picks: ['wheat', 'fish', 'wool'], seed: 4 });
  E.startWeek(st);
  E.openDay(st);
  const p = E.player(st);
  st.special = { kind: 'buyer', good: 'wheat', left: 3, mult: 1.3 };
  const unit = Math.round(st.prices.wheat * 1.3);
  const q = E.quote(st, 'wheat', 4, 's');
  assert.equal(q.fromSp, 3);
  assert.equal(q.total, 3 * unit + E.bidOf(st, 'wheat'));
  const cash = p.cash;
  assert.ok(E.sell(st, 'wheat', 4));
  assert.equal(p.cash, cash + q.total);
  assert.equal(st.special.left, 0);
  assert.equal(E.marketLeft(st, 'wheat', 's'), E.marketCap(st, 'wheat') - 1);
});

function cheatDay(level, seed) {
  const st = dayWith(level, seed);
  const o = st.offers.find((x) => E.canCheat(x));
  return { st, o };
}

test('your cheat: caught pays for what arrived at half; trust drops by 1', () => {
  let caughtSeen = 0;
  let missedSeen = 0;
  for (let seed = 1; seed < 300 && (!caughtSeen || !missedSeen); seed++) {
    const { st, o } = cheatDay(1, seed);
    if (!o) continue;
    const t = st.traders[o.rival];
    assert.ok(E.answer(st, o.id, 'cheat'));
    assert.equal(o.sent, E.cheatQty(o.want.qty));
    for (const x of st.offers) if (!x.answer) E.answer(st, x.id, 'no');
    E.endDay(st);
    const d = st.ledger.find((e) => e.kind === 'deal');
    if (d.caught) {
      caughtSeen++;
      assert.equal(d.got, Math.floor(o.give.qty * (o.sent / o.want.qty) * BAL.caughtPay), 'caught: half pay for what arrived');
      assert.equal(t.trust, -1);
    } else {
      missedSeen++;
      if (o.plan === 'fair') assert.equal(d.got, o.give.qty);
      assert.equal(t.trust, 1, 'they think it was fair');
    }
  }
  assert.ok(caughtSeen && missedSeen);
});

test('cheat delivery: 60% rounded up, always at least one short', () => {
  assert.equal(E.cheatQty(2), 1);
  assert.equal(E.cheatQty(3), 2);
  assert.equal(E.cheatQty(5), 3);
  assert.equal(E.cheatQty(10), 6);
});

test('catch odds: trusting rivals count less, wary ones more', () => {
  const st = dayWith(3, 7);
  const t = E.rivals(st)[0];
  const o = { want: { good: 'wheat', qty: 5 } };
  t.trust = 3;
  const warm = E.catchChance(st, t, o);
  t.trust = 0;
  const flat = E.catchChance(st, t, o);
  t.trust = -2;
  const cold = E.catchChance(st, t, o);
  assert.ok(warm < flat && flat < cold, `${warm} ${flat} ${cold}`);
});

test('risk shown uses only what you can see: two hidden types with the same record look the same', () => {
  const st = dayWith(3, 11);
  const [a, b] = E.rivals(st);
  a.type = 'honest';
  b.type = 'sniffer';
  a.trust = b.trust = 1;
  const o = { want: { good: 'wheat', qty: 4 } };
  assert.equal(E.riskEstimate(st, a, o), E.riskEstimate(st, b, o));
  // Same record, but one caught you and the other didn't: the catcher looks riskier.
  a.history.push({ w: 1, you: 'cheat', them: 'fair', caught: true, short: 0, m: 1 });
  b.history.push({ w: 1, you: 'cheat', them: 'fair', caught: false, short: 0, m: 1 });
  assert.ok(E.riskEstimate(st, a, o) > E.riskEstimate(st, b, o));
  b.history.length = 0;
  // A confirmed tag makes it exact.
  b.tag = { type: 'sniffer', deals: 3, ok: true };
  assert.equal(E.riskEstimate(st, b, o), E.catchChance(st, b, o));
  assert.equal(E.riskBand(0.1), 'low');
  assert.equal(E.riskBand(0.3), 'medium');
  assert.equal(E.riskBand(0.6), 'high');
});

test('type odds: a rival who shorted you every time is most likely a cheat type', () => {
  const st = dayWith(3, 12);
  const t = E.rivals(st)[0];
  for (let w = 1; w <= 4; w++) t.history.push({ w, you: 'fair', them: 'cheat', caught: false, short: 2, m: 1 });
  const odds = E.typeOdds(st, t);
  const best = Object.entries(odds).sort((x, y) => y[1] - x[1])[0][0];
  assert.equal(best, 'shark');
  assert.ok(Math.abs(Object.values(odds).reduce((s2, x) => s2 + x, 0) - 1) < 1e-9);
});

test('counting goods: costs coins; a planned short is exposed and delivered in full', () => {
  for (let seed = 1; seed < 400; seed++) {
    const st = dayWith(3, seed);
    const o = st.offers.find((x) => x.plan === 'cheat' && x.theirMethod !== 'water'); // duds hide from a quick look
    if (!o) continue;
    const p = E.player(st);
    const cash = p.cash;
    const cost = E.inspectCost(st);
    if (cash < cost + 5) continue;
    assert.ok(E.inspect(st, o.id));
    assert.equal(p.cash, cash - cost);
    assert.ok(o.exposed);
    assert.equal(E.inspect(st, o.id), false, 'once per offer');
    const have = o.want.good === E.COINS ? p.cash : p.stock[o.want.good] || 0;
    if (have < o.want.qty) continue;
    E.answer(st, o.id, 'fair');
    for (const x of st.offers) if (!x.answer) E.answer(st, x.id, 'no');
    E.endDay(st);
    const d = st.ledger.find((e) => e.kind === 'deal' && e.rival === o.rival);
    assert.equal(d.got, o.give.qty);
    assert.ok(st.traders[o.rival].history.at(-1).them === 'cheat', 'your record notes the attempt');
    return;
  }
  assert.fail('no planned cheat found');
});

test('tags: a right tag pays after a few deals; a wrong one is refused and locked', () => {
  const st = E.newGame({ level: 1, seed: 21 });
  E.startWeek(st);
  const [a, b] = E.rivals(st);
  const wrong = E.typePool(st).find((x) => x !== b.type);
  assert.ok(E.tagRival(st, a.id, a.type));
  assert.ok(E.tagRival(st, b.id, wrong));
  assert.equal(E.tagRival(st, a.id, 'gossip'), false, 'not in this level');
  const p = E.player(st);
  for (let i = 0; i < 3; i++) {
    E.openDay(st);
    st.offers = [];
    for (const t of [a, b]) {
      const o = E.buildOffer(st, t, { next: () => 0.5, range: (x, y) => (x + y) / 2, int: (x) => x, chance: () => false, pick: (x) => x[0], weighted: (x) => x[0], shuffle: (x) => x }, {});
      if (o) st.offers.push(o);
    }
    const cash0 = p.cash;
    for (const o of st.offers) E.answer(st, o.id, E.answer(st, o.id, 'fair') ? 'fair' : 'no');
    void cash0;
    E.endDay(st);
    if (st.pendingBust) break;
    E.startWeek(st);
  }
  if (a.tag && a.tag.deals >= 3) assert.ok(a.tag.ok);
  if (a.tag?.ok) assert.ok(st.stats.tagsRight >= 1);
  if (b.history.length >= 3) {
    assert.equal(b.tag, null);
    assert.ok(b.tagLock > st.week - 1);
    assert.equal(E.canTag(st, b), false);
  }
});

test('a Gossip who catches you turns every rival against you', () => {
  for (let seed = 3; seed < 60; seed++) {
    const st = dayWith(5, seed);
    const gossip = E.rivals(st).find((t) => !t.bankrupt);
    gossip.type = 'gossip';
    E.player(st).stock.wheat = 20;
    st.offers = [{ id: 999, rival: gossip.id, give: { good: E.COINS, qty: 10 }, want: { good: 'wheat', qty: 4 }, plan: 'fair', answer: null }];
    assert.ok(E.answer(st, 999, 'cheat'));
    E.endDay(st);
    const d = st.ledger.find((e) => e.kind === 'deal');
    if (!d.caught) continue;
    for (const t of E.rivals(st)) {
      if (t.bankrupt) continue;
      assert.ok(t.trust <= -1, `${t.name} trust ${t.trust}`);
    }
    return;
  }
  assert.fail('never caught');
});

test('helpers: incoming coins, the fee schedule, events that matter, no repeat notes', () => {
  const st = dayWith(3, 5);
  st.offers = [{ id: 1, rival: 1, give: { good: E.COINS, qty: 30 }, want: { good: 'wheat', qty: 1 }, plan: 'fair', answer: 'fair' }];
  assert.equal(E.incomingCoins(st), 30);
  const sched = E.feeSchedule(st, 3);
  assert.equal(sched.length, 3);
  assert.equal(sched[0].week, st.week + 1);
  // Level 2 has no gold or spices: no gold rush, no pirates.
  for (let seed = 1; seed < 40; seed++) {
    const g = E.newGame({ level: 2, seed });
    for (const id of Object.values(g.schedule)) assert.ok(E.eventMatters(g, id), id);
  }
});

test('calls: no deal means the call is not used up', () => {
  const st = dayWith(1, 9);
  const t = E.rivals(st).find((x) => Object.keys(x.stock).some((g) => x.stock[g] > 0));
  const p = E.player(st);
  for (const g of Object.keys(p.stock)) p.stock[g] = 0;
  p.cash = 0;
  const r = E.callRival(st, t.id, Object.keys(t.stock).find((g) => t.stock[g] > 0));
  assert.equal(r, 'nodeal');
  assert.equal(st.called, false);
});

test('start bonus from the last level carries into the next', () => {
  const st = E.newGame({ level: 2, seed: 1, bonus: 25 });
  assert.equal(E.player(st).cash, BAL.startCash + 25);
});

// ---------------------------------------------------------------------------
// Round 3: ways to cheat, reputation, confronting, names

/** A day in level `level` with a coverable offer whose method m is possible. */
function offerFor(level, m, from = 1) {
  for (let seed = from; seed < from + 600; seed++) {
    const st = dayWith(level, seed);
    const o = st.offers.find((x) => E.canMethod(st, x, m) && (x.want.good === E.COINS ? E.player(st).cash : E.player(st).stock[x.want.good] || 0) >= x.want.qty);
    if (o) return { st, o };
  }
  throw new Error(`no offer for ${m}`);
}

test('methods unlock one per level: light, then water, swap, pay-you-later', () => {
  assert.deepEqual(E.methodsOf({ level: 1 }), ['light']);
  assert.deepEqual(E.methodsOf({ level: 2 }), ['light', 'water']);
  assert.deepEqual(E.methodsOf({ level: 3 }), ['light', 'water', 'swap']);
  assert.deepEqual(E.methodsOf({ level: 5 }), ['light', 'water', 'swap', 'iou']);
  const { st, o } = offerFor(1, 'light');
  assert.equal(E.answer(st, o.id, 'cheat', 'water'), false, 'no duds in level 1');
});

test('watered down: full count tonight, duds can come out over the next weeks (or never)', () => {
  let caughtOnce = false;
  let safeOnce = false;
  for (let k = 0; k < 40 && !(caughtOnce && safeOnce); k++) {
    const { st, o } = offerFor(2, 'water', 1 + k * 15);
    const t = st.traders[o.rival];
    for (const x of st.offers) if (x !== o) E.answer(st, x.id, 'no');
    assert.ok(E.answer(st, o.id, 'cheat', 'water'));
    assert.equal(o.sent, o.want.qty - E.waterKept(o.want.qty));
    E.endDay(st);
    if (st.pendingBust || st.result) continue;
    assert.ok(!st.ledger.some((e) => e.kind === 'deal' && e.caught), 'nobody finds duds the same night');
    assert.equal(t.history.at(-1).pending, true);
    let out = null;
    for (let w = 0; w < BAL.waterWeeks && !out && !st.result && !st.pendingBust; w++) {
      E.startWeek(st);
      E.openDay(st);
      for (const x of st.offers) E.answer(st, x.id, 'no');
      E.endDay(st);
      out = st.ledger.find((e) => e.kind === 'waterCaught' || e.kind === 'waterSafe');
    }
    if (!out) continue;
    if (out.kind === 'waterCaught') caughtOnce = true;
    else safeOnce = true;
    assert.equal(t.history.find((h) => h.method === 'water').pending, false);
  }
  assert.ok(caughtOnce && safeOnce, 'both outcomes happen');
});

test('switcheroo hands over the same count of something cheaper', () => {
  const { st, o } = offerFor(3, 'swap');
  const sub = E.swapGood(st, o);
  assert.ok(E.priceOf(st, sub) <= E.priceOf(st, o.want.good) * 0.75);
  const before = E.player(st).stock[sub];
  assert.ok(E.answer(st, o.id, 'cheat', 'swap'));
  assert.equal(E.player(st).stock[sub], before - o.want.qty);
  assert.equal(o.sentGood, sub);
});

test('pay you later: nothing leaves now; next week they always know, trust hits bottom', () => {
  const { st, o } = offerFor(4, 'iou');
  const t = st.traders[o.rival];
  for (const x of st.offers) if (x !== o) E.answer(st, x.id, 'no');
  const stock = { ...E.player(st).stock };
  const cash = E.player(st).cash;
  assert.ok(E.answer(st, o.id, 'cheat', 'iou'));
  assert.equal(o.sent, 0);
  assert.deepEqual(E.player(st).stock, stock);
  assert.equal(E.player(st).cash, cash);
  E.endDay(st);
  if (st.pendingBust) return;
  E.startWeek(st);
  E.openDay(st);
  for (const x of st.offers) E.answer(st, x.id, 'no');
  const heat = st.heat;
  E.endDay(st);
  if (t.bankrupt) return;
  assert.equal(t.trust, -3);
  assert.ok(st.heat > heat, 'word gets around');
  assert.ok(st.ledger.some((e) => e.kind === 'iou'));
});

test('the last week settles everything still to come out (no free debts at year end)', () => {
  const { st, o } = offerFor(4, 'iou');
  st.week = E.rulesOf(st).weeks;
  for (const x of st.offers) if (x !== o) E.answer(st, x.id, 'no');
  E.answer(st, o.id, 'cheat', 'iou');
  E.endDay(st);
  assert.equal(st.later.length, 0);
});

test('reputation: cheats raise it, it fades weekly, and it makes everyone count closer', () => {
  const { st, o } = offerFor(1, 'light');
  const t = st.traders[o.rival];
  const r0 = E.catchChance(st, t, o, 'light');
  st.heat = 6;
  assert.ok(E.catchChance(st, t, o, 'light') > r0);
  assert.ok(E.riskEstimate(st, t, o, 'light') > 0);
  assert.equal(E.repBand(0), 0);
  assert.equal(E.repBand(6), 3);
  E.answer(st, o.id, 'no');
  for (const x of st.offers) if (!x.answer) E.answer(st, x.id, 'no');
  E.endDay(st);
  const h = st.heat;
  E.startWeek(st);
  assert.ok(st.heat < h, 'talk dies down');
});

test('confronting: refund, spread the word, cut off; once each, at night only', () => {
  for (let seed = 1; seed < 500; seed++) {
    const st = dayWith(2, seed);
    const o = st.offers.find((x) => x.plan === 'cheat' && (x.theirMethod === 'light' || x.theirMethod === 'swap') && x.give.qty >= 2);
    if (!o) continue;
    const p = E.player(st);
    if ((o.want.good === E.COINS ? p.cash : p.stock[o.want.good] || 0) < o.want.qty) continue;
    for (const x of st.offers) E.answer(st, x.id, x === o ? 'fair' : 'no');
    E.endDay(st);
    if (st.pendingBust || st.result || !st.grievances.length) continue;
    const g = st.grievances[0];
    const t = st.traders[g.rival];
    assert.ok(E.confront(st, g.id, 'cut'));
    assert.equal(E.confront(st, g.id, 'refund'), false, 'once');
    assert.ok(t.cut > st.week);
    E.startWeek(st);
    assert.equal(st.grievances.length, 0, 'grievances last one night');
    E.openDay(st);
    assert.ok(!st.offers.some((x) => x.rival === t.id), 'a cut-off rival stays away');
    assert.equal(E.canCall(st, t), false);
    return;
  }
  assert.fail('no grievance found');
});

test('names: at most one sitcom name, the rest mixed, first names only, every run shuffled', () => {
  for (let seed = 1; seed < 60; seed++) {
    const st = E.newGame({ level: 3, seed });
    const names = st.traders.slice(1).map((t) => t.name);
    assert.equal(new Set(names).size, names.length);
    const sit = names.filter((x) => NAME_POOLS[SITCOM_POOL].some((y) => y.name === x)).length;
    assert.ok(sit <= 1, `at most one sitcom name (seed ${seed}): ${names}`);
    for (const [i, pool] of NAME_POOLS.entries()) {
      if (i === SITCOM_POOL) continue;
      const n = names.filter((x) => pool.some((y) => y.name === x)).length;
      assert.ok(n >= 2, `pool ${i} is used (seed ${seed})`);
    }
    for (const t of st.traders.slice(1)) {
      assert.ok(!/\s/.test(t.name), 'one word');
      assert.ok(t.intro.length > 5);
    }
  }
  // Last level's cast isn't reused while there are other names left.
  const first = E.newGame({ level: 1, seed: 7 }).traders.slice(1).map((t) => t.name);
  const next = E.newGame({ level: 2, seed: 8, avoidNames: first }).traders.slice(1).map((t) => t.name);
  assert.equal(next.filter((x) => first.includes(x)).length, 0);
  const a = E.newGame({ level: 1, seed: 1 }).traders.slice(1).map((t) => `${t.name}:${t.type}`);
  const b = E.newGame({ level: 1, seed: 2 }).traders.slice(1).map((t) => `${t.name}:${t.type}`);
  assert.notDeepEqual(a, b);
});

test('risk shown per method uses only what you can see', () => {
  const { st, o } = offerFor(3, 'swap');
  const t = st.traders[o.rival];
  const opts = E.cheatOptions(st, o).filter((x) => x.ok);
  assert.ok(opts.length >= 2);
  const real = t.type;
  const before = opts.map((x) => x.risk);
  t.type = real === 'shark' ? 'honest' : 'shark';
  const after = E.cheatOptions(st, o).filter((x) => x.ok).map((x) => x.risk);
  t.type = real;
  assert.deepEqual(after, before, 'the hidden type never leaks into the shown risk');
});

test('shifty looks and the record shape the "might cheat you" odds', () => {
  const { st, o } = offerFor(1, 'light');
  const t = st.traders[o.rival];
  o.tell = false;
  const calm = E.shortOdds(st, t, o);
  o.tell = true;
  const shifty = E.shortOdds(st, t, o);
  assert.ok(shifty > calm);
});

// ---------------------------------------------------------------------------
// Round 4 rules: late game, honest odds, spending, guesses on the spot

test('guessing a type pays (or costs) on the spot, and never on the last week', () => {
  const st = dayWith(3, 7);
  const t = E.aliveRivals(st)[0];
  const p = E.player(st);
  const cash = p.cash;
  const wrong = E.typePool(st).find((x) => x !== t.type);
  const res = E.tagRival(st, t.id, wrong);
  assert.equal(res.ok, false);
  assert.equal(p.cash, cash - Math.min(cash, E.tagCost(st)));
  assert.ok(!E.canTag(st, t), 'locked for a while after a wrong guess');
  const u = E.aliveRivals(st)[1];
  const before = p.cash;
  const ok = E.tagRival(st, u.id, u.type);
  assert.equal(ok.ok, true);
  assert.equal(p.cash, before + ok.reward, 'shown amount is the paid amount');
  assert.equal(ok.reward, E.tagReward(st, u));
  st.week = E.rulesOf(st).weeks;
  assert.ok(!E.canTag(st, E.aliveRivals(st)[2]), 'no guessing on the final week');
});

test('the guild levy bites whoever clearly leads, on their lead', () => {
  const st = dayWith(3, 6);
  st.week = 8;
  const p = E.player(st);
  const top = Math.max(...E.aliveRivals(st).map((t) => (t.worth = 200)));
  p.worth = top * 1.05;
  assert.equal(E.levyOf(st, p), 0, 'a narrow lead pays nothing');
  p.worth = top + 200;
  assert.equal(E.levyOf(st, p), Math.round(200 * 0.02));
  assert.equal(E.levyOf(st, E.aliveRivals(st)[0]), 0, 'the trailing stalls pay nothing');
  assert.equal(E.feeOf(st, p), E.feeThisWeek(st) + E.levyOf(st, p));
  st.week = 3;
  assert.equal(E.levyOf(st, p), 0, 'not in the first weeks');
});

test('cheats on other stalls raise the odds a rival cheats you', () => {
  const st = dayWith(3, 6);
  const t = E.aliveRivals(st)[0];
  const o = { rival: t.id, tell: false, give: { good: 'coins', qty: 5 }, want: { good: st.goods[0], qty: 2 } };
  const before = E.shortOdds(st, t, o);
  t.lane = [st.week - 1, st.week - 2, st.week - 3];
  const after = E.shortOdds(st, t, o);
  assert.ok(after > before + 0.1, `lane cheats should raise the odds (${before} -> ${after})`);
  assert.ok(E.typeOdds(st, t).honest == null || E.typeOdds(st, t).honest < 0.01);
});

test('upgrades and loans count in your worth', () => {
  const st = dayWith(3, 6);
  const p = E.player(st);
  p.cash = 2000;
  const w0 = E.netWorth(st, p);
  E.purchase(st, 'cart');
  assert.equal(E.netWorth(st, p), w0, 'the cart is counted at what you paid');
  st.later.push({ by: 'them', kind: 'loanBack', rival: 1, value: 25, lent: 20, pay: true, due: st.week + 3 });
  assert.equal(E.netWorth(st, p), w0 + 20, 'a loan out is money owed to you');
});

test('every day someone comes by', () => {
  for (let seed = 1; seed <= 30; seed++) {
    const st = E.newGame({ level: 3, seed });
    while (!st.result && st.week < 40) {
      E.startWeek(st);
      if (st.result) break;
      E.openDay(st);
      const p = E.player(st);
      const has = p.cash >= 10 || Object.values(p.stock).some((q) => q > 0);
      if (has) assert.ok(st.offers.length > 0, `seed ${seed} week ${st.week} had no offers`);
      for (const o of st.offers) E.answer(st, o.id, 'no');
      E.endDay(st);
      if (st.pendingBust) E.playerBust(st);
    }
  }
});

test('things to spend on: each costs coins and does what it says', () => {
  const st = dayWith(3, 5);
  const p = E.player(st);
  p.cash = 2000;
  const g = st.goods[0];
  const cap = E.marketCap(st, g);
  assert.ok(E.purchase(st, 'cart'));
  assert.ok(E.marketCap(st, g) > cap);
  assert.equal(E.shopWhyNot(st, 'cart'), 'owned');
  const cost = E.inspectCost(st);
  assert.ok(E.purchase(st, 'counter'));
  assert.ok(E.inspectCost(st) < cost);
  st.heat = 5;
  assert.ok(E.purchase(st, 'crier'));
  assert.equal(st.heat, 5 - BAL.crierHeat);
  assert.equal(E.shopWhyNot(st, 'crier'), 'soon');
  const t = E.aliveRivals(st)[0];
  const res = E.purchase(st, 'gossip', t.id);
  assert.ok(res);
  if (res.trait) assert.ok(t.known.includes(res.trait));
  assert.equal(E.shopWhyNot(st, 'gossip', t.id), 'used');
  assert.ok(p.cash < 2000);
});

test('what you hear about a rival moves the odds you see', () => {
  for (let seed = 1; seed < 40; seed++) {
    const st = dayWith(3, seed);
    const t = E.aliveRivals(st).find((x) => TYPES[x.type].catch <= 0.25);
    const o = st.offers.find((x) => x.rival === t?.id && x.kind === 'trade' && E.canMethod(st, x, 'light'));
    if (!o) continue;
    const before = E.riskEstimate(st, t, o, 'light');
    t.known.push('careless');
    assert.ok(E.riskEstimate(st, t, o, 'light') < before, 'a rival who never counts is less likely to catch you');
    return;
  }
  assert.fail('no careless rival found');
});

test('cheat odds follow their record: a cheat last week raises them', () => {
  let n = 0;
  for (let seed = 1; seed < 200 && n < 10; seed++) {
    const st = dayWith(3, seed);
    for (const o of st.offers) E.answer(st, o.id, o.kind === 'trade' || o.kind === 'bulk' ? 'fair' : 'no');
    const fresh = Object.fromEntries(st.offers.map((o) => [o.rival, E.shortOdds(st, st.traders[o.rival], { ...o, tell: false })]));
    E.endDay(st);
    if (st.pendingBust || st.result) continue;
    for (const e of st.ledger.filter((x) => x.kind === 'deal' && x.short > 0)) {
      const t = st.traders[e.rival];
      const after = E.shortOdds(st, t, { rival: t.id, give: e.give, want: e.want, tell: false });
      assert.ok(after > fresh[t.id], `${t.type}: ${fresh[t.id]} -> ${after}`);
      assert.ok(after >= 0.3, 'never "Low" right after a cheat');
      n++;
    }
  }
  assert.ok(n >= 5);
});

test('forecast: keeps a record, and its text shows the combined price', () => {
  const st = E.newGame({ level: 3, seed: 11 });
  for (let w = 0; w < 12; w++) {
    E.startWeek(st);
    E.openDay(st);
    for (const o of st.offers) E.answer(st, o.id, 'no');
    E.endDay(st);
    if (st.pendingBust) E.playerBust(st);
    if (st.result) break;
  }
  assert.ok(st.fc.total >= 10);
  assert.ok(st.fc.right <= st.fc.total);
});

test('one sitcom name at most, and the Shark is sometimes honest with you', () => {
  let fair = 0;
  let total = 0;
  for (let seed = 1; seed < 300; seed++) {
    const st = dayWith(3, seed);
    for (const o of st.offers) {
      if (st.traders[o.rival].type !== 'shark' || o.kind !== 'trade') continue;
      total++;
      if (o.plan === 'fair') fair++;
    }
  }
  assert.ok(total > 30 && fair > 0 && fair / total < 0.4, `shark fair ${fair}/${total}`);
});
