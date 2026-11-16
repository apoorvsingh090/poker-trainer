// Preflop range charts for 6-max NLHE cash (100bb), solver-inspired defaults.
// Ranges are written in shorthand and expanded to the 169 hand classes.
// Notation per token: "AA" pair, "AKs" suited, "AKo" offsuit,
// "TT+" pairs TT..AA, "ATs+" suited Aces AT..AK, "T9s-76s" suited connector span,
// "KQo-..."
import { RANKS } from "./cards.js";

const RANK_INDEX = Object.fromEntries([...RANKS].map((r, i) => [r, i]));

function expandPairRange(token) {
  // "TT+" or "77"
  const plus = token.endsWith("+");
  const base = plus ? token.slice(0, 2) : token;
  const lo = RANK_INDEX[base[0]];
  const out = [];
  for (let i = lo; i <= 12; i += 1) {
    if (!plus && i !== lo) break;
    const r = RANKS[i];
    out.push(`${r}${r}`);
  }
  if (!plus) return [`${base[0]}${base[1]}`];
  return out;
}

function expandSuitedRange(token) {
  // "ATs+" or "T9s-76s" or "KQs"
  if (token.includes("-")) {
    const [hi, lo] = token.split("-");
    const hiHigh = RANK_INDEX[hi[0]];
    const loHigh = RANK_INDEX[lo[0]];
    const out = [];
    for (let i = hiHigh; i >= loHigh; i -= 1) {
      const high = RANKS[i];
      const low = RANKS[i - (hiHigh - RANK_INDEX[hi[1]])];
      if (RANK_INDEX[low] < 0 || RANK_INDEX[low] >= i) continue;
      out.push(`${high}${low}s`);
    }
    return out;
  }
  const high = token[0];
  const low = token[1];
  const suited = token[2] === "s";
  const suffix = suited ? "s" : "o";
  if (token.endsWith("+")) {
    const out = [];
    const hiIdx = RANK_INDEX[high];
    for (let i = RANK_INDEX[low]; i < hiIdx; i += 1) {
      out.push(`${high}${RANKS[i]}${suffix}`);
    }
    return out;
  }
  return [`${high}${low}${suffix}`];
}

export function expandToken(token) {
  const t = token.trim();
  if (/^[23456789TJQKA]{2}\+$/.test(t)) return expandPairRange(t);
  if (/^[23456789TJQKA]{2}$/.test(t)) return [t];
  if (/^[23456789TJQKA]{2}[so]\+?$/.test(t) || /^[23456789TJQKA]{2}s-[23456789TJQKA]{2}s$/.test(t)) {
    return expandSuitedRange(t);
  }
  // Offsuit span like "KQo-QJo"
  if (/^[23456789TJQKA]{2}o-[23456789TJQKA]{2}o$/.test(t)) {
    const [hi, lo] = t.split("-");
    const out = [];
    for (let i = RANK_INDEX[hi[1]]; i >= RANK_INDEX[lo[1]]; i -= 1) {
      out.push(`${hi[0]}${RANKS[i]}o`);
    }
    return out;
  }
  throw new Error(`Bad range token: ${t}`);
}

export function expandRange(tokens) {
  const set = new Set();
  for (const token of tokens) {
    for (const hand of expandToken(token)) set.add(hand);
  }
  return set;
}

// Canonical class for two hole cards, e.g. "AKs", "TT", "QJo".
export function handClassOf(r1, s1, r2, s2) {
  const c1 = RANKS[r1 - 2];
  const c2 = RANKS[r2 - 2];
  if (r1 === r2) return `${c1}${c2}`;
  const hi = r1 > r2 ? c1 : c2;
  const lo = r1 > r2 ? c2 : c1;
  return `${hi}${lo}${s1 === s2 ? "s" : "o"}`;
}

// --- Charts (100bb, rake-aware, solver-inspired) ---

const RFI = {
  UTG: ["55+", "ATs+", "A5s", "A4s", "KTs+", "QTs+", "JTs", "T9s", "98s", "AKo", "AQo", "AJo", "KQo"],
  HJ: ["66+", "A2s+", "KTs+", "QTs+", "JTs", "T9s", "98s", "AJo+", "KQo"],
  CO: ["55+", "A2s+", "K9s+", "Q9s+", "J9s+", "T8s+", "98s", "87s", "76s", "ATo+", "KJo+", "QJo"],
  BTN: [
    "22+", "A2s+", "K2s+", "Q5s+", "J7s+", "T7s+", "97s+", "87s", "76s", "65s",
    "A2o+", "K9o+", "Q9o+", "J9o+", "T9o",
  ],
  SB: [
    "22+", "A2s+", "K5s+", "Q7s+", "J8s+", "T8s+", "98s", "87s",
    "A5o+", "K9o+", "QJo",
  ],
};

// Facing an open: continue ranges by opener group.
const VS_OPEN = {
  EP: {
    call: ["77", "66", "AQs", "AJs", "ATs", "KQs", "AQo"],
    threeBet: ["TT+", "AKs", "AKo"],
  },
  LP: {
    call: ["66+", "A2s+", "KTs+", "QTs+", "JTs", "T9s", "AJo", "KQo"],
    threeBet: ["99+", "AQs+", "AKo", "A5s", "KJs"],
  },
  BLINDS: {
    call: ["55+", "A2s+", "K9s+", "QTs+", "JTs", "T9s", "98s", "ATo", "KJo", "QJo"],
    threeBet: ["TT+", "AKs", "AKo", "AQs", "A5s-A2s"],
  },
};

const VS_THREEBET = {
  call: ["JJ", "TT", "99", "AQs", "AJs", "KQs"],
  fourBet: ["QQ+", "AKs", "AKo"],
};

const EXPANDED = {};
for (const [pos, tokens] of Object.entries(RFI)) {
  EXPANDED[`RFI:${pos}`] = expandRange(tokens);
}
for (const [group, actions] of Object.entries(VS_OPEN)) {
  for (const [action, tokens] of Object.entries(actions)) {
    EXPANDED[`VS_OPEN:${group}:${action}`] = expandRange(tokens);
  }
}
for (const [action, tokens] of Object.entries(VS_THREEBET)) {
  EXPANDED[`VS3B:${action}`] = expandRange(tokens);
}

export function openerGroup(position) {
  if (position === "UTG" || position === "HJ") return "EP";
  if (position === "CO" || position === "BTN") return "LP";
  return "BLINDS";
}

export function inRfi(hand, position) {
  return EXPANDED[`RFI:${position}`]?.has(hand) ?? false;
}

export function vsOpen(hand, group) {
  if (EXPANDED[`VS_OPEN:${group}:threeBet`]?.has(hand)) return "3-bet";
  if (EXPANDED[`VS_OPEN:${group}:call`]?.has(hand)) return "call";
  return "fold";
}

export function vsThreeBet(hand) {
  if (EXPANDED[`VS3B:fourBet`]?.has(hand)) return "4-bet";
  if (EXPANDED[`VS3B:call`]?.has(hand)) return "call";
  return "fold";
}

export function rangeSizePercent(handSet) {
  // 169 classes -> approximate combo share.
  let combos = 0;
  for (const hand of handSet) {
    if (hand.length === 2) combos += 6;
    else if (hand.endsWith("s")) combos += 4;
    else combos += 12;
  }
  return (combos / 1326) * 100;
}

export function rfiPercent(position) {
  return rangeSizePercent(EXPANDED[`RFI:${position}`]);
}
