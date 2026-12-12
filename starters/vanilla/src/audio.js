// audio.js: tiny WebAudio sound-effect synth (no audio files to download).
//
// iOS Safari starts every AudioContext 'suspended' and only lets it run after
// resume() is called inside a user gesture (touchend / click). It can also
// re-suspend after interruptions (calls, ads, tab switches), so the unlock
// listeners stay attached for the whole session; they're cheap.

export function createAudio() {
  const AC = window.AudioContext || window.webkitAudioContext;
  let ctx = null;
  let master = null;
  let muted = false;

  function ensure() {
    if (!ctx && AC) {
      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = muted ? 0 : 1;
      master.connect(ctx.destination);
    }
    return ctx;
  }

  function unlock() {
    const c = ensure();
    if (!c || c.state === 'running') return;
    c.resume().catch(() => {});
    // Playing a 1-sample silent buffer inside the gesture is what older iOS needs.
    const src = c.createBufferSource();
    src.buffer = c.createBuffer(1, 1, 22050);
    src.connect(master);
    src.start(0);
  }

  for (const ev of ['touchend', 'click', 'keydown', 'pointerup']) {
    window.addEventListener(ev, unlock, { capture: true, passive: true });
  }

  function setMuted(m) {
    muted = m;
    if (master) master.gain.setTargetAtTime(m ? 0 : 1, ctx.currentTime, 0.015);
  }

  function tone({ f0, f1 = f0, dur = 0.12, type = 'square', vol = 0.15, delay = 0 }) {
    if (!ctx || muted || ctx.state !== 'running') return;
    const t = ctx.currentTime + delay;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t + dur);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(master);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  const sfx = {
    coin: () => (tone({ f0: 880, f1: 1320, dur: 0.08 }), tone({ f0: 1320, f1: 1760, dur: 0.1, delay: 0.06 })),
    hit: () => tone({ f0: 220, f1: 60, dur: 0.25, type: 'sawtooth', vol: 0.2 }),
    level: () => [523, 659, 784, 1047].forEach((f, i) => tone({ f0: f, dur: 0.14, type: 'triangle', vol: 0.2, delay: i * 0.09 })),
    lose: () => [392, 330, 262].forEach((f, i) => tone({ f0: f, f1: f * 0.9, dur: 0.2, type: 'triangle', vol: 0.2, delay: i * 0.14 })),
    click: () => tone({ f0: 660, dur: 0.05, type: 'triangle', vol: 0.12 }),
    reward: () => [784, 988, 1175, 1568].forEach((f, i) => tone({ f0: f, dur: 0.12, type: 'square', vol: 0.12, delay: i * 0.07 })),
  };

  return {
    unlock,
    setMuted,
    sfx,
    /** The AudioContext once created (first gesture), else null. */
    get context() {
      return ctx;
    },
  };
}
