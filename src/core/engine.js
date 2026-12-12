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
  NAME_POOLS, SITCOM_POOL, METHOD_IDS, methodsAt, senseOf,
} from './data.js';
import { decide, remember, newMemory } from './strategy.js';

export const SAVE_VERSION = 4;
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
export function newGame({ level = 1, picks, seed = Date.now(), bonus = 0, avoidNames = [] }) {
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
    stats: {
      cheats: 0, caught: 0, fair: 0, shorted: 0, refused: 0, bestWorth: 0, bestWeek: 0, trades: 0, inspected: 0, exposed: 0, tagsRight: 0, tagsWrong: 0, dealGain: 0, feesPaid: 0,
      confronts: 0, refunds: 0, witnessed: 0, loansGiven: 0, loansBack: 0, tips: 0, pitched: 0, bought: 0,
      m: Object.fromEntries(METHOD_IDS.map((m) => [m, { n: 0, caught: 0, extra: 0 }])),
    },
    heat: 0, // reputation: 0 spotless .. BAL.heatMax notorious
    later: [], // things that come out next week: duds, unpaid debts, credit
    grievances: [], // tonight: rivals caught cheating you, to confront
    watch: 0, // the lane counts you closer until this week (after a catch)
    perks: {}, // cart, counter: bought upgrades; crier: week last used
    fc: { right: 0, total: 0 }, // the forecast's track record this level
    shake: null, // { week, kind, done }: the mid-season shake-up
    gossipWeek: 0,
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

  // Rivals: names and looks shuffled onto types every run.
  const types = rollTypes(rules, r);
  const names = dealNames(rules.rivals, r, avoidNames);
  const looks = r.shuffle(RIVAL_LOOKS).slice(0, rules.rivals).map((l, i) => ({ ...l, ...names[i] }));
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
  const lastSeen = {};
  for (let w = 2; w <= rules.weeks + 1; w++) {
    if (w - lastAt >= 3 && r.chance(rules.eventChance)) {
      // The same event never comes twice within a season.
      const fresh = pool.filter((id) => !(lastSeen[id] && w - lastSeen[id] < 13));
      if (!fresh.length) continue;
      const id = r.pick(fresh);
      st.schedule[w] = id;
      lastSeen[id] = w;
      lastAt = w;
    }
  }
  // Long levels: one shake-up past the middle (a newcomer, a guild audit or a crash).
  if (rules.weeks >= 26) st.shake = { week: Math.round(rules.weeks * BAL.shakeAt), kind: null, done: false };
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
  for (const t of st.traders) t.startWorth = netWorth(st, t);
  return st;
}

/** Does event id visibly do something in this game (moves one of its goods, or the fee)? */
export function eventMatters(st, id) {
  const e = EVENTS[id];
  if (e.fee) return true;
  if (e.ratWheat) return st.goods.includes('wheat');
  return Object.keys(e.fx).some((g) => st.goods.includes(g)) || !!e.allFx;
}

/**
 * n names: at most one from the sitcom-style pool, the rest dealt round robin
 * from the others (pools and names shuffled). Names in `avoid` (last level's
 * cast) are used only if nothing else is left.
 */
export function dealNames(n, r, avoid = []) {
  const fresh = (pool) => r.shuffle(pool.filter((x) => !avoid.includes(x.name))).concat(r.shuffle(pool.filter((x) => avoid.includes(x.name))));
  const others = r.shuffle(NAME_POOLS.filter((_, i) => i !== SITCOM_POOL).map(fresh));
  const sitcom = fresh(NAME_POOLS[SITCOM_POOL]);
  const out = [];
  if (r.chance(0.7)) out.push(sitcom[0]);
  for (let i = 0; out.length < n && i < 100; i++) {
    const pick = others[i % others.length][Math.floor(i / others.length)];
    if (pick && !out.includes(pick)) out.push(pick);
  }
  return r.shuffle(out.slice(0, n));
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
    intro: look.intro || '',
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
    cut: 0, // you cut them off until this week
    shamed: 0, // you spread the word: their trade suffers until this week
    known: [], // true things you've heard about them (tips, gossip): they shape the odds you see
    lane: [], // weeks you saw or heard of them cheating another stall
    sour: 0, // found your duds: cheats you until this week
    fairRun: 0, // fair deals since their trust last rose
    partner: false, // the Honest, after enough fair deals with you
    lastOffer: '', // what they last offered (no near-identical repeat)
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
/** What the market pays you: a little more once you own the bigger cart. */
export const sellOf = (st, g) => (st.perks && st.perks.cart ? Math.max(bidOf(st, g), Math.floor(priceOf(st, g) * (BAL.sellSpread + BAL.cartSpread))) : bidOf(st, g));

export function stockValue(st, t) {
  let v = 0;
  for (const [g, q] of Object.entries(t.stock)) v += q * priceOf(st, g);
  return v;
}
/** Goods valued at what the market pays today (so selling never lowers your worth). */
export function holdValue(st, t) {
  let v = 0;
  for (const [g, q] of Object.entries(t.stock)) if (q > 0) v += q * bidOf(st, g);
  return v;
}
export function netWorth(st, t) {
  const debt = t.isPlayer && st.loan ? st.loan.owe : 0;
  return Math.round(t.cash + holdValue(st, t) - debt + investedOf(st, t) + lentOf(st, t) - borrowedOf(st, t));
}
/** What you paid for upgrades you still own (counted in your worth, not lost). */
export function investedOf(st, t) {
  if (!t.isPlayer || !st.perks) return 0;
  return (st.perks.cartPaid || 0) + (st.perks.counterPaid || 0);
}
/** Coins you've lent to rivals and not had back yet (counted as owed to you). */
export function lentOf(st, t) {
  if (!t.isPlayer || !st.later) return 0;
  return st.later.reduce((a, it) => a + (it.kind === 'loanBack' ? it.lent : 0), 0);
}
/** Coins a rival owes you. */
function borrowedOf(st, t) {
  if (t.isPlayer || !st.later) return 0;
  return st.later.reduce((a, it) => a + (it.kind === 'loanBack' && it.rival === t.id ? it.lent : 0), 0);
}

export function feeThisWeek(st, week = st.week) {
  const base = feeFor(rulesOf(st), Math.max(1, week));
  return eventsAt(st, week).some((e) => EVENTS[e].fee) ? base * 2 : base;
}

/** The guild levy: whoever clearly leads pays a share of their lead over the next stall. */
export function levyOf(st, t) {
  if (st.week <= BAL.levyFrom || t.bankrupt) return 0;
  const w = t.worth ?? netWorth(st, t);
  const others = alive(st).filter((x) => x !== t).map((x) => x.worth ?? netWorth(st, x));
  if (!others.length) return 0;
  const second = Math.max(...others);
  if (w <= second * BAL.leadBy) return 0;
  return Math.max(1, Math.round((w - second) * BAL.levyRate));
}
/** How far trader t leads the next stall, in coins (0 when not leading). */
export function leadOf(st, t) {
  const others = alive(st).filter((x) => x !== t).map((x) => x.worth || 0);
  return others.length ? Math.max(0, (t.worth || 0) - Math.max(...others)) : 0;
}
/** What trader t pays tonight: the stall fee plus their levy. */
export function feeOf(st, t, week = st.week) {
  return feeThisWeek(st, week) + levyOf(st, t);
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
  st.grievances = [];
  st.heat = Math.max(0, Math.round((st.heat - BAL.heatDecay) * 100) / 100);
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

  // Forgiving types slowly warm back up to you; warmth fades if you stop dealing.
  if (week % BAL.forgiveWeeks === 0) {
    for (const t of aliveRivals(st)) if (t.trust < 0 && TYPES[t.type].forgive) t.trust++;
  }
  // Warmth fades with rivals you haven't dealt with for a while.
  for (const t of aliveRivals(st)) {
    if (t.trust > 1 && week - (t.lastDeal || 0) >= BAL.fadeWeeks) {
      t.trust--;
      t.lastDeal = week;
    }
  }
  // Was last week's forecast right?
  if (st.forecast && st.forecast.week === week && week > 1) {
    const actual = st.schedule[week] || null;
    st.fc.total++;
    // Right if it named what came, or an event that was already on and still is.
    const right = st.forecast.shown === actual || (!actual && !!st.forecast.shown && eventsAt(st, week).includes(st.forecast.shown));
    if (right) st.fc.right++;
    st.fcMiss = right ? null : { said: st.forecast.shown, came: actual };
    // A miss isn't a lie out of thin air: a weak version of what it promised still blows through.
    st.whisper = !right && st.forecast.shown && !eventsAt(st, week).includes(st.forecast.shown) ? { id: st.forecast.shown, week } : null;
  } else {
    st.fcMiss = null;
    st.whisper = null;
  }
  // The mid-season shake-up.
  shakeUp(st, r);

  // Prices.
  st.prevPrices = { ...st.prices };
  for (const g of st.goods) {
    let target = targetMult(st, g, week, events);
    if (st.whisper && st.whisper.week === week) {
      const e = EVENTS[st.whisper.id];
      const fx = e.fx[g] ?? e.allFx;
      if (fx) target *= 1 + (fx - 1) * BAL.whisper;
    }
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
    // A wrong call never names something already under way (that would read as "no plague" mid-plague).
    const on = eventsAt(st, week + 1);
    const pool = (rules.events || Object.keys(EVENTS)).filter((id) => id !== truth && !on.includes(id));
    shown = truth && r.chance(0.5) ? null : r.pick(pool);
  }
  st.forecast = { week: week + 1, shown, correct, sure: rules.forecast, trusted: rules.forecast >= 1 };

  // Rivals move in the market (Hoarder, Panic Seller, everyone's cash).
  rivalMarket(st, r);
  rollHappening(st, r);
  if (st.tip) {
    const t = st.traders[st.tip.rival];
    if (!t.known.includes(st.tip.trait)) t.known.push(st.tip.trait);
  }
  st.fcRecord = { right: st.fc.right, total: st.fc.total };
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
    st.tip = { rival: t.id, trait: tipTrait(t, r, st.level) };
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

/**
 * A true thing the town says about a rival: how closely they count, how they
 * deal, their favourite trick, or what they're sharp (or blind) to.
 */
export function tipTrait(t, r, level = 1) {
  const type = TYPES[t.type];
  const counts = type.catch >= 0.6 ? 'alert' : type.catch <= 0.25 ? 'careless' : 'checks';
  const deals = type.strat === 'fair' ? 'straight' : ['cheat', 'mostly', 'random', 'sniffer'].includes(type.strat) ? 'crooked' : 'mirror';
  const opts = [counts, deals];
  const ms = methodsAt(level);
  if (ms.length > 1) {
    if (type.strat !== 'fair' && ms.includes(type.fav) && type.fav !== 'light') opts.push(`fav:${type.fav}`);
    const sharp = ms.filter((m) => m !== 'light').map((m) => [m, senseOf(t.type, m)]).sort((a, b) => b[1] - a[1]);
    if (sharp[0][1] >= 0.6) opts.push(`sharp:${sharp[0][0]}`);
    const blind = sharp[sharp.length - 1];
    if (blind[1] <= 0.2) opts.push(`blind:${blind[0]}`);
  }
  return r.pick(opts);
}

/**
 * Past the middle of a long level something shakes the lane up: a newcomer
 * takes an empty stall, the guild audits everyone's cash, or the leader's
 * biggest holding crashes. Announced a week ahead (st.shake.soon).
 */
function shakeUp(st, r) {
  const sh = st.shake;
  if (!sh || sh.done) return;
  if (st.week === sh.week - 1) {
    const empty = st.traders.some((t) => !t.isPlayer && t.bankrupt);
    sh.kind = empty && r.chance(0.6) ? 'newcomer' : r.chance(0.5) ? 'audit' : 'crash';
    sh.soon = true;
    return;
  }
  if (st.week !== sh.week) return;
  sh.done = true;
  sh.soon = false;
  const rules = rulesOf(st);
  if (sh.kind === 'newcomer') {
    const slot = st.traders.find((t) => !t.isPlayer && t.bankrupt);
    if (!slot) sh.kind = 'audit';
    else {
      const used = st.traders.map((t) => t.name);
      const name = dealNames(12, r, used).find((x) => !used.includes(x.name)) || { name: 'Newt', intro: 'New in town.' };
      const type = r.pick(typePool(st));
      const goods = r.shuffle(rules.catalog).slice(0, rules.pick);
      const fresh = makeTrader(slot.id, { ...RIVAL_LOOKS[slot.id % RIVAL_LOOKS.length], prop: slot.prop, color: slot.color, ...name }, type, goods, false);
      const worths = aliveRivals(st).map((t) => t.worth).sort((a, b) => a - b);
      fresh.cash = Math.round((worths[Math.floor(worths.length / 2)] || 150) * 0.5);
      fresh.wanted = r.shuffle(rules.catalog.filter((g) => !goods.includes(g))).slice(0, 2);
      fresh.premium = Math.round(r.range(BAL.wantPremium[0], BAL.wantPremium[1]) * 100) / 100;
      fresh.startWorth = netWorth(st, fresh);
      fresh.worth = fresh.startWorth;
      fresh.isNew = st.week;
      st.traders[slot.id] = fresh;
      for (const a of st.traders) {
        if (a.isPlayer || a.id === fresh.id) continue;
        st.pair[`${a.id},${fresh.id}`] = newMemory();
        st.pair[`${fresh.id},${a.id}`] = newMemory();
      }
      st.ledger.push({ kind: 'newcomer', rival: fresh.id });
      sh.rival = fresh.id;
      return;
    }
  }
  if (sh.kind === 'audit') {
    // The guild takes a share of everyone's cash; a shady name pays double.
    const p = player(st);
    let yours = 0;
    for (const t of alive(st)) {
      const share = t.isPlayer && repBand(st.heat) >= 2 ? 0.2 : 0.1;
      const take = Math.round(t.cash * share);
      t.cash -= take;
      if (t.isPlayer) yours = take;
    }
    st.ledger.push({ kind: 'audit', paid: yours, doubled: repBand(st.heat) >= 2 });
    void p;
    return;
  }
  // Crash: whatever the leader holds most of (by value) halves for two weeks.
  const leader = alive(st).sort((a, b) => b.worth - a.worth)[0];
  const g = Object.keys(leader.stock).filter((x) => leader.stock[x] > 0 && !GOODS[x].unique).sort((a, b) => leader.stock[b] * priceOf(st, b) - leader.stock[a] * priceOf(st, a))[0] || r.pick(rules.catalog);
  st.crash = { good: g, until: st.week + 1 };
  st.mult[g] = Math.min(st.mult[g], 0.5);
  st.prices[g] = Math.max(1, Math.round(GOODS[g].base * st.mult[g]));
  sh.good = g;
  st.ledger.push({ kind: 'crash', good: g, leader: leader.id });
}

/** Your reputation band 0 (spotless) .. 4 (notorious). */
export const repBand = (h) => (h < 1 ? 0 : h < 3 ? 1 : h < 5 ? 2 : h < 7 ? 3 : 4);
function addHeat(st, d) {
  st.heat = Math.round(clamp(st.heat + d, 0, BAL.heatMax) * 100) / 100;
}
/** A partner learns, late, that a deal it thought fair was a cheat (no new deal counted). */
function rememberLate(mem) {
  mem.last = 'cheat';
  mem.grudge = true;
  mem.consec++;
  if (mem.sniff >= 2) mem.punished = true;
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
  const fee = feeThisWeek(st);
  for (const t of chosen) {
    let o = null;
    // One-offs now and then: a plea for a loan, a tip for sale, a bulk order.
    const early = st.level === 1 && st.week <= 2;
    if (early) o = null;
    else if (t.cash < fee * 2 && (t.worth || 0) >= fee * 5 && p.cash >= fee * 2 && r.chance(BAL.loanChance)) o = loanOffer(st, t, r);
    else if (r.chance(BAL.tipChance) && aliveRivals(st).length > 2) o = tipOffer(st, t, r);
    const lesson = st.level === 1 && st.week === 1 && t.type === 'shark';
    const avoid = new Set(st.offers.map((x) => x.give.good));
    if (!o) o = buildOffer(st, t, r, { bulk: !early && r.chance(BAL.bulkChance), lesson, avoid });
    if (!o && !early) o = buildOffer(st, t, r, { avoid });
    if (!o && !early) o = buildOffer(st, t, r, {});
    if (o) st.offers.push(o);
  }
  // Never a dead day: someone always comes by.
  if (!st.offers.length) {
    for (const t of r.shuffle(aliveRivals(st).filter((x) => !chosen.includes(x) && !(x.cut > st.week)))) {
      const o = buildOffer(st, t, r, {}) || buildOffer(st, t, r, { small: true });
      if (o) {
        st.offers.push(o);
        break;
      }
    }
  }
  // Still nobody (the lane is running dry): a buyer or peddler comes to town instead.
  if (!st.offers.length && !st.special) {
    const mine = Object.keys(p.stock).filter((g) => p.stock[g] > 0 && !GOODS[g].unique);
    const sellable = st.goods.filter((g) => !GOODS[g].unique);
    st.special = mine.length
      ? { kind: 'buyer', good: r.pick(mine), left: BAL.specialQty, mult: BAL.specialUp }
      : { kind: 'peddler', good: r.pick(sellable), left: BAL.specialQty, mult: BAL.specialDown };
  }
  return st;
}

/** What t means to do to you this time: soured Echoes and leader-hunting Sharks always cheat. */
function planOf(st, t, r) {
  const type = TYPES[t.type];
  if (t.sour > st.week) return 'cheat';
  if (type.strat === 'mostly' && isLeader(st)) return 'cheat';
  return decide(type.strat, t.mem, r.next);
}

/** A rival short of cash asks to borrow; they pay back with interest in a few weeks (if they mean to). */
function loanOffer(st, t, r) {
  const p = player(st);
  const fee = feeThisWeek(st);
  const amt = Math.min(Math.round(fee * r.range(1.5, 2.5)), Math.floor(p.cash * 0.5));
  if (amt < 4) return null;
  return {
    id: ++st.offerSeq, rival: t.id, kind: 'loan',
    give: { good: COINS, qty: Math.round(amt * (1 + BAL.loanRate)) },
    want: { good: COINS, qty: amt },
    plan: planOf(st, t, r), later: true, tell: false, called: false, answer: null,
  };
}

/** A rival sells you a true thing about another rival. */
function tipOffer(st, t, r) {
  const target = r.pick(aliveRivals(st).filter((x) => x !== t));
  if (!target) return null;
  const price = Math.round(BAL.tipPrice[0] + BAL.tipPrice[1] * feeThisWeek(st));
  if (player(st).cash < price) return null;
  return {
    id: ++st.offerSeq, rival: t.id, kind: 'tip', target: target.id, trait: tipTrait(target, r, st.level),
    give: { good: COINS, qty: 0 }, want: { good: COINS, qty: price }, plan: 'fair', tell: false, called: false, answer: null,
  };
}

function visitWeight(st, t, tense) {
  const type = TYPES[t.type];
  if (t.cut > st.week) return 0;
  let w = type.visit * (t.partner ? 1.3 : 1);
  if (t.trust <= -2) {
    // Most stop coming. Anyone who means to cheat you still drops by.
    const plan = decide(type.strat, t.mem, () => 0.4);
    w *= plan === 'cheat' ? 0.6 : 0;
  } else if (t.trust === -1) w *= 0.5;
  else w *= 1 + 0.15 * t.trust;
  if (type.panics && tense) w *= 2;
  if (type.strat === 'mostly' && isLeader(st)) w *= BAL.sharkHunt; // Sharks go for the leader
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
  if (opts.sell) return pitchOffer(st, t, r, opts.sell);
  let stake = (BAL.dealBase + BAL.dealK * feeFor(rulesOf(st), st.week)) * r.range(0.8, 1.3) * (opts.bulk ? 2 : 1);
  if (opts.small) stake = Math.min(stake, p.cash * 0.8); // a small deal you can afford

  // What they ask of you.
  // Not the same deal as last time.
  const lastWant = t.lastOffer.split('>')[1];
  let have = Object.keys(p.stock).filter((g) => p.stock[g] > 0 && g !== opts.give && !GOODS[g].unique);
  if (have.length > 1) have = have.filter((g) => g !== lastWant);
  const wantedHave = have.filter((g) => t.wanted.includes(g));
  let want;
  let premium = false;
  if (wantedHave.length && (opts.give || r.chance(0.8))) {
    want = r.pick(wantedHave);
    premium = true;
  } else if (have.length && r.chance(opts.give ? 0.7 : 0.5)) {
    want = r.pick(have);
  } else if (p.cash >= (opts.small ? 3 : 8)) {
    want = COINS;
  } else if (have.length) {
    want = r.pick(have);
  } else return null;

  let gen = (type.gen + (rulesOf(st).genBonus || 0) + BAL.genShift + (t.partner ? BAL.partnerGen : 0) + (opts.bulk ? 0.05 : 0)) * (1 + 0.04 * t.trust) * r.range(0.92, 1.08);
  if (!premium) gen *= 0.88;
  if (type.panics && tense) gen = Math.max(gen, 1.45);
  if (opts.give && GOODS[opts.give].unique) gen = 0.92;
  if (opts.give) gen *= 0.95; // you asked: they hold the cards
  gen *= 1 - BAL.heatGen * st.heat; // word gets around: worse offers for a known cheat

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
    const lastGive = t.lastOffer.split('>')[0];
    let options = Object.keys(t.stock).filter((g) => t.stock[g] > 0 && g !== want && !GOODS[g].unique && !t.wanted.includes(g));
    if (options.length > 1) options = options.filter((g) => g !== lastGive);
    // Not what someone else already offered today.
    if (opts.avoid && options.some((g) => !opts.avoid.has(g))) options = options.filter((g) => !opts.avoid.has(g));
    // Straight traders don't dump a good they know is about to crash on you.
    if (!['mostly', 'cheat', 'random'].includes(type.strat) && options.some((g) => forecastMult(st, g) > 0.75)) options = options.filter((g) => forecastMult(st, g) > 0.75);
    let fits = options
      .map((g) => ({ g, q: Math.round(targetValue / priceOf(st, g)) }))
      .filter((x) => x.q >= 1 && x.q <= t.stock[x.g] && x.q <= (opts.bulk ? 28 : 14));
    // Running low late in the year: they offer what they have left.
    if (!fits.length && opts.small) fits = options.map((g) => ({ g, q: Math.min(t.stock[g], 14) })).filter((x) => x.q >= 1);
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

  const ms = methodsOf(st);
  // Level 4+: some pay coins next week instead, for a little extra (credit).
  let later = false;
  if (ms.includes('iou') && give === COINS && want !== COINS && r.chance(BAL.creditChance)) {
    later = true;
    giveQty = Math.round(giveQty * BAL.creditPremium);
  }
  // Level 1, week 1: the Shark always shows its teeth (the lesson).
  const plan = opts.lesson ? 'cheat' : planOf(st, t, r);
  // How they mean to cheat you, if they do.
  let theirMethod = null;
  let theirSub = null;
  if (plan === 'cheat') {
    if (later) theirMethod = 'iou';
    else {
      const can = ms.filter((m) => m !== 'iou' && rivalCan(st, t, m, give, giveQty));
      theirMethod = can.includes(type.fav) && r.chance(0.6) ? type.fav : can.length ? r.pick(can) : 'light';
      if (theirMethod === 'swap') theirSub = rivalSwapGood(st, t, give, giveQty);
    }
  }
  // A tell: some types look shifty when they mean to cheat; nervous ones look shifty anyway.
  const tell = plan === 'cheat' ? r.chance(type.tell) : r.chance(type.fidget);
  t.lastOffer = `${give}>${want}`;

  return {
    id: ++st.offerSeq,
    rival: t.id,
    // A bulk order has to look like one: only big deals wear the ribbon.
    kind: opts.bulk && wantQty >= 4 ? 'bulk' : 'trade',
    give: { good: give, qty: giveQty },
    want: { good: want, qty: wantQty },
    plan,
    theirMethod,
    theirSub,
    later,
    tell,
    called: !!opts.give,
    answer: null,
  };
}

/**
 * You pitch your own goods: the rival names a price in coins (more for goods
 * they want), up to what they can pay. Their side can still be crooked.
 */
function pitchOffer(st, t, r, sell) {
  const p = player(st);
  const type = TYPES[t.type];
  const g = sell.good;
  const qty = Math.min(sell.qty, p.stock[g] || 0);
  if (qty < 1 || !GOODS[g]) return null;
  const wants = t.wanted.includes(g);
  const rate = (wants ? t.premium * 0.95 : 0.82) * (1 + 0.03 * t.trust) * (1 - BAL.heatGen * st.heat) * r.range(0.95, 1.05);
  // Short of cash, they buy fewer at the same rate rather than lowball you.
  const unit = priceOf(st, g) * rate;
  const can = Math.max(0, t.cash - feeThisWeek(st));
  const q = Math.min(qty, Math.floor(can / Math.max(1, unit)));
  if (q < 1) return null;
  const coins = Math.round(q * unit);
  const plan = planOf(st, t, r);
  const tell = plan === 'cheat' ? r.chance(type.tell) : r.chance(type.fidget);
  return {
    asked: qty, wants,
    id: ++st.offerSeq, rival: t.id, kind: 'pitch',
    give: { good: COINS, qty: coins }, want: { good: g, qty: q },
    plan, theirMethod: plan === 'cheat' ? 'light' : null, theirSub: null, later: false, tell, called: true, answer: null,
  };
}

/** Ways of cheating this level allows (one in level 1, one more per level to 4). */
export const methodsOf = (st) => methodsAt(st.level);

function rivalCan(st, t, m, give, qty) {
  if (m === 'light') return true;
  if (m === 'water') return give !== COINS && qty >= 2;
  if (m === 'swap') return !!rivalSwapGood(st, t, give, qty);
  return false;
}
function rivalSwapGood(st, t, give, qty) {
  if (give === COINS) return null;
  const pg = priceOf(st, give);
  const opts = Object.keys(t.stock).filter((g) => g !== give && !GOODS[g].unique && t.stock[g] >= qty && priceOf(st, g) <= pg * BAL.swapMax);
  return opts.sort((a, b) => priceOf(st, a) - priceOf(st, b))[0] || null;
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

/** Everything but the type: their mood, how much is missing (light sack), the method, your reputation. */
export function methodMult(st, t, o, m = 'light') {
  const mood = BAL.trustCatch[clamp(t.trust, -3, 3) + 3];
  const size = m === 'light' ? clamp(shortShare(o.want.qty) / BAL.shortRef, 0.75, 1.3) : 1;
  return mood * size * laneMult(st, t);
}

/**
 * Everything the whole lane adds, all of it visible: your reputation, a recent
 * catch (they're watching you), how often you've cheated this rival before, and
 * being the leader.
 */
export function laneMult(st, t) {
  let k = 1 + BAL.heatCatch * st.heat;
  if (st.watch > st.week) k *= BAL.watchCatch;
  const mine = t.history.filter((h) => h.you === 'cheat').length;
  k *= Math.min(BAL.wiseMax, 1 + BAL.wiseK * mine);
  if (isLeader(st)) k *= BAL.leaderCatch;
  return k;
}

/** Are you clearly ahead (10%+ over the next stall)? */
export function isLeader(st) {
  const p = player(st);
  const others = aliveRivals(st).map((t) => t.worth || 0);
  return others.length > 0 && (p.worth || 0) > Math.max(...others) * 1.1;
}

/** Per-check chance for one way of cheating. Duds get a chance every week for waterWeeks weeks. */
function senseChance(st, ty, t, o, m) {
  let base = senseOf(ty, m) * methodMult(st, t, o, m);
  if (m === 'water') {
    // Duds turn up when they use the goods, however much they like you.
    base = senseOf(ty, m) * Math.max(BAL.waterFloor, BAL.trustCatch[clamp(t.trust, -3, 3) + 3]) * laneMult(st, t);
    const week = clamp(base * BAL.waterSense, 0.01, 0.9);
    return 1 - Math.pow(1 - week, BAL.waterWeeks);
  }
  return base;
}

/** The true chance rival t catches you cheating offer o by method m (uses the hidden type). */
export function catchChance(st, t, o, m = 'light') {
  return clamp(senseChance(st, t.type, t, o, m), 0.03, 0.95);
}

/** Duds a watered-down delivery of q hides in the count. */
export const waterKept = (q) => Math.max(1, Math.floor(q * BAL.waterKeep));

/** The good a switcheroo hands over instead: your cheapest one with enough stock, worth at most swapMax. */
export function swapGood(st, o) {
  if (o.want.good === COINS) return null;
  const p = player(st);
  const pw = priceOf(st, o.want.good);
  const opts = Object.keys(p.stock).filter((g) => g !== o.want.good && !GOODS[g].unique && (p.stock[g] || 0) >= o.want.qty && priceOf(st, g) <= pw * BAL.swapMax);
  return opts.sort((a, b) => priceOf(st, a) - priceOf(st, b))[0] || null;
}

/** Can you cheat offer o this way? */
export function canMethod(st, o, m) {
  if (!methodsOf(st).includes(m) || o.kind === 'loan' || o.kind === 'tip') return false;
  if (m === 'light') return o.want.qty >= 2;
  if (m === 'water') return o.want.good !== COINS && o.want.qty >= 2;
  if (m === 'swap') return !!swapGood(st, o);
  return m === 'iou';
}

/** What a cheat by method m hands over: { good, qty } (iou: nothing). */
export function cheatSend(st, o, m) {
  const q = o.want.qty;
  if (m === 'light') return { good: o.want.good, qty: cheatQty(q) };
  if (m === 'water') return { good: o.want.good, qty: q - waterKept(q) };
  if (m === 'swap') return { good: swapGood(st, o), qty: q };
  return { good: o.want.good, qty: 0 };
}

/**
 * What the player sees for each way of cheating offer o: whether it's possible,
 * the catch risk (visible info only), coins kept if it works, coins lost if caught.
 */
export function cheatOptions(st, o) {
  const t = st.traders[o.rival];
  const pw = priceOf(st, o.want.good);
  const pg = priceOf(st, o.give.good);
  return methodsOf(st).map((m) => {
    if (!canMethod(st, o, m)) return { method: m, ok: false };
    const send = cheatSend(st, o, m);
    const keep = Math.round(o.want.qty * pw - send.qty * priceOf(st, send.good));
    const risk = riskEstimate(st, t, o, m);
    let lose;
    if (m === 'water') lose = Math.round(waterKept(o.want.qty) * pw * BAL.waterFine);
    else if (m === 'iou') lose = Math.round(o.want.qty * pw * BAL.iouFine);
    else {
      const share = (send.qty * priceOf(st, send.good)) / (o.want.qty * pw);
      lose = Math.round((o.give.qty - Math.floor(o.give.qty * share * BAL.caughtPay)) * pg);
    }
    return { method: m, ok: true, risk, band: riskBand(risk), keep, lose, send };
  });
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
  return replay(st, t).odds;
}

/** Nights you saw or heard of t cheating another stall lately. */
export const laneCount = (st, t) => (t.lane || []).filter((w) => st.week - w <= BAL.laneMemory).length;

/** Replay your record with t against every type: { odds: {type: p}, next: {type: chance they cheat next} }. */
function planProb(strat, mem) {
  if (strat === 'random') return 0.5;
  if (strat === 'mostly') return 0.8;
  return decide(strat, mem, () => 0.5) === 'cheat' ? 0.95 : 0.05;
}

function replay(st, t) {
  const pool = typePool(st);
  const w = {};
  const next = {};
  let sum = 0;
  for (const ty of pool) {
    const type = TYPES[ty];
    let like = 1;
    const mem = newMemory();
    for (const h of t.history) {
      // Their move: deterministic types say 0 or 1 (softened), the Dice 0.5, the Shark 0.8.
      const plan = planProb(type.strat, mem);
      like *= h.them === 'cheat' ? plan : 1 - plan;
      // Did they look shifty?
      if (h.tell != null) {
        const lt = h.them === 'cheat' ? (h.tell ? type.tell : 1 - type.tell) : h.tell ? type.fidget : 1 - type.fidget;
        like *= Math.max(0.02, lt);
      }
      // Did they catch your cheat (or come to collect)?
      if (h.you === 'cheat' && !h.pending) {
        const c = clamp(senseOf(ty, h.method || 'light') * (h.m || 1), 0.03, 0.95);
        like *= h.caught ? c : 1 - c;
      }
      if (!h.noDeal && !h.pending) remember(mem, h.seen || (h.caught ? 'cheat' : 'fair'), h.them);
    }
    // What you've heard about them (true tips and paid gossip) rules types in or out.
    for (const k of t.known || []) like *= fitsTrait(ty, k) ? 1 : 0.03;
    // Cheats you saw or heard of in the lane count against them too.
    const lane = laneCount(st, t);
    if (lane) like *= Math.pow(BAL.laneRate[type.strat] ?? 0.3, Math.min(lane, 4));
    w[ty] = like;
    sum += like;
    let nx = planProb(type.strat, mem);
    if (t.sour > st.week && ['echo', 'tf2t'].includes(type.strat)) nx = 0.95;
    if (type.strat === 'mostly' && isLeader(st)) nx = 0.95;
    next[ty] = Math.min(0.97, Math.max(0.03, nx));
  }
  for (const ty of pool) w[ty] = sum > 0 ? w[ty] / sum : 1 / pool.length;
  if (t.tag && t.tag.ok) {
    for (const ty of pool) w[ty] = ty === t.type ? 1 : 0;
  }
  return { odds: w, next };
}

/** The catch risk the Cheat buttons show: only from what you can see (record, their mood, the shortfall, your name). */
export function riskEstimate(st, t, o, m = 'light') {
  const odds = typeOdds(st, t);
  let x = 0;
  for (const [ty, pr] of Object.entries(odds)) x += pr * clamp(senseChance(st, ty, t, o, m), 0.03, 0.95);
  return clamp(x, 0.03, 0.95);
}

/** Is a type consistent with a true thing you heard about a rival? */
function fitsTrait(ty, trait) {
  const type = TYPES[ty];
  if (trait === 'alert') return type.catch >= 0.6;
  if (trait === 'careless') return type.catch <= 0.25;
  if (trait === 'checks') return type.catch > 0.25 && type.catch < 0.6;
  if (trait === 'straight') return type.strat === 'fair';
  if (trait === 'crooked') return ['cheat', 'mostly', 'random', 'sniffer'].includes(type.strat);
  if (trait === 'mirror') return !['fair', 'cheat', 'mostly', 'random', 'sniffer'].includes(type.strat);
  const [k, m] = trait.split(':');
  if (k === 'fav') return type.fav === m && type.strat !== 'fair';
  if (k === 'sharp') return senseOf(ty, m) >= 0.6;
  if (k === 'blind') return senseOf(ty, m) <= 0.2;
  return true;
}

/** How likely t means to cheat you on offer o, from your record and whether they look shifty. */
export function shortOdds(st, t, o) {
  const { odds, next } = replay(st, t);
  let num = 0;
  let den = 0;
  for (const [ty, pr] of Object.entries(odds)) {
    const type = TYPES[ty];
    const pc = next[ty];
    const lc = Math.max(0.02, o.tell ? type.tell : 1 - type.tell);
    const lf = Math.max(0.02, o.tell ? type.fidget : 1 - type.fidget);
    num += pr * pc * lc;
    den += pr * (pc * lc + (1 - pc) * lf);
  }
  return den > 0 ? clamp(num / den, 0.02, 0.98) : 0.5;
}

/** How likely t pays you back if you demand it (visible info only). */
export function refundOdds(st, t) {
  const odds = typeOdds(st, t);
  let x = 0;
  for (const [ty, pr] of Object.entries(odds)) x += pr * TYPES[ty].refund;
  return clamp(x * (t.trust >= 0 ? 1 : 0.7), 0.02, 0.98);
}

/** 'low' | 'medium' | 'high' for a risk in 0..1. */
export const riskBand = (x) => (x < 0.25 ? 'low' : x < 0.5 ? 'medium' : 'high');

/** Coins it costs to count a rival's goods before you answer. */
export const inspectCost = (st) => {
  const c = Math.max(BAL.inspectMin, Math.round(feeFor(rulesOf(st), Math.max(1, st.week)) * BAL.inspectK));
  return st.perks && st.perks.counter ? Math.max(2, Math.round(c / 2)) : c;
};
/** How often a count finds a cheat of each kind (a hired counter finds more). */
export const inspectFind = (st, m) => Math.min(0.95, (BAL.inspectFind[m] ?? 0.8) + (st.perks && st.perks.counter ? BAL.counterFind : 0));

/**
 * Count their goods before you answer. A rival planning to short you is
 * exposed and backs down: they'll hand over the full amount.
 */
export function inspect(st, offerId) {
  const o = st.offers.find((x) => x.id === offerId);
  if (!o || o.answer || o.inspected || o.later || o.kind === 'tip' || st.phase !== 'day') return false;
  const p = player(st);
  const cost = inspectCost(st);
  if (p.cash < cost) return false;
  p.cash -= cost;
  o.inspected = true;
  o.inspectCost = cost;
  st.stats.inspected++;
  st.stats.dealGain -= cost; // counting is part of dealing
  if (st.wk) st.wk.deals -= cost;
  // A quick count is a gamble: it finds most light sacks and switches, fewer duds.
  const found = o.plan === 'cheat' && rngOf(st).chance(inspectFind(st, o.theirMethod || 'light'));
  if (found) {
    o.exposed = true;
    o.exposedMethod = o.theirMethod || 'light';
    st.stats.exposed++;
    if (BAL.exposeMode === 'fix') {
      o.plan = 'fair';
      o.theirMethod = null;
      o.theirSub = null;
    }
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

/**
 * The player's answer to an offer: 'fair' | 'cheat' | 'no'. A cheat takes a
 * method (default the light sack). Your side leaves your stall now; theirs arrives at night.
 */
export function answer(st, offerId, how, method = 'light') {
  const o = st.offers.find((x) => x.id === offerId);
  if (!o || o.answer || st.phase !== 'day') return false;
  const p = player(st);
  if (how === 'cheat' && !canMethod(st, o, method)) return false;
  if (how !== 'no') {
    const g = o.want.good;
    const have = g === COINS ? p.cash : p.stock[g] || 0;
    if (have < o.want.qty) return false; // you must be able to cover the full promise
    const send = how === 'cheat' ? cheatSend(st, o, method) : { good: g, qty: o.want.qty };
    if (send.good === COINS) p.cash -= send.qty;
    else p.stock[send.good] -= send.qty;
    o.sent = send.qty;
    o.sentGood = send.good;
    if (how === 'cheat') {
      o.method = method;
      const t = st.traders[o.rival];
      o.chance = catchChance(st, t, o, method); // fixed now, for what comes out later
      o.risk = riskEstimate(st, t, o, method);
    }
  }
  o.answer = how;
  if (o.kind === 'tip' && how === 'fair') {
    const target = st.traders[o.target];
    if (!target.known.includes(o.trait)) target.known.push(o.trait);
    st.stats.tips++;
  }
  return true;
}

/** Coins promised to you by deals you said yes to today (they arrive tonight, before the fee). */
export function incomingCoins(st) {
  if (st.phase !== 'day') return 0;
  return st.offers.filter((o) => (o.answer === 'fair' || o.answer === 'cheat') && o.give.good === COINS && !o.later && o.kind !== 'tip').reduce((a, o) => a + o.give.qty, 0);
}

/** The stall fee for the next n weeks after this one. */
export function feeSchedule(st, n = 3) {
  const out = [];
  for (let w = st.week + 1; w <= Math.min(rulesOf(st).weeks, st.week + n); w++) out.push({ week: w, fee: feeThisWeek(st, w) });
  return out;
}

export function canCall(st, t) {
  return st.phase === 'day' && !st.called && !t.bankrupt && !t.isPlayer && t.trust >= -1 && !(t.cut > st.week);
}

/**
 * Call a rival over: ask for their good g, or (sell = { good, qty }) pitch
 * your own goods for coins. Returns the offer, or a reason string.
 */
export function callRival(st, rivalId, g, sell = null) {
  const t = st.traders[rivalId];
  if (!t || t.isPlayer) return 'nobody';
  if (st.called) return 'used';
  if (t.bankrupt) return 'gone';
  if (t.trust < -1 || t.cut > st.week) return 'refuses';
  if (!sell && !t.stock[g]) return 'none';
  if (sell && !(player(st).stock[sell.good] >= 1)) return 'none';
  const r = rngOf(st);
  const o = sell ? pitchOffer(st, t, r, sell) : buildOffer(st, t, r, { give: g });
  if (o && sell) st.stats.pitched++;
  if (!o) return 'nodeal'; // nothing they could ask of you: the call isn't used up
  st.called = true;
  st.offers.push(o);
  return o;
}

// ---------------------------------------------------------------------------
// Market (capped each week; a buyer or peddler special on top)

/** Units of g the market will still take (side 's') or sell you (side 'b') this week, specials excluded. */
export function marketCap(st, g) {
  const base = Math.max(2, Math.round(BAL.marketCapCoins / GOODS[g].base));
  return st.perks && st.perks.cart ? Math.round(base * BAL.cartMult) : base;
}

// ---------------------------------------------------------------------------
// Things to spend coins on

export const shopCost = (st, what) => Math.round(BAL.shop[what][0] + BAL.shop[what][1] * feeThisWeek(st));

/** Can you buy it now? Returns '' or the reason not. */
export function shopWhyNot(st, what, rivalId) {
  if (st.result || st.phase === 'night') return 'closed';
  const p = player(st);
  if (p.cash < shopCost(st, what)) return 'cash';
  if (what === 'forecast') return !st.forecast || st.forecast.trusted || (st.forecast.week > rulesOf(st).weeks) ? 'sure' : '';
  if (what === 'cart' || what === 'counter') return st.perks[what] ? 'owned' : '';
  if (what === 'crier') return st.heat < 0.5 ? 'clean' : st.perks.crier && st.week - st.perks.crier < BAL.crierWeeks ? 'soon' : '';
  if (what === 'gossip') {
    const t = st.traders[rivalId];
    if (!t || t.isPlayer || t.bankrupt) return 'gone';
    return st.gossipWeek === st.week ? 'used' : '';
  }
  return 'unknown';
}

/** Spend coins: a sure forecast, a bigger cart, a hired counter, gossip on one rival, or the town crier. */
export function purchase(st, what, rivalId) {
  if (!BAL.shop[what] || shopWhyNot(st, what, rivalId)) return false;
  const p = player(st);
  const cost = shopCost(st, what);
  p.cash -= cost;
  st.stats.bought++;
  if (what === 'forecast') trustForecast(st);
  else if (what === 'cart' || what === 'counter') {
    st.perks[what] = st.week;
    st.perks[`${what}Paid`] = cost;
  }
  else if (what === 'crier') {
    st.perks.crier = st.week;
    addHeat(st, -BAL.crierHeat);
  } else if (what === 'gossip') {
    const t = st.traders[rivalId];
    const r = rngOf(st);
    st.gossipWeek = st.week;
    const traits = ['alert', 'careless', 'checks', 'straight', 'crooked', 'mirror', ...METHOD_IDS.flatMap((m) => [`fav:${m}`, `sharp:${m}`, `blind:${m}`])]
      .filter((k) => fitsTrait(t.type, k) && !t.known.includes(k))
      .filter((k) => !k.includes(':') || methodsAt(st.level).includes(k.split(':')[1]));
    if (traits.length) {
      const k = r.pick(traits);
      t.known.push(k);
      return { trait: k };
    }
    return { trait: null };
  }
  return true;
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
  const unit = side === 'b' ? askOf(st, g) : sellOf(st, g);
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

/** A right guess pays this now: full once you've dealt with them twice, 60% on a hunch. */
export const tagReward = (st, t) => {
  const full = BAL.tagRewardBase + BAL.tagRewardK * feeFor(rulesOf(st), Math.max(1, st.week));
  const deals = t ? t.history.filter((h) => !h.noDeal).length : 2;
  return Math.round(full * (deals >= 2 ? 1 : 0.6));
};
export const tagCost = (st) => Math.round(BAL.tagWrongBase + BAL.tagWrongK * feeFor(rulesOf(st), Math.max(1, st.week)));

export function canTag(st, t) {
  return !t.isPlayer && !t.bankrupt && !st.result && !(t.tag && t.tag.ok) && st.week >= t.tagLock && st.week < rulesOf(st).weeks;
}

/** Guess a rival's type. Settled at once: right pays tagReward, wrong costs tagCost and locks that rival a while. */
export function tagRival(st, rivalId, type) {
  const t = st.traders[rivalId];
  if (!t || !canTag(st, t) || !typePool(st).includes(type)) return false;
  t.tag = { type, deals: 0, ok: false, week: st.week };
  const p = player(st);
  if (type === t.type) {
    const reward = tagReward(st, t);
    t.tag.ok = true;
    t.tag.reward = reward;
    p.cash += reward;
    st.stats.tagsRight++;
    if (st.wk) st.wk.tag += reward;
    return { ok: true, reward };
  }
  const cost = Math.min(p.cash, tagCost(st));
  p.cash -= cost;
  st.stats.tagsWrong++;
  if (st.wk) st.wk.tag -= cost;
  t.tag = null;
  t.tagLock = st.week + BAL.tagLockWeeks;
  return { ok: false, cost, type };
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
  const bandBefore = repBand(st.heat);

  // 0. Last week's duds, debts and credit come out.
  settleLater(st, r);

  // 1. Deals with you settle.
  for (const o of st.offers) {
    const t = st.traders[o.rival];
    if (!o.answer) o.answer = 'no'; // ignored offers walk away
    if (o.answer === 'no') {
      st.stats.refused++;
      continue;
    }
    const type = TYPES[t.type];
    if (o.kind === 'tip') {
      st.ledger.push({ kind: 'tipBought', rival: t.id, target: o.target, trait: o.trait, price: o.want.qty });
      continue;
    }
    if (o.kind === 'loan') {
      // You lent coins; they come back with interest in a few weeks, if they mean to pay.
      t.cash += o.sent;
      st.stats.loansGiven++;
      st.stats.dealGain -= o.sent;
      if (st.wk) st.wk.deals -= o.sent;
      st.later.push({ by: 'them', kind: 'loanBack', rival: t.id, value: o.give.qty, lent: o.sent, pay: o.plan === 'fair', due: week + BAL.loanDue });
      t.trust = clamp(t.trust + 1, -3, 3);
      st.ledger.push({ kind: 'lent', rival: t.id, value: o.sent, back: o.give.qty, due: week + BAL.loanDue });
      continue;
    }
    t.lastDeal = week;
    const m = o.answer === 'cheat' ? o.method || 'light' : null;
    const delayed = m === 'water' || m === 'iou';
    const pw = priceOf(st, o.want.good);
    const pg = priceOf(st, o.give.good);
    const sentGood = o.sentGood || o.want.good;
    // Did they find your delivery short? (A spoiled unit can look like a cheat.)
    let sent = o.sent;
    let yourSpoil = false;
    if (o.answer === 'fair' && sent >= 2 && o.want.good !== COINS && r.chance(rules.spoil)) {
      sent -= 1;
      yourSpoil = true;
    }
    const mult = m ? methodMult(st, t, o, m) : catchMult(t.trust, o.want.qty);
    let caught = false;
    if (m === 'light' || m === 'swap') caught = r.chance(o.chance ?? catchChance(st, t, o, m));
    else if (yourSpoil) caught = r.chance(clamp(type.catch * 0.5, 0.03, 0.95));
    const arrived = (sent * priceOf(st, sentGood)) / Math.max(1, o.want.qty * pw);

    // Their side. Catch you and they pay only for what arrived, at half.
    const theirM = o.plan === 'cheat' ? o.theirMethod || 'light' : null;
    const gotGood = theirM === 'swap' && o.theirSub ? o.theirSub : o.give.good;
    let real;
    let duds = 0;
    if (caught) real = Math.floor(o.give.qty * arrived * BAL.caughtPay);
    else if (o.later) real = 0; // credit: coins come next week (or never)
    else if (theirM === 'light') real = cheatQty(o.give.qty);
    else if (theirM === 'water') {
      duds = waterKept(o.give.qty);
      real = o.give.qty - duds;
    } else real = o.give.qty;
    const have = gotGood === COINS ? t.cash : t.stock[gotGood] || 0;
    real = Math.min(real, have);
    let spoiled = false;
    if (!caught && !theirM && !o.later && real === o.give.qty && real >= 2 && gotGood !== COINS && r.chance(rules.spoil)) {
      real -= 1;
      spoiled = true;
    }
    const got = real + duds; // duds look like the real thing until next week
    if (gotGood === COINS) {
      t.cash -= real;
      p.cash += real;
    } else {
      t.stock[gotGood] -= real;
      p.stock[gotGood] = (p.stock[gotGood] || 0) + got;
    }
    // Your side reaches them.
    if (sentGood === COINS) t.cash += sent;
    else if (t.wanted.includes(sentGood)) t.cash += Math.round(sent * priceOf(st, sentGood) * t.premium);
    else t.stock[sentGood] = (t.stock[sentGood] || 0) + sent;

    // What they think you did (duds and debts come out next week).
    const seen = caught ? 'cheat' : 'fair';
    if (m !== 'iou') remember(t.mem, seen, o.plan);
    if (caught) {
      t.trust = clamp(t.trust + BAL.trustCaughtLow, -3, 3);
      t.fairRun = 0;
      addHeat(st, BAL.heatCaught + (type.gossips ? BAL.heatGossip : 0));
      st.watch = week + BAL.watchWeeks + 1;
      if (type.gossips) {
        for (const x of aliveRivals(st)) if (x !== t) x.trust = clamp(x.trust - 1, -3, 3);
      }
    } else if (m !== 'iou') {
      // Trust grows slowly: one step every fairRun deals that look fair to them.
      t.fairRun++;
      if (t.trust < 0 || t.fairRun >= BAL.fairRun) {
        t.trust = clamp(t.trust + BAL.trustFair, -3, 3);
        t.fairRun = 0;
      }
      addHeat(st, m === 'light' ? BAL.heatLight : m ? BAL.heatCheat : BAL.heatFair);
    }
    // The Honest becomes a partner after enough straight deals with you.
    if (t.type === 'honest' && !t.partner && !m) {
      const straight = t.history.filter((h) => h.you === 'fair').length + 1;
      const crooked = t.history.some((h) => h.you === 'cheat');
      if (straight >= BAL.partnerDeals && !crooked) {
        t.partner = true;
        st.ledger.push({ kind: 'partner', rival: t.id });
      }
    }
    if (o.answer === 'cheat') {
      st.stats.cheats++;
      if (caught) st.stats.caught++;
      const ms = st.stats.m[m];
      ms.n++;
      if (caught) ms.caught++;
      // Coins the cheat kept, less what being caught cost (later fines come off later).
      const kept = o.want.qty * pw - o.sent * priceOf(st, sentGood);
      ms.extra += Math.round(kept - (caught ? (o.give.qty - real) * pg : 0));
    } else st.stats.fair++;

    // What they did to you that shows tonight (duds and credit show next week).
    let short = 0;
    let shortValue = 0;
    if (!caught && theirM === 'light') {
      short = o.give.qty - real;
      shortValue = short * pg;
    } else if (!caught && theirM === 'swap' && o.theirSub) {
      short = o.give.qty;
      shortValue = Math.round(o.give.qty * (pg - priceOf(st, o.theirSub)));
    }
    if (shortValue > 0) st.stats.shorted++;
    const shownCheat = o.exposed || (theirM && theirM !== 'water' && theirM !== 'iou' && !caught);
    // Your record with them. Duds and credit stay "fair" on it until they come out.
    const hid = o.id;
    t.history.push({
      id: hid, w: week, you: o.answer, method: m, them: shownCheat ? 'cheat' : 'fair', theirMethod: theirM, caught, short,
      m: Math.round(mult * 100) / 100, exposed: !!o.exposed, tell: !!o.tell, pending: delayed, seen,
      ...(m ? { risk: Math.round((o.risk ?? 0) * 100) / 100 } : {}),
    });
    if (t.history.length > 30) t.history.shift();
    const gain = real * priceOf(st, gotGood) + duds * priceOf(st, gotGood) - o.sent * priceOf(st, sentGood);
    st.stats.dealGain += gain;
    if (st.wk) st.wk.deals += gain;
    st.ledger.push({
      kind: 'deal', rival: t.id, give: o.give, want: o.want, got, gotGood, sent: o.sent, sentGood, answer: o.answer, method: m,
      plan: o.plan, theirMethod: theirM, short, shortValue, spoiled, caught, yourSpoil, gossip: caught && !!type.gossips, exposed: !!o.exposed,
      exposedMethod: o.exposedMethod || null, later: !!o.later,
    });
    if (shortValue > 0 && !t.bankrupt) {
      st.grievances.push({ id: st.grievances.length + 1, rival: t.id, method: theirM, value: shortValue, done: null });
    }
    // Things that come out next week.
    if (m === 'water') {
      // The duds can surface any week for waterWeeks weeks (o.chance is the total).
      const perWeek = 1 - Math.pow(1 - o.chance, 1 / BAL.waterWeeks);
      st.later.push({ by: 'you', kind: 'water', rival: t.id, offer: hid, good: o.want.good, duds: o.want.qty - o.sent, value: Math.round((o.want.qty - o.sent) * pw), chance: perWeek, left: BAL.waterWeeks, due: week + 1 });
    } else if (m === 'iou') {
      st.later.push({ by: 'you', kind: 'iou', rival: t.id, offer: hid, plan: o.plan, value: Math.round(o.want.qty * pw), chance: o.chance, due: week + 1 });
    }
    if (duds) st.later.push({ by: 'them', kind: 'water', rival: t.id, offer: hid, good: gotGood, duds, due: week + 1 });
    if (o.later && !caught) st.later.push({ by: 'them', kind: 'credit', rival: t.id, offer: hid, value: o.give.qty, pay: o.plan === 'fair', due: week + 1 });
  }
  // The year is ending: whatever was coming out next week comes out now.
  if (week >= rules.weeks) {
    for (const it of st.later) it.due = week;
    settleLater(st, r);
  }

  // 2. Rivals deal with each other offscreen.
  rivalDeals(st, r);

  // 3. Fees, fire sales, the loan, bankruptcies.
  for (const t of alive(st)) t.worth = netWorth(st, t); // the levy reads tonight's worth
  const fee = feeOf(st, p);
  st.ledger.push({ kind: 'fee', fee: feeThisWeek(st), levy: levyOf(st, p), lead: leadOf(st, p) });
  for (const t of aliveRivals(st)) {
    const f = feeOf(st, t);
    if (t.cash < f) raiseCash(st, t, f - t.cash, BAL.sellSpread);
    if (t.cash >= f) t.cash -= f;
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
  // Lead the market and the Sharks come for you (said once each time you take the lead).
  const lead = isLeader(st);
  if (lead && !st.hunted && aliveRivals(st).some((t) => TYPES[t.type].strat === 'mostly')) st.ledger.push({ kind: 'hunted' });
  st.hunted = lead;
  // A visible moment when your name gets worse.
  const bandAfter = repBand(st.heat);
  if (bandAfter > bandBefore && bandAfter >= 2) st.ledger.push({ kind: 'repDrop', band: bandAfter });
  if (!st.pendingBust) settleWeekEnd(st);
  return st;
}

/** Take `amount` coins' worth from you: cash first, then goods at full price, cheapest first. Returns what was taken. */
function takeFrom(st, p, amount) {
  let taken = Math.min(p.cash, amount);
  p.cash -= taken;
  const goods = Object.keys(p.stock).filter((g) => p.stock[g] > 0).sort((a, b) => priceOf(st, a) - priceOf(st, b));
  for (const g of goods) {
    while (taken < amount && p.stock[g] > 0) {
      p.stock[g]--;
      taken += priceOf(st, g);
    }
    if (taken >= amount) break;
  }
  return Math.round(taken);
}

/** Duds found, debts called in, credit paid (or not): everything due this week. */
function settleLater(st, r) {
  const p = player(st);
  const keep = [];
  for (const it of st.later) {
    if (it.due > st.week) {
      keep.push(it);
      continue;
    }
    const t = st.traders[it.rival];
    const h = t.history.find((x) => x.id === it.offer);
    const ms = st.stats.m;
    if (it.by === 'you' && it.kind === 'water') {
      if (t.bankrupt) {
        if (h) h.pending = false;
        continue;
      }
      const caught = r.chance(it.chance);
      if (!caught && it.left > 1 && st.week < rulesOf(st).weeks) {
        // Not found this week: the duds are still out there.
        keep.push({ ...it, left: it.left - 1, due: st.week + 1 });
        continue;
      }
      if (h) {
        h.pending = false;
        h.caught = caught;
        h.seen = caught ? 'cheat' : 'fair';
      }
      if (caught) {
        const paid = takeFrom(st, p, Math.round(it.value * BAL.waterFine));
        t.cash += paid;
        t.trust = clamp(t.trust - 2, -3, 3);
        rememberLate(t.mem);
        // A mirror who finds your duds turns hard on you for weeks.
        if (['echo', 'tf2t'].includes(TYPES[t.type].strat)) t.sour = st.week + BAL.sourWeeks;
        addHeat(st, BAL.waterHeat + (TYPES[t.type].gossips ? BAL.heatGossip : 0));
        st.watch = st.week + BAL.watchWeeks + 1;
        if (TYPES[t.type].gossips) for (const x of aliveRivals(st)) if (x !== t) x.trust = clamp(x.trust - 1, -3, 3);
        st.stats.caught++;
        ms.water.caught++;
        ms.water.extra -= paid;
        st.stats.dealGain -= paid;
        if (st.wk) st.wk.deals -= paid;
      }
      st.ledger.push({ kind: caught ? 'waterCaught' : 'waterSafe', rival: t.id, good: it.good, duds: it.duds, fine: caught ? Math.round(it.value * BAL.waterFine) : 0 });
    } else if (it.by === 'you' && it.kind === 'iou') {
      if (h) h.pending = false;
      if (t.bankrupt) {
        st.ledger.push({ kind: 'iouGone', rival: t.id });
        continue;
      }
      const collect = r.chance(it.chance);
      if (h) {
        h.caught = collect;
        h.seen = 'cheat';
      }
      remember(t.mem, 'cheat', it.plan);
      t.trust = -3;
      addHeat(st, BAL.heatIou + (collect ? 1 : 0));
      let paid = 0;
      if (collect) {
        paid = takeFrom(st, p, Math.round(it.value * BAL.iouFine));
        t.cash += paid;
        st.stats.caught++;
        ms.iou.caught++;
        ms.iou.extra -= paid;
        st.stats.dealGain -= paid;
        if (st.wk) st.wk.deals -= paid;
      }
      st.ledger.push({ kind: 'iou', rival: t.id, value: it.value, collected: paid });
    } else if (it.by === 'them' && it.kind === 'water') {
      // Their duds turn up in your stock (if you sold them on, the buyer brings them back).
      const value = it.duds * priceOf(st, it.good);
      const inStock = Math.min(p.stock[it.good] || 0, it.duds);
      p.stock[it.good] = (p.stock[it.good] || 0) - inStock;
      const rest = takeFrom(st, p, (it.duds - inStock) * priceOf(st, it.good));
      void rest;
      st.stats.shorted++;
      st.stats.dealGain -= value;
      if (st.wk) st.wk.deals -= value;
      if (h) {
        h.them = 'cheat';
        h.theirMethod = 'water';
      }
      st.ledger.push({ kind: 'theyWatered', rival: t.id, good: it.good, duds: it.duds, value });
      if (!t.bankrupt) st.grievances.push({ id: st.grievances.length + 1, rival: t.id, method: 'water', value, done: null });
    } else if (it.by === 'them' && it.kind === 'credit') {
      if (it.pay && !t.bankrupt) {
        const amt = Math.min(t.cash, it.value);
        t.cash -= amt;
        p.cash += amt;
        st.stats.dealGain += amt;
        if (st.wk) st.wk.deals += amt;
        st.ledger.push({ kind: 'creditPaid', rival: t.id, value: amt });
      } else {
        if (h) {
          h.them = t.bankrupt ? h.them : 'cheat';
          h.theirMethod = 'iou';
        }
        st.ledger.push({ kind: t.bankrupt ? 'creditGone' : 'creditDefault', rival: t.id, value: it.value });
        if (!t.bankrupt) {
          st.stats.shorted++;
          st.grievances.push({ id: st.grievances.length + 1, rival: t.id, method: 'iou', value: it.value, done: null });
        }
      }
    } else if (it.by === 'them' && it.kind === 'loanBack') {
      if (it.pay && !t.bankrupt) {
        const amt = Math.min(Math.max(0, t.cash), it.value);
        t.cash -= amt;
        p.cash += amt;
        st.stats.dealGain += amt;
        st.stats.loansBack++;
        if (st.wk) st.wk.deals += amt;
        st.ledger.push({ kind: 'loanBack', rival: t.id, value: amt, owed: it.value });
      } else if (t.bankrupt) {
        st.ledger.push({ kind: 'loanGone', rival: t.id, value: it.value });
      } else {
        t.history.push({ id: -st.week, w: st.week, you: 'fair', them: 'cheat', theirMethod: 'iou', caught: false, short: 0, m: 1, noDeal: true });
        st.stats.shorted++;
        st.ledger.push({ kind: 'loanDefault', rival: t.id, value: it.value });
        st.grievances.push({ id: st.grievances.length + 1, rival: t.id, method: 'iou', value: it.value, done: null });
      }
    }
  }
  st.later = keep;
}

/**
 * Confront a rival who cheated you tonight: 'refund' (demand it back),
 * 'shame' (spread the word: their trade suffers) or 'cut' (cut them off).
 */
export function confront(st, gid, how) {
  const g = st.grievances.find((x) => x.id === gid);
  if (!g || g.done || st.phase !== 'night' || st.result || st.pendingBust) return false;
  const t = st.traders[g.rival];
  if (!t || t.bankrupt || !['refund', 'shame', 'cut', 'let'].includes(how)) return false;
  const p = player(st);
  const r = rngOf(st);
  g.done = how;
  if (how === 'let') return g;
  st.stats.confronts++;
  if (how === 'refund') {
    const ok = r.chance(TYPES[t.type].refund * (t.trust >= 0 ? 1 : 0.7));
    if (ok) {
      const amt = Math.min(t.cash, g.value);
      t.cash -= amt;
      p.cash += amt;
      g.result = amt;
      st.stats.refunds++;
      st.stats.dealGain += amt;
      if (st.wk) st.wk.deals += amt;
    } else {
      g.result = 0;
      t.trust = clamp(t.trust - 1, -3, 3);
    }
  } else if (how === 'shame') {
    t.shamed = st.week + BAL.shameWeeks;
    for (const x of aliveRivals(st)) if (x !== t) rememberLate(st.pair[`${x.id},${t.id}`]);
    t.trust = clamp(t.trust - 1, -3, 3);
    addHeat(st, -0.5);
  } else {
    t.cut = st.week + BAL.cutWeeks;
  }
  p.worth = netWorth(st, p);
  t.worth = netWorth(st, t);
  return g;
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

const laneStrat = (t) => (TYPES[t.type].strat === 'mostly' ? 'cheat' : TYPES[t.type].strat);

function goBust(st, t) {
  t.bankrupt = true;
  t.outWeek = st.week;
  t.stock = {};
  t.cash = 0;
  st.ledger.push({ kind: 'bust', rival: t.id, honest: t.type === 'honest', partner: !!t.partner });
}

function rivalDeals(st, r) {
  const list = aliveRivals(st);
  if (list.length < 2) return;
  // Hard weeks (drought, floods, deep winter...) thin out business for everyone.
  const hard = moodOf(st) === 'tense' ? BAL.tenseTrade : 1;
  const stake = BAL.pdK * (rulesOf(st).pdMult || 1) * hard * pdScale(feeFor(rulesOf(st), st.week));
  const tally = new Map(list.map((t) => [t.id, 0]));
  const extra = list.some((t) => TYPES[t.type].extraRounds) ? 1 : 0;
  const cheats = []; // one-sided cheats tonight, some of which you see
  for (let round = 0; round < BAL.pdRounds + extra; round++) {
    // Extra rounds are only for the aggressive (Sharks) and whoever they find.
    const order = round < BAL.pdRounds ? r.shuffle(list) : extraPairs(st, list, r);
    for (let i = 0; i + 1 < order.length; i += 2) {
      const a = order[i];
      const b = order[i + 1];
      const ma = st.pair[`${a.id},${b.id}`];
      const mb = st.pair[`${b.id},${a.id}`];
      // The Honest usually walks away from anyone it has caught cheating it.
      if (((a.type === 'honest' && ma.grudge) || (b.type === 'honest' && mb.grudge)) && r.chance(BAL.honestWalk)) continue;
      // Between rivals the Shark always bites (its rare fair deal is for show, to you).
      const da = decide(laneStrat(a), ma, r.next);
      const db = decide(laneStrat(b), mb, r.next);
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
      if (da === 'cheat' && db === 'fair') {
        const heard = r.chance(0.5);
        cheats.push({ a: a.id, b: b.id, caught: aCaught, heard });
        if (heard) note(a, aCaught ? `caught cheating ${b.name}` : `cheated ${b.name}`, st.week);
      }
      if (db === 'cheat' && da === 'fair') {
        const heard = r.chance(0.5);
        cheats.push({ a: b.id, b: a.id, caught: bCaught, heard });
        if (heard) note(b, bCaught ? `caught cheating ${a.name}` : `cheated ${a.name}`, st.week);
      }
    }
  }
  // You see one or two of tonight's cheats from your stall.
  if (cheats.length) {
    const ms = methodsOf(st);
    const n = r.chance(0.5) ? 2 : 1;
    const seenPairs = new Set();
    const uniq = r.shuffle(cheats).filter((c) => {
      const k = `${c.a}>${c.b}`;
      if (seenPairs.has(k)) return false;
      seenPairs.add(k);
      return true;
    });
    const seen = new Set(uniq.slice(0, n));
    for (const c of cheats) {
      if (!c.heard && !seen.has(c)) continue;
      const a = st.traders[c.a];
      if (!(a.lane || []).includes(st.week)) a.lane = [...(a.lane || []), st.week].slice(-6); // one mark a night
    }
    for (const c of uniq.slice(0, n)) {
      const fav = TYPES[st.traders[c.a].type].fav;
      const method = ms.includes(fav) && fav !== 'iou' ? fav : 'light';
      st.ledger.push({ kind: 'witness', rival: c.a, victim: c.b, caught: c.caught, method });
      st.stats.witnessed++;
    }
  }
  // Townsfolk buy from every stall a little each week.
  const town = BAL.townK * pdScale(feeFor(rulesOf(st), st.week));
  for (const t of list) {
    const liked = t.type === 'honest' ? BAL.honestTown : 1; // folk like an honest trader
    const d = Math.round(tally.get(t.id) + town * liked * (t.shamed > st.week ? BAL.shameTown : 1));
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
    const trusting = prey.filter((b) => decide(laneStrat(b), st.pair[`${b.id},${a.id}`], () => 0.99) === 'fair');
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
  st.loan = { amount, owe: Math.round(amount * (1 + BAL.lenderRate)), due: st.week + BAL.loanWeeks };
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
  else if (decideFn.night && !st.result) decideFn.night(st);
  return st;
}
