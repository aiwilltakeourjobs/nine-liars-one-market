// game.js: the demo game, "Coin Dash". Replace this file with your own game.
//
// It knows nothing about CrazyGames: it simulates and draws, and reports
// events (coin, hit, level clear, death) through callbacks. main.js owns the
// state machine and all SDK calls.
//
// All motion is in units per SECOND multiplied by dt, and smoothing uses
// exp(-k*dt), so the game plays the same at 30, 60, 144 or 165 Hz.

export const W = 1280;
export const H = 720;

const PLAYER_R = 18;
const PLAYER_SPEED = 380; // px/s
const COIN_R = 14;
const MAX_HP = 3;

const rand = (a, b) => a + Math.random() * (b - a);
const dist2 = (a, b) => (a.x - b.x) ** 2 + (a.y - b.y) ** 2;

export function createGame(events) {
  let level = 1;
  let player;
  let enemies = [];
  let coins = [];
  let particles = [];
  let target = 0;
  let spawned = 0;
  let collected = 0;
  let hp = MAX_HP;
  let invuln = 0;
  let shake = 0;
  let time = 0;
  let over = false;

  function spawnAway(minDist) {
    for (let i = 0; i < 50; i++) {
      const p = { x: rand(60, W - 60), y: rand(90, H - 60) };
      if (!player || dist2(p, player) > minDist * minDist) return p;
    }
    return { x: W - 80, y: H - 80 };
  }

  function spawnCoin() {
    spawned++;
    coins.push({ ...spawnAway(120), t: Math.random() * 6 });
  }

  function startLevel(n) {
    level = n;
    player = { x: W / 2, y: H / 2, vx: 0, vy: 0 };
    target = 6 + 2 * Math.min(n, 15);
    spawned = collected = 0;
    hp = MAX_HP;
    invuln = 1;
    over = false;
    coins = [];
    particles = [];
    enemies = [];
    const count = Math.min(1 + Math.floor(n * 0.8), 10);
    const speed = Math.min(150 + n * 14, 380);
    for (let i = 0; i < count; i++) {
      const p = spawnAway(280);
      const a = rand(0, Math.PI * 2);
      const chaser = n >= 3 && i % 3 === 2;
      enemies.push({ ...p, vx: Math.cos(a) * speed, vy: Math.sin(a) * speed, r: chaser ? 16 : 20, chaser, speed });
    }
    for (let i = 0; i < 3; i++) spawnCoin();
  }

  function burst(x, y, color, n = 14, sp = 260) {
    for (let i = 0; i < n; i++) {
      const a = rand(0, Math.PI * 2);
      const v = rand(sp * 0.3, sp);
      particles.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: rand(0.3, 0.7), max: 0.7, color });
    }
  }

  function step(dt, input) {
    time += dt;

    // Player: steer toward the pointer while held, else keyboard.
    let dx = 0;
    let dy = 0;
    if (input.pointer.active) {
      dx = input.pointer.x - player.x;
      dy = input.pointer.y - player.y;
      const d = Math.hypot(dx, dy);
      const k = d > 4 ? Math.min(1, d / 80) / d : 0;
      dx *= k;
      dy *= k;
    } else {
      const a = input.axis();
      const d = Math.hypot(a.x, a.y) || 1;
      dx = a.x / d;
      dy = a.y / d;
    }
    const blend = 1 - Math.exp(-12 * dt);
    player.vx += (dx * PLAYER_SPEED - player.vx) * blend;
    player.vy += (dy * PLAYER_SPEED - player.vy) * blend;
    player.x = Math.max(PLAYER_R, Math.min(W - PLAYER_R, player.x + player.vx * dt));
    player.y = Math.max(PLAYER_R, Math.min(H - PLAYER_R, player.y + player.vy * dt));

    // Enemies
    for (const e of enemies) {
      if (e.chaser) {
        const d = Math.hypot(player.x - e.x, player.y - e.y) || 1;
        const turn = 1 - Math.exp(-1.5 * dt);
        e.vx += ((player.x - e.x) / d * e.speed * 0.7 - e.vx) * turn;
        e.vy += ((player.y - e.y) / d * e.speed * 0.7 - e.vy) * turn;
      }
      e.x += e.vx * dt;
      e.y += e.vy * dt;
      if (e.x < e.r) (e.x = e.r), (e.vx = Math.abs(e.vx));
      if (e.x > W - e.r) (e.x = W - e.r), (e.vx = -Math.abs(e.vx));
      if (e.y < e.r) (e.y = e.r), (e.vy = Math.abs(e.vy));
      if (e.y > H - e.r) (e.y = H - e.r), (e.vy = -Math.abs(e.vy));
      if (invuln <= 0 && dist2(e, player) < (e.r + PLAYER_R - 4) ** 2) {
        hp--;
        invuln = 1.2;
        shake = 0.3;
        burst(player.x, player.y, '#ff5470', 20);
        events.onHit?.(hp);
        if (hp <= 0) {
          over = true;
          events.onDeath?.();
          return;
        }
      }
    }
    invuln = Math.max(0, invuln - dt);
    shake = Math.max(0, shake - dt);

    // Coins
    for (let i = coins.length - 1; i >= 0; i--) {
      const c = coins[i];
      c.t += dt;
      if (dist2(c, player) < (COIN_R + PLAYER_R) ** 2) {
        coins.splice(i, 1);
        collected++;
        burst(c.x, c.y, '#ffd23f', 12, 200);
        events.onCoin?.(collected, target);
        if (spawned < target) spawnCoin();
        if (collected >= target) {
          over = true;
          events.onLevelComplete?.({ level, coins: collected, flawless: hp === MAX_HP });
          return;
        }
      }
    }

    // Particles (also updated while not playing, see tickFx)
    tickFx(dt);
  }

  function tickFx(dt) {
    const drag = Math.exp(-3 * dt);
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        particles.splice(i, 1);
        continue;
      }
      p.vx *= drag;
      p.vy *= drag;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
    }
  }

  /** Advance the simulation. Large dt is split so collisions stay reliable. */
  function update(dt, input) {
    let left = Math.min(dt, 0.25);
    while (left > 0 && !over) {
      const h = Math.min(left, 1 / 120);
      step(h, input);
      left -= h;
    }
    if (over) tickFx(dt);
  }

  function render(ctx, { bank }) {
    ctx.save();
    if (shake > 0) ctx.translate(rand(-6, 6) * shake * 3, rand(-6, 6) * shake * 3);

    // Background grid
    ctx.fillStyle = '#0d1326';
    ctx.fillRect(-20, -20, W + 40, H + 40);
    ctx.strokeStyle = 'rgba(120,150,255,0.07)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = 0; x <= W; x += 40) ctx.moveTo(x, 0), ctx.lineTo(x, H);
    for (let y = 0; y <= H; y += 40) ctx.moveTo(0, y), ctx.lineTo(W, y);
    ctx.stroke();

    // Coins
    for (const c of coins) {
      const sx = Math.abs(Math.cos(c.t * 4));
      ctx.fillStyle = '#ffd23f';
      ctx.beginPath();
      ctx.ellipse(c.x, c.y, COIN_R * Math.max(0.2, sx), COIN_R, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#b8860b';
      ctx.lineWidth = 2;
      ctx.stroke();
    }

    // Enemies
    for (const e of enemies) {
      ctx.fillStyle = e.chaser ? '#c86bff' : '#ff5470';
      ctx.beginPath();
      if (e.chaser) {
        const a = Math.atan2(e.vy, e.vx);
        for (let i = 0; i < 3; i++) {
          const t = a + (i * Math.PI * 2) / 3;
          ctx.lineTo(e.x + Math.cos(t) * e.r * 1.3, e.y + Math.sin(t) * e.r * 1.3);
        }
      } else {
        ctx.arc(e.x, e.y, e.r, 0, Math.PI * 2);
      }
      ctx.fill();
    }

    // Player (blinks while invulnerable)
    if (player && (invuln <= 0 || Math.floor(time * 12) % 2 === 0)) {
      ctx.fillStyle = '#3fe0ff';
      ctx.shadowColor = '#3fe0ff';
      ctx.shadowBlur = 18;
      ctx.beginPath();
      ctx.arc(player.x, player.y, PLAYER_R, 0, Math.PI * 2);
      ctx.fill();
      ctx.shadowBlur = 0;
    }

    // Particles
    for (const p of particles) {
      ctx.globalAlpha = Math.max(0, p.life / p.max);
      ctx.fillStyle = p.color;
      ctx.fillRect(p.x - 3, p.y - 3, 6, 6);
    }
    ctx.globalAlpha = 1;
    ctx.restore();

    // HUD
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 28px system-ui, sans-serif';
    ctx.textBaseline = 'top';
    ctx.textAlign = 'left';
    ctx.fillText(`Level ${level}`, 24, 20);
    ctx.font = '22px system-ui, sans-serif';
    ctx.fillStyle = '#ffd23f';
    ctx.fillText(`Coins ${collected}/${target}   Bank ${bank}`, 24, 56);
    ctx.fillStyle = '#ff5470';
    ctx.fillText('♥'.repeat(Math.max(0, hp)) + '♡'.repeat(Math.max(0, MAX_HP - hp)), 24, 86);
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
    render,
    debugWin,
    get level() {
      return level;
    },
  };
}
