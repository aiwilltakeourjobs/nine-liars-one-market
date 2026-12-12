# Balance

How the numbers in `src/core/data.js` were chosen, and what they produce. Everything here comes from the headless simulator, which drives the same engine as the game:

```bash
node tools/balance.mjs                          # levels 1, 2, 3, 5, 10; 2000 runs per bot
node tools/balance.mjs --level 3 --n 5000       # one level, more runs
node tools/sweep.mjs --configs 150 --n 120      # random search over the tuning numbers
```

Runs use fixed seeds, and every bot plays the same seeds, so bot-to-bot differences are paired. Numbers below: **2000 runs per bot per level** (2026-12-12).

## The bots

They only use what a player can see: offers, prices, the forecast, faces (trust) and their own deal history. Never a hidden type.

| Bot | Plays |
| --- | --- |
| `smart` | The thoughtful player. Fair on decent offers; refuses anyone who has shorted it or frowns; sells into spikes, sells before forecast crashes, buys ahead of forecast rises; makes its weekly call to its friendliest rival; keeps cash for the fee. |
| `smartNoWeather` | `smart` without any market reading. |
| `fairWeather` | Fair to everyone (never refuses a cheater) and reads the weather. |
| `fair` | Fair to everyone on decent offers, keeps cash for the fee, nothing else. |
| `cheat` | Cheats every offer it can (fair when it can't short a single unit). |
| `tft` | Tit-for-tat: cheats whoever cheated it last. |
| `market` | Never trades with rivals; works the market on the forecast. |
| `smartCheat` | `smart`, but cheats rivals who have dealt fairly twice and still smile. |
| `careless` | Says yes to anything near fair, buys on a whim, never plans for the fee. |
| `idle` | Does nothing. |

## Results against the targets (CONCEPT §17)

### Level 1: First Spring (13 weeks, Honest, Shark, Echo, Hoarder)

| Bot | Win | Bankrupt | Mean worth (start 230) |
| --- | --- | --- | --- |
| smart | **62%** | 0% | 263 |
| smartNoWeather | 52% | 0% | 225 |
| smartCheat | 50% | 0% | 236 |
| tft | 22% | 1% | 172 |
| cheat | 20% | 8% | 146 |
| fairWeather | 10% | 1% | 167 |
| market | 8% | 0% | 126 |
| fair | 6% | 1% | 142 |
| careless | 1% | 15% | 80 |
| idle | 0% | 76% | 3 |

- **First rival bankruptcy:** median week **8**; in weeks 6–9 in **74%** of runs (target: around 6–9). A rival goes bankrupt in 100% of runs, usually the Honest, hunted by the Shark.
- The Shark is the richest rival in 95% of runs. That's intended for level 1: it's the villain to beat. Full years spread this out (below).

### Level 3: First Year (52 weeks, 9 rivals from 8 types)

| Bot | Win | Bankrupt | Median bankrupt week | Mean worth |
| --- | --- | --- | --- | --- |
| smart | **52%** | 28% | 44 | 445 |
| smartCheat | 18% | 69% | 39 | 144 |
| smartNoWeather | 13% | 71% | 44 | 50 |
| market | 9% | 87% | 35 | 67 |
| fairWeather | 5% | 92% | 31 | 33 |
| tft | 3% | 97% | 33 | 3 |
| fair | 1% | 99% | 29 | 1 |
| cheat | 0% | 100% | 27 | 0 |
| careless | 0% | **100%** | **24** | 0 |

| Target | Result |
| --- | --- |
| A thoughtful fair player wins 35–50% | **52%** (smart). Close; a real player will play less perfectly than the bot. |
| A careless player goes bankrupt by winter | **100%**, median week 24 (September). |
| No single dominant strategy | Smart beats every one-note strategy by a wide margin. Always-cheat never wins a year; market-only 9%; selective cheating (smartCheat) 18%. |
| Weather reading ≈ rival reading | Worth swing from the weather (smart − smartNoWeather) **395**; from reading rivals (smart − fairWeather) **411**. |
| 1–3 rival bankruptcies per season, 2–4 left in winter | 0.5 / 3.5 / 2.0 / 0.5 per season; **3.5** rivals left at the end. Spring and winter run light (see gaps). |
| No type is the richest rival in more than ~40% of years | Sniffer 29%, Hoarder 28%, Echo 18%, Stonewall 17%, Softie 8%, others ~0%. |

**Cheating, by hidden type** (coins made from deals with each type over a year; always-fair vs always-cheat):

| Type | Fair | Cheat | |
| --- | --- | --- | --- |
| The Honest | +22 | **+57** | cheating pays |
| The Dice | −18 | **+10** | cheating pays |
| The Whale (level 4) | +16 | **+25** | cheating pays |
| The Panic Seller (level 4) | +31 | +43 | cheating pays a little |
| The Softie | +37 | +35 | even |
| The Echo | +43 | +22 | fair pays |
| The Hoarder | +38 | −6 | fair pays |
| The Stonewall | +58 | **−47** | cheating loses |
| The Sniffer | −69 | **−46** | both lose: it exploits anyone who never hits back, and catches 80% of cheats |
| The Shark | −102 | −61 | just say No |

### Other levels

| Level | smart win | smart bankrupt | always-cheat win | careless bankrupt | Rivals left at the end | Weather / rival swing |
| --- | --- | --- | --- | --- | --- | --- |
| 2 Spring and Summer (26 wk) | 55% | 6% | 1% | 99% | 2.6 | 91 / 169 |
| 4 Big Spenders | 55% | 39% | 2% | 100% | 2.5 | 294 / 295 |
| 5 Loose Lips | 39% | 55% | 1% | 100% | 2.8 | 178 / 190 |
| 10 Hard Year | 47% | 50% | 1% | 100% | 2.6 | 254 / 254 |

Level 2's first rival bankruptcy is at median week 7. Levels 5 and 10 are meant to be harder: more bankruptcies for everyone, with wins more often by outlasting.

## What the tuning changed from the concept's starting numbers

1. **A caught cheat forfeits.** In the first runs, cheating won 96% of level 1 because a cheat that got caught still kept the rival's goods. Now a rival who catches you short keeps their whole side. That makes cheating pay only against types who rarely check (catch < ~1/3), exactly the concept's intent.
2. **You can't short a single unit.** Shorting "1 Herbs" delivered nothing at all, which was free money.
3. **Rivals play by the same rules among themselves.** Offscreen deals use the same catch odds and the same forfeit rule. Before this, Sharks either always starved or always won.
4. **One Shark per year** (two in most Hard Years). Drawing types with repeats gave 2–3 Sharks in over half of all years, and the whole market collapsed by midsummer in ~40% of runs.
5. **Deal sizes grow with the fee** (`12 + 3 × fee`), so trading matters all year. Rival income grows slower (`fee^0.6`), shrinks 30% in tense weeks, and a deep-winter fee squeeze (from week 40) keeps the endgame tight.
6. **Level 1 is gentler:** 3 visitors a day, rivals 10% more generous and trading less among themselves. Without that, even the smart bot lost worth over the spring and won only ~38%.
7. **The Hoarder** spends at most 3× the fee ahead of a spike; at full strength it was the richest rival 63% of the time. **The Echo** catches 40% (not 50%) and trades a little smaller; at 50% it was the richest 45–51% of the time.

## Known gaps

- **Spring and winter are light on bankruptcies** in full years (about 0.5 each, target 1–3); summer carries most (about 3.5). Winter still feels tight because the fee squeeze hits you too, but the rival row thins less than the concept hoped. Levers if testers want more: a bigger winter squeeze or a winter-only event.
- **Fair-minded rivals (Honest, Whale, Panic Seller) and the Dice almost never survive a full year,** and the Shark rarely does (≤2%). That is the game-theory story ("cheaters feed on the naive early, then struggle"), but it means the first card to flip is often the Honest. Testers may find that predictable.
- **Early wins are common in harder levels** (smart wins by outlasting everyone in 41% of Hard Year runs).
- The smart bot is a strong, consistent player. Human win rates will be lower, especially early on.
- The balance targets were checked with bots only. The coordinating session's tester rounds are the real check.
