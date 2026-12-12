#!/usr/bin/env node
// Turn a fresh copy of the template into a single game.
//
//   npm run new-game -- --engine phaser --name my-game [--title "My Game"] [--skip-install]
//
// Engines: every folder in starters/ (phaser, three, vanilla). The script:
//   * moves starters/<engine>/{index.html, src/*, public/, CREDITS.md} to the repo root
//     (next to the shared src/cg.js) and deletes starters/
//   * sets the package name, GAME_ID and <title>, and keeps only the engine's dependency
//   * deletes the template-only scripts (this one and the demo-asset generator)
//   * runs npm install to refresh the lockfile (skip with --skip-install)
// It refuses to run twice, or if it would overwrite anything.

import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { ROOT, listStarters, parseArgs } from './lib.mjs';

const ENGINE_DEPS = { phaser: ['phaser'], three: ['three'], vanilla: [] };

const args = parseArgs();
const starters = listStarters();
const fail = (msg) => {
  console.error(`new-game: ${msg}`);
  process.exit(1);
};

if (!starters.length) fail('no starters/ folder: this repo is already a game.');
const engine = args.engine;
const name = args.name;
if (!engine || !name || engine === true || name === true) {
  fail(`usage: npm run new-game -- --engine ${starters.join('|')} --name my-game [--title "My Game"]`);
}
if (!starters.includes(engine)) fail(`unknown engine "${engine}". Available: ${starters.join(', ')}`);
if (!/^[a-z0-9][a-z0-9-]{1,60}$/.test(name)) fail('--name must be kebab-case: lowercase letters, digits and dashes (e.g. "space-miner").');
const title =
  typeof args.title === 'string' ? args.title : name.split('-').map((w) => w[0].toUpperCase() + w.slice(1)).join(' ');

const starterDir = path.join(ROOT, 'starters', engine);
const rel = (p) => path.relative(ROOT, p);

// ---- plan moves and make sure nothing gets overwritten -----------------------
const moves = [];
for (const entry of fs.readdirSync(starterDir)) {
  if (entry === 'src') {
    for (const f of fs.readdirSync(path.join(starterDir, 'src'))) {
      moves.push([path.join(starterDir, 'src', f), path.join(ROOT, 'src', f)]);
    }
  } else {
    moves.push([path.join(starterDir, entry), path.join(ROOT, entry)]);
  }
}
const clashes = moves.filter(([, to]) => fs.existsSync(to)).map(([, to]) => rel(to));
if (clashes.length) fail(`these already exist at the root, move them first: ${clashes.join(', ')}`);

// ---- do it ---------------------------------------------------------------------
for (const [from, to] of moves) {
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.renameSync(from, to);
  console.log(`moved   ${rel(from)} -> ${rel(to)}`);
}
fs.rmSync(path.join(ROOT, 'starters'), { recursive: true, force: true });
console.log('removed starters/');

const replaceIn = (file, re, value, what) => {
  const p = path.join(ROOT, file);
  if (!fs.existsSync(p)) return;
  const text = fs.readFileSync(p, 'utf8');
  if (!re.test(text)) return console.warn(`warning: could not set ${what} in ${file}`);
  fs.writeFileSync(p, text.replace(re, value));
  console.log(`set     ${what} in ${file}`);
};
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
replaceIn('src/config.js', /GAME_ID = '[^']*'/, `GAME_ID = '${name}'`, 'GAME_ID');
replaceIn('index.html', /<title>[^<]*<\/title>/, `<title>${esc(title)}</title>`, 'title');

const pkgPath = path.join(ROOT, 'package.json');
const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
pkg.name = name;
pkg.version = '0.1.0';
pkg.description = `${title}: an HTML5 game for CrazyGames (${engine}).`;
for (const s of ['new-game', 'build:all', 'assets:demo']) delete pkg.scripts[s];
const keep = new Set(ENGINE_DEPS[engine] ?? []);
for (const dep of Object.keys(pkg.dependencies ?? {})) if (!keep.has(dep)) delete pkg.dependencies[dep];
fs.writeFileSync(pkgPath, JSON.stringify(pkg, null, 2) + '\n');
console.log(`set     package.json name=${name}, dependencies=[${[...keep].join(', ')}]`);

const readmePath = path.join(ROOT, 'README.md');
if (fs.existsSync(readmePath)) {
  const readme = fs.readFileSync(readmePath, 'utf8');
  fs.writeFileSync(
    readmePath,
    `# ${title}\n\nA CrazyGames HTML5 game (${engine}), started from crazygames-template. ` +
      'The template notes below still apply; the parts about starters/ and `new-game` were for setup only.\n\n---\n\n' +
      readme,
  );
}

for (const f of ['scripts/gen-demo-assets.mjs', 'scripts/new-game.mjs']) {
  fs.rmSync(path.join(ROOT, f), { force: true });
  console.log(`removed ${f}`);
}

if (!args['skip-install']) {
  console.log('\nnpm install (refreshing the lockfile for the remaining dependencies)...');
  try {
    execFileSync(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['install'], { cwd: ROOT, stdio: 'inherit' });
  } catch {
    console.warn('npm install failed; run it yourself.');
  }
}

console.log(`
Done: "${title}" (${engine}).
Next:
  1. Replace the demo in src/ with your game; put assets in public/assets/ and log them in CREDITS.md.
  2. npm run dev      play on http://127.0.0.1:8080 (SDK in 'local' mode)
  3. npm run build    -> release/${name}-0.1.0.zip
  4. git add -A && git commit -m "Start ${name} from crazygames-template"`);
