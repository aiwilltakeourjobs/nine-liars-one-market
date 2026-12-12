// main.js: init the CrazyGames layer, then start Phaser.
//
// Scene flow: Boot -> Preload -> Menu -> Game (+ Pause overlay) -> GameOver -> Game ...
// CrazyGames hooks live where the state changes:
//   Preload   cg.loadingStart / loadingStop
//   Game      cg.gameplayStart on create + resume, gameplayStop on pause/finish/shutdown
//   Menu, GameOver   cg.gameplayStop; GameOver runs midgame + rewarded ads
//   sound.js  cg mute state -> game.sound.mute

import Phaser from 'phaser';
import cg from '@cg';
import { GAME_ID, WIDTH, HEIGHT } from './config.js';
import { initSound } from './sound.js';
import { BootScene } from './scenes/Boot.js';
import { PreloadScene } from './scenes/Preload.js';
import { MenuScene } from './scenes/Menu.js';
import { GameScene } from './scenes/Game.js';
import { PauseScene } from './scenes/Pause.js';
import { GameOverScene } from './scenes/GameOver.js';
import './style.css';

async function boot() {
  await cg.init({ gameId: GAME_ID }); // never throws; falls back when the SDK is unavailable

  const game = new Phaser.Game({
    type: Phaser.AUTO, // WebGL, Canvas fallback
    parent: 'game',
    backgroundColor: '#0d1326',
    banner: false,
    disableContextMenu: true,
    scale: {
      mode: Phaser.Scale.FIT, // letterboxed 16:9 at any window size
      autoCenter: Phaser.Scale.CENTER_BOTH,
      width: WIDTH,
      height: HEIGHT,
    },
    input: { activePointers: 2 },
    scene: [BootScene, PreloadScene, MenuScene, GameScene, PauseScene, GameOverScene],
  });
  initSound(game);

  if (cg.env !== 'crazygames') window.cgDebug = { cg, game };
  cg.hasAdblock().then((blocked) => blocked && console.info('Adblock detected; the game keeps working without ads.'));
}

boot();
