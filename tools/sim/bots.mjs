// bots.mjs: simple player strategies for the balance simulator. Each bot only
// uses what a real player can see: offers, prices, the forecast, rivals'
// moods, its own deal record, the Cheat button's risk estimate and counting
// (inspect). Never a rival's hidden type.

import {
  player, offerValue, answer, canCheat, buy, sell, askOf, feeThisWeek, forecastMult, aliveRivals, callRival,
  inspect, inspectCost, maxBuy, maxSell, COINS, cheatOptions, shortOdds, refundOdds, confront, rulesOf, netWorth,
  purchase, shopWhyNot, shopCost, typeOdds,
} from '../../src/core/engine.js';
import { GOODS, BAL } from '../../src/core/data.js';

const ratio = (st, o) => {
  const v = offerValue(st, o);
  return v.get / Math.max(1, v.pay);
};

const canCover = (st, o) => {
  const p = player(st);
  return o.want.good === COINS ? p.cash >= o.want.qty : (p.stock[o.want.good] || 0) >= o.want.qty;
};

/** Did this rival try to short me in our last n deals? */
function burnedBy(st, rivalId, n = 99) {
  return st.traders[rivalId].history.slice(-n).some((d) => d.them === 'cheat');
}
const lastThem = (st, rivalId) => {
  const h = st.traders[rivalId].history;
  return h.length ? h[h.length - 1].them : null;
};

// ---- market helpers (all respect the weekly caps) ----------------------------

/** Keep cash >= this week's fee + buffer, selling the most inflated goods first. */
function ensureCash(st, buffer = 6) {
  const p = player(st);
  const need = feeThisWeek(st) + buffer;
  const goods = Object.keys(p.stock)
    .filter((g) => p.stock[g] > 0 && !GOODS[g].unique)
    .sort((a, b) => st.mult[b] - st.mult[a]);
  for (const g of goods) {
    while (p.cash < need && maxSell(st, g) > 0) sell(st, g, 1);
  }
}

function sellSpikes(st) {
  const p = player(st);
  for (const g of Object.keys(p.stock)) {
    if (!p.stock[g] || GOODS[g].unique) continue;
    if (st.mult[g] >= 1.35 && forecastMult(st, g) < st.mult[g] * 1.05) {
      const q = maxSell(st, g);
      if (q > 0) sell(st, g, q);
    }
  }
}

function dumpBeforeCrash(st) {
  const p = player(st);
  for (const g of Object.keys(p.stock)) {
    if (!p.stock[g] || GOODS[g].unique) continue;
    if (forecastMult(st, g) <= 0.75 && st.mult[g] >= 0.9) {
      const q = maxSell(st, g);
      if (q > 0) sell(st, g, q);
    }
  }
}

function speculate(st, share = 0.7) {
  const p = player(st);
  const reserve = feeThisWeek(st, st.week + 1) * 2 + 10;
  const hot = st.goods
    .filter((g) => !GOODS[g].unique && forecastMult(st, g) >= 1.4 && st.mult[g] <= 1.15)
    .sort((a, b) => forecastMult(st, b) - forecastMult(st, a));
  for (const g of hot) {
    const budget = Math.floor((p.cash - reserve) * share);
    const q = Math.min(maxBuy(st, g), Math.floor(budget / askOf(st, g)));
    if (q > 0) buy(st, g, q);
  }
}

/** Take the week's special when it pays (buyer: sell into it; peddler: buy a good that will rise). */
function useSpecial(st) {
  const sp = st.special;
  if (!sp || !sp.left) return;
  const p = player(st);
  if (sp.kind === 'buyer') {
    const q = Math.min(sp.left, p.stock[sp.good] || 0);
    if (q > 0 && forecastMult(st, sp.good) < st.mult[sp.good] * sp.mult) sell(st, sp.good, q);
  } else if (forecastMult(st, sp.good) >= st.mult[sp.good] * 0.95) {
    const reserve = feeThisWeek(st, st.week + 1) * 2 + 10;
    const unit = Math.round(st.prices[sp.good] * sp.mult);
    const q = Math.min(sp.left, Math.floor((p.cash - reserve) / Math.max(1, unit)));
    if (q > 0) buy(st, sp.good, q);
  }
}

function callBest(st, { avoidBurned = true } = {}) {
  // Ask a friendly, clean rival for whatever the forecast says will rise.
  const cands = aliveRivals(st).filter((t) => t.trust >= 0 && !(avoidBurned && burnedBy(st, t.id, 3)));
  if (!cands.length) return null;
  cands.sort((a, b) => b.trust - a.trust);
  for (const t of cands) {
    const goods = Object.keys(t.stock).filter((g) => t.stock[g] > 0);
    if (!goods.length) continue;
    goods.sort((a, b) => forecastMult(st, b) / st.mult[b] - forecastMult(st, a) / st.mult[a]);
    const o = callRival(st, t.id, goods[0]);
    if (o && typeof o === 'object') return o;
    return null;
  }
  return null;
}

// ---- the deal brain ----------------------------------------------------------

/** Coins a cheat by method m is expected to cost in reputation and goodwill later. */
function laterCost(st, o, opt, opts) {
  const fee = feeThisWeek(st);
  const left = rulesOf(st).weeks - st.week;
  const future = Math.min(1, left / 10);
  const risk = opt.risk;
  let heat;
  if (opt.method === 'iou') heat = BAL.heatIou + risk;
  else if (opt.method === 'water') heat = BAL.heatCheat + risk * BAL.waterHeat;
  else heat = (1 - risk) * (opt.method === 'light' ? BAL.heatLight : BAL.heatCheat) + risk * BAL.heatCaught;
  let cost = heat * (opts.heatK ?? 0.6) * fee * future;
  // Pay-you-later burns the relationship for good; a catch dents it.
  if (opt.method === 'iou') cost += (opts.relK ?? 1.5) * fee * future;
  else cost += risk * 0.4 * fee * future;
  return cost;
}

/** The best way to cheat o, or null if none beats dealing fair. */
function bestCheat(st, o, opts) {
  if (st.heat >= (opts.maxHeat ?? 5)) return null; // lie low until the talk dies down
  if (opts.warmOnly && st.traders[o.rival].trust < 1) return null; // only rivals who like you
  const allowed = opts.methods;
  const pay = Math.max(1, offerValue(st, o).pay);
  let best = null;
  for (const opt of cheatOptions(st, o)) {
    if (!opt.ok || (allowed && !allowed.includes(opt.method))) continue;
    if (opt.risk >= (opts.maxRisk ?? 0.55)) continue;
    const ev = (1 - opt.risk) * opt.keep - opt.risk * opt.lose - laterCost(st, o, opt, opts);
    if (ev > (opts.margin ?? 0.02) * pay && (!best || ev > best.ev)) best = { ...opt, ev };
  }
  return best;
}

/**
 * Answer one offer like a careful player.
 * opts.cheat: cheat when a method's shown risk is low and it clearly beats fair.
 * opts.inspect: count the goods when the rival looks likely to short you.
 */
function judge(st, o, opts) {
  const t = st.traders[o.rival];
  const p = player(st);
  if (!canCover(st, o)) return answer(st, o.id, 'no');
  if (o.kind === 'tip') {
    // Only worth it about a rival you can't read yet.
    const unsure = Math.max(...Object.values(typeOdds(st, st.traders[o.target]))) < 0.6;
    return answer(st, o.id, opts.tips && unsure && player(st).cash > feeThisWeek(st) * 4 ? 'fair' : 'no');
  }
  const v = offerValue(st, o);
  let pShort = shortOdds(st, t, o);
  const loss = o.later ? 1 : 0.45; // share of their side a cheat of theirs takes
  const cost = inspectCost(st);
  const spare = p.cash - (o.want.good === COINS ? o.want.qty : 0);
  if (opts.inspect && !o.later && pShort * loss * v.get > cost * 1.2 && spare >= cost + 2) {
    inspect(st, o.id);
    pShort = o.exposed ? 0 : pShort * 0.35; // nothing found: probably straight (duds can hide)
  }
  const expGet = v.get * (1 - pShort * loss);
  if (expGet < v.pay * 0.97) return answer(st, o.id, 'no');
  if (opts.cheat) {
    const c = bestCheat(st, o, opts);
    if (c) return answer(st, o.id, 'cheat', c.method);
  }
  return answer(st, o.id, 'fair');
}

/** Night: confront whoever cheated you. */
function confrontAll(st) {
  const me = netWorth(st, player(st));
  for (const g of st.grievances) {
    if (g.done) continue;
    const t = st.traders[g.rival];
    if (refundOdds(st, t) >= 0.45) confront(st, g.id, 'refund');
    else if (t.worth >= me * 0.8) confront(st, g.id, 'shame');
    else confront(st, g.id, 'cut');
  }
}

/** Spend spare coins: a bigger cart and a hired counter early, the town crier when talk gets bad. */
function shop(st, buy = ['counter', 'cart', 'crier']) {
  const p = player(st);
  const spare = () => p.cash - feeThisWeek(st, st.week + 1) * 3 - 10;
  const left = rulesOf(st).weeks - st.week;
  // Only with real spare cash: twice the price left over after the coming fees.
  for (const what of ['counter', 'cart']) if (buy.includes(what) && st.week > 4 && left > 12 && !shopWhyNot(st, what) && spare() > shopCost(st, what) * 2) purchase(st, what);
  if (buy.includes('crier') && st.heat >= 3 && !shopWhyNot(st, 'crier') && spare() > shopCost(st, 'crier') * 1.5) purchase(st, 'crier');
}

function smartWeek(st, opts) {
  if (opts.shop) shop(st, opts.buy);
  for (const o of st.offers) judge(st, o, opts);
  if (opts.market !== false) {
    sellSpikes(st);
    dumpBeforeCrash(st);
    speculate(st, 0.5);
    useSpecial(st);
  }
  const called = callBest(st);
  if (called) judge(st, called, opts);
  ensureCash(st);
}

/** A bot that confronts at night. */
const withNight = (fn) => Object.assign(fn, { night: confrontAll });

// ---- bots ------------------------------------------------------------------

export const BOTS = {
  /** Trades fair with everyone on decent offers; keeps cash for fees. */
  fair(st) {
    for (const o of st.offers) {
      if (canCover(st, o) && ratio(st, o) >= 0.95) answer(st, o.id, 'fair');
      else answer(st, o.id, 'no');
    }
    ensureCash(st);
  },
  /** Cheats every offer it can, whatever the risk, with whichever method keeps the most. */
  cheat(st) {
    for (const o of st.offers) {
      const opts = cheatOptions(st, o).filter((x) => x.ok).sort((a, b) => b.keep - a.keep);
      if (canCover(st, o) && opts.length && ratio(st, o) >= 0.6) answer(st, o.id, 'cheat', opts[0].method);
      else if (canCover(st, o) && ratio(st, o) >= 0.95) answer(st, o.id, 'fair');
      else answer(st, o.id, 'no');
    }
    ensureCash(st);
  },
  /** Copies each rival's last move toward it. */
  tft(st) {
    for (const o of st.offers) {
      if (!canCover(st, o) || ratio(st, o) < 0.95) answer(st, o.id, 'no');
      else answer(st, o.id, lastThem(st, o.rival) === 'cheat' && canCheat(o) ? 'cheat' : 'fair', 'light');
    }
    ensureCash(st);
  },
  /** Never trades with rivals: reads the weather and works the (capped) market. */
  market(st) {
    for (const o of st.offers) answer(st, o.id, 'no');
    sellSpikes(st);
    dumpBeforeCrash(st);
    speculate(st);
    useSpecial(st);
    ensureCash(st);
  },
  /** The thoughtful player: reads the weather, counts suspicious goods, cheats the right mark the right way. */
  smart: withNight((st) => smartWeek(st, { cheat: true, inspect: true })),
  /** smart but never cheats (a clean run). */
  smartHonest: withNight((st) => smartWeek(st, { cheat: false, inspect: true })),
  /** smart without counting goods (what inspection is worth). */
  smartNoInspect: withNight((st) => smartWeek(st, { cheat: true, inspect: false })),
  /** smart, ignoring the weather and the market (what rivals alone are worth). */
  smartNoMarket: withNight((st) => smartWeek(st, { cheat: true, inspect: true, market: false })),
  /** smart that never confronts (what confronting is worth). */
  smartMeek: (st) => smartWeek(st, { cheat: true, inspect: true }),
  /** smart that also spends coins (cart, counter, crier) and buys tips. */
  smartShop: withNight((st) => smartWeek(st, { cheat: true, inspect: true, shop: true, tips: true })),
  shopCounter: withNight((st) => smartWeek(st, { cheat: true, inspect: true, shop: true, buy: ['counter'] })),
  shopCart: withNight((st) => smartWeek(st, { cheat: true, inspect: true, shop: true, buy: ['cart'] })),
  shopCrier: withNight((st) => smartWeek(st, { cheat: true, inspect: true, shop: true, buy: ['crier'] })),
  shopTips: withNight((st) => smartWeek(st, { cheat: true, inspect: true, tips: true })),
  /** A greedy liar: cheats at Medium risk, ignores its reputation. */
  greedy: withNight((st) => smartWeek(st, { cheat: true, inspect: true, maxRisk: 0.6, margin: 0, heatK: 0, relK: 0, maxHeat: 99 })),
  /** smart allowed only one method (how each method does on its own). */
  onlyLight: withNight((st) => smartWeek(st, { cheat: true, inspect: true, methods: ['light'] })),
  onlyWater: withNight((st) => smartWeek(st, { cheat: true, inspect: true, methods: ['water'] })),
  onlySwap: withNight((st) => smartWeek(st, { cheat: true, inspect: true, methods: ['swap'] })),
  onlyIou: withNight((st) => smartWeek(st, { cheat: true, inspect: true, methods: ['iou'] })),
  /** Waters down only rivals who like you (testers' near-free exploit). */
  waterWarm: withNight((st) => smartWeek(st, { cheat: true, inspect: true, methods: ['water'], warmOnly: true, maxRisk: 0.7, margin: 0 })),
  /** Says yes to everything, buys on a whim, never plans for the fee. */
  careless(st) {
    for (const o of st.offers) answer(st, o.id, canCover(st, o) && ratio(st, o) >= 0.7 ? 'fair' : 'no');
    const p = player(st);
    const goods = st.goods.filter((x) => !GOODS[x].unique);
    const g = goods[st.week % goods.length];
    const q = Math.min(maxBuy(st, g), Math.floor((p.cash * 0.8) / askOf(st, g)));
    if (q > 0) buy(st, g, q);
  },
  /** Fair or cheat (any method) at random on every decent offer (measures what each risk band really does). */
  coin(st) {
    for (const o of st.offers) {
      if (!canCover(st, o) || ratio(st, o) < 0.9) {
        answer(st, o.id, 'no');
        continue;
      }
      const opts = cheatOptions(st, o).filter((x) => x.ok);
      const k = st.rng % (opts.length * 2 || 2);
      if (k < opts.length) answer(st, o.id, 'cheat', opts[k].method);
      else answer(st, o.id, 'fair');
    }
    ensureCash(st);
  },
  /** Does nothing at all (baseline). */
  idle(st) {
    for (const o of st.offers) answer(st, o.id, 'no');
  },
};

/** A smart bot with custom settings (for tuning sweeps). */
export const makeSmart = (opts) => withNight((st) => smartWeek(st, { cheat: true, inspect: true, ...opts }));
