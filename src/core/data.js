// data.js: every fixed table of the game: goods, the calendar, events, rival
// types and looks, level rules, and the tuning numbers (BAL) the balance
// simulator settled on (see BALANCE.md). Pure data, no DOM.

// ---------------------------------------------------------------------------
// Tuning. tools/balance.mjs sweeps these; change them only with a fresh run.

export const BAL = {
  startCash: 50,
  stockValuePerGood: 60, // each picked good starts as about this many coins of stock
  buySpread: 1.15, // market ask = price * 1.15 (rounded up)
  sellSpread: 0.85, // market bid = price * 0.85 (rounded down)
  fireSale: 0.5, // forced night sale pays half the price
  ease: 0.3, // prices ease back toward base by this share a week once an effect ends
  noise: 0.08, // weekly price wobble, +-8%
  whisper: 0.35, // a wrong forecast's event still comes, at this share of its push
  clampLo: 0.3,
  clampHi: 2.6, // one event can't pay out more than this (round 4: was 4)
  cheatKeep: 0.6, // a cheat delivers 60% (rounded up), always at least 1 short
  // Catching a cheat. Chance = type.catch x trustCatch[their trust in you] x how
  // much is missing (short share / shortRef, clamped 0.75..1.3). Trusting
  // rivals barely count; wary ones count every coin.
  trustCatch: [1.7, 1.5, 1.25, 1, 0.8, 0.6, 0.45],
  shortRef: 0.4,
  // Caught: they still pay for what actually arrived, at this share. Costly, not ruinous.
  caughtPay: 0.5,
  // Counting a rival's goods before you answer: coins = max(inspectMin, fee x inspectK).
  // A gamble: a quick count finds a light sack or a switch most of the time, duds less often.
  inspectK: 0.55,
  inspectMin: 3,
  inspectFind: { light: 0.9, swap: 0.9, water: 0.5 },
  // Exposed bluff: 'walk' = they back off and leave (your record shows it);
  // 'fix' = they hand over the full amount after all.
  exposeMode: 'fix',
  trustCaughtLow: -1, // trust lost when caught (a Gossip spreads -1 more)
  // The market takes about this many coins' worth (at base price) of each good
  // per week, each way. Bigger trades go through rivals.
  marketCapCoins: 25,
  // Tagging a rival's type: checked after tagDeals more deals; right pays
  // tagRewardBase + tagRewardK x fee. A wrong tag locks that rival for tagLockWeeks.
  tagDeals: 3,
  tagRewardBase: 10,
  tagRewardK: 1.5,
  tagLockWeeks: 3,
  // Weekly specials: a buyer pays this much over price, a peddler sells this much under, for a few units.
  specialUp: 1.3,
  specialDown: 0.75,
  specialQty: 3,
  // Deals with the player: size in coins = (dealBase + dealK * fee) * 0.8..1.3,
  // so deals grow with the stall fee through the year.
  genShift: -0.02, // added to every type's generosity (difficulty knob)
  dealBase: 12,
  dealK: 3,
  // Rival-to-rival deals offscreen (a prisoner's dilemma per meeting), as
  // fractions of the stake (pdK * fee). Both fair: each +R. One cheats: +T / -S. Both cheat: -P each.
  pdK: 1.8,
  pdExp: 0.6, // rival income scales with fee^pdExp (normalised at fee 8)
  townK: 0.45, // every rival's own customers, in the same units
  pdR: 0.45,
  pdT: 0.8,
  pdS: 2.0,
  pdP: 0.4,
  pdRounds: 3,
  hoardShare: 0.15,
  tenseTrade: 0.7, // rival deal size multiplier in tense weeks
  preyChance: 1, // a Shark's extra round picks a still-trusting rival this often // share of spare cash a Hoarder spends ahead of a forecast spike
  // Trust below zero drifts back up by 1 every this many weeks for forgiving types.
  forgiveWeeks: 4,
  // Rivals turn wanted goods into cash at this premium (their own customers).
  wantPremium: [1.2, 1.4],
  // Trust (-3..3): a fair deal +1, a caught cheat trustCaughtLow, Gossip spreads -1.
  trustFair: 1,
  // Loan from the Moneylender (rewarded ad): fee + this cushion, 20% interest, 8 weeks.
  loanCushion: 40,
  lenderRate: 0.2,
  loanWeeks: 8,
  // ---- Ways to cheat (round 3) ----
  // Watered down: you keep this share of the promise back and hand over duds
  // instead. Found out a week later (type.nose); caught = repay the duds x waterFine, trust -2.
  waterKeep: 0.35,
  waterFloor: 0.6, // duds turn up in use: a friendly rival finds them almost as often as anyone
  waterSense: 0.28, // per week, for waterWeeks weeks: the duds can surface any week
  waterWeeks: 3,
  waterFine: 1.75,
  waterHeat: 1.8,
  // Switcheroo: hand over the same count of a good worth at most swapMax of the promised one.
  swapMax: 0.75,
  // Pay you later: hand over nothing. Always noticed the next night (trust to -3);
  // they come to collect (type.chase) value x iouFine.
  iouFine: 1.5,
  // Reputation ("heat", 0..heatMax): everyone counts closer (+heatCatch per point)
  // and offers less (-heatGen per point).
  heatMax: 10,
  heatCheat: 0.5, // a cheat nobody caught still leaves a trace
  heatLight: 0.3, // a light sack is small and quick: a smaller trace
  heatCaught: 2.5,
  heatGossip: 1,
  heatIou: 2.5,
  heatFair: -0.15,
  heatDecay: 0.2, // per week: talk dies down slowly
  heatCatch: 0.07,
  heatGen: 0.015,
  watchWeeks: 3, // caught: the whole lane counts you closer for this long
  watchCatch: 1.25,
  wiseK: 0.08, // each cheat on the same rival makes them sharper (max wiseMax)
  wiseMax: 1.7,
  leaderCatch: 1.15, // the leader (10%+ ahead) gets counted closer
  // Rubber band: whoever leads by leadBy+ pays levyRate of their lead over the next stall each week.
  levyFrom: 4,
  leadBy: 1.1,
  levyRate: 0.02,
  sharkHunt: 1.3, // Sharks visit the leader this much more (and always cheat them)
  sourWeeks: 6, // an Echo who finds your duds cheats you this long
  // Cheats on other stalls you saw or heard of (last laneMemory weeks) shift the odds:
  // how likely each kind of trader is to cheat another stall.
  laneMemory: 10,
  laneRate: { fair: 0.03, cheat: 0.9, mostly: 0.9, random: 0.5, sniffer: 0.5, echo: 0.25, grudge: 0.2, tf2t: 0.15 },
  // Mid-season shake-up at this share of a long level (26+ weeks).
  shakeAt: 0.6,
  // Things to spend coins on (cost = base + k x fee).
  shop: {
    forecast: [8, 2],
    cart: [20, 2], // market allowance x cartMult and a better sell price, for the rest of the level
    counter: [25, 3], // counting costs half and finds more
    gossip: [4, 1], // a true thing about one rival
    crier: [10, 2], // reputation - crierHeat, once every crierWeeks
  },
  cartMult: 1.5,
  cartSpread: 0.05,
  counterFind: 0.15,
  crierHeat: 3,
  crierWeeks: 4,
  // Trust: a fair deal adds 1 every fairRun deals; warmth above 1 fades after fadeWeeks without a deal.
  fairRun: 1,
  fadeWeeks: 5,
  // The Honest: more town trade, a partner after partnerDeals fair deals with you.
  honestTown: 1.3,
  honestWalk: 0.9, // chance the Honest refuses a rival it has caught cheating
  partnerDeals: 3,
  partnerGen: 0.08,
  // One-off offers: a bulk order, a plea for a loan, a tip for sale.
  bulkChance: 0.07,
  loanChance: 0.6, // when a visitor is short of cash
  loanRate: 0.25,
  loanDue: 3,
  tipChance: 0.05,
  tipPrice: [2, 0.3],
  // Confronting a rival who cheated you.
  shameWeeks: 4, // spread the word: their town trade drops to shameTown for this long
  shameTown: 0.3,
  cutWeeks: 6, // cut them off: they don't come by for this long
  // A wrong type guess costs tagWrongBase + tagWrongK x fee.
  tagWrongBase: 3,
  tagWrongK: 0.5,
  // Rivals in level 4+ sometimes pay coins next week (on credit) for this premium.
  creditChance: 0.3,
  creditPremium: 1.15,
};

// ---------------------------------------------------------------------------
// Ways to cheat: one in level 1, one more each level up to 4.

export const METHODS = {
  light: { name: 'Light sack', verb: 'hand over fewer than promised', from: 1 },
  water: { name: 'Watered down', verb: 'pass off duds in a full count', from: 2 },
  swap: { name: 'Switcheroo', verb: 'swap in something cheaper', from: 3 },
  iou: { name: 'Pay you later', verb: 'promise to pay next week, and not', from: 4 },
};
export const METHOD_IDS = Object.keys(METHODS);
export const methodsAt = (level) => METHOD_IDS.filter((m) => METHODS[m].from <= level);

// ---------------------------------------------------------------------------
// Goods

export const GOODS = {
  wheat: { name: 'Wheat', base: 10, unit: 'sack' },
  fish: { name: 'Fish', base: 8, unit: 'crate' },
  wool: { name: 'Wool', base: 12, unit: 'bale' },
  salt: { name: 'Salt', base: 6, unit: 'jar' },
  wood: { name: 'Wood', base: 9, unit: 'log' },
  cloth: { name: 'Cloth', base: 15, unit: 'bolt' },
  iron: { name: 'Iron', base: 20, unit: 'bar' },
  spices: { name: 'Spices', base: 30, unit: 'pouch' },
  gold: { name: 'Gold', base: 50, unit: 'nugget' },
  herbs: { name: 'Herbs', base: 25, unit: 'bundle' },
  // Unique items: one rival holds each; only trading gets them.
  pearl: { name: 'Pearl', base: 80, unit: 'pearl', unique: true },
  saffron: { name: 'Saffron', base: 60, unit: 'pinch', unique: true },
  map: { name: 'Treasure Map', base: 100, unit: 'map', unique: true },
};

export const CATALOG_6 = ['wheat', 'fish', 'wool', 'wood', 'cloth', 'herbs'];
export const CATALOG_8 = ['wheat', 'fish', 'wool', 'salt', 'wood', 'cloth', 'iron', 'herbs'];
export const CATALOG_10 = ['wheat', 'fish', 'wool', 'salt', 'wood', 'cloth', 'iron', 'spices', 'gold', 'herbs'];

/** Starting units for one picked good: about stockValuePerGood coins' worth. */
export function startUnits(good) {
  return Math.max(1, Math.round(BAL.stockValuePerGood / GOODS[good].base));
}

// ---------------------------------------------------------------------------
// Calendar: April to March, 52 weeks.

export const MONTHS = [
  { name: 'April', short: 'Apr', weeks: 4, season: 'Spring' },
  { name: 'May', short: 'May', weeks: 5, season: 'Spring' },
  { name: 'June', short: 'Jun', weeks: 4, season: 'Spring' },
  { name: 'July', short: 'Jul', weeks: 4, season: 'Summer' },
  { name: 'August', short: 'Aug', weeks: 5, season: 'Summer' },
  { name: 'September', short: 'Sep', weeks: 4, season: 'Summer' },
  { name: 'October', short: 'Oct', weeks: 4, season: 'Autumn' },
  { name: 'November', short: 'Nov', weeks: 5, season: 'Autumn' },
  { name: 'December', short: 'Dec', weeks: 4, season: 'Autumn' },
  { name: 'January', short: 'Jan', weeks: 4, season: 'Winter' },
  { name: 'February', short: 'Feb', weeks: 5, season: 'Winter' },
  { name: 'March', short: 'Mar', weeks: 4, season: 'Winter' },
];

/** { month, monthIndex, weekOfMonth, season } for week 1..52 */
export function calendar(week) {
  let w = ((week - 1) % 52) + 1;
  for (let i = 0; i < MONTHS.length; i++) {
    if (w <= MONTHS[i].weeks) return { month: MONTHS[i], monthIndex: i, weekOfMonth: w, season: MONTHS[i].season };
    w -= MONTHS[i].weeks;
  }
  return { month: MONTHS[11], monthIndex: 11, weekOfMonth: 4, season: 'Winter' };
}

// Fixed beats: learnable, so replays get smarter. weeks are inclusive ranges.
// mood: 'good' | 'calm' | 'tense'. sky: the scene's weather look.
export const BEATS = [
  { id: 'planting', from: 1, to: 4, title: 'Planting season', fx: { wheat: 1.3, herbs: 1.2 }, mood: 'good', sky: 'clear' },
  { id: 'fair', from: 7, to: 7, title: 'Spring fair', fx: { cloth: 1.6, fish: 1.3 }, mood: 'good', sky: 'clear' },
  { id: 'drought', from: 11, to: 13, title: 'Drought', fx: { wheat: 2, wood: 0.9 }, mood: 'tense', sky: 'dust' },
  { id: 'floods', from: 15, to: 17, title: 'Too much rain: floods', fx: { wood: 1.6, herbs: 1.5 }, mood: 'tense', sky: 'storm' },
  { id: 'ships', from: 20, to: 20, title: 'Trade ships arrive', fx: { spices: 0.6, cloth: 0.8 }, mood: 'good', sky: 'clear' },
  { id: 'harvest', from: 23, to: 26, title: 'Harvest', fx: { wheat: 0.5 }, mood: 'good', sky: 'clear' },
  { id: 'festival', from: 28, to: 28, title: 'Harvest festival', fx: { fish: 1.4, cloth: 1.4, pearl: 2 }, mood: 'good', sky: 'clear' },
  { id: 'frost', from: 31, to: 35, title: 'First frost', fx: { wool: 1.8, salt: 1.4 }, mood: 'calm', sky: 'frost' },
  { id: 'rain', from: 37, to: 37, title: 'Unexpected rain', fx: { wood: 1.5, salt: 1.3 }, mood: 'tense', sky: 'rain' },
  { id: 'feast', from: 39, to: 39, title: 'Winter feast', fx: { spices: 1.5, pearl: 2 }, mood: 'good', sky: 'snow' },
  { id: 'winter', from: 40, to: 43, title: 'Deep winter', fx: { wool: 2, fish: 1.5, wood: 1.5 }, mood: 'tense', sky: 'snow' },
  { id: 'famine', from: 44, to: 48, title: 'Famine risk', fx: { wheat: 1.6 }, mood: 'tense', sky: 'cold' },
  { id: 'thaw', from: 49, to: 52, title: 'Thaw', fx: { wool: 0.6 }, mood: 'calm', sky: 'clear' },
];

export function beatAt(week) {
  return BEATS.find((b) => week >= b.from && week <= b.to) || null;
}

// Random events. weeks = how long the effect holds. fee = fee multiplier.
export const EVENTS = {
  goldrush: { title: 'Gold rush', fx: { gold: 0.6 }, mood: 'good', sky: 'clear', weeks: 1, hint: 'Prospectors are coming down from the hills.' },
  war: { title: 'War rumours', fx: { iron: 2, gold: 1.5 }, mood: 'tense', sky: 'cloud', weeks: 2, hint: 'Soldiers seen on the north road.' },
  rats: { title: 'Rats in the granary', fx: {}, ratWheat: 0.3, mood: 'tense', sky: 'cloud', weeks: 1, hint: 'Something is scratching in the grain stores.' },
  pirates: { title: 'Pirates on the coast', fx: { spices: 2, saffron: 3 }, mood: 'tense', sky: 'storm', weeks: 1, hint: 'Black sails spotted off the coast.' },
  plague: { title: 'Plague', fx: { herbs: 2.5, fish: 0.7 }, mood: 'tense', sky: 'cloud', weeks: 2, hint: 'Coughing in the next town over.' },
  boom: { title: 'Building boom', fx: { wood: 1.5, iron: 1.5 }, mood: 'good', sky: 'clear', weeks: 2, hint: 'The lord wants a new bridge.' },
  wedding: { title: 'Royal wedding', fx: { cloth: 1.8, spices: 1.8, pearl: 2 }, mood: 'good', sky: 'clear', weeks: 1, hint: 'A royal engagement is rumoured.' },
  panic: { title: 'Bank panic', fx: { gold: 2 }, allFx: 0.9, mood: 'tense', sky: 'cloud', weeks: 1, hint: 'The moneychangers look nervous.' },
  tax: { title: 'Tax collector', fx: {}, fee: 2, mood: 'tense', sky: 'cloud', weeks: 1, hint: "The king's tax collector is on the road." },
  catch: { title: 'Big catch', fx: { fish: 0.6 }, mood: 'good', sky: 'clear', weeks: 1, hint: 'The boats are riding low in the water.' },
};

// Level 1 only knows these (its catalog has no gold, iron, spices or salt).
export const EVENTS_L1 = ['rats', 'plague', 'boom', 'wedding', 'catch'];

// ---------------------------------------------------------------------------
// Rival types. catch = base chance they notice your cheat (see BAL.trustCatch). visit = how often they
// walk up. gen = how generous their offers are (value they give / value they
// ask). Strategy names are implemented in rivals.js.

// Senses: catch = counts a light sack, nose = spots duds, eye = spots a switch,
// chase = comes to collect an unpaid debt. refund = pays back when you confront
// them. fav = their own favourite way to cheat. tell = how often they look
// shifty when they mean to cheat you; fidget = how often they look shifty anyway.
export const TYPES = {
  honest: { name: 'The Honest', blurb: 'Always fair. Often goes broke to Sharks.', strat: 'fair', catch: 0.15, nose: 0.2, eye: 0.25, chase: 0.1, refund: 0.9, fav: 'light', tell: 0, fidget: 0.17, visit: 1, gen: 1.2, forgive: true },
  shark: { name: 'The Shark', blurb: 'Cheats almost every time. Loves a switcheroo.', strat: 'mostly', catch: 0.5, nose: 0.45, eye: 0.5, chase: 0.9, refund: 0.1, fav: 'swap', tell: 0.55, fidget: 0.35, visit: 1.3, gen: 1.22, pd: 1.25, extraRounds: 1 },
  echo: { name: 'The Echo', blurb: 'Mirrors your last move: fair for fair, cheat for cheat. Forgives fast.', strat: 'echo', catch: 0.35, nose: 0.3, eye: 0.35, chase: 0.5, refund: 0.6, fav: 'light', tell: 0.3, fidget: 0.15, visit: 1, gen: 1.2, forgive: true, pd: 0.9 },
  stonewall: { name: 'The Stonewall', blurb: 'Fair until you cheat once. Then never again.', strat: 'grudge', catch: 0.6, nose: 0.35, eye: 0.6, chase: 0.85, refund: 0.2, fav: 'light', tell: 0.2, fidget: 0.12, visit: 1, gen: 1.2 },
  sniffer: { name: 'The Sniffer', blurb: 'Tests you early. Cheats you forever if you never hit back. Spots duds.', strat: 'sniffer', catch: 0.8, nose: 0.75, eye: 0.7, chase: 0.6, refund: 0.3, fav: 'water', tell: 0.2, fidget: 0.12, visit: 1, gen: 1.2 },
  softie: { name: 'The Softie', blurb: 'Only hits back after two cheats in a row.', strat: 'tf2t', catch: 0.3, nose: 0.2, eye: 0.3, chase: 0.15, refund: 0.8, fav: 'light', tell: 0.45, fidget: 0.2, visit: 1, gen: 1.2, forgive: true },
  dice: { name: 'The Dice', blurb: 'Fair or cheat: a coin flip every time.', strat: 'random', catch: 0.25, nose: 0.3, eye: 0.3, chase: 0.4, refund: 0.5, fav: 'iou', tell: 0.5, fidget: 0.25, visit: 1, gen: 1.25, forgive: true },
  whale: { name: 'The Whale', blurb: 'Fair, rarely visits, overpays big. Barely looks.', strat: 'fair', catch: 0.2, nose: 0.15, eye: 0.15, chase: 0.2, refund: 0.8, fav: 'light', tell: 0, fidget: 0.15, visit: 0.35, gen: 1.6, forgive: true },
  hoarder: { name: 'The Hoarder', blurb: 'Corners goods before shortages. Hits back if you cheat. Spots duds.', strat: 'echo', catch: 0.5, nose: 0.7, eye: 0.55, chase: 0.5, refund: 0.4, fav: 'water', tell: 0.3, fidget: 0.15, visit: 1, gen: 1.15, hoards: true, forgive: true, pd: 0.8 },
  panic: { name: 'The Panic Seller', blurb: 'Fair. Dumps stock cheap on bad news. Sweats a lot.', strat: 'fair', catch: 0.3, nose: 0.2, eye: 0.3, chase: 0.3, refund: 0.7, fav: 'light', tell: 0, fidget: 0.35, visit: 1, gen: 1.15, panics: true, forgive: true },
  gossip: { name: 'The Gossip', blurb: 'Fair, and tells everyone when you cheat.', strat: 'fair', catch: 0.6, nose: 0.45, eye: 0.6, chase: 0.5, refund: 0.6, fav: 'light', tell: 0, fidget: 0.15, visit: 1, gen: 1.2, gossips: true, forgive: true },
};

/** How sharp a type is against one way of cheating. */
export function senseOf(typeId, method) {
  const t = TYPES[typeId];
  return method === 'water' ? t.nose : method === 'swap' ? t.eye : method === 'iou' ? t.chase : t.catch;
}

// Looks (prop + colour) and names are dealt separately, and both are shuffled
// onto types every run. No hats, no outfits that copy anyone.
export const RIVAL_LOOKS = [
  { prop: 'scarf', color: '#2a9d8f' },
  { prop: 'cane', color: '#c0392b' },
  { prop: 'backpack', color: '#d4a017' },
  { prop: 'apron', color: '#6a994e' },
  { prop: 'glasses', color: '#8e5bb5' },
  { prop: 'pipe', color: '#8d6e63' },
  { prop: 'umbrella', color: '#7a8b3a' }, // olive: blue and white are the player's
  { prop: 'sack', color: '#e07a2f' },
  { prop: 'bowtie', color: '#d6588f' },
];

// Rival names: three pools of plain first names and nicknames, dealt evenly so
// no market is one crowd. First names only; the intros are our own.
export const NAME_POOLS = [
  [
    { name: 'Michael', intro: 'Says the stall is a hobby. Haggles like it isn\'t.' },
    { name: 'Trevor', intro: 'Talks fast, laughs louder, never sits down.' },
    { name: 'Franklin', intro: 'Young, sharp, and saving up for a bigger stall.' },
    { name: 'Arthur', intro: 'Quiet, tired eyes, keeps a very tidy ledger.' },
    { name: 'Dutch', intro: 'Big ideas about the market, bigger ideas about the future.' },
    { name: 'Sadie', intro: 'Drives a hard bargain and a harder cart.' },
    { name: 'John', intro: 'Says little. Pays in exact change.' },
  ],
  [
    { name: 'Joey', intro: 'Charming smile, shaky arithmetic.' }, // sitcom pool: at most one per market
    { name: 'Ross', intro: 'Corrects your sums whether you asked or not.' },
    { name: 'Rachel', intro: 'Has an eye for cloth and a nose for news.' },
    { name: 'Monica', intro: 'Counts every coin twice, then once more.' },
    { name: 'Chandler', intro: 'Hates setting a price. Never changes it after.' },
    { name: 'Phoebe', intro: 'Sells lucky charms on the side. Swears they work.' },
    { name: 'Gunther', intro: 'Rarely speaks. Remembers every deal.' },
  ],
  [
    { name: 'T-Rex', intro: 'Short arms, long memory.' },
    { name: 'Raptor', intro: 'Clever, quick, always counting the exits.' },
    { name: 'Spike', intro: 'Prickly to deal with, soft once you know them.' },
    { name: 'Dino', intro: 'Big, cheerful, knocks things off the counter.' },
    { name: 'Bronto', intro: 'Slow to start, impossible to rush.' },
    { name: 'Stego', intro: 'Thick-skinned. Insults bounce right off.' },
  ],
  [
    { name: 'Mabel', intro: 'Sells jam on the side and opinions for free.' },
    { name: 'Otis', intro: 'Hums while counting. Never loses count.' },
    { name: 'Hazel', intro: 'Up before the roosters, gone before the rain.' },
    { name: 'Felix', intro: 'Lucky, and knows it.' },
    { name: 'Nora', intro: 'Writes everything down in a tiny book.' },
    { name: 'Gus', intro: 'Big laugh, bigger cart.' },
    { name: 'Ivy', intro: 'Quiet voice, hard bargains.' },
  ],
];
/** Index of the sitcom-style pool in NAME_POOLS: at most one of these per market. */
export const SITCOM_POOL = 1;

export const PLAYER_LOOK = { name: 'You', prop: 'pencil', color: '#2f3e9e' };

// ---------------------------------------------------------------------------
// Levels. Fee each week = start + floor((week-1)/every) * step, plus the
// winter squeeze in full years (see feeFor).

const BASE_POOL = ['honest', 'shark', 'echo', 'hoarder', 'stonewall', 'sniffer', 'softie', 'dice'];

export const LEVELS = [
  null,
  {
    n: 1, title: 'First Spring', weeks: 13, rivals: 4, fixedTypes: ['honest', 'shark', 'echo', 'hoarder'],
    catalog: CATALOG_6, pick: 3, forecast: 1, eventChance: 0.2, events: EVENTS_L1, visitors: 3,
    fee: { start: 6, step: 2, every: 2 }, spoil: 0, uniques: [], rivalBoost: 1, pdMult: 0.7, genBonus: -0.09, rivalOnly: ['herbs'],
  },
  {
    n: 2, title: 'Spring and Summer', weeks: 26, rivals: 6, pool: ['honest', 'shark', 'echo', 'hoarder', 'stonewall', 'sniffer'],
    catalog: CATALOG_8, pick: 4, forecast: 0.9, eventChance: 0.3, visitors: 3,
    fee: { start: 6, step: 2, every: 3 }, spoil: 0, uniques: [], rivalBoost: 1, rivalOnly: ['herbs', 'iron'], genBonus: -0.03,
  },
  {
    n: 3, title: 'First Year', weeks: 52, rivals: 9, pool: BASE_POOL,
    catalog: CATALOG_10, pick: 5, forecast: 0.85, eventChance: 0.3, visitors: 3,
    fee: { start: 6, step: 2, every: 4, winter: true }, spoil: 0, uniques: ['pearl', 'saffron'], rivalBoost: 1, rivalOnly: ['herbs', 'spices', 'gold'], genBonus: -0.008,
  },
  {
    n: 4, title: 'Big Spenders', weeks: 52, rivals: 9, pool: [...BASE_POOL, 'whale', 'panic'],
    catalog: CATALOG_10, pick: 5, forecast: 0.85, eventChance: 0.33, visitors: 3,
    fee: { start: 6, step: 2, every: 3, winter: true }, spoil: 0, uniques: ['pearl', 'saffron'], rivalBoost: 1, rivalOnly: ['herbs', 'spices', 'gold'],
  },
  {
    n: 5, title: 'Loose Lips', weeks: 52, rivals: 9, pool: [...BASE_POOL, 'whale', 'panic', 'gossip'],
    catalog: CATALOG_10, pick: 5, forecast: 0.7, eventChance: 0.35, visitors: 3,
    fee: { start: 6, step: 2, every: 3, winter: true }, spoil: 0.05, uniques: ['pearl', 'saffron'], rivalBoost: 1, rivalOnly: ['herbs', 'spices', 'gold'],
  },
];
for (let n = 6; n <= 9; n++) {
  LEVELS.push({ ...LEVELS[5], n, title: ['', '', '', '', '', '', 'Bad Omens', 'Thin Margins', 'Old Grudges', 'Long Winter'][n], disasters: 1, mixSeed: n });
}
LEVELS.push({
  ...LEVELS[5], n: 10, title: 'Hard Year', disasters: 2, sharkWeight: 2, rivalBoost: 1.25, uniques: ['pearl', 'saffron', 'map'],
  fee: { start: 8, step: 2, every: 3, winter: true },
});

/** Rules for any level; 11+ is the endless "next year" (random seed each run). */
export function levelRules(n) {
  if (n <= 10) return LEVELS[n];
  return { ...LEVELS[10], n, title: `Year ${n - 2}`, endless: true };
}

export function feeFor(rules, week) {
  const f = rules.fee;
  let fee = f.start + Math.floor((week - 1) / f.every) * f.step;
  // Deep winter squeeze: from week 40 the fee climbs twice as fast.
  if (f.winter && week >= 40) fee += (Math.floor((week - 40) / f.every) + 1) * f.step;
  return fee;
}

export const DISASTERS = ['war', 'plague', 'pirates', 'panic'];
