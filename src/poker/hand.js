// 6-max hand state machine. Pure logic; the UI drives it one action at a
// time and calls the AI for non-hero seats. Chips are in big blinds.
import { fullDeck, shuffle, removeCards } from "./cards.js";
import { evaluate } from "./evaluator.js";

export const SEAT_NAMES = ["Hero", "Villain 1", "Villain 2", "Villain 3", "Villain 4", "Villain 5"];
export const POSITIONS_BY_OFFSET = ["BTN", "SB", "BB", "UTG", "HJ", "CO"];
const SB = 0.5;
const BB = 1;

export function positionOf(button, seat) {
  return POSITIONS_BY_OFFSET[(seat - button + 6) % 6];
}

export function createTable(level = "reg") {
  return {
    level,
    button: 0,
    handNumber: 0,
    players: SEAT_NAMES.map((name, i) => ({
      name,
      isHero: i === 0,
      stack: 100,
    })),
  };
}

export function startHand(table, rng = Math.random) {
  table.button = (table.button + (table.handNumber === 0 ? 0 : 1)) % 6;
  table.handNumber += 1;
  const deck = shuffle(fullDeck(), rng);
  const sbSeat = (table.button + 1) % 6;
  const bbSeat = (table.button + 2) % 6;

  const hand = {
    table,
    button: table.button,
    deck,
    board: [],
    street: "preflop",
    pot: 0,
    // Per-seat mutable state.
    seats: table.players.map((p, i) => ({
      seat: i,
      name: p.name,
      isHero: p.isHero,
      stack: p.stack,
      hole: [deck[i * 2], deck[i * 2 + 1]],
      folded: false,
      allIn: false,
      committed: 0, // this street
      totalCommitted: 0, // this hand
    })),
    currentBet: 0,
    minRaise: BB,
    acting: null,
    actedSinceBet: new Set(),
    lastAggressor: null,
    winners: null,
    log: [],
  };

  postBlind(hand, sbSeat, SB);
  postBlind(hand, bbSeat, BB);
  hand.acting = (bbSeat + 1) % 6;
  // Blinds count as acted for round-closure purposes only if... no:
  // preflop, everyone (incl. blinds) must act except the BB gets last option
  // when unraised. Track via actedSinceBet starting empty; BB's blind is not
  // a completed action. But SB already has 0.5 in; fine.
  hand.log.push(`${seatName(hand, sbSeat)} posts SB ${SB}`);
  hand.log.push(`${seatName(hand, bbSeat)} posts BB ${BB}`);
  return hand;
}

function seatName(hand, seat) {
  return hand.seats[seat].name;
}

function postBlind(hand, seat, amount) {
  const s = hand.seats[seat];
  const pay = Math.min(amount, s.stack);
  s.stack -= pay;
  s.committed += pay;
  s.totalCommitted += pay;
  hand.pot += pay;
  hand.currentBet = Math.max(hand.currentBet, s.committed);
  if (s.stack <= 0) s.allIn = true;
}

export function activeSeats(hand) {
  return hand.seats.filter((s) => !s.folded);
}

export function canAct(hand, seat) {
  const s = hand.seats[seat];
  return !s.folded && !s.allIn && hand.acting === seat && !hand.winners;
}

function nextLiveSeat(hand, from) {
  for (let i = 1; i <= 6; i += 1) {
    const seat = (from + i) % 6;
    const s = hand.seats[seat];
    if (!s.folded && !s.allIn) return seat;
  }
  return -1;
}

export function legalActions(hand, seat) {
  const s = hand.seats[seat];
  const toCall = hand.currentBet - s.committed;
  const actions = ["fold"];
  if (toCall <= 0) {
    actions.push("check");
    if (s.stack > 0) actions.push("bet");
  } else {
    if (toCall < s.stack) actions.push("call");
    else actions.push("call-allin");
    if (s.stack > toCall) actions.push("raise");
  }
  return actions;
}

export function toCallAmount(hand, seat) {
  const s = hand.seats[seat];
  return Math.min(hand.currentBet - s.committed, s.stack);
}

export function applyAction(hand, seat, action) {
  if (!canAct(hand, seat)) throw new Error(`Seat ${seat} cannot act now`);
  const s = hand.seats[seat];
  const legal = legalActions(hand, seat);
  if (!legal.includes(action.type)) throw new Error(`Illegal action ${action.type}`);

  const toCall = hand.currentBet - s.committed;
  if (action.type === "fold") {
    s.folded = true;
    hand.log.push(`${s.name} folds`);
  } else if (action.type === "check") {
    hand.log.push(`${s.name} checks`);
  } else if (action.type === "call" || action.type === "call-allin") {
    const pay = Math.min(toCall, s.stack);
    s.stack -= pay;
    s.committed += pay;
    s.totalCommitted += pay;
    hand.pot += pay;
    if (s.stack <= 0) s.allIn = true;
    hand.log.push(`${s.name} calls ${pay}${s.allIn ? " (all-in)" : ""}`);
  } else if (action.type === "bet" || action.type === "raise") {
    let amount = action.amount;
    if (action.type === "bet") amount = Math.min(Math.max(amount, BB), s.stack);
    else {
      const minTotal = hand.currentBet + hand.minRaise;
      amount = Math.min(Math.max(amount, minTotal), s.committed + s.stack);
    }
    const added = amount - s.committed;
    s.stack -= added;
    s.committed = amount;
    s.totalCommitted += added;
    hand.pot += added;
    const raiseSize = amount - hand.currentBet;
    if (raiseSize >= hand.minRaise) hand.minRaise = raiseSize;
    hand.currentBet = amount;
    hand.lastAggressor = seat;
    hand.actedSinceBet = new Set();
    if (s.stack <= 0) s.allIn = true;
    hand.log.push(`${s.name} ${action.type === "bet" ? "bets" : "raises to"} ${amount}${s.allIn ? " (all-in)" : ""}`);
  }

  hand.actedSinceBet.add(seat);
  advance(hand);
  return hand;
}

function bettingRoundClosed(hand) {
  const live = activeSeats(hand).filter((s) => !s.allIn);
  if (activeSeats(hand).length <= 1) return true;
  if (live.length === 0) return true;
  if (live.length === 1) {
    // One player can act: closed if they matched the bet or everyone else is all-in.
    const only = live[0];
    if (only.committed >= hand.currentBet && hand.actedSinceBet.has(only.seat)) return true;
    return false;
  }
  for (const s of live) {
    if (!hand.actedSinceBet.has(s.seat)) return false;
    if (s.committed < hand.currentBet) return false;
  }
  return true;
}

function advance(hand) {
  if (activeSeats(hand).length === 1) {
    awardUncontested(hand);
    return;
  }
  if (bettingRoundClosed(hand)) {
    nextStreet(hand);
    return;
  }
  const next = nextLiveSeat(hand, hand.acting);
  if (next === -1) {
    nextStreet(hand);
    return;
  }
  hand.acting = next;
}

function nextStreet(hand) {
  // Reset street state.
  for (const s of hand.seats) s.committed = 0;
  hand.currentBet = 0;
  hand.minRaise = BB;
  hand.actedSinceBet = new Set();
  hand.lastAggressor = null;

  const order = ["preflop", "flop", "turn", "river", "showdown"];
  const next = order[order.indexOf(hand.street) + 1];
  if (next === "flop") {
    hand.board = [hand.deck[12], hand.deck[13], hand.deck[14]];
  } else if (next === "turn") {
    hand.board = [...hand.board, hand.deck[15]];
  } else if (next === "river") {
    hand.board = [...hand.board, hand.deck[16]];
  }
  hand.street = next;
  hand.log.push(`--- ${next.toUpperCase()} ---`);

  if (next === "showdown") {
    showdown(hand);
    return;
  }
  const first = nextLiveSeat(hand, hand.button);
  if (first === -1) {
    // Everyone all-in: deal out.
    while (hand.street !== "showdown") nextStreet(hand);
    return;
  }
  hand.acting = first;
}

function awardUncontested(hand) {
  const winner = activeSeats(hand)[0];
  winner.stack += hand.pot;
  hand.log.push(`${winner.name} wins ${hand.pot} (uncontested)`);
  settle(hand, [{ seat: winner.seat, amount: hand.pot, hands: null }]);
}

function showdown(hand) {
  const contenders = activeSeats(hand);
  // Side pots: sort contribution levels.
  const levels = [...new Set(contenders.map((s) => s.totalCommitted))].sort((a, b) => a - b);
  let prev = 0;
  const pots = [];
  for (const level of levels) {
    let potAmount = 0;
    const eligible = [];
    for (const s of hand.seats) {
      const capped = Math.min(s.totalCommitted, level) - prev;
      if (capped > 0) potAmount += capped;
      if (!s.folded && s.totalCommitted >= level) eligible.push(s.seat);
    }
    if (potAmount > 0) pots.push({ amount: potAmount, eligible });
    prev = level;
  }

  const payouts = [];
  for (const pot of pots) {
    const ranked = pot.eligible
      .map((seat) => ({ seat, score: evaluate([...hand.seats[seat].hole, ...hand.board]) }))
      .sort((a, b) => b.score - a.score);
    const best = ranked[0].score;
    const winners = ranked.filter((r) => r.score === best).map((r) => r.seat);
    const share = Math.floor((pot.amount / winners.length) * 100) / 100;
    for (const seat of winners) {
      hand.seats[seat].stack += share;
      payouts.push({ seat, amount: share, hands: hand.seats[seat].hole });
    }
    // Rounding dust goes to first winner.
    const dust = Math.round((pot.amount - share * winners.length) * 100) / 100;
    if (dust > 0) {
      hand.seats[winners[0]].stack += dust;
      payouts[0].amount += dust;
    }
    hand.log.push(
      `${winners.map((w) => hand.seats[w].name).join(", ")} win ${pot.amount} at showdown`,
    );
  }
  settle(hand, payouts);
}

function settle(hand, payouts) {
  const total = payouts.reduce((sum, p) => sum + p.amount, 0);
  hand.winners = payouts;
  // Sync table stacks back.
  hand.seats.forEach((s, i) => {
    hand.table.players[i].stack = Math.round(s.stack * 100) / 100;
  });
  void total;
}

export function heroNetResult(hand) {
  if (!hand.winners) return 0;
  const startStacks = null;
  void startStacks;
  return hand.winners.filter((w) => hand.seats[w.seat].isHero).reduce((s, w) => s + w.amount, 0);
}

// Preflop spot description for the hero (or any seat) for chart/AI use.
export function describePreflopSpot(hand, seat) {
  const aggro = hand.log.filter((l) => /bets|raises to/.test(l));
  void seat;
  if (aggro.length >= 2) return { type: "3bet" };
  if (aggro.length === 1) {
    const openerSeat = hand.seats.find((s) => aggro[0].startsWith(s.name))?.seat ?? -1;
    return {
      type: "open",
      openerPos: openerSeat >= 0 ? positionOf(hand.button, openerSeat) : "BTN",
      sizeBb: hand.currentBet,
    };
  }
  return { type: "unopened" };
}
