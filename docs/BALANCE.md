# Balance

How the numbers in `src/core/data.js` were chosen, and what they produce. Everything here comes from the headless simulator, which drives the same engine as the game:

```bash
node tools/balance.mjs                          # levels 1, 2, 3, 5, 10; 2000 runs per bot
node tools/balance.mjs --level 3 --n 5000       # one level, more runs
node tools/sweep.mjs --configs 150 --n 120      # random search over the tuning numbers
```

Runs use fixed seeds, and every bot plays the same seeds, so bot-to-bot differences are paired. Numbers below: **2000 runs per bot per level** (2026-12-12).

## Round 5 (after tester round 3, the final round): fallible tells, duds that bite, a leader who's hunted

What testers asked for:
- **Risk ignored lane cheats:** the risk badge and the scene left out cheats against other stalls.
- **Tells were too reliable:** a shifty face meant a cheat almost every time.
- **Duds were near-free** on warm rivals.
- **The late game ran dry:** the levy never fired, there were empty days, and nothing targeted the leader.

The changes are in DESIGN.md. New targets:
- A shifty face on a High card hides a trick that counting finds about 65–75% of the time.
- A bot that only waters down warm rivals must not beat the smart bot.
- The levy visibly fires on a big leader.
- No empty days.

Numbers from `node tools/balance.mjs`, **2000 runs per bot per level** (2026-12-13). The tell, levy and empty-day figures come from 500 runs per level with the smart bot.

### Tuning

| Knob | Round 4 | Round 5 | Why |
| --- | --- | --- | --- |
| Guild levy | 2% of worth above 1.8× your start | 2% of your lead over the next stall, when leading by 10%+, from week 5 | Testers never saw the old one; now it fires 20–53% of weeks and gets its own line |
| Sharks vs the leader | – | visit ×1.3, always cheat you while you lead | Leader-targeting a player can see coming |
| Duds and warmth | a friendly rival barely noticed (×0.45) | a friendly rival notices at least ×0.6 (`waterFloor`) | Duds turn up in use |
| Duds per week | 0.32 × nose | 0.28 × nose | Keeps duds in use on everyone else |
| Duds caught: reputation | +2.5 | +1.8 | Same reason |
| Echo/Softie who finds duds | trust −2 | trust −2 and cheats you for 6 weeks | "Turns hard on you" |
| Fidget (shifty when fair) | Shark 0, others 0.05–0.15 | Shark 0.35, others 0.12–0.2 | Tells are fallible |
| Lane cheats in the odds | – | each night seen or heard of in the last 10 weeks counts against the crooked types | The risk badge uses what rivals do to others |
| Level 3 `genBonus` | −0.015 | −0.008 | Win rate back to ~50% |

### Results

| Level | smart win / top-2 / bust | smartHonest win | greedy | waterWarm | always cheat | market | Honest survives |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | 52% / 76% / 0% | 26% | 48% | – (1 method) | 1% | 9% | 86% |
| 2 | 53% / 73% / 4% | 30% | 31% | 48% | 0% | 6% | 68% |
| 3 | 51% / 65% / 15% | 24% | 10% | 39% | 0% | 1% | 48% |
| 5 | 46% / 56% / 30% | 24% | 7% | 36% | 0% | 1% | 47% |
| 10 | 45% / 51% / 41% | 26% | 12% | 36% | 0% | 4% | 32% |

- **Watering down warm rivals no longer pays:** `waterWarm` trails `smart` by 5–12 points.
- **The usual ordering holds:** selective cheating beats never cheating by 19–27 points, always-cheat collapses, and greedy loses in full years.

**Tells** (smart runs, offers before you answer):

| Level | Shifty + High: really cheating | Shifty + High: a count finds it | Any shifty face: cheating | Calm face: cheating |
| --- | --- | --- | --- | --- |
| 1 | 86% | 77% | 56% | 18% |
| 2 | 84% | 65% | 48% | 22% |
| 3 | 83% | 68% | 45% | 24% |
| 5 | 86% | 70% | 45% | 21% |
| 10 | 86% | 70% | 54% | 24% |

Counting a shifty High rival now finds a trick 65–70% of the time from level 2 (77% in level 1, where the Shark is a big share of visits). A shifty face on its own is about a coin flip.

**The late game:**

| Level | Leader at 2/3 loses | Leader by 30%+ loses | You (smart) led and lost | Levy fires (share of weeks) | Weeks with no rival offer* |
| --- | --- | --- | --- | --- | --- |
| 1 | 42% | 18% | 20% | 20% | 0% |
| 2 | 39% | 21% | 29% | 33% | 1% |
| 3 | 42% | 31% | 39% | 53% | 2% (5% late) |
| 5 | 43% | 30% | 40% | 45% | 3% (9% late) |
| 10 | 35% | 24% | 34% | 30% | 4% (12% late) |

\*On those days a buyer or peddler comes to town instead, so a day is never empty. They happen when the surviving rivals have nothing left to trade.

**Each way of cheating** (share of smart's cheats, L3 / L5 / L10):

| Method | Share | Caught |
| --- | --- | --- |
| Light sack | 37% / 21% / 24% | 13–15% |
| Watered down | 27% / 35% / 32% | 16–17% |
| Switcheroo | 35% / 35% / 38% | 22–24% |
| Pay you later | – / 8% / 5% | 20–21% |

- No method passes 38% from level 3 on.
- The single-method bots all win within a few points of each other.

**The risk shown still matches what happens** for every method and band (Low 17–24% caught, Medium 33–42%, High 60–77%).

**Shop:** `smartShop` now matches or beats `smart` (L2 58 vs 53, L3 63 vs 51, L5 48 vs 46, L10 44 vs 45), because upgrades no longer cost worth.

### Known gaps (round 5)

- **Counting:** still slightly net-negative for the bot (`smartNoInspect` +3–9 points). A player who counts only shifty-and-High rivals does better than the bot's rule.
- **Level 10:** smart goes bust in 41% of runs. It's the top level.
- **Late empty days in long levels:** they get a town trader, not a rival offer. A rival-funded "restock" would fix it but changes the economy.
- **Leaders still lose a little more than the target band** when their lead is small.

---

## Round 4 (after tester round 2): a live late game, a reputation that bites

What testers asked for:
- **The late game was dead:** the leader ran away.
- **Reputation never bit:** you stayed "Spotless" after 15 cheats.
- **Cheats were lopsided:** watered down dominated and the cues were 100% reliable.
- **The trust readout lied.**
- **The Honest always died first.**

The changes are in DESIGN.md §3. New targets:
- In long levels, the leader at 2/3 of the season still loses a meaningful share of runs (about 20–35%).
- Every way to cheat sees real use, and no method takes more than ~60% of the smart bot's cheats.
- Keep round 3's shape: selective cheating beats never cheating, always-cheat collapses, the market supports.

Numbers from `node tools/balance.mjs`, **2000 runs per bot per level** (2026-12-13).

### Tuning

| Knob | Round 3 | Round 4 | Why |
| --- | --- | --- | --- |
| `genShift` | −0.07 | −0.02 | Everything below makes a good player earn less; this brings wins back to about 50% |
| Level 1 / level 3 `genBonus` | −0.05 / 0 | −0.09 / −0.015 | The surviving Honest starves the Sharks, which made these two levels too easy |
| `clampHi` | 4× | 2.6× | No single spike wins the year |
| Reputation trace (cheat / light sack / caught / duds found) | 0.4 / – / 2 / 2 | 0.5 / 0.3 / 2.5 / 2.5 | Every cheat leaves a mark |
| Reputation fade (fair deal / week) | 0.25 / 0.3 | 0.15 / 0.2 | Talk dies down slowly |
| Watched after a catch | – | ×1.25 for 3 weeks | |
| Rival you keep cheating | – | +8% per cheat, up to +70% | |
| Leader watched | – | ×1.15 | |
| Guild levy | – | 2% of worth above 1.8× your start | Rubber band |
| Duds | 40% held back, found next week at 0.8 × nose, fine ×1.5 | 35%, a chance each week for 3 weeks at 0.32 × nose, fine ×1.75 | Was the best method by far |
| Counting | `max(2, 0.4 × fee)`, always finds light/swap | `max(3, 0.55 × fee)`, finds 90% (duds 50%) | A gamble, not a free win |
| The Shark | always cheats | fair with you 1 time in 5 (always bites between rivals) | Cues are fallible |
| The Honest | – | walks away from rivals it caught cheating it (90%), +30% town trade | It always died first |
| Trust | +1 per fair deal | same, but warmth above +1 fades after 5 weeks without a deal | Not everyone ends up Friendly |

An early try that made trust grow every *second* fair deal cut the smart bot's level 1 wins from 36% to 9%. Trust drives both generosity and catch odds, so that change was dropped in favour of the fade.

### Results

| Level | smart win / top-2 / bust | smartHonest win / bust | greedy win | cheat win | market win | smart deal share | Honest survives |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | 51% / 75% / 0% | 26% / 0% | 48% | 1% | 8% | 46% | 87% (was 3%) |
| 2 | 56% / 73% / 3% | 30% / 5% | 33% | 0% | 6% | 57% | 73% (was 2%) |
| 3 | 50% / 64% / 13% | 23% / 25% | 9% | 0% | 1% | 57% | 57% |
| 5 | 45% / 56% / 29% | 22% / 46% | 7% | 0% | 1% | 62% | 52% |
| 10 | 40% / 47% / 45% | 20% / 64% | 10% | 0% | 4% | 59% | 40% |

- **Selective cheating still wins clearly:** `smart` beats `smartHonest` by 20–27 points at every level.
- **Always-cheat collapses:** 0–1% wins, ending Notorious.
- **The reckless liar pays more than before:** `greedy` ties `smart` only in 13-week level 1. It collapses to 7–10% in full years, ending around reputation 6–8 (Shady to Notorious); in round 3 it still won 21–30%.
- **A clean run is viable but harder:** 20–30% wins.
- **The market is a support tool:** market-only wins 1–8%, and `smartNoMarket` 16–31%.
- **Where the money comes from:** 46–62% of smart's profit before fees comes from rival deals, cheating included.

**The late game: whoever leads at 2/3 of the season, how often do they still lose?**

| Level | Leader (anyone) loses | Leader by 30%+ loses | You (smart) led and still lost | You (clean run) led and still lost |
| --- | --- | --- | --- | --- |
| 2 | 36% | 15% | 23% | 43% |
| 3 | 39% | 28% | 38% | 62% |
| 5 | 41% | 28% | 36% | 59% |
| 10 | 37% | 25% | 36% | 51% |

A lead at 2/3 is no longer final. A big lead (30%+) still loses about a quarter of the time, inside the 20–35% target. Any lead loses 36–41% of the time, a little above the target, which I'd call lively rather than random.

**Each way of cheating** (smart's own picks, level 5; coins over a fair deal per use, after fines):

| Method | Share of smart's cheats (L3 / L5 / L10) | Uses a year (L5) | Caught | Coins per use | `only<Method>` win (L3 / L5 / L10) |
| --- | --- | --- | --- | --- | --- |
| Light sack | 40% / 24% / 28% | 2.9 | 14% | +14 to +16 | 39% / 34% / 30% |
| Watered down | 24% / 29% / 26% | 3.6 | 14–15% | +16 | 40% / 34% / 31% |
| Switcheroo | 36% / 39% / 41% | 4.8 | 22–23% | +27 to +28 | 42% / 36% / 33% |
| Pay you later | – / 8% / 5% | 1.0 | 18–20% | +38 | – / 37% / 27% |

- No method passes 41% from level 3 on, down from round 3, where watered down did most of the work. In level 2 (two methods) the light sack takes 63%.
- Each single-method bot wins about the same, so every way pays.

**The risk shown is still honest** (coin bot, levels 3–10): Low 17–21% shown → 17–25% caught; Medium 35–40% → 35–45%; High 62–74% → 62–78%, for every method.

**Things to spend on** (`smartShop` buys the cart and counter with spare cash, and the crier at reputation 3+):

| Level | smartShop win vs smart |
| --- | --- |
| 2 | 47% vs 56% |
| 3 | 56% vs 50% |
| 5 | 46% vs 45% |
| 10 | 40% vs 40% |

Roughly neutral overall: they cost real coins early and pay off in long levels. Single-item tests over 200 runs were all within noise.

### Known gaps (round 4)

- **Counting is now a losing gamble for the bot:** `smartNoInspect` beats `smart` by 3–8 points except in level 3. A choosier counter would do better; the testers asked for counting not to be a free win.
- **Level 10 is harsh:** smart goes bust in 45% of runs (31% in round 3). It's the top level, so I've left it.
- **Confronting still matters little to results:** refunds succeed 0.2–0.3 times a year.
- **Leaders lose a bit more often than the target band,** for leads under 30%.

---

## Round 3: cheating is the heart of the game

What the user asked for: "make it more focused on cheating". The changes:

- **Four ways to cheat**, one more per level:
  - level 1: **Light sack**
  - level 2: **Watered down**
  - level 3: **Switcheroo**
  - level 4: **Pay you later**
- **Rivals cheat you the same ways.**
- **Tells and reading the record:** shifty looks, plus a "they might cheat you" estimate.
- **Confronting** a rival who cheated you: demand it back, spread the word, or cut them off.
- **A reputation stat.**
- **Cheats between rivals that you witness**, shown in the night report.
- **Wrong type guesses now cost coins.**

The rules are in DESIGN.md §3.

New targets:
- The best strategy cheats selectively, with clearly better returns than never cheating.
- Always-cheat loses to selective cheating, because reputation collapses.
- Never-cheat is viable but weaker.
- A smart player's profit comes mostly from rival deals and cheating, not the market.

Numbers from `node tools/balance.mjs`, **2000 runs per bot per level** (2026-12-13). Generosity was tuned to `genShift −0.07` (it was −0.04) to keep a good player near 50–60% wins.

### Bots added or changed

| Bot | Plays |
| --- | --- |
| `smart` | Weighs every allowed method by expected value: coins kept × (1 − risk shown), minus coins lost × risk, minus a reputation cost (0.6 × fee per point of reputation it expects to add; more for pay-you-later, which burns the relationship). Cheats when the best method beats fair by 2% of the deal and its risk is under 55%. Lies low at reputation 5+. Counts goods when "they might cheat you" × the likely loss is worth the fee. Confronts every cheater at night. |
| `smartHonest` | `smart`, never cheats (a clean run). |
| `smartMeek` | `smart`, never confronts. |
| `greedy` | Cheats at up to 60% risk and ignores reputation (a reckless liar). |
| `onlyLight`, `onlyWater`, `onlySwap`, `onlyIou` | `smart` allowed a single method, to see what each is worth on its own. |
| `cheat` | Cheats everything, with whichever method keeps the most. |
| `coin` | Fair, or any method, at random: checks that the shown risk is honest. |

### Results

| Level | smart win / top-2 | smartHonest win / top-2 | greedy win | cheat win | market win | smart deal share | smart cheat rate | smart reputation (end) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | 52% / 86% | 20% / 71% | 52% | 1% | 8% | 51% | 33% | 1.7 Clean |
| 2 | 58% / 76% | 27% / 44% | 46% | 0% | 15% | 53% | 30% | 1.5 Clean |
| 3 | 63% / 75% | 20% / 28% | 26% | 0% | 2% | 58% | 33% | 1.3 Clean |
| 5 | 55% / 63% | 20% / 22% | 21% | 0% | 2% | 61% | 30% | 1.4 Clean |
| 10 | 61% / 66% | 28% / 29% | 30% | 0% | 8% | 57% | 28% | 0.7 Spotless |

- **Selective cheating wins.** `smart` beats `smartHonest` by 31–43 points at every level.
- **Always-cheat collapses:** 0–1% wins, ending at reputation 8–10 (Notorious).
- **Reckless lying works in short games, then fails.** `greedy` ties `smart` in 13-week level 1 (52%). It collapses once its reputation catches up over a long year: 26% in level 3, 21% in level 5.
- **A clean run is viable but harder.** It wins 20–28% of the time (top-2 71% in level 1). The clean player relies on counting goods and confronting.
- **The market is a support tool.** Market-only wins 2–15%; `smartNoMarket` wins 27–36%.
- **Where the money comes from:** `smart` makes 51–61% of its profit before fees from rival deals, cheating included.

**Each method on its own** (smart's own picks; coins over dealing fair per use, after any later fines):

| Method | From level | Smart uses / year (L5) | Caught | Coins per use | `only<Method>` win (L3 / L5 / L10) |
| --- | --- | --- | --- | --- | --- |
| Light sack | 1 | 1.7 (6.4 in L1) | 18–22% | +9 to +13 | 37% / 31% / 39% |
| Watered down | 2 | 11.4 | 16–17% | +13 to +16 | 55% / 47% / 55% |
| Switcheroo | 3 | 5.7 | 22–24% | +25 to +27 | 52% / 43% / 49% |
| Pay you later | 4 | 0.2–0.5 | 20–24% | +34 to +47 | – / 27% / 31% |

- **Watered down is the workhorse.** It's quiet: found a week later, if at all, and a counting rival can't catch it on the night.
- **Switcheroo pays the most per use**, but sharp-eyed types spot it.
- **Pay you later is the rare big score.** It's always noticed and burns the relationship, so the smart bot saves it for rare spots. `greedy` overuses it (7–9 a year) and goes bust.
- **Light sack is the level 1 lesson.** It's the weakest method once the others unlock.

**Is the risk shown honest?** For every method, what actually happened (coin bot, levels 3–10):

| Method | Low: shown → caught | Medium | High |
| --- | --- | --- | --- |
| Light sack | 19–20% → 22–23% | 36–37% → 38–39% | 65–69% → 64–67% |
| Watered down | 17–19% → 19–21% | 34% → 35–37% | 62–70% → 63–72% |
| Switcheroo | 21% → 21–25% | 37–39% → 39–41% | 65–70% → 65–70% |
| Pay you later (they collect) | 20% → 25–26% | 39% → 42–44% | 71–72% → 70–72% |

### Tuning in round 3

- `genShift −0.04 → −0.07`. The new methods add value for a good player; this keeps them near 55–60% wins.
- Reputation: a cheat nobody caught adds 0.4; a caught one adds 2 (+1 if the rival is a Gossip). A fair deal takes 0.25 off, and talk fades by 0.3 a week. Each point makes everyone 7% more likely to catch you and 1.5% less generous.
- Watered down keeps 40% back. It's found a week later at 0.8 × the rival's nose; caught means repaying the duds × 1.5 and trust −2.
- Switcheroo hands over a good worth at most 75% of the promised one.
- Pay you later is always noticed (trust to −3, +2 reputation). The rival collects 1.5 × the value at their chase rate.
- Credit offers in level 4+: a rival may pay coins next week for +15%.

### Known gaps (round 3)

- **Confronting matters little to the result:** `smartMeek` is within 1–2 points of `smart`. Refunds rarely succeed (0.2–0.3 a year), because the types that cheat are the ones who don't pay back. It works as drama and control (cut-offs stop repeat cheats), not as a money-maker.
- **A clean run is hard from level 3 on:** 20–28% wins, with 45–71% bankrupt. That's viable, but the honest player has to count goods well.
- **Early wins in hard levels remain:** 36% of smart's level 5 runs and 50% of level 10 runs end early, when the Summer squeeze takes out most rivals.
- **Pay you later is niche** for a careful player (under 1 a year). It's there for the bold.

---

## Round 2 (after tester round 1): liars have to pay

Testers said cheating never paid and the best play was "read the forecast, trade the Market". Round 2 changes the rules (DESIGN.md §3) and adds two targets:

- **A smart bot makes at least 50% of its profit from rival deals.**
- **A market-only bot clearly underperforms.**

The earlier targets stay: winnable but not trivial, no dominant strategy, bankruptcies paced across the year.

Numbers from `node tools/balance.mjs`, **2000 runs per bot per level** (2026-12-13). `tools/tune.mjs` runs quick what-ifs with JSON overrides.

### The new bots

| Bot | Plays |
| --- | --- |
| `smart` | Reads the Cheat button's risk (visible info only) and cheats when risk < 30% and the expected value beats fair by 15%. Counts the goods of anyone who shorted it recently, or of a too-good first offer. Refuses burned rivals it didn't count and anyone angry. Works the market inside the caps, uses specials, makes its weekly call. |
| `smartHonest` | `smart`, never cheats. |
| `smartNoInspect` | `smart`, never counts goods. |
| `smartNoMarket` | `smart`, never uses the market except to cover the fee. |
| `greedy` | `smart` with a loose trigger (cheats up to 50% risk, no margin). |
| `market` | Never trades with rivals; works the market on the forecast. |
| `fair`, `cheat`, `tft`, `careless` | As before (fair to all; cheat all; tit-for-tat; yes to anything). |
| `coin` | Fair or cheat at random: used to check that the risk bands are honest. |

### Results

| Level | smart win / top-2 | smartHonest win | market win | smart deal share | first rival bust (median wk) |
| --- | --- | --- | --- | --- | --- |
| 1 First Spring (13 wk) | 67% / 89% | 27% | 7% | **62%** | 8 |
| 2 Spring and Summer (26 wk) | 64% / 79% | 42% | 15% | **57%** | 9 |
| 3 First Year (52 wk) | 58% / 70% | 34% | 3% | **56%** | 16 |
| 5 Loose Lips | 46% / 54% | 27% | 2% | **59%** | 17 |
| 10 Hard Year | 58% / 62% | 37% | 7% | **57%** | 13 |

- **Deal share target met everywhere** (56–62%). In level 1, smart gains 210 coins before fees, 130 of them from rival deals.
- **Market-only is clearly worse** (2–15% wins against 46–67%). `smartNoMarket` (23–48%) is also below `smart`, so the market still matters; it's just not the main course.
- **Cheating pays when chosen well.** `smart` beats `smartHonest` by 19–30 points at every level, and beats `greedy` (cheats more, gets caught more) by 6–11 points. Blind cheating (`cheat`: 2–7%) and blind honesty (`fair`: 0–1%) both lose. No single rule dominates.
- **Counting goods matters more as the cast grows:** `smartNoInspect` trails `smart` by 27 points in level 1 and 28 in level 3.
- **Who you cheat matters:** always-cheat earns more than always-fair against the Honest, Echo, Softie, Dice, Panic Seller and Whale. It earns less against the Stonewall (+43 → −27 a year in level 3) and the Sniffer, and the Shark loses you money either way.

**Are the risk bands honest?** The `coin` bot cheats at random. What actually happened in each band:

| Band shown | Caught | Gain per coin promised: cheat vs fair |
| --- | --- | --- |
| Low (< 25%) | 19–20% | +0.20…0.27 vs +0.06…0.13 |
| Medium (25–50%) | 35–37% | +0.01…0.06 vs −0.14…−0.05 |
| High (≥ 50%) | 60–67% | −0.25…−0.07 vs −0.50…−0.05 |

So **Low** means "cheat if you like", **Medium** is a coin flip on value, and **High** says don't.

### Tuning changes in round 2

- Caught cheats pay half for what arrived instead of nothing, and cost 1 trust instead of 2: being caught hurts but no longer ends a relationship.
- Catch rates rescaled by type (Honest 0.15 … Sniffer 0.8), with a mood factor (friendly rivals count less) and a size factor (bigger shorts get noticed more).
- Market spread 1.10/0.90 → 1.15/0.85, plus the weekly caps and rival-only goods.
- Offers 4% less generous overall (`genShift −0.04`). The Shark's bait is down 1.35 → 1.22, so counting a Shark's goods doesn't hand you a free deal. Level 1 is −5% and level 2 −3% on top, since level 1 had become a walkover (98% wins).
- Offscreen dilemma: `townK 0.45`, `pdS 2.0`, so Summer no longer wipes rivals out at once and early wins are rarer in level 3.

### Decided differently from the fix list

- **Caught = half pay for what arrived**, not just losing the short part. Testing the milder rule made cheating nearly free; the stricter old rule made it never worth it.
- **Counting goods corrects the delivery** (they hand over in full) rather than letting you walk away. With "walk away", counting was rarely worth its coins.
- **Market caps are in coins** (`25 / base` units), so cheap and dear goods are capped alike.
- **Type guesses are checked after 3 deals, or at bankruptcy**, not instantly, so a guess is a bet on what you've seen.
- **Head start:** 1st +25, 2nd +10 coins in the next level.

### Known gaps (round 2)

- **Early wins in hard levels:** level 5 34%, level 10 52% of smart wins come before the last week (every rival bust). The Summer/Autumn squeeze still takes out many rivals together (3.5 and 3.1 busts in seasons 2–3 of level 5).
- **The Shark and the Honest rarely survive level 2+** (0–6%). That's the story, but it means the player rarely meets a late-game Shark.
- **Careless play goes bust** in every level by week 18–24. That's intended, but a new player who just clicks "Fair" can expect to lose level 1 (the `fair` bot: 0% wins, 19% top-2).
- Bust rates for a good player in level 5+ are 34–36%.

Round 1 notes follow.

---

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
