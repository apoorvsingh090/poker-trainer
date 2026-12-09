<p align="center">
  <a href="https://github.com/apoorvsingh090/poker-trainer/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/apoorvsingh090/poker-trainer/ci.yml?branch=master" alt="CI"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-green.svg" alt="License: MIT"></a>
</p>

# Poker Trainer — a coach at the table, a solver in the review

> **Play the hand, then see exactly where the money leaked.**
> 6-max NLHE cash trainer: full hands vs range-based AI, live coaching on
> every decision, preflop drills — and river spots solved with a real
> equilibrium CFR solver whose gap is printed next to every solution.

| Practicing alone | Poker Trainer |
|---|---|
| Play thousands of hands, learn nothing specific | **Live coach** on every hero decision: range charts, exact/Monte-Carlo equity, pot odds, MDF, SPR, texture |
| "AI opponent" with rubber-band difficulty | Fish / Reg / Shark range-based opponents, session bb/100 tracking |
| Solver screenshots you can't interrogate | **External-sampling MCCFR river solver** (OOP first, 50%/100%/jam, one 2.5× raise, exact card removal) with exact best-response gap |
| Biggest leaks stay invisible | **Review** records every decision with coach comparison and mistake flags, biggest losers first |

## What you'll see when you open it

- **The table** — full 6-max flow (100bb, blinds, side pots, showdowns) on a green felt in a dark-glass room; keyboard/mouse contouring via your browser
- **Coach panel** — transparent, labeled heuristics (see *Honest labels* — solver principles, not solver output, except the river)
- **Drills & Ranges** — preflop open/fold quizzes with streaks, postflop decision drills, visual 13×13 RFI grids with combo counts
- **River solver** — solve the spot you're actually in; trembling-hand exploration keeps every line fresh

## Run it

```sh
npm install
npm run dev     # http://localhost:5173/
npm test        # vitest (engine, coach, drills, evaluator)
npm run build
```

CI runs tests + build on every push.

## Honest labels

Preflop charts are distilled solver output. Postflop suggestions and drills
use solver principles as rules. Only the river Solve button runs a real
equilibrium solver — and its gap number is shown next to every solution.

## Architecture

```
src/poker/   cards · hand engine · evaluator · equity/draws · ranges · opponent AI · coach · river solver (MCCFR)
src/ui/      app shell + widgets (table, panels, drills, review)
src/main.js  Vite entry
```

MIT licensed.
