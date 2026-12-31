#!/usr/bin/env node
// Build (Vite) + lint the final output for CrazyGames uploads.
//
//   npm run build                    game repo: dist/ + release/<name>-<version>.zip
//   npm run build -- phaser          template: build starters/phaser (three, vanilla, ...)
//   npm run build:all                template: build + check every starter
//   npm run check [-- phaser]        build + check, no zip
//   npm run preview [-- phaser]      build, then serve dist/ on 127.0.0.1
//   npm run build:web                the GitHub Pages version in dist/: no CrazyGames SDK, no ads, no zip
//
// Checks run on dist/ (what you actually upload). Fails (exit 1) on absolute
// paths, external URLs other than the CrazyGames SDK, > 50 MB, > 1500 files,
// or a missing index.html. Warns on > 20 MB (mobile homepage / conversion).

import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { build, preview } from 'vite';
import { CONFIG_FILE, ROOT, listStarters, parseArgs, pickStarter, useStarter } from './lib.mjs';

const DIST = path.join(ROOT, 'dist');
const RELEASE = path.join(ROOT, 'release');

const web = process.argv.includes('--web'); // the GitHub Pages version may not contain the SDK at all
const ALLOWED_URL_PREFIXES = web ? [] : ['https://sdk.crazygames.com/'];

// Strings inside bundled libraries that look like URLs but are never fetched
// by the game (XML namespaces, spec references in error messages). Anything
// not listed here fails the build. Add to this list only after checking the
// string is not a network request.
const IGNORED_URL_PREFIXES = [
  'http://www.w3.org/', // XML/SVG namespace identifiers
  'https://www.w3.org/', // same
];
// Exact strings (not prefixes), each checked by hand.
const IGNORED_URLS = new Set([
  'https://phaser.io/', // Phaser Config.gameURL default: metadata for the console banner, never fetched
  'https://phaser.io', // Phaser console banner text
]);

const MB = 1024 * 1024;
const LIMITS = { warnBytes: 20 * MB, maxBytes: 50 * MB, maxFiles: 1500 };
const TEXT_EXT = new Set(['.html', '.htm', '.js', '.mjs', '.css', '.json', '.svg', '.xml', '.txt', '.webmanifest']);

const args = parseArgs();
const checkOnly = !!args.check;
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));

// ---------------------------------------------------------------------------

function walk(abs, rel, out) {
  const st = fs.statSync(abs);
  if (st.isDirectory()) {
    for (const name of fs.readdirSync(abs).sort()) {
      if (name === '.DS_Store' || name === '.gitkeep') continue;
      walk(path.join(abs, name), rel ? path.posix.join(rel, name) : name, out);
    }
  } else {
    out.push({ abs, rel, size: st.size });
  }
  return out;
}

// Remove comments so URLs in explanations don't trip the checks.
// Line comments: `//` not preceded by ':' (http://) or a quote ('//cdn...').
function stripComments(text, ext) {
  if (ext === '.html' || ext === '.htm' || ext === '.svg' || ext === '.xml') {
    text = text.replace(/<!--[\s\S]*?-->/g, (m) => m.replace(/[^\n]/g, ' '));
  }
  if (ext !== '.json') {
    text = text.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '));
    text = text.replace(/(^|[^:"'`\\])\/\/[^\n]*/g, (m, pre) => pre + ' '.repeat(m.length - pre.length));
  }
  return text;
}

const URL_RE = /(?:\b(?:https?|wss?):\/\/|(?<=["'`(=\s])\/\/(?=[a-z0-9-]+\.[a-z]))[^\s"'`)<>\\]+/gi;
const ABS_RES = [
  /\b(?:src|href|action|poster|data)\s*=\s*["']?\/(?!\/)/gi,
  /url\(\s*["']?\/(?!\/)/gi,
  /\b(?:import|from)\s*\(?\s*["'`]\/(?!\/)/g,
  /\b(?:fetch|URL|Audio|Worker|open)\s*\(\s*["'`]\/(?!\/)/g,
  /\.(?:src|href)\s*=\s*["'`]\/(?!\/)/g,
  /\b(?:load\.(?:image|atlas|spritesheet|audio|json|glb|gltf)|loadAsync|setPath)\s*\(\s*["'`][^"'`]*["'`]\s*,\s*["'`]\/(?!\/)/g,
];

function lineOf(text, index) {
  return text.slice(0, index).split('\n').length;
}

function scan(files) {
  const problems = [];
  for (const f of files) {
    const ext = path.extname(f.rel).toLowerCase();
    if (!TEXT_EXT.has(ext)) continue;
    // License texts that must ship unmodified next to their asset (e.g. a font's OFL.txt)
    // contain URLs as plain text; nothing loads them, so they are not scanned.
    if (/(^|\/)(OFL|LICEN[CS]E)[^/]*\.txt$/i.test(f.rel)) continue;
    const text = stripComments(fs.readFileSync(f.abs, 'utf8'), ext);

    for (const m of text.matchAll(URL_RE)) {
      let url = m[0];
      if (url.startsWith('//')) url = 'https:' + url;
      if (ALLOWED_URL_PREFIXES.some((p) => url.startsWith(p))) continue;
      if (IGNORED_URL_PREFIXES.some((p) => url.startsWith(p)) || IGNORED_URLS.has(m[0])) continue;
      problems.push(`${f.rel}:${lineOf(text, m.index)}  external URL: ${m[0].slice(0, 120)}`);
    }
    const absLines = new Set();
    for (const re of ABS_RES) {
      for (const m of text.matchAll(re)) {
        const line = lineOf(text, m.index);
        if (absLines.has(line)) continue; // one report per line is enough
        absLines.add(line);
        problems.push(`${f.rel}:${line}  absolute path: ${m[0].trim().slice(0, 80)}…  (use a relative path)`);
      }
    }
  }
  return problems;
}

const fmt = (b) => (b >= MB ? (b / MB).toFixed(2) + ' MB' : (b / 1024).toFixed(1) + ' KB');

function check(label) {
  const files = walk(DIST, '', []);
  const total = files.reduce((n, f) => n + f.size, 0);
  const errors = [];
  const warnings = [];
  if (!files.some((f) => f.rel === 'index.html')) errors.push('index.html missing at the root of dist/');
  if (files.length > LIMITS.maxFiles) errors.push(`${files.length} files > ${LIMITS.maxFiles} file limit`);
  if (total > LIMITS.maxBytes) errors.push(`${fmt(total)} > 50 MB initial download limit`);
  else if (total > LIMITS.warnBytes) warnings.push(`${fmt(total)} > 20 MB: too big for the mobile homepage and hurts conversion`);
  errors.push(...scan(files));

  console.log(`\n[${label}] Files: ${files.length} / ${LIMITS.maxFiles}`);
  console.log(`[${label}] Size:  ${fmt(total)}  (mobile homepage <= 20 MB, hard limit 50 MB)`);
  const biggest = [...files].sort((a, b) => b.size - a.size).slice(0, 5);
  console.log(`[${label}] Largest: ` + biggest.map((f) => `${f.rel} ${fmt(f.size)}`).join(', '));
  for (const w of warnings) console.log(`WARN  ${w}`);
  for (const e of errors) console.log(`FAIL  ${e}`);
  if (!errors.length) console.log(`OK    relative paths only, no external URLs${web ? ' at all' : ' besides the CrazyGames SDK'}`);
  return errors.length === 0;
}

function zip(label) {
  fs.mkdirSync(RELEASE, { recursive: true });
  const suffix = label === 'game' ? '' : `-${label}`;
  const zipPath = path.join(RELEASE, `${pkg.name}${suffix}-${pkg.version}.zip`);
  fs.rmSync(zipPath, { force: true });
  try {
    // index.html must be at the zip root, so zip from inside dist/.
    execFileSync('zip', ['-r', '-X', '-q', zipPath, '.', '-x', '*.DS_Store'], { cwd: DIST, stdio: 'inherit' });
  } catch (e) {
    console.log(`FAIL  could not run the system "zip" command (${e.message}). dist/ is ready to zip by hand.`);
    return false;
  }
  console.log(`Zip:   ${path.relative(ROOT, zipPath)} (${fmt(fs.statSync(zipPath).size)})`);
  return true;
}

async function buildOne(starter) {
  const label = starter || 'game';
  useStarter(starter);
  console.log(`\n=== building ${label} ===`);
  await build({ configFile: CONFIG_FILE, logLevel: 'warn', mode: web ? 'web' : 'production' });
  const ok = check(label);
  if (ok && !checkOnly && !args.preview && !web) return zip(label);
  return ok;
}

// ---------------------------------------------------------------------------

const targets = args.all ? (listStarters().length ? listStarters() : [null]) : [pickStarter(args)];
let ok = true;
for (const t of targets) ok = (await buildOne(t)) && ok;

if (!ok) {
  console.log('\nBuild check failed. Fix the problems above before uploading.');
  process.exit(1);
}

if (args.preview) {
  const server = await preview({ configFile: CONFIG_FILE });
  console.log('\nServing dist/ (the exact upload):');
  server.printUrls();
} else if (web) {
  console.log('\nWeb version ready in dist/. GitHub Pages publishes it when a pull request is merged.');
} else if (!checkOnly) {
  console.log('\nUpload the zip as an HTML5 game in the CrazyGames Developer Portal.');
}
