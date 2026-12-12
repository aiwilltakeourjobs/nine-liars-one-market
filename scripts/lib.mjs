// Shared helpers for the dev/build scripts.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const CONFIG_FILE = path.join(ROOT, 'vite.config.js');
const STARTERS = path.join(ROOT, 'starters');

/** Starters available in this checkout ([] in a game repo). */
export function listStarters() {
  if (!fs.existsSync(STARTERS)) return [];
  return fs
    .readdirSync(STARTERS)
    .filter((d) => fs.existsSync(path.join(STARTERS, d, 'index.html')))
    .sort();
}

/** Tiny argv parser: positional args plus --flag / --flag value. */
export function parseArgs(argv = process.argv.slice(2)) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const key = a.slice(2);
      const next = argv[i + 1];
      if (next !== undefined && !next.startsWith('--')) out[key] = argv[++i];
      else out[key] = true;
    } else out._.push(a);
  }
  return out;
}

/**
 * Which starter to run. In a game repo there are none: returns null (= repo root).
 * In the template, the engine must be named: `npm run dev -- phaser`.
 */
export function pickStarter(args) {
  const starters = listStarters();
  if (!starters.length) return null;
  const name = args.engine || args._[0];
  if (!name || !starters.includes(name)) {
    console.error(
      `${name ? `Unknown starter "${name}". ` : ''}Pick one: ${starters.map((s) => `npm run dev -- ${s}`).join('  |  ')}`,
    );
    process.exit(1);
  }
  return name;
}

export function useStarter(starter) {
  if (starter) process.env.STARTER = starter;
  else delete process.env.STARTER;
}
