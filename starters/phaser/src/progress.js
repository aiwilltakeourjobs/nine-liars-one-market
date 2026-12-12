// Save data, through cg.save/cg.load (SDK.data on CrazyGames, localStorage elsewhere).
import cg from '@cg';

const DEFAULTS = { level: 1, bank: 0, best: 1 };
let progress = null;

export function getProgress() {
  if (!progress) progress = { ...DEFAULTS, ...cg.load('progress', {}) };
  return progress;
}

export function saveProgress() {
  cg.save('progress', progress);
}
