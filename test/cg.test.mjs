// Unit tests for src/cg.js against a fake CrazyGames SDK. Run: npm test
// Covers the ad flow (incl. ads that start after the timeout) and the
// hidden-tab audio helper. No browser needed.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';

// ---- minimal browser globals ------------------------------------------------
const doc = new EventTarget();
doc.visibilityState = 'visible';
doc.head = { appendChild() {} };
globalThis.document = doc;
globalThis.window = globalThis;
globalThis.location = new URL('http://127.0.0.1:8080/');

function setVisibility(v) {
  doc.visibilityState = v;
  doc.dispatchEvent(new Event('visibilitychange'));
}

// ---- fake SDK: requestAd keeps the callbacks so each test drives them ---------
const sdkCalls = [];
let ad = null; // callbacks of the latest requestAd
let settingsListener = null;
const data = new Map();
globalThis.CrazyGames = {
  SDK: {
    environment: 'uninitialized',
    async init() {
      this.environment = 'local';
    },
    ad: {
      requestAd(type, callbacks) {
        sdkCalls.push(`requestAd:${type}`);
        ad = callbacks;
      },
      async hasAdblock() {
        return false;
      },
    },
    game: {
      settings: { muteAudio: false, disableChat: false },
      addSettingsChangeListener: (fn) => (settingsListener = fn),
      gameplayStart: () => sdkCalls.push('gameplayStart'),
      gameplayStop: () => sdkCalls.push('gameplayStop'),
      loadingStart() {},
      loadingStop() {},
      happytime() {},
    },
    user: { systemInfo: { device: { type: 'desktop' } } },
    data: {
      getItem: (k) => (data.has(k) ? data.get(k) : null),
      setItem: (k, v) => data.set(k, v),
      removeItem: (k) => data.delete(k),
    },
  },
};

const { cg } = await import('../src/cg.js');
const TIMEOUT = 30;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

before(async () => {
  await cg.init({ gameId: 'test', debug: false, adTimeoutMs: TIMEOUT, midgameCooldownMs: 0 });
  assert.equal(cg.env, 'local');
});

// Records hook calls in order, plus the mute state seen at each call.
function recorder(extra = {}) {
  const log = [];
  const hooks = {
    onPause: () => log.push(`pause(muted=${cg.isMuted()})`),
    onResume: () => log.push(`resume(muted=${cg.isMuted()})`),
    ...extra,
  };
  return { log, hooks };
}

test('normal rewarded ad: pause on start, resume + reward on finish', async () => {
  const { log, hooks } = recorder();
  const p = cg.rewardedAd(hooks);
  ad.adStarted();
  assert.equal(cg.isMuted(), true);
  ad.adFinished();
  assert.equal(await p, true);
  assert.deepEqual(log, ['pause(muted=true)', 'resume(muted=false)']);
  assert.equal(cg.isMuted(), false);
});

test('rewarded ad error never rewards', async () => {
  const { log, hooks } = recorder({ onLateReward: () => log.push('LATE REWARD') });
  const p = cg.rewardedAd(hooks);
  ad.adStarted();
  ad.adError({ code: 'other', message: 'x' });
  assert.equal(await p, false);
  assert.deepEqual(log, ['pause(muted=true)', 'resume(muted=false)']);
});

test('no adStarted in time: resolves as timeout error and resumes once', async () => {
  const { log, hooks } = recorder();
  const r = await cg.showAd('midgame', hooks);
  assert.equal(r.status, 'error');
  assert.equal(r.error.code, 'timeout');
  assert.deepEqual(log, ['resume(muted=false)']);
  ad.adError({ code: 'unfilled' }); // late error without a start: nothing happens
  assert.deepEqual(log, ['resume(muted=false)']);
  assert.equal(cg.isMuted(), false);
});

test('late midgame start pauses the live game again, then resumes it', async () => {
  const { log, hooks } = recorder();
  const status = await cg.midgameAd(hooks); // times out
  assert.equal(status, 'error');
  cg.gameplayStart(); // game carried on: gameplay is live
  assert.equal(cg.inGameplay, true);

  ad.adStarted(); // the SDK shows the ad anyway
  assert.equal(cg.isMuted(), true);
  assert.equal(cg.inGameplay, false, 'gameplay stopped while the late ad plays');
  assert.deepEqual(log, ['resume(muted=false)', 'pause(muted=true)']);

  // Another ad can't be requested over it.
  const busy = recorder();
  assert.equal((await cg.showAd('midgame', busy.hooks)).status, 'busy');

  ad.adFinished();
  assert.equal(cg.isMuted(), false);
  assert.equal(cg.inGameplay, true, 'gameplay restored');
  assert.deepEqual(log, ['resume(muted=false)', 'pause(muted=true)', 'resume(muted=false)']);

  ad.adFinished(); // duplicate callbacks are ignored
  ad.adStarted();
  assert.equal(log.length, 3);
  cg.gameplayStop();
});

test('late rewarded finish pays out once through onLateReward', async () => {
  let rewards = 0;
  const { log, hooks } = recorder({ onLateReward: () => (rewards++, log.push('reward')) });
  assert.equal(await cg.rewardedAd(hooks), false); // timed out: no reward yet
  ad.adStarted();
  ad.adFinished();
  ad.adFinished();
  assert.equal(rewards, 1);
  assert.deepEqual(log, ['resume(muted=false)', 'pause(muted=true)', 'reward', 'resume(muted=false)']);
});

test('late rewarded error: game resumes, no reward', async () => {
  let rewards = 0;
  const { log, hooks } = recorder({ onLateReward: () => rewards++ });
  assert.equal(await cg.rewardedAd(hooks), false);
  ad.adStarted();
  ad.adError({ code: 'other' });
  assert.equal(rewards, 0);
  assert.deepEqual(log, ['resume(muted=false)', 'pause(muted=true)', 'resume(muted=false)']);
  assert.equal(cg.isMuted(), false);
});

test('late rewarded finish without onLateReward gives nothing and still resumes', async () => {
  const { log, hooks } = recorder();
  assert.equal(await cg.rewardedAd(hooks), false);
  ad.adStarted();
  ad.adFinished();
  assert.deepEqual(log, ['resume(muted=false)', 'pause(muted=true)', 'resume(muted=false)']);
});

test('gameplay stays stopped after a late ad if it was stopped before', async () => {
  const { hooks } = recorder();
  await cg.midgameAd(hooks);
  assert.equal(cg.inGameplay, false);
  ad.adStarted();
  ad.adFinished();
  assert.equal(cg.inGameplay, false);
});

// ---- hidden-tab audio ---------------------------------------------------------
function fakeCtx(state = 'running') {
  const ops = [];
  return {
    state,
    ops,
    async suspend() {
      ops.push('suspend');
      this.state = 'suspended';
    },
    async resume() {
      ops.push('resume');
      this.state = 'running';
    },
  };
}

test('audio suspends when hidden and resumes when visible', async () => {
  const c = fakeCtx();
  const stop = cg.suspendAudioWhenHidden(() => c);
  setVisibility('hidden');
  await wait(0);
  assert.equal(c.state, 'suspended');
  setVisibility('visible');
  await wait(0);
  assert.equal(c.state, 'running');
  assert.deepEqual(c.ops, ['suspend', 'resume']);
  stop();
  setVisibility('hidden');
  assert.deepEqual(c.ops, ['suspend', 'resume'], 'no events after stop()');
  setVisibility('visible');
});

test('audio stays suspended while muted, resumes on unmute', async () => {
  const c = fakeCtx();
  const stop = cg.suspendAudioWhenHidden(c); // plain context works too
  setVisibility('hidden');
  settingsListener({ muteAudio: true }); // site mutes while the tab is away
  setVisibility('visible');
  await wait(0);
  assert.equal(c.state, 'suspended', 'muted: not resumed');
  settingsListener({ muteAudio: false });
  await wait(0);
  assert.equal(c.state, 'running');
  assert.deepEqual(c.ops, ['suspend', 'resume']);
  stop();
});

test('audio: a late ad playing on return keeps it suspended until the ad ends', async () => {
  const c = fakeCtx();
  const stop = cg.suspendAudioWhenHidden(() => c);
  const { hooks } = recorder();
  await cg.midgameAd(hooks); // times out
  setVisibility('hidden');
  ad.adStarted(); // late ad
  setVisibility('visible');
  await wait(0);
  assert.equal(c.state, 'suspended');
  ad.adFinished();
  await wait(0);
  assert.equal(c.state, 'running');
  stop();
});

test('audio: never resumes a context it did not suspend', async () => {
  const locked = fakeCtx('suspended'); // e.g. not unlocked by a gesture yet
  const stop = cg.suspendAudioWhenHidden(() => locked);
  setVisibility('hidden');
  setVisibility('visible');
  await wait(0);
  assert.deepEqual(locked.ops, []);
  stop();

  const stop2 = cg.suspendAudioWhenHidden(() => null); // engine without WebAudio
  setVisibility('hidden');
  setVisibility('visible');
  stop2();
});
