// Mute = CrazyGames muteAudio setting OR an ad playing (both from cg) OR the
// player's own toggle. The site setting always wins: the toggle can't unmute it.
import cg from '@cg';

let game = null;
let prefs = { muted: false };

// Setting game.sound.mute works, but don't read it back to check the state: in
// Chrome the getter can report stale values (it reads the gain node's .value).
// Use isMuted() below instead.
function apply() {
  if (game) game.sound.mute = isMuted();
}

export function initSound(g) {
  game = g;
  prefs = { ...prefs, ...cg.load('prefs', {}) };
  cg.onMuteChange(apply);
  // Phaser unlocks WebAudio on the first gesture. iOS can suspend the context
  // again later (calls, app switch), so resume it on every touchend / click.
  const resume = () => {
    const ctx = game.sound.context;
    if (ctx && ctx.state !== 'running') ctx.resume().catch(() => {});
  };
  for (const ev of ['touchend', 'click', 'keydown']) window.addEventListener(ev, resume, { passive: true });
  // Phaser suspends audio on window blur only; also suspend it while the tab is
  // hidden. (Phaser resumes the context itself when the tab is visible again,
  // even while muted; game.sound.mute above keeps it silent then.)
  cg.suspendAudioWhenHidden(() => game.sound.context);
}

export const isMuted = () => cg.isMuted() || prefs.muted;
export const isSiteMuted = () => !!cg.settings.muteAudio;

export function toggleSound() {
  prefs.muted = !prefs.muted;
  cg.save('prefs', prefs);
  apply();
}
