// input.js: keyboard + mouse + touch. Pointer positions are projected onto the
// ground plane, so "hold to steer" works the same with a mouse or a finger.

import * as THREE from 'three';

const SCROLL_KEYS = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'PageUp', 'PageDown']);

export function createInput(canvas, camera) {
  const down = new Set();
  const pressed = new Set();
  const pointer = { active: false, ndc: new THREE.Vector2(), world: new THREE.Vector3() };
  const ray = new THREE.Raycaster();
  const groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);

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
    const r = canvas.getBoundingClientRect();
    pointer.ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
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
  for (const ev of ['touchstart', 'touchmove', 'touchend']) canvas.addEventListener(ev, (e) => e.preventDefault(), { passive: false });

  return {
    /** Ground point under the pointer while held, else null. */
    target() {
      if (!pointer.active) return null;
      ray.setFromCamera(pointer.ndc, camera);
      return ray.ray.intersectPlane(groundPlane, pointer.world);
    },
    /** Keyboard direction on the XZ plane (up = -Z, away from the camera). */
    axis() {
      const x = (down.has('KeyD') || down.has('ArrowRight') ? 1 : 0) - (down.has('KeyA') || down.has('ArrowLeft') ? 1 : 0);
      const z = (down.has('KeyS') || down.has('ArrowDown') ? 1 : 0) - (down.has('KeyW') || down.has('ArrowUp') ? 1 : 0);
      return { x, z };
    },
    wasPressed: (...codes) => codes.some((c) => pressed.has(c)),
    endFrame: () => pressed.clear(),
    reset() {
      down.clear();
      pressed.clear();
      pointer.active = false;
    },
  };
}
