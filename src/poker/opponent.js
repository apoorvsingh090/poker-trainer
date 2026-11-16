// Range-based opponent AI. All levels use the same chart/coach core;
// difficulty controls mistake rate, looseness, and bluff frequency.
import { rankOf, suitOf } from "./cards.js";
import { handClassOf, inRfi, vsOpen, vsThreeBet, openerGroup } from "./ranges.js";
import { suggestPostflop } from "./coach.js";
import { countOutsApproximation } from "./draws.js";
import { legalActions, toCallAmount } from "./hand.js";

export const LEVELS = {
  fish: { error: 0.35, loosen: 0.3, callMult: 0.55, bluffFreq: 0.04, label: "Fish" },
  reg: { error: 0.12, loosen: 0.08, callMult: 0.9, bluffFreq: 0.14, label: "Reg" },
  shark: { error: 0.04, loosen: 0.02, callMult: 1.0, bluffFreq: 0.24, label: "Shark" },
};

function holeClass(hole) {
  return handClassOf(rankOf(hole[0]), suitOf(hole[0]), rankOf(hole[1]), suitOf(hole[1]));
}

function maybeRandom(rng, p) {
  return rng() < p;
}

function randomPreflopAction(legal, rng) {
  // Weighted random mistake: mostly call, sometimes fold, rarely raise.
  const roll = rng();
  if (legal.includes("3-bet") && roll > 0.93) return { action: "3-bet" };
  if (legal.includes("call") && roll > 0.3) return { action: "call" };
  return { action: "fold" };
}

export function decidePreflop({ hole, position, facing, sizeBb = 2.5, level = "reg", rng = Math.random }) {
  const cfg = LEVELS[level];
  const hand = holeClass(hole);
  const legal = facing.type === "unopened" ? ["fold", "open"] : ["fold", "call", "3-bet"];

  if (maybeRandom(rng, cfg.error)) return randomPreflopAction(legal, rng);

  if (facing.type === "unopened") {
    if (inRfi(hand, position)) return { action: "open", sizeBb: position === "SB" ? 3 : 2.5 };
    if (maybeRandom(rng, cfg.loosen)) return { action: "open", sizeBb: 2.5 };
    return { action: "fold" };
  }
  const group = openerGroup(facing.openerPos);
  const chart = facing.type === "3bet" ? vsThreeBet(hand) : vsOpen(hand, group);
  if (chart === "3-bet" || chart === "4-bet") return { action: facing.type === "3bet" ? "4-bet" : "3-bet" };
  if (chart === "call") return { action: "call" };
  if (maybeRandom(rng, cfg.loosen)) return { action: "call" };
  return { action: "fold" };
}

export function decidePostflop(args) {
  const { hole, board, level = "reg", rng = Math.random, inPosition, toCall } = args;
  const cfg = LEVELS[level];
  const suggestion = suggestPostflop({ ...args, equitySamples: 2500 });

  if (maybeRandom(rng, cfg.error)) {
    // Random mistake among sensible options.
    const opts = toCall > 0 ? ["fold", "call"] : ["check", "bet"];
    const pick = opts[Math.floor(rng() * opts.length)];
    if (pick === "bet") return { action: "bet", sizeFrac: 0.5 };
    return { action: pick };
  }

  if (suggestion.action === "fold" && toCall > 0) {
    // Loose levels talk themselves into hero calls.
    const stats = suggestion.stats;
    const pot = args.pot;
    const need = toCall / (pot + toCall);
    if (stats.equity > need * cfg.callMult) return { action: "call" };
    return { action: "fold" };
  }

  if (suggestion.action === "check" && toCall <= 0) {
    const { outs } = countOutsApproximation(hole, board);
    if ((outs >= 4 || !inPosition) && maybeRandom(rng, cfg.bluffFreq)) {
      return { action: "bet", sizeFrac: 0.5 };
    }
    return { action: "check" };
  }

  return suggestion;
}

// Translate an AI/coach decision into a legal engine action.
export function toEngineAction(hand, seat, d) {
  const legal = legalActions(hand, seat);
  const s = hand.seats[seat];
  const clampStack = (amount) => Math.min(Math.max(amount, 0), s.stack + s.committed);
  if (d.action === "open") {
    if (hand.street === "preflop") return { type: "raise", amount: clampStack(d.sizeBb) };
    return { type: "bet", amount: clampStack(d.sizeBb) };
  }
  if (d.action === "bet") {
    const amount = Math.max(1, hand.pot * (d.sizeFrac ?? 0.5));
    return { type: "bet", amount: clampStack(amount) };
  }
  if (d.action === "3-bet" || d.action === "4-bet" || d.action === "raise") {
    const base = d.action === "3-bet" ? hand.currentBet * 3 : hand.currentBet * 2.5;
    if (!legal.includes("raise")) return { type: "call" };
    return { type: "raise", amount: clampStack(base) };
  }
  if (d.action === "call") {
    if (toCallAmount(hand, seat) <= 0) return { type: "check" };
    return { type: toCallAmount(hand, seat) >= s.stack ? "call-allin" : "call" };
  }
  if (d.action === "check" && legal.includes("check")) return { type: "check" };
  return { type: "fold" };
}
