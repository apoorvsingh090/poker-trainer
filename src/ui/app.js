// App controller: Play view (table + coach), Drills view, Ranges view.
import { cardToString, fullDeck, rankOf, shuffle, suitOf } from "../poker/cards.js";
import { equity } from "../poker/equity.js";
import {
  activeSeats,
  applyAction,
  createTable,
  describePreflopSpot,
  legalActions,
  positionOf,
  startHand,
  toCallAmount,
} from "../poker/hand.js";
import { decidePostflop, decidePreflop, toEngineAction, LEVELS } from "../poker/opponent.js";
import { describeSuggestion, suggestPostflop, suggestPreflop, POSITIONS } from "../poker/coach.js";
import { solveRiver, riverRange, rangeComboCount, RIVER_PRESETS } from "../poker/river.js";
import { expandRange } from "../poker/ranges.js";
import { cardHTML, cardsHTML, rangeGridHTML } from "./widgets.js";

const RFI_TOKENS = {
  UTG: ["55+", "ATs+", "A5s", "A4s", "KTs+", "QTs+", "JTs", "T9s", "98s", "AKo", "AQo", "AJo", "KQo"],
  HJ: ["66+", "A2s+", "KTs+", "QTs+", "JTs", "T9s", "98s", "AJo+", "KQo"],
  CO: ["55+", "A2s+", "K9s+", "Q9s+", "J9s+", "T8s+", "98s", "87s", "76s", "ATo+", "KJo+", "QJo"],
  BTN: ["22+", "A2s+", "K2s+", "Q5s+", "J7s+", "T7s+", "97s+", "87s", "76s", "65s", "A2o+", "K9o+", "Q9o+", "J9o+", "T9o"],
  SB: ["22+", "A2s+", "K5s+", "Q7s+", "J8s+", "T8s+", "98s", "87s", "A5o+", "K9o+", "QJo"],
  BB: ["defend"],
};

export function boot(root) {
  root.innerHTML = `
    <header>
      <h1>♠ Poker <span>Trainer</span></h1>
      <nav>
        <button data-tab="play" class="active">Play</button>
        <button data-tab="drills">Drills</button>
        <button data-tab="ranges">Ranges</button>
      </nav>
      <div id="session-stats"></div>
    </header>
    <main id="view"></main>`;
  const state = {
    tab: "play",
    table: createTable("reg"),
    hand: null,
    session: { hands: 0, profit: 0 },
    showCoach: true,
    busy: false,
    drill: null,
    drillScore: { asked: 0, correct: 0, streak: 0 },
    vilPreset: "tight",
    solving: false,
    solveResult: null,
    solveCache: {},
  };
  root.querySelectorAll("nav button").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.tab = btn.dataset.tab;
      root.querySelectorAll("nav button").forEach((b) => b.classList.toggle("active", b === btn));
      render(state);
    });
  });
  newHand(state);
  render(state);
}

export function render(state) {
  const view = document.getElementById("view");
  updateStats(state);
  if (state.tab === "play") renderPlay(state, view);
  else if (state.tab === "drills") renderDrills(state, view);
  else renderRanges(state, view);
}

function updateStats(state) {
  const el = document.getElementById("session-stats");
  const { hands, profit } = state.session;
  const bb100 = hands > 0 ? ((profit / hands) * 100).toFixed(1) : "—";
  el.textContent = `Hands ${hands} · ${profit >= 0 ? "+" : ""}${profit.toFixed(1)}bb · ${bb100} bb/100`;
}

// ---------- PLAY ----------

function newHand(state) {
  // Top up short stacks to 100bb.
  for (const p of state.table.players) {
    if (p.stack < 20) p.stack = 100;
  }
  state.hand = startHand(state.table);
  state.session.hands += 0; // counted at hand end
  state.solveResult = null;
  state.solving = false;
  pumpAI(state);
}

function heroSeat(hand) {
  return hand.seats.find((s) => s.isHero);
}

function finishHand(state) {
  const hand = state.hand;
  const hero = heroSeat(hand);
  const heroWon = (hand.winners ?? []).filter((w) => hand.seats[w.seat].isHero);
  const won = heroWon.reduce((s, w) => s + w.amount, 0);
  state.session.hands += 1;
  state.session.profit += won - hero.totalCommitted;
  render(state);
}

function pumpAI(state) {
  const hand = state.hand;
  if (!hand || hand.winners || state.busy) return;
  const seat = hand.acting;
  if (seat === null || seat === undefined) return;
  const s = hand.seats[seat];
  if (s.isHero || s.folded || s.allIn) {
    render(state);
    return;
  }
  state.busy = true;
  setTimeout(() => {
    state.busy = false;
    if (state.hand !== hand || hand.winners) return;
    let decision;
    if (hand.street === "preflop") {
      const spot = describePreflopSpot(hand, seat);
      decision = decidePreflop({
        hole: s.hole,
        position: positionOf(hand.button, seat),
        facing: spot.type === "unopened" ? { type: "unopened" } : spot,
        level: hand.table.level,
      });
    } else {
      decision = decidePostflop({
        hole: s.hole,
        board: hand.board,
        street: hand.street,
        pot: hand.pot,
        toCall: toCallAmount(hand, seat),
        betSize: 0,
        stackBehind: s.stack,
        inPosition: true,
        level: hand.table.level,
      });
    }
    applyAction(hand, seat, toEngineAction(hand, seat, decision));
    if (hand.winners) finishHand(state);
    else pumpAI(state);
    render(state);
  }, 420);
}

export function heroAct(state, type, amount = 0) {
  const hand = state.hand;
  if (!hand || hand.winners) return;
  const hero = heroSeat(hand);
  if (hand.acting !== hero.seat) return;
  applyAction(hand, hero.seat, amount > 0 ? { type, amount } : { type });
  if (hand.winners) finishHand(state);
  else pumpAI(state);
  render(state);
}

function heroSuggestion(hand) {
  const hero = heroSeat(hand);
  if (hand.street === "preflop") {
    const spot = describePreflopSpot(hand, hero.seat);
    return suggestPreflop({
      hole: hero.hole,
      position: positionOf(hand.button, hero.seat),
      facing: spot,
      stackBb: hero.stack + hero.committed,
    });
  }
  return suggestPostflop({
    hole: hero.hole,
    board: hand.board,
    street: hand.street,
    pot: hand.pot,
    toCall: toCallAmount(hand, hero.seat),
    betSize: 0,
    stackBehind: hero.stack,
    inPosition: hand.lastAggressor === null,
    equitySamples: 3000,
  });
}

// Posture for the river solver: hero IP = hero acts last postflop.
function heroIsIP(hand, hero) {
  const order = [];
  for (let i = 1; i <= 6; i += 1) {
    const seat = (hand.button + i) % 6;
    const s = hand.seats[seat];
    if (!s.folded && !s.allIn) order.push(seat);
  }
  if (order.length === 0) return true;
  return order[order.length - 1] === hero.seat;
}

function riverSolverHTML(state, hand) {
  if (hand.street !== "river" || hand.winners) return "";
  const acted = hand.seats.some((s) => s.committed > 0);
  if (acted) return `<div class="disclaimer">River solver runs from the top of the river (before any river bets).</div>`;
  if (state.solveResult) {
    const r = state.solveResult;
    const bar = (label, prob) => {
      const pct = Math.round(prob * 100);
      return `<div>${label}: <b>${pct}%</b> <span style="display:inline-block;background:var(--gold);height:8px;width:${pct}px"></span></div>`;
    };
    return `<div class="panel" style="margin-top:8px"><h3>River solve (equilibrium)</h3>
      <div class="disclaimer">${r.note}</div>
      <div style="margin:6px 0"><b>Your ${r.heroHand} @ ${r.spotLabel}:</b></div>
      ${r.heroStrat.map((s) => bar(s.action, s.prob)).join("")}
      <div style="margin:6px 0"><b>Range average:</b></div>
      ${r.aggregate.map((s) => bar(`${s.action} (${s.kind})`, s.freq)).join("")}
      <div class="disclaimer">${r.iterations} iterations · ${r.timing} · ${r.gapText}</div>
      <button class="btn" id="solve-river">Re-solve</button>
    </div>`;
  }
  return `<div style="margin-top:8px">
    <label class="disclaimer">Villain range
      <select id="vil-preset">
        ${Object.entries(RIVER_PRESETS).map(([k, v]) => `<option value="${k}"${state.vilPreset === k ? " selected" : ""}>${v}</option>`).join("")}
      </select>
    </label>
    <button class="btn" id="solve-river"${state.solving ? " disabled" : ""}>${state.solving ? "Solving…" : "Solve river (equilibrium)"}</button>
    <div class="disclaimer">Heads-up approximation vs the field. Ranges: ${RIVER_PRESETS[state.vilPreset]}.</div>
  </div>`;
}

const SOLVE_ITERS = { tight: 2000, typical: 1200, wide: 500 };

export async function runRiverSolve(state) {
  const hand = state.hand;
  if (!hand || hand.street !== "river" || hand.winners) return;
  const hero = heroSeat(hand);
  const heroIP = heroIsIP(hand, hero);
  const boardKey = hand.board.map(cardToString).join("");
  const vilStack = Math.max(...hand.seats.filter((s) => !s.isHero && !s.folded).map((s) => s.stack), 1);
  const key = `${boardKey}|${state.vilPreset}|${heroIP}|${hand.pot.toFixed(1)}|${hero.stack.toFixed(1)}|${vilStack.toFixed(1)}`;
  if (state.solveCache[key]) {
    state.solveResult = state.solveCache[key];
    render(state);
    return;
  }
  state.solving = true;
  state.solveResult = null;
  render(state);
  await new Promise((r) => setTimeout(r, 30)); // paint "Solving…" before the blocking solve
  const t0 = performance.now();
  const heroRange = riverRange(hand.board, state.vilPreset, hero.hole);
  const vilRange = riverRange(hand.board, state.vilPreset);
  const solved = solveRiver({
    board: hand.board,
    pot: hand.pot,
    stacks: { hero: hero.stack, villain: vilStack },
    heroRange,
    villainRange: vilRange,
    heroIP,
    iterations: SOLVE_ITERS[state.vilPreset] ?? 1200,
    seed: (Date.now() % 100000) + 1,
  });
  const timing = `${((performance.now() - t0) / 1000).toFixed(1)}s`;
  const spotHist = heroIP ? "k" : "";
  const heroStrat = solved.heroHandStrategy(hero.hole, spotHist) ?? [];
  const aggregate = solved.aggregateFrequencies(spotHist) ?? [];
  const exp = solved.exploitability();
  const gapText = exp
    ? `Equilibrium gap ≈ ${exp.gapPctPot.toFixed(1)}% of pot (upper bound; includes ~2% exploration noise).`
    : "Equilibrium gap n/a for ranges this large.";
  const result = {
    note: `Heads-up approximation (${heroIP ? "hero in position" : "hero out of position"}), villain range: ${RIVER_PRESETS[state.vilPreset]}. ${rangeComboCount(vilRange)} villain combos.`,
    heroHand: hero.hole.map(cardToString).join(" "),
    spotLabel: heroIP ? "after villain checks" : "first to act",
    heroStrat,
    aggregate,
    iterations: solved.iterations,
    timing,
    gapText,
  };
  state.solveCache[key] = result;
  state.solveResult = result;
  state.solving = false;
  render(state);
}

function renderPlay(state, view) {
  const hand = state.hand;
  const hero = heroSeat(hand);
  const toCall = hand && !hand.winners ? toCallAmount(hand, hero.seat) : 0;
  const heroTurn = hand && !hand.winners && hand.acting === hero.seat;
  const suggestion = heroTurn || (hand && !hand.winners) ? heroSuggestion(hand) : null;

  const seats = hand.seats
    .map((s) => {
      const showCards = s.isHero || (hand.winners && !s.folded);
      const pos = positionOf(hand.button, s.seat);
      return `<div class="seat seat-${s.seat}${hand.acting === s.seat && !hand.winners ? " to-act" : ""}${s.isHero ? " hero-seat" : ""}${s.folded ? " folded" : ""}">
        <div class="name">${s.name} ${hand.button === s.seat ? "🔘" : ""} <span class="pos">${pos}</span></div>
        ${showCards ? cardsHTML(s.hole, true) : cardsHTML([0, 0], true, true)}
        <div class="stack">${s.stack.toFixed(1)}bb</div>
        <div class="bet">${s.committed > 0 ? `bet ${s.committed.toFixed(1)}` : ""}</div>
      </div>`;
    })
    .join("");

  const boardHTML = hand.board.length > 0 ? cardsHTML(hand.board) : `<div class="cards"></div>`;
  const showdownInfo =
    hand.winners != null
      ? `<div>${hand.winners.map((w) => `${hand.seats[w.seat].name} +${w.amount.toFixed(1)}bb`).join(" · ")}</div>
         <button class="btn primary" id="next-hand">Next hand</button>`
      : "";

  const legal = heroTurn ? legalActions(hand, hero.seat) : [];
  const controls = heroTurn
    ? `<div id="hero-controls">
        ${legal.includes("fold") ? `<button class="btn danger" data-act="fold">Fold</button>` : ""}
        ${legal.includes("check") ? `<button class="btn" data-act="check">Check</button>` : ""}
        ${legal.includes("call") ? `<button class="btn primary" data-act="call">Call ${toCall.toFixed(1)}</button>` : ""}
        ${legal.includes("call-allin") ? `<button class="btn primary" data-act="call-allin">Call all-in ${hero.stack.toFixed(1)}</button>` : ""}
        ${legal.includes("bet") ? `<button class="btn" data-act="bet">Bet</button>` : ""}
        ${legal.includes("raise") ? `<button class="btn" data-act="raise">Raise</button>` : ""}
        <input id="bet-size" type="number" min="1" step="0.5" value="${Math.max(1, Math.round(hand.pot * 0.66 * 2) / 2)}" title="Bet/raise to (bb)" />
        <button class="btn" data-act="half">½ pot</button>
        <button class="btn" data-act="pot">Pot</button>
      </div>
      <div class="disclaimer">Your cards: ${hero.hole.map(cardToString).join(" ")}</div>`
    : `<div id="hero-controls"><span class="disclaimer">${hand.winners ? "Hand over." : "Waiting for action…"}</span></div>`;

  const coachHTML = state.showCoach && suggestion && !hand.winners
    ? `<div class="panel"><h3>Coach</h3>
        <div id="coach-suggestion">Suggested: ${describeSuggestion(suggestion)}</div>
        <ul id="coach-reasons">${suggestion.reasons.map((r) => `<li>${r}</li>`).join("")}</ul>
        ${suggestion.stats ? `<div id="coach-equity">Equity ${Math.round(suggestion.stats.equity * 100)}%${suggestion.stats.exact ? " (exact)" : ""} · SPR ${suggestion.stats.spr.toFixed(1)}</div>` : ""}
        <div class="disclaimer">Solver-inspired heuristics, not solver output.</div>
        ${riverSolverHTML(state, hand)}
      </div>`
    : "";

  view.innerHTML = `
    <div>
      <div id="table-wrap">
        ${seats}
        <div id="board-area">
          <div id="street-label">${hand.street}</div>
          <div id="pot">Pot ${hand.pot.toFixed(1)}bb</div>
          ${boardHTML}
        </div>
      </div>
      ${controls}
      ${showdownInfo}
    </div>
    <aside>
      <div class="panel"><h3>Table</h3>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <label class="disclaimer">Opponents
            <select id="level">
              ${Object.entries(LEVELS).map(([k, v]) => `<option value="${k}"${state.table.level === k ? " selected" : ""}>${v.label}</option>`).join("")}
            </select>
          </label>
          <label class="disclaimer"><input type="checkbox" id="coach-toggle"${state.showCoach ? " checked" : ""} /> Coach</label>
        </div>
      </div>
      ${coachHTML}
      <div class="panel"><h3>Hand log</h3><ul id="hand-log">${hand.log.slice(-14).map((l) => `<li>${l}</li>`).join("")}</ul></div>
    </aside>`;

  view.querySelector("#level")?.addEventListener("change", (e) => {
    state.table.level = e.target.value;
  });
  view.querySelector("#coach-toggle")?.addEventListener("change", (e) => {
    state.showCoach = e.target.checked;
    render(state);
  });
  view.querySelector("#next-hand")?.addEventListener("click", () => {
    newHand(state);
    render(state);
  });
  view.querySelector("#vil-preset")?.addEventListener("change", (e) => {
    state.vilPreset = e.target.value;
    state.solveResult = null;
    render(state);
  });
  view.querySelector("#solve-river")?.addEventListener("click", () => {
    runRiverSolve(state);
  });
  view.querySelectorAll("[data-act]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const act = btn.dataset.act;
      const sizeInput = view.querySelector("#bet-size");
      if (act === "half" || act === "pot") {
        if (sizeInput) sizeInput.value = act === "half" ? (hand.pot * 0.5).toFixed(1) : hand.pot.toFixed(1);
        return;
      }
      const amount = sizeInput ? parseFloat(sizeInput.value) : 0;
      if (act === "bet" || act === "raise") heroAct(state, act, amount);
      else heroAct(state, act);
    });
  });
}

// ---------- DRILLS ----------

function randomHole(rng = Math.random) {
  const deck = shuffle(fullDeck(), rng);
  return [deck[0], deck[1]];
}

function newPreflopDrill() {
  const positions = ["UTG", "HJ", "CO", "BTN", "SB"];
  const position = positions[Math.floor(Math.random() * positions.length)];
  return { kind: "preflop", hole: randomHole(), position, facing: { type: "unopened" } };
}

function renderDrills(state, view) {
  if (!state.drill) state.drill = newPreflopDrill();
  const d = state.drill;
  const s = state.drillScore;
  const correct = suggestPreflop({ hole: d.hole, position: d.position, facing: d.facing }).action;
  const options = ["open", "fold"];

  view.innerHTML = `
    <div class="panel">
      <h3>Preflop drill — open or fold?</h3>
      <div class="drill-score">Accuracy ${s.asked ? Math.round((s.correct / s.asked) * 100) : "—"}% (${s.correct}/${s.asked}) · Streak ${s.streak}</div>
      <div class="drill-big">Position <b>${d.position}</b>, unopened pot. Your hand:</div>
      ${cardsHTML(d.hole)}
      <div class="drill-big">Hole cards: <b>${d.hole.map(cardToString).join(" ")}</b></div>
      <div class="drill-answers">
        ${options.map((o) => `<button class="btn" data-answer="${o}">${o}</button>`).join("")}
      </div>
      <div id="drill-feedback"></div>
      <div style="margin-top:10px"><button class="btn" id="drill-skip">Skip</button></div>
    </div>
    <aside><div class="panel"><h3>How it works</h3>
      <p class="disclaimer">Answers come from the same 6-max RFI charts the coach uses. Green = in range, red = out. Drill until 90%+ feels automatic.</p>
    </div></aside>`;

  view.querySelectorAll("[data-answer]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const answer = btn.dataset.answer;
      const ok = answer === correct;
      s.asked += 1;
      if (ok) {
        s.correct += 1;
        s.streak += 1;
      } else {
        s.streak = 0;
      }
      const fb = view.querySelector("#drill-feedback");
      fb.innerHTML = ok
        ? `<span style="color:var(--green)">Correct — ${correct}.</span>`
        : `<span style="color:var(--red)">Wrong — correct is <b>${correct}</b>.</span>`;
      setTimeout(() => {
        state.drill = newPreflopDrill();
        render(state);
      }, 1100);
    });
  });
  view.querySelector("#drill-skip")?.addEventListener("click", () => {
    state.drill = newPreflopDrill();
    render(state);
  });
}

// ---------- RANGES ----------

function renderRanges(state, view) {
  const pos = state.rangePos ?? "BTN";
  state.rangePos = pos;
  const set = expandRange(RFI_TOKENS[pos] ?? []);
  let combos = 0;
  for (const h of set) combos += h.length === 2 ? 6 : h.endsWith("s") ? 4 : 12;
  view.innerHTML = `
    <div class="panel">
      <h3>Open-raise ranges (100bb, solver-inspired)</h3>
      <div class="range-tabs">
        ${POSITIONS.filter((p) => p !== "BB").map((p) => `<button class="btn${p === pos ? " primary" : ""}" data-pos="${p}">${p}</button>`).join("")}
      </div>
      <div class="drill-score">${pos}: ${(combos / 1326 * 100).toFixed(1)}% of hands (${combos} combos)</div>
      <div style="margin-top:8px">${rangeGridHTML(RFI_TOKENS[pos])}</div>
      <p class="disclaimer">Green = open. BB has no RFI (it always closes the action preflop).</p>
    </div>
    <aside><div class="panel"><h3>Reading the grid</h3>
      <p class="disclaimer">Diagonal = pairs. Upper-right = suited, lower-left = offsuit. Charts assume 100bb cash with rake; tighten up 2-3% in heavy-rake games.</p>
    </div></aside>`;
  view.querySelectorAll("[data-pos]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.rangePos = btn.dataset.pos;
      render(state);
    });
  });
}
