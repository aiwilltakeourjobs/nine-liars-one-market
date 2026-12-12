// bots.mjs: simple player strategies for the balance simulator. Each bot only
// uses what a real player can see: offers, prices, the forecast, rivals'
// moods, its own deal record, the Cheat button's risk estimate and counting
// (inspect). Never a rival's hidden type.

import {
  player, offerValue, answer, canCheat, cheatQty, buy, sell, askOf, feeThisWeek, forecastMult, aliveRivals, callRival,
  riskEstimate, inspect, inspectCost, maxBuy, maxSell, COINS,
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

/**
 * Answer one offer like a careful player.
 * opts.cheat: cheat when the shown risk is low and it clearly beats fair.
 * opts.inspect: count the goods of anyone who shorted you, or a first offer that looks too good.
 */
function judge(st, o, opts) {
  const t = st.traders[o.rival];
  const p = player(st);
  if (!canCover(st, o)) return answer(st, o.id, 'no');
  const r = ratio(st, o);
  const burned = burnedBy(st, o.rival, 4);
  const tooGood = t.history.length === 0 && r >= 1.3;
  const cost = inspectCost(st);
  const spare = p.cash - (o.want.good === COINS ? o.want.qty : 0);
  if (opts.inspect && (burned || tooGood) && r >= 0.95 && spare >= cost + 2 && (r - 1) * offerValue(st, o).pay > -cost) inspect(st, o.id);
  if (burned && !o.inspected) return answer(st, o.id, 'no');
  if (t.trust < -1 && !o.inspected) return answer(st, o.id, 'no');
  if (r < 0.95) return answer(st, o.id, 'no');
  if (opts.cheat && canCheat(o)) {
    const risk = riskEstimate(st, t, o);
    const k = cheatQty(o.want.qty) / o.want.qty;
    const evCheat = (1 - risk) * (r - k) + risk * (r * k * BAL.caughtPay - k);
    const evFair = r - 1;
    if (risk < (opts.maxRisk ?? 0.3) && evCheat > evFair + (opts.margin ?? 0.15)) return answer(st, o.id, 'cheat');
  }
  return answer(st, o.id, 'fair');
}

function smartWeek(st, opts) {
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
  /** Cheats every offer it can, whatever the risk. */
  cheat(st) {
    for (const o of st.offers) {
      if (canCover(st, o) && canCheat(o) && ratio(st, o) >= 0.6) answer(st, o.id, 'cheat');
      else if (canCover(st, o) && ratio(st, o) >= 0.95) answer(st, o.id, 'fair');
      else answer(st, o.id, 'no');
    }
    ensureCash(st);
  },
  /** Copies each rival's last move toward it. */
  tft(st) {
    for (const o of st.offers) {
      if (!canCover(st, o) || ratio(st, o) < 0.95) answer(st, o.id, 'no');
      else answer(st, o.id, lastThem(st, o.rival) === 'cheat' && canCheat(o) ? 'cheat' : 'fair');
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
  /** The thoughtful player: reads the weather, counts suspicious goods, cheats only at low shown risk. */
  smart(st) {
    smartWeek(st, { cheat: true, inspect: true });
  },
  /** smart but never cheats (an honest careful trader). */
  smartHonest(st) {
    smartWeek(st, { cheat: false, inspect: true });
  },
  /** smart without counting goods (what inspection is worth). */
  smartNoInspect(st) {
    smartWeek(st, { cheat: true, inspect: false });
  },
  /** smart, ignoring the weather and the market (what rivals alone are worth). */
  smartNoMarket(st) {
    smartWeek(st, { cheat: true, inspect: true, market: false });
  },
  /** Cheats whenever the button says Medium or Low (a greedy liar). */
  greedy(st) {
    smartWeek(st, { cheat: true, inspect: true, maxRisk: 0.5, margin: 0 });
  },
  /** Says yes to everything, buys on a whim, never plans for the fee. */
  careless(st) {
    for (const o of st.offers) answer(st, o.id, canCover(st, o) && ratio(st, o) >= 0.7 ? 'fair' : 'no');
    const p = player(st);
    const goods = st.goods.filter((x) => !GOODS[x].unique);
    const g = goods[st.week % goods.length];
    const q = Math.min(maxBuy(st, g), Math.floor((p.cash * 0.8) / askOf(st, g)));
    if (q > 0) buy(st, g, q);
  },
  /** Fair or cheat at random on every decent offer (measures what each risk band really does). */
  coin(st) {
    for (const o of st.offers) {
      if (!canCover(st, o) || ratio(st, o) < 0.9) answer(st, o.id, 'no');
      else answer(st, o.id, canCheat(o) && st.rng % 2 ? 'cheat' : 'fair');
    }
    ensureCash(st);
  },
  /** Does nothing at all (baseline). */
  idle(st) {
    for (const o of st.offers) answer(st, o.id, 'no');
  },
};
