// Per-game settings. `npm run new-game` rewrites GAME_ID.
export const GAME_ID = 'robot-run'; // namespaces the localStorage fallback so games on one origin don't share saves
export const LEVELS_FOR_100 = 20; // level count we call "100% complete"
export const ARENA = { halfW: 12, halfD: 7 }; // playfield on the XZ plane, roughly 16:9
