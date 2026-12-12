// Small UI helpers built from plain Phaser objects.
import { FONT } from './config.js';
import { isMuted, isSiteMuted, toggleSound } from './sound.js';

export function text(scene, x, y, str, size = 28, color = '#ffffff', style = {}) {
  return scene.add.text(x, y, str, { fontFamily: FONT, fontSize: `${size}px`, color, align: 'center', ...style }).setOrigin(0.5);
}

/** A rectangle button. Returns a Container with setEnabled(bool) and setLabel(str). */
export function button(scene, x, y, label, onClick, { width = 340, height = 76, color = 0x23c483, size = 30 } = {}) {
  const bg = scene.add.rectangle(0, 0, width, height, color).setStrokeStyle(4, 0x000000, 0.25);
  const t = text(scene, 0, 0, label, size, '#ffffff', { fontStyle: 'bold' });
  const c = scene.add.container(x, y, [bg, t]);
  let enabled = true;
  bg.setInteractive({ useHandCursor: true });
  bg.on('pointerover', () => enabled && c.setScale(1.04));
  bg.on('pointerout', () => c.setScale(1));
  bg.on('pointerup', () => enabled && onClick());
  c.setEnabled = (v) => {
    enabled = v;
    c.setAlpha(v ? 1 : 0.5);
    return c;
  };
  c.setLabel = (s) => (t.setText(s), c);
  return c;
}

/** Top-right sound toggle. Shows as off when muted by the player or the site. */
export function soundToggle(scene, x = scene.scale.width - 48, y = 44) {
  const b = button(scene, x, y, '♪', () => {
    toggleSound();
    refresh();
  }, { width: 56, height: 56, color: 0x334155, size: 28 });
  const refresh = () => b.setEnabled(!isSiteMuted()).setAlpha(isMuted() ? 0.45 : 1);
  refresh();
  scene.time.addEvent({ delay: 250, loop: true, callback: refresh }); // reflect site-setting changes
  return b;
}
