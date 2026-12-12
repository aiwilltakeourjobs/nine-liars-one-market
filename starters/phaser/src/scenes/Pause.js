import Phaser from 'phaser';
import { button, text } from '../ui.js';

// Pause: launched on top of the paused Game scene. Game listens for its own
// 'pause'/'resume' events to call cg.gameplayStop/Start.
export class PauseScene extends Phaser.Scene {
  constructor() {
    super('Pause');
  }

  create() {
    const { width, height } = this.scale;
    this.add.rectangle(0, 0, width, height, 0x05070f, 0.72).setOrigin(0).setInteractive(); // swallow clicks
    text(this, width / 2, height / 2 - 70, 'Paused', 64, '#ffffff', { fontStyle: 'bold' });
    const resume = () => {
      this.scene.resume('Game');
      this.scene.stop();
    };
    button(this, width / 2, height / 2 + 30, 'Resume', resume);
    this.input.keyboard.once('keydown-ESC', resume);
    this.input.keyboard.once('keydown-P', resume);
  }
}
