# crazygames-template

Starters for small HTML5 games on [CrazyGames](https://www.crazygames.com). All three share one CrazyGames layer:

| Starter | For | Demo | Build size |
| --- | --- | --- | --- |
| `starters/phaser` | 2D games: sprites, atlases, tweens, tilemaps, physics. **Default for 2D.** | "Coin Dash" with Boot, Preload, Menu, Game, Pause and GameOver scenes | ~1.5 MB (≈420 KB zipped) |
| `starters/three` | 3D games: low-poly, glTF models | "Robot Run" with a glTF robot, shadows and instanced scenery | ~0.65 MB (≈175 KB zipped) |
| `starters/vanilla` | Tiny canvas games, no engine | The same "Coin Dash" in plain canvas | ~22 KB |

```
src/cg.js            the one CrazyGames SDK wrapper, shared by every starter (import cg from '@cg')
starters/<engine>/   index.html, src/, public/assets/, CREDITS.md
scripts/             dev.mjs, build.mjs (Vite + upload checks), new-game.mjs, gen-demo-assets.mjs
vite.config.js       base './' (relative paths), public/ copied as-is, '@cg' alias
```

Requires Node 20.19+. Versions are pinned: Phaser 4.3.0, three 0.187.0, Vite 8.4.2. Everything is bundled locally, with no CDN.

```bash
npm install
npm run dev -- phaser      # or three / vanilla, on http://127.0.0.1:8080 (SDK 'local' mode, demo ads)
npm run build -- phaser    # dist/ + release/crazygames-template-phaser-0.1.0.zip
npm run build:all          # build and check every starter
npm run check -- three     # build + check, no zip
npm run preview -- three   # build, then serve dist/ (the exact upload)
```

---

## Choosing an engine

- **Phaser** for anything 2D: platformers, top-down, puzzle, idle, card games. You get the loader, atlases and spritesheets, animations, tweens, tilemaps (Tiled), arcade physics, input and sound out of the box. It costs about 1.2 MB of engine, which is fine against the 20 MB budget.
- **Three.js** for 3D. Keep it low-poly, and see the performance rules below. You build the game loop, UI (HTML overlay) and physics yourself, or add a small library.
- **Vanilla** only for very small canvas or DOM games where every KB matters. Nothing to learn, but nothing provided either.

## Start a new game

1. On GitHub, open `aiwilltakeourjobs/crazygames-template` and click **Use this template**, then **Create a new repository**. Set it to **Private** (see asset licensing) and name it after the game.
2. Clone it, then:
   ```bash
   npm install
   npm run new-game -- --engine phaser --name space-miner        # --title "Space Miner" is optional
   ```
   This moves `starters/phaser/*` to the repo root next to `src/cg.js`, deletes the other starters and template-only scripts, and sets the package name, `GAME_ID` and `<title>`. It keeps only that engine's dependency and refreshes the lockfile.
3. `npm run dev`, then replace the demo in `src/` with your game. Put assets in `public/assets/` and log each one in `CREDITS.md`.
4. `npm run build` and upload `release/<name>-<version>.zip`.

After `new-game`, the commands lose the engine argument: `npm run dev`, `npm run build`, `npm run check`, `npm run preview`.

---

## The CrazyGames layer: `src/cg.js`

```js
import cg from '@cg';

await cg.init({ gameId: 'my-game' }); // never throws; falls back when the SDK is missing or disabled
cg.loadingStart(); /* load */ cg.loadingStop();

cg.gameplayStart(); // on every entry into play (start, resume, revive, next level)
cg.gameplayStop();  // on every break (menu, pause, level end, game over); never on focus loss

const status = await cg.midgameAd({ onPause, onResume });  // 'finished'|'error'|'cooldown'|'unavailable'|'busy'
const ok = await cg.rewardedAd({ onPause, onResume, onLateReward }); // true only when the ad finished
await cg.hasAdblock();
cg.suspendAudioWhenHidden(() => myAudioContext); // suspend WebAudio while the tab is hidden

cg.onMuteChange((muted) => setMyAudioMuted(muted || myToggle)); // SDK muteAudio OR an ad playing
cg.save('progress', { level: 3 }); cg.load('progress', defaults);
cg.deviceType();   // 'desktop' | 'tablet' | 'mobile', from SDK systemInfo
cg.happytime();    // rare celebrations only
cg.reportProgress(45); cg.setContext({ level: 12 }); cg.clearContext();
cg.env;            // 'local' | 'crazygames' | 'disabled' | 'none'
cg.sdk;            // raw SDK (or null) for anything not wrapped
```

How each starter wires it:

| Hook | Phaser | Three.js / vanilla |
| --- | --- | --- |
| loadingStart/Stop | `Preload` scene `preload()` / `create()` | around the asset loads in `boot()` |
| gameplayStart | `Game.create` and the scene's `resume` event | `setState('playing')` |
| gameplayStop | scene `pause`, round end, `shutdown`; `Menu`/`GameOver` create | every other state |
| midgame ad | `GameOver`: Next level / Try again | level screen / game over: Next / Retry |
| rewarded ad | `GameOver`: "double coins" after a win | level screen: "double coins" |
| ad pause | `game.pause()` / `game.resume()` | Three: stop the render loop; vanilla: stop updates |
| mute | `game.sound.mute` (`sound.js`) | Three: `AudioListener.setMasterVolume`; vanilla: master GainNode |
| hidden tab | `cg.suspendAudioWhenHidden(() => game.sound.context)` in `sound.js` | `cg.suspendAudioWhenHidden(() => audio.context)` in `boot()` |
| late rewarded ad | `onLateReward` → `grantDouble()` in `GameOver` | `onLateReward` → `grantDouble()` |
| save | `progress.js` through `cg.save/load` | `cg.save/load` |

How it behaves in each place the game can run:

| Where | `cg.env` | Ads | Save goes to |
| --- | --- | --- | --- |
| CrazyGames | `crazygames` | real | `SDK.data` (synced to the account) |
| `localhost` / `127.0.0.1` | `local` | demo overlay | `SDK.data` (local) |
| `*.github.io` (skipped on purpose, so there is no 7 s wait) | `none` | none | `localStorage` |
| Any other domain | `disabled` (after the SDK's ~7 s wait) | none | `localStorage` |
| Offline, SDK blocked, or `?nosdk` | `none` | none | `localStorage` |

What the wrapper takes care of:

- **Ads:** they mute audio and call `onPause` only when `adStarted` fires. They call `onResume` exactly once at the end, whatever happened. `adError` is always passed (without it the SDK calls `adFinished`, which would pay out rewards for ads that never played). There's a client-side 3-minute midgame cooldown, which rewarded ads also reset, and a 20 s timeout for requests that never call back.
- **Late ads:** if `adStarted` doesn't arrive within that 20 s timeout (`init({ adTimeoutMs })`), the request resolves as `{ status: 'error', error: { code: 'timeout' } }`, and `onResume` runs so the game carries on. If the SDK then starts the ad anyway, `cg.js` mutes, calls `gameplayStop()` and calls `onPause` **again**. When that ad ends, it restores gameplay if it was running, unmutes and calls `onResume` again. So write `onPause`/`onResume` to pause whatever is on screen at that moment (game-wide), not only the screen that asked for the ad. **Reward rule:** a late rewarded ad that is watched to the end pays out through `hooks.onLateReward()`, at most once. Because the promise has already resolved `false`, this is the only way that reward can arrive. Without `onLateReward` a late ad pays nothing. A late `adError` never pays out. Grant the reward in one function that both paths call, and capture the amount when you ask for the ad.
- **Hidden tab:** Phaser only suspends audio on window blur, and inside the CrazyGames iframe or on a phone sent to the background that isn't always sent. `cg.suspendAudioWhenHidden(getContext)` suspends the `AudioContext` on `visibilitychange` → hidden. When the tab is visible again it resumes it, but only if cg isn't muted (site mute or an ad playing); otherwise it resumes on the unmute. It only resumes a context it suspended itself, so it never starts audio before the first-gesture unlock. Pass a getter for contexts created late. It returns a function that stops watching. Keep muting through a gain node as well (`onMuteChange`), because engines can resume the context on their own: Phaser resumes it 100 ms after the tab becomes visible, as an iOS fix, even while muted, and `game.sound.mute` keeps it silent then.
- **Gameplay events and the SDK throttle:** the SDK silently drops a `gameplayStart`/`gameplayStop`/`happytime` call made within **1 s** of the previous call of the same method. This isn't in the docs; it's in the SDK source. `cg.js` tracks the state the game is actually in and sends it to the SDK as soon as the throttle allows, so quick pause/resume toggles never leave CrazyGames out of sync.
- **Saves:** if `SDK.data` throws `dataModuleDisabled` (Progress Save not enabled at submission), the wrapper logs a loud error and falls back to localStorage instead of crashing.

Local testing flags: `?muteAudio=true`, `?disableChat=true`, `?useLocalSdk=true` (local mode on a LAN IP; run `npm run dev -- phaser --host` and open it on your phone), and `?nosdk`. Outside CrazyGames the demos expose `window.cgDebug` (`cgDebug.winLevel()` clears a level) and show an environment badge.

---

## Assets and licensing

- **Keep game repos private.** Most asset packs allow use *inside* a game but forbid redistributing the files themselves, and a public repo is redistribution.
- **Ship only what the game uses.** Copy individual files from a pack into `public/assets/`, not the whole pack. It keeps the build small, and you only ship what you've licensed and credited.
- **Log every third-party file in `CREDITS.md`**: file(s), source URL, author and license. One row per pack or file group. Each starter ships one with the demo assets listed.
- **Licenses:**
  - **Kenney** (kenney.nl) assets are CC0: free for commercial use, no attribution required (crediting is still nice).
  - **CraftPix** and itch.io packs each come with their own license, and free and premium packs often differ. Read the license file in every download before using it.
  - **OpenGameArt** licenses vary per asset. CC-BY means you must credit the author, in `CREDITS.md` and in-game if the license asks.
  - Avoid **NC (non-commercial)** assets: these games earn ad revenue.
  - Avoid **CC-BY-SA / GPL** assets unless you're sure you can meet their share-alike terms.
  - Fonts: prefer SIL OFL (Google Fonts).
  - Never use ripped or "found" assets.
- **Formats:**
  - 2D: PNG atlases (TexturePacker "JSON Hash", or free tools like Free Texture Packer) and spritesheets with equal-size frames.
  - Audio: `.ogg`/`.mp3`, with `.wav` only for tiny blips.
  - 3D: `.glb` (binary glTF) with textures embedded or next to it.
- **Demo assets** are original and CC0, generated by `npm run assets:demo` (`scripts/gen-demo-assets.mjs`). `new-game` removes the generator. Replace the demo files with your own.

## 3D performance guidelines (4 GB Chromebook / mid-range phone)

The Three.js starter already does the first five.

1. **Cap devicePixelRatio**: 1.25 on low-end (mobile, ≤ 4 cores or ≤ 4 GB RAM), 1.75 otherwise. Rendering at DPR 3 costs 9× the pixels of DPR 1.
2. **MSAA only on capable devices** (`antialias: !lowEnd`).
3. **One shadow-casting light**: a directional light with a 512–1024 px map and a tight shadow camera around the play area. Only moving things cast shadows; the ground only receives.
4. **Adaptive quality**: if frames average slower than 40 fps for about 2 s of play, drop to DPR 1 and turn shadows off.
5. **Stop rendering during ads** (`renderer.setAnimationLoop(null)`). `setAnimationLoop` also pauses in background tabs.
6. **Low-poly and few draw calls.** Aim for < 100 draw calls and < 100k triangles on screen; the demo uses about 25 calls and 2k triangles. Use `InstancedMesh` for repeated props, and merge static scenery.
7. **Small textures**: 64–512 px, power-of-two, a shared atlas where possible. Set `colorSpace = SRGBColorSpace` on color maps. Avoid 2K/4K textures from asset stores; resize them.
8. **Cheap materials**: `MeshLambertMaterial` or `MeshStandardMaterial` without env maps. Avoid `MeshPhysicalMaterial`, transmission, many lights and post-processing.
9. **Reuse geometries and materials** across objects. Dispose of anything you replace (`geometry.dispose()`, `material.dispose()`, `texture.dispose()`).
10. **Check `renderer.info.render`** (calls, triangles) in the console during development.

---

## Build checks (`scripts/build.mjs`)

Vite builds the game into `dist/` with relative paths (`base: './'`). Your files in `public/` keep their paths (`public/assets/x.png` becomes `dist/assets/x.png`), and Vite's own JS and CSS go to `dist/bundle/`. The checker then scans **the final `dist/`**, including bundled engine code:

- **Fails on:**
  - absolute paths (`src="/..."`, `url(/...)`, `fetch('/...')`, loader calls)
  - any external URL except `https://sdk.crazygames.com/`
  - more than 50 MB, or more than 1500 files
  - no `index.html` at the root
- **Warns** over 20 MB (the mobile homepage limit, and conversion drops).
- **Allowlist:** strings inside libraries that look like URLs but are never fetched are allowed by exact match only, each checked by hand: XML namespaces, and Phaser's banner URL `https://phaser.io/`. If a new library version trips the check, read the match before allowlisting it.
- **Zip:** after the checks it zips `dist/` (with `index.html` at the zip root) using the system `zip`.

---

## CrazyGames submission checklist

### Basic Launch (7–21 day test)

- [ ] Ads are disabled and no SDK is required. The SDK still works and is harmless: ad requests return `adError` with `adsDisabled`, and the game continues.
- [ ] Initial download is **≤ 50 MB**, ideally **≤ 20 MB** (mobile homepage and conversion). `npm run build` reports it.
- [ ] **≤ 1500 files**, relative paths only, no external URLs besides the SDK. Enforced by the build.
- [ ] Runs in Chrome and Edge, and runs smoothly on a 4 GB Chromebook.
- [ ] Landscape is playable on desktop. If you claim mobile support: mouse, keyboard **and** touch all work.
- [ ] Physics and movement are frame-rate independent (test at 144/165 Hz).
- [ ] English is available, and the content is PEGI 12.
- [ ] No custom fullscreen button, no app-store links, no external ads.
- [ ] Long-press does not select text (`user-select: none` plus vendor prefixes).
- [ ] Mobile is detected from SDK `systemInfo`, not touch events (`cg.deviceType()`).
- [ ] iOS audio resumes on a `touchend`/`click` gesture.

### Full Launch (adds the SDK requirements)

- [ ] SDK integrated with `await SDK.init()`.
- [ ] New users land in gameplay **within 1 click**.
- [ ] `gameplayStart` on every playable state, including resume and revive. `gameplayStop` on menu, pause and level end, and **not** on focus loss.
- [ ] `settings.muteAudio` is respected through the settings listener, and it overrides the in-game toggle.
- [ ] Ads only through the SDK. Midgame ads only at natural breaks, at most 1 every 3 minutes.
- [ ] Pause and mute on `adStarted`. Resume on `adFinished` **or** `adError`. The game works with AdBlock.
- [ ] Rewarded ads (optional): no reward on `adError`, and not offered on every death.
- [ ] Progress uses the **Data module**, and **Progress Save, "Yes, using the Data Module"** is selected at submission (otherwise `dataModuleDisabled`). On CrazyGames, rely on the Data module only.
- [ ] Optional: `loadingStart/Stop`, `happytime` (sparingly), `reportGameCompletedPercentage`, `setGameContext`.
- [ ] Tested on the Developer Portal **Preview** tool (crazygames.com/preview).

### Store assets

- Covers: **1920×1080**, **800×1200**, **800×800**. Cover CTR decides promotion; aim for the top 20% of the category.
- Videos: two **15–20 s silent** gameplay clips, one **16:9** and one **2:3**.
- Keep source art and videos out of `public/`, which ships. A `marketing/` folder is ignored by the build.

### Exclusivity

- Opt in to the **2-month browser exclusivity** for **+50% revenue**. Don't publish the game on other web portals during that time. The GitHub Pages fallback is for your own testing only.

### What drives promotion

| Metric | Benchmark |
| --- | --- |
| Average playtime | 10+ minutes |
| D1 retention | 10–15% |
| Conversion | 80%+; load < 10 s, build < 20 MB |
| Cover CTR | top 20% of its category |

---

## Ad and gameplay-event rules (quick reference)

- **gameplayStart**: game start, resume, revive, next level. Any return to control.
- **gameplayStop**: main menu, pause, level-complete screen, game over, settings or shop overlays. Not on blur or focus loss. Each is throttled by the SDK to 1 call/s per method; `cg.js` handles it.
- **Midgame ad**: only at natural breaks, at most once per 3 minutes. Rewarded and preroll ads count toward that gap; too soon returns `adCooldown`.
- **On `adStarted`**: pause and mute. **On `adFinished` / `adError`**: unmute and continue. Never block the game on a failed ad.
- **`adError` codes**: `adsDisabled` (Basic Launch, Kids mode, offline), `unfilled`, `adblock`, `adCooldown`, `other`.
- **Rewarded**: reward only on `adFinished`. Optional, player-initiated, clearly labelled, not after every death.
- **AdBlock**: the game must stay fully playable. You may gate extras behind ads, but save progress, because disabling AdBlock usually means a reload.
- **Banners** (not used in the demos): only through `SDK.banner.requestBanner` into a visible container, refreshed at most every ~20 s.
- **Audio**: `settings.muteAudio` wins over everything.

SDK reference: <https://docs.crazygames.com/sdk/intro/>
