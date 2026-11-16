# Poker Trainer

6-max NLHE cash trainer: play hands against range-based AI, get live coaching,
drill preflop charts, review your session, and solve river spots with a real
(equilibrium) CFR solver.

## Run it

```sh
npm install
npm run dev     # http://localhost:5173/
npm test        # vitest
npm run build
```

## What's inside

- **Play** — full 6-max hands (100bb, blinds, side pots, showdowns) vs Fish /
  Reg / Shark AI, with session bb/100 tracking.
- **Coach** — live suggestion on every hero decision: preflop range charts,
  postflop equity math (exact rivers, Monte Carlo elsewhere), pot odds, MDF,
  SPR, board texture. Labeled solver-inspired heuristics.
- **Drills** — preflop open/fold and postflop decision quizzes with accuracy
  and streak tracking.
- **Ranges** — visual 13×13 RFI grids per position with combo counts.
- **Review** — every session hand recorded with per-decision coach comparison
  and mistake flags; biggest losers first.
- **River solver** — external-sampling MCCFR over an abstracted river game
  (OOP first, 50%/100%/jam bets, one 2.5x raise, exact card removal) with an
  exact best-response gap. Trembling-hand exploration keeps every line fresh.

## Honest labels

Preflop charts are distilled solver output. Postflop suggestions and drills
use solver principles as rules. Only the river Solve button runs a real
equilibrium solver — and its gap number is shown next to every solution.

MIT licensed.
