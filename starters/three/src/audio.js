// audio.js: sound effects through three.js's AudioListener.
//
// Files are fetched during loading as raw bytes; the AudioContext is only
// created and the sounds decoded on the first user gesture. That avoids the
// browser's autoplay warning and is what iOS needs: it only lets an
// AudioContext run after resume() inside a touchend/click. iOS can suspend
// it again later, so the gesture listeners stay on.

import * as THREE from 'three';

export function createAudio(camera) {
  let listener = null;
  let muted = false;
  const raw = {};
  const buffers = {};
  const pools = {};

  async function load(manager, files) {
    const loader = new THREE.FileLoader(manager).setResponseType('arraybuffer');
    await Promise.all(Object.entries(files).map(async ([k, url]) => (raw[k] = await loader.loadAsync(url))));
  }

  function unlock() {
    if (!listener) {
      listener = new THREE.AudioListener();
      camera.add(listener);
      listener.setMasterVolume(muted ? 0 : 1);
      for (const [k, bytes] of Object.entries(raw)) {
        listener.context.decodeAudioData(bytes.slice(0)).then((b) => (buffers[k] = b), (e) => console.warn('decode', k, e));
      }
    }
    if (listener.context.state !== 'running') listener.context.resume().catch(() => {});
  }
  for (const ev of ['touchend', 'click', 'keydown', 'pointerup']) {
    window.addEventListener(ev, unlock, { capture: true, passive: true });
  }

  function play(name, volume = 0.6) {
    if (!listener || muted || !buffers[name] || listener.context.state !== 'running') return;
    const pool = (pools[name] ??= { i: 0, list: Array.from({ length: 3 }, () => new THREE.Audio(listener)) });
    const a = pool.list[pool.i++ % pool.list.length];
    if (a.isPlaying) a.stop();
    a.setBuffer(buffers[name]).setVolume(volume).play();
  }

  function setMuted(m) {
    muted = m;
    listener?.setMasterVolume(m ? 0 : 1);
  }

  return {
    load,
    play,
    setMuted,
    unlock,
    /** The AudioContext once the first gesture created it, else null. */
    get context() {
      return listener ? listener.context : null;
    },
  };
}
