// input.js: keyboard + mouse + touch, unified.
//
// Pointer Events cover mouse, pen and touch with one code path. We still
// preventDefault touch events on the canvas so the page never scrolls or
// zooms under the player's thumb, and block keys that would scroll the
// CrazyGames page around the game iframe.

const SCROLL_KEYS = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'PageUp', 'PageDown']);

export function createInput(canvas, toWorld) {
  const down = new Set();
  const pressed = new Set(); // keys that went down since the last frame
  const pointer = { active: false, x: 0, y: 0 };

  window.addEventListener('keydown', (e) => {
    if (SCROLL_KEYS.has(e.code)) e.preventDefault();
    if (!down.has(e.code)) pressed.add(e.code);
    down.add(e.code);
  });
  window.addEventListener('keyup', (e) => down.delete(e.code));
  window.addEventListener('blur', () => {
    down.clear();
    pointer.active = false;
  });

  const setPos = (e) => {
    const p = toWorld(e.clientX, e.clientY);
    pointer.x = p.x;
    pointer.y = p.y;
  };
  canvas.addEventListener('pointerdown', (e) => {
    pointer.active = true;
    setPos(e);
    try {
      canvas.setPointerCapture(e.pointerId); // keep steering if the finger slides off the canvas
    } catch {}
    e.preventDefault();
  });
  canvas.addEventListener('pointermove', (e) => pointer.active && setPos(e));
  const end = () => (pointer.active = false);
  canvas.addEventListener('pointerup', end);
  canvas.addEventListener('pointercancel', end);
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  for (const ev of ['touchstart', 'touchmove', 'touchend']) {
    canvas.addEventListener(ev, (e) => e.preventDefault(), { passive: false });
  }

  return {
    pointer,
    /** Keyboard direction, -1..1 per axis (WASD / arrows). */
    axis() {
      const x = (down.has('KeyD') || down.has('ArrowRight') ? 1 : 0) - (down.has('KeyA') || down.has('ArrowLeft') ? 1 : 0);
      const y = (down.has('KeyS') || down.has('ArrowDown') ? 1 : 0) - (down.has('KeyW') || down.has('ArrowUp') ? 1 : 0);
      return { x, y };
    },
    /** True once per key press. Call endFrame() after reading. */
    wasPressed: (...codes) => codes.some((c) => pressed.has(c)),
    endFrame: () => pressed.clear(),
    reset() {
      down.clear();
      pressed.clear();
      pointer.active = false;
    },
  };
}
