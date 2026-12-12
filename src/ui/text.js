// text.js: every sentence the game shows, built from the engine state.

import { GOODS, EVENTS, TYPES, METHODS, BAL, calendar, beatAt } from '../core/data.js';
import { eventsAt, rulesOf, forecastMult, priceOf, COINS, repBand, targetMult } from '../core/engine.js';

/** Your reputation in a word, and what it does. */
export const REP_WORDS = ['Spotless', 'Clean', 'Talked about', 'Shady', 'Notorious'];
export const repWord = (heat) => REP_WORDS[repBand(heat)];
/** What a bad name does to you, in one line. */
export const REP_HELP = [
  '',
  '',
  'Every rival counts your goods closer and offers a little less. Deal fair for a few weeks (or pay the town crier) and it fades.',
  'Rivals check almost everything you hand over, and offers get mean. It takes many fair weeks to live down.',
  'Everyone expects you to cheat: most cheats get caught and offers are poor. Only a long honest stretch fixes it.',
];
export const methodName = (m) => METHODS[m]?.name || 'Light sack';

export const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

export function goodName(g, qty) {
  if (g === COINS) return `${qty} coin${qty === 1 ? '' : 's'}`;
  return `${qty} ${GOODS[g].name}`;
}
/** "1 sack" / "3 sacks": a word that agrees with its number. */
export const plural = (q, one, many = `${one}s`) => `${q} ${q === 1 ? one : many}`;

/** What a tip or a bit of gossip says about rival t. */
export function traitText(t, trait) {
  return {
    alert: `${t.name} counts every coin twice.`,
    careless: `${t.name} never counts a delivery.`,
    checks: `${t.name} checks a delivery now and then.`,
    straight: `${t.name} has never shorted anyone.`,
    crooked: `${t.name} was seen shorting a farmer.`,
    mirror: `${t.name} treats people the way they're treated.`,
    'fav:light': `${t.name} likes to hand over a light sack.`,
    'fav:water': `${t.name} has been passing off duds in full crates.`,
    'fav:swap': `${t.name} likes to swap in something cheaper when nobody's looking.`,
    'fav:iou': `${t.name} owes half the lane money.`,
    'sharp:light': `${t.name} weighs every sack.`,
    'sharp:water': `${t.name} can spot a dud from across the square.`,
    'sharp:swap': `${t.name} checks every crate is what was promised.`,
    'sharp:iou': `${t.name} always collects a debt. Always.`,
    'blind:light': `${t.name} never weighs a sack.`,
    'blind:water': `${t.name} never looks inside a crate.`,
    'blind:swap': `${t.name} can't tell one sack from another.`,
    'blind:iou': `${t.name} forgets who owes what.`,
  }[trait] || `${t.name} is hard to read.`;
}

/** The one week label: "Week 9 of 13 · May". */
export function dateLine(st, week = st.week) {
  return `Week ${week} of ${rulesOf(st).weeks} · ${calendar(week).month.name}`;
}

/** Short form for tight spots: "Week 9 · May". */
export function weekShort(st, week = st.week) {
  return `Week ${week} · ${calendar(week).month.name}`;
}

export function weekOf(st) {
  return `Week ${st.week} of ${rulesOf(st).weeks}`;
}

/** Season chapter for the HUD: "Spring · season 1 of 4". */
export function seasonLine(st, week = st.week) {
  const total = Math.ceil(rulesOf(st).weeks / 13);
  const n = Math.min(total, Math.floor((week - 1) / 13) + 1);
  return total > 1 ? `${calendar(week).season} · season ${n} of ${total}` : calendar(week).season;
}

/** This week's headline: { title, fx, mood } */
export function headline(st) {
  const week = st.week;
  const beat = beatAt(week);
  const evs = eventsAt(st, week);
  const parts = [];
  const fx = [];
  const touched = new Set();
  if (beat) {
    parts.push(beat.title);
    for (const g of Object.keys(beat.fx)) touched.add(g);
  }
  const extra = [];
  for (const id of evs) {
    const e = EVENTS[id];
    const start = Math.max(...Object.keys(st.schedule).filter((w) => st.schedule[w] === id && Number(w) <= week).map(Number));
    parts.push(e.weeks > 1 ? `${e.title} (week ${week - start + 1} of ${e.weeks})` : e.title);
    for (const g of Object.keys(e.fx)) touched.add(g);
    if (e.allFx) extra.push(`everything else ${Math.round((1 - e.allFx) * 100)}% cheaper`);
    if (e.ratWheat) extra.push(`Everyone loses ${Math.round(e.ratWheat * 100)}% of their Wheat`);
    if (e.fee) extra.push('Stall fee doubled this week');
  }
  // One line per good: what the calendar and the news push it to together.
  for (const g of st.goods) {
    if (!touched.has(g)) continue;
    const m = targetMult(st, g, week, evs);
    if (Math.abs(m - 1) < 0.05) continue;
    const base = GOODS[g].base;
    const to = Math.round(Math.min(base * BAL.clampHi, Math.max(base * BAL.clampLo, base * m)));
    const times = Math.abs(m - 0.5) < 0.01 ? 'half the normal price' : `${Math.round(Math.min(m, BAL.clampHi) * 10) / 10}× normal`;
    fx.push(`${GOODS[g].name} ${m >= 1 ? 'up' : 'down'} to ~${to} (${times})`);
  }
  fx.push(...extra);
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
  const touched = new Set();
  if (nextBeat && nextBeat !== curBeat) {
    lines.push(`${nextBeat.title} (on the calendar)`);
    for (const g of Object.keys(nextBeat.fx)) touched.add(g);
  } else if (!nextBeat && curBeat) {
    lines.push(`${curBeat.title} ends`);
  }
  if (f.shown) {
    const e = EVENTS[f.shown];
    lines.push(`${e.hint} ${e.title} likely.`);
    for (const g of Object.keys(e.fx)) touched.add(g);
    if (e.fee) fx.push('Stall fee doubled');
    if (e.ratWheat) fx.push('Wheat stores at risk');
    if (e.allFx) fx.push(`everything else ${Math.round((1 - e.allFx) * 100)}% cheaper`);
  } else {
    lines.push('No news on the roads.');
  }
  // One line per good, with the price everything together points to (beat and events).
  const prices = [];
  for (const g of st.goods) {
    if (!touched.has(g)) continue;
    const base = GOODS[g].base;
    const m = forecastMult(st, g);
    const to = Math.round(Math.min(base * BAL.clampHi, Math.max(base * BAL.clampLo, base * m)));
    if (Math.abs(m - 1) < 0.05) continue;
    prices.push(`${GOODS[g].name} ${m >= 1 ? 'up' : 'down'} to ~${to}`);
  }
  fx.unshift(...prices);
  const rec = st.fcRecord && st.fcRecord.total ? st.fcRecord : null;
  return {
    title: lines.join(' '), fx: fx.join(' · '), sure: f.trusted ? 1 : f.sure, trusted: f.trusted,
    // The label is the real hit rate once there's a record to go on.
    record: rec && (f.trusted || rec.total < 5) ? `Right ${rec.right} of ${rec.total} this level` : '',
    label: f.trusted ? '' : rec && rec.total >= 5 ? `Right ${rec.right} of ${rec.total} so far (${Math.round((100 * rec.right) / rec.total)}%)` : `Usually right (about ${Math.round(f.sure * 100)}%)`,
    miss: st.fcMiss ? (st.fcMiss.said ? `Last week's forecast was wrong: no ${EVENTS[st.fcMiss.said].title.toLowerCase()}${st.whisper ? ', only a whiff of it' : ''}.` : `Last week's forecast missed ${EVENTS[st.fcMiss.came].title.toLowerCase()}.`) : '',
  };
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

/** How a rival feels about you (not whether they're honest). */
export function trustWord(trust) {
  return ['Angry', 'Angry', 'Wary', 'Neutral', 'Friendly', 'Warm', 'Warm'][trust + 3];
}

/** A true thing the town says, from the engine's tip trait. */
export function tipText(st) {
  if (!st.tip) return '';
  return traitText(st.traders[st.tip.rival], st.tip.trait);
}

/** The week's special in words. */
export function specialText(st) {
  const sp = st.special;
  if (!sp) return '';
  const g = GOODS[sp.good].name;
  const unit = Math.max(1, Math.round(priceOf(st, sp.good) * sp.mult));
  if (sp.kind === 'buyer') return sp.left ? `A cook will pay ${unit} each for up to ${sp.left} ${g} today (normally ${priceOf(st, sp.good)}).` : `The cook got all the ${g} they wanted.`;
  return sp.left ? `A peddler sells ${sp.left} ${g} at ${unit} each today (normally ${priceOf(st, sp.good)}).` : `The peddler sold out of ${g}.`;
}

/** Tonight's worth story: [{ label, v }]. */
export function weekStory(st) {
  const wk = st.wk;
  if (!wk) return null;
  const p = st.traders[0];
  const night = p.worth;
  const prices = wk.dawn - wk.prev;
  const other = night - wk.dawn - wk.deals + wk.fee - wk.tag;
  const rows = [
    { label: 'price moves', v: prices },
    { label: 'deals', v: wk.deals },
    { label: 'market and other', v: other },
    { label: 'stall fee', v: -wk.fee },
  ];
  if (wk.tag) rows.splice(2, 0, { label: 'right guesses', v: wk.tag });
  return { rows: rows.map((r) => ({ ...r, v: Math.round(r.v) })), total: Math.round(night - wk.prev) };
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
        const sentName = (q) => goodName(e.sentGood || e.want.good, q);
        if (e.caught) {
          const how = e.method === 'swap' ? `spotted the switch (${sentName(e.sent)} instead of ${goodName(e.want.good, e.want.qty)})` : `counted your ${GOODS[e.want.good]?.name || 'coins'}: ${e.want.qty - e.sent} missing`;
          out.push({ tone: 'bad', rival: t.id, sfx: 'caught', big: true, text: `CAUGHT! ${name} ${how}. ${name} paid only for what arrived, at half: ${goodName(e.give.good, e.got)} of ${e.give.qty}.${e.gossip ? ` ${name} is telling everyone.` : ''}` });
          if (e.yourSpoil) out.push({ tone: 'info', text: `(One of yours spoiled on the road. ${name} didn't believe it.)` });
        } else if (e.theirMethod === 'light' && e.short > 0) {
          out.push({ tone: 'bad', rival: t.id, sfx: 'shorted', big: true, text: `${name} shorted you! A light sack: ${goodName(e.give.good, e.got)} of ${e.give.qty}.` });
        } else if (e.theirMethod === 'swap' && e.short > 0) {
          out.push({ tone: 'bad', rival: t.id, sfx: 'shorted', big: true, text: `${name} pulled a switcheroo! You got ${goodName(e.gotGood, e.got)} instead of ${goodName(e.give.good, e.give.qty)}.` });
        } else if (e.spoiled) {
          out.push({ tone: 'warn', rival: t.id, text: `One ${GOODS[e.give.good].name} short from ${name}. Spoiled on the road, or shorted?` });
        } else if (e.exposed) {
          out.push({ tone: 'good', rival: t.id, sfx: 'thump', text: `${name} handed over all ${goodName(e.give.good, e.give.qty)} after you caught the bluff.` });
        } else if (e.later) {
          out.push({ tone: 'info', rival: t.id, text: `${name} owes you ${e.give.qty} coins, due next week.` });
        } else {
          out.push({ tone: 'good', rival: t.id, sfx: 'thump', text: `${name} delivered ${goodName(e.give.good, e.got)}.` });
        }
        if (e.answer === 'cheat' && !e.caught) {
          const kept = {
            light: `You kept back ${goodName(e.want.good, e.want.qty - e.sent)}. ${name} didn't notice.`,
            swap: `${name} took ${sentName(e.sent)} for ${GOODS[e.want.good]?.name} without a second look.`,
            water: `${name} took your full count, duds and all. You'll know next week if they noticed.`,
            iou: `${name} believes you'll pay next week.`,
          }[e.method || 'light'];
          out.push({ tone: 'good', rival: t.id, text: kept });
        }
        break;
      }
      case 'waterCaught':
        out.push({ tone: 'bad', rival: t.id, sfx: 'caught', big: true, text: `CAUGHT! ${t.name} found the duds in your ${GOODS[e.good].name} and came for ${e.fine} coins.` });
        break;
      case 'waterSafe':
        out.push({ tone: 'good', rival: t.id, text: `${t.name} never noticed the duds in last week's ${GOODS[e.good].name}.` });
        break;
      case 'iou':
        out.push(
          e.collected
            ? { tone: 'bad', rival: t.id, sfx: 'caught', big: true, text: `${t.name} came to collect what you owe, and then some: ${e.collected} coins.` }
            : { tone: 'warn', rival: t.id, text: `You never paid ${t.name} (${e.value} coins' worth). ${t.name} is furious, but didn't come after you.` },
        );
        break;
      case 'iouGone':
        out.push({ tone: 'info', rival: t.id, text: `${t.name} is gone. So is your debt.` });
        break;
      case 'theyWatered':
        out.push({ tone: 'bad', rival: t.id, sfx: 'shorted', big: true, text: `${t.name} watered you down! ${goodName(e.good, e.duds)} from last week's deal ${e.duds === 1 ? 'was a dud' : 'were duds'} (${e.value} coins' worth).` });
        break;
      case 'creditPaid':
        out.push({ tone: 'good', rival: t.id, sfx: 'thump', text: `${t.name} paid what they owed: ${e.value} coins.` });
        break;
      case 'creditDefault':
        out.push({ tone: 'bad', rival: t.id, sfx: 'shorted', big: true, text: `${t.name} never paid! ${e.value} coins you were owed are gone.` });
        break;
      case 'creditGone':
        out.push({ tone: 'warn', rival: t.id, text: `${t.name} packed up owing you ${e.value} coins.` });
        break;
      case 'witness': {
        const v = st.traders[e.victim];
        const [ing, base] = { light: ['short-changing', 'short-change'], water: ['passing duds to', 'pass duds to'], swap: ['swapping cheap goods on', 'swap cheap goods on'] }[e.method] || ['short-changing', 'short-change'];
        out.push({ tone: e.caught ? 'warn' : 'info', rival: t.id, witness: true, text: e.caught ? `You saw ${t.name} get caught ${ing} ${v.name}.` : `You saw ${t.name} ${base} ${v.name}. ${v.name} didn't notice.` });
        break;
      }
      case 'fee':
        out.push({ tone: 'info', small: true, text: `Everyone paid the stall fee: ${e.fee} coins.` });
        if (e.levy) out.push({ tone: 'warn', text: `Guild levy: ${plural(e.levy, 'coin')}. You lead the next stall by ${e.lead}, and the guild takes ${Math.round(BAL.levyRate * 100)}% of a lead every week.` });
        break;
      case 'hunted':
        out.push({ tone: 'warn', big: true, text: 'You lead the market, and the Sharks have noticed: they\'ll come round more often and cheat you every time while you\'re on top.' });
        break;
      case 'tipBought':
        out.push({ tone: 'info', rival: t.id, text: `${t.name} whispered: "${traitText(st.traders[e.target], e.trait)}"` });
        break;
      case 'lent':
        out.push({ tone: 'info', rival: t.id, text: `You lent ${t.name} ${e.value} coins. ${e.back} due back in week ${e.due}.` });
        break;
      case 'loanBack':
        out.push({ tone: 'good', rival: t.id, sfx: 'thump', text: `${t.name} paid back the loan: ${e.value} coins${e.value < e.owed ? ` (of ${e.owed}; that's all they had)` : ''}.` });
        break;
      case 'loanDefault':
        out.push({ tone: 'bad', rival: t.id, sfx: 'shorted', big: true, text: `${t.name} never paid back your loan! ${e.value} coins gone.` });
        break;
      case 'loanGone':
        out.push({ tone: 'warn', rival: t.id, text: `${t.name} packed up owing you ${e.value} coins.` });
        break;
      case 'partner':
        out.push({ tone: 'good', rival: t.id, big: true, text: `${t.name} trusts you now: partners. Better deals and more visits from here on.` });
        break;
      case 'repDrop':
        out.push({ tone: 'bad', sfx: 'caught', big: true, rep: e.band, text: `People are talking. Your name is now "${REP_WORDS[e.band]}". ${REP_HELP[e.band]}` });
        break;
      case 'newcomer':
        out.push({ tone: 'warn', rival: t.id, big: true, text: `A newcomer takes the empty stall: ${t.name}. ${t.intro || ''}` });
        break;
      case 'audit':
        out.push({ tone: 'bad', big: true, text: `The guild audited every stall and took a tenth of everyone's cash.${e.paid ? ` You paid ${e.paid}.` : ''}${e.doubled ? ' Your name made them take double.' : ''}` });
        break;
      case 'crash':
        out.push({ tone: 'bad', big: true, text: `Crash! ${GOODS[e.good].name} prices halved, and ${e.leader === 0 ? 'you hold the most' : `${st.traders[e.leader].name} held the most`}.` });
        break;
      case 'firesale':
        out.push({ tone: 'warn', text: `Fire sale! You were short, so ${Object.entries(e.sold).map(([g, q]) => goodName(g, q)).join(', ')} went for half price (${e.raised} coins).` });
        break;
      case 'rats':
        out.push({ tone: 'bad', text: `Rats got into your Wheat: ${plural(e.qty, 'sack')} gone.` });
        break;
      case 'bust':
        out.push(
          e.honest
            ? { tone: 'bad', rival: t.id, sfx: 'sad', big: true, text: `${t.name} couldn't pay and packed up. ${t.name} was The Honest${e.partner ? ', your partner' : ''}: the one trader who never cheated anybody.` }
            : { tone: 'warn', rival: t.id, sfx: 'sad', big: true, text: `${t.name} couldn't pay and packed up. ${t.name} was ${typeName(t)}.` },
        );
        break;
      case 'loan':
        out.push({ tone: 'warn', text: `The Moneylender paid your fee. You owe ${e.owe} coins by week ${e.due}.` });
        break;
      case 'loanPaid':
        out.push({ tone: 'info', text: `You repaid the Moneylender: ${e.amount} coins.` });
        break;
      case 'tagRight':
        out.push({ tone: 'good', rival: t.id, sfx: 'thump', text: `${t.name} really is ${TYPES[e.type].name}! Your guess was right: +${e.reward} coins.` });
        break;
      case 'tagWrong':
        out.push({ tone: 'warn', rival: t.id, text: `${t.name} doesn't act like ${TYPES[e.type].name}. A wrong guess costs ${e.cost || 0} coins.` });
        break;
      case 'youBust':
        out.push({ tone: 'bad', text: 'You couldn\'t pay the stall fee. Your stall is closed.' });
        break;
    }
  }
  return out;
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
