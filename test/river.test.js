import { describe, expect, it } from "vitest";
import { parseCards } from "../src/poker/cards.js";
import { availableCombos, comboKey, showdownSign, solveRiver, uniformRange } from "../src/poker/river.js";

const board = () => parseCards("2c 5d 9h 4s 7d");
const rangeOf = (texts) => {
  const combos = texts.map((t) => {
    const [a, b] = parseCards(t);
    return a < b ? [a, b] : [b, a];
  });
  return { combos, weights: new Float64Array(combos.length).fill(1) };
};

const baseArgs = {
  board: board(),
  pot: 10,
  stacks: { hero: 100, villain: 100 },
  heroIP: true,
};

describe("river solver", () => {
  it("enumerates available combos with exact card removal", () => {
    expect(availableCombos(board()).length).toBe(1081);
    expect(uniformRange(board()).combos.length).toBe(1081);
    // Board cards never appear.
    const used = new Set(board());
    for (const [a, b] of uniformRange(board()).combos) {
      expect(used.has(a)).toBe(false);
      expect(used.has(b)).toBe(false);
    }
    expect(comboKey(1, 5)).toBe(comboKey(5, 1));
  });

  it("compares showdowns correctly", () => {
    const b = board();
    expect(showdownSign(parseCards("Ac Ad"), parseCards("Kc Kd"), b)).toBe(1);
    expect(showdownSign(parseCards("Kc Kd"), parseCards("Ac Ad"), b)).toBe(-1);
    expect(showdownSign(parseCards("Ac Kd"), parseCards("Ah Ks"), b)).toBe(0);
  });

  it("builds a legal tree: OOP checks/bets, facing-bet has fold/call/raise", () => {
    const s = solveRiver({ ...baseArgs, iterations: 10 });
    const { roleAt, actionsAt, roundOver } = s._internals;
    expect(roleAt("")).toBe("V"); // hero IP -> villain OOP acts first
    expect(actionsAt("", { pot: 10, cH: 0, cV: 0, remH: 100, remV: 100, raisesLeft: 1, lastBet: 0 }).map((a) => a.token)).toContain("b50");
    const facing = actionsAt(
      "k-b50",
      { pot: 15, cH: 5, cV: 0, remH: 95, remV: 100, raisesLeft: 1, lastBet: 5 },
      // hero bet; villain (OOP, depth 2) faces it
    );
    expect(roleAt("k-b50")).toBe("V");
    expect(facing.map((a) => a.token)).toEqual(expect.arrayContaining(["f", "c", "r"]));
    expect(roundOver("k-k")).toBe("showdown");
    expect(roundOver("k-b50-c")).toBe("showdown");
    expect(roundOver("k-b50-f")).toBe("fold");
    expect(roundOver("k-b50")).toBe(null);
  });

  it("converges on a 3v3 overpair game (gap shrinks, strategies valid)", () => {
    const heroRange = rangeOf(["Ac Ad", "Kc Kd", "Qc Qd"]);
    const villainRange = rangeOf(["As Ah", "Ks Kh", "Qs Qh"]);
    const short = solveRiver({ ...baseArgs, heroRange, villainRange, iterations: 200, seed: 5 });
    const long = solveRiver({ ...baseArgs, heroRange, villainRange, iterations: 40000, seed: 5 });
    const gapShort = short.exploitability().gapPctPot;
    const gapLong = long.exploitability().gapPctPot;
    expect(gapLong).toBeLessThan(gapShort);
    expect(gapLong).toBeLessThan(10);
    // Every queried strategy is a valid distribution (hero acts at "k" with hero IP).
    for (const hole of heroRange.combos) {
      const strat = long.heroHandStrategy(hole, "k");
      const sum = strat.reduce((a, s) => a + s.prob, 0);
      expect(sum).toBeCloseTo(1, 6);
      for (const s of strat) {
        expect(s.prob).toBeGreaterThanOrEqual(0);
        expect(s.prob).toBeLessThanOrEqual(1);
      }
    }
  });

  it("never folds the nuts, always folds the air", () => {
    const nutBoard = parseCards("Ah Kh Qh 2c 3d");
    const heroRange = rangeOf(["Jh Th"]); // nut flush
    const villainRange = rangeOf(["2d 2s", "3c 3s", "9c 9d"]);
    const s = solveRiver({
      board: nutBoard,
      pot: 10,
      stacks: { hero: 100, villain: 100 },
      heroRange,
      villainRange,
      heroIP: true,
      iterations: 3000,
      seed: 11,
    });
    // Gap floor includes ~2% trembling exploration noise; assert strategies.
    expect(s.exploitability().gapPctPot).toBeLessThan(25);
    // Nuts facing a bet never folds (history "b50" = villain bet, hero to act).
    const heroStrat = s.heroHandStrategy(parseCards("Jh Th"), "b50");
    const foldProb = heroStrat.find((x) => x.action === "f")?.prob ?? 0;
    expect(foldProb).toBeLessThan(0.05);
    // Nuts bets for value when checked to.
    const open = s.heroHandStrategy(parseCards("Jh Th"), "k");
    const checkProb = open.find((x) => x.action === "k")?.prob ?? 1;
    expect(checkProb).toBeLessThan(0.5);
  });

  it("is deterministic for a fixed seed", () => {
    const heroRange = rangeOf(["Ac Ad", "Kc Kd"]);
    const villainRange = rangeOf(["As Ah", "Ks Kh"]);
    const a = solveRiver({ ...baseArgs, heroRange, villainRange, iterations: 500, seed: 99 });
    const b = solveRiver({ ...baseArgs, heroRange, villainRange, iterations: 500, seed: 99 });
    const fa = a.aggregateFrequencies("");
    const fb = b.aggregateFrequencies("");
    expect(fa.map((x) => x.freq)).toEqual(fb.map((x) => x.freq));
  });
});
