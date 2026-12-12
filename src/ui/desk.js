// desk.js: the notebook page beside the market. Pure HTML-string builders;
// main.js owns the state, the clicks and when to re-render.

import { GOODS, TYPES, calendar, levelRules, startUnits, BEATS } from '../core/data.js';
import {
  player, priceOf, askOf, bidOf, netWorth, feeThisWeek, offerValue, canCheat, canCall, aliveRivals, standings, rulesOf, COINS,
} from '../core/engine.js';
import { goodIcon, SPEAKER_ON, SPEAKER_OFF } from './icons.js';
import { esc, goodName, dateLine, weekOf, headline, forecast, movers, trustWord, ledgerLines, offerVerdict, typeName, resultTitle, ordinal } from './text.js';

// ---------------------------------------------------------------------------
// Small pieces

/** A tiny stick-figure face for cards: head, eyes, mouth by trust, prop colour. */
export function faceSvg(t, trust = t.trust, revealed = false) {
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
    `<path d="M9 14h.6M15 14h.6${mouth.startsWith('M') ? '' : ''}" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>` +
    `<path d="${mouth}" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>` +
    (revealed ? '' : '') +
    `</svg>`
  );
}

const chip = (t) => `<span class="chip" style="--c:${t.color}">${esc(t.name)}</span>`;
const n = (v) => Math.round(v).toLocaleString('en-US');

// ---------------------------------------------------------------------------
// HUD

export function hud(st, ui) {
  const p = player(st);
  const fee = feeThisWeek(st);
  const short = st.phase !== 'night' && p.cash < fee;
  const c = calendar(st.week);
  return `
    <div class="hud-date">
      <b>${esc(dateLine(st))}</b>
      <small>${esc(weekOf(st))} · ${c.season}</small>
    </div>
    <div class="hud-stats">
      <span class="stat"><i>Cash</i><b>${n(p.cash)}</b></span>
      <span class="stat"><i>Worth</i><b>${n(netWorth(st, p) + inTransit(st))}</b></span>
      <span class="stat fee${short ? ' short' : ''}" title="Stall fee tonight"><i>Fee${st.phase === 'night' ? ' paid' : ' tonight'}</i><b>${fee}</b></span>
    </div>
    <button class="icon snd" data-act="sound" aria-label="${ui.muted ? 'Sound off' : 'Sound on'}">${ui.muted ? SPEAKER_OFF : SPEAKER_ON}</button>`;
}

/** What you handed over today: deals settle at night, so until then count it
 * as still yours instead of letting Worth dip after every deal. */
function inTransit(st) {
  if (st.phase !== 'day') return 0;
  let v = 0;
  for (const o of st.offers) {
    if (!o.answer || o.answer === 'no' || !o.sent) continue;
    v += o.want.good === COINS ? o.sent : o.sent * priceOf(st, o.want.good);
  }
  return Math.round(v);
}

export function tabs(st, ui) {
  const t = (id, label, badge = '') =>
    `<button role="tab" class="tab${ui.tab === id ? ' on' : ''}" data-act="tab" data-tab="${id}" aria-selected="${ui.tab === id}">${label}${badge}</button>`;
  const open = st.phase === 'day' ? st.offers.filter((o) => !o.answer).length : 0;
  const todayLabel = st.phase === 'dawn' ? 'News' : st.phase === 'day' ? 'Offers' : 'Night';
  return t('today', todayLabel, open ? `<span class="badge">${open}</span>` : '') + t('market', 'Market') + t('rivals', 'Rivals');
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

function dawnPage(st, ui) {
  const h = headline(st);
  const f = forecast(st);
  const p = player(st);
  const mine = Object.keys(p.stock).filter((g) => p.stock[g] > 0);
  const rows = mine
    .map((g) => {
      const now = priceOf(st, g);
      const was = st.prevPrices[g] ?? now;
      const d = now - was;
      const arrow = d > 0 ? `<b class="up">▲${d}</b>` : d < 0 ? `<b class="down">▼${-d}</b>` : '<b class="flat">=</b>';
      return `<li>${goodIcon(g)} <span>${GOODS[g].name}</span> <span class="num">${now}</span> ${arrow} <small>you have ${p.stock[g]}</small></li>`;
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
  return `
    ${hint(ui, 'dawn', `Each week starts with the news. ${rules.forecast >= 1 ? 'This spring the forecast is always right.' : 'Forecasts can be wrong.'} Goods that will rise are worth holding; sell them when they peak.`)}
    <article class="card headline ${st.mood || ''}">
      <span class="tape"></span>
      <p class="kicker">${esc(dateLine(st))} <small>${esc(weekOf(st))}</small></p>
      <h2>${esc(h.title)}</h2>
      <p class="fx">${esc(h.fx)}</p>
      ${rows ? `<ul class="prices">${rows}</ul>` : '<p class="muted">Your stall is empty. Buy at the Market tab.</p>'}
    </article>
    ${f ? `<article class="card forecast">
      <h3>${f.last ? 'Last week of the year' : 'Forecast for next week'}</h3>
      <p>${esc(f.title)}</p>
      ${f.fx ? `<p class="fx">${esc(f.fx)}</p>` : ''}
      ${f.last ? '' : `<p class="sure">${f.trusted ? (f.sure >= 1 && !ui.trustedNow ? 'Always right this level' : 'Certain') : `${Math.round(f.sure * 100)}% sure`}</p>`}
      ${moverText}
      ${canTrust ? `<button class="reward" data-act="trust-forecast">▶ Watch an ad: make this forecast certain</button>` : ''}
    </article>` : ''}
    ${notes ? `<article class="card notes"><h3>Seen at dawn</h3><ul>${notes}</ul></article>` : ''}`;
}

function offerCard(st, o, ui) {
  const t = st.traders[o.rival];
  const v = offerValue(st, o);
  const verdict = offerVerdict(st, o);
  const p = player(st);
  const have = o.want.good === COINS ? p.cash : p.stock[o.want.good] || 0;
  const cover = o.answer || have >= o.want.qty;
  const cheatOk = canCheat(o);
  const stamp = o.answer ? `<div class="stamp ${o.answer}">${o.answer === 'fair' ? 'FAIR' : o.answer === 'cheat' ? 'CHEAT' : 'NO'}</div>` : '';
  const sent = o.answer === 'cheat' ? `<p class="small">You'll hand over ${goodName(o.want.good, o.sent)} and keep ${o.want.qty - o.sent} back.</p>` : '';
  return `
    <article class="card offer${o.answer ? ' answered' : ''}" data-offer="${o.id}">
      <header>${faceSvg(t)} <b>${esc(t.name)}</b> <span class="trust t${t.trust}">${trustWord(t.trust)}</span>${o.called ? '<span class="ribbon">you asked</span>' : ''}</header>
      <div class="swap">
        <div class="side"><span class="lbl">${esc(t.name)} gives</span><span class="what">${goodIcon(o.give.good)} ${esc(goodName(o.give.good, o.give.qty))}</span><small>worth ${n(v.get)}</small></div>
        <div class="arrow" aria-hidden="true">⇄</div>
        <div class="side"><span class="lbl">for your</span><span class="what">${goodIcon(o.want.good)} ${esc(goodName(o.want.good, o.want.qty))}</span><small>worth ${n(v.pay)}</small></div>
      </div>
      <p class="verdict ${verdict.tone}">${esc(verdict.text)}</p>
      ${o.answer ? sent : cover ? `
      <div class="stamps">
        <button class="st fair" data-act="answer" data-how="fair" data-id="${o.id}">Fair</button>
        <button class="st cheat" data-act="answer" data-how="cheat" data-id="${o.id}" ${cheatOk ? '' : 'disabled'} title="${cheatOk ? 'Hand over 60% and keep the rest' : `You can't short a single ${GOODS[o.want.good]?.name || 'coin'}`}">Cheat</button>
        <button class="st no" data-act="answer" data-how="no" data-id="${o.id}">No</button>
      </div>
      ${cheatOk ? '' : `<p class="small muted">Cheat needs a promise of 2 or more.</p>`}` : `<p class="small bad">You don't have ${esc(goodName(o.want.good, o.want.qty))} any more.</p>
      <div class="stamps"><button class="st no" data-act="answer" data-how="no" data-id="${o.id}">No</button></div>`}
      ${stamp}
    </article>`;
}

function dayPage(st, ui) {
  const p = player(st);
  const fee = feeThisWeek(st);
  const offers = st.offers.map((o) => offerCard(st, o, ui)).join('');
  const short = p.cash < fee;
  const callable = aliveRivals(st).some((t) => canCall(st, t));
  return `
    ${hint(ui, 'offer', `Fair: hand over what you promised. Cheat: hand over less and keep the rest, if they don't notice. No: send them away. You'll learn at night who was honest.`)}
    ${short ? `<p class="alert">Tonight's fee is ${fee} and you have ${p.cash} cash. Sell something at the Market, or a fire sale takes your goods at half price.</p>` : ''}
    ${offers || '<article class="card"><p>No one came by today.</p></article>'}
    <p class="callline">${st.called ? 'You have used this week\'s call.' : callable ? `Want something? <button class="link" data-act="tab" data-tab="rivals">Call a rival over</button> (one a week).` : 'Nobody will answer a call this week.'}</p>`;
}

function nightPage(st, ui) {
  const lines = ledgerLines(st)
    .map((l) => {
      const t = l.rival != null ? st.traders[l.rival] : null;
      if (t && l.text.startsWith(t.name + ' ')) return `<li class="${l.tone}">${chip(t)} ${esc(l.text.slice(t.name.length + 1))}</li>`;
      return `<li class="${l.tone}">${esc(l.text)}</li>`;
    })
    .join('');
  const rows = standings(st)
    .map((t, i) => {
      const max = Math.max(1, ...st.traders.map((x) => x.worth || 0));
      const w = t.bankrupt ? 0 : Math.max(2, Math.round(((t.worth || 0) / max) * 100));
      const label = t.isPlayer ? '<b>You</b>' : esc(t.name);
      return `<li class="${t.isPlayer ? 'me' : ''}${t.bankrupt ? ' out' : ''}">
        <span class="rank">${t.bankrupt ? '✗' : i + 1}</span>
        ${t.isPlayer ? '' : faceSvg(t)}
        <span class="who" style="--c:${t.color}">${label}${t.bankrupt && !t.isPlayer ? ` <small>${esc(typeName(t))}</small>` : ''}</span>
        <span class="bar"><span style="width:${w}%;--c:${t.color}"></span></span>
        <span class="num">${t.bankrupt ? `out wk ${t.outWeek}` : n(t.worth)}</span>
      </li>`;
    })
    .join('');
  return `
    ${hint(ui, 'night', 'At night deals settle and cheats come out. Everyone pays the stall fee; anyone who can\'t is out. The list shows everyone\'s net worth: cash plus goods at today\'s prices.')}
    <article class="card ledger"><h2>Night of ${esc(dateLine(st))}</h2><ul>${lines}</ul></article>
    <article class="card standings"><h3>Net worth tonight</h3><ol>${rows}</ol></article>`;
}

// ---------------------------------------------------------------------------
// Market

export function market(st, ui) {
  const p = player(st);
  const open = st.phase === 'day';
  const rows = st.goods
    .filter((g) => !GOODS[g].unique || p.stock[g])
    .map((g) => {
      const price = priceOf(st, g);
      const was = st.prevPrices[g] ?? price;
      const d = price - was;
      const arrow = d > 0 ? `<b class="up">▲${d}</b>` : d < 0 ? `<b class="down">▼${-d}</b>` : '<b class="flat">=</b>';
      const have = p.stock[g] || 0;
      const q = Math.max(1, ui.qty[g] || 1);
      const ask = askOf(st, g);
      const bid = bidOf(st, g);
      const canBuy = open && !GOODS[g].unique && p.cash >= ask * q;
      const canSell = open && have >= q;
      return `
      <li class="mrow">
        <div class="mgood">${goodIcon(g)}<span><b>${GOODS[g].name}</b><small>${have ? `you have ${have}` : 'none'}</small></span></div>
        <div class="mprice"><span class="num">${price}</span> ${arrow}<small>buy ${ask} · sell ${bid}</small></div>
        <div class="mstep">
          <button class="step" data-act="qty" data-g="${g}" data-d="-1" aria-label="Fewer ${GOODS[g].name}" ${q <= 1 ? 'disabled' : ''}>−</button>
          <span class="q">${q}</span>
          <button class="step" data-act="qty" data-g="${g}" data-d="1" aria-label="More ${GOODS[g].name}">+</button>
        </div>
        <div class="mbtns">
          <button class="buy" data-act="buy" data-g="${g}" ${canBuy ? '' : 'disabled'}>Buy <small>−${ask * q}</small></button>
          <button class="sell" data-act="sell" data-g="${g}" ${canSell ? '' : 'disabled'}>Sell <small>+${bid * q}</small></button>
        </div>
      </li>`;
    })
    .join('');
  return `
    ${open ? hint(ui, 'market', 'Buy before a rise, sell into a spike. The market always trades, but you pay 10% over the price to buy and get 10% under it to sell, so rival deals usually pay better.') : ''}
    <p class="mhead">${open ? `Cash ${n(p.cash)} · fee tonight ${feeThisWeek(st)}` : st.phase === 'dawn' ? 'The market opens when you open your stall.' : 'The market is closed for the night.'}</p>
    <ul class="market${open ? '' : ' closed'}">${rows}</ul>`;
}

// ---------------------------------------------------------------------------
// Rivals

export function rivalsPage(st, ui) {
  const cards = st.traders
    .filter((t) => !t.isPlayer)
    .map((t) => {
      const hist = t.history
        .slice(-8)
        .map((h) => {
          if (h.you === 'no') return '';
          const mark = h.caught ? '<i class="h caught" title="caught your cheat">!</i>' : h.them === 'cheat' ? '<i class="h bad" title="shorted you">✗</i>' : '<i class="h good" title="fair">✓</i>';
          return mark;
        })
        .join('');
      const notes = t.notes.map((x) => `<li><small>wk ${x.w}</small> ${esc(x.text)}</li>`).join('');
      const heard = notes ? `<p class="small muted">Heard around town:</p><ul class="rnotes">${notes}</ul>` : '';
      const callable = canCall(st, t);
      const goods = Object.keys(t.stock).filter((g) => t.stock[g] > 0);
      const open = ui.calling === t.id;
      const reveal = t.bankrupt || st.result;
      return `
      <article class="card rival${t.bankrupt ? ' out' : ''}">
        <header>${faceSvg(t)} <b>${esc(t.name)}</b> <span class="trust t${t.trust}">${t.bankrupt ? 'Gone' : trustWord(t.trust)}</span>
          ${reveal ? `<span class="typecard">${esc(typeName(t))}</span>` : '<span class="typecard hidden">type hidden</span>'}</header>
        ${reveal ? `<p class="small">${esc(TYPES[t.type].blurb)}</p>` : ''}
        <p class="small">Deals with you: ${hist || '<span class="muted">none yet</span>'} ${t.bankrupt ? `· out in week ${t.outWeek}` : ''}</p>
        ${heard}
        ${!t.bankrupt && st.phase === 'day' ? (callable
          ? open
            ? `<div class="askfor"><p class="small">${esc(t.name)} has:</p>${goods.map((g) => `<button class="ask" data-act="call" data-id="${t.id}" data-g="${g}">${goodIcon(g)} Ask for ${GOODS[g].name} <small>(${t.stock[g]})</small></button>`).join('') || '<p class="small muted">nothing to sell</p>'}</div>`
            : `<button class="call" data-act="call-open" data-id="${t.id}">Call ${esc(t.name)} over</button>`
          : `<p class="small muted">${st.called ? 'You have used this week\'s call.' : `${esc(t.name)} won't come when you call.`}</p>`) : ''}
      </article>`;
    })
    .join('');
  return `<p class="mhead">Faces show how much each rival trusts you. Types stay hidden until a rival is out, or the year ends.</p>
    <p class="small legend"><i class="h good">✓</i> dealt fair · <i class="h bad">✗</i> shorted you · <i class="h caught">!</i> caught your cheat</p>${cards}`;
}

// ---------------------------------------------------------------------------
// Overlays: title, setup, result, bankruptcy prompt

export function titleScreen(prog, save, tap) {
  const lvl = levelRules(prog.level);
  const cont = save && save.state && !save.state.result;
  const cs = cont ? save.state : null;
  return `
    <div class="sheet title-sheet">
      <h1 class="logo"><span class="ring">9</span> Liars, <span class="ring">1</span> Market</h1>
      <p class="tag">Ten stick-figure traders. One market. One year. Only one walks away rich.</p>
      ${cont ? `<button class="big" data-act="continue">Continue <small>${esc(levelRules(cs.level).title)} · ${esc(dateLine(cs))}</small></button>` : ''}
      <button class="big${cont ? ' alt' : ''}" data-act="play">${cont ? 'New game' : 'Play'} <small>Level ${prog.level}: ${esc(lvl.title)}</small></button>
      ${prog.unlocked > 1 ? `<div class="levels"><span class="small">Replay:</span>${Array.from({ length: Math.min(prog.unlocked, 12) }, (_, i) => i + 1).map((l) => `<button class="mini${l === prog.level ? ' on' : ''}" data-act="pick-level" data-level="${l}">${l}</button>`).join('')}</div>` : ''}
      <details class="how"><summary>How to play</summary>
        <ul>
          <li>Each week: read the news at dawn, trade in the day, settle at night. ${tap} <b>Next</b> (or press Space) when you're ready. There's no timer.</li>
          <li>Rivals bring offers. <b>Fair</b> keeps your word. <b>Cheat</b> hands over less, which pays if they don't notice. <b>No</b> sends them away.</li>
          <li>Every rival has a hidden personality. Faces show how much they trust you.</li>
          <li>The stall fee rises all year. Can't pay? You're out.</li>
          <li>Win by outlasting everyone, or by being the richest when the season ends.</li>
        </ul>
      </details>
    </div>`;
}

export function setupScreen(level, picked) {
  const rules = levelRules(level);
  const cards = rules.catalog
    .map((g) => {
      const on = picked.includes(g);
      const rises = BEATS.filter((b) => (b.fx[g] || 1) > 1 && b.from <= rules.weeks).map((b) => b.title);
      return `<button class="pick${on ? ' on' : ''}" data-act="pick" data-g="${g}" aria-pressed="${on}">
        ${goodIcon(g, 'gi gi-lg')}
        <b>${GOODS[g].name}</b>
        <small>${startUnits(g)} × ${GOODS[g].base} coins</small>
        <small class="rises">${rises.length ? `rises: ${esc(rises.slice(0, 2).join(', '))}` : 'steady'}</small>
      </button>`;
    })
    .join('');
  const ready = picked.length === rules.pick;
  return `
    <div class="sheet setup-sheet">
      <p class="kicker">Level ${level}: ${esc(rules.title)} · ${rules.weeks} weeks · ${rules.rivals} rivals</p>
      <h2>Pick ${rules.pick} goods to start with</h2>
      <p class="small">Each is about 60 coins of stock. You also get 50 coins.</p>
      <div class="picks">${cards}</div>
      <button class="big" data-act="start" ${ready ? '' : 'disabled'}>${ready ? 'Open my stall' : `Pick ${rules.pick - picked.length} more`}</button>
    </div>`;
}

export function resultScreen(st, prog) {
  const r = st.result;
  const p = player(st);
  const rows = standings(st)
    .map((t) => `<li class="${t.isPlayer ? 'me' : ''}${t.bankrupt ? ' out' : ''}">
        ${t.isPlayer ? '<b>You</b>' : `${faceSvg(t)} <b>${esc(t.name)}</b> <span class="typecard">${esc(typeName(t))}</span>`}
        <span class="num">${t.bankrupt ? `out wk ${t.outWeek}` : n(t.worth)}</span></li>`)
    .join('');
  const rules = rulesOf(st);
  const s = st.stats;
  return `
    <div class="sheet result-sheet ${r.win ? 'win' : 'lose'}">
      <div class="bigstamp ${r.win ? 'win' : 'lose'}">${esc(resultTitle(r))}</div>
      <p class="kicker">Level ${st.level}: ${esc(rules.title)} · ${r.reason === 'bust' ? `out in week ${r.week}` : `week ${r.week}`}</p>
      <p>${r.win ? (r.reason === 'last' ? 'Every rival packed up before you did.' : `You finished the year with ${n(p.worth)} coins, more than anyone.`) : r.reason === 'bust' ? `Your best week was week ${s.bestWeek} (${n(s.bestWorth)} coins).` : `You finished ${ordinal(r.place)} with ${n(p.worth)} coins.`}</p>
      <ul class="final">${rows}</ul>
      <p class="small">Fair deals ${s.fair} · cheats ${s.cheats} (caught ${s.caught}) · shorted by rivals ${s.shorted}</p>
      <div class="row">
        <button class="big" data-act="${r.win ? 'next-level' : 'retry'}">${r.win ? `Next: Level ${Math.min(prog.unlocked, st.level + 1)}` : 'Try again'}</button>
        <button class="big alt" data-act="menu">Menu</button>
      </div>
    </div>`;
}

export function bustPrompt(st, adOk) {
  const b = st.pendingBust;
  return `
    <div class="sheet bust-sheet">
      <h2>${b.loanDefault ? "You can't repay the Moneylender" : "You can't pay tonight's fee"}</h2>
      <p>You're ${b.short} coins short${b.loanDefault ? '' : ` of the ${b.fee}-coin fee, even after a fire sale`}.</p>
      ${b.canLoan && adOk ? `<button class="big reward" data-act="loan">▶ Watch an ad: the Moneylender covers you <small>repay +20% within 8 weeks</small></button>` : `<p class="small muted">${b.loanDefault ? 'The Moneylender takes what is left.' : st.lenderUsed ? 'The Moneylender only lends once a year.' : 'Ads are not available right now, so no loan tonight.'}</p>`}
      <button class="big alt" data-act="give-up">Close my stall</button>
    </div>`;
}
