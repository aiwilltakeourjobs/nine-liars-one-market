// main.js: boot, screens, the week's flow, saves, ads and every CrazyGames hook.
//
// The rules live in core/engine.js; this file only decides what to show and
// when. Rule of thumb for the SDK: a week on screen (dawn, day, night) is
// gameplay; the title, setup, result and any prompt are not.

import cg from '@cg';
import { GAME_ID } from './config.js';
import * as E from './core/engine.js';
import { levelRules, BEATS, calendar } from './core/data.js';
import { createScene } from './ui/scene.js';
import * as Desk from './ui/desk.js';
import { ledgerLines, dateLine, headline } from './ui/text.js';
import { createAudio } from './audio.js';
import { SPEAKER_ON, SPEAKER_OFF } from './ui/icons.js';

const $ = (id) => document.getElementById(id);
const HINTS = ['dawn', 'offer', 'night', 'market'];
const SEASON_ADS = [13, 26, 39]; // midgame ad before the dawn after these weeks

let st = null; // the live game (engine state)
let demo = null; // a pretend market behind the title screen
let prog = { v: 1, level: 1, unlocked: 1, wins: {}, best: {}, hints: {}, sound: true };
let siteMuted = false;
const ui = { tab: 'today', qty: {}, calling: null, hints: {}, muted: false, busy: false, screen: 'loading', picked: [], adBusy: false };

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
  if (loaded && loaded.v === 1) prog = { ...prog, ...loaded };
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
  if (st && !st.result) cg.save('save', { v: 1, state: st });
}
function loadGame() {
  const s = cg.load('save', null);
  if (!s || s.v !== 1 || !s.state || s.state.v !== E.SAVE_VERSION || !Array.isArray(s.state.traders)) return null;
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
  overlay(Desk.setupScreen(level, ui.picked));
}

function startGame() {
  const level = prog.level;
  const rules = levelRules(level);
  if (ui.picked.length !== rules.pick) return;
  st = E.newGame({ level, picks: ui.picked.slice(), seed: (Date.now() ^ Math.floor(Math.random() * 1e9)) >>> 0 });
  enterGame();
  toDawn();
}

function enterGame() {
  ui.screen = 'game';
  ui.tab = 'today';
  ui.qty = {};
  ui.calling = null;
  ui.hints = Object.fromEntries(HINTS.map((h) => [h, prog.hints[h] ? 'seen' : 'show']));
  closeOverlay();
  $('app').classList.remove('booting', 'menu');
  relayout();
  scene.setTraders(st.traders);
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
  if (r.win) {
    prog.unlocked = Math.max(prog.unlocked, lvl + 1);
    prog.wins[lvl] = (prog.wins[lvl] || 0) + 1;
    prog.level = lvl + 1;
    cg.happytime();
    audio.sfx('fanfare');
    scene.cheer(true);
  } else {
    audio.sfx('lose');
  }
  prog.best[lvl] = Math.min(prog.best[lvl] || 99, r.place);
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
  overlay(Desk.bustPrompt(st, cg.adsAvailable));
}

// ---------------------------------------------------------------------------
// The week

function syncScene() {
  scene.setTraders(st.traders);
  const night = st.phase === 'night' || st.phase === 'over'; // 'over': the year ended at night
  scene.setTime(st.phase === 'day' ? 'day' : night ? 'night' : 'dawn', E.skyOf(st), E.moodOf(st));
  audio.setBed(night ? 'night' : E.moodOf(st) === 'tense' ? 'tense' : 'pleasant');
}

function banner(text, ms = 1800) {
  const b = $('banner');
  b.textContent = text;
  b.classList.add('on');
  clearTimeout(banner.t);
  banner.t = setTimeout(() => b.classList.remove('on'), ms);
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
  const c = calendar(st.week);
  banner(`${c.month.name} · week ${c.weekOfMonth}`);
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
  if (busts.length) {
    banner(busts.length === 1 ? `${st.traders[busts[0].rival].name} packed up!` : `${busts.length} stalls packed up!`, 2400);
    busts.forEach((b, i) => setTimeout(() => scene.packUp(b.rival), 600 + i * 400));
  } else if (E.player(st).bankrupt) {
    banner('Your stall is closed', 2400);
  } else {
    banner('Night falls');
  }
  if (E.player(st).bankrupt) scene.youPose('slump');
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
  const c = calendar(st.week);
  if (c.weekOfMonth === 1 && ['Summer', 'Autumn', 'Winter'].includes(c.season) && ['July', 'October', 'January'].includes(c.month.name)) {
    banner(`${c.season} begins`, 2200);
  }
}

async function next() {
  if (ui.busy || ui.screen !== 'game' || !st || st.pendingBust) return;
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
  const keep = page.dataset.key === key ? page.scrollTop : 0;
  page.innerHTML = ui.tab === 'today' ? Desk.today(st, ui) : ui.tab === 'market' ? Desk.market(st, ui) : Desk.rivalsPage(st, ui);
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
      break;
    case 'tab':
      ui.tab = el.dataset.tab;
      ui.calling = null;
      renderAll();
      $('page').focus({ preventScroll: true });
      break;
    case 'hint-ok':
      prog.hints[el.dataset.hint] = 1;
      ui.hints[el.dataset.hint] = 'seen';
      saveProg();
      renderPage();
      break;
    case 'answer': {
      const o = st.offers.find((x) => x.id === id);
      const how = el.dataset.how;
      if (o && E.answer(st, id, how)) {
        scene.react(o.rival, how);
        audio.sfx(how === 'no' ? 'tap' : 'thump');
        if (how !== 'no') ui.hints.offer = ui.hints.offer === 'show' ? 'seen' : ui.hints.offer;
        if (how !== 'no' && !prog.hints.offer) {
          prog.hints.offer = 1;
          saveProg();
        }
        saveGame();
        scene.setTraders(st.traders);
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
      const q = ui.qty[g] || 1;
      const ok = act === 'buy' ? E.buy(st, g, q) : E.sell(st, g, q);
      if (ok) {
        audio.sfx(act === 'sell' ? 'register' : 'coin');
        ui.qty[g] = 1;
        saveGame();
        scene.setTraders(st.traders);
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
        saveGame();
        renderAll();
        scene.visit([...new Set(st.offers.map((o) => o.rival))]);
        toast(`${t.name} is coming over.`);
      } else {
        const why = { refuses: `${t.name} won't come.`, used: "You've used this week's call.", none: `${t.name} has none left.`, nodeal: `${t.name} came over but couldn't make you a deal.`, gone: `${t.name} is gone.` }[r] || 'No answer.';
        toast(why);
        saveGame();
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
      prog.level = Number(el.dataset.level);
      demo = null;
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
      overlay(Desk.setupScreen(prog.level, ui.picked));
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
      showTitle();
      break;
  }
}

async function rewarded(grant, onFail) {
  if (ui.adBusy) return;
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
