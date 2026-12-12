#!/usr/bin/env node
// Dev server (Vite) on 127.0.0.1, so the CrazyGames SDK runs in 'local' mode.
//
//   npm run dev                      game repo: serve the game
//   npm run dev -- phaser            template: serve starters/phaser (also: three, vanilla)
//   npm run dev -- --port 3000
//   npm run dev -- --host 0.0.0.0    reach it from a phone; add ?useLocalSdk=true to the URL there

import { createServer } from 'vite';
import { CONFIG_FILE, parseArgs, pickStarter, useStarter } from './lib.mjs';

const args = parseArgs();
const starter = pickStarter(args);
useStarter(starter);

const server = await createServer({
  configFile: CONFIG_FILE,
  server: {
    ...(args.port ? { port: Number(args.port) } : {}),
    ...(args.host ? { host: args.host === true ? '0.0.0.0' : args.host } : {}),
  },
});
await server.listen();
console.log(`\n  ${starter ? `starter: ${starter}` : 'game'} (CrazyGames SDK runs in 'local' mode on 127.0.0.1/localhost)`);
server.printUrls();
if (args.host) console.log('  On other devices add ?useLocalSdk=true to the URL.');
