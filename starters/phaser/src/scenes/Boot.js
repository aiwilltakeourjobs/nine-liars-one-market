import Phaser from 'phaser';

// Boot: the place for anything the Preload screen itself needs (a logo, a
// font). The demo has none, so it goes straight on.
export class BootScene extends Phaser.Scene {
  constructor() {
    super('Boot');
  }

  create() {
    document.getElementById('boot-msg')?.remove();
    this.scene.start('Preload');
  }
}
