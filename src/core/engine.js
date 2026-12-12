// engine.js: the whole game as pure functions on one JSON-safe state object.
// The UI, the save file and the balance simulator all drive this same code.
//
// A week:  startWeek (dawn: event, prices, forecast, rival market moves)
//          -> openDay (visitors arrive with offers)
//          -> answer / buy / sell / callRival (the player's choices)
//          -> endDay (night: deals settle, rivals trade offscreen, fees, bankruptcies)
//          -> startWeek again, until state.result is set.

import { rngOf, hashSeed } from './rng.js';
import {
  BAL, GOODS, TYPES, RIVAL_LOOKS, PLAYER_LOOK, EVENTS, DISASTERS, levelRules, feeFor, beatAt, startUnits,
} from './data.js';
import { decide, remember, newMemory } from './strategy.js';

export const SAVE_VERSION = 2;
export const COINS = 'coins';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// ---------------------------------------------------------------------------
// Setup

/**
 * @param {object} o
 * @param {number} o.level
 * @param {string[]} o.picks   the player's starting goods (rules.pick of them)
 * @param {number|string} [o.seed]
 */
export function newGame({ level = 1, picks, seed = Date.now(), bonus = 0 }) {
  const rules = levelRules(level);
  const st = {
    v: SAVE_VERSION,
    level,
    seed: typeof seed === 'number' ? seed >>> 0 : hashSeed(seed),
    rng: 0,
    week: 0,
    phase: 'setup',
    traders: [],
    pair: {},
    mult: {},
    prices: {},
    prevPrices: {},
    schedule: {},
    active: [],
    forecast: null,
    offers: [],
    called: false,
    ledger: [],
    loan: null,
    lenderUsed: false,
    mapValue: 0,
    hoardBump: {},
    stats: { cheats: 0, caught: 0, fair: 0, shorted: 0, refused: 0, bestWorth: 0, bestWeek: 0, trades: 0, inspected: 0, exposed: 0, tagsRight: 0, tagsWrong: 0, dealGain: 0, feesPaid: 0 },
    mkt: {},
    special: null,
    tip: null,
    wk: null,
    bonus: 0,
    result: null,
    offerSeq: 0,
  };
  st.rng = st.seed;
  const r = rngOf(st);

  // Market goods: the level's catalog plus its unique items.
  st.goods = [...rules.catalog, ...rules.uniques];
  for (const g of st.goods) st.mult[g] = 1;
  if (rules.uniques.includes('map')) st.mapValue = r.int(0, 30) * 10;

  // Player
  const chosen = (picks && picks.length ? picks : r.shuffle(rules.catalog).slice(0, rules.pick)).slice(0, rules.pick);
  st.traders.push(makeTrader(0, PLAYER_LOOK, null, chosen, true));
  if (bonus > 0) {
    st.traders[0].cash += bonus;
    st.bonus = bonus;
  }

  // Rivals: names shuffled onto types every run.
  const types = rollTypes(rules, r);
  const looks = r.shuffle(RIVAL_LOOKS).slice(0, rules.rivals);
  types.forEach((type, i) => {
    const goods = r.shuffle(rules.catalog).slice(0, rules.pick);
    const t = makeTrader(i + 1, looks[i], type, goods, false);
    // 1-2 wanted goods they value 20-40% above market (never their own picks).
    const others = r.shuffle(rules.catalog.filter((g) => !goods.includes(g)));
    t.wanted = others.slice(0, r.chance(0.5) ? 2 : 1);
    t.premium = Math.round(r.range(BAL.wantPremium[0], BAL.wantPremium[1]) * 100) / 100;
    if (rules.rivalBoost !== 1) {
      t.cash = Math.round(t.cash * rules.rivalBoost);
      for (const g of Object.keys(t.stock)) t.stock[g] = Math.round(t.stock[g] * rules.rivalBoost);
    }
    st.traders.push(t);
  });
  // Unique items: one rival each.
  for (const u of rules.uniques) {
    const holder = r.pick(st.traders.slice(1));
    holder.stock[u] = 1;
  }
  // Pair memories for offscreen rival deals.
  for (const a of st.traders) {
    if (a.isPlayer) continue;
    for (const b of st.traders) if (!b.isPlayer && a !== b) st.pair[`${a.id},${b.id}`] = newMemory();
  }

  // Random events for the whole year, rolled up front so forecasts can be right or wrong.
  // Only events that touch this level's goods (or the fee): every event must show.
  const pool = (rules.events || Object.keys(EVENTS)).filter((id) => eventMatters(st, id));
  let lastAt = -9;
  for (let w = 2; w <= rules.weeks + 1; w++) {
    if (w - lastAt >= 3 && r.chance(rules.eventChance)) {
      st.schedule[w] = r.pick(pool);
      lastAt = w;
    }
  }
  for (let d = 0; d < (rules.disasters || 0); d++) {
    const start = r.int(6, Math.max(7, rules.weeks - 6));
    const dis = DISASTERS.filter((id) => eventMatters(st, id));
    if (!dis.length) continue;
    st.schedule[start] = r.pick(dis);
    st.schedule[start + 2] = r.pick(dis);
  }

  // Opening prices (week 1 is set in startWeek).
  for (const g of st.goods) st.prices[g] = GOODS[g].base;
  st.stats.startWorth = netWorth(st, st.traders[0]);
  st.traders[0].worth = st.stats.startWorth;
  return st;
}

/** Does event id visibly do something in this game (moves one of its goods, or the fee)? */
export function eventMatters(st, id) {
  const e = EVENTS[id];
  if (e.fee) return true;
  if (e.ratWheat) return st.goods.includes('wheat');
  return Object.keys(e.fx).some((g) => st.goods.includes(g)) || !!e.allFx;
}

function rollTypes(rules, r) {
  if (rules.fixedTypes) return r.shuffle(rules.fixedTypes);
  // One Shark and one Honest always; the rest drawn without repeats while the
  // pool lasts, then repeats of anything but the Shark. Hard years add Sharks.
  const out = ['shark', 'honest'];
  const rest = r.shuffle(rules.pool.filter((t) => t !== 'shark' && t !== 'honest'));
  while (out.length < rules.rivals && rest.length) out.push(rest.pop());
  while (out.length < rules.rivals) {
    out.push(rules.sharkWeight && r.chance(0.35) ? 'shark' : r.pick(rules.pool.filter((t) => t !== 'shark')));
  }
  if (rules.sharkWeight) {
    // Swap one non-Shark for a second Shark most years.
    if (r.chance(0.7)) out[out.length - 1] = 'shark';
  }
  return r.shuffle(out);
}

function makeTrader(id, look, type, goods, isPlayer) {
  const stock = {};
  for (const g of goods) stock[g] = startUnits(g);
  return {
    id,
    name: look.name,
    prop: look.prop,
    color: look.color,
    isPlayer,
    type,
    cash: BAL.startCash,
    stock,
    picks: goods.slice(),
    wanted: [],
    premium: 1,
    trust: 0,
    mem: newMemory(),
    bankrupt: false,
    outWeek: 0,
    notes: [],
    history: [], // deals with the player: { w, you, them, caught, short, m, exposed }
    tag: null, // the player's guess at this rival's type: { type, deals, ok }
    tagLock: 0,
    worth: 0,
    worthHist: [],
  };
}

// ---------------------------------------------------------------------------
// Helpers

export const rulesOf = (st) => levelRules(st.level);
export const player = (st) => st.traders[0];
export const rivals = (st) => st.traders.slice(1);
export const alive = (st) => st.traders.filter((t) => !t.bankrupt);
export const aliveRivals = (st) => st.traders.filter((t) => !t.isPlayer && !t.bankrupt);

export function priceOf(st, g) {
  if (g === COINS) return 1;
  if (g === 'map') return st.week >= 40 ? st.mapValue : GOODS.map.base;
  return st.prices[g] ?? GOODS[g].base;
}
export const askOf = (st, g) => Math.ceil(priceOf(st, g) * BAL.buySpread);
export const bidOf = (st, g) => Math.max(g === 'map' && st.week >= 40 && !st.mapValue ? 0 : 1, Math.floor(priceOf(st, g) * BAL.sellSpread));

export function stockValue(st, t) {
  let v = 0;
  for (const [g, q] of Object.entries(t.stock)) v += q * priceOf(st, g);
  return v;
}
export function netWorth(st, t) {
  const debt = t.isPlayer && st.loan ? st.loan.owe : 0;
  return Math.round(t.cash + stockValue(st, t) - debt);
}

export function feeThisWeek(st, week = st.week) {
  const base = feeFor(rulesOf(st), Math.max(1, week));
  return eventsAt(st, week).some((e) => EVENTS[e].fee) ? base * 2 : base;
}

/** Events in force in a week: an event holds for EVENTS[id].weeks weeks. */
export function eventsAt(st, week) {
  const out = [];
  for (const [w, id] of Object.entries(st.schedule)) {
    const start = Number(w);
    if (week >= start && week < start + EVENTS[id].weeks) out.push(id);
  }
  return out;
}

/** Multiplier the week's beat and events push good g toward. */
export function targetMult(st, g, week, events = eventsAt(st, week)) {
  let m = 1;
  const beat = beatAt(week);
  if (beat && beat.fx[g]) m *= beat.fx[g];
  for (const id of events) {
    const e = EVENTS[id];
    if (e.fx[g]) m *= e.fx[g];
    else if (e.allFx) m *= e.allFx;
  }
  return m;
}

export function moodOf(st, week = st.week) {
  const evs = eventsAt(st, week);
  const beat = beatAt(week);
  if (evs.some((id) => EVENTS[id].mood === 'tense')) return 'tense';
  if (beat?.mood === 'tense') return 'tense';
  if (evs.length || beat?.mood === 'good') return 'good';
  return beat?.mood || 'calm';
}

export function skyOf(st, week = st.week) {
  const evs = eventsAt(st, week);
  const beat = beatAt(week);
  const tense = evs.find((id) => EVENTS[id].mood === 'tense');
  if (tense) return EVENTS[tense].sky;
  return beat?.sky || (evs.length ? EVENTS[evs[0]].sky : 'clear');
}

function note(t, text, week) {
  if (t.notes.some((x) => x.w === week && x.text === text)) return; // no repeats
  t.notes.unshift({ w: week, text });
  if (t.notes.length > 4) t.notes.length = 4;
}

// ---------------------------------------------------------------------------
// Dawn

export function startWeek(st) {
  if (st.result) return st;
  const r = rngOf(st);
  st.week++;
  st.phase = 'dawn';
  st.offers = [];
  st.called = false;
  st.ledger = [];
  st.hoardBump = {};
  st.mkt = {};
  const week = st.week;
  const events = eventsAt(st, week);

  // Rats eat wheat the week they arrive.
  const startsNow = st.schedule[week];
  if (startsNow && EVENTS[startsNow].ratWheat) {
    for (const t of alive(st)) {
      const q = t.stock.wheat || 0;
      const lost = Math.round(q * EVENTS[startsNow].ratWheat);
      if (lost > 0) {
        t.stock.wheat = q - lost;
        if (t.isPlayer) st.ledger.push({ kind: 'rats', good: 'wheat', qty: lost });
      }
    }
  }

  // Forgiving types slowly warm back up to you.
  if (week % BAL.forgiveWeeks === 0) {
    for (const t of aliveRivals(st)) if (t.trust < 0 && TYPES[t.type].forgive) t.trust++;
  }

  // Prices.
  st.prevPrices = { ...st.prices };
  for (const g of st.goods) {
    const target = targetMult(st, g, week, events);
    let m = st.mult[g];
    if (Math.abs(target - 1) > 1e-6) m = target;
    else m = m + (1 - m) * BAL.ease;
    st.mult[g] = m;
    const base = GOODS[g].base;
    const noisy = base * m * (1 + r.range(-BAL.noise, BAL.noise));
    st.prices[g] = Math.max(1, Math.round(clamp(noisy, base * BAL.clampLo, base * BAL.clampHi)));
  }

  // Forecast for next week.
  const rules = rulesOf(st);
  const truth = st.schedule[week + 1] || null;
  const correct = r.chance(rules.forecast);
  let shown = truth;
  if (!correct) {
    const pool = (rules.events || Object.keys(EVENTS)).filter((id) => id !== truth);
    shown = truth && r.chance(0.5) ? null : r.pick(pool);
  }
  st.forecast = { week: week + 1, shown, correct, sure: rules.forecast, trusted: rules.forecast >= 1 };

  // Rivals move in the market (Hoarder, Panic Seller, everyone's cash).
  rivalMarket(st, r);
  rollHappening(st, r);
  const p = player(st);
  // Worth story for the week: last night -> today's prices -> deals -> fee.
  st.wk = { prev: p.worth, dawn: netWorth(st, p), deals: 0, fee: 0, tag: 0 };
  for (const t of alive(st)) t.worth = netWorth(st, t);
  return st;
}

/**
 * Something small every week: a tip about a rival (always true), a buyer who
 * pays over the price, or a peddler who sells under it.
 */
function rollHappening(st, r) {
  st.special = null;
  st.tip = null;
  const live = aliveRivals(st);
  const p = player(st);
  const roll = r.next();
  if (roll < 0.5 && live.length) {
    const t = r.pick(live);
    st.tip = { rival: t.id, trait: tipTrait(t, r) };
    return;
  }
  const mine = Object.keys(p.stock).filter((g) => p.stock[g] > 0 && !GOODS[g].unique);
  const sellable = st.goods.filter((g) => !GOODS[g].unique);
  if (roll < 0.75 && mine.length) {
    st.special = { kind: 'buyer', good: r.pick(mine), left: BAL.specialQty, mult: BAL.specialUp };
  } else {
    st.special = { kind: 'peddler', good: r.pick(sellable), left: BAL.specialQty, mult: BAL.specialDown };
  }
}

/** A true thing the town says about a rival: how closely they count, or how they deal. */
export function tipTrait(t, r) {
  const type = TYPES[t.type];
  const counts = type.catch >= 0.6 ? 'alert' : type.catch <= 0.25 ? 'careless' : 'checks';
  const deals = type.strat === 'fair' ? 'straight' : ['cheat', 'random', 'sniffer'].includes(type.strat) ? 'crooked' : 'mirror';
  return r.chance(0.5) ? counts : deals;
}

/** The forecast's view of next week's price push for g (what a Hoarder or a reader would expect). */
export function forecastMult(st, g) {
  const f = st.forecast;
  if (!f) return 1;
  // Known: events already under way that still hold next week, plus the forecast.
  const evs = [];
  for (const [w, id] of Object.entries(st.schedule)) {
    const start = Number(w);
    if (start <= st.week && f.week < start + EVENTS[id].weeks) evs.push(id);
  }
  if (f.shown && !evs.includes(f.shown)) evs.push(f.shown);
  return targetMult(st, g, f.week, evs);
}

function rivalMarket(st, r) {
  const week = st.week;
  const tense = moodOf(st) === 'tense';
  const fee = feeThisWeek(st, week + 1);
  for (const t of aliveRivals(st)) {
    const type = TYPES[t.type];
    // Sell into spikes: anything 40%+ above base that isn't a unique.
    for (const g of Object.keys(t.stock)) {
      if (GOODS[g].unique || !t.stock[g]) continue;
      if (st.mult[g] >= 1.4 && (type.hoards || r.chance(0.5))) {
        const q = type.hoards ? t.stock[g] : Math.ceil(t.stock[g] / 2);
        t.cash += q * bidOf(st, g);
        t.stock[g] -= q;
        if (type.hoards && q > 0) note(t, `sold ${q} ${GOODS[g].name} into the spike`, week);
      }
    }
    if (type.hoards) {
      // Buy what the forecast says will spike next week.
      const hot = st.goods.filter((g) => !GOODS[g].unique && forecastMult(st, g) >= 1.5 && st.mult[g] < 1.3);
      if (hot.length) {
        const g = hot.sort((a, b) => forecastMult(st, b) - forecastMult(st, a))[0];
        const budget = Math.min(fee * 3, Math.max(0, t.cash - fee * 2) * BAL.hoardShare);
        const q = Math.floor(budget / askOf(st, g));
        if (q > 0) {
          st.hoardBump[g] = true;
          st.prices[g] = Math.round(st.prices[g] * 1.12);
          t.cash -= q * askOf(st, g);
          t.stock[g] = (t.stock[g] || 0) + q;
          note(t, `bought up ${q} ${GOODS[g].name}`, week);
        }
      }
    }
    if (type.panics && tense) {
      let dumped = 0;
      for (const g of Object.keys(t.stock)) {
        if (GOODS[g].unique) continue;
        const q = Math.floor((t.stock[g] || 0) / 2);
        if (q > 0) {
          t.cash += Math.floor(q * priceOf(st, g) * 0.75);
          t.stock[g] -= q;
          dumped += q;
        }
      }
      if (dumped) note(t, `dumped ${dumped} goods cheap on bad news`, week);
    }
    // Restock a little when stalls run thin and cash is comfortable.
    const sv = stockValue(st, t);
    if (sv < 70 && t.cash > fee * 4 + 30) {
      const cheap = st.goods.filter((g) => !GOODS[g].unique && st.mult[g] <= 1.05);
      if (cheap.length) {
        const g = r.pick(cheap);
        const q = Math.floor(Math.min(t.cash - fee * 3, 60) / askOf(st, g));
        if (q > 0) {
          t.cash -= q * askOf(st, g);
          t.stock[g] = (t.stock[g] || 0) + q;
        }
      }
    }
  }
}

// ---------------------------------------------------------------------------
// Day: visitors and offers

export function openDay(st) {
  if (st.result) return st;
  const r = rngOf(st);
  st.phase = 'day';
  const rules = rulesOf(st);
  const p = player(st);
  const tense = moodOf(st) === 'tense';
  let n = rules.visitors;
  if (n >= 3 && r.chance(0.3)) n = 2;
  const chosen = [];
  // Level 1, week 1: a fair face first, then the guaranteed Shark.
  if (st.level === 1 && st.week === 1) {
    const friendly = aliveRivals(st).find((t) => t.type === 'honest') || aliveRivals(st)[0];
    const shark = aliveRivals(st).find((t) => t.type === 'shark');
    chosen.push(friendly);
    if (shark && shark !== friendly) chosen.push(shark);
  }
  const pool = aliveRivals(st).filter((t) => !chosen.includes(t));
  while (chosen.length < Math.min(n, aliveRivals(st).length)) {
    const t = r.weighted(pool.filter((x) => !chosen.includes(x)), (x) => visitWeight(st, x, tense));
    if (!t) break;
    chosen.push(t);
  }
  for (const t of chosen) {
    const o = buildOffer(st, t, r, {});
    if (o) st.offers.push(o);
  }
  void p;
  return st;
}

function visitWeight(st, t, tense) {
  const type = TYPES[t.type];
  let w = type.visit;
  if (t.trust <= -2) {
    // Most stop coming. Anyone who means to cheat you still drops by.
    const plan = decide(type.strat, t.mem, () => 0.4);
    w *= plan === 'cheat' ? 0.6 : 0;
  } else if (t.trust === -1) w *= 0.5;
  else w *= 1 + 0.15 * t.trust;
  if (type.panics && tense) w *= 2;
  return w;
}

/**
 * Build an offer from rival t. opts.give fixes what the rival hands over (a call).
 * Returns null when no sensible deal exists.
 */
export function buildOffer(st, t, r, opts) {
  const p = player(st);
  const type = TYPES[t.type];
  const tense = moodOf(st) === 'tense';
  const stake = (BAL.dealBase + BAL.dealK * feeFor(rulesOf(st), st.week)) * r.range(0.8, 1.3);

  // What they ask of you.
  const have = Object.keys(p.stock).filter((g) => p.stock[g] > 0 && g !== opts.give && !GOODS[g].unique);
  const wantedHave = have.filter((g) => t.wanted.includes(g));
  let want;
  let premium = false;
  if (wantedHave.length && (opts.give || r.chance(0.8))) {
    want = r.pick(wantedHave);
    premium = true;
  } else if (have.length && r.chance(opts.give ? 0.7 : 0.5)) {
    want = r.pick(have);
  } else if (p.cash >= 8) {
    want = COINS;
  } else if (have.length) {
    want = r.pick(have);
  } else return null;

  let gen = (type.gen + (rulesOf(st).genBonus || 0) + BAL.genShift) * (1 + 0.04 * t.trust) * r.range(0.92, 1.08);
  if (!premium) gen *= 0.88;
  if (type.panics && tense) gen = Math.max(gen, 1.45);
  if (opts.give && GOODS[opts.give].unique) gen = 0.92;
  if (opts.give) gen *= 0.95; // you asked: they hold the cards

  const priceWant = priceOf(st, want);
  let wantQty;
  if (want === COINS) {
    // They sell to you for coins: size the deal off what they give.
    wantQty = 0;
  } else {
    wantQty = clamp(Math.round(stake / priceWant), 1, p.stock[want]);
  }

  // What they give.
  let give = opts.give || null;
  let giveQty = 0;
  const targetValue = (want === COINS ? stake : wantQty * priceWant) * gen;
  if (give) {
    if (!t.stock[give]) return null;
    giveQty = clamp(Math.round(targetValue / priceOf(st, give)), 1, t.stock[give]);
  } else {
    const options = Object.keys(t.stock).filter((g) => t.stock[g] > 0 && g !== want && !GOODS[g].unique && !t.wanted.includes(g));
    const fits = options
      .map((g) => ({ g, q: Math.round(targetValue / priceOf(st, g)) }))
      .filter((x) => x.q >= 1 && x.q <= t.stock[x.g] && x.q <= 14);
    if (want !== COINS && (r.chance(0.25) || !fits.length) && t.cash >= targetValue + 10) {
      give = COINS;
      giveQty = Math.round(targetValue);
    } else if (fits.length) {
      const f = r.pick(fits);
      give = f.g;
      giveQty = f.q;
    } else return null;
  }
  if (want === COINS) {
    // Price their goods for you: you pay what they're worth / gen, never below 1.
    wantQty = Math.max(1, Math.round((giveQty * priceOf(st, give)) / gen));
    if (wantQty > p.cash) return null;
  } else if (give !== COINS && !opts.give) {
    // Re-fit what they ask now that their side is rounded, so the deal stays near gen.
    const fit = clamp(Math.round((giveQty * priceOf(st, give)) / gen / priceWant), 1, p.stock[want]);
    wantQty = fit;
  }
  if (giveQty < 1 || wantQty < 1) return null;

  return {
    id: ++st.offerSeq,
    rival: t.id,
    give: { good: give, qty: giveQty },
    want: { good: want, qty: wantQty },
    plan: decide(type.strat, t.mem, r.next),
    called: !!opts.give,
    answer: null,
  };
}

/** Value of each side at today's prices: { get, pay } in coins. */
export function offerValue(st, o) {
  return { get: o.give.qty * priceOf(st, o.give.good), pay: o.want.qty * priceOf(st, o.want.good) };
}

/** What a cheat hands over of a promise of q: 60% rounded up, always at least one short. */
export const cheatQty = (q) => Math.max(0, Math.min(Math.ceil(q * BAL.cheatKeep), q - 1));

/** Share of the promise a cheat keeps back. */
export const shortShare = (q) => (q - cheatQty(q)) / q;

/** How much more (or less) closely a rival counts: their trust in you, and how much is missing. */
export function catchMult(trust, q) {
  return BAL.trustCatch[clamp(trust, -3, 3) + 3] * clamp(shortShare(q) / BAL.shortRef, 0.75, 1.3);
}

/** The true chance rival t catches you shorting offer o (uses the hidden type). */
export function catchChance(st, t, o) {
  return clamp(TYPES[t.type].catch * catchMult(t.trust, o.want.qty), 0.03, 0.95);
}

/** Types this level can deal out (the player knows this list). */
export function typePool(st) {
  const rules = rulesOf(st);
  return [...new Set(rules.fixedTypes || rules.pool)];
}

/**
 * What the player can work out about rival t's type from everything they have
 * seen: their deal record (who shorted whom, who caught whom) replayed against
 * each type's habits. Returns { type: probability }. A confirmed tag is certain.
 */
export function typeOdds(st, t) {
  const pool = typePool(st);
  if (t.tag && t.tag.ok) return { [t.type]: 1 };
  const w = {};
  let sum = 0;
  for (const ty of pool) {
    const type = TYPES[ty];
    let like = 1;
    const mem = newMemory();
    for (const h of t.history) {
      // Their move: deterministic types say 0 or 1 (softened), the Dice says 0.5.
      const plan = type.strat === 'random' ? 0.5 : decide(type.strat, mem, () => 0.5) === 'cheat' ? 0.95 : 0.05;
      like *= h.them === 'cheat' ? plan : 1 - plan;
      // Did they catch your cheat?
      if (h.you === 'cheat') {
        const c = clamp(type.catch * (h.m || 1), 0.03, 0.95);
        like *= h.caught ? c : 1 - c;
      }
      if (!h.noDeal) remember(mem, h.caught ? 'cheat' : 'fair', h.them);
    }
    w[ty] = like;
    sum += like;
  }
  for (const ty of pool) w[ty] = sum > 0 ? w[ty] / sum : 1 / pool.length;
  return w;
}

/** The catch risk the Cheat button shows: only from what you can see (typeOdds, their mood, the shortfall). */
export function riskEstimate(st, t, o) {
  const odds = typeOdds(st, t);
  let base = 0;
  for (const [ty, pr] of Object.entries(odds)) base += pr * TYPES[ty].catch;
  return clamp(base * catchMult(t.trust, o.want.qty), 0.03, 0.95);
}

/** 'low' | 'medium' | 'high' for a risk in 0..1. */
export const riskBand = (x) => (x < 0.25 ? 'low' : x < 0.5 ? 'medium' : 'high');

/** Coins it costs to count a rival's goods before you answer. */
export const inspectCost = (st) => Math.max(BAL.inspectMin, Math.round(feeFor(rulesOf(st), Math.max(1, st.week)) * BAL.inspectK));

/**
 * Count their goods before you answer. A rival planning to short you is
 * exposed and backs down: they'll hand over the full amount.
 */
export function inspect(st, offerId) {
  const o = st.offers.find((x) => x.id === offerId);
  if (!o || o.answer || o.inspected || st.phase !== 'day') return false;
  const p = player(st);
  const cost = inspectCost(st);
  if (p.cash < cost) return false;
  p.cash -= cost;
  o.inspected = true;
  o.inspectCost = cost;
  st.stats.inspected++;
  st.stats.dealGain -= cost; // counting is part of dealing
  if (st.wk) st.wk.deals -= cost;
  if (o.plan === 'cheat') {
    o.exposed = true;
    st.stats.exposed++;
    if (BAL.exposeMode === 'fix') o.plan = 'fair';
    else {
      // They back off and walk away; your record notes the attempt.
      o.answer = 'no';
      o.withdrawn = true;
      const t = st.traders[o.rival];
      t.history.push({ w: st.week, you: 'no', them: 'cheat', caught: false, short: 0, m: 1, exposed: true, noDeal: true });
      if (t.history.length > 30) t.history.shift();
    }
  }
  return true;
}

/** You can only short a promise of 2 or more (you can't hand over 60% of one Pearl). */
export const canCheat = (o) => o.want.qty >= 2;

/** The player's answer to an offer. Your side leaves your stall now; theirs arrives at night. */
export function answer(st, offerId, how) {
  const o = st.offers.find((x) => x.id === offerId);
  if (!o || o.answer || st.phase !== 'day') return false;
  const p = player(st);
  if (how === 'cheat' && !canCheat(o)) return false;
  if (how !== 'no') {
    const g = o.want.good;
    const q = how === 'cheat' ? cheatQty(o.want.qty) : o.want.qty;
    const have = g === COINS ? p.cash : p.stock[g] || 0;
    if (have < o.want.qty) return false; // you must be able to cover the full promise
    if (g === COINS) p.cash -= q;
    else p.stock[g] -= q;
    o.sent = q;
  }
  o.answer = how;
  return true;
}

/** Coins promised to you by deals you said yes to today (they arrive tonight, before the fee). */
export function incomingCoins(st) {
  if (st.phase !== 'day') return 0;
  return st.offers.filter((o) => (o.answer === 'fair' || o.answer === 'cheat') && o.give.good === COINS).reduce((a, o) => a + o.give.qty, 0);
}

/** The stall fee for the next n weeks after this one. */
export function feeSchedule(st, n = 3) {
  const out = [];
  for (let w = st.week + 1; w <= Math.min(rulesOf(st).weeks, st.week + n); w++) out.push({ week: w, fee: feeThisWeek(st, w) });
  return out;
}

export function canCall(st, t) {
  return st.phase === 'day' && !st.called && !t.bankrupt && !t.isPlayer && t.trust >= -1;
}

/** Call a rival over and ask for good g. Returns the offer, or a reason string. */
export function callRival(st, rivalId, g) {
  const t = st.traders[rivalId];
  if (!t || t.isPlayer) return 'nobody';
  if (st.called) return 'used';
  if (t.bankrupt) return 'gone';
  if (t.trust < -1) return 'refuses';
  if (!t.stock[g]) return 'none';
  const r = rngOf(st);
  const o = buildOffer(st, t, r, { give: g });
  if (!o) return 'nodeal'; // nothing they could ask of you: the call isn't used up
  st.called = true;
  st.offers.push(o);
  return o;
}

// ---------------------------------------------------------------------------
// Market (capped each week; a buyer or peddler special on top)

/** Units of g the market will still take (side 's') or sell you (side 'b') this week, specials excluded. */
export function marketCap(st, g) {
  return Math.max(2, Math.round(BAL.marketCapCoins / GOODS[g].base));
}
export function marketLeft(st, g, side) {
  if (GOODS[g].unique) return side === 's' ? 1 : 0; // the market buys a unique, never sells one
  if (side === 'b' && (rulesOf(st).rivalOnly || []).includes(g)) return 0;
  const used = (st.mkt[g] && st.mkt[g][side]) || 0;
  return Math.max(0, marketCap(st, g) - used);
}
/** Special units left for g on this side. */
function specialLeft(st, g, side) {
  const sp = st.special;
  if (!sp || sp.good !== g || !sp.left) return 0;
  return (sp.kind === 'buyer' && side === 's') || (sp.kind === 'peddler' && side === 'b') ? sp.left : 0;
}
/** Price and room for q units: { total, ok, max }. Specials go first. */
export function quote(st, g, q, side) {
  const spq = specialLeft(st, g, side);
  const room = spq + marketLeft(st, g, side);
  const n = Math.min(q, room);
  const unit = side === 'b' ? askOf(st, g) : bidOf(st, g);
  const spUnit = st.special ? Math.max(1, Math.round(priceOf(st, g) * st.special.mult)) : unit;
  const fromSp = Math.min(n, spq);
  return { total: fromSp * spUnit + (n - fromSp) * unit, ok: n === q && q > 0, max: room, fromSp };
}
function useMarket(st, g, q, side, fromSp) {
  if (fromSp) st.special.left -= fromSp;
  const m = (st.mkt[g] ||= { b: 0, s: 0 });
  m[side] += q - fromSp;
}
/** Most units you can buy now (cash and room). */
export function maxBuy(st, g) {
  const p = player(st);
  let q = quote(st, g, 999, 'b').max;
  while (q > 0 && quote(st, g, q, 'b').total > p.cash) q--;
  return q;
}
export function maxSell(st, g) {
  return Math.min(player(st).stock[g] || 0, quote(st, g, 999, 's').max);
}

export function buy(st, g, q) {
  const p = player(st);
  if (q < 1 || st.phase !== 'day') return false;
  const qt = quote(st, g, q, 'b');
  if (!qt.ok || qt.total > p.cash) return false;
  p.cash -= qt.total;
  p.stock[g] = (p.stock[g] || 0) + q;
  useMarket(st, g, q, 'b', qt.fromSp);
  st.stats.trades++;
  return true;
}

export function sell(st, g, q) {
  const p = player(st);
  if (q < 1 || (p.stock[g] || 0) < q || st.phase !== 'day') return false;
  const qt = quote(st, g, q, 's');
  if (!qt.ok) return false;
  p.cash += qt.total;
  p.stock[g] -= q;
  useMarket(st, g, q, 's', qt.fromSp);
  st.stats.trades++;
  return true;
}

// ---------------------------------------------------------------------------
// Tagging: name a rival's type. Right (checked after a few more deals, or when
// they go out) pays a reward and makes their catch risk exact.

export const tagReward = (st) => Math.round(BAL.tagRewardBase + BAL.tagRewardK * feeFor(rulesOf(st), Math.max(1, st.week)));

export function canTag(st, t) {
  return !t.isPlayer && !t.bankrupt && !st.result && !(t.tag && t.tag.ok) && st.week >= t.tagLock;
}

export function tagRival(st, rivalId, type) {
  const t = st.traders[rivalId];
  if (!t || !canTag(st, t) || !typePool(st).includes(type)) return false;
  t.tag = type ? { type, deals: 0, ok: false, week: st.week } : null;
  return true;
}

function checkTag(st, t, why) {
  if (!t.tag || t.tag.ok) return;
  if (t.tag.type === t.type) {
    t.tag.ok = true;
    const reward = tagReward(st);
    player(st).cash += reward;
    st.stats.tagsRight++;
    if (st.wk) st.wk.tag += reward;
    st.ledger.push({ kind: 'tagRight', rival: t.id, type: t.type, reward, why });
  } else if (why === 'deals') {
    st.stats.tagsWrong++;
    st.ledger.push({ kind: 'tagWrong', rival: t.id, type: t.tag.type });
    t.tag = null;
    t.tagLock = st.week + BAL.tagLockWeeks;
  }
}

// ---------------------------------------------------------------------------
// Night

export function endDay(st) {
  if (st.result || st.phase !== 'day') return st;
  const r = rngOf(st);
  const rules = rulesOf(st);
  const week = st.week;
  const p = player(st);
  st.phase = 'night';

  // 1. Deals with you settle.
  for (const o of st.offers) {
    const t = st.traders[o.rival];
    if (!o.answer) o.answer = 'no'; // ignored offers walk away
    if (o.answer === 'no') {
      st.stats.refused++;
      continue;
    }
    const type = TYPES[t.type];
    // Did they count your delivery and find it short? (A spoiled unit can look like a cheat.)
    let sent = o.sent;
    let yourSpoil = false;
    if (o.answer === 'fair' && sent >= 2 && o.want.good !== COINS && r.chance(rules.spoil)) {
      sent -= 1;
      yourSpoil = true;
    }
    const m = catchMult(t.trust, o.want.qty);
    const odds = o.answer === 'cheat' ? catchChance(st, t, o) : clamp(type.catch * 0.5, 0.03, 0.95);
    const caught = (o.answer === 'cheat' || yourSpoil) && r.chance(odds);
    // Their side. Catch you short and they pay only for what arrived, at half.
    let got = caught
      ? Math.floor(o.give.qty * (sent / o.want.qty) * BAL.caughtPay)
      : o.plan === 'cheat'
        ? cheatQty(o.give.qty)
        : o.give.qty;
    const have = o.give.good === COINS ? t.cash : t.stock[o.give.good] || 0;
    got = Math.min(got, have);
    let spoiled = false;
    if (!caught && o.plan === 'fair' && got === o.give.qty && got >= 2 && o.give.good !== COINS && r.chance(rules.spoil)) {
      got -= 1;
      spoiled = true;
    }
    if (o.give.good === COINS) {
      t.cash -= got;
      p.cash += got;
    } else {
      t.stock[o.give.good] -= got;
      p.stock[o.give.good] = (p.stock[o.give.good] || 0) + got;
    }
    // Your side reaches them.
    if (o.want.good === COINS) t.cash += sent;
    else if (t.wanted.includes(o.want.good)) t.cash += Math.round(sent * priceOf(st, o.want.good) * t.premium);
    else t.stock[o.want.good] = (t.stock[o.want.good] || 0) + sent;

    // What they think you did.
    const seen = caught ? 'cheat' : 'fair';
    remember(t.mem, seen, o.plan);
    if (seen === 'cheat') {
      t.trust = clamp(t.trust + BAL.trustCaughtLow, -3, 3);
      if (type.gossips) {
        for (const x of aliveRivals(st)) if (x !== t) x.trust = clamp(x.trust - 1, -3, 3);
      }
    } else {
      t.trust = clamp(t.trust + BAL.trustFair, -3, 3);
    }
    if (o.answer === 'cheat') {
      st.stats.cheats++;
      if (caught) st.stats.caught++;
    } else st.stats.fair++;
    const short = caught ? 0 : o.give.qty - got;
    if (o.plan === 'cheat' && !caught) st.stats.shorted++;
    // Your record with them: an exposed bluff counts as them trying to short you.
    t.history.push({ w: week, you: o.answer, them: o.exposed ? 'cheat' : o.plan, caught, short, m: Math.round(m * 100) / 100, exposed: !!o.exposed });
    if (t.history.length > 30) t.history.shift();
    const gain = got * priceOf(st, o.give.good) - o.sent * priceOf(st, o.want.good);
    st.stats.dealGain += gain;
    if (st.wk) st.wk.deals += gain;
    st.ledger.push({
      kind: 'deal', rival: t.id, give: o.give, want: o.want, got, sent: o.sent, answer: o.answer,
      plan: o.plan, short, spoiled, caught, yourSpoil, gossip: caught && !!type.gossips, exposed: !!o.exposed,
    });
    if (t.tag && !t.tag.ok) {
      t.tag.deals++;
      if (t.tag.deals >= BAL.tagDeals) checkTag(st, t, 'deals');
    }
  }

  // 2. Rivals deal with each other offscreen.
  rivalDeals(st, r);

  // 3. Fees, fire sales, the loan, bankruptcies.
  const fee = feeThisWeek(st);
  st.ledger.push({ kind: 'fee', fee });
  for (const t of aliveRivals(st)) {
    if (t.cash < fee) raiseCash(st, t, fee - t.cash, BAL.sellSpread);
    if (t.cash >= fee) t.cash -= fee;
    else goBust(st, t);
  }
  let short = 0;
  let loanDefault = false;
  if (st.loan && week >= st.loan.due) {
    if (p.cash < st.loan.owe) firesale(st, p, st.loan.owe - p.cash);
    if (p.cash >= st.loan.owe) {
      p.cash -= st.loan.owe;
      st.ledger.push({ kind: 'loanPaid', amount: st.loan.owe });
      st.loan = null;
    } else {
      loanDefault = true;
      short = st.loan.owe - p.cash;
    }
  }
  if (!loanDefault) {
    if (p.cash < fee) firesale(st, p, fee - p.cash);
    if (p.cash >= fee) {
      p.cash -= fee;
      st.stats.feesPaid += fee;
      if (st.wk) st.wk.fee += fee;
    } else short = fee - p.cash;
  }
  if (short > 0) st.pendingBust = { fee, short, loanDefault, canLoan: !st.lenderUsed && !loanDefault };

  for (const t of alive(st)) {
    t.worth = netWorth(st, t);
    t.worthHist.push(t.worth);
  }
  if (!st.pendingBust) settleWeekEnd(st);
  return st;
}

/** Rivals sell stock at `rate` of price, priciest-relative-to-base first, until `need` is raised. */
function raiseCash(st, t, need, rate) {
  const goods = Object.keys(t.stock).filter((g) => t.stock[g] > 0).sort((a, b) => st.mult[b] - st.mult[a]);
  for (const g of goods) {
    while (need > 0 && t.stock[g] > 0) {
      const each = Math.max(1, Math.floor(priceOf(st, g) * rate));
      t.stock[g]--;
      t.cash += each;
      need -= each;
    }
    if (need <= 0) break;
  }
}

/** Your night fire sale: half price, cheapest goods first. */
function firesale(st, p, need) {
  const goods = Object.keys(p.stock).filter((g) => p.stock[g] > 0).sort((a, b) => priceOf(st, a) - priceOf(st, b));
  const sold = {};
  let raised = 0;
  for (const g of goods) {
    while (need > 0 && p.stock[g] > 0) {
      const each = Math.max(1, Math.floor(priceOf(st, g) * BAL.fireSale));
      p.stock[g]--;
      p.cash += each;
      need -= each;
      raised += each;
      sold[g] = (sold[g] || 0) + 1;
    }
    if (need <= 0) break;
  }
  if (raised) st.ledger.push({ kind: 'firesale', sold, raised });
}

function goBust(st, t) {
  checkTag(st, t, 'bust');
  t.bankrupt = true;
  t.outWeek = st.week;
  t.stock = {};
  t.cash = 0;
  st.ledger.push({ kind: 'bust', rival: t.id });
}

function rivalDeals(st, r) {
  const list = aliveRivals(st);
  if (list.length < 2) return;
  // Hard weeks (drought, floods, deep winter...) thin out business for everyone.
  const hard = moodOf(st) === 'tense' ? BAL.tenseTrade : 1;
  const stake = BAL.pdK * (rulesOf(st).pdMult || 1) * hard * pdScale(feeFor(rulesOf(st), st.week));
  const tally = new Map(list.map((t) => [t.id, 0]));
  const extra = list.some((t) => TYPES[t.type].extraRounds) ? 1 : 0;
  for (let round = 0; round < BAL.pdRounds + extra; round++) {
    // Extra rounds are only for the aggressive (Sharks) and whoever they find.
    const order = round < BAL.pdRounds ? r.shuffle(list) : extraPairs(st, list, r);
    for (let i = 0; i + 1 < order.length; i += 2) {
      const a = order[i];
      const b = order[i + 1];
      const ma = st.pair[`${a.id},${b.id}`];
      const mb = st.pair[`${b.id},${a.id}`];
      const da = decide(TYPES[a.type].strat, ma, r.next);
      const db = decide(TYPES[b.type].strat, mb, r.next);
      const sa = stake * (TYPES[a.type].pd || 1);
      const sb = stake * (TYPES[b.type].pd || 1);
      // Each catches the other's cheat with its usual odds; a caught cheat
      // forfeits (the victim keeps its side), exactly as with you.
      const aCaught = da === 'cheat' && r.chance(TYPES[b.type].catch);
      const bCaught = db === 'cheat' && r.chance(TYPES[a.type].catch);
      let pa;
      let pb;
      if (da === 'fair' && db === 'fair') [pa, pb] = [BAL.pdR * sa, BAL.pdR * sb];
      else if (da === 'cheat' && db === 'fair') [pa, pb] = aCaught ? [-BAL.cheatKeep * sa, BAL.cheatKeep * sa] : [BAL.pdT * sa, -BAL.pdS * sa];
      else if (da === 'fair' && db === 'cheat') [pa, pb] = bCaught ? [BAL.cheatKeep * sb, -BAL.cheatKeep * sb] : [-BAL.pdS * sb, BAL.pdT * sb];
      else [pa, pb] = [-BAL.pdP * sa, -BAL.pdP * sb];
      tally.set(a.id, tally.get(a.id) + pa);
      tally.set(b.id, tally.get(b.id) + pb);
      // Each sees the other's cheat only if they catch it (same odds as with you).
      const seenB = bCaught ? 'cheat' : 'fair';
      const seenA = aCaught ? 'cheat' : 'fair';
      remember(ma, seenB, da);
      remember(mb, seenA, db);
      // Some offscreen cheats leak out as card notes (a tell for you).
      if (da === 'cheat' && db === 'fair' && r.chance(0.5)) note(a, aCaught ? `caught shorting ${b.name}` : `shorted ${b.name}`, st.week);
      if (db === 'cheat' && da === 'fair' && r.chance(0.5)) note(b, bCaught ? `caught shorting ${a.name}` : `shorted ${a.name}`, st.week);
    }
  }
  // Townsfolk buy from every stall a little each week.
  const town = BAL.townK * pdScale(feeFor(rulesOf(st), st.week));
  for (const t of list) {
    const d = Math.round(tally.get(t.id) + town);
    t.cash += d;
    if (t.cash < 0) {
      raiseCash(st, t, -t.cash, BAL.sellSpread);
      if (t.cash < 0) t.cash = 0;
    }
  }
}

/** Sharks hunt: each pairs with a rival who would still trust it (Honest first). */
/** Rival income grows slower than the fee (pdExp < 1), so winter squeezes everyone. */
export function pdScale(fee) {
  return Math.pow(fee, BAL.pdExp) * Math.pow(8, 1 - BAL.pdExp);
}

function extraPairs(st, list, r) {
  const out = [];
  const taken = new Set();
  for (const a of r.shuffle(list.filter((t) => TYPES[t.type].extraRounds))) {
    const prey = r.shuffle(list.filter((b) => b !== a && !taken.has(b.id) && !TYPES[b.type].extraRounds));
    const trusting = prey.filter((b) => decide(TYPES[b.type].strat, st.pair[`${b.id},${a.id}`], () => 0.99) === 'fair');
    // Aggressive, not all-knowing: half the time it just grabs whoever is near.
    const b = (r.chance(BAL.preyChance) && trusting[0]) || prey[0];
    if (!b) continue;
    taken.add(b.id);
    out.push(a, b);
  }
  return out;
}

/** Continue the night after a pending bankruptcy was resolved (loan taken or refused). */
export function settleWeekEnd(st) {
  const p = player(st);
  const rules = rulesOf(st);
  st.pendingBust = null;
  p.worth = netWorth(st, p);
  if (p.worth > st.stats.bestWorth) {
    st.stats.bestWorth = p.worth;
    st.stats.bestWeek = st.week;
  }
  const left = aliveRivals(st);
  if (p.bankrupt) {
    st.result = { win: false, reason: 'bust', place: alive(st).length + 1, week: st.week };
  } else if (!left.length) {
    st.result = { win: true, reason: 'last', place: 1, week: st.week };
  } else if (st.week >= rules.weeks) {
    const ranked = alive(st).sort((a, b) => b.worth - a.worth);
    const place = ranked.indexOf(p) + 1;
    st.result = { win: place === 1, reason: 'richest', place, week: st.week };
  }
  if (st.result) st.phase = 'over';
  return st;
}

/** You can't pay: go bankrupt (the UI may offer the Moneylender first). */
export function playerBust(st) {
  const p = player(st);
  p.bankrupt = true;
  p.outWeek = st.week;
  st.ledger.push({ kind: 'youBust' });
  return settleWeekEnd(st);
}

/** Moneylender (rewarded ad): cover this fee plus a cushion; repay +20% within 8 weeks. */
export function takeLoan(st) {
  if (!st.pendingBust || !st.pendingBust.canLoan) return false;
  const p = player(st);
  const amount = st.pendingBust.short + BAL.loanCushion;
  p.cash += amount;
  p.cash -= st.pendingBust.fee;
  st.stats.feesPaid += st.pendingBust.fee;
  if (st.wk) st.wk.fee += st.pendingBust.fee;
  st.lenderUsed = true;
  st.loan = { amount, owe: Math.round(amount * (1 + BAL.loanRate)), due: st.week + BAL.loanWeeks };
  st.ledger.push({ kind: 'loan', amount, owe: st.loan.owe, due: st.loan.due });
  return settleWeekEnd(st);
}

export function repayLoan(st) {
  const p = player(st);
  if (!st.loan || p.cash < st.loan.owe) return false;
  p.cash -= st.loan.owe;
  st.loan = null;
  return true;
}

/** Trusted forecast (rewarded ad): next week's forecast becomes the truth. */
export function trustForecast(st) {
  if (!st.forecast) return false;
  st.forecast.shown = st.schedule[st.forecast.week] || null;
  st.forecast.correct = true;
  st.forecast.trusted = true;
  return true;
}

/** Standings for the night row: alive first by worth, then the bankrupt by exit week. */
export function standings(st) {
  return [...st.traders].sort((a, b) => {
    if (a.bankrupt !== b.bankrupt) return a.bankrupt ? 1 : -1;
    if (a.bankrupt) return b.outWeek - a.outWeek;
    return b.worth - a.worth;
  });
}

/** Run one whole week with a decision callback (the simulator and tests use this). */
export function playWeek(st, decideFn) {
  startWeek(st);
  if (st.result) return st;
  openDay(st);
  decideFn(st);
  endDay(st);
  if (st.pendingBust) playerBust(st);
  return st;
}
