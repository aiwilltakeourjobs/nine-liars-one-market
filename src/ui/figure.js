// figure.js: the stick-figure rig. A figure is one SVG <g> with a few
// persistent paths (ink limbs, head, face, prop) whose `d` strings are
// rebuilt from joint angles each frame. Lines "boil": a small seeded wobble
// that re-rolls a few times a second, so the ink looks hand-drawn.
//
// Figure space: feet at (0, 0), head top near y = -104, facing +x.
// Angles are degrees from straight down; positive swings toward the facing side.

const NS = 'http://www.w3.org/2000/svg';
const rad = (d) => (d * Math.PI) / 180;

const L = { thigh: 24, shin: 23, upper: 19, fore: 18, body: 36, neck: 5, head: 11 };

export const POSES = {
  stand: { lean: 0, lA1: -12, lA2: -6, rA1: 12, rA2: 6, lL1: -6, lL2: 0, rL1: 6, rL2: 0, head: 0 },
  offer: { lean: 3, lA1: -10, lA2: -4, rA1: 75, rA2: 95, lL1: -6, lL2: 0, rL1: 6, rL2: 0, head: 4 },
  shrug: { lean: 0, lA1: -45, lA2: -150, rA1: 45, rA2: 150, lL1: -6, lL2: 0, rL1: 6, rL2: 0, head: -8 },
  cheer: { lean: -3, lA1: -150, lA2: -170, rA1: 150, rA2: 170, lL1: -10, lL2: 0, rL1: 10, rL2: 0, head: -6 },
  slump: { lean: 16, lA1: 4, lA2: 6, rA1: 8, rA2: 10, lL1: -4, lL2: 6, rL1: 4, rL2: 6, head: 22 },
  point: { lean: 2, lA1: -10, lA2: -4, rA1: 95, rA2: 95, lL1: -6, lL2: 0, rL1: 6, rL2: 0, head: 0 },
  wave: { lean: 0, lA1: -12, lA2: -6, rA1: 140, rA2: 175, lL1: -6, lL2: 0, rL1: 6, rL2: 0, head: -4 },
};

function lerpPose(a, b, k) {
  const o = {};
  for (const key of Object.keys(a)) o[key] = a[key] + (b[key] - a[key]) * k;
  return o;
}

/** A walking pose at phase p (radians). */
export function walkPose(p, carry = false) {
  const s = Math.sin(p);
  const c = Math.cos(p);
  return {
    lean: carry ? 14 : 4,
    lA1: carry ? -30 : -22 * s,
    lA2: carry ? -100 : -10 - 12 * Math.max(0, s),
    rA1: carry ? -25 : 22 * s,
    rA2: carry ? -95 : 10 + 12 * Math.max(0, -s),
    lL1: 26 * s,
    lL2: 30 * Math.max(0, -c) + 4,
    rL1: -26 * s,
    rL2: 30 * Math.max(0, c) + 4,
    head: carry ? 10 : 2,
  };
}

// Seeded wobble so each figure boils differently.
function wobbler(seed) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return ((s >>> 0) / 4294967296 - 0.5) * 2;
  };
}

function el(name, attrs) {
  const e = document.createElementNS(NS, name);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  return e;
}

const fmt = (n) => Math.round(n * 10) / 10;

/**
 * @param {{prop:string,color:string,name:string}} look
 * @param {number} seed
 */
export function createFigure(look, seed = 1) {
  const g = el('g', { class: 'fig' });
  const back = el('g', { class: 'fig-back' }); // props behind the body (backpack, sack, bundle)
  const ink = el('path', { class: 'fig-ink', fill: 'none' });
  const head = el('path', { class: 'fig-head' });
  const face = el('path', { class: 'fig-face', fill: 'none' });
  const front = el('g', { class: 'fig-front' });
  g.append(back, ink, head, face, front);
  const backPath = el('path', { class: 'fig-prop', fill: look.color });
  const frontPath = el('path', { class: 'fig-prop', fill: look.color });
  const frontInk = el('path', { class: 'fig-ink thin', fill: 'none' });
  back.append(backPath);
  front.append(frontPath, frontInk);

  let rand = wobbler(seed);
  let jitter = [];
  const reroll = () => {
    jitter = Array.from({ length: 24 }, () => rand());
  };
  reroll();

  const fig = {
    el: g,
    look,
    x: 0,
    y: 0,
    scale: 1,
    facing: 1,
    pose: { ...POSES.stand },
    mood: 0, // trust -3..3 for the face
    carry: false,
    hidden: false,
    boil() {
      reroll();
    },
    reseed(s) {
      rand = wobbler(s);
      reroll();
    },
    render() {
      draw(fig);
    },
  };

  function seg(ax, ay, bx, by, j) {
    // A slightly bowed line from a to b.
    const mx = (ax + bx) / 2 + jitter[j % 24] * 1.2;
    const my = (ay + by) / 2 + jitter[(j + 7) % 24] * 1.2;
    return `M${fmt(ax)} ${fmt(ay)}Q${fmt(mx)} ${fmt(my)} ${fmt(bx)} ${fmt(by)}`;
  }

  function draw(f) {
    const p = f.pose;
    const dir = f.facing;
    const ang = (a) => [Math.sin(rad(a)) * dir, Math.cos(rad(a))];
    // Hip, then body up along -lean.
    const hip = [0, -(L.thigh + L.shin) + 2];
    const [bx, by] = ang(180 - p.lean);
    const neck = [hip[0] + bx * L.body, hip[1] + by * L.body];
    const sh = [neck[0], neck[1] + 3];
    const [hx, hy] = ang(180 - p.lean - p.head * 0.5);
    const hc = [neck[0] + hx * (L.neck + L.head), neck[1] + hy * (L.neck + L.head)];
    const limb = (start, a1, a2, l1, l2) => {
      const [x1, y1] = ang(a1);
      const knee = [start[0] + x1 * l1, start[1] + y1 * l1];
      const [x2, y2] = ang(a1 + a2);
      const end = [knee[0] + x2 * l2, knee[1] + y2 * l2];
      return [knee, end];
    };
    const [lk, lf] = limb(hip, p.lL1, p.lL2, L.thigh, L.shin);
    const [rk, rf] = limb(hip, p.rL1, p.rL2, L.thigh, L.shin);
    const [le, lh] = limb(sh, p.lA1 + p.lean, p.lA2, L.upper, L.fore);
    const [re, rh] = limb(sh, p.rA1 + p.lean, p.rA2, L.upper, L.fore);
    f.joints = { hip, neck, hc, lh, rh, lf, rf, sh };

    ink.setAttribute(
      'd',
      [
        seg(hip[0], hip[1], neck[0], neck[1], 0),
        seg(hip[0], hip[1], lk[0], lk[1], 1),
        seg(lk[0], lk[1], lf[0], lf[1], 2),
        seg(hip[0], hip[1], rk[0], rk[1], 3),
        seg(rk[0], rk[1], rf[0], rf[1], 4),
        seg(sh[0], sh[1], le[0], le[1], 5),
        seg(le[0], le[1], lh[0], lh[1], 6),
        seg(sh[0], sh[1], re[0], re[1], 7),
        seg(re[0], re[1], rh[0], rh[1], 8),
        // little feet
        `M${fmt(lf[0])} ${fmt(lf[1])}l${fmt(4 * dir)} 0`,
        `M${fmt(rf[0])} ${fmt(rf[1])}l${fmt(4 * dir)} 0`,
      ].join(''),
    );
    // Head: a wobbly circle.
    const r = L.head;
    let d = '';
    for (let i = 0; i <= 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const rr = r + jitter[(i + 3) % 24] * 0.6;
      const x = hc[0] + Math.cos(a) * rr;
      const y = hc[1] + Math.sin(a) * rr;
      d += i ? `L${fmt(x)} ${fmt(y)}` : `M${fmt(x)} ${fmt(y)}`;
    }
    head.setAttribute('d', d + 'Z');
    face.setAttribute('d', faceD(hc, dir, f.mood, p.head));
    drawProp(f, hc, sh, neck, hip, lh, rh, dir);
  }

  function faceD(hc, dir, mood, tilt) {
    const ex = hc[0] + 3.5 * dir;
    const ey = hc[1] - 2 + tilt * 0.05;
    let d = `M${fmt(ex - 3)} ${fmt(ey)}h.6M${fmt(ex + 2)} ${fmt(ey)}h.6`;
    const mx = ex - 0.5;
    const my = ey + 5.5;
    if (mood >= 2) d += `M${fmt(mx - 4)} ${fmt(my - 1)}Q${fmt(mx)} ${fmt(my + 4)} ${fmt(mx + 4)} ${fmt(my - 1)}`;
    else if (mood === 1) d += `M${fmt(mx - 3)} ${fmt(my)}Q${fmt(mx)} ${fmt(my + 2.2)} ${fmt(mx + 3)} ${fmt(my)}`;
    else if (mood === 0) d += `M${fmt(mx - 3)} ${fmt(my + 0.5)}h6`;
    else if (mood === -1) d += `M${fmt(mx - 3)} ${fmt(my + 1.5)}Q${fmt(mx)} ${fmt(my - 0.8)} ${fmt(mx + 3)} ${fmt(my + 1.5)}`;
    else d += `M${fmt(mx - 3.5)} ${fmt(my + 2)}Q${fmt(mx)} ${fmt(my - 2)} ${fmt(mx + 3.5)} ${fmt(my + 2)}M${fmt(ex - 4)} ${fmt(ey - 4)}l3 1.6M${fmt(ex + 4)} ${fmt(ey - 4)}l-3 1.6`;
    return d;
  }

  function drawProp(f, hc, sh, neck, hip, lh, rh, dir) {
    let bd = '';
    let fd = '';
    let fi = '';
    const behind = -dir;
    switch (look.prop) {
      case 'scarf':
        fd = `M${fmt(neck[0] - 5)} ${fmt(neck[1] - 1)}h10l-1 4h-8zM${fmt(neck[0] + 2 * behind)} ${fmt(neck[1] + 2)}l${fmt(8 * behind)} 10l${fmt(3 * behind)} -2l${fmt(-6 * behind)} -9z`;
        break;
      case 'cane':
        fi = `M${fmt(rh[0])} ${fmt(rh[1])}L${fmt(rh[0] + 2 * dir)} 0M${fmt(rh[0])} ${fmt(rh[1])}q${fmt(4 * dir)} -5 ${fmt(7 * dir)} 0`;
        fd = `M${fmt(rh[0] - 1.5)} ${fmt(rh[1] + 6)}h3v4h-3z`;
        break;
      case 'backpack': {
        const bx = sh[0] + 4 * behind;
        bd = `M${fmt(bx)} ${fmt(sh[1] + 2)}h${fmt(9 * behind)}v20h${fmt(-9 * behind)}z`;
        fi = `M${fmt(bx + 2 * behind)} ${fmt(sh[1] + 9)}h${fmt(5 * behind)}`;
        break;
      }
      case 'apron':
        fd = `M${fmt(neck[0] - 3)} ${fmt(neck[1] + 8)}h6l3 ${fmt(hip[1] - neck[1] + 6)}h-12z`;
        break;
      case 'glasses': {
        const ex = hc[0] + 3.5 * dir;
        const ey = hc[1] - 2;
        fi = `M${fmt(ex - 5.5)} ${fmt(ey)}a2.6 2.6 0 1 0 5.2 0a2.6 2.6 0 1 0 -5.2 0M${fmt(ex - 0.3)} ${fmt(ey)}h1M${fmt(ex + 0.7)} ${fmt(ey)}a2.6 2.6 0 1 0 5.2 0a2.6 2.6 0 1 0 -5.2 0`;
        fd = `M${fmt(ex - 5.5)} ${fmt(ey)}a2.6 2.6 0 1 0 5.2 0a2.6 2.6 0 1 0 -5.2 0M${fmt(ex + 0.7)} ${fmt(ey)}a2.6 2.6 0 1 0 5.2 0a2.6 2.6 0 1 0 -5.2 0`;
        break;
      }
      case 'pipe': {
        const mx = hc[0] + 5 * dir;
        const my = hc[1] + 4;
        fi = `M${fmt(mx)} ${fmt(my)}l${fmt(7 * dir)} 2`;
        fd = `M${fmt(mx + 6 * dir)} ${fmt(my + 2)}h${fmt(4 * dir)}v-5h${fmt(-4 * dir)}z`;
        break;
      }
      case 'umbrella':
        fi = `M${fmt(lh[0])} ${fmt(lh[1] - 22)}L${fmt(lh[0])} ${fmt(lh[1] + 8)}q0 3 ${fmt(-3 * dir)} 3`;
        fd = `M${fmt(lh[0])} ${fmt(lh[1] - 24)}l3.5 16h-7z`;
        break;
      case 'sack': {
        const bx = sh[0] + 3 * behind;
        bd = `M${fmt(bx)} ${fmt(sh[1] - 4)}q${fmt(16 * behind)} -6 ${fmt(16 * behind)} 10q0 12 ${fmt(-12 * behind)} 12q${fmt(-6 * behind)} -10 ${fmt(-4 * behind)} -22z`;
        break;
      }
      case 'bowtie':
        fd = `M${fmt(neck[0])} ${fmt(neck[1] + 3)}l-5 -3v6zM${fmt(neck[0])} ${fmt(neck[1] + 3)}l5 -3v6z`;
        break;
      case 'pencil': {
        const px = hc[0] - 7 * dir;
        const py = hc[1] - 8;
        fd = `M${fmt(px)} ${fmt(py)}l${fmt(-10 * dir)} -4l1 -2.4l${fmt(10 * dir)} 4z`;
        break;
      }
    }
    if (f.carry) {
      // The folded stall on their back, awning colour showing.
      const bx = sh[0] + 4 * behind;
      bd += `M${fmt(bx)} ${fmt(sh[1] - 12)}h${fmt(16 * behind)}v30h${fmt(-16 * behind)}z`;
      fi += `M${fmt(bx)} ${fmt(sh[1] - 2)}h${fmt(16 * behind)}M${fmt(bx)} ${fmt(sh[1] + 8)}h${fmt(16 * behind)}M${fmt(bx + 4 * behind)} ${fmt(sh[1] - 12)}l${fmt(-3 * behind)} -10M${fmt(bx + 12 * behind)} ${fmt(sh[1] - 12)}l${fmt(3 * behind)} -10`;
    }
    backPath.setAttribute('d', bd || 'M0 0');
    frontPath.setAttribute('d', fd || 'M0 0');
    frontInk.setAttribute('d', fi || 'M0 0');
  }

  return fig;
}

/** Place and draw a figure: translate to (x, y), scale, facing. */
export function placeFigure(f) {
  f.el.setAttribute('transform', `translate(${fmt(f.x)} ${fmt(f.y)}) scale(${f.scale})`);
  f.el.style.display = f.hidden ? 'none' : '';
  f.render();
}

export { lerpPose };
