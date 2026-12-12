import Phaser from 'phaser';
import cg from '@cg';
import { LEVELS_FOR_100 } from '../config.js';
import { getProgress, saveProgress } from '../progress.js';
import { button, soundToggle, text } from '../ui.js';

const PLAYER_R = 18;
const PLAYER_SPEED = 380; // px per second
const COIN_R = 14;
const MAX_HP = 3;

// Game: the only scene where the player is in control, so it is the only one
// that calls cg.gameplayStart(). Movement is px/s * dt and smoothing uses
// exp(-k*dt): identical at 30, 60, 144 or 165 Hz.
export class GameScene extends Phaser.Scene {
  constructor() {
    super('Game');
  }

  init(data) {
    this.level = data.level ?? getProgress().level;
  }

  create() {
    const { width: W, height: H } = this.scale;
    this.W = W;
    this.H = H;
    this.collected = 0;
    this.spawned = 0;
    this.target = 6 + 2 * Math.min(this.level, 15);
    this.hp = MAX_HP;
    this.invuln = 1;
    this.over = false;
    this.clock = 0;

    // Background grid
    const g = this.add.graphics();
    g.lineStyle(1, 0x7896ff, 0.07);
    for (let x = 0; x <= W; x += 40) g.lineBetween(x, 0, x, H);
    for (let y = 0; y <= H; y += 40) g.lineBetween(0, y, W, y);

    this.player = this.add.image(W / 2, H / 2, 'sprites', 'player');
    this.player.vx = 0;
    this.player.vy = 0;

    this.enemies = [];
    const count = Math.min(1 + Math.floor(this.level * 0.8), 10);
    const speed = Math.min(150 + this.level * 14, 380);
    for (let i = 0; i < count; i++) {
      const p = this.spawnPoint(280);
      const chaser = this.level >= 3 && i % 3 === 2;
      const e = this.add.image(p.x, p.y, 'sprites', chaser ? 'chaser' : 'enemy');
      const a = Math.random() * Math.PI * 2;
      Object.assign(e, { vx: Math.cos(a) * speed, vy: Math.sin(a) * speed, r: chaser ? 16 : 20, chaser, speed });
      this.enemies.push(e);
    }

    this.coins = [];
    for (let i = 0; i < 3; i++) this.spawnCoin();

    // HUD
    this.levelText = text(this, 24, 28, `Level ${this.level}`, 30, '#ffffff', { fontStyle: 'bold' }).setOrigin(0, 0.5);
    this.coinText = text(this, 24, 64, '', 22, '#ffd23f').setOrigin(0, 0.5);
    this.hearts = [0, 1, 2].map((i) => this.add.image(40 + i * 34, 100, 'sprites', 'heart'));
    this.updateHud();
    button(this, W - 116, 44, 'II', () => this.pauseGame(), { width: 56, height: 56, color: 0x334155, size: 26 });
    soundToggle(this);

    // Input: arrows + WASD (Phaser captures arrows/space so the page doesn't scroll).
    this.cursors = this.input.keyboard.createCursorKeys();
    this.wasd = this.input.keyboard.addKeys('W,A,S,D');
    this.input.keyboard.on('keydown-ESC', () => this.pauseGame());
    this.input.keyboard.on('keydown-P', () => this.pauseGame());

    // CrazyGames gameplay events
    this.events.on('pause', () => cg.gameplayStop());
    this.events.on('resume', () => cg.gameplayStart());
    this.events.once('shutdown', () => {
      this.events.off('pause');
      this.events.off('resume');
      cg.gameplayStop();
    });
    cg.setContext({ level: this.level });
    cg.gameplayStart();

    if (cg.env !== 'crazygames') window.cgDebug = { ...window.cgDebug, winLevel: () => {
      this.collected = this.target;
      this.finish(true);
    } };
  }

  pauseGame() {
    if (this.over || !this.scene.isActive()) return;
    this.scene.launch('Pause');
    this.scene.pause();
  }

  spawnPoint(minDist) {
    for (let i = 0; i < 50; i++) {
      const p = { x: Phaser.Math.Between(60, this.W - 60), y: Phaser.Math.Between(120, this.H - 60) };
      if (!this.player || Phaser.Math.Distance.Between(p.x, p.y, this.player.x, this.player.y) > minDist) return p;
    }
    return { x: this.W - 80, y: this.H - 80 };
  }

  spawnCoin() {
    this.spawned++;
    const p = this.spawnPoint(120);
    this.coins.push(this.add.sprite(p.x, p.y, 'coin').play({ key: 'coin-spin', startFrame: Phaser.Math.Between(0, 7) }));
  }

  updateHud() {
    this.coinText.setText(`Coins ${this.collected}/${this.target}   Bank ${getProgress().bank}`);
    this.hearts.forEach((h, i) => h.setAlpha(i < this.hp ? 1 : 0.2));
  }

  update(_time, delta) {
    // Split long frames into small steps so collisions stay reliable after a hitch.
    let left = Math.min(delta, 250) / 1000;
    while (left > 0 && !this.over) {
      const h = Math.min(left, 1 / 120);
      this.step(h);
      left -= h;
    }
  }

  step(dt) {
    const { W, H, player } = this;
    this.clock += dt;

    let dx = 0;
    let dy = 0;
    const ptr = this.input.activePointer;
    if (ptr.isDown) {
      dx = ptr.worldX - player.x;
      dy = ptr.worldY - player.y;
      const d = Math.hypot(dx, dy);
      const k = d > 4 ? Math.min(1, d / 80) / d : 0;
      dx *= k;
      dy *= k;
    } else {
      const c = this.cursors;
      const w = this.wasd;
      dx = (c.right.isDown || w.D.isDown ? 1 : 0) - (c.left.isDown || w.A.isDown ? 1 : 0);
      dy = (c.down.isDown || w.S.isDown ? 1 : 0) - (c.up.isDown || w.W.isDown ? 1 : 0);
      const d = Math.hypot(dx, dy) || 1;
      dx /= d;
      dy /= d;
    }
    const blend = 1 - Math.exp(-12 * dt);
    player.vx += (dx * PLAYER_SPEED - player.vx) * blend;
    player.vy += (dy * PLAYER_SPEED - player.vy) * blend;
    player.x = Phaser.Math.Clamp(player.x + player.vx * dt, PLAYER_R, W - PLAYER_R);
    player.y = Phaser.Math.Clamp(player.y + player.vy * dt, PLAYER_R, H - PLAYER_R);
    player.setVisible(this.invuln <= 0 || Math.floor(this.clock * 12) % 2 === 0);

    for (const e of this.enemies) {
      if (e.chaser) {
        const d = Math.hypot(player.x - e.x, player.y - e.y) || 1;
        const turn = 1 - Math.exp(-1.5 * dt);
        e.vx += (((player.x - e.x) / d) * e.speed * 0.7 - e.vx) * turn;
        e.vy += (((player.y - e.y) / d) * e.speed * 0.7 - e.vy) * turn;
        e.rotation = Math.atan2(e.vy, e.vx);
      } else {
        e.rotation += dt * 3;
      }
      e.x += e.vx * dt;
      e.y += e.vy * dt;
      if (e.x < e.r) (e.x = e.r), (e.vx = Math.abs(e.vx));
      if (e.x > W - e.r) (e.x = W - e.r), (e.vx = -Math.abs(e.vx));
      if (e.y < e.r) (e.y = e.r), (e.vy = Math.abs(e.vy));
      if (e.y > H - e.r) (e.y = H - e.r), (e.vy = -Math.abs(e.vy));
      if (this.invuln <= 0 && Phaser.Math.Distance.Between(e.x, e.y, player.x, player.y) < e.r + PLAYER_R - 4) {
        this.hp--;
        this.invuln = 1.2;
        this.sound.play('hit');
        this.cameras.main.shake(200, 0.008);
        this.updateHud();
        if (this.hp <= 0) return this.finish(false);
      }
    }
    this.invuln = Math.max(0, this.invuln - dt);

    for (let i = this.coins.length - 1; i >= 0; i--) {
      const c = this.coins[i];
      if (Phaser.Math.Distance.Between(c.x, c.y, player.x, player.y) < COIN_R + PLAYER_R) {
        this.coins.splice(i, 1);
        this.popText(c.x, c.y);
        c.destroy();
        this.collected++;
        this.sound.play('coin', { volume: 0.6 });
        if (this.spawned < this.target) this.spawnCoin();
        this.updateHud();
        if (this.collected >= this.target) return this.finish(true);
      }
    }
  }

  popText(x, y) {
    const t = text(this, x, y, '+1', 24, '#ffd23f', { fontStyle: 'bold' });
    this.tweens.add({ targets: t, y: y - 50, alpha: 0, duration: 600, onComplete: () => t.destroy() });
  }

  finish(won) {
    if (this.over) return;
    this.over = true;
    cg.gameplayStop(); // the round is over the moment the player loses control
    const p = getProgress();
    const result = { won, level: this.level, coins: this.collected, flawless: this.hp === MAX_HP };
    if (won) {
      this.sound.play('win');
      const newRecord = this.level + 1 > p.best;
      p.bank += this.collected;
      p.level = this.level + 1;
      p.best = Math.max(p.best, this.level + 1);
      saveProgress();
      cg.reportProgress(((p.best - 1) / LEVELS_FOR_100) * 100);
      if (newRecord && this.level % 5 === 0) cg.happytime(); // rare milestones only
    }
    this.time.delayedCall(won ? 400 : 700, () => this.scene.start('GameOver', result));
  }
}
