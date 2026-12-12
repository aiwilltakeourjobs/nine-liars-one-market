// main.js: boot, screen/state machine, and every CrazyGames hook.
//
// This is the file to copy patterns from. The rule of thumb:
//   setState('playing')  -> cg.gameplayStart()
//   any other state      -> cg.gameplayStop()
//   ads only at breaks (level end, game over), never mid-action.

import cg from '@cg';
import { GAME_ID, LEVELS_FOR_100 } from './config.js';
import { createAudio } from './audio.js';
import { createInput } from './input.js';
import { createGame, W, H } from './game.js';

const $ = (id) => document.getElementById(id);
const stage = $('stage');
const canvas = $('game');
const ctx = canvas.getContext('2d');

// ---- 16:9 letterboxed, DPR-sharp canvas -----------------------------------
let scale = 1;
let dpr = 1;
function fit() {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  scale = Math.min(vw / W, vh / H);
  dpr = Math.min(window.devicePixelRatio || 1, 2); // cap for low-end Chromebooks
  const cw = Math.floor(W * scale);
  const ch = Math.floor(H * scale);
  Object.assign(stage.style, {
    width: cw + 'px',
    height: ch + 'px',
    left: Math.floor((vw - cw) / 2) + 'px',
    top: Math.floor((vh - ch) / 2) + 'px',
    fontSize: 20 * scale + 'px', // UI sizes are in em, so they scale with the game
  });
  canvas.width = Math.round(cw * dpr);
  canvas.height = Math.round(ch * dpr);
}
window.addEventListener('resize', fit);
window.visualViewport?.addEventListener('resize', fit);
fit();

function toWorld(clientX, clientY) {
  const r = canvas.getBoundingClientRect();
  return { x: ((clientX - r.left) / r.width) * W, y: ((clientY - r.top) / r.height) * H };
}

// ---- systems ---------------------------------------------------------------
const audio = createAudio();
const input = createInput(canvas, toWorld);

let progress = { level: 1, bank: 0, best: 1 };
let prefs = { muted: false };
let state = 'loading';
let lastEarned = 0;
let adPlaying = false;
let busy = false;

const game = createGame({
  onCoin: () => audio.sfx.coin(),
  onHit: () => audio.sfx.hit(),
  onLevelComplete: levelComplete,
  onDeath: () => {
    audio.sfx.lose();
    setState('over');
  },
});

// ---- state machine ---------------------------------------------------------
const SCREENS = { loading: 'scr-loading', title: 'scr-title', paused: 'scr-pause', level: 'scr-level', over: 'scr-over' };

function setState(next) {
  state = next;
  for (const [name, id] of Object.entries(SCREENS)) $(id).classList.toggle('hidden', name !== next);
  $('btn-pause').classList.toggle('hidden', next !== 'playing');
  if (next === 'playing') {
    input.reset();
    cg.gameplayStart(); // start, resume, retry, next level: every entry into play
  } else {
    cg.gameplayStop(); // menus, pause, level end, game over
  }
}

function startPlaying(level) {
  game.startLevel(level);
  cg.setContext({ level }); // shows up in player feedback reports
  setState('playing');
}

function completionPercent() {
  return ((progress.best - 1) / LEVELS_FOR_100) * 100;
}

function levelComplete({ level, coins, flawless }) {
  audio.sfx.level();
  lastEarned = coins;
  const newRecord = level + 1 > progress.best;
  progress.bank += coins;
  progress.level = level + 1;
  progress.best = Math.max(progress.best, level + 1);
  cg.save('progress', progress);
  cg.reportProgress(completionPercent());
  // happytime is for special moments only: here, a new record on every 5th level.
  if (newRecord && level % 5 === 0) cg.happytime();

  $('level-title').textContent = `Level ${level} cleared!`;
  $('level-earned').textContent = `+${coins} coins${flawless ? ' (flawless!)' : ''}. Bank: ${progress.bank}`;
  $('double-msg').textContent = '';
  const dbl = $('btn-double');
  dbl.disabled = false;
  // Only offer a rewarded ad when ads can exist at all. It's offered on level
  // clear, not on death, so it is never pushed after every failure.
  dbl.classList.toggle('hidden', !cg.adsAvailable);
  setState('level');
}

// Ad hooks: the wrapper calls onPause only if an ad really starts (audio is
// already muted by then) and always calls onResume afterwards.
const adHooks = {
  onPause: () => {
    adPlaying = true;
    $('ui').classList.add('ad-hidden');
  },
  onResume: () => {
    adPlaying = false;
    $('ui').classList.remove('ad-hidden');
  },
};

function setBusy(v) {
  busy = v;
  for (const b of document.querySelectorAll('.screen button')) b.disabled = v;
}

/** Natural break -> maybe a midgame ad -> continue. Works on any ad outcome. */
async function breakThenPlay(level) {
  if (busy) return;
  setBusy(true);
  await cg.midgameAd(adHooks); // 'finished' | 'error' | 'cooldown' | 'unavailable' | 'busy': all mean "go on"
  setBusy(false);
  startPlaying(level);
}

async function doubleCoins() {
  if (busy) return;
  setBusy(true);
  const earned = lastEarned;
  // An ad that starts after cg.js's timeout and is watched to the end still pays out.
  const rewarded = await cg.rewardedAd({ ...adHooks, onLateReward: () => grantDouble(earned) });
  setBusy(false);
  $('btn-double').classList.add('hidden');
  if (rewarded) grantDouble(earned);
  else $('double-msg').textContent = 'No ad available right now, so no bonus this time.';
}

function grantDouble(earned) {
  progress.bank += earned;
  cg.save('progress', progress);
  audio.sfx.reward();
  $('level-earned').textContent = `+${earned * 2} coins (doubled!). Bank: ${progress.bank}`;
  $('double-msg').textContent = 'Thanks for watching!';
}

function pause() {
  if (state === 'playing') setState('paused');
}
function resume() {
  if (state === 'paused') setState('playing');
}

// ---- audio mute: SDK setting (and ads) always win over the in-game toggle --
function applyMute() {
  const sdkMuted = cg.isMuted();
  audio.setMuted(sdkMuted || prefs.muted);
  const btn = $('btn-sound');
  btn.classList.toggle('off', sdkMuted || prefs.muted);
  btn.title = cg.settings.muteAudio ? 'Muted by site settings' : prefs.muted ? 'Sound off' : 'Sound on';
}

// ---- wiring ----------------------------------------------------------------
const click = (id, fn) =>
  $(id).addEventListener('click', (e) => {
    e.stopPropagation();
    audio.sfx.click();
    fn();
  });
click('btn-play', () => startPlaying(progress.level));
click('btn-pause', pause);
click('btn-resume', resume);
click('btn-next', () => breakThenPlay(progress.level));
click('btn-retry', () => breakThenPlay(progress.level));
click('btn-double', doubleCoins);
click('btn-sound', () => {
  prefs.muted = !prefs.muted;
  cg.save('prefs', prefs);
  applyMute();
});

// ---- main loop -------------------------------------------------------------
let last = performance.now();
function frame(now) {
  const dt = Math.min((now - last) / 1000, 0.25); // seconds; clamp after tab switches
  last = now;

  if (state === 'playing' && !adPlaying) {
    if (input.wasPressed('Escape', 'KeyP')) pause();
    else game.update(dt, input);
  } else if (state === 'paused' && input.wasPressed('Escape', 'KeyP', 'Space', 'Enter')) {
    resume();
  } else if (state === 'title' && input.wasPressed('Space', 'Enter')) {
    startPlaying(progress.level);
  }
  input.endFrame();

  ctx.setTransform(scale * dpr, 0, 0, scale * dpr, 0, 0);
  game.render(ctx, { bank: progress.bank });
  requestAnimationFrame(frame);
}

// ---- boot ------------------------------------------------------------------
async function boot() {
  setState('loading');
  await cg.init({ gameId: GAME_ID }); // never throws; falls back when the SDK is unavailable
  cg.loadingStart();

  progress = { ...progress, ...cg.load('progress', {}) };
  prefs = { ...prefs, ...cg.load('prefs', {}) };
  cg.onMuteChange(applyMute);
  cg.suspendAudioWhenHidden(() => audio.context); // no sound from a background tab
  cg.reportProgress(completionPercent());
  game.startLevel(progress.level); // draws the level behind the title screen

  // ...load images/sounds here...

  const mobile = cg.isMobile;
  document.body.classList.toggle('mobile', mobile);
  $('controls-hint').textContent = mobile
    ? 'Touch and hold to steer. Grab the coins, dodge everything else.'
    : 'WASD / arrow keys, or hold the mouse to steer. Esc pauses.';
  $('title-progress').textContent =
    progress.bank > 0 ? `Level ${progress.level}, bank ${progress.bank} coins` : '';
  $('btn-play').textContent = progress.level > 1 ? `Continue (level ${progress.level})` : 'Play';

  cg.loadingStop();
  setState('title'); // one click on Play -> gameplay

  if (cg.env !== 'crazygames') {
    $('env-badge').textContent = `SDK: ${cg.env}, device: ${cg.deviceType()}, save: ${cg.dataSource}`;
    // Handy in the console during development; never exposed on CrazyGames.
    window.cgDebug = { cg, game, progress: () => progress, winLevel: () => game.debugWin() };
  }
  cg.hasAdblock().then((blocked) => blocked && console.info('Adblock detected; the game keeps working without ads.'));

  requestAnimationFrame((t) => {
    last = t;
    frame(t);
  });
}

boot();
