import { describe, expect, it } from "vitest";
import { newPostflopDrill, newPreflopDrill, normAction } from "../src/ui/app.js";
import { suggestPostflop } from "../src/poker/coach.js";

describe("drills", () => {
  it("normalizes actions to one vocabulary", () => {
    expect(normAction("open")).toBe("raise");
    expect(normAction("3-bet")).toBe("raise");
    expect(normAction("4-bet")).toBe("raise");
    expect(normAction("call-allin")).toBe("call");
    for (const a of ["fold", "check", "call", "bet", "raise"]) {
      expect(normAction(a)).toBe(a);
    }
  });

  it("generates answerable postflop drills", () => {
    for (let i = 0; i < 30; i += 1) {
      const d = newPostflopDrill();
      expect(["flop", "turn", "river"]).toContain(d.street);
      expect(d.hole).toHaveLength(2);
      expect(d.board.length).toBe(d.street === "flop" ? 3 : d.street === "turn" ? 4 : 5);
      const suggestion = suggestPostflop({ ...d, equitySamples: 500 });
      const options = d.toCall > 0 ? ["call", "fold", "raise"] : ["bet", "check"];
      expect(options).toContain(suggestion.action);
    }
  });

  it("generates preflop drills with chart answers", () => {
    for (let i = 0; i < 20; i += 1) {
      const d = newPreflopDrill();
      expect(["UTG", "HJ", "CO", "BTN", "SB"]).toContain(d.position);
      expect(d.facing.type).toBe("unopened");
    }
  });
});
