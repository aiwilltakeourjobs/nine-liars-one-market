import Phaser from 'phaser';
import cg from '@cg';
import { getProgress, saveProgress } from '../progress.js';
import { button, soundToggle, text } from '../ui.js';

// GameOver: the round's result, a natural break. "Next level" / "Try again"
// go through a midgame ad (cg.js applies the 3-minute cooldown). The rewarded
// "double coins" offer only appears after a win, never after every death.
export class GameOverScene extends Phaser.Scene {
  constructor() {
    super('GameOver');
  }

  init(result) {
    this.result = result; // don't use this.data: that's Phaser's DataManager
    this.buttons = [];
  }

  create() {
    cg.gameplayStop();
    cg.clearContext();
    const { width, height } = this.scale;
    const r = this.result;
    const p = getProgress();
    this.busy = false;

    this.add.rectangle(0, 0, width, height, 0x0d1326).setOrigin(0);
    text(this, width / 2, 170, r.won ? `Level ${r.level} cleared!` : 'Out of hearts', 64, r.won ? '#ffd23f' : '#ff5470', {
      fontStyle: 'bold',
    });
    this.info = text(
      this,
      width / 2,
      250,
      r.won ? `+${r.coins} coins${r.flawless ? ' (flawless!)' : ''}. Bank: ${p.bank}` : 'Coins from this attempt are lost. Your level is kept.',
      26,
    );
    this.msg = text(this, width / 2, 410, '', 20, '#c0c8d8');

    this.buttons = [];
    if (r.won && cg.adsAvailable) {
      this.doubleBtn = button(this, width / 2, 340, '▶ Watch an ad: double coins', () => this.doubleCoins(), {
        width: 480,
        color: 0x7b5cff,
        size: 26,
      });
      this.buttons.push(this.doubleBtn);
    }
    this.buttons.push(button(this, width / 2, 500, r.won ? 'Next level' : 'Try again', () => this.continue()));
    this.buttons.push(button(this, width / 2, 600, 'Menu', () => this.scene.start('Menu'), { width: 200, height: 60, color: 0x334155, size: 24 }));
    this.input.keyboard.once('keydown-ENTER', () => this.continue());
    soundToggle(this);
  }

  // Ad hooks: onPause runs only once an ad really starts (cg.js has already
  // muted audio); onResume always runs afterwards, whatever happened. They are
  // game-wide (not this scene's) because an ad that starts after cg.js's 20 s
  // timeout pauses whatever scene is running by then.
  adHooks(extra) {
    return {
      onPause: () => this.game.pause(),
      onResume: () => this.game.resume(),
      ...extra,
    };
  }

  setBusy(v) {
    this.busy = v;
    for (const b of this.buttons) b.setEnabled(!v);
  }

  async continue() {
    if (this.busy) return;
    this.setBusy(true);
    await cg.midgameAd(this.adHooks()); // any outcome means "carry on"
    this.scene.start('Game', { level: getProgress().level });
  }

  async doubleCoins() {
    if (this.busy) return;
    this.setBusy(true);
    const coins = this.result.coins;
    // An ad that starts late and is watched to the end still pays out.
    const rewarded = await cg.rewardedAd(this.adHooks({ onLateReward: () => this.grantDouble(coins) }));
    this.setBusy(false);
    this.doubleBtn.setVisible(false);
    this.buttons = this.buttons.filter((b) => b !== this.doubleBtn);
    if (rewarded) this.grantDouble(coins);
    else this.msg.setText('No ad available right now, so no bonus this time.');
  }

  // May run after the player has left this scene (late ad), so the bank update
  // can't depend on the scene's objects.
  grantDouble(coins) {
    const p = getProgress();
    p.bank += coins;
    saveProgress();
    this.game.sound.play('win');
    if (this.scene.isActive()) {
      this.info.setText(`+${coins * 2} coins (doubled!). Bank: ${p.bank}`);
      this.msg.setText('Thanks for watching!');
    }
  }
}
