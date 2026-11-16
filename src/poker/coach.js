// Suggestion engine. Preflop = chart lookups. Postflop = solver-inspired
// heuristics (equity vs pot odds, MDF, SPR, board texture). Suggestions are
// labeled approximations, not solver output.
import { rankOf, suitOf } from "./cards.js";
import { equity, breakevenEquity, mdf } from "./equity.js";
import { handClassOf, inRfi, vsOpen, vsThreeBet, openerGroup } from "./ranges.js";
import {
  boardTexture,
  countOutsApproximation,
  handStrengthBucket,
  isOverpair,
  madeHand,
  topPair,
} from "./draws.js";
import { CATEGORY } from "./evaluator.js";

export const POSITIONS = ["UTG", "HJ", "CO", "BTN", "SB", "BB"];

function holeClass(hole) {
  return handClassOf(rankOf(hole[0]), suitOf(hole[0]), rankOf(hole[1]), suitOf(hole[1]));
}

function fmtPct(x) {
  return `${Math.round(x * 100)}%`;
}

export function suggestPreflop({ hole, position, facing = { type: "unopened" }, stackBb = 100 }) {
  const hand = holeClass(hole);
  const reasons = [];
  if (facing.type === "unopened") {
    if (inRfi(hand, position)) {
      const sizeBb = position === "SB" ? 3 : 2.5;
      reasons.push(`${hand} is in the ${position} open range (${fmtPct(stackBb / 100)} deep).`);
      reasons.push(`Standard open ${sizeBb}bb balances value hands with steals.`);
      return { street: "preflop", action: "open", sizeBb, reasons, chart: true };
    }
    reasons.push(`${hand} is outside the ${position} open range — opening it loses money long-term.`);
    return { street: "preflop", action: "fold", reasons, chart: true };
  }
  if (facing.type === "open") {
    const group = openerGroup(facing.openerPos);
    const decision = vsOpen(hand, group);
    reasons.push(`Against a ${facing.openerPos} open (${group} range), ${hand} charts as: ${decision}.`);
    if (decision === "3-bet") {
      const sizeBb = Math.round(facing.sizeBb * 3.2 * 2) / 2;
      reasons.push("3-bet for value/fold-equity; size ~3.2x the open in position.");
      return { street: "preflop", action: "3-bet", sizeBb, reasons, chart: true };
    }
    if (decision === "call") {
      reasons.push("Call keeps the opener's dominated hands in and realizes equity in position.");
      return { street: "preflop", action: "call", reasons, chart: true };
    }
    return { street: "preflop", action: "fold", reasons, chart: true };
  }
  if (facing.type === "3bet") {
    const decision = vsThreeBet(hand);
    reasons.push(`Against a 3-bet, ${hand} charts as: ${decision}.`);
    if (decision === "4-bet") {
      return { street: "preflop", action: "4-bet", sizeBb: 22, reasons, chart: true };
    }
    if (decision === "call") {
      reasons.push("Call in position; 4-betting turns a medium hand face-up.");
      return { street: "preflop", action: "call", reasons, chart: true };
    }
    return { street: "preflop", action: "fold", reasons, chart: true };
  }
  return { street: "preflop", action: "fold", reasons: ["Unknown spot."], chart: false };
}

export function suggestPostflop({
  hole,
  board,
  street,
  pot,
  toCall,
  stackBehind,
  inPosition,
  betSize = 0,
  equitySamples = 4000,
}) {
  const stats = equity(hole, board, 1, { samples: equitySamples, seed: 1234 });
  const rawEquity = stats.equity;
  const { outs, flush, oesd, gutshot } = countOutsApproximation(hole, board);
  const made = madeHand(hole, board);
  const bucket = handStrengthBucket(hole, board, rawEquity);
  const texture = boardTexture(board);
  const spr = stackBehind / Math.max(1, pot);
  const reasons = [
    `Raw equity vs a random hand: ${fmtPct(rawEquity)}${outs > 0 ? ` (${outs} outs: ${[
      flush && "flush",
      oesd && "OESD",
      gutshot && "gutshot",
    ]
      .filter(Boolean)
      .join(", ")})` : ""}.`,
    `Made hand: ${made.name}. Board: ${texture.paired ? "paired" : "unpaired"}, ${texture.wet ? "wet" : "dry"}. SPR ${spr.toFixed(1)}.`,
  ];

  if (toCall <= 0) {
    // Nobody bet: decide bet or check.
    if (bucket === "strong") {
      const frac = texture.wet ? 0.75 : 0.6;
      reasons.push("Strong hands bet for value and protection; larger on wet boards that hit calling ranges.");
      return { street, action: "bet", sizeFrac: frac, reasons, stats: pack(stats, spr, outs, made.name) };
    }
    if (bucket === "medium") {
      if (inPosition && texture.wet) {
        reasons.push("Medium strength in position on a wet board: check back to control the pot and realize equity.");
        return { street, action: "check", reasons, stats: pack(stats, spr, outs, made.name) };
      }
      reasons.push("Medium strength: small bet for thin value and to deny free equity to overcards.");
      return { street, action: "bet", sizeFrac: 0.33, reasons, stats: pack(stats, spr, outs, made.name) };
    }
    if (bucket === "draw" || (bucket === "weak-draw" && inPosition)) {
      reasons.push("Strong draw: semi-bluff bets win two ways — folds now, or hitting the draw later.");
      return { street, action: "bet", sizeFrac: 0.5, reasons, stats: pack(stats, spr, outs, made.name) };
    }
    reasons.push("Weak holding with little fold equity: check and give up unimproved.");
    return { street, action: "check", reasons, stats: pack(stats, spr, outs, made.name) };
  }

  // Facing a bet.
  const need = breakevenEquity(toCall, pot + toCall);
  const defense = mdf(pot - betSize, betSize);
  reasons.push(
    `Need ${fmtPct(need)} equity to call (pot odds); MDF vs this sizing is ${fmtPct(defense)}.`,
  );
  const { category } = made;
  const isNutsish = category >= CATEGORY.TRIPS || isOverpair(hole, board);
  if (isNutsish && spr > 1.5 && toCall < stackBehind) {
    reasons.push("Near-nut strength with room behind: raise for value before the pot gets small relative to stacks.");
    return { street, action: "raise", sizeMult: 3, reasons, stats: pack(stats, spr, outs, made.name) };
  }
  const impliedBoost = outs >= 8 && spr > 3 ? 0.06 : 0;
  if (rawEquity + impliedBoost >= need * 0.95) {
    if (impliedBoost > 0) {
      reasons.push("Raw equity is slightly short, but a big draw with deep stacks adds implied odds — call.");
    } else if (topPair(hole, board)) {
      reasons.push("Top pair clears the pot-odds bar; raising folds out worse and keeps in better.");
    } else {
      reasons.push("Equity clears the pot-odds bar — call rather than fold.");
    }
    return { street, action: "call", reasons, stats: pack(stats, spr, outs, made.name) };
  }
  reasons.push("Equity falls well short of the price, with no draw or implied odds to make up the gap — fold.");
  return { street, action: "fold", reasons, stats: pack(stats, spr, outs, made.name) };
}

function pack(eq, spr, outs, madeName) {
  return { equity: eq.equity, exact: eq.exact, spr, outs, made: madeName };
}

export function describeSuggestion(s) {
  if (s.action === "open" || s.action === "3-bet" || s.action === "4-bet") {
    return `${s.action} to ${s.sizeBb}bb`;
  }
  if (s.action === "bet") return `bet ${Math.round(s.sizeFrac * 100)}% pot`;
  if (s.action === "raise") return `raise ~${s.sizeMult}x`;
  return s.action;
}
