#!/usr/bin/env node
// Generates the starters' demo assets (original, CC0) with no dependencies:
//   starters/phaser/public/assets/sprites/demo-atlas.{png,json}   TexturePacker "JSON Hash" atlas
//   starters/phaser/public/assets/sprites/coin-spin.png           32x32 spritesheet, 8 frames
//   starters/{phaser,three}/public/assets/audio/*.wav             tiny 8-bit sound effects
//   starters/three/public/assets/models/robot.glb                 low-poly glTF 2.0 binary
//   starters/three/public/assets/textures/ground.png              64x64 tile
//
// You only need this to rebuild the demo art. Real games use their own packs
// (log them in CREDITS.md). `npm run new-game` deletes this script.

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = (rel, data) => {
  const p = path.join(ROOT, rel);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, data);
  console.log(`${rel}  ${data.length} B`);
};

// ---------------------------------------------------------------- PNG ----
const CRC = new Int32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c;
});
const crc32 = (buf) => {
  let c = -1;
  for (const b of buf) c = CRC[(c ^ b) & 255] ^ (c >>> 8);
  return (c ^ -1) >>> 0;
};
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function png(w, h, rgba) {
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w * 4 + 1)] = 0;
    rgba.copy(raw, y * (w * 4 + 1) + 1, y * w * 4, (y + 1) * w * 4);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

// A tiny supersampled rasteriser: shapes are drawn at SS x resolution.
const SS = 4;
function canvas(w, h) {
  const W = w * SS;
  const H = h * SS;
  const px = new Float32Array(W * H * 4);
  const hex = (c) => [parseInt(c.slice(1, 3), 16), parseInt(c.slice(3, 5), 16), parseInt(c.slice(5, 7), 16)];
  const put = (x, y, [r, g, b], a = 1) => {
    if (x < 0 || y < 0 || x >= W || y >= H) return;
    const i = (y * W + x) * 4;
    const ia = 1 - a;
    px[i] = r * a + px[i] * ia;
    px[i + 1] = g * a + px[i + 1] * ia;
    px[i + 2] = b * a + px[i + 2] * ia;
    px[i + 3] = a + px[i + 3] * ia;
  };
  const api = {
    shape(test, color, x0, y0, x1, y1) {
      const c = hex(color);
      for (let y = Math.floor(y0 * SS); y < Math.ceil(y1 * SS); y++)
        for (let x = Math.floor(x0 * SS); x < Math.ceil(x1 * SS); x++)
          if (test((x + 0.5) / SS, (y + 0.5) / SS)) put(x, y, c);
    },
    ellipse(cx, cy, rx, ry, color) {
      api.shape((x, y) => ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1, color, cx - rx, cy - ry, cx + rx, cy + ry);
    },
    circle(cx, cy, r, color) {
      api.ellipse(cx, cy, r, r, color);
    },
    rect(x, y, w, h, color) {
      api.shape(() => true, color, x, y, x + w, y + h);
    },
    poly(pts, color) {
      const xs = pts.map((p) => p[0]);
      const ys = pts.map((p) => p[1]);
      const inside = (x, y) => {
        let inn = false;
        for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
          const [xi, yi] = pts[i];
          const [xj, yj] = pts[j];
          if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inn = !inn;
        }
        return inn;
      };
      api.shape(inside, color, Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys));
    },
    // Downsample to 8-bit RGBA (premultiplied average, then un-premultiply).
    toRGBA() {
      const outBuf = Buffer.alloc(w * h * 4);
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++) {
          let r = 0, g = 0, b = 0, a = 0;
          for (let sy = 0; sy < SS; sy++)
            for (let sx = 0; sx < SS; sx++) {
              const i = ((y * SS + sy) * W + (x * SS + sx)) * 4;
              r += px[i] * px[i + 3];
              g += px[i + 1] * px[i + 3];
              b += px[i + 2] * px[i + 3];
              a += px[i + 3];
            }
          const o = (y * w + x) * 4;
          if (a > 0) {
            outBuf[o] = Math.round(r / a);
            outBuf[o + 1] = Math.round(g / a);
            outBuf[o + 2] = Math.round(b / a);
          }
          outBuf[o + 3] = Math.round((a / (SS * SS)) * 255);
        }
      return outBuf;
    },
  };
  return api;
}

// ---- Phaser atlas: player, enemy, chaser, heart -------------------------
{
  const frames = {};
  const c = canvas(176, 48);
  const add = (name, x, y, w, h) =>
    (frames[name] = {
      frame: { x, y, w, h },
      rotated: false,
      trimmed: false,
      spriteSourceSize: { x: 0, y: 0, w, h },
      sourceSize: { w, h },
    });

  // player: cyan blob with eyes (0,0,48,48)
  c.circle(24, 26, 20, '#1b9fc0');
  c.circle(24, 24, 19, '#3fe0ff');
  c.circle(17, 20, 5, '#ffffff');
  c.circle(31, 20, 5, '#ffffff');
  c.circle(18, 21, 2.5, '#10203a');
  c.circle(32, 21, 2.5, '#10203a');
  c.ellipse(24, 32, 6, 3, '#10203a');
  add('player', 0, 0, 48, 48);

  // enemy: red spiky ball (48,0,48,48)
  const spikes = [];
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    const r = i % 2 ? 14 : 22;
    spikes.push([72 + Math.cos(a) * r, 24 + Math.sin(a) * r]);
  }
  c.poly(spikes, '#c42d4a');
  c.circle(72, 24, 13, '#ff5470');
  c.rect(64, 19, 6, 3, '#2a0010');
  c.rect(74, 19, 6, 3, '#2a0010');
  add('enemy', 48, 0, 48, 48);

  // chaser: purple arrow pointing right (96,0,48,48)
  c.poly([[140, 24], [102, 6], [112, 24], [102, 42]], '#8a3fd1');
  c.poly([[134, 24], [106, 11], [114, 24], [106, 37]], '#c86bff');
  add('chaser', 96, 0, 48, 48);

  // heart (144,0,32,32)
  c.circle(153, 12, 7, '#ff5470');
  c.circle(167, 12, 7, '#ff5470');
  c.poly([[146.5, 14], [173.5, 14], [160, 28]], '#ff5470');
  add('heart', 144, 0, 32, 32);

  out('starters/phaser/public/assets/sprites/demo-atlas.png', png(176, 48, c.toRGBA()));
  const json = {
    frames,
    meta: { app: 'scripts/gen-demo-assets.mjs', image: 'demo-atlas.png', format: 'RGBA8888', size: { w: 176, h: 48 }, scale: '1' },
  };
  out('starters/phaser/public/assets/sprites/demo-atlas.json', Buffer.from(JSON.stringify(json, null, 1)));
}

// ---- Phaser spritesheet: 8-frame spinning coin, 32x32 each ------------
{
  const n = 8;
  const c = canvas(32 * n, 32);
  for (let i = 0; i < n; i++) {
    const sx = Math.max(0.12, Math.abs(Math.cos((i / n) * Math.PI)));
    const cx = i * 32 + 16;
    c.ellipse(cx, 16, 13 * sx, 13, '#b8860b');
    c.ellipse(cx, 16, 11 * sx, 11, '#ffd23f');
    if (sx > 0.4) c.ellipse(cx - 2 * sx, 13, 3 * sx, 5, '#fff4b0');
  }
  out('starters/phaser/public/assets/sprites/coin-spin.png', png(32 * n, 32, c.toRGBA()));
}

// ---- Three ground texture 64x64 ----------------------------------------
{
  const c = canvas(64, 64);
  c.rect(0, 0, 64, 64, '#4f9a5a');
  c.rect(0, 0, 32, 32, '#57a862');
  c.rect(32, 32, 32, 32, '#57a862');
  for (let i = 0; i < 40; i++) {
    const x = (i * 37) % 64;
    const y = (i * 53 + 11) % 64;
    c.rect(x, y, 1.5, 3, '#6fbf72');
  }
  out('starters/three/public/assets/textures/ground.png', png(64, 64, c.toRGBA()));
}

// ---------------------------------------------------------------- WAV ----
function wav(seconds, fn, rate = 22050) {
  const n = Math.floor(seconds * rate);
  const data = Buffer.alloc(n);
  for (let i = 0; i < n; i++) {
    const t = i / rate;
    const v = Math.max(-1, Math.min(1, fn(t, t / seconds)));
    data[i] = Math.round(128 + v * 100);
  }
  const h = Buffer.alloc(44);
  h.write('RIFF', 0);
  h.writeUInt32LE(36 + n, 4);
  h.write('WAVEfmt ', 8);
  h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20); // PCM
  h.writeUInt16LE(1, 22); // mono
  h.writeUInt32LE(rate, 24);
  h.writeUInt32LE(rate, 28);
  h.writeUInt16LE(1, 32);
  h.writeUInt16LE(8, 34);
  h.write('data', 36);
  h.writeUInt32LE(n, 40);
  return Buffer.concat([h, data]);
}
const sq = (p) => (p % 1 < 0.5 ? 1 : -1);
const sounds = {
  coin: wav(0.18, (t, k) => 0.5 * sq(t * (k < 0.4 ? 988 : 1319)) * (1 - k)),
  hit: wav(0.28, (t, k) => 0.6 * sq(t * (220 - 160 * k)) * (1 - k) * (Math.random() * 0.4 + 0.6)),
  win: wav(0.5, (t, k) => {
    const notes = [523, 659, 784, 1047];
    const f = notes[Math.min(3, Math.floor(k * 4))];
    return 0.45 * Math.sin(2 * Math.PI * f * t) * (1 - ((k * 4) % 1) * 0.6);
  }),
};
for (const [name, buf] of Object.entries(sounds)) {
  out(`starters/phaser/public/assets/audio/${name}.wav`, buf);
  out(`starters/three/public/assets/audio/${name}.wav`, buf);
}

// ---------------------------------------------------------------- GLB ----
// A little robot made of boxes. Origin at its feet, facing +Z, ~1.6 units tall.
{
  const parts = [
    // name, size [w,h,d], center [x,y,z], color
    ['LegL', [0.22, 0.45, 0.24], [-0.2, 0.225, 0], [0.18, 0.2, 0.28]],
    ['LegR', [0.22, 0.45, 0.24], [0.2, 0.225, 0], [0.18, 0.2, 0.28]],
    ['Body', [0.8, 0.6, 0.55], [0, 0.75, 0], [0.16, 0.55, 0.9]],
    ['Head', [0.6, 0.42, 0.5], [0, 1.27, 0], [0.86, 0.88, 0.92]],
    ['EyeL', [0.12, 0.1, 0.04], [-0.14, 1.3, 0.26], [0.05, 0.05, 0.08]],
    ['EyeR', [0.12, 0.1, 0.04], [0.14, 1.3, 0.26], [0.05, 0.05, 0.08]],
    ['Antenna', [0.05, 0.2, 0.05], [0, 1.58, 0], [0.5, 0.5, 0.55]],
    ['Bulb', [0.12, 0.12, 0.12], [0, 1.72, 0], [1.0, 0.82, 0.25]],
  ];
  const FACES = [
    // normal, 4 corners (unit cube, CCW seen from outside)
    [[1, 0, 0], [[1, -1, 1], [1, -1, -1], [1, 1, -1], [1, 1, 1]]],
    [[-1, 0, 0], [[-1, -1, -1], [-1, -1, 1], [-1, 1, 1], [-1, 1, -1]]],
    [[0, 1, 0], [[-1, 1, 1], [1, 1, 1], [1, 1, -1], [-1, 1, -1]]],
    [[0, -1, 0], [[-1, -1, -1], [1, -1, -1], [1, -1, 1], [-1, -1, 1]]],
    [[0, 0, 1], [[-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]]],
    [[0, 0, -1], [[1, -1, -1], [-1, -1, -1], [-1, 1, -1], [1, 1, -1]]],
  ];
  const pos = [];
  const nor = [];
  const idx = [];
  for (const [n, corners] of FACES) {
    const base = pos.length / 3;
    for (const c of corners) pos.push(c[0] * 0.5, c[1] * 0.5, c[2] * 0.5), nor.push(...n);
    idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  // One shared unit-cube mesh buffer; each part is a node with scale + translation.
  const posBuf = Buffer.from(new Float32Array(pos).buffer);
  const norBuf = Buffer.from(new Float32Array(nor).buffer);
  const idxBuf = Buffer.from(new Uint16Array(idx).buffer);
  const pad4 = (b) => (b.length % 4 ? Buffer.concat([b, Buffer.alloc(4 - (b.length % 4))]) : b);
  const bin = Buffer.concat([posBuf, norBuf, pad4(idxBuf)]);

  const gltf = {
    asset: { version: '2.0', generator: 'crazygames-template gen-demo-assets' },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ name: 'Robot', children: parts.map((_, i) => i + 1) }],
    meshes: [],
    materials: [],
    buffers: [{ byteLength: bin.length }],
    bufferViews: [
      { buffer: 0, byteOffset: 0, byteLength: posBuf.length, target: 34962 },
      { buffer: 0, byteOffset: posBuf.length, byteLength: norBuf.length, target: 34962 },
      { buffer: 0, byteOffset: posBuf.length + norBuf.length, byteLength: idxBuf.length, target: 34963 },
    ],
    accessors: [
      { bufferView: 0, componentType: 5126, count: 24, type: 'VEC3', min: [-0.5, -0.5, -0.5], max: [0.5, 0.5, 0.5] },
      { bufferView: 1, componentType: 5126, count: 24, type: 'VEC3' },
      { bufferView: 2, componentType: 5123, count: 36, type: 'SCALAR' },
    ],
  };
  parts.forEach(([name, size, center, color], i) => {
    gltf.materials.push({
      name,
      pbrMetallicRoughness: { baseColorFactor: [...color, 1], metallicFactor: 0, roughnessFactor: 0.75 },
      ...(name === 'Bulb' ? { emissiveFactor: [1, 0.7, 0.2] } : {}),
    });
    gltf.meshes.push({ name, primitives: [{ attributes: { POSITION: 0, NORMAL: 1 }, indices: 2, material: i }] });
    gltf.nodes.push({ name, mesh: i, translation: center, scale: size });
  });

  const json = Buffer.from(JSON.stringify(gltf));
  const jsonPadded = Buffer.concat([json, Buffer.alloc((4 - (json.length % 4)) % 4, 0x20)]);
  const header = Buffer.alloc(12);
  header.writeUInt32LE(0x46546c67, 0); // 'glTF'
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(12 + 8 + jsonPadded.length + 8 + bin.length, 8);
  const jh = Buffer.alloc(8);
  jh.writeUInt32LE(jsonPadded.length, 0);
  jh.writeUInt32LE(0x4e4f534a, 4); // JSON
  const bh = Buffer.alloc(8);
  bh.writeUInt32LE(bin.length, 0);
  bh.writeUInt32LE(0x004e4942, 4); // BIN
  out('starters/three/public/assets/models/robot.glb', Buffer.concat([header, jh, jsonPadded, bh, bin]));
}
