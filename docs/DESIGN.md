# 9 Liars, 1 Market: design

**Ten stick-figure traders. One market. One year. Only one walks away rich.**

A turn-based trading race for CrazyGames. Each week the weather and the news push prices around, rivals walk up to your stall with offers, and you answer **Fair**, **Cheat** or **No**. Every rival has a hidden personality you only learn from how they treat you. The stall fee rises all year; traders who can't pay pack up and walk off. Outlast everyone, or be the richest when the year ends.

This document turns `CONCEPT.md` (agreed with the user on 2026-12-12) into a buildable spec. The rules live in code in `src/core/` (pure JS, no DOM), which the game, the tests and the balance simulator all share. The tuning numbers are in `src/core/data.js` (`BAL`, `LEVELS`); `BALANCE.md` explains how they were chosen.

---

## 1. Answers to the concept's open questions

| # | Question | Decision |
| --- | --- | --- |
| 1 | Final name | **9 Liars, 1 Market** (the user's pick). Save key `nine-liars-one-market.save`. |
| 2 | Rival roster | Keep all 11 types, but introduce them over levels: 4 in level 1, 6 in level 2, 8 in level 3, 10 in level 4, all 11 from level 5. Props and colours belong to the **names**, not the types, and are reshuffled every run (§4). No hats anywhere. |
| 3 | One Cheat button or small/big? | **One Cheat button.** It delivers 60% (rounded down, always at least one short). You can't short a single unit, so Cheat is disabled when you promised just 1. A second size would double the reading load for little gain; revisit after testers. |
| 4 | Calling rivals | **One call a week.** You pick a rival and a good on their stall; they come over with an offer for it (priced a little in their favour, since you asked). Rivals who distrust you (trust −2 or lower) won't come. |
| 5 | Is 13 → 52 weeks too big a jump? | **Yes: add a 26-week step.** Level 1 First Spring (13 wk, 4 rivals), level 2 Spring and Summer (26 wk, 6 rivals), level 3 First Year (52 wk, 9 rivals). Later levels shift by one (§6). |
| 6 | Daily Year mode | **Later.** It needs a stable seed format and tester appetite first. The engine already takes a seed, so it's a small add. |
| 7 | Hemisphere and month names | **Keep the month names** (April to March) as fiction, and always show "Week n of 52" next to them, plus the season. |
| 8 | Music | **Made in code** with WebAudio (§9): a pleasant bed, an intense bed and a night bed that crossfade by the week's mood. No files, no licences, no downloads. |

---

## 2. The week

There is no timer. Each phase waits for **Next** (Space or Enter). The sun's path is only atmosphere.

| Phase | What happens | Engine |
| --- | --- | --- |
| **Dawn** | The headline card: month, week, this week's beat or event and its price effect ("June, week 2: Drought. Wheat ×2"). Your goods' price changes (▲▼). The forecast for next week and how sure it is. The music picks pleasant or tense. Rivals make market moves: a Hoarder buying ahead of a forecast spike pushes that price up 12%, and their card says so. | `startWeek` |
| **Day** | 2 or 3 rivals walk up with offers (level 1: always 2). You answer each **Fair / Cheat / No**. You can also buy and sell at the market, and call one rival over. Your side of an accepted deal leaves your stall at once; theirs arrives at night. | `openDay`, `answer`, `buy`, `sell`, `callRival` |
| **Night** | The moon rises. Deals settle and cheats come out. Rivals trade with each other offscreen. Everyone pays the stall fee; anyone who can't is bankrupt and walks off with their stall on their back, and their card flips. A row of stick figures shows everyone's net worth. | `endDay` |

Offers left unanswered when you tap Next count as No (the Next button says so if any are open). The game autosaves after every action, so a reload or a rotate resumes mid-day.

---

## 3. Rules

### Prices
- `price = base × target × noise`, rounded to a whole coin and clamped to 0.3×–4× base, never below 1.
- `target` = the product of the week's fixed beat and every random event in force. When a good has no effect on it, its multiplier eases back toward 1 by 30% a week. Noise is ±8% a week.
- Market: buy at `ceil(price × 1.15)`, sell at `floor(price × 0.85)`. **Capped:** each week the market sells you, and buys from you, at most `max(2, round(25 / base))` of each good. Some goods are **rival-only** (you can't buy them at the market): herbs in level 1; herbs and iron in level 2; herbs, spices and gold from level 3. Uniques sell one a week and are never for sale. The cap is what makes rival deals the main way to make money (round 2).
- **Something in town every week:** half the weeks a tip about one rival (a true trait: "Rex counts every delivery", "Lu has never shorted anyone"), otherwise a buyer special (+30% for 3 of a good you hold) or a peddler special (−25%, 3 units).
- **Net worth** = cash + goods at today's price − any loan owed.

### Offers
- A rival asks for one of your goods, usually one of their 1–2 **wanted goods** (80% of the time when you hold one). They value wanted goods 20–40% above market, which is why their offers beat the market spread.
- The deal size is `(12 + 2 × this week's fee) × 0.8–1.3` coins, so deals grow with the fee.
- What they give is sized to `generosity × what they ask`. Generosity is the type's base (1.15–1.35; the Whale 1.6; the Shark baits at 1.35), +4% per trust point, ±8%, and ×0.88 when they don't want the good. So most offers are fair to good at today's prices, a few are bad, and a Shark's always look great.
- They may pay coins instead of goods (25%), or, when you hold nothing they want, sell you goods for coins.

### Cheating, catching, spoilage
- **You cheat:** you deliver `min(ceil(q × 0.6), q − 1)` of a promise of q (2→1, 3→2, 5→3, 10→6). Only possible on promises of 2 or more.
- At night the rival may count it. The chance is `type catch rate × mood factor × size factor`, clamped 3%–95%. Mood factor by trust −3…+3: 1.7, 1.5, 1.25, 1, 0.8, 0.6, 0.45 (friendly rivals count less). Size factor: the share you held back over 0.4, clamped 0.75–1.3. **Caught:** they pay only for what arrived, at half (`floor(their side × sent / promised × 0.5)`), and their trust drops by 1. A Gossip tells everyone (every rival −1). **Not caught:** you profit and they think it was fair.
- **The Cheat button shows the risk** ("risk Low ~12%"). It uses only what you can see: a Bayesian guess over the level's types, replaying each type's strategy against your record with that rival (who shorted whom) and the catches so far. Bands: Low under 25%, Medium under 50%, High above. A confirmed type guess makes it exact. The simulator checks the bands match what happens (BALANCE.md).
- **Count their goods** (costs `max(2, round(fee × 0.4))` coins), before you answer: if they meant to short you, you see it, and they hand over everything. Their record shows ✗ (tried).
- **They cheat:** you always find out at night ("T-Rex shorted you! A light sack: 3 Fish of 5."), because it has to be readable.
- **Spoilage** (level 5 on): 5% of deliveries of 2+ units lose one unit on the road. On your side, a rival may read that as a cheat. On theirs, the ledger says "1 Fish short. Spoiled on the road, or shorted?"

### Ways to cheat (round 3): one more each level
| Method | From level | What you hand over | Who notices, and when | Caught |
| --- | --- | --- | --- | --- |
| **Light sack** | 1 | `min(ceil(q × 0.6), q − 1)` of q | Tonight, at their *count* sense | Half pay for what arrived, trust −1 |
| **Watered down** | 2 | The full count, but 35% (at least 1) are duds | **Any of the next 3 weeks**, each week at 0.28 × their *nose*. Duds turn up in use, so a friendly rival finds them nearly as often as anyone | Repay the duds × 1.75 in coins, trust −2, reputation +1.8. An Echo or Softie who finds them cheats you every time for 6 weeks |
| **Switcheroo** | 3 | The same count of your cheapest good worth ≤ 75% of the promised one | Tonight, at their *eye* | Half pay for the value that arrived, trust −1 |
| **Pay you later** | 4 | Nothing ("I'll pay next week") | **Always**, next week. They come to collect at their *chase* rate | Trust −3 either way; collected = pay 1.5 × the value |

- Each type has its own senses (count, nose, eye, chase), so the right method depends on who you're cheating. The odds also scale with their mood (friendly rivals look less), the size of a light sack, your reputation, a recent catch (the lane is **watching** you for 3 weeks: ×1.25), how often you've cheated this rival before (+8% each, up to +70%), and being the clear leader (×1.15).
- Every method's button shows the risk as a **band with a rough range** (Low: under 25%, Medium: 25–50%, High: over 50%), worked out from what you can see, plus coins kept and coins lost if caught. Exact odds appear only once you've named the rival's type correctly. In level 1 there's one method, so the Cheat button acts straight away and shows keep / risk / caught. From level 2, Cheat ▾ opens a chooser.
- Each has a niche: a light sack is small and quick (half the reputation trace, settled tonight); duds are quiet but hang over you for 3 weeks; a switcheroo pays the most per use; pay-you-later is the rare big score.
- In the last week, anything still due comes out the same night (no free debts at year end).

### Rivals cheat you the same ways
- A rival who means to cheat picks their favourite method (Shark: switcheroo; Sniffer and Hoarder: duds; Dice: debts), or another the level allows. The Shark deals fair with you 1 time in 5, so a shifty Shark isn't a sure thing (between rivals it always bites).
- From level 4, some coin offers are on **credit** ("pays next week", +15%). A cheat on credit never pays.
- **Tells are fallible:** some types look shifty (👀) when they mean to cheat, and every type fidgets sometimes (the Shark 35% of the time even on a fair deal). Over a season about half of shifty looks are real; a shifty face on a High-risk card hides a trick about 7 times in 10 when you count.
- The card shows "They might cheat you: Low under 25%", worked out from your record with them, the tell, anything you've heard about them (tips and gossip rule types in or out), and **cheats on other stalls**: every night in the last 10 weeks you saw or heard of them cheating someone else pushes the odds towards the crooked types. A cheat in the last 6 weeks shows "✗ cheated you lately"; a lane cheat shows "! cheated other stalls lately", and their stall gets a grey ! tag beside the mood face.
- **Count their goods** costs `max(3, 0.55 × fee)` and is a gamble: it finds a light sack or a switch 90% of the time and duds 50%. A hired counter halves the cost and adds 15%. It can't check credit.

### Confronting (night)
Each cheat of theirs that comes out gives you one choice that night:
- **Demand it back:** paid back at their type's refund rate (shown as likely, maybe or unlikely). If they refuse, their trust in you drops by 1.
- **Spread the word:** their town trade drops to 30% for 4 weeks, and every other rival treats them as a cheat.
- **Cut them off:** they don't visit and won't answer calls for 6 weeks.

### Confronting needs a choice
"Next week" waits until every cheat that came out tonight has an answer; **Let it go** is a button of its own.

### Reputation
- A number from 0 to 10, shown as Spotless, Clean, Talked about, Shady or Notorious, with an icon in the HUD (and 👁 while the lane is watching you).
- It rises: +0.5 for a cheat nobody caught (+0.3 for a light sack), +2.5 when caught (+1 more with a Gossip), +2.5 for duds found, +2.5 for an unpaid debt.
- It falls slowly: −0.15 per fair deal, −0.2 per week, −0.5 when you spread the word about a real cheat, −3 when you pay the town crier.
- Each point makes every rival 7% likelier to notice and 1.5% less generous.
- A drop to Talked about or worse is a moment: a red line at night that says what the new name does, a shaking banner ("Your name: Shady"), rivals turning to whisper, and a red eye on your stall while your name is bad or the lane is watching you.

### The late game: rubber band and shake-ups
- **Guild levy:** from week 5, whoever leads the next stall by 10%+ pays 2% of that lead every night on top of the fee (rivals too). It gets its own line at night.
- **The leader is watched:** 10%+ ahead of every rival, you're counted ×1.15 closer, and **the Sharks hunt you**: they visit 30% more and cheat you every time while you lead. Taking the lead is announced ("the Sharks have noticed").
- **No dead days:** someone always comes by. A rival offers what they have left if that's all they can do, no two offers hand over the same good on one day, and straight traders don't dump a good that's about to crash on you. If the whole lane is dry, a buyer or peddler comes to town.
- **Spikes are capped:** one event can push a price to at most 2.6× normal, and rivals sell into spikes too.
- **Shake-up:** at 60% of a long level (26+ weeks), announced a week ahead: a newcomer takes an empty stall (with half the median rival's worth), or the guild audits every stall (10% of cash, 20% for a Talked-about name or worse), or the leader's biggest holding crashes to half price for two weeks.

### Things to spend on
| Buy | Cost | What it does |
| --- | --- | --- |
Upgrades count in your worth at what you paid, and coins you've lent count as owed to you, so buying or lending never drops your rank. The shop says so, and says when a spend (the crier) would drop you a place. Owned upgrades show on your stall (a cart, an abacus).

| A bigger cart | 20 + 2 × fee | Market takes 50% more of each good and pays 90% of price instead of 85%, rest of the level |
| Hire a counter | 25 + 3 × fee | Counting costs half and finds 15% more, rest of the level |
| Pay the town crier | 10 + 2 × fee | Reputation −3, once every 4 weeks |
| Gossip about a rival | 4 + fee | One true thing about them (once a week) |
| The scout's forecast | 8 + 2 × fee | Next week's forecast is certain (or watch an ad) |

### Offers have variety
- A rival never offers the same pair of goods twice in a row.
- One-offs: **bulk orders** (twice the size, a little more generous), **a loan plea** from a rival short of the fee (lend now, +25% back in 3 weeks, if they mean to pay), **a tip for sale** about another rival.
- **Pitch your own goods:** "Call a rival over" can also offer them up to 8 of your goods; they name a coin price (more for goods they want), which still might be crooked. The card says why in one line ("Felix only has the coins for 4 of your 8 Wool").

### The Honest gets a role
Folk like an honest trader (+30% town trade), and between rivals the Honest walks away (90%) from anyone it has caught cheating it, so it no longer bleeds to Sharks. After 3 straight deals with you (and no cheat on them), the Honest becomes your **partner**: more visits and better offers. If they go bust anyway, the night says so in a big line and a banner.

### Forecast you can check
- The forecast's label is its real record once there is one ("Right 15 of 19 so far (79%)"); before that, "Usually right (about 85%)".
- A wrong forecast never names an event that's already under way.
- Its prices are what everything together points to (calendar and event), one line per good.
- When it's wrong about an event, a weak whiff of it still blows through (35% of the push), and the next dawn says "Last week's forecast was wrong".

### The night report
- Your deals settle first, with **CAUGHT!** lines in large red.
- Next come the confront cards.
- Then **Seen in the lane tonight:** one or two cheats between rivals that you witnessed (who, how, and whether the victim noticed), with speech bubbles in the scene.

### Celebration
A top-2 finish gets confetti, a podium of the top three, a rosette on your stall ("1st" or "2nd") and a short tune (a fanfare for a win). All of it respects mute and reduced motion.

### Rival names
- At most **one** sitcom-style name per market (70% of markets get one), so no recognisable cluster. The rest come round robin from the crime/western-style names, the dino nicknames and neutral first names (Mabel, Otis, Hazel, Felix, Nora, Gus, Ivy).
- The next level's cast avoids the last level's names while others are left.
- First names only, never surnames, quotes, outfits or props that copy anyone. Looks (prop and colour) are dealt separately.
- Each rival has a one-line original intro, shown on their first offer and their rival card.
- Long names are squeezed to fit the stall sign.

### Trust (−3 to +3, start 0)
- A deal they think was fair: +1. A caught cheat: −1. Warmth above +1 fades by 1 after 5 weeks without a deal. Shown as **mood** (a face badge on their awning and a "Mood: Friendly" pill), never as honesty. Their **record** with you (✓ fair, ✗ shorted you, ! caught your cheat) sits next to it on every card, and a red ✗ badge sits beside the face on their stall after they cheat you, so a smiling cheat reads as friendly but crooked.
- **Guess their type** on the Rivals tab. Settled on the spot: right pays `10 + 1.5 × fee` (60% of that before you've dealt with them twice) and makes their odds exact; wrong costs `3 + 0.5 × fee` and locks guessing that rival for 3 weeks. Two rivals can share a type. No guessing in the last week.
- Trust −1: they visit half as often. Trust −2 or lower: they stop coming, unless they mean to cheat you (a Shark, a Dice, a grudge-holding Stonewall), and they won't answer calls.
- Forgiving types (Honest, Echo, Softie, Dice, Whale, Hoarder, Panic Seller, Gossip) warm back up by 1 every 4 weeks. Stonewall and Sniffer never do.

### Calls
One a week. Choose a rival (trust −1 or better) and a good on their stall. They come over with an offer for it at slightly worse generosity (×0.95). Unique items (Pearl, Saffron, Treasure Map) can only be got this way.

### Fees, fire sales, bankruptcy
- Fee each week = `start + step × floor((week − 1) / every)`, per level (§6). In full years the fee climbs twice as fast from week 40 (the winter squeeze). A Tax collector week doubles it.
- If your cash is short at night, a **fire sale** sells your goods at 50% of price, cheapest first, until the fee is paid. If that isn't enough, you're bankrupt.
- **Moneylender** (rewarded ad, once a year): covers the fee plus 40 coins; you repay +20% within 8 weeks (taken automatically, with a fire sale if needed; failing that is final).
- Rivals manage their cash: they sell at the market price (×0.9) to pay fees; a rival who still can't pay goes bankrupt.

### Win and lose
- **Win early:** every rival is bankrupt.
- **Win at the end:** highest net worth after the last week's night. 2nd or 3rd is a finishing place, not a win.
- **Lose:** bankrupt. The result screen flips every rival's card and shows your best week.
- **A top-2 finish unlocks the next level** (not a bust). Your best finish gives a head start in the next level: 1st +25 coins, 2nd +10. Every level card is on the menu from the start, locked ones with their rule.
- Levels longer than 13 weeks stop for a **season card** at weeks 14, 27 and 40 ("Season 2 of 4 · Summer"): the game saves every week, so it's a natural place to stop.

### Rivals offscreen
Each night rivals meet in pairs (3 rounds, plus one extra "hunting" round for each Shark, who picks someone still trusting it) and play a prisoner's dilemma with the same type strategies they use on you. Both fair: +R each. One cheats: the victim catches it with its usual catch odds; caught, the cheater forfeits its delivery (as you do); missed, +T / −S. Both cheat: −P each. Stakes grow slower than the fee (`fee^0.6`), shrink by 30% in tense weeks, and every stall also earns a little from townsfolk. Half of those cheats leak out as card notes ("cheated Sadie", "caught cheating Ross"), which is a tell for you.

---

## 4. Rivals

Types are shuffled onto names every run. Every game has exactly one Shark (two in most Hard Years) and one Honest; the rest are drawn without repeats while the level's pool lasts.

| Type | Toward you | Market | Catches you |
| --- | --- | --- | --- |
| The Honest | Always fair | Steady | 10% |
| The Shark | Always cheats; baits with generous offers; keeps visiting | Hunts trusting rivals | 50% |
| The Echo | Copies what you seemed to do last time | Normal | 40% |
| The Stonewall | Fair until it catches you once, then cheats forever | Normal | 60% |
| The Sniffer | Tests you: fair, cheat, fair. Hit back after the cheat and it plays Echo; never, and it cheats you from then on | Normal | 80% |
| The Softie | Cheats back only after two caught cheats in a row | Normal | 40% |
| The Dice | 50/50 every time | Random | 30% |
| The Whale | Fair, rarely visits, overpays (×1.6) | Splashy | 20% |
| The Hoarder | Echo | Buys ahead of forecast spikes and sells into them; its card says "bought up 6 Wheat" | 50% |
| The Panic Seller | Fair | Dumps half its stock on bad news; visits twice as often and very generously in tense weeks | 30% |
| The Gossip | Fair | Tells everyone when it catches you | 60% |

**Looks (props and colours, never hats), dealt separately from names (see Rival names in §3):**

| Prop | Colour |
| --- | --- |
| long scarf | teal `#2a9d8f` |
| walking cane | brick red `#c0392b` |
| backpack | mustard `#d4a017` |
| apron | sage `#6a994e` |
| round glasses | plum `#8e5bb5` |
| pipe | walnut `#8d6e63` |
| umbrella | sky `#3a86c8` |
| big sack | orange `#e07a2f` |
| bow tie | rose `#d6588f` |
| You: pencil behind the ear | indigo `#2f3e9e` |

**Names** (round 3): Michael, Trevor, Franklin, Arthur, Dutch, Sadie, John · Joey, Ross, Rachel, Monica, Chandler, Phoebe, Gunther · T-Rex, Raptor, Spike, Dino, Bronto, Stego.

Each rival's stall awning carries their colour. Their card shows the face (trust), the last 4 notes, your deal history (✓ fair, ✗ shorted, ? caught you) and the type once revealed.

---

## 5. Goods, calendar and events

The goods, fixed beats and random events are exactly CONCEPT §7–8, with these additions:
- **Big catch** (Fish ×0.6) joins the event deck, so a good-news event exists for the cheap goods.
- Events last 1 week, except War rumours, Plague and Building boom (2 weeks). Events never land within 2 weeks of each other.
- The year's random events are rolled at the start from the seed, so a forecast can be right or wrong. Accuracy: 100% (level 1), 90% (level 2), 85% (levels 3–4), 70% (level 5 on). A wrong forecast shows a different event, or "nothing unusual" when one is coming.
- **Trusted forecast** (rewarded ad): next week's forecast becomes the truth.
- Unique items from level 3: Pearl (80, ×2 at festivals and weddings), Saffron (60, ×3 with pirates). Treasure Map (level 10): shown as 100 until week 40, then worth its rolled value (0–300).

---

## 6. Levels

| Level | Weeks | Rivals | Catalog / pick | New | Forecast | Fee (start, +step every n weeks) |
| --- | --- | --- | --- | --- | --- | --- |
| 1 First Spring | 13 (Apr–Jun) | 4: Honest, Shark, Echo, Hoarder | 6 / 3 | Ends in the June drought; 3 visitors a day; rivals 10% more generous and trade less among themselves | 100% | 6, +2 every 2 |
| 2 Spring and Summer | 26 (Apr–Sep) | 6: + Stonewall, Sniffer | 8 / 4 | Random events | 90% | 6, +2 every 3 |
| 3 First Year | 52 | 9 from 8 types | 10 / 5 | + Softie, Dice; Pearl, Saffron | 85% | 6, +2 every 4, winter squeeze |
| 4 Big Spenders | 52 | 9 | 10 / 5 | + Whale, Panic Seller | 85% | 6, +2 every 3, winter squeeze |
| 5 Loose Lips | 52 | 9 | 10 / 5 | + Gossip; spoilage | 70% | 6, +2 every 3, winter squeeze |
| 6–9 | 52 | 9 | 10 / 5 | One double-disaster month | 70% | as 5 |
| 10 Hard Year | 52 | 9 | 10 / 5 | Rivals start 25% richer, two disasters, usually two Sharks, Treasure Map | 70% | 8, +2 every 3, winter squeeze |
| 11+ | 52 | 9 | 10 / 5 | Endless "next year", random seed | 70% | as 10 |

Level 1 week 1 is scripted only in who visits: a fair rival first, then the Shark (who always cheats), so the first night shows "shorted you" if you trusted him.

---

## 7. Screens and UI

**Layout.** A CSS grid with two areas: the **scene** (sky, sun or moon, the market lane with every stall, the visitors) and the **desk** (a notebook page holding the phase card, tabs and the Next button).
- Landscape (aspect ≥ 1.15): scene left, desk right (`minmax(340px, 38%)`).
- Portrait: scene on top (40% of the height), desk below.
- Text is at least 14 CSS px, tap targets at least 46 CSS px. Sizes scale with `clamp()` on the short side, so a 1920×1080 screen gets bigger type and figures, not empty paper.
- Rotating re-lays out in place; nothing restarts.

**HUD** (top of the desk): month and week ("June · week 11 of 13"), cash, net worth, tonight's fee (red when your cash can't cover it), and the speaker button (a red cross when muted; when the site mutes audio, a tap explains that).

**Desk tabs:** **Today** (the dawn headline, the day's offers or the night ledger), **Market** (prices with ▲▼, what you hold, − n + steppers with Buy and Sell, showing the coin total), **Rivals** (cards: face, notes, history, Call over).

**Offer card:** the rival's face and name, "gives 3 Wool (36)" ⇄ "for your 2 Salt (12)", a verdict line ("+24 for you at today's prices" or "−5: a poor deal"), and three stamps: **Fair**, **Cheat**, **No**. After answering, the stamp is inked onto the card.

**Next:** bottom-right of the desk, always the biggest button, labelled with where it goes ("Open the market", "Close for the night", "Next week").

**Words:** "Tap" on touch devices, "Click" elsewhere. Whole numbers everywhere.

**Onboarding (level 1, one-time hints, stored in the save):**
1. Pick 3 goods: "Each is about 60 coins of stock."
2. Dawn: "The forecast is always right this spring. Watch for what will rise."
3. First offer: "Fair: hand over what you promised. Cheat: hand over less and keep the rest, if they don't notice. No: send them away."
4. First night: "Everyone pays the stall fee. Can't pay? Your goods are fire-sold at half price."
5. First time cash is below the fee in the day: "Sell something at the Market tab to cover tonight's fee."

**Result screen:** WIN / BANKRUPT / 2ND PLACE stamped across the page, every rival's card flipped to its type, your best week, deals made, cheats and catches. Buttons: Next level or Try again, and Menu.

---

## 8. Art direction: ink on paper

Deliberately unlike *Only 1% Reach the Core* and *Tic Tac Toe Till the AI Loses* (Phaser, Kenney UI, Fredoka, cream rounded cards, flat cartoon icons). Here:

- **Medium:** a trader's notebook. Warm paper `#f3ead7` with faint blue rules and a red margin line on the desk. Everything is drawn in ink `#23212b` with slightly wobbly strokes, plus thin watercolour washes for colour.
- **Fonts (bundled, SIL OFL):** *Gochi Hand* for headings, stamps and the logo; *Patrick Hand* for UI text and numbers. No rounded bubble fonts.
- **Shapes:** no rounded cards. Paper scraps with irregular hand-drawn borders (asymmetric border radii), a strip of masking tape, and a degree or two of tilt. Buttons are ink stamps: Fair in green `#4f7d3a`, Cheat in red `#c0392b`, No as a plain ink cross.
- **Stick figures in SVG,** built in code: a head circle, a body line and two-segment limbs driven by joint angles. Poses: idle (breathing), walk (procedural leg and arm swing), offer (arm out), shrug, cheer, slump, and packing up (the stall folds onto their back as they walk off). Lines "boil" (re-jitter) at 6 fps for a hand-drawn feel. Each rival has their prop and colour.
- **Faces:** two dots and a mouth curve showing trust.
- **Goods icons:** small ink doodles drawn as SVG paths (a wheat sheaf, a fish, a wool ball and so on).
- **Sky:** pastel on good weeks, dusty orange in drought, grey and slanted rain in storms, pale with snow in winter, deep indigo at night. The sun and moon travel on an arc; on tense weeks the sun is red and hazy.
- **Logo:** "9 Liars, 1 Market" hand-lettered in Gochi Hand, with the 9 and the 1 circled in red ink. Kept clear of the cover's top-left corner, where CrazyGames puts its "New" badge.
- **Palette:** paper `#f3ead7` / `#e4d6b8`, ink `#23212b` / `#5a5563`, rule blue `#c9d6e8`, margin red `#d98c84`, coin gold `#d4a017`, stamp green `#4f7d3a`, stamp red `#c0392b`, plus the rival colours in §4.

---

## 9. Sound

All synthesized at runtime with WebAudio (`src/audio.js`). No files.

- **Pleasant bed:** marimba-like plucks on a major pentatonic, soft bass, 92 bpm.
- **Intense bed:** low drum pulses, a low detuned string drone and a minor riff, 100 bpm. Plays on tense weeks (drought, floods, famine, tax, war, plague, pirates, panic).
- **Night bed:** quiet crickets and a soft pad.
- Beds crossfade over 2 seconds when the mood or phase changes.
- **SFX:** birds at dawn, coin clinks, a sack thump, a "caught!" sting, a cash-register ding on a good sale, a sad falling phrase on a bankruptcy, and a fanfare for a win.
- **No overlap:** one SFX channel. A new effect cuts the one playing (or is dropped if it's lower priority and the current one started under 150 ms ago), and the music ducks by 8 dB while an effect plays.
- CrazyGames `muteAudio` and ads always win over the in-game toggle; the AudioContext is suspended while the tab is hidden.

---

## 10. Tech stack

**Vanilla JS + inline SVG + DOM/CSS, built with the template's Vite (no Phaser).** The game is cards, numbers and a dozen line-drawn figures: SVG gives crisp, resolution-independent ink lines with per-joint animation, and the DOM gives real text, real buttons and CSS-grid responsiveness for free, in a build of well under 1 MB.

```
src/core/      rules, no DOM: data.js (tables + tuning), engine.js (the week), strategy.js (types), rng.js
src/ui/        scene.js (SVG sky, stalls, figures), figure.js (stick-figure rig + poses), icons.js,
               desk.js (cards, tabs, market, rivals), text.js (ledger and headline wording)
src/main.js    boot, screens, saves, ads, CrazyGames hooks
src/audio.js   procedural music + SFX with the no-overlap rule
src/cg.js      the CrazyGames SDK v3 wrapper from crazygames-template
tools/         balance.mjs (simulator), sweep.mjs (tuning search), sim/bots.mjs (player strategies)
test/          node --test: engine, strategies, economy, saves, cg.js
```

---

## 11. CrazyGames integration

- `loadingStart/Stop` around boot and font loading.
- `gameplayStart` when a week is on screen (dawn, day, night); `gameplayStop` on the title, setup, result screen and any modal.
- **Midgame ads** at season boundaries (before the dawn of weeks 14, 27 and 40), only when nobody went bankrupt that night and never after your loss. cg.js enforces the 3-minute gap.
- **Rewarded ads** (always with `adError`; a failed ad gives nothing): Trusted forecast (once a week, when the forecast is under 100%), Moneylender (once a year, on the bankruptcy prompt).
- `happytime()` on a win. `reportProgress` with the share of levels 1–10 won.
- **Saves** through `cg.save` (SDK Data module on CrazyGames, localStorage elsewhere):
  - `save`: `{ v: 1, state }` where `state` is the whole engine state, including the RNG, so a resumed year rolls the same dice. Written after every action.
  - `progress`: `{ v: 1, unlocked, wins: {level: n}, best: {level: place}, hints: {...}, sound }`.
- Dev-only (`?debug` on localhost): `window.nlom` exposes the state, a week skipper and the engine for QA.

---

## 12. Balance targets (CONCEPT §17) and how we test them

`node tools/balance.mjs` plays thousands of runs per level with fixed seeds and simple bots (always fair, always cheat, tit-for-tat, market only, a thoughtful reader with and without the weather, a selective cheater, a careless player, an idle one). `BALANCE.md` lists the results against each target:
- 1–3 rival bankruptcies per season in a full year, 2–4 rivals left at the end.
- Level 1: the first rival bankruptcy around weeks 6–9.
- A thoughtful fair player wins a full year 35–50%; a careless one is bankrupt by winter.
- Cheating profits against Honest, Dice and Whale and loses against Stonewall and Sniffer over a year.
- Reading the weather and reading rivals swing your final worth by similar amounts.
- No rival type is the richest rival in more than ~40% of years.

---

## 13. Out of scope for this build

Covers, preview videos and the submission build (follow-ups); Daily Year; a level picker beyond "continue / replay"; leaderboards.
