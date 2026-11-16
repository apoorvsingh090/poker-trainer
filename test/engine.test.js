import { describe, expect, it } from "vitest";
import { parseCards } from "../src/poker/cards.js";
import { breakevenEquity, equity, mdf } from "../src/poker/equity.js";
import { expandRange, handClassOf, inRfi, openerGroup, rangeSizePercent, rfiPercent, vsOpen, vsThreeBet } from "../src/poker/ranges.js";
import { rankOf, suitOf } from "../src/poker/cards.js";

const cls = (text) => {
  const [a, b] = parseCards(text);
  return handClassOf(rankOf(a), suitOf(a), rankOf(b), suitOf(b));
};

describe("equity", () => {
  it("computes exact river equity", () => {
    // Hero has the nut flush; board paired. Villain has 44 combos... exact.
    const hero = parseCards("Ah Kh");
    const board = parseCards("2h 5h 9h 9c 3d");
    const r = equity(hero, board, 1);
    expect(r.exact).toBe(true);
    expect(r.total).toBe(990);
    expect(r.equity).toBeGreaterThan(0.9);
  });

  it("aces are ~85% heads-up preflop (seeded)", () => {
    const r = equity(parseCards("As Ac"), [], 1, { seed: 42, samples: 20000 });
    expect(r.exact).toBe(false);
    expect(r.equity).toBeGreaterThan(0.8);
    expect(r.equity).toBeLessThan(0.9);
  });

  it("seeded runs are reproducible", () => {
    const a = equity(parseCards("Ks Qs"), parseCards("Jh Th 2c"), 1, { seed: 7 });
    const b = equity(parseCards("Ks Qs"), parseCards("Jh Th 2c"), 1, { seed: 7 });
    expect(a.equity).toBe(b.equity);
  });

  it("pot odds and MDF math", () => {
    expect(breakevenEquity(50, 150)).toBeCloseTo(1 / 3, 6);
    expect(mdf(100, 50)).toBeCloseTo(2 / 3, 6);
    expect(breakevenEquity(0, 100)).toBe(0);
  });
});

describe("ranges", () => {
  it("expands shorthand correctly", () => {
    expect(expandRange(["AA"])).toEqual(new Set(["AA"]));
    const pairs = expandRange(["TT+"]);
    expect(pairs).toEqual(new Set(["TT", "JJ", "QQ", "KK", "AA"]));
    const aces = expandRange(["ATs+"]);
    expect(aces.has("ATs")).toBe(true);
    expect(aces.has("AKs")).toBe(true);
    expect(aces.has("A9s")).toBe(false);
    expect(aces.has("ATo")).toBe(false);
  });

  it("classifies hole cards", () => {
    expect(cls("As Ks")).toBe("AKs");
    expect(cls("Ac Kd")).toBe("AKo");
    expect(cls("Th Tc")).toBe("TT");
  });

  it("RFI ranges widen by position", () => {
    const utg = rfiPercent("UTG");
    const btn = rfiPercent("BTN");
    expect(utg).toBeGreaterThan(11);
    expect(utg).toBeLessThan(18);
    expect(btn).toBeGreaterThan(35);
    expect(inRfi("72o", "UTG")).toBe(false);
    expect(inRfi("AA", "UTG")).toBe(true);
    expect(inRfi("T7s", "BTN")).toBe(true);
    expect(inRfi("T7s", "UTG")).toBe(false);
  });

  it("facing-open logic", () => {
    expect(openerGroup("UTG")).toBe("EP");
    expect(openerGroup("BTN")).toBe("LP");
    expect(vsOpen("AKs", "EP")).toBe("3-bet");
    expect(vsOpen("AQs", "EP")).toBe("call");
    expect(vsOpen("72o", "LP")).toBe("fold");
    expect(vsThreeBet("KK")).toBe("4-bet");
    expect(vsThreeBet("TT")).toBe("call");
    expect(vsThreeBet("A2o")).toBe("fold");
  });

  it("range sizes are sane", () => {
    expect(rangeSizePercent(expandRange(["AA"]))).toBeCloseTo((6 / 1326) * 100, 6);
  });
});
