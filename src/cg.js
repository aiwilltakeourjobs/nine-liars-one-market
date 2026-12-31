// cg.js: a small, dependency-free wrapper around the CrazyGames HTML5 SDK v3.
//
// Goals:
//   * Never crash the game. Every SDK call is guarded; when the SDK is missing,
//     blocked, offline or 'disabled' (any non-CrazyGames domain) everything
//     degrades to no-ops and localStorage, so the same build also runs on
//     GitHub Pages, itch-style hosts, or file servers.
//   * Encode the CrazyGames rules in one place: gameplay events are
//     de-duplicated, ads mute + pause only on adStarted and always resume
//     (also when an ad starts after we gave up waiting for it), rewarded ads
//     only pay out on adFinished and never on an error, the SDK mute setting
//     wins, and audio can be suspended while the tab is hidden.
//
// SDK facts this file relies on (docs.crazygames.com/sdk, read 2026-12-12):
//   * await window.CrazyGames.SDK.init(); SDK.environment is 'uninitialized'
//     before init resolves, then 'local' (localhost/127.0.0.1 or ?useLocalSdk=true),
//     'crazygames', or 'disabled' (other domains; init waits ~7 s, then calls throw).
//   * SDK.ad.requestAd('midgame' | 'rewarded', { adStarted, adFinished, adError })
//     is callback based. adError(error) gets { code, message } with code one of
//     adsDisabled | unfilled | adblock | adCooldown | other. If adError is
//     omitted the SDK calls adFinished instead, so we always pass it.
//   * await SDK.ad.hasAdblock() -> boolean.
//   * SDK.game.gameplayStart/Stop, loadingStart/Stop, happytime(),
//     (gameplayStart/Stop/happytime are each throttled to 1 call/s by the SDK,
//     see flushGameplay below)
//     reportGameCompletedPercentage(0..100), setGameContext/clearGameContext.
//   * SDK.game.settings = { muteAudio, disableChat };
//     SDK.game.addSettingsChangeListener(fn) / removeSettingsChangeListener(fn).
//   * SDK.data has the localStorage API (getItem/setItem/removeItem/clear),
//     string values, 1 MB cap; throws { code: 'dataModuleDisabled' } if the
//     Progress Save option wasn't selected at submission.
//   * SDK.user.systemInfo = { countryCode, locale, device: { type: 'desktop' |
//     'tablet' | 'mobile' }, os: { name, version }, browser: { name, version },
//     applicationType: 'web' | 'pwa' | 'google_play_store' | 'apple_store' }.

export const SDK_URL = 'https://sdk.crazygames.com/crazygames-sdk-v3.js';

// True only in `npm run build:web` (GitHub Pages): the SDK code is left out of that build.
const WEB = typeof __WEB__ !== 'undefined' && __WEB__;

const ACTIVE_ENVS = new Set(['local', 'crazygames']);

const s = {
  env: 'uninitialized', // SDK env, or 'none' when the SDK never came up
  sdk: null, // window.CrazyGames.SDK when the env is active, else null
  gameId: 'game',
  debug: false,
  initPromise: null,
  gameplay: false,
  loading: false,
  settings: { muteAudio: false, disableChat: false },
  adMuted: false,
  adsOpen: 0, // ad requests not finished yet, plus late ads still playing
  adsPlaying: 0, // ads between adStarted and their end (normally 0 or 1)
  lastAdAt: -Infinity,
  midgameCooldownMs: 3 * 60 * 1000,
  adStartTimeoutMs: 20000,
  dataSource: 'memory', // 'sdk' | 'localStorage' | 'memory'
  memory: new Map(),
  muteListeners: new Set(),
  systemInfo: null,
};

const log = (...a) => s.debug && console.log('[cg]', ...a);
const warn = (...a) => console.warn('[cg]', ...a);

function errObj(e) {
  if (e && typeof e === 'object' && 'code' in e) return e;
  return { code: 'other', message: String((e && e.message) || e) };
}

// Run fn(sdk) only when the SDK is active; swallow and log any error.
function call(label, fn, fallback) {
  if (!s.sdk) return fallback;
  try {
    const r = fn(s.sdk);
    if (r && typeof r.catch === 'function') r.catch((e) => warn(label, 'failed', e));
    return r;
  } catch (e) {
    warn(label, 'failed', e);
    return fallback;
  }
}

function safe(fn, ...args) {
  try {
    fn && fn(...args);
  } catch (e) {
    console.error('[cg] callback threw', e);
  }
}

function loadScript(src, timeoutMs) {
  return new Promise((resolve) => {
    const el = document.createElement('script');
    const t = setTimeout(() => resolve(false), timeoutMs);
    el.src = src;
    el.onload = () => (clearTimeout(t), resolve(true));
    el.onerror = () => (clearTimeout(t), resolve(false));
    document.head.appendChild(el);
  });
}

function withTimeout(promise, ms) {
  let t;
  return Promise.race([
    promise.then((v) => ({ ok: true, v }), (e) => ({ ok: false, e })),
    new Promise((r) => (t = setTimeout(() => r({ ok: false, e: 'timeout' }), ms))),
  ]).finally(() => clearTimeout(t));
}

function hasLocalStorage() {
  try {
    const k = '__cg_test__';
    localStorage.setItem(k, k);
    localStorage.removeItem(k);
    return true;
  } catch {
    return false;
  }
}

/**
 * Initialise the SDK. Safe to call more than once (returns the same promise).
 * Never rejects. Resolves to the environment string.
 *
 * @param {object}   [o]
 * @param {string}   [o.gameId]     prefix for the localStorage fallback (keep games on one origin apart)
 * @param {number}   [o.timeoutMs]  give up on SDK.init after this long (disabled env resolves after ~7 s)
 * @param {string[]} [o.skipHosts]  hostname suffixes where we don't even try (no 7 s wait)
 * @param {boolean}  [o.debug]      console logging; defaults to on outside CrazyGames
 * @param {number}   [o.midgameCooldownMs]  client-side gap between ads (CrazyGames: 3 min)
 * @param {number}   [o.adTimeoutMs]  give up on an ad request with no adStarted after this long (default 20 s)
 */
export function init(o = {}) {
  if (s.initPromise) return s.initPromise;
  s.gameId = o.gameId || s.gameId;
  if (o.midgameCooldownMs != null) s.midgameCooldownMs = o.midgameCooldownMs;
  if (o.adTimeoutMs != null) s.adStartTimeoutMs = o.adTimeoutMs;
  const timeoutMs = o.timeoutMs ?? 10000;
  const skipHosts = o.skipHosts ?? ['github.io'];
  const params = new URLSearchParams(location.search);
  s.debug = o.debug ?? !WEB;

  s.initPromise = (async () => {
    const host = location.hostname;
    const skip =
      params.has('nosdk') || location.protocol === 'file:' || skipHosts.some((h) => host === h || host.endsWith('.' + h));

    if (!WEB && !skip) {
      if (!window.CrazyGames?.SDK) await loadScript(SDK_URL, 5000); // not in <head>? load it now
      const sdk = window.CrazyGames?.SDK;
      if (sdk) {
        const r = await withTimeout(Promise.resolve().then(() => sdk.init()), timeoutMs);
        if (r.ok) {
          s.env = sdk.environment;
          if (ACTIVE_ENVS.has(s.env)) s.sdk = sdk;
        } else {
          warn('SDK.init did not finish:', r.e, '- continuing without the SDK');
          s.env = 'none';
        }
      } else {
        warn('SDK script unavailable (offline or blocked) - continuing without the SDK');
        s.env = 'none';
      }
    } else {
      s.env = 'none';
    }
    if (o.debug == null) s.debug = !WEB && s.env !== 'crazygames';

    // Settings (mute) ------------------------------------------------------
    if (s.sdk) {
      const cur = call('settings', (sdk) => sdk.game.settings, null);
      if (cur) s.settings = { ...s.settings, ...cur };
      call('addSettingsChangeListener', (sdk) =>
        sdk.game.addSettingsChangeListener((next) => {
          const before = isMuted();
          s.settings = { ...s.settings, ...next };
          log('settings changed', next);
          if (before !== isMuted()) emitMute();
        }),
      );
      s.systemInfo = call('systemInfo', (sdk) => sdk.user.systemInfo, null);
    } else {
      // Same query params the local SDK honours, so you can test offline too.
      s.settings.muteAudio = params.get('muteAudio') === 'true';
      s.settings.disableChat = params.get('disableChat') === 'true';
    }

    // Storage ---------------------------------------------------------------
    s.dataSource = s.sdk && s.sdk.data ? 'sdk' : hasLocalStorage() ? 'localStorage' : 'memory';

    log(`env=${s.env} data=${s.dataSource} device=${deviceType()} muted=${isMuted()}`);
    return s.env;
  })();
  return s.initPromise;
}

// ---------------------------------------------------------------------------
// Gameplay / loading events (de-duplicated so callers can be sloppy)
//
// The SDK silently DROPS a gameplayStart() or gameplayStop() made less than
// 1000 ms after the previous call of the same method (it only logs
// "call throttled"). Not in the docs; found in the SDK source. So a quick
// pause -> resume -> pause would lose the second stop and CrazyGames would
// think the game is running. We track the state the game is in and send it to
// the SDK as soon as the throttle allows, collapsing rapid toggles.

const GAMEPLAY_THROTTLE_MS = 1100; // SDK limit is 1000 ms per method; keep a margin
s.sentGameplay = false;
s.lastSent = { start: -Infinity, stop: -Infinity };
s.flushTimer = 0;

function flushGameplay() {
  clearTimeout(s.flushTimer);
  s.flushTimer = 0;
  if (s.sentGameplay === s.gameplay) return;
  const key = s.gameplay ? 'start' : 'stop';
  const wait = s.lastSent[key] + GAMEPLAY_THROTTLE_MS - performance.now();
  if (wait > 0) {
    s.flushTimer = setTimeout(flushGameplay, wait);
    return;
  }
  s.lastSent[key] = performance.now();
  s.sentGameplay = s.gameplay;
  if (s.gameplay) call('gameplayStart', (sdk) => sdk.game.gameplayStart());
  else call('gameplayStop', (sdk) => sdk.game.gameplayStop());
}

/** Call on every transition INTO playable state: start, resume, revive, next level. */
export function gameplayStart() {
  if (s.gameplay) return;
  s.gameplay = true;
  log('gameplayStart');
  flushGameplay();
}

/** Call on every break: menu, pause, level end, game over. Not on focus loss. */
export function gameplayStop() {
  if (!s.gameplay) return;
  s.gameplay = false;
  log('gameplayStop');
  flushGameplay();
}

export function loadingStart() {
  if (s.loading) return;
  s.loading = true;
  log('loadingStart');
  call('loadingStart', (sdk) => sdk.game.loadingStart());
}

export function loadingStop() {
  if (!s.loading) return;
  s.loading = false;
  log('loadingStop');
  call('loadingStop', (sdk) => sdk.game.loadingStop());
}

/** Site celebration. Use sparingly (boss beaten, record broken), not every level.
 *  The SDK drops calls made within 1 s of the previous one. */
export function happytime() {
  log('happytime');
  call('happytime', (sdk) => sdk.game.happytime());
}

/** 0..100; report 100 only at a real completion point. */
export function reportProgress(percent) {
  const p = Math.max(0, Math.min(100, Math.round(percent)));
  call('reportGameCompletedPercentage', (sdk) => sdk.game.reportGameCompletedPercentage?.(p));
}

/** Attach in-game state to player feedback reports, e.g. { level: 12 }. */
export function setContext(obj) {
  call('setGameContext', (sdk) => sdk.game.setGameContext?.(obj));
}
export function clearContext() {
  call('clearGameContext', (sdk) => sdk.game.clearGameContext?.());
}

// ---------------------------------------------------------------------------
// Audio mute: effective mute = SDK muteAudio setting OR an ad is playing.

export function isMuted() {
  return !!s.settings.muteAudio || s.adMuted;
}

function emitMute() {
  const m = isMuted();
  for (const fn of s.muteListeners) safe(fn, m);
}

function setAdMuted(v) {
  if (s.adMuted === v) return;
  const before = isMuted();
  s.adMuted = v;
  if (before !== isMuted()) emitMute();
}

// Muted while any ad is playing; counted so two overlapping ads can't unmute early.
function adPlayStart() {
  s.adsPlaying++;
  setAdMuted(true);
}
function adPlayEnd() {
  s.adsPlaying = Math.max(0, s.adsPlaying - 1);
  if (s.adsPlaying === 0) setAdMuted(false);
}

/**
 * Subscribe to the effective mute state. Called immediately with the current
 * value, then on every change. Returns an unsubscribe function.
 * Your own in-game sound toggle should be OR-ed with this, never override it.
 */
export function onMuteChange(fn) {
  s.muteListeners.add(fn);
  safe(fn, isMuted());
  return () => s.muteListeners.delete(fn);
}

// ---------------------------------------------------------------------------
// Video ads

/**
 * Low level: request an ad. Resolves (never rejects) to
 *   { status: 'finished' | 'error' | 'unavailable' | 'cooldown' | 'busy', error? }
 * hooks.onPause() runs only when the ad actually starts (adStarted); audio is
 * muted at the same moment. hooks.onResume() runs once after each onPause
 * (and once when no ad started at all), so the game always continues.
 *
 * Late ads: if no adStarted arrives within the timeout (20 s, init's
 * adTimeoutMs), the request resolves as { status: 'error', error.code:
 * 'timeout' } and onResume runs. If the SDK then starts the ad anyway, cg.js
 * mutes, stops gameplay, calls onPause again, and on the ad's end restores
 * gameplay, unmutes and calls onResume again. The promise has already
 * resolved, so a late rewarded ad that finishes pays out through
 * hooks.onLateReward() instead (called at most once; never on error). Games
 * that don't pass onLateReward give nothing for a late ad.
 *
 * @param {'midgame'|'rewarded'} type
 * @param {{ onPause?: Function, onResume?: Function, onLateReward?: Function }} [hooks]
 */
export function showAd(type, hooks = {}) {
  const { onPause, onResume, onLateReward } = hooks;
  const done = (status, error) => {
    safe(onResume);
    return Promise.resolve({ status, error });
  };
  if (!s.sdk) return done('unavailable');
  if (s.adsOpen > 0) return done('busy');
  if (type === 'midgame' && performance.now() - s.lastAdAt < s.midgameCooldownMs) {
    log('midgame skipped (client-side cooldown)');
    return done('cooldown');
  }
  s.adsOpen++;

  return new Promise((resolve) => {
    let started = false;
    let settled = false;
    let timer = 0;
    let late = null; // { gameplay } while an ad that started after the timeout plays
    let lateOver = false;

    const finish = (status, error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      s.adsOpen--;
      if (started) {
        s.lastAdAt = performance.now(); // rewarded ads count toward the midgame gap too
        adPlayEnd();
      }
      log(`${type} ad ->`, status, error || '');
      safe(onResume);
      resolve({ status, error });
    };

    // The request timed out (game already resumed), then the ad started anyway.
    const lateStart = () => {
      if (late || lateOver) return;
      warn(`${type} ad started after the ${s.adStartTimeoutMs} ms timeout: pausing the game again`);
      late = { gameplay: s.gameplay };
      s.adsOpen++;
      adPlayStart();
      gameplayStop();
      safe(onPause);
    };
    const lateEnd = (status, error) => {
      if (!late) return log(`late ${type} ${status} ignored (no late adStarted)`);
      const wasPlaying = late.gameplay;
      late = null;
      lateOver = true;
      s.adsOpen--;
      s.lastAdAt = performance.now();
      adPlayEnd();
      log(`late ${type} ad ->`, status, error || '');
      if (status === 'finished' && type === 'rewarded') safe(onLateReward);
      if (wasPlaying) gameplayStart();
      safe(onResume);
    };

    const callbacks = {
      adStarted: () => {
        if (settled) return started ? undefined : lateStart(); // a repeat adStarted after a normal end is ignored
        if (started) return;
        started = true;
        clearTimeout(timer);
        adPlayStart();
        safe(onPause);
      },
      adFinished: () => (settled ? lateEnd('finished') : finish('finished')),
      adError: (e) => (settled ? lateEnd('error', errObj(e)) : finish('error', errObj(e))),
    };

    // Guard against a request that never calls back at all.
    timer = setTimeout(
      () => finish('error', { code: 'timeout', message: 'no ad callback' }),
      s.adStartTimeoutMs,
    );

    try {
      const r = s.sdk.ad.requestAd(type, callbacks);
      if (r && typeof r.catch === 'function') r.catch((e) => callbacks.adError(e));
    } catch (e) {
      callbacks.adError(e);
    }
  });
}

/** Midgame ad at a natural break. Resolves to the status string. */
export async function midgameAd(hooks) {
  return (await showAd('midgame', hooks)).status;
}

/** Rewarded ad. Resolves true only if the ad finished; grant the reward only then.
 *  Pass hooks.onLateReward to also pay out an ad that finishes after the timeout. */
export async function rewardedAd(hooks) {
  return (await showAd('rewarded', hooks)).status === 'finished';
}

export async function hasAdblock() {
  if (!s.sdk) return false;
  try {
    return !!(await s.sdk.ad.hasAdblock());
  } catch (e) {
    warn('hasAdblock failed', e);
    return false;
  }
}

// ---------------------------------------------------------------------------
// Hidden-tab audio. Engines don't all stop sound when the tab is hidden
// (Phaser only suspends on window blur, which an iframe or a phone going to
// the background doesn't always send). This suspends the game's AudioContext
// on visibilitychange -> hidden, and resumes it when the tab is visible again
// AND cg isn't muted (site setting or an ad); if muted at that point it
// resumes on the unmute instead. It only resumes a context it suspended
// itself, so it never starts audio the browser hasn't unlocked yet.
// Keep muting through a gain node as well (onMuteChange): engines may resume
// the context on their own (Phaser does, 100 ms after the tab is visible, as
// an iOS fix), and the gain is what keeps it silent then.

/**
 * @param {AudioContext | (() => AudioContext | null | undefined)} getContext
 *   the context, or a getter for engines that create it late
 *   (Phaser: () => game.sound.context; three.js: () => listener?.context)
 * @returns {() => void} stop watching
 */
export function suspendAudioWhenHidden(getContext) {
  const get = typeof getContext === 'function' ? getContext : () => getContext;
  let held = null; // context we suspended and still owe a resume
  const ctx = () => {
    try {
      return get() || null;
    } catch {
      return null;
    }
  };
  const run = (c, op) => {
    try {
      Promise.resolve(c[op]()).catch((e) => warn(`AudioContext.${op} failed`, e));
    } catch (e) {
      warn(`AudioContext.${op} failed`, e);
    }
  };
  const update = () => {
    if (document.visibilityState === 'hidden') {
      const c = ctx();
      if (!held && c && c.state === 'running') {
        held = c;
        log('tab hidden: audio suspended');
        run(c, 'suspend');
      }
    } else if (held && !isMuted()) {
      const c = held;
      held = null;
      if (c.state !== 'closed') {
        log('tab visible: audio resumed');
        run(c, 'resume');
      }
    }
  };
  document.addEventListener('visibilitychange', update);
  const offMute = onMuteChange(update);
  return () => {
    document.removeEventListener('visibilitychange', update);
    offMute();
  };
}

// ---------------------------------------------------------------------------
// Save data: SDK.data on CrazyGames (required, syncs across devices),
// localStorage elsewhere. Values are JSON-encoded.

let warnedDataDisabled = false;

function lsKey(key) {
  return `${s.gameId}:${key}`;
}

function rawStore() {
  if (s.dataSource === 'sdk') return s.sdk.data;
  if (s.dataSource === 'localStorage') {
    return {
      getItem: (k) => localStorage.getItem(lsKey(k)),
      setItem: (k, v) => localStorage.setItem(lsKey(k), v),
      removeItem: (k) => localStorage.removeItem(lsKey(k)),
    };
  }
  return {
    getItem: (k) => (s.memory.has(k) ? s.memory.get(k) : null),
    setItem: (k, v) => s.memory.set(k, v),
    removeItem: (k) => s.memory.delete(k),
  };
}

function storeOp(op, ...args) {
  try {
    return rawStore()[op](...args);
  } catch (e) {
    if (s.dataSource === 'sdk' && e?.code === 'dataModuleDisabled') {
      if (!warnedDataDisabled) {
        console.error(
          '[cg] SDK.data is disabled for this game. Select "Yes, using the Data Module" (Progress Save) ' +
            'in the CrazyGames submission form. Falling back to localStorage for now.',
        );
        warnedDataDisabled = true;
      }
      s.dataSource = hasLocalStorage() ? 'localStorage' : 'memory';
      return storeOp(op, ...args);
    }
    warn(`storage ${op} failed`, e);
    return op === 'getItem' ? null : undefined;
  }
}

/** Load a JSON value; returns `fallback` if missing or unreadable. */
export function load(key, fallback = null) {
  const raw = storeOp('getItem', key);
  if (raw == null) return fallback;
  try {
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

/** Save a JSON-serialisable value. The SDK debounces writes (~1 s). */
export function save(key, value) {
  storeOp('setItem', key, JSON.stringify(value));
}

export function remove(key) {
  storeOp('removeItem', key);
}

// ---------------------------------------------------------------------------
// Device info: use the SDK's systemInfo (CrazyGames asks you not to sniff touch
// events). The fallback guess is only used off-platform.

export function deviceType() {
  const t = s.systemInfo?.device?.type;
  if (t) return t;
  const coarse = window.matchMedia?.('(pointer: coarse)').matches;
  if (!coarse) return 'desktop';
  return Math.min(screen.width, screen.height) >= 600 ? 'tablet' : 'mobile';
}

// ---------------------------------------------------------------------------

export const cg = {
  init,
  gameplayStart,
  gameplayStop,
  loadingStart,
  loadingStop,
  happytime,
  reportProgress,
  setContext,
  clearContext,
  isMuted,
  onMuteChange,
  showAd,
  midgameAd,
  rewardedAd,
  hasAdblock,
  suspendAudioWhenHidden,
  load,
  save,
  remove,
  deviceType,
  /** SDK environment: 'uninitialized' | 'local' | 'crazygames' | 'disabled' | 'none' */
  get env() {
    return s.env;
  },
  /** The GitHub Pages version: there are no ads, so nothing may ask for one. */
  get web() {
    return WEB;
  },
  /** True when SDK calls actually reach CrazyGames (local demo or live). */
  get sdkActive() {
    return !!s.sdk;
  },
  /** Ads can be requested (they may still fail: Basic Launch, adblock, unfilled...). */
  get adsAvailable() {
    return !!s.sdk;
  },
  get isMobile() {
    return deviceType() !== 'desktop';
  },
  get systemInfo() {
    return s.systemInfo;
  },
  get settings() {
    return { ...s.settings };
  },
  get dataSource() {
    return s.dataSource;
  },
  get inGameplay() {
    return s.gameplay;
  },
  /** Raw SDK object for anything not wrapped here (null when inactive). */
  get sdk() {
    return s.sdk;
  },
};

export default cg;
