// Render every desk page for whole simulated years: no throws, no "undefined"
// or "NaN" in the text the player reads. The desk builds HTML strings, so no DOM.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../src/core/engine.js';
import * as Desk from '../src/ui/desk.js';
import { ledgerLines, headline, forecast } from '../src/ui/text.js';
import { BOTS } from '../tools/sim/bots.mjs';

const ui = { tab: 'today', qty: {}, calling: null, hints: { dawn: 'show', offer: 'show', fee: 'show', night: 'show', market: 'show' }, muted: false };
const bad = /undefined|NaN|\[object/;

function check(html, where) {
  assert.ok(typeof html === 'string' && html.length > 0, where);
  const text = html.replace(/<[^>]+>/g, ' ');
  assert.ok(!bad.test(text), `${where}: ${text.match(bad)?.[0]} in ${text.slice(Math.max(0, text.search(bad) - 80), text.search(bad) + 40)}`);
}

for (const level of [1, 3, 5, 10]) {
  test(`desk renders cleanly through level ${level}`, () => {
    for (let seed = 1; seed <= 3; seed++) {
      const st = E.newGame({ level, seed: seed * 101 });
      while (!st.result) {
        E.startWeek(st);
        if (st.result) break;
        for (const page of [Desk.today, Desk.market, Desk.rivalsPage, Desk.hud, Desk.tabs]) check(page(st, ui), `L${level} w${st.week} dawn ${page.name}`);
        assert.ok(headline(st).title);
        forecast(st);
        E.openDay(st);
        st.called = false;
        const t = E.aliveRivals(st).find((x) => Object.values(x.stock).some((q) => q > 0));
        if (t) E.callRival(st, t.id, Object.keys(t.stock).find((g) => t.stock[g] > 0));
        for (const page of [Desk.today, Desk.market, Desk.rivalsPage]) check(page(st, { ...ui, calling: t?.id }), `L${level} w${st.week} day ${page.name}`);
        (seed === 2 ? BOTS.cheat : BOTS.smart)(st);
        E.endDay(st);
        if (st.pendingBust) {
          check(Desk.bustPrompt(st, true), 'bust prompt');
          E.playerBust(st);
        }
        for (const l of ledgerLines(st)) assert.ok(!bad.test(l.text), l.text);
        check(Desk.today(st, ui), `L${level} w${st.week} night`);
      }
      check(Desk.resultScreen(st, { unlocked: 2, level: 1 }), 'result');
    }
  });
}

test('title and setup screens', () => {
  check(Desk.titleScreen({ level: 3, unlocked: 3 }, null, 'Tap'), 'title');
  const st = E.newGame({ level: 1, seed: 1 });
  E.startWeek(st);
  check(Desk.titleScreen({ level: 1, unlocked: 1 }, { v: 1, state: st }, 'Click'), 'title continue');
  check(Desk.setupScreen(1, ['wheat']), 'setup');
  check(Desk.setupScreen(3, [], 25), 'setup 3');
  check(Desk.titleScreen({ level: 2, unlocked: 4, best: { 1: 1, 2: 2 } }, null, 'Tap'), 'title with cards');
  check(Desk.menuScreen(st, { muted: true }), 'menu');
  st.week = 14;
  check(Desk.seasonScreen(st), 'season');
  assert.equal(Desk.startBonus({ best: { 1: 1 } }, 2), 25);
  assert.equal(Desk.startBonus({ best: { 1: 2 } }, 2), 10);
  assert.equal(Desk.startBonus({ best: { 1: 3 } }, 2), 0);
});

test('result screens: unlock line for top 2, the rule for everyone else', () => {
  for (const place of [1, 2, 3]) {
    const st = E.newGame({ level: 1, seed: 2 });
    E.startWeek(st);
    st.result = { win: place === 1, reason: 'richest', place, week: 13 };
    const html = Desk.resultScreen(st, { unlocked: place <= 2 ? 2 : 1, best: {} });
    check(html, `result ${place}`);
    assert.ok(place <= 2 ? /Level 2 unlocked/.test(html) : /top 2/.test(html), `place ${place}`);
  }
});

test('HUD worth does not dip when you hand goods over during the day', () => {
  const worthOf = (html) => Number(html.match(/<i>Worth<\/i><b>(-?\d+)<\/b>/)[1]);
  for (let seed = 1; seed <= 20; seed++) {
    const st = E.newGame({ level: 1, seed });
    E.startWeek(st);
    E.openDay(st);
    const before = worthOf(Desk.hud(st, ui));
    for (const o of st.offers) E.answer(st, o.id, 'fair');
    assert.equal(worthOf(Desk.hud(st, ui)), before, `seed ${seed}`);
  }
});

test('cheat chooser lists every way with its risk; confront card at night', () => {
  for (let seed = 1; seed < 200; seed++) {
    const st = E.newGame({ level: 4, seed });
    E.startWeek(st);
    E.openDay(st);
    const o = st.offers.find((x) => E.cheatOptions(st, x).filter((y) => y.ok).length >= 2);
    if (!o) continue;
    const ui = { tab: 'today', qty: {}, hints: {}, cheatPick: null };
    const closed = Desk.today(st, ui);
    check(closed, 'day, chooser closed');
    assert.match(closed, /Cheat ▾/);
    ui.cheatPick = o.id;
    const open = Desk.today(st, ui);
    check(open, 'day, chooser open');
    assert.match(open, /data-method="iou"|data-method="light"/);
    assert.match(open, /risk (Low|Medium|High)/);
    for (const x of st.offers) E.answer(st, x.id, 'fair');
    E.endDay(st);
    st.grievances.push({ id: 99, rival: 1, method: 'light', value: 12, done: null });
    const night = Desk.today(st, ui);
    check(night, 'night with a grievance');
    assert.match(night, /Demand it back/);
    return;
  }
  assert.fail('no level 4 offer with two ways to cheat');
});
