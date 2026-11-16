import { describe, expect, it } from "vitest";
import { parseCards } from "../src/poker/cards.js";
import { suggestPostflop, suggestPreflop } from "../src/poker/coach.js";

const hole = (text) => parseCards(text);
const board = (text) => parseCards(text);

describe("coach preflop", () => {
  it("opens AA everywhere, folds 72o", () => {
    expect(suggestPreflop({ hole: hole("As Ac"), position: "UTG" }).action).toBe("open");
    const trash = suggestPreflop({ hole: hole("7c 2d"), position: "UTG" });
    expect(trash.action).toBe("fold");
    expect(trash.chart).toBe(true);
  });

  it("BTN opens wide", () => {
    expect(suggestPreflop({ hole: hole("Ts 7s"), position: "BTN" }).action).toBe("open");
  });

  it("3-bets AK vs EP open, folds trash", () => {
    const s = suggestPreflop({
      hole: hole("Ah Kd"),
      position: "CO",
      facing: { type: "open", openerPos: "UTG", sizeBb: 2.5 },
    });
    expect(s.action).toBe("3-bet");
    expect(
      suggestPreflop({
        hole: hole("7c 2d"),
        position: "BB",
        facing: { type: "open", openerPos: "BTN", sizeBb: 2.5 },
      }).action,
    ).toBe("fold");
  });

  it("4-bets KK vs 3-bet, calls TT", () => {
    expect(suggestPreflop({ hole: hole("Ks Kc"), position: "BTN", facing: { type: "3bet" } }).action).toBe("4-bet");
    expect(suggestPreflop({ hole: hole("Ts Tc"), position: "BTN", facing: { type: "3bet" } }).action).toBe("call");
  });
});

describe("coach postflop", () => {
  it("bets the nut flush for value", () => {
    const s = suggestPostflop({
      hole: hole("Ah Kh"),
      board: board("2h 5h 9h"),
      street: "flop",
      pot: 10,
      toCall: 0,
      stackBehind: 90,
      inPosition: true,
    });
    expect(s.action).toBe("bet");
    expect(s.stats.equity).toBeGreaterThan(0.7);
  });

  it("calls with pot odds on a flush draw", () => {
    // Ks Qs on Jh Th 2c: flush draw + overcards, facing half pot.
    const s = suggestPostflop({
      hole: hole("Ks Qs"),
      board: board("Jh Th 2c"),
      street: "flop",
      pot: 10,
      toCall: 5,
      betSize: 5,
      stackBehind: 90,
      inPosition: true,
    });
    expect(s.action).toBe("call");
    expect(s.reasons.join(" ").toLowerCase()).toContain("pot");
  });

  it("folds trash facing a bet", () => {
    const s = suggestPostflop({
      hole: hole("7c 2d"),
      board: board("Ah Ks Qc"),
      street: "flop",
      pot: 10,
      toCall: 7,
      betSize: 7,
      stackBehind: 90,
      inPosition: false,
    });
    expect(s.action).toBe("fold");
  });

  it("checks back medium strength IP on wet board", () => {
    const s = suggestPostflop({
      hole: hole("7c 2d"),
      board: board("Qh Jh 7h"),
      street: "flop",
      pot: 10,
      toCall: 0,
      stackBehind: 90,
      inPosition: true,
    });
    expect(s.action).toBe("check");
  });

  it("raises overpair for value", () => {
    const s = suggestPostflop({
      hole: hole("Ks Kc"),
      board: board("9h 5c 2d"),
      street: "flop",
      pot: 12,
      toCall: 6,
      betSize: 6,
      stackBehind: 88,
      inPosition: true,
    });
    expect(s.action).toBe("raise");
  });
});
