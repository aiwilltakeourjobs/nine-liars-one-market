// cut.mjs <clipsDir> <cover.png> <out.mp4> <W> <H> <crf> <spec>
// spec: comma list of clip:from:to (seconds within each clip). The cover is the first frame
// (held 1 s), then a quick dissolve into each clip in turn. Silent, 30 fps, yuv420p.
import { readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
const [dir, cover, out, w, h, crf, spec] = process.argv.slice(2);
const FPS = 30;
const parts = [];
for (const item of spec.split(',')) {
  const [name, from, to] = item.split(':');
  const { t0, tEnd, frames } = JSON.parse(readFileSync(`${dir}/${name}/frames.json`, 'utf8'));
  // concat list: each frame held until the next one (the last until the clip's end)
  let list = '';
  frames.forEach((f, i) => {
    const next = i + 1 < frames.length ? frames[i + 1].t : tEnd;
    const start = i === 0 ? t0 : f.t;
    list += `file '${f.file}'\nduration ${Math.max(0.001, next - start).toFixed(4)}\n`;
  });
  list += `file '${frames.at(-1).file}'\n`;
  const lf = `${dir}/${name}/list.txt`;
  writeFileSync(lf, list);
  const seg = `${dir}/${name}-${w}x${h}.mp4`;
  execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', lf,
    '-vf', `fps=${FPS},trim=${from}:${to},setpts=PTS-STARTPTS,scale=${w}:${h}:flags=lanczos,format=yuv420p`,
    '-c:v', 'libx264', '-crf', '14', '-preset', 'medium', '-an', seg]);
  parts.push({ seg, dur: Number(to) - Number(from) });
}
// cover still
const coverSeg = `${dir}/cover-${w}x${h}.mp4`;
execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-loop', '1', '-t', '1.4', '-i', cover, '-vf', `scale=${w}:${h},fps=${FPS},format=yuv420p`, '-c:v', 'libx264', '-crf', '14', '-an', coverSeg]);
const all = [{ seg: coverSeg, dur: 1.4 }, ...parts];
const X = 0.3; // dissolve length
const inputs = all.flatMap((p) => ['-i', p.seg]);
let fc = '';
let prev = '[0:v]';
let off = 0;
for (let i = 1; i < all.length; i++) {
  off += all[i - 1].dur - X;
  const lab = i === all.length - 1 ? '[v]' : `[x${i}]`;
  fc += `${prev}[${i}:v]xfade=transition=fade:duration=${X}:offset=${off.toFixed(3)}${lab};`;
  prev = lab;
}
fc += '[v]scale=out_range=tv,format=yuv420p,setparams=range=tv[vo]';
execFileSync('ffmpeg', ['-loglevel', 'error', '-y', ...inputs, '-filter_complex', fc, '-map', '[vo]', '-color_range', 'tv',
  '-c:v', 'libx264', '-crf', crf, '-preset', 'slow', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', '-an', out]);
const total = all.reduce((a, p) => a + p.dur, 0) - X * (all.length - 1);
console.log(out, total.toFixed(2) + 's');
