// Rendering helpers: cards, range grids.
import { rankOf, suitOf, RANKS, SUIT_SYMBOLS } from "../poker/cards.js";
import { expandRange } from "../poker/ranges.js";

export function cardHTML(card, small = false, faceDown = false) {
  if (faceDown) return `<div class="card${small ? " small" : ""} back"></div>`;
  const rank = RANKS[rankOf(card) - 2];
  const suit = "cdhs"[suitOf(card)];
  const red = suit === "h" || suit === "d" ? " red" : "";
  return `<div class="card${small ? " small" : ""}${red}">${rank}<span class="suit">${SUIT_SYMBOLS[suit]}</span></div>`;
}

export function cardsHTML(cards, small = false, faceDown = false) {
  return `<div class="cards">${cards.map((c) => cardHTML(c, small, faceDown)).join("")}</div>`;
}

const GRID_ORDER = ["A", "K", "Q", "J", "T", "9", "8", "7", "6", "5", "4", "3", "2"];

function cellClass(hand, openSet) {
  if (!openSet.has(hand)) return "";
  return hand.length === 2 ? "pair-open" : "open";
}

export function rangeGridHTML(tokens) {
  const openSet = expandRange(tokens);
  let html = `<div class="range-grid">`;
  for (const row of GRID_ORDER) {
    for (const col of GRID_ORDER) {
      let hand;
      if (row === col) hand = `${row}${col}`;
      else {
        const ri = GRID_ORDER.indexOf(row);
        const ci = GRID_ORDER.indexOf(col);
        hand = ri < ci ? `${row}${col}s` : `${row}${col}o`;
      }
      html += `<div class="cell ${cellClass(hand, openSet)}" title="${hand}">${hand}</div>`;
    }
  }
  return `${html}</div>`;
}
