// desk.js: the notebook page beside the market. Pure HTML-string builders;
// main.js owns the state, the clicks and when to re-render.

import { GOODS, TYPES, BAL, METHODS, levelRules, startUnits, BEATS, LEVELS, methodsAt } from '../core/data.js';
import {
  player, priceOf, bidOf, netWorth, feeThisWeek, offerValue, canCall, aliveRivals, standings, rulesOf, COINS, riskBand, inspectCost, incomingCoins,
  feeSchedule, quote, maxBuy, maxSell, marketLeft, typePool, canTag, tagReward, cheatOptions, shortOdds, refundOdds, repBand, waterKept,
  methodsOf, shopCost, shopWhyNot, tagCost, isLeader, levyOf, sellOf, laneMult, laneCount, investedOf, lentOf,
} from '../core/engine.js';
import { goodIcon } from './icons.js';
import {
  esc, goodName, dateLine, weekShort, seasonLine, headline, forecast, movers, trustWord, ledgerLines, offerVerdict, typeName, resultTitle,
  ordinal, tipText, specialText, weekStory, repWord, methodName, plural, traitText,
} from './text.js';

const BAND_WORD = { low: 'Low', medium: 'Medium', high: 'High' };
const BAND_RANGE = { low: 'under 25%', medium: '25–50%', high: 'over 50%' };
const pctOf = (x) => `${Math.round(x * 100)}%`;
/** A risk as a band with a rough range; exact odds only once you've named their type. */
const riskText = (t, x) => (t && t.tag && t.tag.ok ? `${BAND_WORD[riskBand(x)]} ~${pctOf(x)}` : `${BAND_WORD[riskBand(x)]} <span class="rng">${BAND_RANGE[riskBand(x)]}</span>`);
const REP_ICON = ['🙂', '🙂', '🗣', '🗣', '👺'];

// ---------------------------------------------------------------------------
// Small pieces

/** A tiny stick-figure face for cards: head, eyes, mouth by mood, prop colour. */
export function faceSvg(t, trust = t.trust) {
  const mouth = [
    'M8 21q4 -4 8 0M7 11l3 1.5M17 11l-3 1.5', // -3
    'M8 21q4 -4 8 0M7 11l3 1.5M17 11l-3 1.5', // -2
    'M8.5 20.5q3.5 -2 7 0', // -1
    'M8.5 19.5h7', // 0
    'M8.5 18.5q3.5 2.5 7 0', // 1
    'M7.5 18q4.5 5 9 0', // 2
    'M7.5 18q4.5 5 9 0', // 3
  ][Math.max(0, Math.min(6, trust + 3))];
  const gone = t.bankrupt ? ' gone' : '';
  return (
    `<svg class="face${gone}" viewBox="0 0 24 30" aria-hidden="true">` +
    `<path d="M3 29q9 -6 18 0" stroke="${t.color}" stroke-width="5" fill="none" stroke-linecap="round"/>` +
    `<circle cx="12" cy="15" r="9" fill="var(--paper-hi)" stroke="currentColor" stroke-width="1.6"/>` +
    `<path d="M9 14h.6M15 14h.6" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>` +
    `<path d="${mouth}" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>` +
    `</svg>`
  );
}

const chip = (t) => `<span class="chip" style="--c:${t.color}">${esc(t.name)}</span>`;
const n = (v) => Math.round(v).toLocaleString('en-US');
const signed = (v) => (v > 0 ? `+${n(v)}` : v < 0 ? `−${n(-v)}` : '0');
const shortType = (ty) => TYPES[ty].name.replace(/^The /, '');

/** How they feel about you: a mood pill. */
function moodPill(t) {
  if (t.bankrupt) return '<span class="mood gone">Gone</span>';
  return `<span class="mood t${t.trust}" title="How ${esc(t.name)} feels about you">Mood: ${trustWord(t.trust)}</span>`;
}

/** How they've dealt with you: ✓ fair, ✗ shorted you (or tried to), ! caught your cheat. */
function recordMarks(t, max = 6) {
  const marks = t.history.slice(-max).map((h) => {
    if (h.caught && h.you === 'cheat') return '<i class="h caught" title="caught your cheat">!</i>';
    if (h.them === 'cheat') return `<i class="h bad" title="${h.exposed ? 'tried to short you (you caught it)' : 'shorted you'}">✗</i>`;
    return '<i class="h good" title="dealt fair">✓</i>';
  });
  return marks.length ? marks.join('') : '<span class="muted">no deals yet</span>';
}
function recordPill(t) {
  return `<span class="rec" title="How ${esc(t.name)} has dealt with you">Record: ${recordMarks(t)}</span>`;
}

/** Your guess at their type, as a chip. */
function tagChip(t) {
  if (t.tag && t.tag.ok) return `<span class="tagchip ok">✓ ${esc(shortType(t.type))}</span>`;
  if (t.tag) return `<span class="tagchip">Suspected: ${esc(shortType(t.tag.type))}?</span>`;
  return '';
}

/** Value of goods you handed over today: they settle at night, so count them until then. */
function inTransit(st) {
  if (st.phase !== 'day') return 0;
  let v = 0;
  for (const o of st.offers) {
    if (!o.answer || o.answer === 'no' || !o.sent) continue;
    v += o.want.good === COINS ? o.sent : o.sent * bidOf(st, o.sentGood || o.want.good);
  }
  return Math.round(v);
}

/** "2nd · 43 behind 1st" */
function goalLine(st) {
  const p = player(st);
  if (p.bankrupt) return 'Your stall is closed';
  const mine = netWorth(st, p) + inTransit(st);
  const others = aliveRivals(st).map((t) => t.worth);
  const ahead = others.filter((w) => w > mine).length;
  const place = ahead + 1;
  if (place === 1) {
    const next = Math.max(0, ...others);
    return `1st · ${n(mine - next)} ahead`;
  }
  const top = Math.max(...others);
  return `${ordinal(place)} · ${n(top - mine)} behind 1st`;
}

// ---------------------------------------------------------------------------
// HUD

export function hud(st, ui) {
  const p = player(st);
  const fee = feeThisWeek(st);
  const coming = incomingCoins(st);
  const short = st.phase !== 'night' && p.cash + coming < fee;
  return `
    <div class="hud-date">
      <b>${esc(weekShort(st))}</b>
      <small><span class="goal">${esc(goalLine(st))}</span> · <span class="rep r${repBand(st.heat)}" title="Your reputation: the worse it is, the closer everyone counts"><i aria-hidden="true">${REP_ICON[repBand(st.heat)]}</i> ${esc(repWord(st.heat))}</span>${st.watch > st.week ? ' <span class="watch" title="You were caught: the whole lane is counting you closer for a few weeks">👁<span class="wtxt"> watched</span></span>' : ''}</small>
    </div>
    <div class="hud-stats">
      <span class="stat"><i>Cash</i><b>${n(p.cash)}</b></span>
      <span class="stat"><i>Worth</i><b>${n(netWorth(st, p) + inTransit(st))}</b></span>
      <span class="stat fee${short ? ' short' : ''}" title="Stall fee tonight${levyOf(st, p) ? ` (+${levyOf(st, p)} guild levy on a big lead)` : ''}"><i>Fee${st.phase === 'night' ? ' paid' : ''}</i><b>${fee}${levyOf(st, p) ? `<small>+${levyOf(st, p)}</small>` : ''}</b></span>
    </div>
    <button class="icon menu-btn" data-act="menu-open" aria-label="Menu: pause, sound, restart">${MENU_ICON}${ui.muted ? '<span class="muted-dot" title="sound off"></span>' : ''}</button>`;
}

const MENU_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>';

export function tabs(st, ui) {
  const t = (id, label, badge = '') =>
    `<button role="tab" class="tab${ui.tab === id ? ' on' : ''}" data-act="tab" data-tab="${id}" aria-selected="${ui.tab === id}">${label}${badge}</button>`;
  const open = st.phase === 'day' ? st.offers.filter((o) => !o.answer).length : 0;
  const todayLabel = st.phase === 'dawn' ? 'News' : st.phase === 'day' ? 'Offers' : 'Night';
  const sp = st.special && st.special.left && st.phase !== 'night' ? '<span class="badge star" title="special today">★</span>' : '';
  return t('today', todayLabel, open ? `<span class="badge">${open}</span>` : '') + t('market', 'Market', sp) + t('rivals', 'Rivals');
}

// ---------------------------------------------------------------------------
// Today

export function today(st, ui) {
  if (st.phase === 'dawn') return dawnPage(st, ui);
  if (st.phase === 'day') return dayPage(st, ui);
  return nightPage(st, ui);
}

function hint(ui, id, text) {
  if (!ui.hints || !ui.hints[id] || ui.hints[id] === 'seen') return '';
  return `<aside class="sticky" data-hint="${id}"><p>${text}</p><button class="mini" data-act="hint-ok" data-hint="${id}">Got it</button></aside>`;
}

function feesAhead(st) {
  const s = feeSchedule(st, 3);
  if (!s.length) return '';
  return `<p class="fees small">Stall fee: tonight <b>${feeThisWeek(st)}</b> · ${s.map((x) => `wk ${x.week}: <b>${x.fee}</b>`).join(' · ')}</p>`;
}

function townCard(st) {
  const tip = tipText(st);
  const sp = specialText(st);
  const sh = st.shake && st.shake.soon && st.phase !== 'night'
    ? { newcomer: 'Word is a newcomer wants an empty stall. Expect them next week.', audit: 'Word is the guild will audit every stall next week and take a share of the cash. A shady name pays double.', crash: 'Word is the leader\'s biggest holding is about to crash. Next week, whoever is richest gets hit.' }[st.shake.kind]
    : '';
  if (!tip && !sp && !sh) return '';
  return `<article class="card town"><h3>In town today</h3>
    ${sh ? `<p class="bad">⚠ ${esc(sh)}</p>` : ''}
    ${tip ? `<p>👂 Word is: ${esc(tip)}</p>` : ''}
    ${sp ? `<p>★ ${esc(sp)} ${st.phase === 'day' ? '<button class="link" data-act="tab" data-tab="market">Market</button>' : '<span class="muted">(Market, once you open)</span>'}</p>` : ''}
  </article>`;
}

/** The way of cheating a level adds (levels 2-4), or null. */
function newTrick(level) {
  const now = methodsAt(level);
  const before = methodsAt(level - 1);
  return now.find((m) => !before.includes(m)) || null;
}
const TRICK_HELP = {
  light: 'Hand over fewer than you promised and keep the rest. They may count tonight.',
  water: 'Hand over the full count, but some are duds. Nobody spots duds tonight, but they can turn up any of the next 3 weeks: then you pay for them and more, and the whole lane hears.',
  swap: 'Hand over the same number of something cheaper. Easy money if they don\'t look; a sharp eye spots it tonight.',
  iou: 'Take their goods and promise to pay next week. You won\'t. They always find out, and some come to collect, with interest.',
};

function newTrickCard(st) {
  const m = newTrick(st.level);
  if (!m || st.week > 2) return '';
  return `<article class="card trick"><h3>New trick this level: ${esc(METHODS[m].name)}</h3><p>${esc(TRICK_HELP[m])}</p>
    <p class="small muted">Rivals can use it on you too. ${methodsAt(st.level).length > 1 ? 'Tap Cheat ▾ on an offer to see every way, with the risk of each.' : 'The Cheat button on an offer shows what you keep, the risk, and what getting caught costs.'}</p></article>`;
}

function dawnPage(st, ui) {
  const h = headline(st);
  const f = forecast(st);
  const p = player(st);
  const mine = Object.keys(p.stock).filter((g) => p.stock[g] > 0);
  let upNow = null;
  const rows = mine
    .map((g) => {
      const now = priceOf(st, g);
      const was = st.prevPrices[g] ?? now;
      const d = now - was;
      if (d > 0 && (!upNow || d > upNow.d)) upNow = { g, d };
      const arrow = d > 0 ? `<b class="up">▲${d}</b>` : d < 0 ? `<b class="down">▼${-d}</b>` : '<b class="flat">=</b>';
      return `<li>${goodIcon(g)} <span>${GOODS[g].name}</span> <span class="num">${now}</span> ${arrow} <small>you have ${p.stock[g]} · normal ${GOODS[g].base}</small></li>`;
    })
    .join('');
  const mv = movers(st);
  const moverText = mv.length
    ? `<p class="movers">Watch: ${mv.map((m) => `${goodIcon(m.g)} ${GOODS[m.g].name} ${m.dir === 'up' ? '▲' : '▼'}`).join(' ')}</p>`
    : '';
  const notes = aliveRivals(st)
    .filter((t) => t.notes[0] && t.notes[0].w === st.week)
    .map((t) => `<li>${chip(t)} ${esc(t.notes[0].text)}</li>`)
    .join('');
  const rules = rulesOf(st);
  const canTrust = f && !f.trusted && !f.last;
  // Week 1-3: point at the Market when one of your goods is up.
  const marketTip = upNow && st.week <= 3 && ui.hints?.market !== 'seen'
    ? `<aside class="sticky point"><p>${GOODS[upNow.g].name} is up ${upNow.d} this week. Once you open, you can sell some at the <b>Market</b> tab.</p></aside>`
    : '';
  return `
    ${hint(ui, 'dawn', `Each week starts with the news. ${rules.forecast >= 1 ? 'This spring the forecast is always right.' : 'Forecasts can be wrong.'} Goods that will rise are worth holding; sell them when they peak.`)}
    <article class="card headline">
      <span class="tape"></span>
      <p class="kicker">${esc(dateLine(st))} · ${esc(seasonLine(st))}</p>
      <h2>${esc(h.title)}</h2>
      <p class="fx">${esc(h.fx)}</p>
      ${rows ? `<ul class="prices">${rows}</ul>` : '<p class="muted">Your stall is empty. Buy at the Market tab, or trade with rivals.</p>'}
    </article>
    ${marketTip}
    ${newTrickCard(st)}
    ${townCard(st)}
    ${f ? `<article class="card forecast">
      <h3>${f.last ? 'Last week of the year' : 'Forecast for next week'}</h3>
      <p>${esc(f.title)}</p>
      ${f.fx ? `<p class="fx">${esc(f.fx)}</p>` : ''}
      ${f.last ? '' : `<p class="sure">${f.trusted ? (f.sure >= 1 && !ui.trustedNow ? 'Always right this level' : 'Certain') : esc(f.label)}${f.record ? ` · <span class="muted">${esc(f.record)}</span>` : ''}</p>`}
      ${f.miss ? `<p class="small miss">${esc(f.miss)}</p>` : ''}
      ${moverText}
      ${feesAhead(st)}
    </article>
    ${canTrust ? `<div class="aside-buy">
      <button class="buyf" data-act="shop" data-what="forecast" ${shopWhyNot(st, 'forecast') ? 'disabled' : ''}>Pay the scout ${shopCost(st, 'forecast')}c: make it certain</button>
      ${ui.noAds ? '' : '<button class="reward ghost" data-act="trust-forecast">▶ or watch an ad</button>'}
    </div>` : ''}
` : ''}
    ${notes ? `<article class="card notes"><h3>Seen at dawn</h3><ul>${notes}</ul></article>` : ''}`;
}

/** One way of cheating, as a button: name, coins kept if it works, the risk shown. */
function methodButton(st, o, x) {
  if (!x.ok) return '';
  const t = st.traders[o.rival];
  const what = {
    light: `hand over ${x.send.qty} of ${o.want.qty}`,
    water: `${waterKept(o.want.qty)} dud${waterKept(o.want.qty) === 1 ? '' : 's'} in a full count`,
    swap: `${x.send.qty} ${GOODS[x.send.good]?.name} instead`,
    iou: 'pay next week (never)',
  }[x.method];
  return `<button class="mth" data-act="answer" data-how="cheat" data-method="${x.method}" data-id="${o.id}">
    <b>${esc(METHODS[x.method].name)}</b><small>${esc(what)}</small>
    <small class="kp">${x.keep > 0 ? `keep <b>+${x.keep}</b>` : 'keeps nothing extra'}</small>
    <small><span class="risk ${x.band}">risk ${riskText(t, x.risk)}</span></small>
    <small class="muted">caught: −${x.lose}${x.method === 'water' ? ' (in the next weeks)' : x.method === 'iou' ? ' next week' : ''}</small>
  </button>`;
}

function cheatButton(st, o, t, ui) {
  const opts = cheatOptions(st, o);
  const ok = opts.filter((x) => x.ok);
  if (!ok.length) {
    const why = o.want.qty < 2 ? 'needs 2+' : 'no way here';
    return `<button class="st cheat" disabled title="You can't cheat on this one">Cheat<small>${why}</small></button>`;
  }
  if (opts.length === 1) {
    // Level 1: one way to cheat, so the button does it straight away.
    const x = ok[0];
    return `<button class="st cheat" data-act="answer" data-how="cheat" data-method="${x.method}" data-id="${o.id}" title="Hand over ${x.send.qty} of ${o.want.qty} and keep ${x.keep} coins' worth. Caught: you lose ${x.lose}.">Cheat<small>keep <b>+${x.keep}</b></small><small class="risk ${x.band}">risk ${BAND_WORD[x.band]}</small><small class="muted">caught −${x.lose}</small></button>`;
  }
  const best = ok.reduce((a, b) => (a.risk <= b.risk ? a : b));
  const open = ui.cheatPick === o.id;
  return `<button class="st cheat${open ? ' on' : ''}" data-act="cheat-open" data-id="${o.id}" aria-expanded="${open}">Cheat ▾<small>${plural(ok.length, 'way')} · from <span class="risk ${best.band}">${BAND_WORD[best.band]}</span></small></button>`;
}

function offerCard(st, o, ui) {
  const t = st.traders[o.rival];
  const v = offerValue(st, o);
  const verdict = offerVerdict(st, o);
  const p = player(st);
  const have = o.want.good === COINS ? p.cash : p.stock[o.want.good] || 0;
  const cover = o.answer || have >= o.want.qty;
  const cost = inspectCost(st);
  let counted = '';
  if (o.inspected) {
    if (o.exposed) {
      const how = {
        light: (() => {
          const q = o.give.qty;
          const miss = q - Math.max(0, Math.min(Math.ceil(q * BAL.cheatKeep), q - 1));
          const name = esc(GOODS[o.give.good]?.name || 'coins');
          if (q === 1) return `the 1 ${name} wasn't there`;
          if (miss === q) return `none of the ${q} ${name} were there`;
          return `${miss} of the ${q} ${name} ${miss === 1 ? "wasn't" : "weren't"} there`;
        })(),
        water: `the ${esc(GOODS[o.give.good]?.name || 'crate')} was padded with duds`,
        swap: `the crate held something cheaper than ${esc(GOODS[o.give.good]?.name || 'promised')}`,
      }[o.exposedMethod || 'light'];
      counted = `<p class="counted bad">Caught ${esc(t.name)} bluffing: ${how}! ${o.answer ? '' : `${esc(t.name)} will hand over the real thing now.`}</p>`;
    } else {
      counted = `<p class="counted good">Counted: nothing wrong that you could see. <span class="muted">(A quick count misses things.)</span></p>`;
    }
  } else if (!o.answer && !o.later && o.kind !== 'tip' && o.kind !== 'loan') {
    counted = `<button class="link count" data-act="inspect" data-id="${o.id}" ${p.cash < cost ? 'disabled' : ''}>Count their goods first (${cost} coins, finds most tricks)</button>`;
  }
  // How likely they mean to short you (record + tell), shown before you answer.
  let suspicion = '';
  if (!o.answer && !o.exposed && o.kind !== 'tip') {
    const sh = shortOdds(st, t, o);
    const band = riskBand(sh);
    const burned = t.history.some((h) => h.them === 'cheat' && h.w >= st.week - 6);
    const lane = laneCount(st, t);
    const clean = !burned && !lane;
    const tell = !o.tell ? '' : band === 'low' && clean ? ' · <span class="tellchip soft">👀 fidgety, but their record is clean</span>' : ' · <span class="tellchip">👀 looks shifty (not always a cheat)</span>';
    suspicion = `<p class="sus small">They might cheat you: <b class="risk ${band}">${riskText(t, sh)}</b>${tell}${burned ? ' · <span class="bad">✗ cheated you lately</span>' : ''}${lane ? ` · <span class="lanechip">! cheated other stalls${lane > 1 ? ` (${lane} nights)` : ''} lately</span>` : ''}</p>`;
  }
  let act;
  if (o.kind === 'tip' && !o.answer) {
    act = `<div class="act stamps two">
        <button class="st fair" data-act="answer" data-how="fair" data-id="${o.id}">Pay ${o.want.qty}<small>hear it</small></button>
        <button class="st no" data-act="answer" data-how="no" data-id="${o.id}">No<small>keep your coins</small></button>
      </div>`;
  } else if (o.kind === 'loan' && !o.answer) {
    act = `<div class="act stamps two">
        <button class="st fair" data-act="answer" data-how="fair" data-id="${o.id}">Lend ${o.want.qty}<small>${o.give.qty} back in ${BAL.loanDue} wks</small></button>
        <button class="st no" data-act="answer" data-how="no" data-id="${o.id}">No<small>send away</small></button>
      </div>`;
  } else if (o.answer && (o.kind === 'tip' || o.kind === 'loan')) {
    const what = o.answer === 'no' ? `You sent ${esc(t.name)} away.` : o.kind === 'tip' ? `"${esc(traitText(st.traders[o.target], o.trait))}"` : `You lent ${o.want.qty}. ${o.give.qty} due back in week ${st.week + BAL.loanDue}.`;
    act = `<div class="act decided"><span class="stamp ${o.answer === 'no' ? 'no' : 'fair'}">${o.answer === 'no' ? 'NO' : o.kind === 'tip' ? 'PAID' : 'LENT'}</span><span class="small">${what}</span></div>`;
  } else if (o.answer) {
    const word = o.answer === 'fair' ? 'FAIR' : o.answer === 'cheat' ? 'CHEAT' : 'NO';
    const sent = goodName(o.sentGood || o.want.good, o.sent);
    const what =
      o.answer === 'no'
        ? `You sent ${esc(t.name)} away.`
        : o.answer === 'cheat'
          ? {
              light: `Light sack: you handed over ${esc(sent)}, kept ${o.want.qty - o.sent} back.`,
              water: `Watered down: ${esc(sent)} real, ${plural(o.want.qty - o.sent, 'dud')}. It can come out any of the next ${BAL.waterWeeks} weeks, or never.`,
              swap: `Switcheroo: ${esc(sent)} instead of ${esc(GOODS[o.want.good]?.name || '')}.`,
              iou: `Pay you later: you handed over nothing. They'll know next week.`,
            }[o.method || 'light'] + ` ${esc(t.name)}'s side arrives tonight.`
          : `Your ${esc(sent)} went. ${esc(t.name)}'s ${esc(goodName(o.give.good, o.give.qty))} ${o.later ? 'come next week' : 'arrive tonight'}.`;
    act = `<div class="act decided"><span class="stamp ${o.answer}">${word}</span><span class="small">${what}</span></div>`;
  } else if (cover && ui.cheatPick === o.id) {
    act = `<div class="act methods"><button class="link back" data-act="cheat-open" data-id="${o.id}">← Back</button>${cheatOptions(st, o).map((x) => methodButton(st, o, x)).join('')}</div>`;
  } else if (cover) {
    act = `<div class="act stamps">
        <button class="st fair" data-act="answer" data-how="fair" data-id="${o.id}">Fair<small>hand over all</small></button>
        ${cheatButton(st, o, t, ui)}
        <button class="st no" data-act="answer" data-how="no" data-id="${o.id}">No<small>send away</small></button>
      </div>`;
  } else {
    act = `<div class="act stamps"><p class="small bad">You don't have ${esc(goodName(o.want.good, o.want.qty))} any more.</p><button class="st no" data-act="answer" data-how="no" data-id="${o.id}">No</button></div>`;
  }
  const intro = !t.history.length && t.intro ? `<p class="intro small">${esc(t.intro)}</p>` : '';
  const ribbon = o.kind === 'pitch' ? '<span class="ribbon">you offered</span>' : o.called ? '<span class="ribbon">you asked</span>' : o.kind === 'bulk' ? '<span class="ribbon">bulk order</span>' : o.kind === 'loan' ? '<span class="ribbon">asks for help</span>' : o.kind === 'tip' ? '<span class="ribbon">has a tip</span>' : '';
  const head = `<header>${faceSvg(t)} <b>${esc(t.name)}</b> ${moodPill(t)} ${recordPill(t)} ${tagChip(t)}${t.partner ? '<span class="ribbon partner">partner</span>' : ''}${ribbon}</header>`;
  if (o.kind === 'tip' || o.kind === 'loan') {
    const body = o.kind === 'tip'
      ? `<p>${esc(t.name)} leans in: "I know something about ${esc(st.traders[o.target].name)}. Yours for ${o.want.qty} coins."</p>`
      : `<p>${esc(t.name)} is short for tonight's fee: "Lend me ${o.want.qty}? I'll pay back ${o.give.qty} in ${BAL.loanDue} weeks."</p>`;
    return `<article class="card offer ${o.kind}${o.answer ? ' answered' : ''}" data-offer="${o.id}">${head}${body}${suspicion}${act}</article>`;
  }
  return `
    <article class="card offer${o.answer ? ' answered' : ''}" data-offer="${o.id}">
      ${head}
      ${intro}
      <div class="swap">
        <div class="side"><span class="lbl">${esc(t.name)} gives${o.later ? ' <b>next week</b>' : ''}</span><span class="what">${goodIcon(o.give.good)} ${esc(goodName(o.give.good, o.give.qty))}</span><small>worth ${n(v.get)}</small></div>
        <div class="arrow" aria-hidden="true">⇄</div>
        <div class="side"><span class="lbl">for your</span><span class="what">${goodIcon(o.want.good)} ${esc(goodName(o.want.good, o.want.qty))}</span><small>worth ${n(v.pay)}</small></div>
      </div>
      <p class="verdict ${verdict.tone}">${esc(verdict.text)}</p>
      ${o.kind === 'pitch' && !o.answer ? `<p class="why small">${esc(pitchWhy(t, o))}</p>` : ''}
      ${suspicion}
      ${counted}
      ${act}
    </article>`;
}

/** Why a rival's answer to your pitch is what it is, in one line. */
function pitchWhy(t, o) {
  const g = GOODS[o.want.good].name;
  if (o.asked && o.want.qty < o.asked) return `${t.name} only has the coins for ${o.want.qty} of your ${o.asked} ${g}.`;
  return o.wants ? `${t.name} needs ${g}, so they pay a little over the market price.` : `${t.name} doesn't need ${g}, so they pay under the market price.`;
}

function dayPage(st, ui) {
  const p = player(st);
  const fee = feeThisWeek(st);
  const coming = incomingCoins(st);
  const offers = st.offers.map((o) => offerCard(st, o, ui)).join('');
  const callable = aliveRivals(st).some((t) => canCall(st, t));
  let cashLine = '';
  if (p.cash + coming < fee) {
    cashLine = `<p class="alert">Tonight's fee is ${fee}. You have ${p.cash} cash${coming ? ` + ${coming} coming tonight` : ''}. Sell something at the Market, or a fire sale takes your goods at half price.</p>`;
  } else if (p.cash < fee) {
    cashLine = `<p class="small good">Cash ${p.cash} + ${coming} coins coming tonight: the ${fee}-coin fee is covered (if they pay in full).</p>`;
  }
  return `
    ${hint(ui, 'offer', `Fair: hand over what you promised. Cheat: hand over less and keep the rest; the button shows how likely they are to notice. No: send them away. Rivals cheat too: count their goods when they look shifty. Deals arrive at night.`)}
    ${cashLine}
    ${offers || `<article class="card empty"><p>The lane is running dry: no rival has a deal for you today.</p><p class="small muted">A trader came to town instead (see below), or call a rival over.</p></article>`}
    <p class="callline">${st.called ? 'You have used this week\'s call.' : callable ? `Want something? <button class="link" data-act="tab" data-tab="rivals">Call a rival over</button> (one a week).` : 'Nobody will answer a call this week.'}</p>
    ${townCard(st)}`;
}

function lineHtml(st, l) {
  const t = l.rival != null ? st.traders[l.rival] : null;
  const cls = `${l.tone}${l.big ? ' big' : ''}${l.small ? ' quiet' : ''}${l.rep != null ? ' repdrop' : ''}`;
  if (t && l.text.startsWith(t.name + ' ')) return `<li class="${cls}">${chip(t)} ${esc(l.text.slice(t.name.length + 1))}</li>`;
  return `<li class="${cls}">${esc(l.text)}</li>`;
}

/** Tonight's cheaters, and what you do about them. */
function confrontCards(st) {
  return st.grievances
    .map((g) => {
      const t = st.traders[g.rival];
      if (t.bankrupt) return '';
      const how = { light: 'a light sack', water: 'duds', swap: 'a switcheroo', iou: 'an unpaid debt' }[g.method] || 'a cheat';
      if (g.done) {
        const res = {
          refund: g.result ? `${t.name} paid you back ${g.result} coins.` : `${t.name} refused to pay back a coin. Now they're cross with you, too.`,
          shame: `You told the whole lane about ${t.name}. Their trade will suffer for ${BAL.shameWeeks} weeks.`,
          cut: `You cut ${t.name} off. They won't come by for ${BAL.cutWeeks} weeks.`,
          let: `You let ${t.name} off this time.`,
        }[g.done];
        return `<article class="card confront done"><p>${faceSvg(t)} ${esc(res)}</p></article>`;
      }
      const odds = refundOdds(st, t);
      const band = odds >= 0.6 ? 'likely' : odds >= 0.35 ? 'maybe' : 'unlikely';
      return `<article class="card confront">
        <h3>${faceSvg(t)} ${esc(t.name)} cheated you with ${how} (${g.value} coins)</h3>
        <div class="cbtns">
          <button class="cb" data-act="confront" data-g="${g.id}" data-how="refund"><b>Demand it back</b><small>pays up: ${band} (~${pctOf(odds)})</small></button>
          <button class="cb" data-act="confront" data-g="${g.id}" data-how="shame"><b>Spread the word</b><small>their trade suffers ${BAL.shameWeeks} wks</small></button>
          <button class="cb" data-act="confront" data-g="${g.id}" data-how="cut"><b>Cut them off</b><small>no visits for ${BAL.cutWeeks} wks</small></button>
          <button class="cb let" data-act="confront" data-g="${g.id}" data-how="let"><b>Let it go</b><small>nothing happens</small></button>
        </div>
      </article>`;
    })
    .join('');
}

function nightPage(st, ui) {
  const all = ledgerLines(st);
  const mine = all.filter((l) => !l.witness);
  // Big moments first; routine lines after.
  const lines = [...mine.filter((l) => l.big), ...mine.filter((l) => !l.big && !l.small), ...mine.filter((l) => l.small)].map((l) => lineHtml(st, l)).join('');
  const open = !st.result && st.grievances.some((g) => !g.done && !st.traders[g.rival].bankrupt);
  const seen = all.filter((l) => l.witness).map((l) => lineHtml(st, l)).join('');
  const story = weekStory(st);
  const storyCard = story
    ? `<article class="card story"><h3>Your worth this week: <span class="${story.total >= 0 ? 'good' : 'bad'}">${signed(story.total)}</span></h3>
      <ul>${story.rows.filter((r) => r.v !== 0).map((r) => `<li><span>${esc(r.label)}</span><b class="${r.v >= 0 ? 'good' : 'bad'}">${signed(r.v)}</b></li>`).join('')}</ul>
      <p class="small muted">Worth = cash + your goods at what the market pays for them today${investedOf(st, player(st)) ? ` + upgrades at what you paid (${investedOf(st, player(st))})` : ''}${lentOf(st, player(st)) ? ` + coins lent out (${lentOf(st, player(st))})` : ''}. Selling never lowers it. Prices move each dawn, so a good week can still dip.</p></article>`
    : '';
  const max = Math.max(1, ...st.traders.map((x) => x.worth || 0));
  const rows = standings(st)
    .map((t, i) => {
      const w = t.bankrupt ? 0 : Math.max(2, Math.round(((t.worth || 0) / max) * 100));
      const label = t.isPlayer ? '<b>You</b>' : esc(t.name);
      return `<li class="${t.isPlayer ? 'me' : ''}${t.bankrupt ? ' out' : ''}">
        <span class="rank">${t.bankrupt ? '✗' : i + 1}</span>
        <span class="fc">${faceSvg(t, t.isPlayer ? 2 : t.trust)}</span>
        <span class="who" style="--c:${t.color}">${label}${t.bankrupt && !t.isPlayer ? ` <small>${esc(typeName(t))}</small>` : ''}</span>
        <span class="bar"><span style="width:${w}%;--c:${t.color}"></span></span>
        <span class="num">${t.bankrupt ? `out wk ${t.outWeek}` : n(t.worth)}</span>
      </li>`;
    })
    .join('');
  return `
    ${hint(ui, 'night', 'At night deals settle and cheats come out. Everyone pays the stall fee; anyone who can\'t is out.')}
    <article class="card ledger"><h2>Night · ${esc(weekShort(st))}</h2><ul>${lines}</ul></article>
    ${open && ui.needChoice ? '<p class="alert">Decide what to do about each cheat first (or let it go).</p>' : ''}
    ${st.result ? '' : confrontCards(st)}
    ${seen ? `<article class="card lane"><h3>Seen in the lane tonight</h3><ul>${seen}</ul></article>` : ''}
    ${storyCard}
    <article class="card standings"><h3>Net worth tonight</h3><ol>${rows}</ol></article>`;
}

// ---------------------------------------------------------------------------
// Market

export function market(st, ui) {
  const p = player(st);
  const open = st.phase === 'day';
  const rivalOnly = rulesOf(st).rivalOnly || [];
  const rows = st.goods
    .filter((g) => !GOODS[g].unique || p.stock[g])
    .map((g) => {
      const price = priceOf(st, g);
      const was = st.prevPrices[g] ?? price;
      const d = price - was;
      const arrow = d > 0 ? `<b class="up">▲${d}</b>` : d < 0 ? `<b class="down">▼${-d}</b>` : '<b class="flat">=</b>';
      const have = p.stock[g] || 0;
      const q = Math.max(1, ui.qty[g] || 1);
      const qb = quote(st, g, q, 'b');
      const qs = quote(st, g, q, 's');
      const mb = open ? maxBuy(st, g) : 0;
      const ms = open ? maxSell(st, g) : 0;
      const onlyRivals = rivalOnly.includes(g) || GOODS[g].unique;
      const room = onlyRivals
        ? `<small class="only">only from rivals · market buys ${marketLeft(st, g, 's')} more</small>`
        : `<small>market sells ${marketLeft(st, g, 'b')} · buys ${marketLeft(st, g, 's')} more this week</small>`;
      const sp = st.special && st.special.good === g && st.special.left ? `<small class="spc">★ ${st.special.kind === 'buyer' ? 'buyer' : 'peddler'} today: ${st.special.left} at ${Math.max(1, Math.round(price * st.special.mult))}</small>` : '';
      return `
      <li class="mrow${sp ? ' special' : ''}">
        <div class="mgood">${goodIcon(g)}<span><b>${GOODS[g].name}</b><small>${have ? `you have ${have}` : 'you have none'}</small></span></div>
        <div class="mprice"><span class="num">${price}</span> ${arrow}<small>buy ${Math.ceil(price * BAL.buySpread)} · sell ${sellOf(st, g)}</small></div>
        <div class="mroom">${room}${sp}</div>
        <div class="mstep">
          <button class="step" data-act="qty" data-g="${g}" data-d="-1" aria-label="Fewer ${GOODS[g].name}" ${q <= 1 ? 'disabled' : ''}>−</button>
          <input class="qin" type="number" inputmode="numeric" min="1" max="99" value="${q}" data-g="${g}" aria-label="How many ${GOODS[g].name}">
          <button class="step" data-act="qty" data-g="${g}" data-d="1" aria-label="More ${GOODS[g].name}">+</button>
        </div>
        <div class="mbtns">
          <span class="pair"><button class="buy" data-act="buy" data-g="${g}" ${open && qb.ok && qb.total <= p.cash ? '' : 'disabled'}>Buy ${q} <small>−${qb.total}</small></button><button class="maxb" data-act="buy" data-g="${g}" data-q="${mb}" ${mb > 0 ? '' : 'disabled'} title="Buy as many as you can: ${mb}, for ${mb ? quote(st, g, mb, 'b').total : 0} coins">${'<span class="w">Buy </span>'}max${mb ? ` ${mb}` : ''}</button></span>
          <span class="pair"><button class="sell" data-act="sell" data-g="${g}" ${open && have >= q && qs.ok ? '' : 'disabled'}>Sell ${q} <small>+${qs.total}</small></button><button class="maxb" data-act="sell" data-g="${g}" data-q="${ms}" ${ms > 0 ? '' : 'disabled'} title="Sell as many as the market takes: ${ms}, for ${ms ? quote(st, g, ms, 's').total : 0} coins">${'<span class="w">Sell </span>'}${ms && ms === have ? 'all' : 'max'}${ms ? ` ${ms}` : ''}</button></span>
        </div>
      </li>`;
    })
    .join('');
  return `
    ${open ? hint(ui, 'market', `Buy before a rise, sell into a spike. The market pays ${Math.round((1 - BAL.sellSpread) * 100)}% under the price and charges ${Math.round((BAL.buySpread - 1) * 100)}% over it, and only takes a few of each good a week, so rival deals usually pay better.`) : ''}
    <p class="mhead">${open ? `Cash ${n(p.cash)}${incomingCoins(st) ? ` (+${incomingCoins(st)} tonight)` : ''} · fee tonight ${feeThisWeek(st)}` : st.phase === 'dawn' ? 'The market opens when you open your stall.' : 'The market is closed for the night.'}</p>
    ${st.special && st.special.left && st.phase !== 'night' ? `<p class="spline">★ ${esc(specialText(st))}</p>` : ''}
    <ul class="market${open ? '' : ' closed'}">${rows}</ul>
    ${upgrades(st)}`;
}

/** Things to spend coins on: each costs something real. */
function upgrades(st) {
  const p = player(st);
  const me = netWorth(st, p);
  const others = aliveRivals(st).map((t) => t.worth || 0);
  const rank = (w) => 1 + others.filter((x) => x > w).length;
  const item = (what, title, body, owned, spent) => {
    const why = shopWhyNot(st, what);
    const cost = shopCost(st, what);
    let effect;
    if (!spent) effect = 'Counted in your worth at what you paid: your rank doesn\'t change.';
    else {
      const drop = rank(me - cost) > rank(me);
      effect = `Spent, not kept: worth −${cost}.${drop ? ` <b class="bad">Drops you to ${ordinal(rank(me - cost))}.</b>` : ''}`;
    }
    if (owned) return `<li class="owned"><span><b>${title}</b><small>${body}</small></span><span class="buyup owned" aria-label="Owned">✓ Owned</span></li>`;
    const short = why === 'cash';
    const label = why === 'soon' ? `Again in wk ${st.perks.crier + BAL.crierWeeks}` : why === 'clean' ? 'Nothing to hush' : short ? `${cost} coins · need ${cost - p.cash} more` : `Buy · ${cost} coins`;
    return `<li><span><b>${title}</b><small>${body}</small><small class="eff">${effect}</small></span><button class="buyup${short ? ' short' : why ? '' : ' can'}" data-act="shop" data-what="${what}" ${why ? 'disabled' : ''}>${label}</button></li>`;
  };
  return `<article class="card upgrades"><h3>Spend on your stall</h3><ul>
    ${item('cart', 'A bigger cart', `Market takes ${Math.round((BAL.cartMult - 1) * 100)}% more of each good, and pays you a little better. Rest of the level.`, st.perks.cart)}
    ${item('counter', 'Hire a counter', 'Counting a rival\'s goods costs half and finds more tricks. Rest of the level.', st.perks.counter)}
    ${item('crier', 'Pay the town crier', `Spread good words about you: reputation gets better by ${BAL.crierHeat}. Once every ${BAL.crierWeeks} weeks.`, false, true)}
  </ul><p class="small muted">Gossip about a rival: on their card in Rivals.</p></article>`;
}

// ---------------------------------------------------------------------------
// Rivals

function tagSection(st, t, ui) {
  if (t.bankrupt) return t.tag ? `<p class="small">${t.tag.ok || t.tag.type === t.type ? '✓ Your guess was right.' : `✗ You guessed ${esc(TYPES[t.tag.type].name)}.`}</p>` : '';
  if (t.tag && t.tag.ok) return `<p class="small good">✓ ${esc(TYPES[t.type].name)}${t.tag.reward ? ` (+${t.tag.reward} paid)` : ''}. ${esc(TYPES[t.type].blurb)} Odds about them are now exact.</p>`;
  const picking = ui.tagging === t.id;
  const reward = tagReward(st, t);
  if (picking) {
    const opts = typePool(st)
      .map((ty) => `<button class="typeopt" data-act="tag" data-id="${t.id}" data-type="${ty}"><b>${esc(TYPES[ty].name)}</b><small>${esc(TYPES[ty].blurb)}</small></button>`)
      .join('');
    return `<div class="typepick"><p class="small">What is ${esc(t.name)}? Paid on the spot: right <b class="good">+${reward}</b>${t.history.filter((h) => !h.noDeal).length < 2 ? ' (more once you\'ve dealt with them twice)' : ''}, wrong <b class="bad">−${tagCost(st)}</b>. Two rivals can be the same type.</p>${opts}<button class="link" data-act="tag-close">Cancel</button></div>`;
  }
  if (st.week >= rulesOf(st).weeks) return '';
  if (!canTag(st, t)) return `<p class="small muted">Your last guess didn't fit. Guess again in week ${t.tagLock}.</p>`;
  return `<button class="call guess" data-act="tag-open" data-id="${t.id}">Guess ${esc(t.name)}'s type</button>`;
}

export function rivalsPage(st, ui) {
  const cards = st.traders
    .filter((t) => !t.isPlayer)
    .map((t) => {
      const notes = t.notes.map((x) => `<li><small>wk ${x.w}</small> ${esc(x.text)}</li>`).join('');
      const heard = notes ? `<p class="small muted">Heard around town:</p><ul class="rnotes">${notes}</ul>` : '';
      const callable = canCall(st, t);
      const goods = Object.keys(t.stock).filter((g) => t.stock[g] > 0);
      const open = ui.calling === t.id;
      const reveal = t.bankrupt || st.result;
      const msg = ui.callMsg && ui.callMsg.id === t.id ? `<p class="small bad">${esc(ui.callMsg.text)}</p>` : '';
      const known = (t.known || []).map((k) => `<li>${esc(traitText(t, k))}</li>`).join('');
      const knownHtml = known && !reveal ? `<p class="small muted">What you know:</p><ul class="rnotes">${known}</ul>` : '';
      const gw = shopWhyNot(st, 'gossip', t.id);
      const gossip = !t.bankrupt && st.phase !== 'night' && !st.result
        ? `<button class="call gossip${gw === 'cash' ? ' short' : ''}" data-act="shop" data-what="gossip" data-id="${t.id}" ${gw ? 'disabled' : ''}>Buy gossip<small>${gw === 'used' ? 'once a week' : gw === 'cash' ? `${shopCost(st, 'gossip')} coins · can't afford` : `${shopCost(st, 'gossip')} coins`}</small></button>`
        : '';
      const mine = Object.keys(player(st).stock).filter((g) => player(st).stock[g] > 0 && !GOODS[g].unique);
      const guessHtml = tagSection(st, t, ui);
      const guessBtn = guessHtml.startsWith('<button class="call guess"') ? guessHtml.replace('class="call guess"', 'class="call guess"').replace(/>Guess (.*?)'s type</, '>Guess type<small>right pays coins</small><') : '';
      const day = !t.bankrupt && st.phase === 'day';
      const callBtn = day && callable ? `<button class="call${open ? ' on' : ''}" data-act="call-open" data-id="${t.id}" aria-expanded="${open}">Call over<small>${open ? 'pick below' : 'one a week'}</small></button>` : '';
      const callNote = day && !callable ? `<p class="small muted">${st.called ? 'You have used this week\'s call.' : `${esc(t.name)} won't come when you call.`}</p>` : '';
      const controls = [guessBtn, gossip, callBtn].join('');
      const pitchBtns = mine.map((g) => {
        const q = Math.min(player(st).stock[g], 8);
        return `<button class="ask sell" data-act="pitch" data-id="${t.id}" data-g="${g}" data-q="${q}">${goodIcon(g)} Offer ${q} ${GOODS[g].name}</button>`;
      }).join('');
      const askList = day && callable && open
        ? `<div class="askfor"><p class="small">Ask ${esc(t.name)} for:</p>${goods.map((g) => `<button class="ask" data-act="call" data-id="${t.id}" data-g="${g}">${goodIcon(g)} ${GOODS[g].name} <small>(${t.stock[g]})</small></button>`).join('') || '<p class="small muted">nothing to sell</p>'}
              ${pitchBtns ? `<p class="small">Or sell them yours (they name a price in coins):</p>${pitchBtns}` : ''}</div>`
        : '';
      return `
      <article class="card rival${t.bankrupt ? ' out' : ''}">
        <header>${faceSvg(t)} <b>${esc(t.name)}</b> ${moodPill(t)} ${tagChip(t)}
          ${reveal ? `<span class="typecard">${esc(typeName(t))}</span>` : ''}${t.cut > st.week ? `<span class="ribbon">cut off to wk ${t.cut}</span>` : ''}</header>
        ${t.intro && !reveal ? `<p class="intro small">${esc(t.intro)}</p>` : ''}
        ${reveal ? `<p class="small">${esc(TYPES[t.type].blurb)}</p>` : ''}
        <p class="small">${recordPill(t)} ${t.bankrupt ? `· out in week ${t.outWeek}` : ''}${t.partner ? ' · <b class="good">your partner</b>' : ''}${!t.bankrupt && laneCount(st, t) ? ' · <span class="lanechip">! cheats other stalls</span>' : ''}</p>
        ${guessHtml && !guessBtn ? guessHtml : ''}
        ${knownHtml}
        ${heard}
        ${msg}
        ${controls ? `<div class="rctl">${controls}</div>` : ''}
        ${callNote}
        ${askList}
      </article>`;
    })
    .join('');
  const rb = repBand(st.heat);
  return `<p class="mhead"><b>Mood</b> is how a rival feels about you (friendly rivals count less). <b>Record</b> is how they've dealt with you. Types stay hidden until a rival is out, but you can guess them.</p>
    <p class="small repline">Your reputation: <b class="rep r${rb}">${esc(repWord(st.heat))}</b>. ${rb === 0 ? 'Nobody suspects a thing.' : rb <= 2 ? 'People talk: every cheat, caught or not, gets around. It fades week by week.' : 'Everyone counts your goods twice and offers less. Lie low for a while.'}</p>
    <p class="small legend">Record: <i class="h good">✓</i> dealt fair · <i class="h bad">✗</i> cheated you (or tried) · <i class="h caught">!</i> caught your cheat</p>${cards}`;
}

// ---------------------------------------------------------------------------
// Overlays: title, setup, result, bankruptcy prompt, menu, season break

/** The logo: the 1 drawn with a base so it never reads as a 7. */
export const LOGO = `<h1 class="logo"><span class="ring">9</span> Liars, <span class="ring one"><svg viewBox="0 0 20 32" role="img" aria-label="1"><path d="M5 9l6-5v24M5 28h12" fill="none" stroke="currentColor" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"/></svg></span> Market</h1>`;

/** Start bonus for a level, from your best finish in the level before. */
export function startBonus(prog, level) {
  const best = (prog.best || {})[level - 1];
  return best === 1 ? 25 : best === 2 ? 10 : 0;
}

function levelCards(prog) {
  const out = [];
  for (let l = 1; l <= 10; l++) {
    const r = LEVELS[l];
    const locked = l > prog.unlocked;
    const best = (prog.best || {})[l];
    const badge = best === 1 ? '<span class="won">won</span>' : best ? `<span class="best">best ${ordinal(best)}</span>` : '';
    out.push(
      locked
        ? `<div class="lvl locked" title="Finish top 2 in level ${l - 1} to unlock"><b>${l}</b><span>${esc(r.title)}</span><small>🔒 top 2 in level ${l - 1}</small></div>`
        : `<button class="lvl${l === prog.level ? ' on' : ''}" data-act="pick-level" data-level="${l}"><b>${l}</b><span>${esc(r.title)}</span><small>${r.rivals} rivals · ${r.weeks} wks</small>${badge}</button>`,
    );
  }
  return `<div class="lvls">${out.join('')}</div>`;
}

export function titleScreen(prog, save, tap) {
  const lvl = levelRules(prog.level);
  const cont = save && save.state && !save.state.result;
  const cs = cont ? save.state : null;
  const doodleFace = faceSvg({ color: '#c0392b', trust: 2, bankrupt: false });
  return `
    <div class="sheet title-sheet">
      ${LOGO}
      <p class="tag">Stick-figure traders with hidden personalities, one market, one rising stall fee. You start against 4 rivals; the market fills up to 9 liars as you climb.</p>
      ${cont ? `<button class="big" data-act="continue">Continue <small>${esc(levelRules(cs.level).title)} · ${esc(dateLine(cs))}</small></button>` : ''}
      <button class="big${cont ? ' alt' : ''}" data-act="play">${cont ? 'New game' : 'Play'} <small>Level ${prog.level}: ${esc(lvl.title)}</small></button>
      ${levelCards(prog)}
      <details class="how"><summary>How to play</summary>
        <ul class="howto">
          <li><span class="hdraw">☀ → ☾</span><span>Each week: news at dawn, trade in the day, settle at night. ${tap} <b>Next</b> (or press Space). No timer.</span></li>
          <li><span class="hdraw"><i class="pill fair">Fair</i><i class="pill cheat">Cheat</i><i class="pill no">No</i></span><span>Rivals bring offers. <b>Cheat</b> hands over less; the button shows the risk they notice. Friendly rivals rarely count. Later levels add new tricks: duds, switcheroos, unpaid debts.</span></li>
          <li><span class="hdraw">👀</span><span>Rivals cheat you the same ways. Watch for shifty looks, read their record, and confront cheaters at night.</span></li>
          <li><span class="hdraw"><i class="rep r0">Spotless</i></span><span>Your <b>reputation</b>: every cheat gets talked about. The worse it is, the closer everyone counts. Clean runs and master liars can both win.</span></li>
          <li><span class="hdraw">${doodleFace}<i class="h good">✓</i><i class="h bad">✗</i></span><span>The face is their <b>mood</b> toward you. The ✓ ✗ marks are their <b>record</b>: who shorted whom.</span></li>
          <li><span class="hdraw">${goodIcon('coins')}🔍</span><span>Pay a few coins to <b>count their goods</b> before you answer: a liar who's caught hands over everything.</span></li>
          <li><span class="hdraw">?</span><span>Guess a rival's type: paid on the spot, and their odds become exact. Wrong guesses cost a little.</span></li>
          <li><span class="hdraw">🛒</span><span>Spend coins on a bigger cart, a hired counter, gossip or the town crier. Lead by a lot and the guild takes a levy.</span></li>
          <li><span class="hdraw">🏁</span><span>The fee rises all year; can't pay and you're out. Be the last stall standing, or the richest at the end. A top-2 finish unlocks the next level.</span></li>
        </ul>
      </details>
      <p class="small muted">Fonts: Patrick Hand by Patrick Wagesreiter, Gochi Hand by Juan Pablo del Peral (SIL OFL 1.1)</p>
    </div>`;
}

export function setupScreen(level, picked, bonus = 0) {
  const rules = levelRules(level);
  const cards = rules.catalog
    .map((g) => {
      const on = picked.includes(g);
      const rises = BEATS.filter((b) => (b.fx[g] || 1) > 1 && b.from <= rules.weeks).map((b) => b.title);
      return `<button class="pick${on ? ' on' : ''}" data-act="pick" data-g="${g}" aria-pressed="${on}">
        ${goodIcon(g, 'gi gi-lg')}
        <span class="pt"><b>${GOODS[g].name}</b>
        <small>${startUnits(g)} × ${GOODS[g].base} coins</small>
        <small class="rises">${rises.length ? `rises: ${esc(rises.slice(0, 2).join(', '))}` : 'steady'}</small></span>
      </button>`;
    })
    .join('');
  const ready = picked.length === rules.pick;
  const cols = Math.ceil(rules.catalog.length / 2);
  return `
    <div class="sheet setup-sheet">
      <p class="kicker">Level ${level}: ${esc(rules.title)} · ${rules.weeks} weeks · ${rules.rivals} rivals</p>
      <h2>Pick ${rules.pick} goods to start with</h2>
      <p class="small">Each is about 60 coins of stock. You also get ${BAL.startCash} coins${bonus ? ` <b class="good">+${bonus} head start</b> for your last finish` : ''}.</p>
      ${newTrick(level) ? `<p class="small trickline">New trick this level: <b>${esc(METHODS[newTrick(level)].name)}</b> (${esc(METHODS[newTrick(level)].verb)}).</p>` : ''}
      <div class="picks" style="--cols:${cols}">${cards}</div>
      <div class="sticky-foot"><button class="big" data-act="start" ${ready ? '' : 'disabled'}>${ready ? 'Open my stall' : `Pick ${rules.pick - picked.length} more`}</button></div>
    </div>`;
}

export function resultScreen(st, prog) {
  const r = st.result;
  const p = player(st);
  const rows = standings(st)
    .map((t) => `<li class="${t.isPlayer ? 'me' : ''}${t.bankrupt ? ' out' : ''}">
        ${faceSvg(t, t.isPlayer ? 2 : t.trust)} <b>${t.isPlayer ? 'You' : esc(t.name)}</b> ${t.isPlayer ? '' : `<span class="typecard">${esc(typeName(t))}</span>${t.tag ? (t.tag.type === t.type ? ' <span class="good">✓ guessed</span>' : ' <span class="bad">✗ guess</span>') : ''}`}
        <span class="num">${t.bankrupt ? `out wk ${t.outWeek}` : n(t.worth)}</span></li>`)
    .join('');
  const rules = rulesOf(st);
  const s = st.stats;
  const next = st.level + 1;
  const top2 = !p.bankrupt && r.place <= 2;
  const unlockLine = next > 10 && st.level >= 10
    ? top2 ? 'Endless years unlocked: every year a new market.' : 'Finish in the top 2 to keep going.'
    : top2
      ? `<b class="good">Level ${next} unlocked!</b> ${r.win ? 'Head start next level: +25 coins.' : 'Head start next level: +10 coins (win for +25).'}`
      : `Finish in the <b>top 2</b> to unlock level ${next}. You came ${ordinal(r.place)}.`;
  const canNext = prog.unlocked >= next;
  return `
    <div class="sheet result-sheet ${r.win ? 'win' : 'lose'}">
      ${top2 ? `<div class="splat" aria-hidden="true">${Array.from({ length: 24 }, (_, i) => `<i style="--i:${i}"></i>`).join('')}</div>` : ''}
      <div class="bigstamp ${r.win ? 'win' : top2 ? 'mid' : 'lose'}">${esc(resultTitle(r))}</div>
      ${top2 ? podiumHtml(st) : ''}
      <p class="kicker">Level ${st.level}: ${esc(rules.title)} · ${r.reason === 'bust' ? `out in week ${r.week}` : `week ${r.week}`}</p>
      <p>${r.win ? (r.reason === 'last' ? 'Every rival packed up before you did.' : `You finished the year with ${n(p.worth)} coins, more than anyone.`) : r.reason === 'bust' ? `Your best week was week ${s.bestWeek} (${n(s.bestWorth)} coins).` : `You finished ${ordinal(r.place)} with ${n(p.worth)} coins.`}</p>
      <p class="unlock">${unlockLine}</p>
      <ul class="final">${rows}</ul>
      <p class="small">Fair deals ${s.fair} · cheats ${s.cheats} (caught ${s.caught})${Object.entries(s.m || {}).filter(([, v]) => v.n).map(([m, v]) => ` · ${esc(methodName(m))} ×${v.n}`).join('')} · bluffs you caught ${s.exposed} · cheated by rivals ${s.shorted} · confronts ${s.confronts || 0} · right guesses ${s.tagsRight} · reputation: ${esc(repWord(st.heat))}</p>
      <p class="small muted">${s.cheats === 0 ? 'A clean run: not one cheat.' : s.caught === 0 ? 'Master liar: never caught.' : ''}</p>
      <div class="row">
        ${canNext ? `<button class="big" data-act="next-level">Level ${Math.min(prog.unlocked, next)} →</button><button class="big alt" data-act="retry">Play again</button>` : `<button class="big" data-act="retry">Try again</button>`}
        <button class="big alt" data-act="menu">Menu</button>
      </div>
    </div>`;
}

/** The top three on a podium: 2nd, 1st, 3rd. */
function podiumHtml(st) {
  const top = standings(st).filter((t) => !t.bankrupt).slice(0, 3);
  const order = [top[1], top[0], top[2]].filter(Boolean);
  return `<div class="podium" aria-label="Podium">${order
    .map((t) => {
      const place = top.indexOf(t) + 1;
      return `<div class="pod p${place}${t.isPlayer ? ' me' : ''}"><span class="pface">${faceSvg(t, t.isPlayer ? 3 : t.trust)}</span><b>${t.isPlayer ? 'You' : esc(t.name)}</b><span class="block">${ordinal(place)}</span></div>`;
    })
    .join('')}</div>`;
}

/** `noAds`: the web version, where the Moneylender lends on the same terms without an ad. */
export function bustPrompt(st, adOk, noAds = false) {
  const b = st.pendingBust;
  return `
    <div class="sheet bust-sheet">
      <h2>${b.loanDefault ? "You can't repay the Moneylender" : "You can't pay tonight's fee"}</h2>
      <p>You're ${b.short} coins short${b.loanDefault ? '' : ` of the ${b.fee}-coin fee, even after a fire sale`}.</p>
      <button class="big" data-act="give-up">Close my stall</button>
      ${b.canLoan && (adOk || noAds) ? `<div class="aside-buy"><p class="small">Or the Moneylender covers you (repay +20% within 8 weeks).</p><button class="reward ghost" data-act="loan">${noAds ? 'Take the loan' : '▶ Watch an ad for the loan'}</button></div>` : `<p class="small muted">${b.loanDefault ? 'The Moneylender takes what is left.' : st.lenderUsed ? 'The Moneylender only lends once a year.' : 'Ads are not available right now, so no loan tonight.'}</p>`}
    </div>`;
}

export function menuScreen(st, ui) {
  return `
    <div class="sheet menu-sheet">
      <h2>Paused</h2>
      <p class="small muted">${esc(levelRules(st.level).title)} · ${esc(dateLine(st))}. Your game saves every week.</p>
      <button class="big" data-act="menu-close">Resume</button>
      <button class="big alt" data-act="sound">Sound: ${ui.muted ? 'off' : 'on'}</button>
      <button class="big alt" data-act="restart">Restart level ${st.level}</button>
      <button class="big alt" data-act="menu">Back to the menu</button>
    </div>`;
}

export function seasonScreen(st) {
  const total = Math.ceil(rulesOf(st).weeks / 13);
  const n2 = Math.floor((st.week - 1) / 13) + 1;
  const season = ['Spring', 'Summer', 'Autumn', 'Winter'][n2 - 1];
  const left = aliveRivals(st).length;
  return `
    <div class="sheet season-sheet">
      <p class="kicker">Season ${n2} of ${total}</p>
      <h2>${season} begins</h2>
      <p>${left} rival${left === 1 ? '' : 's'} still trading. ${esc(goalLine(st))}.</p>
      <p class="small muted">Your game saves every week. Stop any time and pick Continue from the menu.</p>
      <button class="big" data-act="season-ok">Keep trading</button>
    </div>`;
}
