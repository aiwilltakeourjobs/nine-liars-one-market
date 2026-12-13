// cover.js: CrazyGames cover art, drawn with the game's own stick-figure rig,
// goods doodles and fonts. cover.html?c=A|B|C&w=1920&h=1080
// Rules: no text but the title, no borders, the top-left corner kept clear
// (the portal's "New" badge sits there).
import { createFigure, POSES } from '../../src/ui/figure.js';
import { goodGlyph } from '../../src/ui/icons.js';
import { RIVAL_LOOKS, PLAYER_LOOK } from '../../src/core/data.js';

const q = new URLSearchParams(location.search);
const C = q.get('c') || 'A';
const W = Number(q.get('w') || 1920);
const H = Number(q.get('h') || 1080);
const svg = document.getElementById('c');
svg.setAttribute('width', W);
svg.setAttribute('height', H);
svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
const NS = 'http://www.w3.org/2000/svg';
const INK = '#23212b';
const RED = '#c0392b';
const PAPER = '#f3ead7';
const PAPER_HI = '#fbf6ea';
const GOLD = '#d4a017';
const f1 = (n) => Math.round(n * 10) / 10;

function el(name, attrs = {}, parent = svg) {
  const e = document.createElementNS(NS, name);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (parent) parent.appendChild(e);
  return e;
}
function raw(html, parent = svg) {
  const g = el('g', {}, parent);
  g.innerHTML = html;
  return g;
}
// Seeded wobble so every render is the same.
let seed = 7;
const rnd = () => {
  seed ^= seed << 13;
  seed ^= seed >>> 17;
  seed ^= seed << 5;
  return ((seed >>> 0) / 4294967296 - 0.5) * 2;
};

const defs = el('defs');
defs.innerHTML = `
  <filter id="grain" x="0" y="0" width="100%" height="100%">
    <feTurbulence type="fractalNoise" baseFrequency=".9" numOctaves="2" seed="3"/>
    <feColorMatrix values="0 0 0 0 .35  0 0 0 0 .28  0 0 0 0 .18  0 0 0 .07 0"/>
    <feComposite in2="SourceGraphic" operator="in"/>
  </filter>
  <radialGradient id="vig" cx=".5" cy=".5" r=".75">
    <stop offset=".55" stop-color="#e4d6b8" stop-opacity="0"/>
    <stop offset="1" stop-color="#c9b48a" stop-opacity=".55"/>
  </radialGradient>
  <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#9fd0f0"/><stop offset="1" stop-color="#e6f3f8"/>
  </linearGradient>
  <linearGradient id="night" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#151a33"/><stop offset=".7" stop-color="#2d3361"/><stop offset="1" stop-color="#3b4170"/>
  </linearGradient>
  <radialGradient id="lamp" cx=".5" cy=".5" r=".5">
    <stop offset="0" stop-color="#ffd98a" stop-opacity=".95"/>
    <stop offset=".45" stop-color="#f4b459" stop-opacity=".45"/>
    <stop offset="1" stop-color="#f4b459" stop-opacity="0"/>
  </radialGradient>
  <radialGradient id="lampWarm" cx=".5" cy=".5" r=".5">
    <stop offset="0" stop-color="#ffe3a3" stop-opacity="1"/>
    <stop offset=".35" stop-color="#ffc06a" stop-opacity=".62"/>
    <stop offset=".7" stop-color="#f29a4a" stop-opacity=".2"/>
    <stop offset="1" stop-color="#f29a4a" stop-opacity="0"/>
  </radialGradient>
  <radialGradient id="smallLamp" cx=".5" cy=".5" r=".5">
    <stop offset="0" stop-color="#ffcf73" stop-opacity=".55"/>
    <stop offset="1" stop-color="#ffcf73" stop-opacity="0"/>
  </radialGradient>`;

// ---------------------------------------------------------------------------
// Pieces

function paper({ rules = true, margin = true } = {}) {
  el('rect', { x: 0, y: 0, width: W, height: H, fill: PAPER });
  const step = Math.round(Math.min(W, H) / 13);
  if (rules) {
    let d = '';
    for (let y = step * 1.6; y < H; y += step) d += `M0 ${f1(y)}H${W}`;
    el('path', { d, stroke: '#c9d6e8', 'stroke-width': Math.max(2, step * 0.035), fill: 'none' });
  }
  if (margin) {
    const x = Math.round(Math.min(W, H) * 0.09);
    el('path', { d: `M${x} 0V${H}M${x + 7} 0V${H}`, stroke: '#d98c84', 'stroke-width': 2.5, fill: 'none', opacity: 0.8 });
  }
}
function finish({ vignette = true } = {}) {
  if (vignette) el('rect', { x: 0, y: 0, width: W, height: H, fill: 'url(#vig)' });
  el('rect', { x: 0, y: 0, width: W, height: H, fill: '#fff', filter: 'url(#grain)', opacity: 1 });
}

/** A hand-drawn loop around (cx, cy): a bit more than one turn, never closed neatly. */
function inkLoop(cx, cy, rx, ry, { color = RED, width = 10, turns = 1.15, tilt = -8, parent = svg } = {}) {
  const n = 40;
  let d = '';
  const a0 = -2.2;
  for (let i = 0; i <= n * turns; i++) {
    const a = a0 + (i / n) * Math.PI * 2;
    const grow = 1 + (i / n) * 0.06;
    const wob = 1 + Math.sin(i * 0.9) * 0.012;
    const x = Math.cos(a) * rx * grow * wob;
    const y = Math.sin(a) * ry * grow * wob;
    d += (i ? 'L' : 'M') + f1(x) + ' ' + f1(y);
  }
  return el('path', { d, transform: `translate(${f1(cx)} ${f1(cy)}) rotate(${tilt})`, stroke: color, 'stroke-width': width, fill: 'none', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }, parent);
}

/** The logo: ringed red 9 and 1 (the 1 with a base so it never reads as 7). */
function title(cx, cy, size, { lines = 2, ink = INK, halo = PAPER_HI, shadow = GOLD, ringColor = RED, numColor = RED, rot = -3, anchor = 'middle', disc = false } = {}) {
  const g = el('g', {});
  const rows = lines === 2 ? [['9', 'Liars,'], ['1', 'Market']] : [['9', 'Liars,', '1', 'Market']];
  const lh = size * 1.02;
  const built = [];
  rows.forEach((row, ri) => {
    const rg = el('g', {}, g);
    let x = 0;
    for (let i = 0; i < row.length; i++) {
      const part = row[i];
      if (part === '9' || part === '1') {
        const r = size * 0.43;
        const ng = el('g', { transform: `translate(${f1(x + r)} ${f1(-size * 0.33)})` }, rg);
        // halo behind the ring so it reads on any background
        if (disc) {
          // Solid red disc with a cream rim: reads on dark backgrounds at thumbnail size.
          el('ellipse', { cx: size * 0.03, cy: size * 0.04, rx: r * 1.06, ry: r * 1.14, fill: '#0b0d1c', opacity: 0.55, transform: 'rotate(-10)' }, ng);
          el('ellipse', { cx: 0, cy: 0, rx: r * 1.04, ry: r * 1.12, fill: ringColor, stroke: PAPER_HI, 'stroke-width': size * 0.055, transform: 'rotate(-10)' }, ng);
        } else {
          el('ellipse', { cx: 0, cy: 0, rx: r * 1.02, ry: r * 1.1, fill: halo, opacity: halo === 'none' ? 0 : 0.9 }, ng);
          inkLoop(0, 0, r * 0.98, r * 1.08, { color: ringColor, width: size * 0.075, turns: 1.12, tilt: -10, parent: ng });
        }
        if (part === '9') {
          el('text', { x: 0, y: size * 0.27, 'font-size': size * 0.82, 'text-anchor': 'middle', fill: numColor }, ng).textContent = '9';
        } else {
          const s = size * 0.031;
          el('path', { d: 'M5 9l6-5v24M5 28h12', transform: `translate(${f1(-11 * s)} ${f1(-16 * s)}) scale(${f1(s * 100) / 100})`, fill: 'none', stroke: numColor, 'stroke-width': 3.6, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }, ng);
        }
        x += r * 2 + size * 0.14;
      } else {
        const sh = el('text', { x: x + size * 0.04, y: size * 0.05, 'font-size': size, fill: shadow, opacity: shadow === 'none' ? 0 : 1 }, rg);
        sh.textContent = part;
        const t = el('text', { x, y: 0, 'font-size': size, fill: ink, stroke: halo, 'stroke-width': halo === 'none' ? 0 : size * 0.1, 'paint-order': 'stroke', 'stroke-linejoin': 'round' }, rg);
        t.textContent = part;
        x += t.getComputedTextLength() + size * 0.18;
      }
    }
    const w = x - size * 0.18;
    built.push({ rg, w, y: ri * lh });
  });
  const maxW = Math.max(...built.map((b) => b.w));
  for (const b of built) {
    const dx = anchor === 'middle' ? -b.w / 2 : anchor === 'end' ? -b.w : 0;
    b.rg.setAttribute('transform', `translate(${f1(dx)} ${f1(b.y)})`);
  }
  const totalH = (rows.length - 1) * lh;
  g.setAttribute('transform', `translate(${f1(cx)} ${f1(cy - totalH / 2 + size * 0.33)}) rotate(${rot})`);
  return { g, width: maxW, height: totalH + size };
}

/** Smooth a closed polyline path (M..L..Z) into a Catmull-Rom curve. */
function smoothClosed(d) {
  const pts = [...d.matchAll(/(-?[\d.]+) (-?[\d.]+)/g)].map((m) => [Number(m[1]), Number(m[2])]);
  if (pts.length > 2 && Math.hypot(pts[0][0] - pts.at(-1)[0], pts[0][1] - pts.at(-1)[1]) < 0.5) pts.pop();
  const n = pts.length;
  let out = `M${f1(pts[0][0])} ${f1(pts[0][1])}`;
  for (let i = 0; i < n; i++) {
    const p0 = pts[(i - 1 + n) % n], p1 = pts[i], p2 = pts[(i + 1) % n], p3 = pts[(i + 2) % n];
    const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6];
    const c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
    out += `C${f1(c1[0])} ${f1(c1[1])} ${f1(c2[0])} ${f1(c2[1])} ${f1(p2[0])} ${f1(p2[1])}`;
  }
  return out + 'Z';
}

const HEAD_K = 1.75; // cover figures get bigger heads so faces read at thumbnail size

/** A stick trader. Returns the figure plus a world-space joint helper. */
function trader(look, x, y, scale, { pose = 'stand', facing = 1, mood = 2, seedN = 1, parent = svg, cls = '', headK = HEAD_K } = {}) {
  const f = createFigure({ ...look, name: '' }, seedN);
  f.facing = facing;
  f.pose = { ...(POSES[pose] || pose) };
  f.mood = mood;
  f.render();
  f.el.setAttribute('transform', `translate(${f1(x)} ${f1(y)}) scale(${scale})`);
  if (cls) f.el.setAttribute('class', 'fig ' + cls);
  const head = f.el.querySelector('.fig-head');
  head.setAttribute('d', smoothClosed(head.getAttribute('d')));
  // Head and face in one group, scaled up about the head centre and lifted so the chin stays on the neck.
  const [hx, hy] = f.joints.hc;
  const up = (headK - 1) * 11 * 0.8;
  const hg = el('g', { transform: `translate(${f1(hx)} ${f1(hy - up)}) scale(${headK}) translate(${f1(-hx)} ${f1(-hy)})` }, null);
  f.el.insertBefore(hg, head);
  hg.append(head, f.el.querySelector('.fig-face'));
  f.headG = hg;
  // Props that sit on the head (glasses, pipe, pencil) move with it.
  if (['glasses', 'pipe', 'pencil'].includes(look.prop)) hg.append(f.el.querySelector('.fig-front'));
  parent.appendChild(f.el);
  const at = (j) => {
    if (j === 'hc') return [x + hx * scale, y + (hy - up) * scale];
    return [x + f.joints[j][0] * scale, y + f.joints[j][1] * scale];
  };
  return { f, at, scale, facing, x, y, headR: 11 * headK * scale };
}

/** Side-eye: lids half down, pupils slid sideways, a small smirk. Drawn in figure space. */
function shiftyFace(t, look = 1, { sweat = true } = {}) {
  const { f } = t;
  const [hx, hy] = f.joints.hc;
  const dir = f.facing;
  const ex = hx + 2.5 * dir;
  const ey = hy - 2.5;
  const g = el('g', {}, f.headG);
  let d = '';
  for (const ox of [-3.2, 3]) {
    d += `M${f1(ex + ox - 2.3)} ${f1(ey - 1)}h4.6`; // heavy lid
    d += `M${f1(ex + ox + look * 1.3)} ${f1(ey + 0.7)}h.4`; // pupil, slid
  }
  // smirk
  d += `M${f1(ex - 3.5)} ${f1(ey + 7)}Q${f1(ex + 0.5)} ${f1(ey + 8.5)} ${f1(ex + 4)} ${f1(ey + 5)}`;
  f.el.querySelector('.fig-face').setAttribute('d', '');
  el('path', { d, class: 'fig-face', fill: 'none', 'stroke-width': 2 }, g);
  if (sweat) el('path', { d: `M${f1(hx - 9 * dir)} ${f1(hy - 9)}q-2.2 3.5 0 4.8q2.2 -1.3 0 -4.8z`, fill: '#8fc7ea', stroke: INK, 'stroke-width': 1 }, g);
  return g;
}

/** Big eager smile with both eyes looking at us. */
function grin(t) {
  const { f } = t;
  const [hx, hy] = f.joints.hc;
  const dir = f.facing;
  const ex = hx + 2.5 * dir;
  const ey = hy - 2.5;
  f.el.querySelector('.fig-face').setAttribute('d', '');
  const d = `M${f1(ex - 3.6)} ${f1(ey)}h.5M${f1(ex + 2.8)} ${f1(ey)}h.5M${f1(ex - 4.5)} ${f1(ey + 4)}Q${f1(ex)} ${f1(ey + 10)} ${f1(ex + 4.5)} ${f1(ey + 4)}Z`;
  el('path', { d, class: 'fig-face', fill: PAPER_HI, 'stroke-width': 2 }, f.headG);
}

/** A good held up near a hand (world space). */
function goodAt(good, x, y, size) {
  return raw(`<g transform="translate(${f1(x)} ${f1(y)})">${goodGlyph(good, size / 24)}</g>`);
}

/** Crossed fingers behind a back, in world space: a hand with two fingers crossed. */
function crossedFingers(x, y, s, dir = 1, parent = svg, { rim = null, chunky = false } = {}) {
  const g = el('g', { transform: `translate(${f1(x)} ${f1(y)}) scale(${f1(s * dir * 100) / 100} ${f1(s * 100) / 100}) rotate(-8)` }, parent);
  const wOut = chunky ? 9.4 : 7.6;
  const wIn = chunky ? 5 : 3.6;
  const palm = 'M-8 0Q-8 -4 -4 -4H6Q9 -4 9 0V7Q9 12 4 12H-3Q-8 12 -8 7Z';
  if (rim) {
    // a warm rim of lamplight all round the hand, under the ink
    for (const d of ['M4 -1C4 -8 -1 -13 -4 -19', 'M-3 -1C-3 -8 2 -13 5 -18']) el('path', { d, fill: 'none', stroke: rim, 'stroke-width': wOut + 5, 'stroke-linecap': 'round', opacity: 0.95 }, g);
    el('path', { d: palm, fill: rim, stroke: rim, 'stroke-width': 7.4, 'stroke-linejoin': 'round', opacity: 0.95 }, g);
  }
  const finger = (d) => {
    el('path', { d, fill: 'none', stroke: INK, 'stroke-width': wOut, 'stroke-linecap': 'round' }, g);
    el('path', { d, fill: 'none', stroke: PAPER_HI, 'stroke-width': wIn, 'stroke-linecap': 'round' }, g);
  };
  finger('M4 -1C4 -8 -1 -13 -4 -19'); // middle, behind
  finger('M-3 -1C-3 -8 2 -13 5 -18'); // index, crossed over it
  // palm and folded fingers
  el('path', { d: palm, fill: PAPER_HI, stroke: INK, 'stroke-width': 2.4, 'stroke-linejoin': 'round' }, g);
  el('path', { d: 'M-8 3H-1M3 4h5M-6 8q3 1 6 0', fill: 'none', stroke: INK, 'stroke-width': 1.6, 'stroke-linecap': 'round' }, g);
  return g;
}

/** A market stall (awning + counter), feet of the counter at (x, y). */
function stall(x, y, w, h, color, { parent = svg, goods = [], dark = false } = {}) {
  const g = el('g', { transform: `translate(${f1(x)} ${f1(y)})` }, parent);
  const top = -h;
  const aw = h * 0.22;
  const ink = dark ? '#0f1122' : INK;
  const sw = Math.max(2, w * 0.018);
  el('path', { d: `M${f1(-w / 2 + 4)} ${f1(-h * 0.42)}V${f1(top + aw)}M${f1(w / 2 - 4)} ${f1(-h * 0.42)}V${f1(top + aw)}`, stroke: ink, 'stroke-width': sw, fill: 'none', 'stroke-linecap': 'round' }, g);
  const stripes = 6;
  let aw1 = '';
  for (let i = 0; i < stripes; i += 2) {
    const x0 = -w / 2 - 6 + ((w + 12) * i) / stripes;
    const x1 = -w / 2 - 6 + ((w + 12) * (i + 1)) / stripes;
    aw1 += `M${f1(x0 + 4)} ${f1(top)}L${f1(x1 + 3)} ${f1(top)}L${f1(x1)} ${f1(top + aw)}L${f1(x0)} ${f1(top + aw)}Z`;
  }
  el('path', { d: `M${f1(-w / 2 + 2)} ${f1(top)}H${f1(w / 2 + 3)}L${f1(w / 2 + 6)} ${f1(top + aw)}H${f1(-w / 2 - 6)}Z`, fill: dark ? '#262a4d' : PAPER_HI }, g);
  el('path', { d: aw1, fill: color, opacity: dark ? 0.55 : 0.85 }, g);
  let sc = `M${f1(-w / 2 - 6)} ${f1(top + aw)}`;
  const n = 5;
  for (let i = 0; i < n; i++) {
    const xx = -w / 2 - 6 + ((w + 12) * (i + 1)) / n;
    sc += `Q${f1(xx - (w + 12) / n / 2)} ${f1(top + aw + h * 0.08)} ${f1(xx)} ${f1(top + aw)}`;
  }
  el('path', { d: sc + 'Z', fill: color, opacity: dark ? 0.55 : 0.85 }, g);
  el('path', { d: `M${f1(-w / 2 + 2)} ${f1(top)}H${f1(w / 2 + 3)}L${f1(w / 2 + 6)} ${f1(top + aw)}` + sc.replace(/^M[^Q]+/, ''), stroke: ink, 'stroke-width': sw, fill: 'none', 'stroke-linejoin': 'round' }, g);
  // counter
  const ch = h * 0.42;
  el('path', { d: `M${f1(-w / 2)} ${f1(-ch)}H${f1(w / 2)}V0H${f1(-w / 2)}Z`, fill: dark ? '#1f2342' : '#f7efdc', stroke: ink, 'stroke-width': sw, 'stroke-linejoin': 'round' }, g);
  goods.forEach((good, i) => {
    const gx = -w / 2 + ((i + 0.5) * w) / goods.length;
    raw(`<g transform="translate(${f1(gx)} ${f1(-ch - h * 0.09)})">${goodGlyph(good, (h * 0.17) / 24)}</g>`, g);
  });
  return g;
}

// Nine distinct traders: the eight rival looks plus the umbrella one.
const LOOKS = RIVAL_LOOKS.slice(0, 9);
// The liar is the same character on every cover: pink bow tie.
const LIAR = { prop: 'bowtie', color: '#d6588f' };
const CROWD = LOOKS.filter((l) => l.prop !== 'bowtie');
const GOODS = ['wheat', 'fish', 'wool', 'cloth', 'herbs', 'spices', 'pearl', 'saffron', 'iron'];

// Top-left keep-out (the "New" badge): roughly 22% x 16% of the cover.
const KEEP = { w: W * 0.22, h: H * 0.16 };

// Poses (degrees from straight down; positive swings toward the facing side).
const OFFER = { lean: 2, lA1: -10, lA2: -6, rA1: 48, rA2: 42, lL1: -6, lL2: 0, rL1: 6, rL2: 0, head: -2 };
// Front arm offers, back arm tucked behind the hip.
const OFFER_HIDE = { lean: -3, lA1: -38, lA2: 58, rA1: 58, rA2: 32, lL1: -6, lL2: 0, rL1: 6, rL2: 0, head: -4 };
const SHAKE = { lean: 3, lA1: -10, lA2: -6, rA1: 72, rA2: 18, lL1: -6, lL2: 0, rL1: 6, rL2: 0, head: -2 };
const SHAKE_HIDE = { lean: 0, lA1: -38, lA2: 58, rA1: 72, rA2: 18, lL1: -6, lL2: 0, rL1: 6, rL2: 0, head: -4 };

function shape() {
  const portrait = H > W * 1.05;
  const square = !portrait && H > W * 0.8;
  return { portrait, square, wide: !portrait && !square };
}

/** Fingers crossed at the hidden hand (lh, behind the back). */
function hiddenHand(t, k = 0.75, parent = svg, opts = {}) {
  const [x, y] = t.at('lh');
  return crossedFingers(x - t.facing * t.scale * 5, y - t.scale * 3, t.scale * k, -t.facing, parent, opts);
}

// ---------------------------------------------------------------------------
// A: the line-up. Nine smiling traders against the ruled page (it doubles as
// a line-up height chart), each holding out a deal; one has crossed fingers
// behind its back, and the red pen has already found it.

function conceptA() {
  paper({ margin: false });
  const { portrait, square, wide } = shape();
  let rows;
  if (wide) rows = [{ n: 9, y: H * 1.0, s: H * 0.0047, x0: W * 0.035, x1: W * 0.965 }];
  else if (square) rows = [
    { n: 4, y: H * 0.85, s: H * 0.0031, x0: W * 0.04, x1: W * 0.96 },
    { n: 3, y: H * 1.08, s: H * 0.0039, x0: W * 0.06, x1: W * 0.94 },
  ];
  else rows = [
    { n: 4, y: H * 0.76, s: H * 0.0027, x0: W * 0.02, x1: W * 0.98 },
    { n: 3, y: H * 1.04, s: H * 0.0034, x0: W * 0.04, x1: W * 0.96 },
  ];
  const liarRow = rows.length - 1;
  const liarIdx = rows[liarRow].n === 9 ? 5 : 1;
  let k = 0;
  let liar = null;
  rows.forEach((r, ri) => {
    const layer = el('g', {});
    for (let i = 0; i < r.n; i++) {
      const x = r.x0 + ((r.x1 - r.x0) * (i + 0.5)) / r.n;
      const isLiar = ri === liarRow && i === liarIdx;
      const look = isLiar ? LIAR : CROWD[k % CROWD.length];
      const facing = isLiar ? -1 : x < W / 2 ? 1 : -1;
      const pose = isLiar ? OFFER_HIDE : { ...OFFER, rA1: OFFER.rA1 + ((i * 5) % 11) - 5, head: (i % 2) * 4 - 2 };
      const t = trader(look, x, r.y, r.s, { pose, facing, mood: 2, seedN: 11 + k * 7, parent: layer, headK: 1.5 });
      const [hx, hy] = t.at('rh');
      if (isLiar) {
        shiftyFace(t, facing);
        hiddenHand(t, 0.8, layer);
        goodAt('coins', hx + facing * r.s * 8, hy - r.s * 2, r.s * 21);
        liar = t;
      } else {
        grin(t);
        goodAt(GOODS[k % GOODS.length], hx + facing * r.s * 8, hy - r.s * 2, r.s * 21);
      }
      k++;
    }
  });
  // the red pen's verdict, around the liar
  const s = liar.scale;
  inkLoop(liar.x + s * 3, liar.y - s * 60, s * 42, s * 64, { width: Math.max(7, s * 2.2), tilt: -5 });
  if (wide) title(W * 0.55, H * 0.17, H * 0.155, { lines: 1, rot: -2 });
  else if (square) title(W * 0.55, H * 0.19, H * 0.145, { lines: 2, rot: -3 });
  else title(W * 0.54, H * 0.19, H * 0.13, { lines: 2, rot: -3 });
  finish();
}

// ---------------------------------------------------------------------------
// B: the handshake. A deal across your counter: big smiles both sides, and
// behind the trader's back, crossed fingers. The lane behind is full of
// traders, every one of them side-eyeing.

function conceptB() {
  el('rect', { x: 0, y: 0, width: W, height: H, fill: 'url(#sky)' });
  const { portrait, square, wide } = shape();
  // sun, top right (clear of the badge corner)
  const sr = Math.min(W, H) * 0.07;
  const sun = el('g', { transform: `translate(${f1(W * 0.9)} ${f1(H * (portrait ? 0.07 : 0.13))})` });
  el('circle', { r: sr, fill: '#f7d774', stroke: INK, 'stroke-width': Math.max(3, sr * 0.06) }, sun);
  let rays = '';
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    rays += `M${f1(Math.cos(a) * sr * 1.3)} ${f1(Math.sin(a) * sr * 1.3)}L${f1(Math.cos(a) * sr * 1.6)} ${f1(Math.sin(a) * sr * 1.6)}`;
  }
  el('path', { d: rays, stroke: INK, 'stroke-width': Math.max(3, sr * 0.06), 'stroke-linecap': 'round' }, sun);
  const laneY = portrait ? H * 0.56 : square ? H * 0.6 : H * 0.62;
  el('path', { d: `M0 ${f1(laneY - H * 0.1)}Q${f1(W * 0.25)} ${f1(laneY - H * 0.2)} ${f1(W * 0.55)} ${f1(laneY - H * 0.11)}T${W} ${f1(laneY - H * 0.14)}V${f1(laneY)}H0Z`, fill: '#c8d9a8', stroke: INK, 'stroke-width': 3, opacity: 0.75 });
  el('rect', { x: 0, y: laneY - H * 0.03, width: W, height: H, fill: '#efe3c6' });
  el('path', { d: `M0 ${f1(laneY - H * 0.03)}H${W}`, stroke: INK, 'stroke-width': 3, opacity: 0.5 });
  // the lane behind: stalls, each keeper side-eyeing the deal
  const nBack = wide ? 5 : 3;
  const sw = wide ? W * 0.17 : W * 0.3;
  const sh = sw * 0.95;
  const gap = (W - nBack * sw) / (nBack + 1);
  const backG = el('g', { opacity: 0.92 });
  for (let i = 0; i < nBack; i++) {
    const x = gap + sw / 2 + i * (sw + gap);
    const ts = sh / 160;
    const facing = x < W / 2 ? 1 : -1;
    const tr = trader(CROWD[(i + 2) % CROWD.length], x, laneY, ts, { pose: 'stand', facing, mood: 0, seedN: 30 + i, parent: backG });
    shiftyFace(tr, facing, { sweat: false });
    stall(x, laneY, sw * 0.92, sh, LOOKS[(i + 4) % 9].color, { parent: backG, goods: [GOODS[i % 9], GOODS[(i + 4) % 9]] });
  }
  // the deal
  const s = wide ? H * 0.0058 : square ? H * 0.0054 : H * 0.0045;
  const reach = (Math.sin((72 * Math.PI) / 180) * 19 + 18) * s;
  const feet = wide ? H * 1.03 : square ? H * 1.1 : H * 1.0;
  const you = trader(PLAYER_LOOK, W / 2 - reach * 1.02, feet, s, { pose: SHAKE, facing: 1, mood: 2, seedN: 5 });
  grin(you);
  const T = trader(LIAR, W / 2 + reach * 1.02, feet, s, { pose: SHAKE_HIDE, facing: -1, mood: 2, seedN: 99 });
  grin(T);
  hiddenHand(T, 0.95);
  // clasped hands
  const [ax, ay] = you.at('rh');
  const [bx, by] = T.at('rh');
  const mx = (ax + bx) / 2;
  const my = (ay + by) / 2;
  el('path', { d: `M${f1(mx - s * 7)} ${f1(my)}c0 -${f1(s * 6)} ${f1(s * 14)} -${f1(s * 6)} ${f1(s * 14)} 0s-${f1(s * 14)} ${f1(s * 6)} -${f1(s * 14)} 0z`, fill: PAPER_HI, stroke: INK, 'stroke-width': s * 2.2, 'stroke-linejoin': 'round' });
  el('path', { d: `M${f1(mx - s * 3)} ${f1(my - s * 9)}l-${f1(s * 2)} -${f1(s * 4)}M${f1(mx + s * 3)} ${f1(my - s * 9)}l${f1(s * 2)} -${f1(s * 4)}M${f1(mx)} ${f1(my - s * 10)}v-${f1(s * 4.5)}`, stroke: INK, 'stroke-width': s * 1.4, 'stroke-linecap': 'round' });
  // your counter across the bottom
  const cy = wide ? H * 0.9 : square ? H * 0.91 : H * 0.92;
  el('path', { d: `M-10 ${f1(cy)}H${W + 10}V${H + 10}H-10Z`, fill: '#f7efdc', stroke: INK, 'stroke-width': Math.max(4, H * 0.006) });
  el('path', { d: `M-10 ${f1(cy + (H - cy) * 0.35)}H${W + 10}`, stroke: '#d9c9a5', 'stroke-width': Math.max(3, H * 0.004) });
  if (wide) title(W * 0.53, H * 0.16, H * 0.15, { lines: 1, rot: -2 });
  else if (square) title(W * 0.5, H * 0.18, H * 0.14, { lines: 2, rot: -3 });
  else title(W * 0.5, H * 0.17, H * 0.13, { lines: 2, rot: -3 });
  finish({ vignette: false });
}

// ---------------------------------------------------------------------------
// C: night market. Dark lane, lanterns; traders in shadow with only their
// eyes showing, every one of them looking at the one in the lamplight, who
// smiles, holds out a coin, and crosses its fingers behind its back.

function conceptC() {
  el('rect', { x: 0, y: 0, width: W, height: H, fill: 'url(#night)' });
  const { portrait, square, wide } = shape();
  for (let i = 0; i < 80; i++) {
    const x = (((i * 397) % 1000) / 1000) * W;
    const y = (((i * 211) % 1000) / 1000) * H * 0.5;
    el('circle', { cx: f1(x), cy: f1(y), r: f1(1 + ((i * 7) % 3) * 0.7), fill: '#e8e3ff', opacity: 0.45 + ((i * 13) % 5) / 10 });
  }
  const mr = Math.min(W, H) * 0.06;
  el('path', { d: `M${f1(W * 0.9 + mr * 0.35)} ${f1(H * 0.09 - mr)}a${mr} ${mr} 0 1 0 0 ${2 * mr}a${mr * 0.78} ${mr * 0.78} 0 1 1 0 ${-2 * mr}z`, fill: '#f6efc9' });
  const laneY = H * 0.99;
  const nSt = wide ? 5 : 3;
  const sw = W / (nSt + 0.4);
  // On the small covers the stalls sit lower and fainter, clear of the two-line title.
  const sh = wide ? H * 0.46 : square ? H * 0.3 : H * 0.22;
  const stallBase = laneY - (wide ? H * 0.32 : square ? H * 0.24 : H * 0.26);
  for (let i = 0; i < nSt; i++) {
    const x = sw * 0.7 + i * sw;
    const g = stall(x, stallBase, sw * 0.86, sh, LOOKS[(i * 2) % 9].color, { dark: true });
    if (!wide) g.setAttribute('opacity', 0.55);
    el('circle', { cx: f1(x + sw * 0.4), cy: f1(stallBase - sh * 0.62), r: f1(sw * 0.16), fill: 'url(#smallLamp)' });
    el('circle', { cx: f1(x + sw * 0.4), cy: f1(stallBase - sh * 0.62), r: f1(Math.max(4, sw * 0.022)), fill: '#ffd98a' });
  }
  el('rect', { x: 0, y: stallBase, width: W, height: H, fill: '#1b1f3d' });
  const s = wide ? H * 0.0042 : square ? H * 0.0035 : H * 0.0034;
  const liarS = s * 1.4;
  const ps = s * 1.2; // the trader being dealt with, a step closer than the crowd
  // Liar left of centre, the deal partner on its right; the hidden hand points away into the dark.
  const cx = W * (wide ? 0.44 : square ? 0.36 : 0.33);
  const coinX = cx + liarS * 41;
  const px = coinX + ps * 40;
  // warm lamplight on the deal: centred between the liar's face and the coin
  const lx = cx + liarS * 30;
  const ly = laneY - liarS * 66;
  el('ellipse', { cx: f1(lx), cy: f1(ly), rx: f1(liarS * 150), ry: f1(liarS * 125), fill: 'url(#lampWarm)' });
  el('ellipse', { cx: f1(lx), cy: f1(laneY - liarS * 4), rx: f1(liarS * 85), ry: f1(liarS * 14), fill: 'url(#smallLamp)', opacity: 0.8 });
  const crowd = [];
  const nC = wide ? 9 : 7;
  for (let i = 0; i < nC; i++) {
    const side = i % 2 ? 1 : -1;
    const rank = Math.floor(i / 2);
    const x = cx + side * (liarS * 46 + rank * s * (wide ? 48 : 40));
    const y = laneY - (rank % 2 ? s * 16 : s * 2);
    if ((x > cx && x < px + s * 34) || x < -s * 25 || x > W + s * 25) continue;
    crowd.push({ x, y, look: CROWD[i % CROWD.length], rank });
  }
  crowd.sort((a, b) => a.y - b.y);
  const eyes = (t, facing) => {
    const [hx, hy] = t.f.joints.hc;
    const g = el('g', {}, t.f.headG);
    let brows = '';
    for (const ox of [-3.7, 3.7]) {
      const ex = hx + ox + facing * 1.2;
      el('ellipse', { cx: f1(ex), cy: f1(hy - 0.5), rx: 4.6, ry: 3.6, fill: '#fff3c4', opacity: 0.22 }, g);
      el('ellipse', { cx: f1(ex), cy: f1(hy - 0.5), rx: 3.2, ry: 2.4, fill: '#fffdf2' }, g);
      el('circle', { cx: f1(ex + facing * 1.5), cy: f1(hy - 0.1), r: 1.3, fill: '#0f1122' }, g);
      // narrowed lids: a dark band over the top of each eye
      el('path', { d: `M${f1(ex - 3.4)} ${f1(hy - 1.3)}h6.8v-2.2h-6.8z`, fill: '#0f1122' }, g);
      brows += `M${f1(ex - 2.7)} ${f1(hy - 3.8 + (ox * facing > 0 ? 0.9 : 0))}l5.4 ${ox * facing > 0 ? -0.9 : 0.9}`;
    }
    el('path', { d: brows, stroke: '#fffdf2', 'stroke-width': 1.1, 'stroke-linecap': 'round', fill: 'none' }, g);
  };
  for (const c of crowd) {
    const facing = c.x < cx ? 1 : -1;
    const t = trader(c.look, c.x, c.y, s, { pose: 'stand', facing, mood: 0, seedN: 50 + Math.round(c.x), cls: 'shade' });
    eyes(t, facing);
  }
  // the trader being dealt with: reaching for the coin, eyes on it, blind to the hand behind the liar's back
  const P = trader(CROWD[3], px, laneY, ps, { pose: { ...OFFER, rA1: 62, rA2: 30 }, facing: -1, mood: 0, seedN: 404, cls: 'shade' });
  eyes(P, -1);
  // the liar: back arm swung well behind, so the crossed fingers sit against the dark
  const T = trader(LIAR, cx, laneY, liarS, { pose: { ...OFFER_HIDE, lA1: -46, lA2: 40, lean: -2 }, facing: 1, mood: 2, seedN: 77 });
  grin(T);
  const [rx, ry] = T.at('rh');
  goodAt('coins', coinX, ry - liarS * 1, liarS * 18);
  hiddenHand(T, 1.05, svg, { rim: '#ffb347', chunky: true });
  const opts = { ink: PAPER_HI, halo: '#151a33', shadow: RED, ringColor: '#e2412f', numColor: PAPER_HI, disc: true };
  if (wide) title(W * 0.55, H * 0.17, H * 0.155, { ...opts, lines: 1, rot: -2 });
  else if (square) title(W * 0.53, H * 0.18, H * 0.14, { ...opts, lines: 2, rot: -3 });
  else title(W * 0.53, H * 0.17, H * 0.13, { ...opts, lines: 2, rot: -3 });
  void rx;
  finish({ vignette: false });
}

await document.fonts.load(`100px 'Gochi Hand'`);
await document.fonts.ready;
({ A: conceptA, B: conceptB, C: conceptC })[C]();
void KEEP;
void PLAYER_LOOK;
window.coverReady = true;
