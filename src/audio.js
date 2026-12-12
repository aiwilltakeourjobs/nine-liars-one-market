// audio.js: all music and sound made in code with WebAudio. No files.
//
// Three beds crossfade by mood: 'pleasant' (plucked pentatonic), 'tense'
// (low drum pulse, drone, minor riff) and 'night' (crickets, soft pad).
// Sound effects share ONE channel: a new effect cuts the one playing, or is
// dropped if it is less important and the current one started < 150 ms ago.
// Music ducks while an effect plays. Nothing ever stacks.
//
// iOS starts contexts suspended; the unlock listeners resume it inside a gesture.

export function createAudio() {
  const AC = window.AudioContext || window.webkitAudioContext;
  let ctx = null;
  let master = null;
  let musicBus = null;
  let sfxBus = null;
  const beds = {};
  let muted = true; // until main.js says otherwise
  let wantBed = null;
  let started = false;
  let timer = 0;
  let nextBeat = 0;
  let beat = 0;
  let current = null; // { stop(), prio, at }

  function ensure() {
    if (ctx || !AC) return ctx;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = muted ? 0 : 0.8;
    master.connect(ctx.destination);
    musicBus = ctx.createGain();
    musicBus.gain.value = 0.55;
    musicBus.connect(master);
    sfxBus = ctx.createGain();
    sfxBus.gain.value = 0.7;
    sfxBus.connect(master);
    for (const name of ['pleasant', 'tense', 'night']) {
      const g = ctx.createGain();
      g.gain.value = 0;
      g.connect(musicBus);
      beds[name] = g;
    }
    return ctx;
  }

  function unlock() {
    const c = ensure();
    if (!c) return;
    if (c.state !== 'running' && !muted) c.resume().catch(() => {});
    if (!started && !muted) start();
  }
  for (const ev of ['touchend', 'click', 'keydown', 'pointerup']) {
    window.addEventListener(ev, unlock, { capture: true, passive: true });
  }

  // ---- music scheduler ------------------------------------------------------

  const PENTA = [0, 2, 4, 7, 9, 12, 14, 16];
  const MINOR = [0, 3, 5, 7, 10, 12];
  const hz = (semi, base = 220) => base * Math.pow(2, semi / 12);

  function pluck(bus, t, f, dur = 0.5, vol = 0.18, type = 'triangle') {
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 2200;
    o.type = type;
    o.frequency.value = f;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(lp).connect(g).connect(bus);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  function drum(bus, t, f0 = 90, vol = 0.35) {
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(38, t + 0.25);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.35);
    o.connect(g).connect(bus);
    o.start(t);
    o.stop(t + 0.4);
  }

  function noiseBuf() {
    const b = ctx.createBuffer(1, ctx.sampleRate * 0.5, ctx.sampleRate);
    const d = b.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    return b;
  }
  let noise = null;

  function chirp(bus, t) {
    // a cricket: a few fast high blips
    for (let i = 0; i < 3; i++) pluck(bus, t + i * 0.045, 4400 + Math.random() * 200, 0.03, 0.025, 'sine');
  }

  let drone = null;
  function ensureDrone() {
    if (drone) return;
    const g = ctx.createGain();
    g.gain.value = 0.06;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 380;
    const o1 = ctx.createOscillator();
    const o2 = ctx.createOscillator();
    o1.type = o2.type = 'sawtooth';
    o1.frequency.value = 55;
    o2.frequency.value = 55.6;
    o1.connect(lp);
    o2.connect(lp);
    lp.connect(g).connect(beds.tense);
    o1.start();
    o2.start();
    const pad = ctx.createOscillator();
    const pg = ctx.createGain();
    pad.type = 'sine';
    pad.frequency.value = 196;
    pg.gain.value = 0.025;
    pad.connect(pg).connect(beds.night);
    pad.start();
    drone = { o1, o2, pad };
  }

  function schedule() {
    if (!ctx || ctx.state !== 'running') return;
    const spb = 60 / 96 / 2; // eighth notes
    while (nextBeat < ctx.currentTime + 0.25) {
      const t = nextBeat;
      const b = beat % 32;
      // pleasant: a lilting pentatonic line + soft bass
      if (b % 2 === 0 || Math.random() < 0.25) {
        const n = PENTA[(b * 3 + Math.floor(b / 8) * 2) % PENTA.length];
        pluck(beds.pleasant, t, hz(n, 330), 0.45, 0.12);
      }
      if (b % 8 === 0) pluck(beds.pleasant, t, hz([0, 5, 7, 3][Math.floor(b / 8) % 4], 110), 0.9, 0.12, 'sine');
      // tense: a pulse and a falling minor riff
      if (b % 4 === 0) drum(beds.tense, t, b % 16 === 0 ? 110 : 80, b % 16 === 0 ? 0.32 : 0.2);
      if (b % 4 === 2 && b % 16 >= 8) pluck(beds.tense, t, hz(MINOR[(32 - b) % MINOR.length], 147), 0.35, 0.09, 'square');
      // night: crickets now and then
      if (Math.random() < 0.18) chirp(beds.night, t + Math.random() * 0.1);
      nextBeat += spb;
      beat++;
    }
  }

  function start() {
    if (started || !ensure()) return;
    started = true;
    noise = noiseBuf();
    ensureDrone();
    nextBeat = ctx.currentTime + 0.05;
    timer = setInterval(schedule, 60);
    if (wantBed) setBed(wantBed);
  }

  function setBed(name) {
    wantBed = name;
    if (!ctx) return;
    const now = ctx.currentTime;
    for (const [k, g] of Object.entries(beds)) {
      g.gain.cancelScheduledValues(now);
      g.gain.setValueAtTime(g.gain.value, now);
      g.gain.linearRampToValueAtTime(k === name ? 1 : 0, now + 2);
    }
  }

  // ---- sound effects (one channel) ------------------------------------------

  const PRIO = { tap: 0, coin: 1, thump: 1, birds: 1, register: 2, caught: 3, shorted: 3, sad: 3, fanfare: 4, lose: 4 };

  function sfx(name) {
    if (muted || !ctx || ctx.state !== 'running') return;
    const now = ctx.currentTime;
    const prio = PRIO[name] ?? 1;
    if (current && now - current.at < 0.15 && prio < current.prio) return;
    if (current) current.stop();
    const g = ctx.createGain();
    g.gain.value = 1;
    g.connect(sfxBus);
    const nodes = [];
    const tone = (f, t, dur, vol = 0.25, type = 'triangle') => {
      const o = ctx.createOscillator();
      const e = ctx.createGain();
      o.type = type;
      o.frequency.setValueAtTime(f, now + t);
      e.gain.setValueAtTime(0.0001, now + t);
      e.gain.exponentialRampToValueAtTime(vol, now + t + 0.01);
      e.gain.exponentialRampToValueAtTime(0.0001, now + t + dur);
      o.connect(e).connect(g);
      o.start(now + t);
      o.stop(now + t + dur + 0.05);
      nodes.push(o);
      return o;
    };
    const thud = (t, vol = 0.5) => {
      const s = ctx.createBufferSource();
      s.buffer = noise;
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 300;
      const e = ctx.createGain();
      e.gain.setValueAtTime(vol, now + t);
      e.gain.exponentialRampToValueAtTime(0.0001, now + t + 0.2);
      s.connect(lp).connect(e).connect(g);
      s.start(now + t);
      s.stop(now + t + 0.25);
      nodes.push(s);
    };
    let len = 0.3;
    switch (name) {
      case 'tap':
        tone(880, 0, 0.05, 0.08, 'sine');
        len = 0.06;
        break;
      case 'coin':
        tone(1568, 0, 0.12, 0.15, 'square');
        tone(2093, 0.06, 0.2, 0.12, 'square');
        len = 0.28;
        break;
      case 'thump':
        thud(0, 0.6);
        len = 0.22;
        break;
      case 'birds':
        for (let i = 0; i < 4; i++) {
          const o = tone(2600, i * 0.13, 0.1, 0.07, 'sine');
          o.frequency.exponentialRampToValueAtTime(3400, now + i * 0.13 + 0.08);
        }
        len = 0.6;
        break;
      case 'register':
        tone(2637, 0, 0.5, 0.15, 'sine');
        tone(3520, 0, 0.5, 0.08, 'sine');
        thud(0.02, 0.2);
        len = 0.5;
        break;
      case 'caught':
      case 'shorted':
        tone(233, 0, 0.35, 0.22, 'sawtooth');
        tone(247, 0, 0.35, 0.22, 'sawtooth');
        tone(185, 0.18, 0.4, 0.2, 'sawtooth');
        len = 0.6;
        break;
      case 'sad':
        [392, 349, 311, 262].forEach((f, i) => tone(f, i * 0.22, 0.3, 0.15));
        len = 1.0;
        break;
      case 'fanfare':
        [523, 659, 784, 1047].forEach((f, i) => tone(f, i * 0.13, i === 3 ? 0.7 : 0.18, 0.18, 'square'));
        len = 1.1;
        break;
      case 'second':
        [392, 523, 659, 784].forEach((f, i) => tone(f, i * 0.14, i === 3 ? 0.55 : 0.16, 0.16, 'triangle'));
        len = 1.0;
        break;
      case 'lose':
        [330, 294, 262, 196].forEach((f, i) => tone(f, i * 0.3, 0.4, 0.16));
        len = 1.4;
        break;
    }
    // duck the music under the effect
    musicBus.gain.cancelScheduledValues(now);
    musicBus.gain.setValueAtTime(musicBus.gain.value, now);
    musicBus.gain.linearRampToValueAtTime(0.22, now + 0.04);
    musicBus.gain.linearRampToValueAtTime(0.55, now + len + 0.25);
    const me = {
      prio,
      at: now,
      stop() {
        for (const n of nodes) {
          try {
            n.stop();
          } catch {
            /* already stopped */
          }
        }
        g.disconnect();
      },
    };
    current = me;
    setTimeout(() => {
      if (current === me) current = null;
    }, len * 1000 + 50);
  }

  return {
    setMuted(m) {
      muted = m;
      if (ensure()) {
        master.gain.cancelScheduledValues(ctx.currentTime);
        master.gain.setValueAtTime(m ? 0 : 0.8, ctx.currentTime);
        if (m && ctx.state === 'running') ctx.suspend().catch(() => {});
        if (!m) {
          ctx.resume().catch(() => {}); // works inside a gesture; unlock() retries otherwise
          if (!started) start();
        }
      }
    },
    setBed,
    sfx,
    get context() {
      return ctx;
    },
    stopAll() {
      clearInterval(timer);
    },
  };
}
