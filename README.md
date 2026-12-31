# 9 Liars, 1 Market

**[▶ Play it free in your browser](https://aiwilltakeourjobs.github.io/nine-liars-one-market/)**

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

## Web version

https://aiwilltakeourjobs.github.io/nine-liars-one-market/ is this repo's `main` branch, built with `npm run build:web`: the same game without the CrazyGames SDK, ads or tracking. Progress is saved in the player's own browser.

To update it, merge a pull request to `main`; `.github/workflows/pages.yml` builds and publishes it in a minute or two. To see it first on your own computer: `npm run preview -- --web`.
