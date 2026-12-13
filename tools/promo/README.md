# Promo tools: CrazyGames covers and preview videos

Everything is drawn or recorded from the game itself, using the stick-figure rig, the goods doodles and the bundled OFL fonts. The only requirements are the installed Google Chrome (driven headless over the DevTools protocol, no npm packages) and ffmpeg.

## Setup

Start a static server on the repo root, after `npm run build` for the videos:

```bash
python3 -m http.server 8731 --bind 127.0.0.1
```

Set `CHROME=/path/to/chrome` if Chrome isn't in /Applications.

## Covers

```bash
node tools/promo/covers.mjs <outDir> [A,B,C]
node tools/promo/contact.mjs <outDir> <outDir>/contact-sheet.png
```

`cover.html?c=A|B|C&w=…&h=…` draws one cover. The sizes are 1920×1080, 800×1200 and 800×800.

The rules the covers follow:
- the only text is the title
- no borders, icons or logos
- the top-left corner stays clear for the portal's "New" badge

The concepts:
- **A, The line-up:** nine smiling traders; the red pen circles the one with crossed fingers.
- **B, The handshake:** a deal at your counter, with crossed fingers behind the trader's back.
- **C, Night market:** the shadowed crowd's eyes are all on the lamplit liar. **Chosen.**

C carries the testers' tweaks:
- chunky, rim-lit crossed fingers set against the dark, out of sight of the trader taking the coin
- solid red title discs with cream numbers
- a warmer, bigger lamp glow
- fainter, lower awnings on the square and portrait covers
- brighter eyes in the crowd

To make the final contact sheet: `node tools/promo/contact.mjs <dir> <out.png> final` (it reads `cover-final-*.png`).

## Preview videos

1. `states.mjs <dir>` finds saved games for each moment. The engine's RNG is part of the state, so the browser replays exactly what Node found. The saves are:
   - `catch`: a count exposes a shifty rival's trick, and the night pays well.
   - `caught`: your cheat is caught and your name drops.
   - `final`: the last dawn of a level you win.
2. `record.mjs <dir> <clipsDir> <cssW> <cssH> <dpr>` plays them in the real build, with the SDK blocked and sound muted, and screencasts four clips. Use `1280 720 1.5` for 1920×1080 and `540 810 2` for 1080×1620.
3. `cut.mjs <clipsDir> <cover.png> <out.mp4> <W> <H> <crf> <spec>` holds the cover as the first frame, then dissolves into the clips.
   - The output is silent, 30 fps, yuv420p, with no speed-up.
   - The spec used for 0.1.0 is `1-catch:0.3:5.0,2-night:0:4.4,3-caught:0.2:6.6,4-win:0:3.0`, which gives 18.7 s.
   - To re-cut for another cover, rerun `cut.mjs` with that cover's PNG. The 0.1.0 previews open on `cover-final-*`, which is concept C.
