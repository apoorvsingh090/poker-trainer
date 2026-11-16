// Card encoding: int 0..51. rank = 2..14, suit = 0..3 (c, d, h, s).
// id = (rank - 2) * 4 + suit.

export const RANKS = "23456789TJQKA";
export const SUITS = "cdhs";
export const SUIT_SYMBOLS = { c: "♣", d: "♦", h: "♥", s: "♠" };
export const SUIT_COLORS = { c: "club", d: "diamond", h: "heart", s: "spade" };

export function makeCard(rank, suit) {
  return (rank - 2) * 4 + suit;
}

export function rankOf(card) {
  return Math.floor(card / 4) + 2;
}

export function suitOf(card) {
  return card % 4;
}

export function parseCard(text) {
  const t = text.trim();
  if (t.length !== 2) throw new Error(`Bad card: ${text}`);
  const rank = RANKS.indexOf(t[0].toUpperCase()) + 2;
  const suit = SUITS.indexOf(t[1].toLowerCase());
  if (rank < 2 || suit < 0) throw new Error(`Bad card: ${text}`);
  return makeCard(rank, suit);
}

export function parseCards(text) {
  return text.split(/[\s,]+/).filter(Boolean).map(parseCard);
}

export function cardToString(card) {
  return `${RANKS[rankOf(card) - 2]}${SUITS[suitOf(card)]}`;
}

export function fullDeck() {
  const deck = [];
  for (let card = 0; card < 52; card += 1) deck.push(card);
  return deck;
}

// Mulberry32 PRNG (seedable for tests).
export function makeRng(seed) {
  let state = seed >>> 0;
  return () => {
    state |= 0;
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function shuffle(deck, rng = Math.random) {
  for (let i = deck.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return deck;
}

export function removeCards(deck, cards) {
  const gone = new Set(cards);
  return deck.filter((card) => !gone.has(card));
}
