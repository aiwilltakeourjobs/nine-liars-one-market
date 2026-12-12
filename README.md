# 9 Liars, 1 Market

A year-long stick-figure trading race for [CrazyGames](https://www.crazygames.com). You and nine rivals with hidden personalities trade through 52 weekly rounds while weather and events move prices, cheating is allowed, and the stall fee keeps rising. Outlast everyone, or be the richest at the end of the year.

- Design: [`docs/DESIGN.md`](docs/DESIGN.md)
- Balance results: [`docs/BALANCE.md`](docs/BALANCE.md)
- Credits and licences: [`CREDITS.md`](CREDITS.md)

```bash
npm install
npm run dev                  # http://127.0.0.1:8080 (CrazyGames SDK in 'local' mode, demo ads); add ?muteAudio=true
npm test                     # rules, personalities, economy, saves, cg.js
npm run build                # dist/ + release/nine-liars-one-market-<version>.zip, with the upload checks
node tools/balance.mjs       # the balance simulator (see docs/BALANCE.md)
```

## Layout

```
src/core/      the rules, no DOM: data.js (tables + tuning), engine.js (the week), strategy.js (types), rng.js
src/ui/        scene (SVG market), figure (stick-figure rig), desk (panels), text (wording), icons
src/main.js    boot, screens, saves, ads, CrazyGames hooks
src/audio.js   music and sound made in code
src/cg.js      the CrazyGames SDK v3 wrapper from crazygames-template
tools/         balance.mjs, sweep.mjs, sim/bots.mjs
test/          node --test suites
```
