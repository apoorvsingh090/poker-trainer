// Board/hand texture analysis: draws, made hands, board texture.
import { rankOf, suitOf } from "./cards.js";
import { categoryOf, categoryNameOf, CATEGORY } from "./evaluator.js";

export function suitCounts(cards) {
  const counts = [0, 0, 0, 0];
  for (const card of cards) counts[suitOf(card)] += 1;
  return counts;
}

export function flushDraw(cards) {
  const counts = suitCounts(cards);
  const suit = counts.findIndex((n) => n === 4);
  return suit >= 0 ? { suit, outs: 9 } : null;
}

export function straightDraws(cards) {
  // Returns { oesd, gutshot } based on ranks present. Hole participation
  // is the caller's concern (we analyze the combined 5-7 cards).
  const present = new Set(cards.map(rankOf));
  if (present.has(14)) present.add(1);
  let oesd = false;
  let gutshot = false;
  for (let low = 1; low <= 10; low += 1) {
    let missing = 0;
    let missingEnd = false;
    for (let r = low; r < low + 5; r += 1) {
      if (!present.has(r === 1 ? 1 : r)) {
        missing += 1;
        if (r === low || r === low + 4) missingEnd = true;
      }
    }
    if (missing === 1) {
      // Open-ended only if the missing card is playable (rank 2..14).
      if (missingEnd) {
        const missingRank = !present.has(low === 1 ? 1 : low) ? low : low + 4;
        if (missingRank >= 2 && missingRank <= 14) oesd = true;
        else gutshot = true;
      } else {
        gutshot = true;
      }
    }
  }
  return { oesd, gutshot };
}

export function countOutsApproximation(hole, board) {
  const cards = [...hole, ...board];
  const draws = straightDraws(cards);
  const flush = flushDraw(cards);
  let outs = 0;
  if (flush) outs += 9;
  if (draws.oesd) outs += 8;
  else if (draws.gutshot) outs += 4;
  return { outs, flush: Boolean(flush), ...draws };
}

export function madeHand(hole, board) {
  const cards = [...hole, ...board];
  const category = categoryOf(cards);
  return { category, name: categoryNameOf(cards) };
}

export function topBoardRank(board) {
  return Math.max(...board.map(rankOf));
}

export function isOverpair(hole, board) {
  if (board.length === 0) return false;
  const [a, b] = hole.map(rankOf);
  if (a !== b) return false;
  return a > topBoardRank(board);
}

export function topPair(hole, board) {
  if (board.length === 0) return false;
  const top = topBoardRank(board);
  return hole.some((c) => rankOf(c) === top);
}

export function boardTexture(board) {
  const ranks = board.map(rankOf);
  const paired = new Set(ranks).size < ranks.length;
  const suitedMax = Math.max(...suitCounts(board));
  const present = new Set(ranks);
  if (present.has(14)) present.add(1);
  let connected = false;
  for (let low = 1; low <= 10; low += 1) {
    let count = 0;
    for (let r = low; r < low + 5; r += 1) if (present.has(r)) count += 1;
    if (count >= 3) {
      connected = true;
      break;
    }
  }
  return {
    paired,
    monotone: suitedMax >= 3 && board.length >= 3,
    flushPossible: suitedMax >= 3,
    connected,
    wet: suitedMax >= 3 || connected,
  };
}

export function handStrengthBucket(hole, board, equityVsRandom) {
  const { category } = madeHand(hole, board);
  if (category >= CATEGORY.TRIPS || isOverpair(hole, board)) return "strong";
  if (category === CATEGORY.TWO_PAIR) return "strong";
  if (category === CATEGORY.PAIR) {
    if (topPair(hole, board)) return equityVsRandom > 0.55 ? "strong" : "medium";
    return "medium";
  }
  const { outs } = countOutsApproximation(hole, board);
  if (outs >= 8) return "draw";
  if (equityVsRandom > 0.5) return "medium";
  if (outs >= 4) return "weak-draw";
  return "air";
}
