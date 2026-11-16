// 5-7 card hand evaluator. Score is an integer: higher wins, equal ties.
// Layout: category (1..9) * 15^5 + 5 base-15 kickers, so comparisons are exact.
import { rankOf, suitOf } from "./cards.js";

export const CATEGORY = {
  HIGH: 1,
  PAIR: 2,
  TWO_PAIR: 3,
  TRIPS: 4,
  STRAIGHT: 5,
  FLUSH: 6,
  FULL_HOUSE: 7,
  QUADS: 8,
  STRAIGHT_FLUSH: 9,
};

export const CATEGORY_NAMES = {
  1: "High card",
  2: "Pair",
  3: "Two pair",
  4: "Three of a kind",
  5: "Straight",
  6: "Flush",
  7: "Full house",
  8: "Four of a kind",
  9: "Straight flush",
};

const K = 15 ** 5;

function score(category, kickers) {
  let value = category * K;
  for (let i = 0; i < 5; i += 1) {
    value += (kickers[i] ?? 0) * 15 ** (4 - i);
  }
  return value;
}

function straightHigh(rankSet) {
  // rankSet: Set of ranks 2..14. Returns high card of best straight, else 0.
  let mask = 0;
  for (const rank of rankSet) mask |= 1 << rank;
  if (rankSet.has(14)) mask |= 1 << 1; // wheel
  for (let high = 14; high >= 5; high -= 1) {
    const window = 0b11111 << (high - 4);
    if ((mask & window) === window) return high;
  }
  return 0;
}

export function evaluate(cards) {
  if (cards.length < 5 || cards.length > 7) {
    throw new Error(`evaluate needs 5-7 cards, got ${cards.length}`);
  }
  const rankCounts = new Array(15).fill(0);
  const bySuit = [[], [], [], []];
  for (const card of cards) {
    const rank = rankOf(card);
    rankCounts[rank] += 1;
    bySuit[suitOf(card)].push(rank);
  }
  const rankSet = new Set();
  for (let rank = 2; rank <= 14; rank += 1) {
    if (rankCounts[rank] > 0) rankSet.add(rank);
  }

  // Flush?
  let flushRanks = null;
  for (const ranks of bySuit) {
    if (ranks.length >= 5) {
      flushRanks = [...ranks].sort((a, b) => b - a);
      break;
    }
  }

  if (flushRanks) {
    const high = straightHigh(new Set(flushRanks));
    if (high > 0) return score(CATEGORY.STRAIGHT_FLUSH, [high]);
  }

  // Groups sorted by (count desc, rank desc).
  const groups = [];
  for (let rank = 14; rank >= 2; rank -= 1) {
    if (rankCounts[rank] > 0) groups.push({ rank, count: rankCounts[rank] });
  }
  groups.sort((a, b) => b.count - a.count || b.rank - a.rank);

  if (groups[0].count === 4) {
    const kicker = groups.find((g) => g.count < 4).rank;
    return score(CATEGORY.QUADS, [groups[0].rank, kicker]);
  }
  if (groups[0].count === 3) {
    const pair = groups.find((g, i) => i > 0 && g.count >= 2);
    if (pair) return score(CATEGORY.FULL_HOUSE, [groups[0].rank, pair.rank]);
  }
  if (flushRanks) {
    return score(CATEGORY.FLUSH, flushRanks.slice(0, 5));
  }
  const boardHigh = straightHigh(rankSet);
  if (boardHigh > 0) return score(CATEGORY.STRAIGHT, [boardHigh]);
  if (groups[0].count === 3) {
    const kickers = groups.filter((g) => g.count === 1).map((g) => g.rank).slice(0, 2);
    return score(CATEGORY.TRIPS, [groups[0].rank, ...kickers]);
  }
  if (groups[0].count === 2 && groups[1]?.count === 2) {
    const kicker = groups.find((g) => g.count === 1).rank;
    return score(CATEGORY.TWO_PAIR, [groups[0].rank, groups[1].rank, kicker]);
  }
  if (groups[0].count === 2) {
    const kickers = groups.filter((g) => g.count === 1).map((g) => g.rank).slice(0, 3);
    return score(CATEGORY.PAIR, [groups[0].rank, ...kickers]);
  }
  return score(
    CATEGORY.HIGH,
    groups.map((g) => g.rank).slice(0, 5),
  );
}

export function categoryOf(cards) {
  return Math.floor(evaluate(cards) / K);
}

export function categoryNameOf(cards) {
  return CATEGORY_NAMES[categoryOf(cards)];
}

// Compare two equal-length-or-not card sets. >0 a wins, <0 b wins, 0 tie.
export function compareHands(a, b) {
  return evaluate(a) - evaluate(b);
}
