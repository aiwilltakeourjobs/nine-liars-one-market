import Phaser from 'phaser';
import cg from '@cg';
import { text } from '../ui.js';

// Preload: loads every asset with a progress bar, wrapped in
// cg.loadingStart() / cg.loadingStop(). Paths are relative to index.html,
// so public/assets/... is loaded as assets/...
export class PreloadScene extends Phaser.Scene {
  constructor() {
    super('Preload');
  }

  preload() {
    cg.loadingStart();
    const { width, height } = this.scale;
    text(this, width / 2, height / 2 - 50, 'Loading…', 28);
    this.add.rectangle(width / 2, height / 2, 408, 28).setStrokeStyle(2, 0xffffff, 0.6);
    const bar = this.add.rectangle(width / 2 - 200, height / 2, 400, 20, 0xffd23f).setOrigin(0, 0.5);
    bar.scaleX = 0;
    this.load.on('progress', (v) => (bar.scaleX = v));
    this.load.on('loaderror', (file) => console.error('Failed to load', file.key, file.src));

    this.load.setPath('assets/');
    // Texture atlas (TexturePacker "JSON Hash", the format most packs and packers export).
    this.load.atlas('sprites', 'sprites/demo-atlas.png', 'sprites/demo-atlas.json');
    // Uniform spritesheet (a strip/grid of equal frames, common in Kenney/CraftPix packs).
    this.load.spritesheet('coin', 'sprites/coin-spin.png', { frameWidth: 32, frameHeight: 32 });
    // Sounds. Prefer .ogg/.mp3 for anything longer than a blip; list several formats if you have them.
    this.load.audio('coin', 'audio/coin.wav');
    this.load.audio('hit', 'audio/hit.wav');
    this.load.audio('win', 'audio/win.wav');
  }

  create() {
    this.anims.create({
      key: 'coin-spin',
      frames: this.anims.generateFrameNumbers('coin', { start: 0, end: 7 }),
      frameRate: 12,
      repeat: -1,
    });
    cg.loadingStop();
    this.scene.start('Menu');
  }
}
