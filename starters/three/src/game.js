// game.js: the 3D demo, "Robot Run". Replace with your own game.
//
// Knows nothing about CrazyGames: it simulates the round and reports events
// (coin, hit, level clear, death). main.js owns states and SDK calls.
// Speeds are units per second times dt; smoothing uses exp(-k*dt), so it plays
// the same at 30, 60, 144 or 165 Hz.

import * as THREE from 'three';
import { ARENA } from './config.js';

const PLAYER_R = 0.6;
const PLAYER_SCALE = 1.5; // the glTF robot is ~1.7 units tall; scale it to read well from the camera
const PLAYER_SPEED = 6; // units/s
const COIN_R = 0.5;
const MAX_HP = 3;

const rand = (a, b) => a + Math.random() * (b - a);
const d2 = (a, b) => (a.x - b.x) ** 2 + (a.z - b.z) ** 2;

export function createGame(scene, robotTemplate, events) {
  const root = new THREE.Group();
  scene.add(root);

  // Shared geometry/materials: create once, reuse for every round.
  const coinGeo = new THREE.CylinderGeometry(COIN_R, COIN_R, 0.12, 16).rotateX(Math.PI / 2);
  const coinMat = new THREE.MeshLambertMaterial({ color: 0xffd23f, emissive: 0x7a5200 }); // no env map needed
  const bouncerGeo = new THREE.IcosahedronGeometry(0.5, 0);
  const bouncerMat = new THREE.MeshLambertMaterial({ color: 0xff5470, flatShading: true });
  const chaserGeo = new THREE.ConeGeometry(0.4, 1, 5).rotateX(Math.PI / 2); // points along +Z
  const chaserMat = new THREE.MeshLambertMaterial({ color: 0xc86bff, flatShading: true });

  const player = robotTemplate.clone();
  player.scale.setScalar(PLAYER_SCALE);
  player.traverse((o) => o.isMesh && (o.castShadow = true));
  root.add(player);

  let level = 1;
  let vel = new THREE.Vector3();
  let heading = 0;
  let enemies = [];
  let coins = [];
  let target = 0;
  let spawned = 0;
  let collected = 0;
  let hp = MAX_HP;
  let invuln = 0;
  let time = 0;
  let over = true;

  function clearRound() {
    for (const o of [...enemies, ...coins]) root.remove(o.mesh);
    enemies = [];
    coins = [];
  }

  function spawnAway(minDist) {
    for (let i = 0; i < 50; i++) {
      const p = { x: rand(-ARENA.halfW + 1, ARENA.halfW - 1), z: rand(-ARENA.halfD + 1, ARENA.halfD - 1) };
      if (d2(p, player.position) > minDist * minDist) return p;
    }
    return { x: ARENA.halfW - 1, z: ARENA.halfD - 1 };
  }

  function spawnCoin() {
    spawned++;
    const p = spawnAway(3);
    const mesh = new THREE.Mesh(coinGeo, coinMat);
    mesh.position.set(p.x, 0.7, p.z);
    root.add(mesh);
    coins.push({ mesh, x: p.x, z: p.z, t: Math.random() * 6 });
  }

  function startLevel(n) {
    clearRound();
    level = n;
    player.position.set(0, 0, 0);
    vel.set(0, 0, 0);
    heading = 0;
    player.visible = true;
    target = 5 + 2 * Math.min(n, 15);
    spawned = collected = 0;
    hp = MAX_HP;
    invuln = 1;
    over = false;
    const count = Math.min(1 + Math.floor(n * 0.8), 10);
    const speed = Math.min(3 + n * 0.3, 7.5);
    for (let i = 0; i < count; i++) {
      const p = spawnAway(6);
      const chaser = n >= 3 && i % 3 === 2;
      const mesh = new THREE.Mesh(chaser ? chaserGeo : bouncerGeo, chaser ? chaserMat : bouncerMat);
      mesh.castShadow = true;
      mesh.position.set(p.x, 0.5, p.z);
      root.add(mesh);
      const a = rand(0, Math.PI * 2);
      enemies.push({ mesh, x: p.x, z: p.z, vx: Math.cos(a) * speed, vz: Math.sin(a) * speed, r: chaser ? 0.4 : 0.5, chaser, speed });
    }
    for (let i = 0; i < 3; i++) spawnCoin();
  }

  function step(dt, input) {
    time += dt;
    const p = player.position;

    // Steering: pointer target on the ground while held, else keyboard.
    let dx = 0;
    let dz = 0;
    const t = input.target();
    if (t) {
      dx = t.x - p.x;
      dz = t.z - p.z;
      const d = Math.hypot(dx, dz);
      const k = d > 0.1 ? Math.min(1, d / 1.2) / d : 0;
      dx *= k;
      dz *= k;
    } else {
      const a = input.axis();
      const d = Math.hypot(a.x, a.z) || 1;
      dx = a.x / d;
      dz = a.z / d;
    }
    const blend = 1 - Math.exp(-12 * dt);
    vel.x += (dx * PLAYER_SPEED - vel.x) * blend;
    vel.z += (dz * PLAYER_SPEED - vel.z) * blend;
    p.x = THREE.MathUtils.clamp(p.x + vel.x * dt, -ARENA.halfW + PLAYER_R, ARENA.halfW - PLAYER_R);
    p.z = THREE.MathUtils.clamp(p.z + vel.z * dt, -ARENA.halfD + PLAYER_R, ARENA.halfD - PLAYER_R);
    const speed = Math.hypot(vel.x, vel.z);
    if (speed > 0.3) {
      const want = Math.atan2(vel.x, vel.z);
      let diff = want - heading;
      diff = Math.atan2(Math.sin(diff), Math.cos(diff)); // shortest way round
      heading += diff * (1 - Math.exp(-14 * dt));
    }
    player.rotation.y = heading;
    p.y = speed > 0.3 ? Math.abs(Math.sin(time * 14)) * 0.08 : 0; // walk bob
    player.visible = invuln <= 0 || Math.floor(time * 12) % 2 === 0;

    for (const e of enemies) {
      if (e.chaser) {
        const d = Math.hypot(p.x - e.x, p.z - e.z) || 1;
        const turn = 1 - Math.exp(-1.5 * dt);
        e.vx += (((p.x - e.x) / d) * e.speed * 0.7 - e.vx) * turn;
        e.vz += (((p.z - e.z) / d) * e.speed * 0.7 - e.vz) * turn;
        e.mesh.rotation.y = Math.atan2(e.vx, e.vz);
      } else {
        e.mesh.rotation.x += e.vz * dt * 2;
        e.mesh.rotation.z -= e.vx * dt * 2;
      }
      e.x += e.vx * dt;
      e.z += e.vz * dt;
      if (e.x < -ARENA.halfW + e.r) (e.x = -ARENA.halfW + e.r), (e.vx = Math.abs(e.vx));
      if (e.x > ARENA.halfW - e.r) (e.x = ARENA.halfW - e.r), (e.vx = -Math.abs(e.vx));
      if (e.z < -ARENA.halfD + e.r) (e.z = -ARENA.halfD + e.r), (e.vz = Math.abs(e.vz));
      if (e.z > ARENA.halfD - e.r) (e.z = ARENA.halfD - e.r), (e.vz = -Math.abs(e.vz));
      e.mesh.position.set(e.x, 0.5, e.z);
      if (invuln <= 0 && d2(e, p) < (e.r + PLAYER_R - 0.1) ** 2) {
        hp--;
        invuln = 1.2;
        events.onHit?.(hp);
        if (hp <= 0) {
          over = true;
          player.visible = true;
          events.onDeath?.();
          return;
        }
      }
    }
    invuln = Math.max(0, invuln - dt);

    for (let i = coins.length - 1; i >= 0; i--) {
      const c = coins[i];
      c.t += dt;
      c.mesh.rotation.y = c.t * 3;
      c.mesh.position.y = 0.7 + Math.sin(c.t * 3) * 0.12;
      if (d2(c, p) < (COIN_R + PLAYER_R) ** 2) {
        root.remove(c.mesh);
        coins.splice(i, 1);
        collected++;
        events.onCoin?.(collected, target);
        if (spawned < target) spawnCoin();
        if (collected >= target) {
          over = true;
          player.visible = true;
          events.onLevelComplete?.({ level, coins: collected, flawless: hp === MAX_HP });
          return;
        }
      }
    }
  }

  /** Advance the simulation. Long frames are split so collisions stay reliable. */
  function update(dt, input) {
    let left = Math.min(dt, 0.25);
    while (left > 0 && !over) {
      const h = Math.min(left, 1 / 120);
      step(h, input);
      left -= h;
    }
  }

  /** Debug/testing helper: instantly clear the current level. */
  function debugWin() {
    if (over) return;
    over = true;
    collected = target;
    events.onLevelComplete?.({ level, coins: collected, flawless: hp === MAX_HP });
  }

  return {
    startLevel,
    update,
    debugWin,
    get hud() {
      return { level, collected, target, hp, maxHp: MAX_HP };
    },
    get player() {
      return player;
    },
  };
}
