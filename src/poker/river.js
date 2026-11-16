// River equilibrium solver via external-sampling MCCFR (vanilla CFR updates).
//
// Scope (documented abstraction, not full poker):
// - River only: board fixed, no future chance nodes.
// - OOP acts first; hero may be IP or OOP.
// - One bet + at most one raise per round; after a raise only fold/call.
// - Bet sizes: fractions of pot (default 50%, 100%), raise = 2.5x the bet.
// - Any sizing that covers a stack becomes an all-in ("jam").
// - Ranges are explicit weighted combo lists; card removal is exact.
//
// The solved game is constant-sum (incoming pot is shared dead money), which
// has the same equilibrium properties as zero-sum for CFR purposes.
import { evaluate } from "./evaluator.js";
import { makeRng } from "./cards.js";
import { countOutsApproximation, madeHand } from "./draws.js";
import { CATEGORY } from "./evaluator.js";

// All unordered 2-card combos as [a, b], a < b, indices 0..51.
export function allCombos() {
  const out = [];
  for (let a = 0; a < 52; a += 1) {
    for (let b = a + 1; b < 52; b += 1) out.push([a, b]);
  }
  return out;
}

export function availableCombos(board) {
  const used = new Set(board);
  return allCombos().filter(([a, b]) => !used.has(a) && !used.has(b));
}

export function comboKey(a, b) {
  return a < b ? a * 52 + b : b * 52 + a;
}

export function uniformRange(board) {
  const combos = availableCombos(board);
  return { combos, weights: new Float64Array(combos.length).fill(1) };
}

// River range presets: villain (and hero) ranges that realistically reach a
// river, built from made-hand strength + draw outs. Full 1081-combo uniform
// solves are too slow for interactive use; typical filtered ranges (150-350
// combos) solve in ~1-2s. `forceInclude` guarantees hero's actual hand stays
// in the range even if it misses the filter.
export const RIVER_PRESETS = {
  tight: "Tight: two pair or better (plus big combo draws)",
  typical: "Typical: any pair or 4+ out draw",
  wide: "Wide: every combo (slow, baseline)",
};

export function riverRange(board, preset = "typical", forceInclude = null) {
  const combos = availableCombos(board);
  const weights = new Float64Array(combos.length);
  const forceKey = forceInclude ? comboKey(forceInclude[0], forceInclude[1]) : -1;
  for (let i = 0; i < combos.length; i += 1) {
    const [a, b] = combos[i];
    if (comboKey(a, b) === forceKey) {
      weights[i] = 1;
      continue;
    }
    if (preset === "wide") {
      weights[i] = 1;
      continue;
    }
    const { category } = madeHand([a, b], board);
    const { outs } = countOutsApproximation([a, b], board);
    if (preset === "tight") {
      weights[i] = category >= CATEGORY.TWO_PAIR || (category >= CATEGORY.PAIR && outs >= 8) ? 1 : 0;
    } else {
      weights[i] = category >= CATEGORY.PAIR || outs >= 4 ? 1 : 0;
    }
  }
  return { combos, weights };
}

export function rangeComboCount(range) {
  let n = 0;
  for (let i = 0; i < range.weights.length; i += 1) if (range.weights[i] > 0) n += 1;
  return n;
}

// showdownSign: +1 hero wins, -1 loses, 0 tie. Pure cards, no money.
export function showdownSign(heroHole, villainHole, board) {
  const diff = evaluate([...heroHole, ...board]) - evaluate([...villainHole, ...board]);
  return diff > 0 ? 1 : diff < 0 ? -1 : 0;
}

// ---- Game tree ----
// History tokens: "k" check, "b50"/"b100" bets, "jam" all-in bet,
// "f" fold, "c" call, "r" raise (2.5x), "rjam" all-in raise.
// Node state: pot, cH, cV (round contributions), remH, remV, raisesLeft, lastBet.

function openActions(state, isHero, betFracs) {
  const rem = isHero ? state.remH : state.remV;
  const mine = isHero ? state.cH : state.cV;
  const actions = [{ token: "k", kind: "check" }];
  for (const frac of betFracs) {
    const size = frac * state.pot;
    if (size >= rem - 1e-9) {
      actions.push({ token: "jam", kind: "bet", total: mine + rem });
      break;
    }
    actions.push({ token: `b${Math.round(frac * 100)}`, kind: "bet", total: mine + size });
  }
  if (rem > 0 && !actions.some((a) => a.token === "jam")) {
    actions.push({ token: "jam", kind: "bet", total: mine + rem });
  }
  return actions;
}

function facingActions(state, isHero, raiseMult) {
  const rem = isHero ? state.remH : state.remV;
  const mine = isHero ? state.cH : state.cV;
  const opps = isHero ? state.cV : state.cH;
  const toCall = Math.min(opps - mine, rem);
  const actions = [
    { token: "f", kind: "fold" },
    { token: "c", kind: "call", total: mine + toCall },
  ];
  if (state.raisesLeft > 0 && toCall < rem - 1e-9) {
    const raiseTotal = mine + state.lastBet * raiseMult;
    if (raiseTotal >= mine + rem - 1e-9) {
      actions.push({ token: "rjam", kind: "raise", total: mine + rem });
    } else {
      actions.push({ token: "r", kind: "raise", total: raiseTotal });
    }
  }
  return actions;
}

function applyToState(state, action, isHero) {
  const next = { ...state };
  if (action.kind === "check" || action.kind === "fold") return next;
  const key = isHero ? "cH" : "cV";
  const remKey = isHero ? "remH" : "remV";
  const added = action.total - next[key];
  next[key] = action.total;
  next[remKey] = Math.max(0, next[remKey] - added);
  next.pot += added;
  if (action.kind === "bet") {
    next.lastBet = added;
    next.raisesLeft = 1;
  } else if (action.kind === "raise") {
    next.raisesLeft = 0;
  }
  return next;
}

// Histories that end the round: a fold ("f"), check-check ("k-k"), or any
// call ("c") that follows a bet ("b*"/"jam") or raise ("r"/"rjam").
// Tokens are dash-joined, e.g. "k-b50-c".
function roundOver(history) {
  if (history === "") return null;
  const tokens = history.split("-");
  const last = tokens[tokens.length - 1];
  if (last === "f") return "fold";
  if (history === "k-k") return "showdown";
  if (last === "c" && tokens.some((t) => t === "jam" || t === "r" || t === "rjam" || t.startsWith("b"))) {
    return "showdown";
  }
  return null;
}

// Payoff from HERO perspective in chips (constant-sum; incoming pot is dead money).
function leafPayoff(outcome, state, pot0, sign) {
  if (outcome === "fold") {
    const heroFolded = state.folderIsHero;
    if (heroFolded) return -state.cH;
    return pot0 + state.cV;
  }
  // showdown
  if (sign > 0) return pot0 + state.cV;
  if (sign < 0) return -state.cH;
  return (pot0 + state.cV - state.cH) / 2;
}

// ---- Solver ----

function regretMatching(regrets) {
  const pos = regrets.map((r) => Math.max(0, r));
  const sum = pos.reduce((a, b) => a + b, 0);
  if (sum <= 0) return regrets.map(() => 1 / regrets.length);
  return pos.map((r) => r / sum);
}

// Trembling-hand exploration: mix uniform noise into every played strategy.
// Guarantees full support (no line ever freezes unlearned) at the cost of an
// O(epsilon)-perturbation of the solved game. Documented, applied
// consistently to sampling, reach tracking, and averaging.
const TREMBLE = 0.02;
function playedSigma(reg, n) {
  const sigma = regretMatching(reg);
  return sigma.map((p) => (1 - TREMBLE) * p + TREMBLE / n);
}

export function solveRiver({
  board,
  pot,
  stacks,
  heroRange,
  villainRange,
  heroIP,
  betFracs = [0.5, 1.0],
  raiseMult = 2.5,
  iterations = 2000,
  seed = 1,
  onProgress = null,
}) {
  const rng = makeRng(seed);
  const hero = heroRange ?? uniformRange(board);
  const villain = villainRange ?? uniformRange(board);
  const heroIdx = new Map(hero.combos.map(([a, b], i) => [comboKey(a, b), i]));
  const villainIdx = new Map(villain.combos.map(([a, b], i) => [comboKey(a, b), i]));

  const signMemo = new Map(); // hi * V + vi -> sign, from hero perspective
  const signOf = (hi, vi) => {
    const key = hi * villain.combos.length + vi;
    let s = signMemo.get(key);
    if (s === undefined) {
      s = showdownSign(hero.combos[hi], villain.combos[vi], board);
      signMemo.set(key, s);
    }
    return s;
  };

  const regrets = new Map(); // numeric infoset id -> Float64Array
  const stratSum = new Map(); // numeric infoset id -> Float64Array
  const visits = new Map(); // numeric infoset id -> traverser-visit count
  // Infosets visited fewer times than this complete the output profile with
  // the current (regret-matched) strategy instead of the average: a handful
  // of early uniform-era visits would otherwise freeze a stale response at a
  // line the learned profile never plays, which best-response measurement
  // would then wrongly exploit. CFR updates themselves are untouched.
  const MIN_AVG_VISITS = 10;
  const regretsFor = (key, n) => {
    let r = regrets.get(key);
    if (!r) {
      r = new Float64Array(n);
      regrets.set(key, r);
    }
    return r;
  };
  const stratFor = (key, n) => {
    let s = stratSum.get(key);
    if (!s) {
      s = new Float64Array(n);
      stratSum.set(key, s);
    }
    return s;
  };

  // Static game tree, built once per solve: histories determine states and
  // actions deterministically, independent of hands. The hot traversal loop
  // walks these nodes (no string splitting, no per-visit allocation).
  // Terminal edges carry precomputed payoffs; showdown edges carry the
  // win/lose/tie chip values (sign applied at the leaf).
  const nodeByHist = new Map();
  const nodes = [];
  const keyOf = (role, handIdx, nodeIdx) => ((role === "H" ? 0 : 1) * 1326 + handIdx) * nodes.length + nodeIdx;

  const conflicts = (comboA, comboB) =>
    comboA[0] === comboB[0] || comboA[0] === comboB[1] || comboA[1] === comboB[0] || comboA[1] === comboB[1];

  function sampleWeighted(combos, weights) {
    let total = 0;
    for (let i = 0; i < weights.length; i += 1) total += weights[i];
    let roll = rng() * total;
    for (let i = 0; i < weights.length; i += 1) {
      roll -= weights[i];
      if (roll <= 0) return i;
    }
    return weights.length - 1;
  }

  const initialState = () => ({
    pot,
    cH: 0,
    cV: 0,
    remH: stacks.hero,
    remV: stacks.villain,
    raisesLeft: 1,
    lastBet: 0,
  });

  // Role of the player to act at a node: histories with even action count
  // are OOP decisions, odd counts are IP decisions. ("k" counts as an action.)
  const roleAt = (history) => {
    const depth = history === "" ? 0 : history.split("-").length;
    const oop = depth % 2 === 0;
    const isHeroNode = heroIP ? !oop : oop;
    return isHeroNode ? "H" : "V";
  };

  const actionsAt = (history, state) => {
    const role = roleAt(history);
    const isHero = role === "H";
    const mine = isHero ? state.cH : state.cV;
    const opps = isHero ? state.cV : state.cH;
    if (mine < opps - 1e-9) return facingActions(state, isHero, raiseMult);
    return openActions(state, isHero, betFracs);
  };

  function buildNode(history, state) {
    const role = roleAt(history);
    const actions = actionsAt(history, state);
    const node = { idx: nodes.length, history, role, actions, kids: [] };
    nodes.push(node);
    nodeByHist.set(history, node);
    for (const a of actions) {
      const childHist = history === "" ? a.token : `${history}-${a.token}`;
      const over = roundOver(childHist);
      const next = applyToState({ ...state }, a, role === "H");
      if (over === "fold") {
        const folderIsHero = role === "H";
        node.kids.push({ action: a, terminal: "fold", foldValue: folderIsHero ? -state.cH : pot + state.cV });
      } else if (over === "showdown") {
        node.kids.push({
          action: a,
          terminal: "showdown",
          win: pot + next.cV,
          lose: -next.cH,
          tie: (pot + next.cV - next.cH) / 2,
        });
      } else {
        node.kids.push({ action: a, node: buildNode(childHist, next) });
      }
    }
    return node;
  }
  const rootNode = buildNode("", initialState());

  // External sampling traversal over precomputed nodes. Traverser t fully
  // traverses their nodes; opponent nodes sample one action. reachH/reachV
  // are the players' strategy-reach products along the path.
  function traverse(node, hi, vi, t, reachH, reachV) {
    const { role, actions } = node;
    if (role === t) {
      // Traverser node: full traversal over actions.
      const handIdx = t === "H" ? hi : vi;
      const key = keyOf(t, handIdx, node.idx);
      const reg = regretsFor(key, actions.length);
      const sigma = playedSigma(reg, actions.length);
      const baselineReach = t === "H" ? reachH : reachV;
      const values = new Array(actions.length);
      for (let i = 0; i < actions.length; i += 1) {
        values[i] = visitKid(node.kids[i], hi, vi, t,
          t === "H" ? reachH * sigma[i] : reachH,
          t === "H" ? reachV : reachV * sigma[i]);
      }
      let base = 0;
      for (let i = 0; i < actions.length; i += 1) base += sigma[i] * values[i];
      // Weight regret updates by opponent reach (external sampling).
      const oppReach = t === "H" ? reachV : reachH;
      for (let i = 0; i < actions.length; i += 1) {
        reg[i] += oppReach * (values[i] - base);
      }
      // Weight average-strategy accumulation by own reach (required for convergence).
      const strat = stratFor(key, actions.length);
      for (let i = 0; i < actions.length; i += 1) {
        strat[i] += baselineReach * sigma[i];
      }
      visits.set(key, (visits.get(key) ?? 0) + 1);
      return base;
    }
    // Opponent node: sample one action from current strategy.
    const handIdx = t === "H" ? vi : hi;
    const key = keyOf(t === "H" ? "V" : "H", handIdx, node.idx);
    const reg = regretsFor(key, actions.length);
    const sigma = playedSigma(reg, actions.length);
    let roll = rng();
    let chosen = 0;
    for (let i = 0; i < actions.length; i += 1) {
      roll -= sigma[i];
      if (roll <= 0) {
        chosen = i;
        break;
      }
    }
    if (t === "H") return visitKid(node.kids[chosen], hi, vi, t, reachH, reachV * sigma[chosen]);
    return visitKid(node.kids[chosen], hi, vi, t, reachH * sigma[chosen], reachV);
  }

  function visitKid(kid, hi, vi, t, reachH, reachV) {
    if (kid.terminal === "fold") {
      const payoff = kid.foldValue;
      return t === "H" ? payoff : -payoff;
    }
    if (kid.terminal === "showdown") {
      const s = signOf(hi, vi);
      const payoff = s > 0 ? kid.win : s < 0 ? kid.lose : kid.tie;
      return t === "H" ? payoff : -payoff;
    }
    return traverse(kid.node, hi, vi, t, reachH, reachV);
  }

  for (let it = 0; it < iterations; it += 1) {
    const t = it % 2 === 0 ? "H" : "V";
    if (t === "H") {
      const vi = sampleWeighted(villain.combos, villain.weights);
      for (let hi = 0; hi < hero.combos.length; hi += 1) {
        if (hero.weights[hi] <= 0) continue;
        if (conflicts(hero.combos[hi], villain.combos[vi])) continue;
        traverse(rootNode, hi, vi, "H", 1, 1);
      }
    } else {
      const hi = sampleWeighted(hero.combos, hero.weights);
      for (let vi = 0; vi < villain.combos.length; vi += 1) {
        if (villain.weights[vi] <= 0) continue;
        if (conflicts(hero.combos[hi], villain.combos[vi])) continue;
        traverse(rootNode, hi, vi, "V", 1, 1);
      }
    }
    if (onProgress && it % 200 === 0) onProgress(it / iterations);
  }

  function averageStrategy(role, handIdx, node) {
    const actions = node.actions;
    const key = keyOf(role, handIdx, node.idx);
    const reg = regrets.get(key);
    if ((visits.get(key) ?? 0) < MIN_AVG_VISITS) {
      // Rarely visited: complete with the learned current strategy.
      if (reg) return regretMatching(reg);
      return actions.map(() => 1 / actions.length);
    }
    const sums = stratSum.get(key);
    const total = sums ? [...sums].reduce((a, b) => a + b, 0) : 0;
    if (total > 1e-9) return [...sums].map((s) => s / total);
    if (reg) return regretMatching(reg);
    return actions.map(() => 1 / actions.length);
  }

  function heroHandStrategy(hole, history = "") {
    const hi = heroIdx.get(comboKey(hole[0], hole[1]));
    if (hi === undefined) return null;
    const node = nodeByHist.get(history);
    if (!node || node.role !== "H") return null;
    const probs = averageStrategy("H", hi, node);
    return node.actions.map((a, i) => ({ action: a.token, kind: a.kind, prob: probs[i] }));
  }

  function aggregateFrequencies(history = "") {
    const node = nodeByHist.get(history);
    if (!node) return null;
    const actions = node.actions;
    const totals = new Array(actions.length).fill(0);
    let weight = 0;
    for (let hi = 0; hi < hero.combos.length; hi += 1) {
      if (hero.weights[hi] <= 0) continue;
      const probs = averageStrategy("H", hi, node);
      for (let i = 0; i < actions.length; i += 1) totals[i] += hero.weights[hi] * probs[i];
      weight += hero.weights[hi];
    }
    return actions.map((a, i) => ({ action: a.token, kind: a.kind, freq: weight > 0 ? totals[i] / weight : 0 }));
  }

  // Exact exploitability (best-response gap) in chips, hero perspective.  // Best responses play to Bayesian beliefs over the opponent's range
  // (a clairvoyant responder would overstate the gap). Tractable only for
  // small ranges; returns null above the pair cap.
  function exploitability(cap = 40000) {
    if (hero.combos.length * villain.combos.length > cap) return null;
    const stratH = (hi, node) => averageStrategy("H", hi, node);
    const stratV = (vi, node) => averageStrategy("V", vi, node);

    // Conditioned prior belief over one side's hands given the other side's.
    const beliefOver = (combos, weights, fixed) => {
      const b = new Float64Array(combos.length);
      let sum = 0;
      for (let i = 0; i < combos.length; i += 1) {
        if (weights[i] > 0 && !conflicts(combos[i], fixed)) {
          b[i] = weights[i];
          sum += weights[i];
        }
      }
      if (sum > 0) for (let i = 0; i < b.length; i += 1) b[i] /= sum;
      return b;
    };

    // Hero best-response value for hand hi with belief over villain hands.
    function brH(node, hi, belief) {
      const { actions } = node;
      if (node.role === "H") {
        let best = -Infinity;
        for (let i = 0; i < actions.length; i += 1) {
          best = Math.max(best, brHKid(node.kids[i], hi, belief));
        }
        return best;
      }
      // Villain node: Bayesian update per action, then respond optimally.
      let total = 0;
      for (let i = 0; i < actions.length; i += 1) {
        const posterior = new Float64Array(belief.length);
        let pa = 0;
        for (let vi = 0; vi < belief.length; vi += 1) {
          if (belief[vi] <= 0) continue;
          const w = belief[vi] * stratV(vi, node)[i];
          posterior[vi] = w;
          pa += w;
        }
        if (pa > 0) {
          for (let vi = 0; vi < posterior.length; vi += 1) posterior[vi] /= pa;
          total += pa * brHKid(node.kids[i], hi, posterior);
        }
      }
      return total;
    }
    function brHKid(kid, hi, belief) {
      if (kid.terminal === "fold") return kid.foldValue;
      if (kid.terminal === "showdown") {
        let v = 0;
        for (let vi = 0; vi < belief.length; vi += 1) {
          if (belief[vi] > 0) {
            const s = signOf(hi, vi);
            v += belief[vi] * (s > 0 ? kid.win : s < 0 ? kid.lose : kid.tie);
          }
        }
        return v;
      }
      return brH(kid.node, hi, belief);
    }

    // Villain best-response value (minimizes hero value) for hand vi.
    function brV(node, vi, belief) {
      const { actions } = node;
      if (node.role === "V") {
        let best = Infinity;
        for (let i = 0; i < actions.length; i += 1) {
          best = Math.min(best, brVKid(node.kids[i], vi, belief));
        }
        return best;
      }
      let total = 0;
      for (let i = 0; i < actions.length; i += 1) {
        const posterior = new Float64Array(belief.length);
        let pa = 0;
        for (let hi = 0; hi < belief.length; hi += 1) {
          if (belief[hi] <= 0) continue;
          const w = belief[hi] * stratH(hi, node)[i];
          posterior[hi] = w;
          pa += w;
        }
        if (pa > 0) {
          for (let hi = 0; hi < posterior.length; hi += 1) posterior[hi] /= pa;
          total += pa * brVKid(node.kids[i], vi, posterior);
        }
      }
      return total;
    }
    function brVKid(kid, vi, belief) {
      if (kid.terminal === "fold") return kid.foldValue;
      if (kid.terminal === "showdown") {
        let v = 0;
        for (let hi = 0; hi < belief.length; hi += 1) {
          if (belief[hi] > 0) {
            const s = signOf(hi, vi);
            v += belief[hi] * (s > 0 ? kid.win : s < 0 ? kid.lose : kid.tie);
          }
        }
        return v;
      }
      return brV(kid.node, vi, belief);
    }

    // Average-profile value for hand hi (same belief machinery, σ at own nodes).
    function avgH(node, hi, belief) {
      const { actions } = node;
      const ownProbs = node.role === "H" ? stratH(hi, node) : null;
      let total = 0;
      for (let i = 0; i < actions.length; i += 1) {
        if (node.role === "H") {
          total += ownProbs[i] * avgHKid(node.kids[i], hi, belief);
        } else {
          const posterior = new Float64Array(belief.length);
          let pa = 0;
          for (let vi = 0; vi < belief.length; vi += 1) {
            if (belief[vi] <= 0) continue;
            const w = belief[vi] * stratV(vi, node)[i];
            posterior[vi] = w;
            pa += w;
          }
          if (pa > 0) {
            for (let vi = 0; vi < posterior.length; vi += 1) posterior[vi] /= pa;
            total += pa * avgHKid(node.kids[i], hi, posterior);
          }
        }
      }
      return total;
    }
    function avgHKid(kid, hi, belief) {
      if (kid.terminal === "fold") return kid.foldValue;
      if (kid.terminal === "showdown") {
        let v = 0;
        for (let vi = 0; vi < belief.length; vi += 1) {
          if (belief[vi] > 0) {
            const s = signOf(hi, vi);
            v += belief[vi] * (s > 0 ? kid.win : s < 0 ? kid.lose : kid.tie);
          }
        }
        return v;
      }
      return avgH(kid.node, hi, belief);
    }

    let heroWeight = 0;
    let brHSum = 0;
    let avgSum = 0;
    const perHand = [];
    for (let hi = 0; hi < hero.combos.length; hi += 1) {
      if (hero.weights[hi] <= 0) continue;
      const belief = beliefOver(villain.combos, villain.weights, hero.combos[hi]);
      const brVal = brH(rootNode, hi, belief);
      const avVal = avgH(rootNode, hi, belief);
      perHand.push({ hi, br: brVal, avg: avVal });
      brHSum += hero.weights[hi] * brVal;
      avgSum += hero.weights[hi] * avVal;
      heroWeight += hero.weights[hi];
    }
    const vAvg = heroWeight > 0 ? avgSum / heroWeight : 0;
    const vBrH = heroWeight > 0 ? brHSum / heroWeight : 0;

    // Villain side, mirrored (belief over hero hands).
    let villainWeight = 0;
    let brVSum = 0;
    let avgVSum = 0;
    const avgV = (node, vi, belief) => {
      const { actions } = node;
      let total = 0;
      for (let i = 0; i < actions.length; i += 1) {
        if (node.role === "V") {
          total += stratV(vi, node)[i] * avgVKid(node.kids[i], vi, belief);
        } else {
          const posterior = new Float64Array(belief.length);
          let pa = 0;
          for (let hi = 0; hi < belief.length; hi += 1) {
            if (belief[hi] <= 0) continue;
            const w = belief[hi] * stratH(hi, node)[i];
            posterior[hi] = w;
            pa += w;
          }
          if (pa > 0) {
            for (let hi = 0; hi < posterior.length; hi += 1) posterior[hi] /= pa;
            total += pa * avgVKid(node.kids[i], vi, posterior);
          }
        }
      }
      return total;
    };
    function avgVKid(kid, vi, belief) {
      if (kid.terminal === "fold") return kid.foldValue;
      if (kid.terminal === "showdown") {
        let v = 0;
        for (let hi = 0; hi < belief.length; hi += 1) {
          if (belief[hi] > 0) {
            const s = signOf(hi, vi);
            v += belief[hi] * (s > 0 ? kid.win : s < 0 ? kid.lose : kid.tie);
          }
        }
        return v;
      }
      return avgV(kid.node, vi, belief);
    }
    for (let vi = 0; vi < villain.combos.length; vi += 1) {
      if (villain.weights[vi] <= 0) continue;
      const belief = beliefOver(hero.combos, hero.weights, villain.combos[vi]);
      brVSum += villain.weights[vi] * brV(rootNode, vi, belief);
      avgVSum += villain.weights[vi] * avgV(rootNode, vi, belief);
      villainWeight += villain.weights[vi];
    }
    const vAvgV = villainWeight > 0 ? avgVSum / villainWeight : 0;
    const vBrV = villainWeight > 0 ? brVSum / villainWeight : 0;
    const gap = Math.max(0, vBrH - vAvg) + Math.max(0, vAvgV - vBrV);
    return { gapChips: gap, gapPctPot: pot > 0 ? (gap / pot) * 100 : 0, gameValue: (vAvg + vAvgV) / 2, vAvg, vAvgV, vBrH, vBrV, perHand };
  }

  return {
    heroHandStrategy,
    aggregateFrequencies,
    exploitability,
    iterations,
    infosets: regrets.size,
    // Exposed for audits/tests.
    _internals: { roleAt, actionsAt, roundOver, leafPayoff, regrets, stratSum, signOf },
  };
}

// Exact vanilla CFR reference (full traversal, no sampling): slow but
// unbiased. Used to cross-check the sampling solver on small ranges.
export function vanillaSolveRiver({
  board,
  pot,
  stacks,
  heroRange,
  villainRange,
  heroIP,
  betFracs = [0.5, 1.0],
  raiseMult = 2.5,
  iterations = 500,
}) {
  const inits = () => ({
    pot, cH: 0, cV: 0, remH: stacks.hero, remV: stacks.villain, raisesLeft: 1, lastBet: 0,
  });
  const roleAt = (history) => {
    const depth = history === "" ? 0 : history.split("-").length;
    return (heroIP ? depth % 2 === 1 : depth % 2 === 0) ? "H" : "V";
  };
  const actionsAt = (history, state) => {
    const isHero = roleAt(history) === "H";
    const mine = isHero ? state.cH : state.cV;
    const opps = isHero ? state.cV : state.cH;
    if (mine < opps - 1e-9) return facingActions(state, isHero, raiseMult);
    return openActions(state, isHero, betFracs);
  };
  const conflicts = (a, b) => a[0] === b[0] || a[0] === b[1] || a[1] === b[0] || a[1] === b[1];
  const signMemo = new Map();
  const signOf = (hi, vi) => {
    const key = `${hi}:${vi}`;
    let s = signMemo.get(key);
    if (s === undefined) {
      s = showdownSign(heroRange.combos[hi], villainRange.combos[vi], board);
      signMemo.set(key, s);
    }
    return s;
  };
  // Exact vanilla CFR: full traversal over all non-conflicting pairs, both
  // sides updated with exact reaches. Slow (pairs x tree) — reference only.
  const vanillaRegrets = new Map();
  const vanillaAvg = new Map();
  const rm = (arr) => {
    const p = [...arr].map((r) => Math.max(0, r));
    const s = p.reduce((a, b) => a + b, 0);
    return s > 0 ? p.map((x) => x / s) : [...arr].map(() => 1 / arr.length);
  };
  function traverse(history, state, hi, vi, rH, rV) {
    const over = roundOver(history);
    if (over === "fold") {
      const parent = history.split("-").slice(0, -1).join("-");
      return roleAt(parent) === "H" ? -state.cH : pot + state.cV;
    }
    if (over === "showdown") {
      const s = signOf(hi, vi);
      return s > 0 ? pot + state.cV : s < 0 ? -state.cH : (pot + state.cV - state.cH) / 2;
    }
    const role = roleAt(history);
    const actions = actionsAt(history, state);
    if (role === "H") {
      const key = `H|${hi}|${history}`;
      let reg = vanillaRegrets.get(key);
      if (!reg) {
        reg = new Float64Array(actions.length);
        vanillaRegrets.set(key, reg);
      }
      const sigma = rm(reg);
      const vals = actions.map((a, i) => {
        const child = history === "" ? a.token : `${history}-${a.token}`;
        return traverse(child, applyToState({ ...state }, a, true), hi, vi, rH * sigma[i], rV);
      });
      const base = vals.reduce((s, v, i) => s + sigma[i] * v, 0);
      for (let i = 0; i < actions.length; i += 1) reg[i] += rV * (vals[i] - base);
      let sums = vanillaAvg.get(key);
      if (!sums) {
        sums = new Float64Array(actions.length);
        vanillaAvg.set(key, sums);
      }
      for (let i = 0; i < actions.length; i += 1) sums[i] += rH * sigma[i];
      return base;
    }
    const key = `V|${vi}|${history}`;
    let reg = vanillaRegrets.get(key);
    if (!reg) {
      reg = new Float64Array(actions.length);
      vanillaRegrets.set(key, reg);
    }
    const sigma = rm(reg);
    const vals = actions.map((a, i) => {
      const child = history === "" ? a.token : `${history}-${a.token}`;
      return traverse(child, applyToState({ ...state }, a, false), hi, vi, rH, rV * sigma[i]);
    });
    const base = vals.reduce((s, v, i) => s + sigma[i] * v, 0);
    // Villain values are negated hero values.
    for (let i = 0; i < actions.length; i += 1) reg[i] += rH * (base - vals[i]);
    let sums = vanillaAvg.get(key);
    if (!sums) {
      sums = new Float64Array(actions.length);
      vanillaAvg.set(key, sums);
    }
    for (let i = 0; i < actions.length; i += 1) sums[i] += rV * sigma[i];
    return base;
  }

  for (let it = 0; it < iterations; it += 1) {
    for (let hi = 0; hi < heroRange.combos.length; hi += 1) {
      if (heroRange.weights[hi] <= 0) continue;
      for (let vi = 0; vi < villainRange.combos.length; vi += 1) {
        if (villainRange.weights[vi] <= 0) continue;
        const h = heroRange.combos[hi];
        const v = villainRange.combos[vi];
        if (h[0] === v[0] || h[0] === v[1] || h[1] === v[0] || h[1] === v[1]) continue;
        traverse("", inits(), hi, vi, 1, 1);
      }
    }
  }

  const query = (role, idx, history) => {
    const key = `${role}|${idx}|${history}`;
    const sums = vanillaAvg.get(key);
    if (!sums) return null;
    const total = [...sums].reduce((a, b) => a + b, 0);
    if (total <= 0) return null;
    return [...sums].map((s) => s / total);
  };
  const stateAfter = (history) => {
    let state = inits();
    if (history === "") return state;
    let h = "";
    for (const token of history.split("-")) {
      const actions = actionsAt(h, state);
      const action = actions.find((a) => a.token === token);
      if (!action) return null;
      state = applyToState(state, action, roleAt(h) === "H");
      h = h === "" ? token : `${h}-${token}`;
    }
    return roundOver(history) ? null : state;
  };
  return {
    strategy: (role, hole, history = "") => {
      const combos = role === "H" ? heroRange.combos : villainRange.combos;
      const idx = combos.findIndex(([a, b]) => (a === hole[0] && b === hole[1]) || (a === hole[1] && b === hole[0]));
      if (idx < 0) return null;
      const state = stateAfter(history);
      if (!state) return null;
      const actions = actionsAt(history, state);
      const probs = query(role, idx, history) ?? actions.map(() => 1 / actions.length);
      return actions.map((a, i) => ({ action: a.token, kind: a.kind, prob: probs[i] }));
    },
    gameValue: () => {
      // Exact value of the average profile (joint normalization).
      let num = 0;
      let den = 0;
      const val = (history, state, hi, vi, sH, sV) => {
        const over = roundOver(history);
        if (over === "fold") {
          const parent = history.split("-").slice(0, -1).join("-");
          return roleAt(parent) === "H" ? -state.cH : pot + state.cV;
        }
        if (over === "showdown") {
          const s = signOf(hi, vi);
          return s > 0 ? pot + state.cV : s < 0 ? -state.cH : (pot + state.cV - state.cH) / 2;
        }
        const role = roleAt(history);
        const actions = actionsAt(history, state);
        const probs = role === "H" ? sH(hi, history, actions) : sV(vi, history, actions);
        return actions.reduce((sum, a, i) => {
          const child = history === "" ? a.token : `${history}-${a.token}`;
          return sum + probs[i] * val(child, applyToState({ ...state }, a, role === "H"), hi, vi, sH, sV);
        }, 0);
      };
      const sH = (hi, history, actions) => query("H", hi, history) ?? actions.map(() => 1 / actions.length);
      const sV = (vi, history, actions) => query("V", vi, history) ?? actions.map(() => 1 / actions.length);
      for (let hi = 0; hi < heroRange.combos.length; hi += 1) {
        for (let vi = 0; vi < villainRange.combos.length; vi += 1) {
          const h = heroRange.combos[hi];
          const v = villainRange.combos[vi];
          if (h[0] === v[0] || h[0] === v[1] || h[1] === v[0] || h[1] === v[1]) continue;
          const w = heroRange.weights[hi] * villainRange.weights[vi];
          num += w * val("", inits(), hi, vi, sH, sV);
          den += w;
        }
      }
      return den > 0 ? num / den : 0;
    },
  };
}
// (vanilla CFR) reference solver over the same game.
export const riverTree = {
  roleAt: (history, heroIP) => {
    const depth = history === "" ? 0 : history.split("-").length;
    const oop = depth % 2 === 0;
    const isHeroNode = heroIP ? !oop : oop;
    return isHeroNode ? "H" : "V";
  },
  roundOver,
  leafPayoff,
  openActions,
  facingActions,
  applyToState,
};


