import Phaser from 'phaser';
import cg from '@cg';
import { getProgress } from '../progress.js';
import { button, soundToggle, text } from '../ui.js';

// Menu: one click (or Enter/Space) to gameplay.
export class MenuScene extends Phaser.Scene {
  constructor() {
    super('Menu');
  }

  create() {
    cg.gameplayStop(); // menus are breaks
    const { width, height } = this.scale;
    const p = getProgress();

    // A few floating coins as decoration.
    for (let i = 0; i < 9; i++) {
      const c = this.add.sprite(120 + i * 130, 140 + (i % 3) * 200, 'coin').play('coin-spin').setScale(1.5).setAlpha(0.35);
      this.tweens.add({ targets: c, y: c.y + 24, duration: 1400 + i * 90, yoyo: true, repeat: -1, ease: 'Sine.inOut' });
    }

    text(this, width / 2, height / 2 - 140, 'Coin Dash', 96, '#ffd23f', { fontStyle: 'bold', stroke: '#b8860b', strokeThickness: 8 });
    text(
      this,
      width / 2,
      height / 2 - 40,
      cg.isMobile ? 'Touch and hold to steer. Grab coins, dodge the rest.' : 'WASD / arrows, or hold the mouse to steer. Esc pauses.',
      26,
    );

    const start = () => this.scene.start('Game', { level: getProgress().level });
    button(this, width / 2, height / 2 + 60, p.level > 1 ? `Continue (level ${p.level})` : 'Play', start, { width: 420 });
    if (p.bank > 0) text(this, width / 2, height / 2 + 140, `Bank: ${p.bank} coins`, 22, '#ffd23f');
    this.input.keyboard.once('keydown-ENTER', start);
    this.input.keyboard.once('keydown-SPACE', start);

    soundToggle(this);
    if (cg.env !== 'crazygames') {
      text(this, 10, height - 14, `SDK: ${cg.env}, device: ${cg.deviceType()}, save: ${cg.dataSource}`, 14, '#8899aa').setOrigin(0, 0.5);
    }
  }
}
