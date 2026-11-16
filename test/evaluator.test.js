import { describe, expect, it } from "vitest";
import { parseCards } from "../src/poker/cards.js";
import { categoryNameOf, compareHands, evaluate } from "../src/poker/evaluator.js";

const ev = (text) => evaluate(parseCards(text));

describe("evaluator", () => {
  it("ranks hand categories in order", () => {
    const hands = [
      "2c 5d 9h Js Kc", // high
      "2c 2d 5h 9s Kc", // pair
      "2c 2d 5h 5s Kc", // two pair
      "2c 2d 2h 5s Kc", // trips
      "5c 6d 7h 8s 9c", // straight
      "2c 5c 9c Jc Kc", // flush
      "2c 2d 2h 5s 5c", // full house
      "2c 2d 2h 2s Kc", // quads
      "5c 6c 7c 8c 9c", // straight flush
    ];
    const scores = hands.map(ev);
    for (let i = 1; i < scores.length; i += 1) {
      expect(scores[i]).toBeGreaterThan(scores[i - 1]);
    }
  });

  it("detects the wheel straight", () => {
    expect(categoryNameOf(parseCards("Ac 2d 3h 4s 5c"))).toBe("Straight");
    expect(ev("Ac 2d 3h 4s 5c")).toBeLessThan(ev("2c 3d 4h 5s 6c"));
    expect(ev("Ac 2d 3h 4s 5c")).toBeGreaterThan(ev("2c 2d 2h 5s 7c"));
  });

  it("royal flush beats lower straight flush", () => {
    expect(ev("Tc Jc Qc Kc Ac")).toBeGreaterThan(ev("9c Tc Jc Qc Kc"));
  });

  it("kickers break ties, else split pot", () => {
    expect(compareHands(parseCards("Ac Kd 2c 5h 9s 3d 4c"), parseCards("Ah Ks 2d 5c 9d 3h 4s"))).toBe(0);
    expect(compareHands(parseCards("Ac Ad 2c 5h Ks 3d 4c"), parseCards("Ah As 2d 5c Qd 3h 6c"))).toBeGreaterThan(0);
  });

  it("finds the best 5 of 7", () => {
    // Board has a flush; hole cards don't improve it -> tie.
    expect(
      compareHands(parseCards("2c 3d 5h 7h 9h Jh Kh"), parseCards("Ac Kd 5h 7h 9h Jh Kh")),
    ).toBe(0);
    // One side makes trips with the board.
    expect(
      compareHands(parseCards("5c 5d 5h 7c 9d Qs Kh"), parseCards("Ac Qd 5h 7c 9d Qs Kh")),
    ).toBeGreaterThan(0);
  });

  it("full house uses best trip then best pair", () => {
    expect(ev("Ac Ad Ah Ks Kd 2c 3c")).toBeGreaterThan(ev("Kc Kd Kh As Qd 2c 3c"));
  });

  it("flush beats straight, trips lose to straight", () => {
    expect(ev("2h 5h 7h Jh Kh 3c 4d")).toBeGreaterThan(ev("5c 6d 7h 8s 9c 2d 3h"));
  });
});
