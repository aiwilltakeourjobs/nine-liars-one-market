// main.js: boot, screens, the week's flow, saves, ads and every CrazyGames hook.
//
// The rules live in core/engine.js; this file only decides what to show and
// when. Rule of thumb for the SDK: a week on screen (dawn, day, night) is
// gameplay; the title, setup, result and any prompt are not.

import cg from '@cg';
import { GAME_ID } from './config.js';
import * as E from './core/engine.js';
import { levelRules, BEATS, TYPES } from './core/data.js';
import { createScene } from './ui/scene.js';
import * as Desk from './ui/desk.js';
import { ledgerLines, dateLine, headline, weekShort, traitText, REP_WORDS } from './ui/text.js';
import { createAudio } from './audio.js';
import { SPEAKER_ON, SPEAKER_OFF } from './ui/icons.js';

const $ = (id) => document.getElementById(id);
const HINTS = ['dawn', 'offer', 'night', 'market'];
const SEASON_ADS = [13, 26, 39]; // midgame ad before the dawn after these weeks

let st = null; // the live game (engine state)
let demo = null; // a pretend market behind the title screen
let prog = { v: 1, level: 1, unlocked: 1, wins: {}, best: {}, hints: {}, sound: true };
let siteMuted = false;
const ui = { tab: 'today', qty: {}, calling: null, hints: {}, muted: false, busy: false, screen: 'loading', picked: [], adBusy: false, modal: null, tagging: null, callMsg: null, sawMarket: false, cheatPick: null, noAds: cg.web };

const audio = createAudio();
let scene = null;

// ---------------------------------------------------------------------------
// Boot

async function boot() {
  cg.loadingStart();
  const fontsReady = document.fonts
    ? Promise.race([
        Promise.all([document.fonts.load('20px "Patrick Hand"'), document.fonts.load('20px "Gochi Hand"')]),
        new Promise((r) => setTimeout(r, 4000)),
      ]).catch(() => {})
    : Promise.resolve();
  await Promise.all([cg.init({ gameId: GAME_ID }), fontsReady]);

  const loaded = cg.load('progress', null);
  if (loaded && loaded.v === 1) prog = { ...prog, ...loaded, best: loaded.best || {}, wins: loaded.wins || {}, hints: loaded.hints || {} };
  cg.onMuteChange((m) => {
    siteMuted = m;
    applyMute();
  });
  cg.suspendAudioWhenHidden(() => audio.context);

  scene = createScene($('scene'));
  new ResizeObserver(relayout).observe($('scene-wrap'));
  relayout();

  document.addEventListener('click', onClick);
  document.addEventListener('keydown', onKey);
  document.addEventListener('change', (e) => {
    const inp = e.target.closest && e.target.closest('input.qin');
    if (!inp || !st) return;
    ui.qty[inp.dataset.g] = Math.max(1, Math.min(99, Math.round(Number(inp.value)) || 1));
    renderPage();
  });

  $('app').classList.remove('booting');
  $('app').classList.add('menu');
  cg.loadingStop();
  showTitle();
  devHooks();
}

/** Size the scene to its box now. The title screen hides the notebook, so the
 * box changes size when a game starts; visitors must walk to the new spots. */
function relayout() {
  const r = $('scene-wrap').getBoundingClientRect();
  if (r.width > 0 && r.height > 0) scene.layout(r.width, r.height);
}

function applyMute() {
  ui.muted = siteMuted || !prog.sound;
  audio.setMuted(ui.muted);
  if (ui.screen === 'game') renderHud();
  const corner = document.querySelector('.sheet .snd');
  if (corner) corner.innerHTML = ui.muted ? SPEAKER_OFF : SPEAKER_ON;
}

function saveProg() {
  cg.save('progress', prog);
}
function saveGame() {
  if (st && !st.result) cg.save('save', { v: E.SAVE_VERSION, state: st });
}
function loadGame() {
  const s = cg.load('save', null);
  if (!s || s.v !== E.SAVE_VERSION || !s.state || s.state.v !== E.SAVE_VERSION || !Array.isArray(s.state.traders)) return null;
  if (s.state.result || s.state.phase === 'setup') return null;
  return s;
}

const tapWord = () => (cg.isMobile ? 'Tap' : 'Click');

// ---------------------------------------------------------------------------
// Screens

function overlay(html) {
  const o = $('overlay');
  o.innerHTML = html;
  o.classList.remove('hidden');
  const corner = document.createElement('button');
  corner.className = 'icon snd corner';
  corner.dataset.act = 'sound';
  corner.setAttribute('aria-label', 'Sound on or off');
  corner.innerHTML = ui.muted ? SPEAKER_OFF : SPEAKER_ON;
  corner.style.cssText = 'position:absolute;top:8px;right:8px;';
  o.querySelector('.sheet')?.appendChild(corner);
  const first = o.querySelector('.big:not([disabled])');
  if (first && !cg.isMobile) first.focus({ preventScroll: true });
}
function closeOverlay() {
  $('overlay').classList.add('hidden');
  $('overlay').innerHTML = '';
  ui.modal = null;
}

/** A sheet over the running game (menu, season break): the week waits until it closes. */
function modal(kind, html) {
  ui.modal = kind;
  overlay(html);
}

function showDemoMarket() {
  if (!demo) {
    demo = E.newGame({ level: Math.max(1, prog.level), seed: 2024 });
    E.startWeek(demo);
  }
  scene.setTraders(demo.traders);
  scene.setTime('dawn', 'clear', 'good');
  audio.setBed('pleasant');
}

function showTitle() {
  ui.screen = 'title';
  cg.gameplayStop();
  st = null;
  showDemoMarket();
  $('app').classList.add('menu');
  overlay(Desk.titleScreen(prog, loadGame(), tapWord()));
}

function showSetup(level) {
  ui.screen = 'setup';
  cg.gameplayStop();
  prog.level = level;
  ui.picked = [];
  overlay(Desk.setupScreen(level, ui.picked, Desk.startBonus(prog, level)));
}

function startGame() {
  const level = prog.level;
  const rules = levelRules(level);
  if (ui.picked.length !== rules.pick) return;
  const bonus = Desk.startBonus(prog, level);
  st = E.newGame({ level, picks: ui.picked.slice(), seed: (Date.now() ^ Math.floor(Math.random() * 1e9)) >>> 0, bonus, avoidNames: prog.lastNames || [] });
  // Next level gets a fresh cast (names don't come back with a different personality).
  prog.lastNames = st.traders.filter((t) => !t.isPlayer).map((t) => t.name);
  saveProg();
  enterGame();
  scene.snap(); // a fresh market starts at dawn, never mid-fade from the last screen
  toDawn();
}

function enterGame() {
  ui.screen = 'game';
  ui.tab = 'today';
  ui.qty = {};
  ui.calling = null;
  ui.hints = Object.fromEntries(HINTS.map((h) => [h, prog.hints[h] ? 'seen' : 'show']));
  ui.tagging = null;
  ui.callMsg = null;
  ui.sawMarket = false;
  ui.needChoice = false;
  closeOverlay();
  $('app').classList.remove('booting', 'menu');
  relayout();
  scene.podium(false); // last level's rosette doesn't follow you
  scene.setTraders(st.traders, marksOf(st));
  cg.gameplayStart();
  cg.setContext({ level: st.level, week: st.week });
}

function resumeGame(save) {
  st = save.state;
  enterGame();
  syncScene();
  renderAll();
  if (st.phase === 'day') scene.visit([...new Set(st.offers.map((o) => o.rival))]);
  if (st.pendingBust) showBustPrompt();
}

function showResult() {
  ui.screen = 'result';
  cg.gameplayStop();
  const r = st.result;
  const lvl = st.level;
  const top2 = !E.player(st).bankrupt && r.place <= 2;
  if (top2) {
    // A top-2 finish unlocks the next level; a win also gives the bigger head start.
    prog.unlocked = Math.max(prog.unlocked, lvl + 1);
    prog.level = Math.min(prog.unlocked, lvl + 1);
  }
  if (r.win) {
    prog.wins[lvl] = (prog.wins[lvl] || 0) + 1;
    cg.happytime();
    audio.sfx('fanfare');
    scene.cheer(true);
    scene.podium(1);
  } else if (top2) {
    // Second place unlocks the next level: that deserves a party too.
    cg.happytime();
    audio.sfx('second');
    scene.cheer(true);
    scene.podium(2);
  } else {
    audio.sfx('lose');
  }
  // A bust never counts as a top-2 finish (no unlock, no head start).
  prog.best[lvl] = Math.min(prog.best[lvl] || 99, top2 ? r.place : Math.max(3, r.place));
  const won = Object.keys(prog.wins).filter((k) => Number(k) <= 10).length;
  cg.reportProgress((won / 10) * 100);
  cg.remove('save');
  saveProg();
  overlay(Desk.resultScreen(st, prog));
}

/** Onboarding hints go away by themselves after the first few weeks. */
function retireHints() {
  let changed = false;
  for (const h of HINTS) {
    if (ui.hints[h] === 'show') ui.hints[h] = 'seen';
    if (!prog.hints[h]) {
      prog.hints[h] = 1;
      changed = true;
    }
  }
  if (changed) saveProg();
}

function showBustPrompt() {
  cg.gameplayStop();
  overlay(Desk.bustPrompt(st, cg.adsAvailable, cg.web));
}

// ---------------------------------------------------------------------------
// The week

/** Phones: during the day the notebook gets more room than the scene. */
function syncLayout() {
  if (!st) return;
  $('app').classList.toggle('phase-day', st.phase === 'day' || ui.tab === 'market');
}

function syncScene() {
  scene.setTraders(st.traders, marksOf(st));
  const night = st.phase === 'night' || st.phase === 'over'; // 'over': the year ended at night
  syncLayout();
  scene.setTime(st.phase === 'day' ? 'day' : night ? 'night' : 'dawn', E.skyOf(st), E.moodOf(st));
  audio.setBed(night ? 'night' : E.moodOf(st) === 'tense' ? 'tense' : 'pleasant');
}

/** What the scene marks: lane cheaters you know of, the eye on a bad name, your cart and counter. */
function marksOf(st) {
  return {
    lane: E.aliveRivals(st).filter((t) => E.laneCount(st, t) > 0).map((t) => t.id),
    eye: E.repBand(st.heat) >= 2 || st.watch > st.week,
    cart: !!(st.perks && st.perks.cart),
    counter: !!(st.perks && st.perks.counter),
  };
}

function banner(text, ms = 1800, shake = false) {
  const b = $('banner');
  b.textContent = text;
  b.classList.toggle('caught', text === 'Caught!');
  b.classList.toggle('shake', shake);
  b.classList.add('on');
  $('scene').classList.add('bannered'); // clouds step aside while the banner is up
  clearTimeout(banner.t);
  banner.t = setTimeout(() => {
    b.classList.remove('on');
    $('scene').classList.remove('bannered');
  }, ms);
}

function toast(text, ms = 2400) {
  const t = $('toast');
  t.textContent = text;
  t.classList.add('on');
  clearTimeout(toast.t);
  toast.t = setTimeout(() => t.classList.remove('on'), ms);
}

function toDawn() {
  E.startWeek(st);
  if (st.week > 3) retireHints();
  saveGame();
  ui.tab = 'today';
  ui.calling = null;
  syncScene();
  scene.goHome();
  scene.cheer(false);
  banner(weekShort(st));
  audio.sfx('birds');
  cg.setContext({ level: st.level, week: st.week });
  renderAll();
}

async function toDay() {
  E.openDay(st);
  saveGame();
  ui.tab = 'today';
  syncScene();
  renderAll();
  await scene.visit(st.offers.map((o) => o.rival));
  // Tells: a shifty look as they arrive (some types mean it, some just fidget).
  st.offers.filter((o) => o.tell).forEach((o, i) => setTimeout(() => scene.say(o.rival, '👀', 2400), 300 + i * 500));
}

function toNight() {
  scene.goHome();
  E.endDay(st);
  if (st.pendingBust) {
    saveGame();
    renderAll();
    showBustPrompt();
    return;
  }
  finishNight();
}

function finishNight() {
  closeOverlay();
  if (ui.screen === 'game') cg.gameplayStart();
  saveGame();
  ui.tab = 'today';
  syncScene();
  renderAll();
  // One sound for the night: the most important thing that happened.
  const lines = ledgerLines(st);
  const order = ['sad', 'caught', 'shorted', 'thump'];
  const best = order.find((s) => lines.some((l) => l.sfx === s));
  if (best) audio.sfx(best);
  const busts = st.ledger.filter((e) => e.kind === 'bust');
  const caught = st.ledger.find((e) => (e.kind === 'deal' && e.caught) || e.kind === 'waterCaught' || (e.kind === 'iou' && e.collected));
  const shorted = st.ledger.find((e) => (e.kind === 'deal' && !e.caught && e.short > 0) || e.kind === 'theyWatered' || e.kind === 'creditDefault');
  if (caught) {
    scene.say(caught.rival, 'Caught you!', 2200);
  } else if (shorted) {
    scene.say(shorted.rival, 'Heh.', 1600);
  }
  // Cheats between rivals you saw tonight: the cheat grins, the victim (maybe) yells.
  st.ledger
    .filter((e) => e.kind === 'witness')
    .forEach((e, i) => {
      setTimeout(() => scene.say(e.rival, e.caught ? 'Oops…' : 'Heh heh', 1500), 2400 + i * 1600);
      if (e.caught) setTimeout(() => scene.say(e.victim, 'Hey! Cheat!', 1500), 3000 + i * 1600);
    });
  if (caught && !busts.length && !E.player(st).bankrupt) {
    banner('Caught!', 2200);
  } else if (busts.length) {
    const honest = busts.find((b) => b.honest);
    banner(honest ? `${st.traders[honest.rival].name}, the honest one, is gone` : busts.length === 1 ? `${st.traders[busts[0].rival].name} packed up!` : `${busts.length} stalls packed up!`, honest ? 3000 : 2400);
    busts.forEach((b, i) => setTimeout(() => scene.packUp(b.rival), 600 + i * 400));
  } else if (E.player(st).bankrupt) {
    banner('Your stall is closed', 2400, true);
  } else {
    banner('Night falls');
  }
  if (E.player(st).bankrupt) scene.youPose('slump');
  // Your name got worse: its own moment once the first banner clears, and the lane turns to look.
  const drop = st.ledger.find((e) => e.kind === 'repDrop');
  if (drop && !E.player(st).bankrupt) {
    setTimeout(() => banner(`Your name: "${REP_WORDS[drop.band]}"`, 2600, true), caught || busts.length ? 2500 : 1900);
    E.aliveRivals(st).slice(0, 3).forEach((t, i) => setTimeout(() => scene.say(t.id, i === 0 ? 'Psst… that one' : '👀', 1400), 2600 + i * 350));
  }
  const hunted = st.ledger.find((e) => e.kind === 'hunted');
  const shark = hunted && E.aliveRivals(st).find((t) => TYPES[t.type].strat === 'mostly');
  if (shark) setTimeout(() => scene.say(shark.id, 'Rich pickings…', 1800), 4200);
}

async function nextWeek() {
  if (st.result) {
    showResult();
    return;
  }
  const rules = E.rulesOf(st);
  const quietNight = !st.ledger.some((e) => e.kind === 'bust' || e.kind === 'youBust' || e.kind === 'firesale');
  if (SEASON_ADS.includes(st.week) && st.week < rules.weeks && quietNight && cg.adsAvailable) {
    ui.busy = true;
    renderFoot();
    await cg.midgameAd({ onPause: () => cg.gameplayStop(), onResume: () => {} });
    ui.busy = false;
    if (ui.screen === 'game') cg.gameplayStart();
  }
  toDawn();
  // Season break: a chapter card every 13 weeks in the longer levels.
  if (rules.weeks > 13 && st.week > 1 && (st.week - 1) % 13 === 0) {
    cg.gameplayStop();
    modal('season', Desk.seasonScreen(st));
  }
}

async function next() {
  if (ui.busy || ui.modal || ui.screen !== 'game' || !st || st.pendingBust) return;
  // A cheat came out tonight: decide what to do about it first.
  if (st.phase === 'night' && !st.result && st.grievances.some((g) => !g.done && !st.traders[g.rival].bankrupt)) {
    ui.needChoice = true;
    ui.tab = 'today';
    renderAll();
    $('page').querySelector('.card.confront:not(.done)')?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    toast('Decide about the cheat first: demand, spread the word, cut off, or let it go.');
    return;
  }
  ui.needChoice = false;
  ui.busy = true;
  try {
    if (st.phase === 'dawn') await toDay();
    else if (st.phase === 'day') toNight();
    else if (st.phase === 'night' || st.phase === 'over') await nextWeek();
  } finally {
    ui.busy = false;
    if (ui.screen === 'game') renderFoot();
  }
}

// ---------------------------------------------------------------------------
// Rendering

function renderHud() {
  if (!st) return;
  $('hud').innerHTML = Desk.hud(st, ui);
}

function renderFoot() {
  const btn = $('next');
  const note = $('foot-note');
  if (!st) return;
  const open = st.phase === 'day' ? st.offers.filter((o) => !o.answer).length : 0;
  let label = 'Next';
  let text = '';
  if (st.phase === 'dawn') {
    label = 'Open the stall';
    text = 'Rivals come by once you open.';
  } else if (st.phase === 'day') {
    label = 'Close for the night';
    const fee = E.feeThisWeek(st);
    const p = E.player(st);
    text = open ? `${open} offer${open > 1 ? 's' : ''} still open: they'll walk away.` : p.cash < fee ? `Cash ${p.cash}, fee ${fee}: a fire sale will cover the rest.` : `Tonight's fee: ${fee}.`;
  } else {
    label = st.result ? 'See how it ended' : 'Next week';
    text = st.result ? '' : `${E.aliveRivals(st).length} rivals still trading.`;
  }
  btn.textContent = label;
  btn.disabled = ui.busy || !!st.pendingBust;
  note.textContent = text;
}

function renderPage() {
  const page = $('page');
  const key = `${ui.tab}:${st.phase}:${st.week}`;
  const same = page.dataset.key === key;
  const keep = same ? page.scrollTop : 0;
  // Offer cards never shrink while you're answering: what's under your pointer stays put.
  const tall = {};
  // (Decided cards are allowed to fold down to one line.)
  if (same) for (const c of page.querySelectorAll('[data-offer]:not(.answered)')) tall[c.dataset.offer] = c.offsetHeight;
  page.innerHTML = ui.tab === 'today' ? Desk.today(st, ui) : ui.tab === 'market' ? Desk.market(st, ui) : Desk.rivalsPage(st, ui);
  for (const c of page.querySelectorAll('[data-offer]')) {
    const h = tall[c.dataset.offer];
    if (h && c.offsetHeight < h && !c.classList.contains('answered')) c.style.minHeight = `${h}px`;
  }
  page.dataset.key = key;
  page.scrollTop = keep;
}

function renderAll() {
  if (!st) return;
  renderHud();
  $('tabs').innerHTML = Desk.tabs(st, ui);
  renderPage();
  renderFoot();
}

// ---------------------------------------------------------------------------
// Input

function onClick(e) {
  const el = e.target.closest('[data-act]');
  if (!el || el.disabled) return;
  const act = el.dataset.act;
  const id = Number(el.dataset.id);
  switch (act) {
    case 'next':
      next();
      break;
    case 'sound':
      if (siteMuted && prog.sound) {
        toast('Sound is muted by the site settings.');
        break;
      }
      prog.sound = !prog.sound;
      saveProg();
      applyMute();
      if (ui.modal === 'menu') overlay(Desk.menuScreen(st, ui));
      break;
    case 'tab':
      ui.tab = el.dataset.tab;
      ui.calling = null;
      ui.tagging = null;
      ui.callMsg = null;
      if (ui.tab === 'market') ui.sawMarket = true;
      syncLayout();
      renderAll();
      $('page').focus({ preventScroll: true });
      break;
    case 'inspect': {
      const o = st.offers.find((x) => x.id === id);
      if (o && E.inspect(st, id)) {
        audio.sfx(o.exposed ? 'caught' : 'tap');
        if (o.exposed) scene.say(o.rival, 'Fine, fine…', 1800);
        saveGame();
        renderAll();
      }
      break;
    }
    case 'tag-open':
      ui.tagging = id;
      renderPage();
      break;
    case 'tag-close':
      ui.tagging = null;
      renderPage();
      break;
    case 'tag': {
      const res = E.tagRival(st, id, el.dataset.type);
      if (res) {
        const t = st.traders[id];
        ui.tagging = null;
        audio.sfx(res.ok ? 'coin' : 'tap');
        toast(res.ok ? `Right! ${t.name} is ${TYPES[t.type].name}: +${res.reward} coins.` : `${t.name} doesn't act like that: −${res.cost} coins.`);
        saveGame();
        renderAll();
      }
      break;
    }
    case 'shop': {
      const what = el.dataset.what;
      const res = E.purchase(st, what, id);
      if (res) {
        audio.sfx('register');
        if (what === 'gossip') {
          const t = st.traders[id];
          toast(res.trait ? traitText(t, res.trait) : `Nobody has anything new on ${t.name}.`);
        } else toast({ forecast: 'The scout is sure now: the forecast is certain.', cart: 'Bigger cart (by your stall): the market takes more of each good and pays a little better. Counted in your worth.', counter: 'You hired a counter (the abacus on your stall): counting costs half and finds more. Counted in your worth.', crier: 'The crier sings your praises. People talk a little less.' }[what]);
        if (what === 'forecast') ui.trustedNow = true;
        saveGame();
        scene.setTraders(st.traders, marksOf(st)); // the cart and the abacus show on your stall
        renderAll();
      }
      break;
    }
    case 'pitch': {
      const g = el.dataset.g;
      const r = E.callRival(st, id, null, { good: g, qty: Number(el.dataset.q) || 1 });
      const t = st.traders[id];
      if (typeof r === 'object' && r) {
        ui.tab = 'today';
        ui.calling = null;
        ui.callMsg = null;
        saveGame();
        renderAll();
        scene.visit([...new Set(st.offers.map((o) => o.rival))]);
        toast(`${t.name} comes over to name a price.`);
      } else {
        const why = { refuses: `${t.name} won't come.`, used: "You've used this week's call.", none: "You don't have that any more.", gone: `${t.name} is gone.` }[r] || `${t.name} can't afford it this week. Your call isn't used up.`;
        ui.callMsg = { id, text: why };
        toast(why);
        renderAll();
      }
      break;
    }
    case 'qty-set': {
      ui.qty[el.dataset.g] = Math.max(1, Math.min(99, Number(el.dataset.q) || 1));
      renderPage();
      break;
    }
    case 'menu-open':
      if (ui.screen !== 'game' || ui.modal || st.pendingBust) break;
      cg.gameplayStop();
      modal('menu', Desk.menuScreen(st, ui));
      break;
    case 'menu-close':
    case 'season-ok':
      closeOverlay();
      if (ui.screen === 'game') cg.gameplayStart();
      break;
    case 'restart':
      closeOverlay();
      cg.remove('save');
      showSetup(st.level);
      break;
    case 'hint-ok':
      prog.hints[el.dataset.hint] = 1;
      ui.hints[el.dataset.hint] = 'seen';
      saveProg();
      renderPage();
      break;
    case 'cheat-open':
      ui.cheatPick = ui.cheatPick === id ? null : id;
      renderPage();
      // Bring the ways to cheat into view (short screens open them below the fold).
      $('page').querySelector(`[data-offer="${id}"] .act`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      break;
    case 'confront': {
      const g = E.confront(st, Number(el.dataset.g), el.dataset.how);
      if (g) {
        const t = st.traders[g.rival];
        if (!st.grievances.some((x) => !x.done)) ui.needChoice = false;
        if (g.done === 'let') scene.say(t.id, 'Heh.', 1000);
        else if (g.done === 'refund') scene.say(t.id, g.result ? 'Fine. Here.' : 'Never!', 1800);
        else if (g.done === 'shame') scene.say(t.id, 'Lies!', 1600);
        else scene.say(t.id, 'Hmph.', 1400);
        audio.sfx(g.done === 'refund' && g.result ? 'coin' : 'thump');
        saveGame();
        renderAll();
      }
      break;
    }
    case 'answer': {
      const o = st.offers.find((x) => x.id === id);
      const how = el.dataset.how;
      if (o && E.answer(st, id, how, el.dataset.method || 'light')) {
        ui.cheatPick = null;
        scene.react(o.rival, how);
        if (how !== 'no' && o.sent > 0) scene.handoff(o.rival, o.sentGood || o.want.good, o.sent, o.method === 'light' ? o.want.qty : o.sent);
        audio.sfx(how === 'no' ? 'tap' : 'thump');
        if (how !== 'no') ui.hints.offer = ui.hints.offer === 'show' ? 'seen' : ui.hints.offer;
        if (how !== 'no' && !prog.hints.offer) {
          prog.hints.offer = 1;
          saveProg();
        }
        saveGame();
        scene.setTraders(st.traders, marksOf(st));
        renderAll();
      }
      break;
    }
    case 'qty': {
      const g = el.dataset.g;
      ui.qty[g] = Math.max(1, Math.min(99, (ui.qty[g] || 1) + Number(el.dataset.d)));
      renderPage();
      break;
    }
    case 'buy':
    case 'sell': {
      const g = el.dataset.g;
      const q = el.dataset.q ? Number(el.dataset.q) : ui.qty[g] || 1;
      if (!(q >= 1)) break;
      const ok = act === 'buy' ? E.buy(st, g, q) : E.sell(st, g, q);
      if (ok) {
        audio.sfx(act === 'sell' ? 'register' : 'coin');
        ui.qty[g] = 1;
        saveGame();
        scene.setTraders(st.traders, marksOf(st));
        renderAll();
      }
      break;
    }
    case 'call-open':
      ui.calling = id;
      renderPage();
      break;
    case 'call': {
      const r = E.callRival(st, id, el.dataset.g);
      const t = st.traders[id];
      if (typeof r === 'object') {
        ui.tab = 'today';
        ui.calling = null;
        ui.callMsg = null;
        saveGame();
        renderAll();
        scene.visit([...new Set(st.offers.map((o) => o.rival))]);
        toast(`${t.name} is coming over.`);
      } else {
        const why = { refuses: `${t.name} won't come.`, used: "You've used this week's call.", none: `${t.name} has none left.`, nodeal: `${t.name} has nothing to ask of you for that (you're out of goods and coins they'd take). Your call isn't used up.`, gone: `${t.name} is gone.` }[r] || 'No answer.';
        ui.callMsg = { id, text: why };
        toast(why);
        renderAll();
      }
      break;
    }
    case 'trust-forecast':
      rewarded(() => {
        E.trustForecast(st);
        ui.trustedNow = true;
        saveGame();
        renderAll();
        toast('The forecast is now certain.');
      });
      break;
    case 'loan':
      rewarded(
        () => {
          E.takeLoan(st);
          finishNight();
        },
        () => showBustPrompt(),
      );
      break;
    case 'give-up':
      E.playerBust(st);
      finishNight();
      break;
    // ---- overlays
    case 'continue': {
      const s = loadGame();
      if (s) resumeGame(s);
      break;
    }
    case 'play':
      if (loadGame()) cg.remove('save');
      showSetup(prog.level);
      break;
    case 'pick-level':
      prog.level = Math.min(prog.unlocked, Number(el.dataset.level));
      demo = null;
      saveProg();
      showTitle();
      break;
    case 'pick': {
      const g = el.dataset.g;
      const rules = levelRules(prog.level);
      if (ui.picked.includes(g)) ui.picked = ui.picked.filter((x) => x !== g);
      else if (ui.picked.length < rules.pick) ui.picked.push(g);
      else {
        ui.picked.shift();
        ui.picked.push(g);
      }
      overlay(Desk.setupScreen(prog.level, ui.picked, Desk.startBonus(prog, prog.level)));
      break;
    }
    case 'start':
      startGame();
      break;
    case 'next-level': {
      const lvl = Math.min(prog.unlocked, (st?.level || 1) + 1);
      if (ui.adBusy) break;
      if (st?.result?.win && cg.adsAvailable) {
        ui.adBusy = true;
        cg.midgameAd({ onPause: () => {}, onResume: () => {} }).finally(() => {
          ui.adBusy = false;
          showSetup(lvl);
        });
      } else showSetup(lvl);
      break;
    }
    case 'retry':
      showSetup(st?.level || prog.level);
      break;
    case 'menu':
      closeOverlay();
      scene.podium(false);
      showTitle();
      break;
  }
}

async function rewarded(grant, onFail) {
  if (ui.adBusy) return;
  if (cg.web) return grant(); // no ads on the web version
  if (!cg.adsAvailable) {
    toast('Ads are not available right now.');
    onFail && onFail();
    return;
  }
  ui.adBusy = true;
  const ok = await cg.rewardedAd({ onPause: () => {}, onResume: () => {}, onLateReward: () => {} });
  ui.adBusy = false;
  if (ok) grant();
  else {
    toast('The ad did not finish, so no reward this time.');
    onFail && onFail();
  }
}

function onKey(e) {
  if (e.repeat) return;
  const tag = e.target.tagName;
  if (ui.screen !== 'game' || !st) return;
  if (ui.modal) {
    if (e.key === 'Escape') onClick({ target: { closest: () => ({ dataset: { act: 'menu-close' }, disabled: false }) } });
    return;
  }
  if (e.key === 'Escape') {
    onClick({ target: { closest: () => ({ dataset: { act: 'menu-open' }, disabled: false }) } });
    return;
  }
  if ((e.key === ' ' || e.key === 'Enter') && tag !== 'BUTTON' && tag !== 'SUMMARY' && tag !== 'INPUT') {
    e.preventDefault();
    next();
    return;
  }
  if (st.phase === 'day') {
    const o = st.offers.find((x) => !x.answer);
    const map = { 1: 'fair', 2: 'cheat', 3: 'no', f: 'fair', c: 'cheat', n: 'no' };
    const how = map[e.key.toLowerCase()];
    if (o && how) {
      const btn = document.querySelector(`[data-act="answer"][data-id="${o.id}"][data-how="${how}"]`);
      if (btn && !btn.disabled) btn.click();
      return;
    }
  }
  const tabKey = { t: 'today', m: 'market', r: 'rivals' }[e.key.toLowerCase()];
  if (tabKey) {
    ui.tab = tabKey;
    renderAll();
  }
}

// ---------------------------------------------------------------------------
// QA helpers (localhost only, never on CrazyGames)

function devHooks() {
  const local = ['localhost', '127.0.0.1'].includes(location.hostname);
  if (!local || cg.env === 'crazygames') return;
  window.nlom = {
    get st() {
      return st;
    },
    get ui() {
      return ui;
    },
    get prog() {
      return prog;
    },
    E,
    cg,
    next,
    /** Play n weeks with every offer answered `how` (default fair). */
    async skip(n = 1, how = 'fair') {
      for (let i = 0; i < n && st && !st.result && !st.pendingBust; i++) {
        if (st.phase === 'night') await nextWeek();
        if (st.phase === 'dawn') await toDay();
        for (const o of st.offers) if (!o.answer) E.answer(st, o.id, how === 'cheat' && !E.canCheat(o) ? 'fair' : how);
        toNight();
      }
      renderAll();
    },
  };
}

void BEATS;
void headline;
void dateLine;
boot();
