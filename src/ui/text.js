// text.js: every sentence the game shows, built from the engine state.

import { GOODS, EVENTS, TYPES, calendar, beatAt } from '../core/data.js';
import { eventsAt, rulesOf, forecastMult, priceOf, COINS } from '../core/engine.js';

export const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

export function goodName(g, qty) {
  if (g === COINS) return `${qty} coin${qty === 1 ? '' : 's'}`;
  return `${qty} ${GOODS[g].name}`;
}

export function dateLine(st, week = st.week) {
  const c = calendar(week);
  return `${c.month.name} · week ${c.weekOfMonth}`;
}

export function weekOf(st) {
  return `Week ${st.week} of ${rulesOf(st).weeks}`;
}

function fxText(fx, goods) {
  return Object.entries(fx)
    .filter(([g]) => goods.includes(g))
    .map(([g, m]) => `${GOODS[g].name} ×${m}`)
    .join(' · ');
}

/** This week's headline: { title, fx, mood } */
export function headline(st) {
  const week = st.week;
  const beat = beatAt(week);
  const evs = eventsAt(st, week);
  const parts = [];
  const fx = [];
  if (beat) {
    parts.push(beat.title);
    const t = fxText(beat.fx, st.goods);
    if (t) fx.push(t);
  }
  for (const id of evs) {
    const e = EVENTS[id];
    const startedNow = Number(Object.keys(st.schedule).find((w) => st.schedule[w] === id && Number(w) <= week)) === week;
    parts.push(startedNow ? e.title : `${e.title} (still)`);
    let t = fxText(e.fx, st.goods);
    if (e.allFx) t = [t, `everything else ×${e.allFx}`].filter(Boolean).join(' · ');
    if (e.ratWheat) t = `Everyone loses ${Math.round(e.ratWheat * 100)}% of their Wheat`;
    if (e.fee) t = `Stall fee ×${e.fee} this week`;
    if (t) fx.push(t);
  }
  if (!parts.length) parts.push(quietTitle(week));
  return { title: parts.join(' + '), fx: fx.join(' · ') || 'Prices drift back toward normal.' };
}

function quietTitle(week) {
  const s = calendar(week).season;
  return { Spring: 'A mild spring week', Summer: 'Warm and quiet', Autumn: 'Leaves on the road', Winter: 'Cold and quiet' }[s];
}

/** Next week's forecast: { title, fx, sure, trusted } */
export function forecast(st) {
  const f = st.forecast;
  if (!f) return null;
  const rules = rulesOf(st);
  if (f.week > rules.weeks) return { title: 'The year ends after this week.', fx: '', sure: 1, trusted: true, last: true };
  const nextBeat = beatAt(f.week);
  const curBeat = beatAt(st.week);
  const lines = [];
  const fx = [];
  if (nextBeat && nextBeat !== curBeat) {
    lines.push(`${nextBeat.title} (on the calendar)`);
    const t = fxText(nextBeat.fx, st.goods);
    if (t) fx.push(t);
  } else if (!nextBeat && curBeat) {
    lines.push(`${curBeat.title} ends`);
  }
  if (f.shown) {
    const e = EVENTS[f.shown];
    lines.push(`${e.hint} ${e.title} likely.`);
    let t = fxText(e.fx, st.goods);
    if (e.fee) t = `Stall fee ×${e.fee}`;
    if (e.ratWheat) t = 'Wheat stores at risk';
    if (e.allFx) t = [t, `everything else ×${e.allFx}`].filter(Boolean).join(' · ');
    if (t) fx.push(t);
  } else {
    lines.push('No news on the roads.');
  }
  return { title: lines.join(' '), fx: fx.join(' · '), sure: f.trusted ? 1 : f.sure, trusted: f.trusted };
}

/** Which of your goods the forecast says will move next week (for the dawn card). */
export function movers(st) {
  const out = [];
  for (const g of st.goods) {
    const m = forecastMult(st, g) / Math.max(0.01, st.mult[g]);
    if (m >= 1.25) out.push({ g, dir: 'up' });
    else if (m <= 0.8) out.push({ g, dir: 'down' });
  }
  return out;
}

export function trustWord(trust) {
  return ['Hates you', 'Hates you', 'Wary of you', 'Neutral', 'Likes you', 'Trusts you', 'Trusts you'][trust + 3];
}

export function typeName(t) {
  return t.type ? TYPES[t.type].name : 'You';
}

/** Night ledger lines: [{ tone: 'good'|'bad'|'warn'|'info', text, rival? }] */
export function ledgerLines(st) {
  const out = [];
  for (const e of st.ledger) {
    const t = e.rival != null ? st.traders[e.rival] : null;
    switch (e.kind) {
      case 'deal': {
        const name = t.name;
        if (e.caught) {
          out.push({ tone: 'bad', rival: t.id, sfx: 'caught', text: `Caught! ${name} counted your ${GOODS[e.want.good]?.name || 'coins'}, found it short and kept all of ${pro(t)} side.${e.gossip ? ` ${name} is telling everyone.` : ''}` });
          if (e.yourSpoil) out.push({ tone: 'info', text: `(One of yours spoiled on the road. ${name} didn't believe it.)` });
        } else if (e.plan === 'cheat' && e.short > 0) {
          out.push({ tone: 'bad', rival: t.id, sfx: 'shorted', text: `${name} shorted you ${goodName(e.give.good, e.short)}! You got ${goodName(e.give.good, e.got)} of ${e.give.qty}.` });
        } else if (e.spoiled) {
          out.push({ tone: 'warn', rival: t.id, text: `1 ${GOODS[e.give.good].name} short from ${name}. Spoiled on the road, or shorted?` });
        } else {
          out.push({ tone: 'good', rival: t.id, sfx: 'thump', text: `${name} delivered ${goodName(e.give.good, e.got)}.` });
        }
        if (e.answer === 'cheat' && !e.caught) {
          out.push({ tone: 'good', rival: t.id, text: `You kept back ${goodName(e.want.good, e.want.qty - e.sent)}. ${name} didn't notice.` });
        }
        break;
      }
      case 'fee':
        out.push({ tone: 'info', text: `Everyone paid the stall fee: ${e.fee} coins.` });
        break;
      case 'firesale':
        out.push({ tone: 'warn', text: `Fire sale! You were short, so ${Object.entries(e.sold).map(([g, q]) => goodName(g, q)).join(', ')} went for half price (${e.raised} coins).` });
        break;
      case 'rats':
        out.push({ tone: 'bad', text: `Rats got into your Wheat: ${e.qty} sacks gone.` });
        break;
      case 'bust':
        out.push({ tone: 'warn', rival: t.id, sfx: 'sad', text: `${t.name} couldn't pay and packed up. ${t.name} was ${typeName(t)}.` });
        break;
      case 'loan':
        out.push({ tone: 'warn', text: `The Moneylender paid your fee. You owe ${e.owe} coins by week ${e.due}.` });
        break;
      case 'loanPaid':
        out.push({ tone: 'info', text: `You repaid the Moneylender: ${e.amount} coins.` });
        break;
      case 'youBust':
        out.push({ tone: 'bad', text: 'You couldn\'t pay the stall fee. Your stall is closed.' });
        break;
    }
  }
  return out;
}

function pro() {
  return 'their';
}

export function offerVerdict(st, o) {
  const get = o.give.qty * priceOf(st, o.give.good);
  const pay = o.want.qty * priceOf(st, o.want.good);
  const d = Math.round(get - pay);
  if (d >= 3) return { tone: 'good', text: `+${d} for you at today's prices` };
  if (d <= -3) return { tone: 'bad', text: `${d} for you: a poor deal at today's prices` };
  return { tone: 'info', text: 'About even at today\'s prices' };
}

export function resultTitle(r) {
  if (r.win) return r.reason === 'last' ? 'Last stall standing!' : 'Richest in the market!';
  if (r.reason === 'bust') return 'Bankrupt';
  return `${ordinal(r.place)} place`;
}

export function ordinal(n) {
  const s = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
}
