// main.js: boot, asset loading, state machine and every CrazyGames hook.
//
//   setState('playing')  -> cg.gameplayStart()
//   any other state      -> cg.gameplayStop()
//   ads only at breaks (level end, game over); rendering stops while an ad plays.

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import cg from '@cg';
import { GAME_ID, LEVELS_FOR_100 } from './config.js';
import { createWorld } from './world.js';
import { createInput } from './input.js';
import { createAudio } from './audio.js';
import { createGame } from './game.js';
import './style.css';

const $ = (id) => document.getElementById(id);

let world;
let input;
let audio;
let game;
let progress = { level: 1, bank: 0, best: 1 };
let prefs = { muted: false };
let state = 'loading';
let lastEarned = 0;
let busy = false;

// ---- state machine ---------------------------------------------------------
const SCREENS = { loading: 'scr-loading', title: 'scr-title', paused: 'scr-pause', level: 'scr-level', over: 'scr-over' };

function setState(next) {
  state = next;
  for (const [name, id] of Object.entries(SCREENS)) $(id).classList.toggle('hidden', name !== next);
  $('btn-pause').classList.toggle('hidden', next !== 'playing');
  $('hud').classList.toggle('hidden', next === 'loading' || next === 'title');
  if (next === 'playing') {
    input.reset();
    cg.gameplayStart(); // start, resume, retry, next level
  } else {
    cg.gameplayStop(); // menus, pause, level end, game over
  }
}

function startPlaying(level) {
  game.startLevel(level);
  cg.setContext({ level });
  updateHud();
  setState('playing');
}

function updateHud() {
  const h = game.hud;
  $('hud-level').textContent = `Level ${h.level}`;
  $('hud-coins').textContent = `Coins ${h.collected}/${h.target}   Bank ${progress.bank}`;
  $('hud-hearts').textContent = '♥'.repeat(Math.max(0, h.hp)) + '♡'.repeat(Math.max(0, h.maxHp - h.hp));
}

const completion = () => ((progress.best - 1) / LEVELS_FOR_100) * 100;

function levelComplete({ level, coins, flawless }) {
  audio.play('win');
  lastEarned = coins;
  const newRecord = level + 1 > progress.best;
  progress.bank += coins;
  progress.level = level + 1;
  progress.best = Math.max(progress.best, level + 1);
  cg.save('progress', progress);
  cg.reportProgress(completion());
  if (newRecord && level % 5 === 0) cg.happytime(); // rare milestones only
  $('level-title').textContent = `Level ${level} cleared!`;
  $('level-earned').textContent = `+${coins} coins${flawless ? ' (flawless!)' : ''}. Bank: ${progress.bank}`;
  $('double-msg').textContent = '';
  const dbl = $('btn-double');
  dbl.disabled = false;
  dbl.classList.toggle('hidden', !cg.adsAvailable); // offered after a win, never after every death
  setState('level');
}

// Ad hooks: onPause only once an ad really starts (cg.js has muted audio);
// onResume always runs afterwards. Stopping the render loop frees the GPU
// for the ad on low-end devices.
const adHooks = {
  onPause: () => {
    world.renderer.setAnimationLoop(null);
    $('ui').classList.add('ad-hidden');
  },
  onResume: () => {
    $('ui').classList.remove('ad-hidden');
    startLoop();
  },
};

function setBusy(v) {
  busy = v;
  for (const b of document.querySelectorAll('.screen button')) b.disabled = v;
}

async function breakThenPlay(level) {
  if (busy) return;
  setBusy(true);
  await cg.midgameAd(adHooks); // any outcome means "carry on"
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
  audio.play('win');
  $('level-earned').textContent = `+${earned * 2} coins (doubled!). Bank: ${progress.bank}`;
  $('double-msg').textContent = 'Thanks for watching!';
  updateHud();
}

const pause = () => state === 'playing' && setState('paused');
const resume = () => state === 'paused' && setState('playing');

function applyMute() {
  const sdkMuted = cg.isMuted();
  audio.setMuted(sdkMuted || prefs.muted);
  const btn = $('btn-sound');
  btn.classList.toggle('off', sdkMuted || prefs.muted);
  btn.title = cg.settings.muteAudio ? 'Muted by site settings' : prefs.muted ? 'Sound off' : 'Sound on';
}

// ---- main loop -------------------------------------------------------------
let last = 0;
function frame(t) {
  const dt = last ? Math.min((t - last) / 1000, 0.25) : 0; // seconds; clamp after tab switches
  last = t;
  if (state === 'playing') {
    if (input.wasPressed('Escape', 'KeyP')) pause();
    else {
      game.update(dt, input);
      world.sampleFrame(dt);
    }
  } else if (state === 'paused' && input.wasPressed('Escape', 'KeyP', 'Space', 'Enter')) resume();
  else if (state === 'title' && input.wasPressed('Space', 'Enter')) startPlaying(progress.level);
  input.endFrame();
  world.renderer.render(world.scene, world.camera);
}
function startLoop() {
  last = 0;
  world.renderer.setAnimationLoop(frame); // rAF under the hood: pauses in background tabs
}

// ---- boot ------------------------------------------------------------------
async function boot() {
  await cg.init({ gameId: GAME_ID }); // never throws; falls back when the SDK is unavailable
  cg.loadingStart();

  const lowEnd = cg.isMobile || (navigator.hardwareConcurrency || 4) <= 4 || (navigator.deviceMemory || 8) <= 4;
  world = createWorld($('stage'), { lowEnd });
  input = createInput(world.renderer.domElement, world.camera);
  audio = createAudio(world.camera);

  // All loads go through one LoadingManager for the progress bar. Paths are
  // relative to index.html: public/assets/x -> assets/x.
  const manager = new THREE.LoadingManager();
  manager.onProgress = (_url, done, total) => ($('load-bar').style.width = `${(done / total) * 100}%`);
  const [gltf, groundTex] = await Promise.all([
    new GLTFLoader(manager).loadAsync('assets/models/robot.glb'),
    new THREE.TextureLoader(manager).loadAsync('assets/textures/ground.png'),
    audio.load(manager, { coin: 'assets/audio/coin.wav', hit: 'assets/audio/hit.wav', win: 'assets/audio/win.wav' }),
  ]);
  world.setGroundTexture(groundTex, world.renderer.capabilities.getMaxAnisotropy());

  game = createGame(world.scene, gltf.scene, {
    onCoin: () => (audio.play('coin'), updateHud()),
    onHit: () => (audio.play('hit'), updateHud()),
    onLevelComplete: levelComplete,
    onDeath: () => {
      audio.play('hit');
      setState('over');
    },
  });

  progress = { ...progress, ...cg.load('progress', {}) };
  prefs = { ...prefs, ...cg.load('prefs', {}) };
  cg.onMuteChange(applyMute);
  cg.suspendAudioWhenHidden(() => audio.context); // no sound from a background tab
  cg.reportProgress(completion());
  game.startLevel(progress.level); // shows the level behind the title screen
  updateHud();

  $('controls-hint').textContent = cg.isMobile
    ? 'Touch and hold to steer the robot. Grab coins, dodge the rest.'
    : 'WASD / arrow keys, or hold the mouse to steer. Esc pauses.';
  $('title-progress').textContent = progress.bank > 0 ? `Level ${progress.level}, bank ${progress.bank} coins` : '';
  $('btn-play').textContent = progress.level > 1 ? `Continue (level ${progress.level})` : 'Play';

  const click = (id, fn) =>
    $(id).addEventListener('click', (e) => {
      e.stopPropagation();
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

  cg.loadingStop();
  setState('title'); // one click on Play -> gameplay
  startLoop();

  if (cg.env !== 'crazygames') {
    $('env-badge').textContent = `SDK: ${cg.env}, device: ${cg.deviceType()}, save: ${cg.dataSource}, lowEnd: ${lowEnd}`;
    window.cgDebug = { cg, game, world, progress: () => progress, winLevel: () => game.debugWin() };
  }
  cg.hasAdblock().then((blocked) => blocked && console.info('Adblock detected; the game keeps working without ads.'));
}

boot().catch((e) => {
  console.error(e);
  cg.loadingStop();
  $('scr-loading').querySelector('.bar').outerHTML = '<p>Could not load the game. Please reload.</p>';
});
