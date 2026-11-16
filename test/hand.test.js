import { describe, expect, it } from "vitest";
import { makeRng } from "../src/poker/cards.js";
import {
  activeSeats,
  applyAction,
  createTable,
  describePreflopSpot,
  legalActions,
  positionOf,
  startHand,
  toCallAmount,
} from "../src/poker/hand.js";
import { decidePostflop, decidePreflop, toEngineAction } from "../src/poker/opponent.js";

function playOut(hand, heroPolicy, rng) {
  let guard = 0;
  while (!hand.winners && guard < 500) {
    guard += 1;
    const seat = hand.acting;
    if (seat === null || seat === undefined) break;
    const s = hand.seats[seat];
    if (s.folded || s.allIn) break;
    let action;
    if (s.isHero) {
      action = heroPolicy(hand, seat);
    } else if (hand.street === "preflop") {
      const spot = describePreflopSpot(hand, seat);
      const d = decidePreflop({
        hole: s.hole,
        position: positionOf(hand.button, seat),
        facing: spot.type === "unopened" ? { type: "unopened" } : spot,
        level: hand.table.level,
        rng,
      });
      action = toEngineAction(hand, seat, d);
    } else {
      const d = decidePostflop({
        hole: s.hole,
        board: hand.board,
        street: hand.street,
        pot: hand.pot,
        toCall: toCallAmount(hand, seat),
        betSize: 0,
        stackBehind: s.stack,
        inPosition: true,
        level: hand.table.level,
        rng,
      });
      action = toEngineAction(hand, seat, d);
    }
    applyAction(hand, seat, action);
  }
  return hand;
}

describe("hand engine", () => {
  it("posts blinds and assigns positions", () => {
    const table = createTable();
    const hand = startHand(table, makeRng(1));
    expect(hand.pot).toBe(1.5);
    expect(positionOf(hand.button, hand.button)).toBe("BTN");
    expect(positionOf(hand.button, (hand.button + 1) % 6)).toBe("SB");
    expect(positionOf(hand.button, (hand.button + 3) % 6)).toBe("UTG");
  });

  it("plays a full hand to showdown with all callers", () => {
    const table = createTable();
    const hand = startHand(table, makeRng(2));
    const policy = (h, seat) => (toCallAmount(h, seat) <= 0 ? { type: "check" } : { type: "call" });
    playOut(hand, policy, makeRng(3));
    // Everyone calling every street may still end at showdown or uncontested.
    expect(hand.winners).not.toBe(null);
  });

  it("folds award the pot uncontested", () => {
    const table = createTable();
    const hand = startHand(table, makeRng(4));
    // Hero under the gun (seat 3 when button=0)... just fold everyone until one left.
    let guard = 0;
    while (!hand.winners && guard < 50) {
      guard += 1;
      applyAction(hand, hand.acting, { type: "fold" });
    }
    expect(hand.winners).not.toBe(null);
    expect(activeSeats(hand).length).toBe(1);
  });

  it("conserves chips (no creation/destruction)", () => {
    const table = createTable();
    const before = table.players.reduce((s, p) => s + p.stack, 0);
    const hand = startHand(table, makeRng(5));
    const policy = (h, seat) => (toCallAmount(h, seat) <= 0 ? { type: "check" } : { type: "call" });
    playOut(hand, policy, makeRng(6));
    const after = table.players.reduce((s, p) => s + p.stack, 0);
    expect(after).toBeCloseTo(before, 6);
  });

  it("AI makes legal decisions", () => {
    const rng = makeRng(9);
    for (let i = 0; i < 50; i += 1) {
      const d = decidePreflop({
        hole: [0, 1],
        position: "BTN",
        facing: { type: "unopened" },
        level: "fish",
        rng,
      });
      expect(["fold", "call", "open", "3-bet", "4-bet"]).toContain(d.action);
    }
  });
});
