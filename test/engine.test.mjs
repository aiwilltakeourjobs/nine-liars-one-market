// Unit tests for the rules: trading, personalities, prices, fees, saves.
// Run: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';

import * as E from '../src/core/engine.js';
import { decide, remember, newMemory } from '../src/core/strategy.js';
import { BAL, GOODS, TYPES, levelRules, feeFor, startUnits, calendar } from '../src/core/data.js';
import { BOTS } from '../tools/sim/bots.mjs';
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

test('market spread: buy at ceil(1.1p), sell at floor(0.9p)', () => {
  const st = E.newGame({ level: 1, picks: ['wheat', 'fish', 'wool'], seed: 3 });
  E.startWeek(st);
  E.openDay(st);
  const p = E.player(st);
  const price = st.prices.fish;
  const cash = p.cash;
  assert.ok(E.buy(st, 'fish', 2));
  assert.equal(p.cash, cash - 2 * Math.ceil(price * 1.1));
  assert.ok(E.sell(st, 'fish', 1));
  assert.equal(p.cash, cash - 2 * Math.ceil(price * 1.1) + Math.floor(price * 0.9));
  assert.equal(E.buy(st, 'fish', 1000), false, 'no buying on credit');
  assert.equal(E.sell(st, 'gold', 1), false, 'no selling what you do not hold');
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
  const before = p.stock[o.want.good];
  assert.ok(E.answer(st, o.id, 'fair'));
  assert.equal(p.stock[o.want.good], before - o.want.qty);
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

test('your cheat: caught means they keep their side and trust drops by 2', () => {
  let caughtSeen = 0;
  let missedSeen = 0;
  for (let seed = 1; seed < 200 && (!caughtSeen || !missedSeen); seed++) {
    const st = dayWith(1, seed);
    const o = st.offers[0];
    if (!E.canCheat(o)) continue;
    const p = E.player(st);
    const t = st.traders[o.rival];
    const before = o.give.good === E.COINS ? null : p.stock[o.give.good] || 0;
    assert.ok(E.answer(st, o.id, 'cheat'));
    assert.equal(o.sent, E.cheatQty(o.want.qty));
    E.answer(st, st.offers[1].id, 'no');
    E.endDay(st);
    const d = st.ledger.find((e) => e.kind === 'deal');
    if (d.caught) {
      caughtSeen++;
      assert.equal(d.got, 0, 'caught: nothing from them');
      assert.equal(t.trust, -2);
      if (before !== null) assert.equal(p.stock[o.give.good] || 0, before);
    } else {
      missedSeen++;
      assert.equal(d.got, o.give.qty);
      assert.equal(t.trust, 1, 'they think it was fair');
    }
  }
  assert.ok(caughtSeen && missedSeen);
});

test('a Gossip who catches you turns every rival against you', () => {
  const st = dayWith(5, 3);
  const gossip = E.rivals(st).find((t) => t.type === 'gossip') || E.rivals(st)[0];
  gossip.type = 'gossip';
  TYPES.gossip.catch = 1; // make the catch certain for the test
  try {
    const r = { next: () => 0.5, range: (a, b) => (a + b) / 2, int: (a) => a, chance: () => true, pick: (a) => a[0], weighted: (a) => a[0], shuffle: (a) => a };
    E.player(st).stock.wheat = 20;
    gossip.wanted = ['wheat'];
    const o = E.buildOffer(st, gossip, r, {});
    st.offers = [o];
    o.want = { good: 'wheat', qty: 4 };
    assert.ok(E.answer(st, o.id, 'cheat'));
    E.endDay(st);
    for (const t of E.rivals(st)) {
      if (t.bankrupt) continue;
      assert.ok(t.trust <= -1, `${t.name} trust ${t.trust}`);
    }
  } finally {
    TYPES.gossip.catch = 0.6;
  }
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
