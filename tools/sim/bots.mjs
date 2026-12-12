// bots.mjs: simple player strategies for the balance simulator. Each bot only
// uses what a real player can see: offers, prices, the forecast, rivals'
// faces (trust) and its own deal history. Never a rival's hidden type.

import {
  player, offerValue, answer, canCheat, buy, sell, priceOf, askOf, bidOf, feeThisWeek, forecastMult, aliveRivals, callRival,
  COINS,
} from '../../src/core/engine.js';
import { GOODS } from '../../src/core/data.js';

const ratio = (st, o) => {
  const v = offerValue(st, o);
  return v.get / Math.max(1, v.pay);
};

const canCover = (st, o) => {
  const p = player(st);
  return o.want.good === COINS ? p.cash >= o.want.qty : (p.stock[o.want.good] || 0) >= o.want.qty;
};

/** Did this rival short me in one of our last `n` deals (by more than 1 unit or more than once)? */
function burnedBy(st, rivalId, n = 99) {
  const h = st.traders[rivalId].history.filter((d) => d.you !== 'no').slice(-n);
  return h.some((d) => d.them === 'cheat');
}
const lastThem = (st, rivalId) => {
  const h = st.traders[rivalId].history.filter((d) => d.you !== 'no');
  return h.length ? h[h.length - 1].them : null;
};

// ---- market helpers --------------------------------------------------------

/** Keep cash >= this week's fee + buffer, selling the most inflated goods first. */
function ensureCash(st, buffer = 6) {
  const p = player(st);
  const need = feeThisWeek(st) + buffer;
  const goods = Object.keys(p.stock)
    .filter((g) => p.stock[g] > 0 && !GOODS[g].unique)
    .sort((a, b) => st.mult[b] - st.mult[a]);
  for (const g of goods) {
    while (p.cash < need && p.stock[g] > 0) sell(st, g, 1);
  }
}

function sellSpikes(st) {
  const p = player(st);
  for (const g of Object.keys(p.stock)) {
    if (!p.stock[g] || GOODS[g].unique) continue;
    if (st.mult[g] >= 1.35 && forecastMult(st, g) < st.mult[g] * 1.05) sell(st, g, p.stock[g]);
  }
}

function dumpBeforeCrash(st) {
  const p = player(st);
  for (const g of Object.keys(p.stock)) {
    if (!p.stock[g] || GOODS[g].unique) continue;
    if (forecastMult(st, g) <= 0.75 && st.mult[g] >= 0.9) sell(st, g, p.stock[g]);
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
    const q = Math.floor(budget / askOf(st, g));
    if (q > 0) buy(st, g, q);
  }
}

function callBest(st, { avoidBurned = true } = {}) {
  // Ask a trusted, clean rival for whatever the forecast says will rise.
  const cands = aliveRivals(st).filter((t) => t.trust >= 0 && !(avoidBurned && burnedBy(st, t.id, 3)));
  if (!cands.length) return;
  cands.sort((a, b) => b.trust - a.trust);
  for (const t of cands) {
    const goods = Object.keys(t.stock).filter((g) => t.stock[g] > 0);
    if (!goods.length) continue;
    goods.sort((a, b) => forecastMult(st, b) / st.mult[b] - forecastMult(st, a) / st.mult[a]);
    const o = callRival(st, t.id, goods[0]);
    if (o && typeof o === 'object') {
      if (ratio(st, o) >= 0.95 && canCover(st, o)) answer(st, o.id, 'fair');
    }
    return;
  }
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
  /** Cheats every offer it can. */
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
  /** Never trades with rivals: reads the weather and works the market. */
  market(st) {
    for (const o of st.offers) answer(st, o.id, 'no');
    sellSpikes(st);
    dumpBeforeCrash(st);
    speculate(st);
    ensureCash(st);
  },
  /** The thoughtful player: fair, refuses anyone who shorted it, reads the weather, calls good partners. */
  smart(st) {
    for (const o of st.offers) {
      const ok = canCover(st, o) && ratio(st, o) >= 0.95 && !burnedBy(st, o.rival) && st.traders[o.rival].trust >= -1;
      answer(st, o.id, ok ? 'fair' : 'no');
    }
    sellSpikes(st);
    dumpBeforeCrash(st);
    speculate(st, 0.5);
    callBest(st);
    ensureCash(st);
  },
  /** smart without the weather (measures what reading rivals is worth). */
  smartNoWeather(st) {
    for (const o of st.offers) {
      const ok = canCover(st, o) && ratio(st, o) >= 0.95 && !burnedBy(st, o.rival) && st.traders[o.rival].trust >= -1;
      answer(st, o.id, ok ? 'fair' : 'no');
    }
    callBest(st);
    ensureCash(st);
  },
  /** fair to everyone plus the weather (measures what reading rivals adds on top). */
  fairWeather(st) {
    for (const o of st.offers) answer(st, o.id, canCover(st, o) && ratio(st, o) >= 0.95 ? 'fair' : 'no');
    sellSpikes(st);
    dumpBeforeCrash(st);
    speculate(st, 0.5);
    ensureCash(st);
  },
  /** smart, but cheats rivals who have always been fair and still smile (the greedy exploit). */
  smartCheat(st) {
    for (const o of st.offers) {
      const t = st.traders[o.rival];
      if (!canCover(st, o) || ratio(st, o) < 0.9 || burnedBy(st, o.rival) || t.trust < -1) answer(st, o.id, 'no');
      else {
        const clean = t.history.filter((d) => d.you !== 'no').length >= 2;
        answer(st, o.id, clean && t.trust >= 1 && canCheat(o) ? 'cheat' : 'fair');
      }
    }
    sellSpikes(st);
    dumpBeforeCrash(st);
    speculate(st, 0.5);
    callBest(st);
    ensureCash(st);
  },
  /** Says yes to everything, buys on a whim, never plans for the fee. */
  careless(st) {
    for (const o of st.offers) answer(st, o.id, canCover(st, o) && ratio(st, o) >= 0.7 ? 'fair' : 'no');
    const p = player(st);
    const g = st.goods.filter((x) => !GOODS[x].unique)[st.week % st.goods.filter((x) => !GOODS[x].unique).length];
    const q = Math.floor((p.cash * 0.8) / askOf(st, g));
    if (q > 0) buy(st, g, q);
  },
  /** Does nothing at all (baseline). */
  idle(st) {
    for (const o of st.offers) answer(st, o.id, 'no');
  },
};

export { priceOf, bidOf };
