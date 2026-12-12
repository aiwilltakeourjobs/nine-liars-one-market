// Per-game settings. `npm run new-game` rewrites GAME_ID.
export const GAME_ID = 'coin-dash-phaser'; // namespaces the localStorage fallback so games on one origin don't share saves
export const LEVELS_FOR_100 = 20; // level count we call "100% complete"
export const WIDTH = 1280; // logical 16:9 resolution; the Scale manager letterboxes it to any screen
export const HEIGHT = 720;
export const FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
