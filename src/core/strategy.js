// strategy.js: how each hidden type decides Fair or Cheat against one
// partner (you, or another rival offscreen), and how it remembers what that
// partner did. A memory object is per (type holder -> partner) pair.
//
// Every decision uses what the holder PERCEIVED, not the truth: a cheat they
// failed to catch looks fair to them.

export function newMemory() {
  return { last: null, grudge: false, consec: 0, sniff: 0, punished: false, deals: 0 };
}

/**
 * @param {string} strat  'fair' | 'cheat' | 'mostly' | 'echo' | 'grudge' | 'sniffer' | 'tf2t' | 'random'
 * @param {object} mem    the holder's memory of this partner
 * @param {() => number} roll  rng in [0, 1)
 * @returns {'fair' | 'cheat'}
 */
export function decide(strat, mem, roll) {
  switch (strat) {
    case 'fair':
      return 'fair';
    case 'cheat':
      return 'cheat';
    case 'echo':
      return mem.last === 'cheat' ? 'cheat' : 'fair';
    case 'grudge':
      return mem.grudge ? 'cheat' : 'fair';
    case 'tf2t':
      return mem.consec >= 2 ? 'cheat' : 'fair';
    case 'random':
      return roll() < 0.5 ? 'cheat' : 'fair';
    case 'mostly':
      // Cheats most of the time, so a shifty face isn't proof.
      return roll() < 0.8 ? 'cheat' : 'fair';
    case 'sniffer':
      // Test: fair, cheat, fair. Then: hit back ever? play Echo. Never? exploit.
      if (mem.sniff < 3) return ['fair', 'cheat', 'fair'][mem.sniff];
      if (mem.punished) return mem.last === 'cheat' ? 'cheat' : 'fair';
      return 'cheat';
    default:
      return 'fair';
  }
}

/**
 * Record one settled deal.
 * @param {object} mem
 * @param {'fair'|'cheat'} seen  what the partner seemed to do
 * @param {'fair'|'cheat'} mine  what the holder did
 */
export function remember(mem, seen, mine) {
  mem.deals++;
  mem.last = seen;
  if (seen === 'cheat') {
    mem.grudge = true;
    mem.consec++;
    // A Sniffer counts any hit back that comes after its own test cheat.
    if (mem.sniff >= 2) mem.punished = true;
  } else {
    mem.consec = 0;
  }
  if (mem.sniff < 3) mem.sniff++;
  void mine;
}
