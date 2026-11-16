// Equity calculator: exact enumeration when the tree is small,
// seeded Monte Carlo sampling otherwise.
import { fullDeck, makeRng, removeCards } from "./cards.js";
import { evaluate } from "./evaluator.js";

function heroScore(hero, board) {
  return evaluate([...hero, ...board]);
}

function enumerate(result, hero, board, stub, opponents, unknown, pick, start, depth) {
  if (depth === unknown) {
    const hands = [];
    let offset = 0;
    for (let o = 0; o < opponents; o += 1) {
      hands.push([stub[offset], stub[offset + 1]]);
      offset += 2;
    }
    const fullBoard = [...board];
    for (let i = offset; i < stub.length; i += 1) fullBoard.push(stub[i]);
    const mine = heroScore(hero, fullBoard);
    let win = true;
    let tie = true;
    for (const hand of hands) {
      const theirs = heroScore(hand, fullBoard);
      if (theirs > mine) {
        win = false;
        tie = false;
        break;
      }
      if (theirs < mine) tie = false;
    }
    result.total += 1;
    if (tie) result.ties += 1;
    else if (win) result.wins += 1;
    else result.losses += 1;
    return;
  }
  for (let i = start; i < pick.length; i += 1) {
    stub[depth] = pick[i];
    enumerate(result, hero, board, stub, opponents, unknown, pick, i + 1, depth + 1);
  }
}

function nChooseK(n, k) {
  let num = 1;
  for (let i = 0; i < k; i += 1) num = (num * (n - i)) / (i + 1);
  return num;
}

export function equity(hero, board = [], opponents = 1, options = {}) {
  const { samples = 20000, seed = null, exactLimit = 120000 } = options;
  const known = [...hero, ...board];
  const remaining = removeCards(fullDeck(), known);
  const needBoard = 5 - board.length;
  const unknown = opponents * 2 + needBoard;
  const combos = nChooseK(remaining.length, unknown);

  const result = { total: 0, wins: 0, ties: 0, losses: 0, exact: false };
  if (combos <= exactLimit) {
    result.exact = true;
    enumerate(result, hero, board, new Array(unknown), opponents, unknown, remaining, 0, 0);
  } else {
    const rng = seed === null ? Math.random : makeRng(seed);
    const pool = [...remaining];
    for (let s = 0; s < samples; s += 1) {
      // Partial Fisher-Yates: draw `unknown` cards.
      const drawn = [];
      for (let i = 0; i < unknown; i += 1) {
        const j = i + Math.floor(rng() * (pool.length - i));
        [pool[i], pool[j]] = [pool[j], pool[i]];
        drawn.push(pool[i]);
      }
      const hands = [];
      for (let o = 0; o < opponents; o += 1) {
        hands.push([drawn[o * 2], drawn[o * 2 + 1]]);
      }
      const fullBoard = [...board, ...drawn.slice(opponents * 2)];
      const mine = heroScore(hero, fullBoard);
      let win = true;
      let tie = true;
      for (const hand of hands) {
        const theirs = heroScore(hand, fullBoard);
        if (theirs > mine) {
          win = false;
          tie = false;
          break;
        }
        if (theirs < mine) tie = false;
      }
      result.total += 1;
      if (tie) result.ties += 1;
      else if (win) result.wins += 1;
      else result.losses += 1;
    }
  }
  result.equity = (result.wins + result.ties / 2) / Math.max(1, result.total);
  return result;
}

// Pot odds: equity needed to profitably call.
export function breakevenEquity(toCall, potAfterCall) {
  if (toCall <= 0) return 0;
  return toCall / potAfterCall;
}

// Minimum defense frequency vs a bet of `bet` into `pot`.
export function mdf(pot, bet) {
  if (bet <= 0) return 1;
  return pot / (pot + bet);
}
