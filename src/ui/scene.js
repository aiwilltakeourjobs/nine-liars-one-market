// scene.js: the market drawn in SVG. Sky, sun and moon on an arc, weather,
// hills, a lane of stalls (one per trader) and the stick figures who walk
// between them. It only shows what main.js tells it; it never reads rules.

import { createFigure, placeFigure, POSES, walkPose, lerpPose } from './figure.js';
import { goodGlyph } from './icons.js';

const NS = 'http://www.w3.org/2000/svg';
const el = (name, attrs = {}, parent) => {
  const e = document.createElementNS(NS, name);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (parent) parent.appendChild(e);
  return e;
};
const f1 = (n) => Math.round(n * 10) / 10;

// Sky colours [top, bottom] per look and phase.
const SKIES = {
  clear: { dawn: ['#f4b6a0', '#fbe6c4'], day: ['#9fd0f0', '#e6f3f8'] },
  cloud: { dawn: ['#c9b5b0', '#eadfcf'], day: ['#b7c5cf', '#e4e8e6'] },
  dust: { dawn: ['#e6a26a', '#f4d6a6'], day: ['#e7b878', '#f5e0b5'] },
  storm: { dawn: ['#7f8b99', '#c2c8cc'], day: ['#7d8a99', '#b9c2c8'] },
  rain: { dawn: ['#95a3b0', '#d3d9db'], day: ['#97a8b6', '#d5dde0'] },
  frost: { dawn: ['#c6c9e6', '#eef0f6'], day: ['#bcd4ea', '#f0f5f9'] },
  snow: { dawn: ['#b8bfd3', '#e8ecf2'], day: ['#b2c0d2', '#e9eef3'] },
  cold: { dawn: ['#a7aec4', '#dde1ea'], day: ['#a3b2c4', '#dfe5ec'] },
};
const NIGHT = ['#1d2340', '#3b4170'];

function hex(c) {
  const n = parseInt(c.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function mix(a, b, k) {
  const A = hex(a);
  const B = hex(b);
  const c = A.map((v, i) => Math.round(v + (B[i] - v) * k));
  return '#' + c.map((v) => v.toString(16).padStart(2, '0')).join('');
}

export function createScene(svg) {
  svg.setAttribute('xmlns', NS);
  const defs = el('defs', {}, svg);
  const grad = el('linearGradient', { id: 'skyg', x1: 0, y1: 0, x2: 0, y2: 1 }, defs);
  const stopTop = el('stop', { offset: '0', 'stop-color': '#9fd0f0' }, grad);
  const stopBot = el('stop', { offset: '1', 'stop-color': '#e6f3f8' }, grad);

  const sky = el('rect', { fill: 'url(#skyg)', x: 0, y: 0 }, svg);
  const stars = el('g', { class: 'stars' }, svg);
  const sunG = el('g', { class: 'sun' }, svg);
  const sunDisc = el('circle', { r: 20, class: 'sun-disc' }, sunG);
  const sunRays = el('path', { class: 'sun-rays', fill: 'none' }, sunG);
  const moonG = el('g', { class: 'moon' }, svg);
  el('path', { class: 'moon-disc', d: 'M6 -16a17 17 0 1 0 0 32a13 13 0 1 1 0 -32z' }, moonG);
  const clouds = el('g', { class: 'clouds' }, svg);
  const hills = el('path', { class: 'hills' }, svg);
  const hills2 = el('path', { class: 'hills far' }, svg);
  const ground = el('rect', { class: 'ground' }, svg);
  const laneLine = el('path', { class: 'lane', fill: 'none' }, svg);
  const backLayer = el('g', { class: 'stalls back' }, svg);
  // Walkers pass behind the counters, so name boards and CLOSED crates always stay readable.
  const frontLayer = el('g', { class: 'walkers' }, svg);
  const counterLayer = el('g', { class: 'counters' }, svg);
  const youLayer = el('g', { class: 'you' }, svg);
  const weather = el('g', { class: 'weather' }, svg);
  const haze = el('rect', { class: 'haze', x: 0, y: 0, opacity: 0 }, svg);
  const bubbles = el('g', { class: 'bubbles' }, svg);

  let W = 800;
  let H = 400;
  let traders = [];
  const stalls = new Map(); // id -> { g, fig, home:{x,y}, scale }
  let you = null;
  let visitorsAt = new Map(); // id -> slot index
  const tweens = new Set();
  let skyLook = 'clear';
  let phase = 'day';
  let mood = 'good';
  let skyFrom = ['#9fd0f0', '#e6f3f8'];
  let skyTo = skyFrom;
  let skyK = 1;
  let sunA = 2.7; // radians along the arc (pi = left horizon, 0 = right)
  let sunTarget = 2.7;
  let moonA = Math.PI + 0.4;
  let moonTarget = Math.PI + 0.4;
  let t0 = performance.now();
  let lastBoil = 0;
  let running = false;
  let reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  let wxParticles = [];
  let wxKind = 'none';
  let snapNext = false;
  let podiumOn = false;
  let marks = { lane: [], eye: false, cart: false, counter: false };
  const MOOD_FILL = ['#f1b8ad', '#f1b8ad', '#f3d3a4', '#ece6d6', '#cfe5bd', '#b5dba0', '#b5dba0'];
  const MOOD_MOUTH = ['M-4 4q4 -4 8 0', 'M-4 4q4 -4 8 0', 'M-4 3.5q4 -2 8 0', 'M-4 3h8', 'M-4 2q4 3 8 0', 'M-4.5 1.5q4.5 5 9 0', 'M-4.5 1.5q4.5 5 9 0'];

  // -------------------------------------------------------------------------
  // Layout

  function geometry() {
    const horizon = H * 0.46;
    const n = traders.filter((t) => !t.isPlayer).length || 1;
    // Fuller markets get two rows, so every mood face stays big enough to read.
    const twoRows = n >= 6 || W / n < 110;
    const perRow = twoRows ? Math.ceil(n / 2) : n;
    const margin = W * 0.04;
    const slotW = (W - margin * 2) / perRow;
    // Two rows: the rows sit a full stall apart so the back row's counters
    // (names and goods) stay visible above the front row's awnings.
    const stallH = Math.min(slotW * 0.95, H * (twoRows ? 0.15 : 0.24));
    const faceR = Math.max(12, stallH * 0.13); // mood faces: never under 24px across
    // Two rows: the front row's awning (and its mood face) sits below the back row's counter.
    const back = H * 0.47 + stallH * 0.3;
    const rowY = twoRows ? [back, back + stallH + faceR + 3] : [H * 0.64];
    const youY = H * 0.985;
    // Your stall's awning stays below the lane, whatever the screen.
    const room = youY - rowY[rowY.length - 1] - (twoRows ? 4 : faceR * 0.4);
    const youScale = Math.max(0.3, Math.min(H * 0.29, W * 0.26, room / 0.95) / 104);
    return { horizon, twoRows, perRow, margin, slotW, stallH, faceR, rowY, youScale, youY };
  }

  function layout(w, h) {
    W = Math.max(50, w);
    H = Math.max(50, h);
    svg.setAttribute('viewBox', `0 0 ${f1(W)} ${f1(H)}`);
    sky.setAttribute('width', W);
    sky.setAttribute('height', H);
    haze.setAttribute('width', W);
    haze.setAttribute('height', H);
    const g = geometry();
    ground.setAttribute('x', 0);
    ground.setAttribute('y', g.horizon);
    ground.setAttribute('width', W);
    ground.setAttribute('height', H - g.horizon);
    hills.setAttribute('d', hillPath(g.horizon, 0.06, 3));
    hills2.setAttribute('d', hillPath(g.horizon - H * 0.02, 0.1, 7));
    const lf = walkFoot(g, (g.stallH * 0.56) / 104);
    laneLine.setAttribute('d', `M0 ${f1(lf + 2)}Q${f1(W / 2)} ${f1(lf + 10)} ${f1(W)} ${f1(lf)}`);
    placeStars();
    placeClouds();
    rebuildStalls();
    resetWeather();
    frame(performance.now(), true);
  }

  function hillPath(y, amp, seed) {
    let d = `M0 ${f1(y)}`;
    const steps = 8;
    for (let i = 1; i <= steps; i++) {
      const x = (W * i) / steps;
      const cx = x - W / steps / 2;
      const cy = y - H * amp * (0.5 + 0.5 * Math.sin(i * seed));
      d += `Q${f1(cx)} ${f1(cy)} ${f1(x)} ${f1(y)}`;
    }
    return d + `L${f1(W)} ${f1(H)}L0 ${f1(H)}Z`;
  }

  function placeStars() {
    stars.textContent = '';
    for (let i = 0; i < 26; i++) {
      const x = ((i * 137.5) % 100) / 100 * W;
      const y = (((i * 61.8) % 100) / 100) * H * 0.42;
      el('path', { d: `M${f1(x - 2)} ${f1(y)}h4M${f1(x)} ${f1(y - 2)}v4`, class: 'star' }, stars);
    }
  }

  function placeClouds() {
    clouds.textContent = '';
    for (let i = 0; i < 3; i++) {
      const c = el('path', { class: 'cloud', d: cloudD(0, 0, Math.min(W, H) * (0.09 + i * 0.02)) }, clouds);
      c.dataset.x = String((W * (0.15 + i * 0.33)) % W);
      c.dataset.y = String(H * (0.1 + (i % 2) * 0.12));
      c.dataset.s = String(6 + i * 3);
    }
  }

  function cloudD(x, y, r) {
    return (
      `M${f1(x - r * 1.6)} ${f1(y)}` +
      `q${f1(-r * 0.2)} ${f1(-r * 0.9)} ${f1(r * 0.7)} ${f1(-r * 0.7)}` +
      `q${f1(r * 0.3)} ${f1(-r * 0.9)} ${f1(r * 1.3)} ${f1(-r * 0.3)}` +
      `q${f1(r * 0.9)} ${f1(-r * 0.3)} ${f1(r * 1.0)} ${f1(r * 0.5)}` +
      `q${f1(r * 0.7)} ${f1(r * 0.2)} ${f1(r * 0.2)} ${f1(r * 0.5)}z`
    );
  }

  // -------------------------------------------------------------------------
  // Stalls and figures

  function stallSvg(g, w, h, color, name, goods, closed) {
    const s = [];
    if (closed) {
      // Boarded up where the stall stood: the counter, two planks, the name, CLOSED.
      const top = -h * 0.45;
      s.push(`<path class="boarded" d="M${f1(-w / 2)} ${f1(top)}h${f1(w)}v${f1(-top)}h${f1(-w)}z" />`);
      s.push(`<path class="ink thin" d="M${f1(-w / 2)} ${f1(top)}h${f1(w)}v${f1(-top)}h${f1(-w)}zM${f1(-w / 2 + 2)} ${f1(top + 3)}L${f1(w / 2 - 2)} -3M${f1(w / 2 - 2)} ${f1(top + 3)}L${f1(-w / 2 + 2)} -3" />`);
      const fs = Math.max(11, h * 0.15);
      const lw = Math.min(w * 0.86, Math.max(w * 0.4, name.length * fs * 0.5 + 8));
      s.push(`<rect class="boarded-label" x="${f1(-lw / 2)}" y="${f1(-h * 0.14 - fs * 0.95)}" width="${f1(lw)}" height="${f1(fs * 1.25)}" rx="2" />`);
      s.push(signText(name, 0, -h * 0.14, fs, lw - 6));
      s.push(`<text class="stall-name gone" x="0" y="${f1(top - h * 0.05)}" font-size="${f1(Math.max(10, h * 0.12))}">CLOSED</text>`);
      g.innerHTML = s.join('');
      return;
    }
    const top = -h;
    const aw = h * 0.22;
    // poles
    s.push(`<path class="ink" d="M${f1(-w / 2 + 3)} ${f1(-h * 0.42)}V${f1(top + aw)}M${f1(w / 2 - 3)} ${f1(-h * 0.42)}V${f1(top + aw)}" />`);
    // awning with stripes
    const stripes = 6;
    let aw1 = '';
    for (let i = 0; i < stripes; i++) {
      if (i % 2) continue;
      const x0 = -w / 2 - 4 + ((w + 8) * i) / stripes;
      const x1 = -w / 2 - 4 + ((w + 8) * (i + 1)) / stripes;
      aw1 += `M${f1(x0 + 3)} ${f1(top)}L${f1(x1 + 2)} ${f1(top)}L${f1(x1)} ${f1(top + aw)}L${f1(x0)} ${f1(top + aw)}Z`;
    }
    s.push(`<path class="awning-base" d="M${f1(-w / 2 + 1)} ${f1(top)}H${f1(w / 2 + 2)}L${f1(w / 2 + 4)} ${f1(top + aw)}H${f1(-w / 2 - 4)}Z" />`);
    s.push(`<path class="awning" fill="${color}" d="${aw1}" />`);
    let sc = `M${f1(-w / 2 - 4)} ${f1(top + aw)}`;
    const n = 5;
    for (let i = 0; i < n; i++) {
      const x = -w / 2 - 4 + ((w + 8) * (i + 1)) / n;
      sc += `Q${f1(x - (w + 8) / n / 2)} ${f1(top + aw + h * 0.08)} ${f1(x)} ${f1(top + aw)}`;
    }
    s.push(`<path class="scallop" fill="${color}" d="${sc}Z" />`);
    s.push(`<path class="ink" fill="none" d="M${f1(-w / 2 + 1)} ${f1(top)}H${f1(w / 2 + 2)}L${f1(w / 2 + 4)} ${f1(top + aw)}${sc.replace(/^M[^Q]+/, '').replace(/Q/g, 'Q')}" />`);
    g.innerHTML = s.join('');
    g.dataset.w = String(w);
    g.dataset.h = String(h);
    // counter goes in a separate group above the figure (added by caller)
    void goods;
  }

  /** A stall sign that always fits: long names are squeezed a little, never cut. */
  function signText(name, x, y, fs, room, cls = 'stall-name') {
    const est = name.length * fs * 0.48;
    const fit = est > room ? ` textLength="${f1(room)}" lengthAdjust="spacingAndGlyphs"` : '';
    return `<text class="${cls}" x="${f1(x)}" y="${f1(y)}" font-size="${f1(fs)}"${fit}>${name}</text>`;
  }

  function counterSvg(w, h, name, goods) {
    const s = [];
    s.push(`<path class="counter" d="M${f1(-w / 2)} ${f1(-h * 0.45)}h${f1(w)}v${f1(h * 0.45)}h${f1(-w)}z" />`);
    s.push(`<path class="ink" fill="none" d="M${f1(-w / 2 - 1)} ${f1(-h * 0.45)}l${f1(w + 2)} 1M${f1(-w / 2)} ${f1(-h * 0.45)}v${f1(h * 0.45)}M${f1(w / 2)} ${f1(-h * 0.44)}v${f1(h * 0.44)}M${f1(-w / 2 - 2)} 0h${f1(w + 4)}" />`);
    const fs = Math.max(11, h * 0.16);
    s.push(signText(name, 0, -h * 0.14, fs, w * 0.86));
    const icons = goods.slice(0, 3);
    icons.forEach((g, i) => {
      const x = -w * 0.28 + (i * w * 0.56) / Math.max(1, icons.length - 1 || 1);
      s.push(`<g transform="translate(${f1(icons.length === 1 ? 0 : x)} ${f1(-h * 0.52)})">${goodGlyph(g, h / 95)}</g>`);
    });
    return s.join('');
  }

  function rebuildStalls() {
    backLayer.textContent = '';
    counterLayer.textContent = '';
    youLayer.textContent = '';
    const g = geometry();
    const rivals = traders.filter((t) => !t.isPlayer);
    rivals.forEach((t, i) => {
      const row = g.twoRows ? (i < g.perRow ? 0 : 1) : 0;
      const idx = g.twoRows && row === 1 ? i - g.perRow : i;
      const inRow = g.twoRows ? (row === 0 ? g.perRow : rivals.length - g.perRow) : rivals.length;
      const rowW = inRow * g.slotW;
      const x = (W - rowW) / 2 + g.slotW * (idx + 0.5);
      const y = g.rowY[row];
      const scale = row === 0 && g.twoRows ? 0.88 : 1;
      const w = g.slotW * 0.78 * scale;
      const h = g.stallH * scale;
      let s = stalls.get(t.id);
      if (s && s.fig.look.name !== t.name) {
        s.fig.el.remove();
        stalls.delete(t.id);
        visitorsAt.delete(t.id);
        s = null;
      }
      if (!s) {
        const fig = createFigure(t, 7 + t.id * 31);
        s = { fig, closed: false };
        stalls.set(t.id, s);
      }
      s.home = { x, y: y - h * 0.2 };
      // Head and shoulders show between the counter and the awning, never through it.
      s.figScale = (h * 0.56) / 104;
      s.w = w;
      s.h = h;
      const grp = el('g', { transform: `translate(${f1(x)} ${f1(y)})`, class: 'stall', 'data-id': t.id }, backLayer);
      const back = el('g', {}, grp);
      const closed = t.bankrupt && !s.leaving;
      if (!closed) stallSvg(back, w, h, t.color, t.name, [], false);
      s.figSlot = el('g', {}, grp);
      s.counter = el('g', { class: 'counter-g', transform: `translate(${f1(x)} ${f1(y)})` }, counterLayer);
      if (closed) stallSvg(s.counter, w, h, t.color, t.name, [], true);
      else s.counter.innerHTML = counterSvg(w, h, t.name, Object.keys(t.stock).filter((k) => t.stock[k] > 0));
      if (!t.bankrupt) {
        // Mood badge on the awning: how they feel about you, big enough to read on a phone.
        const r = g.faceR; // same size in both rows
        const k = Math.max(0, Math.min(6, t.trust + 3));
        const mb = el('g', { class: 'moodb', transform: `translate(${f1(w * 0.3)} ${f1(-h + h * 0.11)}) scale(${f1(r / 10)})` }, grp);
        mb.innerHTML = `<circle r="10" fill="${MOOD_FILL[k]}" class="moodb-c"/><path d="M-3.5 -2.5h.5M3 -2.5h.5" class="moodb-f"/><path d="${MOOD_MOUTH[k]}" class="moodb-f" fill="none"/>`;
        // Their record with you, beside the mood: a smiling cheat reads as friendly but crooked.
        if ((t.history || []).slice(-4).some((x) => x.them === 'cheat')) {
          const xb = el('g', { class: 'recb', transform: `translate(${f1(w * 0.3 - r * 2.1)} ${f1(-h + h * 0.11)}) scale(${f1(r / 10)})` }, grp);
          xb.innerHTML = '<circle r="8.5" class="recb-c"/><path d="M-3.5 -3.5l7 7M3.5 -3.5l-7 7" class="recb-x"/>';
        } else if (marks.lane.includes(t.id)) {
          // Known to cheat other stalls: a grey ink tag, so a smile never reads as safe.
          const lb = el('g', { class: 'laneb', transform: `translate(${f1(w * 0.3 - r * 2.1)} ${f1(-h + h * 0.11)}) scale(${f1(r / 10)})` }, grp);
          lb.innerHTML = '<title>Cheats other stalls</title><circle r="8.5" class="laneb-c"/><path d="M0 -4.5v5" class="laneb-x"/><circle cy="4" r="1.3" class="laneb-d"/>';
        }
      }
      s.group = grp;
      s.x = x;
      s.y = y;
      const f = s.fig;
      f.scale = s.figScale;
      if (!visitorsAt.has(t.id) && !s.walking && !s.leaving) {
        // at home behind the counter (local coords)
        s.figSlot.appendChild(f.el);
        f.x = 0;
        f.y = -h * 0.2;
        f.facing = x < W / 2 ? 1 : -1;
        f.hidden = t.bankrupt;
        f.pose = { ...POSES.stand };
      }
      f.mood = t.trust;
      placeFigure(f);
    });
    // You: front and centre.
    const yw = Math.min(W * 0.36, H * 0.5);
    const yh = g.youScale * 104 * 0.95;
    const yg = el('g', { transform: `translate(${f1(W / 2)} ${f1(g.youY)})`, class: 'stall you-stall' }, youLayer);
    const yb = el('g', {}, yg);
    const me = traders.find((t) => t.isPlayer);
    if (me) {
      stallSvg(yb, yw, yh, me.color, '', [], false);
      if (!you) you = createFigure(me, 99);
      const slot = el('g', {}, yg);
      slot.appendChild(you.el);
      you.scale = g.youScale * 0.58;
      you.x = -yw * 0.18;
      you.y = -yh * 0.2;
      you.facing = 1;
      if (!you.pose) you.pose = { ...POSES.stand };
      placeFigure(you);
      const ctr = el('g', { class: 'counter-g' }, yg);
      ctr.innerHTML = counterSvg(yw, yh, 'YOU', Object.keys(me.stock).filter((k) => me.stock[k] > 0));
      if (marks.cart) {
        // The bigger cart, parked by your stall.
        const k = yh / 130;
        const c = el('g', { class: 'mycart', transform: `translate(${f1(-yw / 2 + 40 * k)} 0) scale(${f1(k)})` }, yg);
        c.innerHTML = '<title>Your bigger cart</title><path class="cart-box" d="M-34 -30h30l-3 18h-24z"/><path class="ink" fill="none" d="M-4 -30l10 -10M-36 -34h34"/><circle cx="-26" cy="-7" r="7" class="cart-w"/><circle cx="-11" cy="-7" r="7" class="cart-w"/>';
      }
      if (marks.counter) {
        // The hired counter's abacus on your counter.
        const a = el('g', { class: 'abacus', transform: `translate(${f1(yw * 0.36)} ${f1(-yh * 0.45)}) scale(${f1(yh / 100)})` }, yg);
        a.innerHTML = '<title>Your hired counter</title><path class="ink" fill="none" d="M-11 0v-20M11 0v-20M-11 -20h22M-11 -13h22M-11 -6h22"/><g class="beads"><circle cx="-6" cy="-13" r="2.4"/><circle cx="-1" cy="-13" r="2.4"/><circle cx="5" cy="-6" r="2.4"/><circle cx="-4" cy="-20" r="2.4"/><circle cx="6" cy="-20" r="2.4"/></g>';
      }
      if (marks.eye) {
        // The lane is watching you.
        const e = el('g', { class: 'watcheye', transform: `translate(${f1(-yw * 0.38)} ${f1(-yh * 0.98)}) scale(${f1(Math.max(0.8, yh / 90))})` }, yg);
        e.innerHTML = '<title>The lane is watching you</title><path class="eye-w" d="M-12 0q12 -11 24 0q-12 11 -24 0z"/><circle r="4.2" class="eye-p"/>';
      }
      if (podiumOn) {
        // A winner's rosette on the counter.
        const pr = Math.max(14, yh * 0.16);
        const pg = el('g', { class: 'rosette', transform: `translate(${f1(yw * 0.34)} ${f1(-yh * 0.3)})` }, yg);
        pg.innerHTML = `<path d="M${f1(-pr * 0.5)} 0l${f1(-pr * 0.3)} ${f1(pr * 1.6)}l${f1(pr * 0.45)} ${f1(-pr * 0.35)}l${f1(pr * 0.35)} ${f1(pr * 0.45)}zM${f1(pr * 0.5)} 0l${f1(pr * 0.3)} ${f1(pr * 1.6)}l${f1(-pr * 0.45)} ${f1(-pr * 0.35)}l${f1(-pr * 0.35)} ${f1(pr * 0.45)}z" class="ros-tail"/><circle r="${f1(pr)}" class="ros-disc"/><text y="${f1(pr * 0.35)}" font-size="${f1(pr)}" class="ros-t">${podiumOn === 2 ? '2nd' : '1st'}</text>`;
      }
      youStall = { x: W / 2, y: g.youY, w: yw, h: yh };
    }
    // Re-place visitors at their slots.
    for (const [id, slot] of visitorsAt) {
      const s = stalls.get(id);
      if (!s) continue;
      const p = visitorSpot(slot);
      if (!s.walking) {
        frontLayer.appendChild(s.fig.el);
        s.fig.x = p.x;
        s.fig.y = p.y;
        s.fig.scale = p.scale;
        s.fig.facing = p.x < W / 2 ? 1 : -1;
        s.fig.hidden = false;
        placeFigure(s.fig);
      }
    }
  }
  let youStall = { x: 400, y: 380, w: 200, h: 100 };

  /**
   * Fixed spots each side of your stall, fully clear of it. Visitors are sized
   * so their heads stay below the front row's counters and your awning.
   */
  function visitorSpot(slot) {
    const g = geometry();
    const side = slot % 2 === 0 ? -1 : 1;
    const k = Math.floor(slot / 2);
    const room = W / 2 - youStall.w / 2 - 6;
    const fig = 104 * 0.42; // a figure's width at scale 1, arms in
    const perSide = 2;
    const base = g.youY - 2;
    const lane = g.rowY[g.rowY.length - 1] + 8; // a little below the front row's name boards
    const tall = Math.min(base - lane, youStall.h * 0.78) / 104; // and below your awning
    const scale = Math.max(0.2, Math.min(g.youScale * 0.8, room / (fig * perSide * 1.15), tall));
    const x = W / 2 + side * (youStall.w / 2 + 6 + fig * scale * (0.6 + k * 1.15));
    return { x, y: base, scale };
  }

  /** Where a rival steps down to before crossing: the lane just below their row. */
  function laneSpot(s) {
    const g = geometry();
    return { x: s.x, y: walkFoot(g, s.figScale), scale: s.figScale };
  }
  /** The lane walkers use: far enough below the front row that a walker's head clears its name boards. */
  function walkFoot(g, scale) {
    return g.rowY[g.rowY.length - 1] + 4 + scale * 104;
  }

  // -------------------------------------------------------------------------
  // Animation helpers

  function tween(ms, step, done) {
    const tw = { start: performance.now(), ms, step, done };
    tweens.add(tw);
    kick();
    return tw;
  }

  function walk(s, from, to, ms, opts = {}) {
    return new Promise((resolve) => {
      // A newer walk for the same figure cancels this one.
      const token = (s.walkToken = (s.walkToken || 0) + 1);
      if (s.tween) tweens.delete(s.tween);
      s.walking = true;
      const f = s.fig;
      const target = typeof to === 'function' ? to : () => to;
      const t0 = target();
      frontLayer.appendChild(f.el);
      f.hidden = false;
      f.facing = t0.x >= from.x ? 1 : -1;
      const steps = Math.max(2, Math.abs(t0.x - from.x) / (14 * f.scale));
      s.tween = tween(
        reduce ? 1 : ms,
        (k) => {
          if (token !== s.walkToken) return;
          const e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
          const to = target(); // the layout may change mid-walk (resize, rotation)
          f.x = from.x + (to.x - from.x) * e;
          f.y = from.y + (to.y - from.y) * e;
          f.scale = from.scale + (to.scale - from.scale) * e;
          f.pose = walkPose(k * steps * Math.PI, opts.carry);
          placeFigure(f);
        },
        () => {
          if (token !== s.walkToken) return resolve(false);
          s.walking = false;
          s.tween = null;
          f.pose = { ...POSES.stand };
          placeFigure(f);
          resolve(true);
        },
      );
    });
  }

  function homeWorld(s) {
    return { x: s.x, y: s.y - s.h * 0.2 + 0.0001, scale: s.figScale };
  }

  // -------------------------------------------------------------------------
  // Frame loop

  function kick() {
    if (running) return;
    running = true;
    requestAnimationFrame(loop);
  }

  function loop(now) {
    frame(now, false);
    const idleAnim = !reduce && document.visibilityState === 'visible';
    if (tweens.size || idleAnim || skyK < 1) requestAnimationFrame(loop);
    else running = false;
  }

  function frame(now, force) {
    const t = (now - t0) / 1000;
    // tweens
    for (const tw of [...tweens]) {
      const k = Math.min(1, (now - tw.start) / tw.ms);
      tw.step(k);
      if (k >= 1) {
        tweens.delete(tw);
        tw.done && tw.done();
      }
    }
    // sky
    if (skyK < 1) {
      skyK = Math.min(1, skyK + 0.03);
    }
    const top = mix(skyFrom[0], skyTo[0], skyK);
    const bot = mix(skyFrom[1], skyTo[1], skyK);
    stopTop.setAttribute('stop-color', top);
    stopBot.setAttribute('stop-color', bot);
    // sun & moon glide toward their targets
    sunA += (sunTarget - sunA) * (force ? 1 : 0.06);
    moonA += (moonTarget - moonA) * (force ? 1 : 0.06);
    const cx = W / 2;
    const cy = H * 0.5;
    const rx = W * 0.46;
    const ry = H * 0.42;
    const sx = cx + Math.cos(sunA) * rx;
    const sy = cy - Math.sin(sunA) * ry;
    const sr = Math.min(W, H) * 0.055;
    sunG.setAttribute('transform', `translate(${f1(sx)} ${f1(sy)})`);
    sunDisc.setAttribute('r', f1(sr));
    if (force || now - lastBoil > 160) {
      let d = '';
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * Math.PI * 2 + t * 0.15;
        const r1 = sr * 1.35;
        const r2 = sr * (1.7 + 0.12 * Math.sin(t * 3 + i));
        d += `M${f1(Math.cos(a) * r1)} ${f1(Math.sin(a) * r1)}L${f1(Math.cos(a) * r2)} ${f1(Math.sin(a) * r2)}`;
      }
      sunRays.setAttribute('d', d);
    }
    const mx = cx + Math.cos(moonA) * rx;
    const my = cy - Math.sin(moonA) * ry;
    moonG.setAttribute('transform', `translate(${f1(mx)} ${f1(my)}) scale(${f1(sr / 17)})`);
    stars.style.opacity = phase === 'night' ? '1' : '0';
    // clouds drift
    for (const c of clouds.children) {
      const x = (Number(c.dataset.x) + t * Number(c.dataset.s)) % (W * 1.3) - W * 0.15;
      c.setAttribute('transform', `translate(${f1(x)} ${c.dataset.y})`);
    }
    // weather particles
    stepWeather(t);
    // idle figures breathe and boil
    if (force || now - lastBoil > 160) {
      lastBoil = now;
      for (const s of stalls.values()) {
        if (s.walking || s.fig.hidden) continue;
        s.fig.boil();
        if (!s.posed) s.fig.pose = { ...POSES.stand, lA1: -12 + Math.sin(t * 1.5 + s.fig.look.name.length) * 3 };
        placeFigure(s.fig);
      }
      if (you) {
        you.boil();
        placeFigure(you);
      }
    }
  }

  // -------------------------------------------------------------------------
  // Weather

  function resetWeather() {
    weather.textContent = '';
    wxParticles = [];
    const kind = phase === 'night' && wxKind !== 'snow' && wxKind !== 'rain' && wxKind !== 'storm' ? 'none' : wxKind;
    const n = kind === 'rain' || kind === 'storm' ? 46 : kind === 'snow' ? 40 : kind === 'dust' ? 24 : kind === 'frost' ? 14 : 0;
    for (let i = 0; i < n; i++) {
      const x = ((i * 97.3) % 100) / 100 * W;
      const y = ((i * 57.7) % 100) / 100 * H;
      let p;
      if (kind === 'rain' || kind === 'storm') p = el('path', { class: 'rain', d: `M0 0l${f1(-H * 0.012)} ${f1(H * 0.05)}` }, weather);
      else if (kind === 'snow') p = el('circle', { class: 'snowflake', r: f1(1.2 + (i % 3)) }, weather);
      else if (kind === 'dust') p = el('circle', { class: 'dust', r: f1(1 + (i % 2)) }, weather);
      else p = el('path', { class: 'sparkle', d: 'M-3 0h6M0 -3v6' }, weather);
      wxParticles.push({ p, x, y, v: 0.6 + (i % 5) * 0.15 });
    }
    const hz = { dust: ['#d89a4a', 0.18], storm: ['#3c4654', 0.18], rain: ['#56657a', 0.1], frost: ['#ffffff', 0.12], snow: ['#ffffff', 0.08], cold: ['#6b7a99', 0.1], cloud: ['#8a8f99', 0.06] }[wxKind];
    if (phase === 'night') {
      haze.setAttribute('fill', '#141833');
      haze.setAttribute('opacity', '0.28');
    } else if (hz) {
      haze.setAttribute('fill', hz[0]);
      haze.setAttribute('opacity', String(hz[1]));
    } else haze.setAttribute('opacity', '0');
    clouds.style.opacity = ['cloud', 'storm', 'rain', 'snow', 'cold'].includes(wxKind) ? '1' : wxKind === 'clear' ? '0.5' : '0.3';
    svg.dataset.sky = wxKind;
  }

  function stepWeather(t) {
    for (const w of wxParticles) {
      let x;
      let y;
      if (w.p.classList.contains('rain')) {
        y = (w.y + t * H * 0.9 * w.v) % (H * 1.05);
        x = (w.x - y * 0.25 + W) % W;
      } else if (w.p.classList.contains('snowflake')) {
        y = (w.y + t * H * 0.06 * w.v) % H;
        x = (w.x + Math.sin(t + w.v * 9) * 12 + W) % W;
      } else if (w.p.classList.contains('dust')) {
        x = (w.x + t * W * 0.05 * w.v) % W;
        y = w.y * 0.5 + H * 0.35 + Math.sin(t * 2 + w.v * 7) * 6;
      } else {
        x = w.x;
        y = w.y * 0.6;
        w.p.style.opacity = String(0.3 + 0.7 * Math.abs(Math.sin(t * 1.5 + w.v * 5)));
      }
      w.p.setAttribute('transform', `translate(${f1(x)} ${f1(y)})`);
    }
  }

  // -------------------------------------------------------------------------
  // Public API

  const api = {
    layout,
    /** The next setTime jumps straight to its sky (a new game never fades in from night). */
    snap() {
      snapNext = true;
    },
    /** A winner's rosette on your counter. */
    /** A rosette on your counter: pass the place (1 or 2), or false to take it down. */
    podium(on) {
      podiumOn = on === true ? 1 : on || false;
      rebuildStalls();
    },
    /** Your goods slide from your stall to a visitor; a short delivery shows what's missing. */
    handoff(id, good, sent, promised) {
      const s = stalls.get(id);
      if (!s || reduce) return;
      const g = geometry();
      const from = { x: youStall.x, y: youStall.y - youStall.h * 0.5 };
      const atFront = s.fig.el.parentNode === frontLayer;
      const to = atFront ? { x: s.fig.x, y: s.fig.y - 60 * s.fig.scale } : { x: s.x, y: s.y - s.h * 0.5 };
      const n = Math.min(5, Math.max(1, sent));
      const size = Math.max(0.7, g.youScale * 0.45);
      for (let i = 0; i < n; i++) {
        const item = el('g', { class: 'handoff' }, bubbles);
        item.innerHTML = goodGlyph(good === 'coins' ? 'coins' : good, size);
        const delay = i * 90;
        const dx = (i - (n - 1) / 2) * 10 * size;
        setTimeout(() => {
          tween(520, (k) => {
            const e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
            const x = from.x + (to.x - from.x) * e + dx;
            const y = from.y + (to.y - from.y) * e - Math.sin(k * Math.PI) * 30 * size;
            item.setAttribute('transform', `translate(${f1(x)} ${f1(y)})`);
          }, () => setTimeout(() => item.remove(), 250));
        }, delay);
      }
      if (sent < promised) {
        const fs = Math.max(13, Math.min(20, H * 0.05));
        const miss = el('text', { class: 'missing', x: f1(from.x), y: f1(from.y - 18), 'font-size': f1(fs) }, bubbles);
        miss.textContent = `kept ${promised - sent}`;
        setTimeout(() => miss.remove(), 1400);
      }
    },
    /** Marks in the scene: lane cheaters' tags, the eye on you, your cart and counter. */
    setTraders(list, m) {
      if (m) marks = m;
      const before = traders.map((t) => t.id).join();
      traders = list;
      if (before !== list.map((t) => t.id).join()) {
        for (const [id, s] of stalls) if (!list.some((t) => t.id === id)) stalls.delete(id);
        visitorsAt = new Map();
      }
      rebuildStalls();
    },
    /** Phase and weather. look: sky key; moodName: 'good' | 'calm' | 'tense'. */
    setTime(nextPhase, look, moodName) {
      const changed = nextPhase !== phase || look !== skyLook || moodName !== mood;
      if (nextPhase !== phase) bubbles.querySelectorAll('.bubble').forEach((b) => b.remove()); // yesterday's words don't linger
      phase = nextPhase;
      skyLook = SKIES[look] ? look : 'clear';
      mood = moodName;
      wxKind = look;
      const cur = [stopTop.getAttribute('stop-color'), stopBot.getAttribute('stop-color')];
      skyFrom = cur;
      skyTo = phase === 'night' ? NIGHT : SKIES[skyLook][phase === 'dawn' ? 'dawn' : 'day'];
      skyK = changed ? 0 : 1;
      // Sun low left at dawn, high right by day (clear of the week banner); the
      // moon high left at night. Only one is ever out (CSS hides the other).
      if (phase === 'dawn') {
        sunTarget = Math.PI - 0.32;
        moonTarget = Math.PI - 0.6;
      } else if (phase === 'day') {
        sunTarget = 0.55;
        moonTarget = Math.PI - 0.6;
      } else {
        sunTarget = Math.PI - 0.32;
        moonTarget = Math.PI - 0.6;
      }
      if (phase === 'dawn' && sunA < 0.5) sunA = Math.PI + 0.3; // a new sun from the left
      if (snapNext) {
        snapNext = false;
        skyK = 1;
        skyFrom = skyTo;
        sunA = sunTarget;
        moonA = moonTarget;
      }
      svg.classList.toggle('tense', mood === 'tense');
      svg.classList.toggle('night', phase === 'night');
      resetWeather();
      kick();
    },
    /** Visitors walk from their stalls to the front. */
    async visit(ids) {
      const jobs = [];
      ids.forEach((id, i) => {
        const s = stalls.get(id);
        if (!s || visitorsAt.has(id)) return;
        visitorsAt.set(id, i);
        const to = () => visitorSpot(i);
        jobs.push(
          new Promise((r) => setTimeout(r, i * 350))
            .then(() => (visitorsAt.has(id) ? walk(s, homeWorld(s), laneSpot(s), 450) : false))
            .then((ok) => (ok && visitorsAt.has(id) ? walk(s, laneSpot(s), to, 1100) : false))
            .then((done) => {
            if (!done) return;
            s.fig.facing = to().x < W / 2 ? 1 : -1;
            s.fig.pose = { ...POSES.offer };
            s.posed = true;
            placeFigure(s.fig);
          }),
        );
      });
      await Promise.all(jobs);
    },
    /** Everyone at the front walks home (or off, if bankrupt). */
    async goHome() {
      const jobs = [];
      for (const [id] of visitorsAt) {
        const s = stalls.get(id);
        if (!s) continue;
        s.posed = false;
        if (s.fig.el.parentNode !== frontLayer) continue; // never left home
        const from = { x: s.fig.x, y: s.fig.y, scale: s.fig.scale };
        jobs.push(
          walk(s, from, () => laneSpot(s), 900).then((ok) => (ok ? walk(s, laneSpot(s), () => homeWorld(s), 450) : false)).then((done) => {
            if (!done) return;
            s.figSlot.appendChild(s.fig.el);
            s.fig.x = 0;
            s.fig.y = -s.h * 0.2;
            s.fig.scale = s.figScale;
            s.fig.facing = s.x < W / 2 ? 1 : -1;
            placeFigure(s.fig);
          }),
        );
      }
      visitorsAt = new Map();
      await Promise.all(jobs);
    },
    /** A visitor reacts to your answer. */
    react(id, how) {
      const s = stalls.get(id);
      if (!s) return;
      s.posed = true;
      s.fig.pose = { ...(how === 'fair' ? POSES.wave : how === 'cheat' ? POSES.point : POSES.shrug) };
      placeFigure(s.fig);
      if (you) {
        you.pose = how === 'no' ? { ...POSES.shrug } : { ...POSES.offer };
        placeFigure(you);
        setTimeout(() => {
          you.pose = { ...POSES.stand };
          placeFigure(you);
        }, 700);
      }
    },
    /** Show a rival's face (trust) */
    setMood(id, trust) {
      const s = stalls.get(id);
      if (s) {
        s.fig.mood = trust;
        placeFigure(s.fig);
      }
    },
    youPose(name) {
      if (!you) return;
      you.pose = { ...POSES[name] };
      placeFigure(you);
    },
    /** Bankrupt: pack up the stall and walk off the nearest edge. */
    async packUp(id) {
      const s = stalls.get(id);
      if (!s) return;
      s.leaving = true;
      const t = traders.find((x) => x.id === id);
      s.fig.pose = { ...POSES.slump };
      placeFigure(s.fig);
      await new Promise((r) => setTimeout(r, reduce ? 0 : 500));
      s.fig.carry = true;
      const back = s.group.firstChild;
      back.innerHTML = '';
      if (s.counter) stallSvg(s.counter, s.w, s.h, t?.color || '#888', t?.name || '', [], true);
      const from = { x: s.x, y: s.y - s.h * 0.2, scale: s.figScale };
      const to = { x: s.x < W / 2 ? -60 : W + 60, y: from.y + 8, scale: s.figScale };
      await walk(s, from, to, 2600, { carry: true });
      s.walking = false;
      s.fig.hidden = true;
      s.fig.carry = false;
      s.leaving = false;
      placeFigure(s.fig);
    },
    cheer(on) {
      if (!you) return;
      you.pose = on ? { ...POSES.cheer } : { ...POSES.stand };
      placeFigure(you);
    },
    /** Speech bubble over a figure (short text, plain). */
    say(id, text, ms = 1600) {
      const s = id === 0 ? null : stalls.get(id);
      const f = id === 0 ? you : s?.fig;
      if (!f) return;
      const g = el('g', { class: 'bubble' }, bubbles);
      // world position of the head
      let x = f.x;
      let y = f.y;
      if (id === 0) {
        x = youStall.x + f.x;
        y = youStall.y + f.y;
      } else if (!visitorsAt.has(id) && !s.walking) {
        x = s.x;
        y = s.y + f.y;
      }
      // Beside the head, on the side away from the mood badge (stalls) or the outside (visitors).
      const headY = y - 92 * f.scale;
      const fs = Math.max(13, Math.min(20, H * 0.045));
      const w = text.length * fs * 0.5 + 16;
      const atHome = id !== 0 && !visitorsAt.has(id);
      const side = id === 0 ? -1 : atHome ? -1 : x < W / 2 ? -1 : 1;
      const gap = 22 * f.scale + 8;
      let bx = x + side * (gap + w / 2);
      if (bx - w / 2 < 4 || bx + w / 2 > W - 4) bx = x - side * (gap + w / 2); // no room: the other side
      bx = Math.max(w / 2 + 4, Math.min(W - w / 2 - 4, bx));
      const by = Math.max(fs + 6, Math.min(H - 8, headY));
      const tipX = bx - side * (w / 2); // the tail points back at the head
      const top = by - fs - 4;
      const bot = by + 8;
      const tail = side < 0 ? `M${f1(tipX)} ${f1(by - 6)}l9 3l-9 3` : `M${f1(tipX)} ${f1(by - 6)}l-9 3l9 3`;
      g.innerHTML = `<path class="bubble-bg" d="M${f1(bx - w / 2)} ${f1(top)}h${f1(w)}v${f1(bot - top)}h${f1(-w)}z${tail}"/><text x="${f1(bx)}" y="${f1(by + 2)}" font-size="${f1(fs)}">${text}</text>`;
      setTimeout(() => g.remove(), ms);
    },
    clearBubbles() {
      bubbles.textContent = '';
    },
    get size() {
      return { W, H };
    },
    setReducedMotion(v) {
      reduce = v;
    },
    kick,
  };
  t0 = performance.now();
  document.addEventListener('visibilitychange', kick);
  return api;
}
