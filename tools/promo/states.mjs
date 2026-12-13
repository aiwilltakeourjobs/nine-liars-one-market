// states.mjs <outDir>: find saved games for the preview video's moments (deterministic:
// the engine's RNG lives in the state, so the browser replays exactly what we find here).
//   catch.json  - a dawn where a shifty rival's cheat is exposed by a count, and the night pays well
//   caught.json - a dawn where your cheat gets caught and your name drops a band
//   final.json  - the last dawn of a level you're about to win
import * as E from '../../src/core/engine.js';
import { BOTS } from '../sim/bots.mjs';
import { writeFileSync, mkdirSync } from 'node:fs';
const out = process.argv[2] || 'states';
mkdirSync(out, { recursive: true });
const clone = (x) => structuredClone(x);
const real = (st) => st.offers.filter((o) => !o.later && o.kind !== 'tip' && !o.special);
const worth = (st) => E.netWorth(st, E.player(st));
const METHODS = ['light', 'water', 'swap', 'iou'];

function* weeks(level, seed) {
  const st = E.newGame({ level, seed });
  while (!st.result) {
    E.startWeek(st);
    if (st.result) break;
    yield st;
    E.openDay(st); BOTS.smart(st); E.endDay(st);
    if (st.pendingBust) { E.playerBust(st); break; }
    if (!st.result) BOTS.smart.night(st);
  }
  return st;
}
function answerRest(st, skip, how = 'fair') {
  for (const o of st.offers) if (o.id !== skip && !o.answer && !o.later) E.answer(st, o.id, how) || E.answer(st, o.id, 'no');
}

const found = {};
const save = (name, st, info) => {
  found[name] = info;
  writeFileSync(`${out}/${name}.json`, JSON.stringify({ v: E.SAVE_VERSION, state: st }));
  console.log(name, JSON.stringify(info));
};

let bestCatch = null, bestCaught = null, bestFinal = null;
for (const level of [3, 4, 5]) for (let seed = 1; seed <= 60; seed++) {
  for (const st of weeks(level, seed)) {
    const nAlive = E.aliveRivals(st).length;
    if (st.week >= 4 && nAlive >= 5) {
      // catch
      const a = clone(st);
      E.openDay(a);
      const offers = real(a);
      if (offers.length >= 3) for (const c of offers.filter((o) => o.tell && o.plan === 'cheat')) {
        const b = clone(a);
        E.inspect(b, c.id);
        if (!b.offers.find((o) => o.id === c.id).exposed) continue;
        const w0 = worth(b);
        answerRest(b, c.id);
        E.endDay(b);
        if (b.pendingBust || b.result || b.grievances.some((g) => !g.done)) continue;
        const gain = worth(b) - w0;
        const score = gain + offers.length * 5;
        if (!bestCatch || score > bestCatch.score) bestCatch = { score, gain, st: clone(st), level, seed, week: st.week, offer: c.id, n: offers.length };
      }
      // caught + rep drop
      for (const c of offers.filter((o) => E.canCheat(o))) for (const m of METHODS) {
        const b = clone(a);
        if (!E.answer(b, c.id, 'cheat', m)) continue;
        answerRest(b, c.id);
        E.endDay(b);
        if (b.pendingBust || b.result) continue;
        const caught = b.ledger.some((e) => (e.kind === 'deal' && e.caught && e.rival === c.rival) || e.kind === 'waterCaught');
        const drop = b.ledger.find((e) => e.kind === 'repDrop');
        if (caught && drop && (!bestCaught || offers.length > bestCaught.n)) bestCaught = { st: clone(st), level, seed, week: st.week, offer: c.id, method: m, n: offers.length, band: drop.band };
      }
    }
    // final dawn: simulate to the end
    const rules = E.rulesOf(st);
    if (st.week === rules.weeks) {
      const f = clone(st);
      E.openDay(f); answerRest(f, -1); E.endDay(f);
      if (f.result && f.result.win) {
        const p = worth(f);
        const others = E.aliveRivals(f).map((t) => t.worth).sort((x, y) => y - x);
        const margin = p / (others[0] || 1);
        if (margin > 1.15 && (!bestFinal || nAlive > bestFinal.n)) bestFinal = { st: clone(st), level, seed, week: st.week, n: nAlive, margin };
      }
    }
  }
}
for (const [name, b] of [['catch', bestCatch], ['caught', bestCaught], ['final', bestFinal]]) {
  if (!b) { console.log(name, 'NOT FOUND'); continue; }
  const { st, ...info } = b;
  save(name, st, info);
  writeFileSync(`${out}/${name}.info.json`, JSON.stringify(info));
}
