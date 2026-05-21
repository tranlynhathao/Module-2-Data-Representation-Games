// main.js
// UI controller. Wires the headless engine to the DOM: builds static markup,
// runs the requestAnimationFrame loop, handles input, and renders state.
//
// Render split:
//  - renderBoard()   runs every frame (the falling card moves continuously)
//  - renderDynamic() runs only when `state.revision` changes (discrete events)

import { createEngine, ROWS } from "./game/engine.js";
import { loadSettings, saveSettings } from "./game/storage.js";
import { installKeyboard } from "./game/keyboard.js";
import { createEffects } from "./game/effects.js";
import { initWallpaper } from "./game/wallpaper.js";

/* ------------------------------------------------------------------ *
 * setup
 * ------------------------------------------------------------------ */

const engine = createEngine();
const S = engine.state; // live reference — never reassigned by the engine

const $ = (id) => document.getElementById(id);

const elApp = $("app");
const elBoard = $("board");
const elCards = $("pf-cards");
const elGrid = $("pf-grid");
const elOverlay = $("overlay");
const elOverlayBox = $("overlay-box");
const elTopbarStats = $("topbar-stats");
const elQueue = $("queue-list");
const elProblemCode = $("problem-code");
const elAnswerRow = $("answer-row");
const elInput = $("answer-input");
const elStateGrid = $("state-grid");
const elLog = $("log-list");
const btnStart = $("btn-start");
const btnRestart = $("btn-restart");
const btnMenu = $("btn-menu");
const btnSubmit = $("btn-submit");
const btnShortcuts = $("btn-shortcuts");
const elShortcutOverlay = $("shortcut-overlay");
const shortcutClose = $("shortcut-close");
const modeButtons = [...document.querySelectorAll(".mode-btn")];
const elFxLayer = $("fx-layer");
const elBoardWrap = $("board-wrap");
const btnSound = $("btn-sound");
const elDeckHint = $("deck-hint-text");
// floating board HUD — live drop speed + contextual penalty / danger chips
const elBoardHud = $("board-hud");
const elHudDrop = $("hud-drop");
const elHudPenalty = $("hud-penalty");
const elHudPenaltyMul = $("hud-penalty-mul");
const elHudDanger = $("hud-danger");
// 8-bit place-value helper strip beneath the answer dock
const elBitCells = $("bit-cells");
const elBitSum = $("bit-sum");
// 8 bit cells, MSB → LSB
const BIT_VALUES = [128, 64, 32, 16, 8, 4, 2, 1];

// set on a wrong answer so the next render pulses the penalty tile
let pendingWrongPulse = false;
// active + locked card DOM nodes, keyed by problem id. nodes PERSIST across
// frames (only their position / kind class updates) — so the active->locked
// change can transition smoothly and one-shot pulses never restart or flicker.
const cardNodes = new Map();
// the typed answer stashed out of the DOM while paused (null = not stashed) —
// the pause privacy screen blanks the input and restores this on resume
let pausedAnswerValue = null;

// the centralised effects + feedback system — see game/effects.js
const effects = createEffects({
  fxLayer: elFxLayer,
  boardWrap: elBoardWrap,
  answerRow: elAnswerRow,
});

// intro-countdown state — gameplay falling is frozen until it finishes
let countingDown = false;
let countdownTimers = [];

// return-to-menu confirmation overlay state
let confirmMenuOpen = false;
// true when opening that confirm auto-paused a running game (Cancel resumes it)
let confirmCausedPause = false;

// snapshot of game state, used to detect what changed between renders so the
// right effect (lock / level-up / danger / game-over / stat pop) can fire
let prev = {
  score: 0,
  level: 1,
  locked: 0,
  danger: false,
  status: "idle",
  combo: 0,
};
function snapshotState() {
  prev = {
    score: S.score,
    level: S.level,
    locked: S.locked.length,
    danger: S.danger,
    status: S.status,
    combo: S.combo,
  };
}

/** Escape text destined for innerHTML. */
function esc(s) {
  return String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
}

// compact number formatter — keeps large scores from overflowing tiles
// (999 -> "999", 12400 -> "12.4K", 1_200_000 -> "1.2M")
const compactFmt = new Intl.NumberFormat("en", {
  notation: "compact",
  maximumFractionDigits: 1,
});

/** Format a (possibly large) number compactly for a fixed-width tile. */
function compact(n) {
  return compactFmt.format(Number(n) || 0);
}

/* ------------------------------------------------------------------ *
 * static markup: board grid
 * ------------------------------------------------------------------ */

// 14 empty row slots drawn behind the cards
elGrid.innerHTML = Array.from({ length: ROWS }, () => '<div class="pf-slot"></div>').join("");

/* ------------------------------------------------------------------ *
 * per-frame render: the playfield
 * ------------------------------------------------------------------ */

/** Create a card element. Content is set once; position updates per frame. */
function createCardEl(p, kind) {
  const el = document.createElement("div");
  el.className = `pf-card pf-card--${kind}`;
  el.dataset.id = String(p.id);
  el.innerHTML =
    `<span class="pf-card-id">#${p.id}</span>` +
    `<span class="pf-card-tag">${esc(p.topic)}</span>` +
    `<span class="pf-card-prompt" title="${esc(p.prompt)}">${esc(p.prompt)}</span>` +
    `<span class="pf-card-dir">${esc(p.directive)}</span>`;
  return el;
}

/** Drop every card node — used on a fresh game and the pause privacy screen. */
function clearCardNodes() {
  cardNodes.clear();
  elCards.replaceChildren();
}

function renderBoard() {
  const rh = elBoard.clientHeight / ROWS;
  // privacy screen: while paused no problem text exists on the board at all —
  // every card node is dropped and the opaque .board-privacy-mask covers it.
  if (S.status === "paused") {
    if (cardNodes.size) clearCardNodes();
  } else {
    // desired cards this frame: the locked stack (bottom-up) + the active card
    const desired = [];
    S.locked.forEach((p, i) => {
      desired.push({
        p,
        kind: "locked",
        top: elBoard.clientHeight - (i + 1) * rh,
      });
    });
    if (S.active) desired.push({ p: S.active, kind: "active", top: S.active.y * rh });

    const seen = new Set();
    for (const { p, kind, top } of desired) {
      const id = String(p.id);
      seen.add(id);
      let el = cardNodes.get(id);
      if (!el) {
        el = createCardEl(p, kind);
        cardNodes.set(id, el);
        elCards.appendChild(el);
      }
      // the SAME node is reused across the active->locked transition, so the
      // CSS colour transition runs smoothly — no hard swap, no flicker
      el.classList.toggle("pf-card--active", kind === "active");
      el.classList.toggle("pf-card--locked", kind === "locked");
      el.style.top = `${top}px`;
      el.style.height = `${rh}px`;
      // no inline line-height: the card flex-centres its content, so the
      // question text can wrap to two lines without breaking vertical centring
    }
    // remove nodes whose problem is gone (cleared correct / relief / restart)
    for (const [id, el] of cardNodes) {
      if (!seen.has(id)) {
        el.remove();
        cardNodes.delete(id);
      }
    }
  }
  elBoard.classList.toggle("is-danger", S.danger);
  // escalate: a stronger "critical" glow once the stack is nearly full
  elBoard.classList.toggle("is-critical", S.locked.length >= ROWS - 3);
  elBoard.classList.toggle("is-over", S.status === "gameover");
}

/* ------------------------------------------------------------------ *
 * event-driven render: panels
 * ------------------------------------------------------------------ */

function renderModeButtons() {
  const locked = S.status === "playing" || S.status === "paused";
  modeButtons.forEach((btn) => {
    btn.classList.toggle("is-active", btn.dataset.mode === S.mode);
    btn.disabled = locked;
  });
}

function renderTransport() {
  btnStart.disabled = S.status === "playing" || S.status === "paused";
  btnRestart.disabled = S.status === "idle";
}

/** Top-bar stat trio: score / high score / level (scores compacted). */
function renderTopbar() {
  const stat = (k, v) =>
    `<div class="tb-stat" data-stat="${k}">` +
    `<span class="tb-stat-k">${k}</span>` +
    `<span class="tb-stat-v">${esc(v)}</span>` +
    "</div>";
  elTopbarStats.innerHTML =
    stat("score", compact(S.score)) + stat("high", compact(S.highScore)) + stat("level", S.level);
}

// rebuild the queue only when its contents actually change, so the items'
// CSS entrance animation fires on a real spawn — not on every render
// (null, not '', so the initial empty queue still renders its placeholder)
let lastQueueKey = null;

function renderQueue() {
  // the paused token forces a re-render on pause/resume even though the queue
  // contents themselves are unchanged across the pause
  const paused = S.status === "paused";
  const key = (paused ? "PAUSED|" : "") + S.queue.map((p) => p.id).join("|");
  if (key === lastQueueKey) return;
  lastQueueKey = key;
  // privacy screen: the queue is fully hidden while paused
  if (paused) {
    elQueue.innerHTML =
      '<li class="queue-item is-hidden">' + '<span class="qi-prompt">queue hidden while paused</span></li>';
    return;
  }
  if (!S.queue.length) {
    elQueue.innerHTML = '<li class="queue-item"><span class="qi-prompt">—</span></li>';
    return;
  }
  // the first item is the up-next problem — highlight it.
  // the queue shows only a SAFE PREVIEW (conversion direction) — never the
  // actual value or expected answer, so upcoming problems can't be pre-solved.
  elQueue.innerHTML = S.queue
    .map((p, i) => {
      const preview = p.nextPreview || p.directive;
      return (
        `<li class="queue-item${i === 0 ? " is-next" : ""}">` +
        `<span class="qi-id">#${p.id}</span>` +
        `<span class="qi-dir">${esc(p.directive)}</span>` +
        `<span class="qi-prompt" title="${esc(preview)}">${esc(preview)}</span>` +
        "</li>"
      );
    })
    .join("");
}

/**
 * Floating board HUD — the live, contextual speed status that used to live
 * in the (now removed) READOUT card. It shows the effective drop speed and,
 * only when relevant, a penalty chip (a temporary status effect on the
 * active card) and a danger chip. The continuously-changing drop number is
 * refreshed every frame by `syncSpeedHud()`; this only handles the
 * event-driven visibility + the penalty multiplier.
 */
function renderBoardHud() {
  const playing = S.status === "playing";
  elBoardHud.classList.toggle("is-shown", playing);
  // penalty — contextual: shown only while the active card carries a
  // wrong-answer speed penalty (multiplier > x1)
  const penalised = playing && !!S.active && S.active.wrongAttempts > 0;
  elHudPenalty.classList.toggle("is-shown", penalised);
  if (penalised) elHudPenaltyMul.textContent = S.active.speedMul.toFixed(2);
  // danger — shown only when the stack is near overflow
  elHudDanger.classList.toggle("is-shown", playing && S.danger);
}

/**
 * Update the 8-bit place-value helper strip beneath the answer dock.
 *
 * STRICT RULE: the strip is a *positional-value reference*, not an answer
 * solver. It MUST NEVER pre-fill cells or compute a sum from the problem's
 * `expectedAnswer`, `acceptedAnswers`, or the source binary embedded in
 * the prompt. The only data that can drive ON / OFF cells and the sum is
 * the player's own typed input.
 *
 * Two visible modes:
 *   - MIRROR : the answer is a 4/8-bit binary string → reflect ONLY what
 *              the player has typed so far. The bit-width (a fact the
 *              prompt already states) is used to dim the out-of-range
 *              high cells for 4-bit problems — never to highlight bits.
 *   - REFERENCE : every other case (binary→decimal, hex, ascii, memory,
 *              16-bit binary, idle, paused, countdown). All cells stay
 *              neutral (·) with no sum.
 */
function renderBitStrip() {
  const cells = elBitCells.children;
  const states = new Array(8).fill("unset"); // "on" | "off" | "unset"
  const dim = new Array(8).fill(false);
  // label is the only thing in the right-side text — never a leaked answer
  let label = "bit weights";

  const paused = S.status === "paused";
  const playing = S.status === "playing" && !countingDown && !paused;
  const p = S.active;

  if (playing && p) {
    const exp = p.expectedAnswer || "";
    // `exp` is consulted ONLY for its shape (is it binary? what width?) —
    // never for its content. Bit-width is also literally in the prompt
    // ("convert N to 4-bit binary"), so this leaks no answer information.
    const isMirrorBin = /^[01]+$/.test(exp) && exp.length <= 8;
    if (isMirrorBin) {
      const bits = exp.length;
      const offset = 8 - bits;
      // dim out-of-range cells for 4-bit problems
      for (let i = 0; i < offset; i += 1) dim[i] = true;
      const typed = (elInput.value || "").replace(/[^01]/g, "").slice(0, bits);
      let typedSum = 0;
      for (let i = 0; i < typed.length; i += 1) {
        if (typed[i] === "1") {
          states[offset + i] = "on";
          typedSum += BIT_VALUES[offset + i];
        } else {
          states[offset + i] = "off";
        }
      }
      // sum reflects ONLY the player's input. With no input yet it stays
      // blank — no pre-fill, no peek at the expected answer.
      if (typed.length > 0) label = `typed sum ${typedSum}`;
    } else if (p.type === "binary" && p.directive === "CONVERT_DEC") {
      // binary → decimal: auto-highlighting the source bits would directly
      // solve the question, so the strip is a pure weight reference only.
      label = "reference only";
    }
    // else: hex / ascii / memory / 16-bit binary — neutral "bit weights"
  }

  for (let i = 0; i < 8; i += 1) {
    const cell = cells[i];
    const s = states[i];
    cell.classList.toggle("is-on", s === "on");
    cell.classList.toggle("is-off", s === "off");
    cell.classList.toggle("is-dim", dim[i]);
    // .bit-bit is the 2nd child span (after .bit-pv)
    cell.children[1].textContent = s === "on" ? "1" : s === "off" ? "0" : "·";
  }
  elBitSum.textContent = label;
}

function renderProblemCode() {
  // privacy screen: the active problem (prompt, value, hint) is fully
  // redacted while paused — only a neutral notice is shown
  if (S.status === "paused") {
    elProblemCode.innerHTML =
      '<div class="pc-hidden">' +
      '<div class="pc-hidden-mark">▮▮▮▮▮▮</div>' +
      '<div class="pc-hidden-text">problem hidden while paused</div>' +
      "</div>";
    return;
  }
  if (!S.active) {
    elProblemCode.innerHTML =
      '<div class="pc-empty">no active problem</div>' + '<div class="pc-empty">choose a program and press start</div>';
    return;
  }
  const p = S.active;
  // meta line · highlighted operation · large prompt · hint.
  // `title` attributes carry the full text since the panel clamps/truncates.
  elProblemCode.innerHTML =
    `<div class="pc-meta">problem #${p.id} · ${esc(p.type)} · diff ${p.difficulty}/5</div>` +
    `<div class="pc-op" title="${esc(p.directive)}">${esc(p.directive)}</div>` +
    `<div class="pc-prompt" title="${esc(p.prompt)}">${esc(p.prompt)}</div>` +
    `<div class="pc-hint" title="${esc(p.hint)}">${esc(p.hint)}</div>`;
}

/* Compact session state — score/high/level live in the top bar; the live
 * drop speed lives in the board HUD. This grid carries the remaining
 * stable/session state (6 cells = 3 rows), with no metric duplicated. */
function renderStateGrid() {
  const cells = [
    { key: "level", val: S.level },
    { key: "combo", val: `x${S.combo}` },
    {
      key: "overflow",
      val: `${S.locked.length} / ${ROWS - 1}`,
      danger: S.danger,
    },
    { key: "correct", val: S.correctCount },
    { key: "best combo", val: `x${S.bestCombo}` },
    { key: "mode", val: S.mode },
  ];
  elStateGrid.innerHTML = cells
    .map(
      (c) =>
        `<div class="state-cell${c.danger ? " is-danger" : ""}" data-sc="${c.key}">` +
        `<span class="sc-key">${c.key}</span>` +
        `<span class="sc-val">${esc(c.val)}</span>` +
        "</div>",
    )
    .join("");
}

/**
 * Refresh the continuously-changing drop-speed number every frame — the
 * eased speed moves between discrete renders, so polling it here keeps the
 * board HUD's DROP chip exactly in step with the card's actual fall.
 */
function syncSpeedHud() {
  elHudDrop.textContent = engine.getEffectiveDropSpeed().toFixed(2);
}

// glyph shown next to each log entry, per event kind
const LOG_MARKS = {
  correct: "+",
  wrong: "×",
  level: "↑",
  warn: "!",
  lock: "▢",
  sys: "·",
  over: "■",
};

// only the latest few events are rendered — the engine keeps the full log
// in state, but the bounded panel never shows more than this many rows
const VISIBLE_LOG_LIMIT = 6;

function renderLog() {
  // privacy screen: log lines can spell out expected answers
  // ("WRONG — expected 11100101") — hide the whole log while paused
  if (S.status === "paused") {
    elLog.innerHTML = '<li class="log-empty">; log hidden while paused</li>';
    return;
  }
  if (!S.log.length) {
    elLog.innerHTML = '<li class="log-empty">; no events yet</li>';
    return;
  }
  // rows are one-line ellipsis; `title` carries the full message
  elLog.innerHTML = S.log
    .slice(0, VISIBLE_LOG_LIMIT)
    .map(
      (e) =>
        `<li class="log-item k-${e.kind}">` +
        `<span class="log-mark">${LOG_MARKS[e.kind] || "·"}</span>` +
        `<span class="log-text" title="${esc(e.text)}">${esc(e.text)}</span>` +
        "</li>",
    )
    .join("");
}

function renderOverlay() {
  // the return-to-menu confirmation takes over the overlay whenever it is open
  const confirming = confirmMenuOpen;
  const shown = confirming || S.status !== "playing";
  elOverlay.classList.toggle("is-shown", shown);
  // game-over gets a delayed, staged entrance (see .pf-overlay.is-gameover)
  elOverlay.classList.toggle("is-gameover", !confirming && S.status === "gameover");
  if (!shown) return;
  let html = "";
  if (confirming) {
    html =
      '<p class="ov-kicker ov-kicker--alert">hold on</p>' +
      '<p class="ov-title">Return to Menu?</p>' +
      '<p class="ov-line">the current run will be lost.</p>' +
      '<div class="ov-actions">' +
      '<button class="ov-btn" type="button" data-action="cancel-menu">Cancel</button>' +
      '<button class="ov-btn ov-btn--primary" type="button" data-action="confirm-menu">' +
      "Return to Menu</button>" +
      "</div>" +
      '<p class="ov-hint"><kbd>Enter</kbd> confirm · <kbd>Esc</kbd> cancel</p>';
  } else if (S.status === "idle") {
    html =
      '<p class="ov-kicker">CyberJutsu Game</p>' +
      '<p class="ov-title">DATAFALL</p>' +
      '<p class="ov-line">Data Representation Falling Puzzle</p>' +
      `<p class="ov-line">high score <strong>${compact(S.highScore)}</strong></p>` +
      '<p class="ov-hint">pick a <kbd>program</kbd> · press ' +
      "<kbd>start</kbd> or <kbd>Enter</kbd></p>";
  } else if (S.status === "paused") {
    html =
      '<p class="ov-kicker">paused</p>' +
      '<p class="ov-title">Stand By</p>' +
      `<p class="ov-line">score <strong>${compact(S.score)}</strong> · ` +
      `level <strong>${S.level}</strong></p>` +
      '<div class="ov-actions">' +
      '<button class="ov-btn ov-btn--primary" type="button" data-action="resume">Resume</button>' +
      '<button class="ov-btn" type="button" data-action="restart">Restart</button>' +
      '<button class="ov-btn" type="button" data-action="menu">Menu</button>' +
      "</div>" +
      '<p class="ov-hint">press <kbd>Esc</kbd> to resume</p>';
  } else {
    // gameover
    const newHigh = S.score > 0 && S.score >= S.highScore;
    html =
      '<p class="ov-kicker ov-kicker--alert">memory corrupted</p>' +
      '<p class="ov-title ov-title--over">Stack Overflow</p>' +
      `<p class="ov-line">score <strong>${compact(S.score)}</strong>` +
      `${newHigh ? ' <span class="ov-tag">new best</span>' : ""}</p>` +
      `<p class="ov-line">high <strong>${compact(S.highScore)}</strong> · ` +
      `best combo <strong>x${S.bestCombo}</strong></p>` +
      `<p class="ov-line">reached level <strong>${S.level}</strong> · ` +
      `mode <strong>${esc(S.mode)}</strong></p>` +
      '<div class="ov-actions">' +
      '<button class="ov-btn ov-btn--primary" type="button" data-action="retry">' +
      "Retry</button>" +
      '<button class="ov-btn" type="button" data-action="mode">Change Mode</button>' +
      '<button class="ov-btn" type="button" data-action="menu">Menu</button>' +
      "</div>";
  }
  elOverlayBox.innerHTML = html;
}

function renderInputState() {
  // the input is live only during actual play — not during the countdown
  const playing = S.status === "playing" && !countingDown;
  const paused = S.status === "paused";
  elInput.disabled = !playing;
  btnSubmit.disabled = !playing;
  if (paused) {
    // privacy screen: stash the typed answer out of the input entirely so it
    // is not even present in the DOM while paused (the mask covers the dock)
    if (pausedAnswerValue === null) pausedAnswerValue = elInput.value;
    elInput.value = "";
  } else {
    // restore the stashed answer verbatim on resume
    if (pausedAnswerValue !== null) {
      elInput.value = pausedAnswerValue;
      pausedAnswerValue = null;
    }
    // clear the box when the game is fully stopped (idle / game over)
    if (!playing) elInput.value = "";
  }
  // an explicit pause masks the whole answer dock so the answer (and its
  // expected solution being typed) is never readable while paused.
  elApp.classList.toggle("is-paused", paused);
  elDeckHint.textContent = paused ? "Paused · press Esc to resume" : "Enter submit · Esc pause · Shift+H help";
}

// track the active problem so the input is cleared/focused on each new one
let lastActiveId = null;

function renderDynamic() {
  renderModeButtons();
  renderTransport();
  renderTopbar();
  renderQueue();
  renderBoardHud();
  renderProblemCode();
  renderStateGrid();
  renderLog();
  renderOverlay();
  renderInputState();

  // fresh problem -> clear the input box
  const activeId = S.active ? S.active.id : null;
  if (activeId !== lastActiveId) {
    lastActiveId = activeId;
    if (S.status === "playing") elInput.value = "";
  }
  // refresh the bit helper after any input-clearing above, so it reflects
  // the new problem + the (now cleared) input state in the same paint
  renderBitStrip();
  // keep the answer box focused throughout play (but not during the countdown)
  if (S.status === "playing" && !countingDown && document.activeElement !== elInput) {
    elInput.focus();
  }
}

/* ------------------------------------------------------------------ *
 * feedback animations
 * ------------------------------------------------------------------ */

/** Restart a CSS animation by removing the class, forcing reflow, re-adding. */
function flash(node, cls) {
  node.classList.remove(cls);
  void node.offsetWidth; // force reflow so the animation can replay
  node.classList.add(cls);
}
elProblemCode.addEventListener("animationend", () => elProblemCode.classList.remove("flash-correct"));

/**
 * One-shot soft red ring pulse on the active falling card. The card node
 * persists across frames, so this plays exactly once and removes itself —
 * it never restarts per-frame and never touches the board or its frame.
 */
function pulseActiveCard() {
  if (effects.reduced || !S.active) return;
  const el = cardNodes.get(String(S.active.id));
  if (!el) return;
  el.classList.remove("is-wrong");
  void el.offsetWidth; // restart cleanly if a previous pulse is still running
  el.classList.add("is-wrong");
  el.addEventListener("animationend", () => el.classList.remove("is-wrong"), {
    once: true,
  });
}

/** One-shot soft settle on the card that just locked into the stack. */
function settleLockedCard() {
  if (effects.reduced || !S.locked.length) return;
  const el = cardNodes.get(String(S.locked[S.locked.length - 1].id));
  if (!el) return;
  el.classList.add("is-locking");
  el.addEventListener("animationend", () => el.classList.remove("is-locking"), {
    once: true,
  });
}

/* ------------------------------------------------------------------ *
 * actions
 * ------------------------------------------------------------------ */

function doSubmit() {
  if (S.status !== "playing" || countingDown) return;
  // capture where the card is (for effect placement) before it is consumed
  const card = S.active;
  const cardY = card ? (card.y / ROWS) * 100 : 55;
  const scoreBefore = S.score;

  const result = engine.submit(elInput.value);
  if (result === "correct") {
    elInput.value = "";
    flash(elProblemCode, "flash-correct");
    effects.trigger("correct", {
      score: S.score - scoreBefore,
      combo: S.combo,
      cardY,
    });
  } else if (result === "wrong") {
    elInput.select(); // let the player overwrite their mistake quickly
    pendingWrongPulse = true;
    pulseActiveCard(); // soft, local pulse on the card — no board flash/shake
    effects.trigger("wrong", {
      multiplier: S.active ? S.active.speedMul : 1,
      cardY,
    });
  }
  elInput.focus();
}

/* --- countdown / game start --- */

function clearCountdown() {
  countdownTimers.forEach((id) => clearTimeout(id));
  countdownTimers = [];
}

/** Run the centred 3 · 2 · 1 · GO intro; the fall is frozen until it ends. */
function runCountdown() {
  clearCountdown();
  countingDown = true;
  const at = (ms, fn) => countdownTimers.push(setTimeout(fn, ms));
  at(0, () => effects.trigger("countdown", { text: "3" }));
  at(520, () => effects.trigger("countdown", { text: "2" }));
  at(1040, () => effects.trigger("countdown", { text: "1" }));
  at(1560, () => effects.trigger("go"));
  at(2020, () => {
    countingDown = false;
    renderDynamic(); // re-enable + focus the input now that play has begun
  });
}

/** Begin a fresh game in `mode`: start the engine, then play the intro. */
function beginGame(mode) {
  effects.sound.unlock(); // resume audio from this user-gesture call
  confirmMenuOpen = false; // a fresh run dismisses any pending menu confirm
  confirmCausedPause = false;
  pausedAnswerValue = null; // drop any answer stashed by a prior pause
  clearCardNodes(); // fresh board — ids restart, so drop any stale card nodes
  engine.start(mode);
  snapshotState(); // reset the diff baseline — no spurious effects
  runCountdown();
}

/** The context-dependent "go" action: start / resume / restart. */
function primaryAction() {
  if (S.status === "idle" || S.status === "gameover") beginGame(S.mode);
  else if (S.status === "paused") engine.resume();
}

/* --- semantic actions — shared by on-screen controls and the keyboard --- */

/** Enter — submit while playing, otherwise start / resume / restart. */
function submitAnswer() {
  if (S.status === "playing") doSubmit();
  else primaryAction();
}

function restartGame() {
  beginGame(S.mode);
}

/** Pause / resume — ignored during the intro countdown. */
function togglePause() {
  if (countingDown) return;
  engine.togglePause();
}

/* --- return to the menu / title screen --- */

/**
 * Tear the current run down and show the idle / title screen. Cancels the
 * countdown, stops all effects, clears the board + answer input, and resets
 * the engine to `idle` — the high score and selected mode are preserved.
 * It never starts a countdown.
 */
function doReturnToMenu() {
  confirmMenuOpen = false;
  confirmCausedPause = false;
  clearCountdown();
  countingDown = false;
  effects.clear(); // no particle / countdown animation outlives the run
  engine.returnToMenu(); // engine -> idle, all run state cleared
  pausedAnswerValue = null;
  clearCardNodes(); // empty the board
  elInput.value = "";
  snapshotState(); // reset the change-detection baseline — no spurious effects
}

/**
 * The MENU action — shared by the top-bar button, the overlay buttons and
 * `Shift`+`M`. From idle / game over / mid-countdown there is nothing to
 * lose, so it returns home at once; from an active run it pauses the game
 * and shows a confirmation first.
 */
function requestMenu() {
  if (isHelpOpen() || confirmMenuOpen) return;
  if (S.status === "idle" || S.status === "gameover" || countingDown) {
    doReturnToMenu();
    return;
  }
  // an active run (playing or paused) — freeze it, then ask to confirm
  confirmCausedPause = S.status === "playing";
  if (confirmCausedPause) engine.pause();
  confirmMenuOpen = true;
  renderOverlay(); // show the confirm dialog immediately
}

/** Dismiss the return-to-menu confirm; resume the run if the confirm paused it. */
function cancelMenuReturn() {
  if (!confirmMenuOpen) return;
  confirmMenuOpen = false;
  if (confirmCausedPause && S.status === "paused") engine.resume();
  confirmCausedPause = false;
  renderOverlay();
}

/** True while the return-to-menu confirmation overlay is open. */
function isMenuConfirmOpen() {
  return confirmMenuOpen;
}

const MODE_ORDER = ["binary", "hex", "ascii", "memory", "mixed"];

/** Step to the next mode — used by the game-over "Change Mode" button. */
function cycleMode() {
  const i = MODE_ORDER.indexOf(S.mode);
  switchMode(MODE_ORDER[(i + 1) % MODE_ORDER.length]);
}

/* --- change-driven effects --- */

/** Replay the one-shot "pop" animation on a freshly-rendered stat tile. */
function pop(el) {
  if (!el) return;
  el.classList.add("fx-pop");
  el.addEventListener("animationend", () => el.classList.remove("fx-pop"), {
    once: true,
  });
}

/**
 * Fire effects + stat pops for whatever changed since the previous render.
 * Runs right after renderDynamic() so the tiles it pops already exist.
 */
function applyChangeEffects() {
  if (S.level > prev.level) {
    effects.trigger("levelup", { level: S.level });
    pop(elStateGrid.querySelector('[data-sc="level"]'));
  }
  if (S.locked.length > prev.locked && S.status !== "gameover") {
    effects.trigger("lock");
    pop(elStateGrid.querySelector('[data-sc="overflow"]'));
    settleLockedCard(); // soft vertical settle on the just-locked card
  }
  if (S.danger && !prev.danger) effects.trigger("danger");
  if (S.status === "gameover" && prev.status !== "gameover") {
    effects.trigger("gameover");
  }
  if (S.score > prev.score) pop(elTopbarStats.querySelector('[data-stat="score"]'));
  if (S.combo > prev.combo) pop(elStateGrid.querySelector('[data-sc="combo"]'));
  // a wrong answer pulses the contextual penalty chip (shown only when missed)
  if (pendingWrongPulse) {
    pop(elHudPenalty);
    pendingWrongPulse = false;
  }
  snapshotState();
}

/** Select a program mode (a no-op while playing/paused, like the tabs). */
function switchMode(mode) {
  engine.setMode(mode);
  saveSettings({ mode: S.mode });
}

function focusAnswerInput() {
  elInput.focus();
}

function clearAnswerInput() {
  pausedAnswerValue = null; // also drop a stashed answer if paused
  elInput.value = "";
  renderBitStrip(); // programmatic clear doesn't fire 'input' — refresh manually
  elInput.focus();
}

/* --- shortcut help modal --- */

// true when opening the help modal auto-paused the game (so closing resumes)
let helpAutoPaused = false;

function isHelpOpen() {
  return elShortcutOverlay.classList.contains("is-open");
}

function openShortcutHelp() {
  if (isHelpOpen()) return;
  elShortcutOverlay.classList.add("is-open");
  // a falling puzzle should not keep running behind a modal
  if (S.status === "playing") {
    engine.pause();
    helpAutoPaused = true;
  }
  shortcutClose.focus();
}

function closeShortcutHelp() {
  if (!isHelpOpen()) return;
  elShortcutOverlay.classList.remove("is-open");
  if (helpAutoPaused && S.status === "paused") engine.resume();
  helpAutoPaused = false;
  if (S.status === "playing") elInput.focus();
}

/* ------------------------------------------------------------------ *
 * event wiring
 * ------------------------------------------------------------------ */

modeButtons.forEach((btn) => {
  btn.addEventListener("click", () => switchMode(btn.dataset.mode));
});

btnStart.addEventListener("click", () => beginGame(S.mode));
btnRestart.addEventListener("click", restartGame);
btnMenu.addEventListener("click", requestMenu);
btnSubmit.addEventListener("click", doSubmit);

// live update the bit-strip on every keystroke (mirror mode reflects what
// the player has typed so far — instant feedback as bits are entered)
elInput.addEventListener("input", renderBitStrip);

// the game overlay — delegated action buttons (idle / paused / gameover /
// confirm), else a bare backdrop click acts as start / resume
elOverlay.addEventListener("click", (event) => {
  const btn = event.target.closest("[data-action]");
  if (btn) {
    const action = btn.dataset.action;
    if (action === "retry") beginGame(S.mode);
    else if (action === "mode") cycleMode();
    else if (action === "resume") engine.resume();
    else if (action === "restart") restartGame();
    else if (action === "menu") requestMenu();
    else if (action === "confirm-menu") doReturnToMenu();
    else if (action === "cancel-menu") cancelMenuReturn();
    return;
  }
  // the confirm dialog must be answered explicitly — no bare-click shortcut
  if (confirmMenuOpen) return;
  primaryAction();
});

// sound on/off toggle
btnSound.addEventListener("click", () => {
  const muted = effects.sound.toggleMute();
  btnSound.textContent = muted ? "Sound: Off" : "Sound: On";
  btnSound.setAttribute("aria-pressed", String(!muted));
});

// shortcut help modal — open from the dock button, close via × or backdrop
btnShortcuts.addEventListener("click", openShortcutHelp);
shortcutClose.addEventListener("click", closeShortcutHelp);
elShortcutOverlay.addEventListener("click", (event) => {
  if (event.target === elShortcutOverlay) closeShortcutHelp();
});

// every keyboard shortcut is handled in one place — see game/keyboard.js
installKeyboard({
  submitAnswer,
  togglePause,
  restartGame,
  focusAnswerInput,
  clearAnswerInput,
  switchMode,
  openShortcutHelp,
  closeShortcutHelp,
  isHelpOpen,
  requestMenu,
  confirmMenuReturn: doReturnToMenu,
  cancelMenuReturn,
  isMenuConfirmOpen,
});

/* ------------------------------------------------------------------ *
 * boot + main loop
 * ------------------------------------------------------------------ */

// fullscreen wallpaper background (local assets — see game/wallpaper.js).
// `datafallNextWallpaper()` in the console cycles to the next image.
const wallpaper = initWallpaper($("wallpaper"));
window.datafallNextWallpaper = () => wallpaper.next();

// dev helper — `datafallStress()` injects extreme content to eyeball the
// overflow handling (a very long log line should truncate, not break layout).
window.datafallStress = () => {
  const long = "expected 1111111111111111111111111111111111111111111111";
  S.log.unshift({ kind: "wrong", text: `WRONG — ${long}`, t: Date.now() });
  S.revision += 1;
};

// restore the last-used mode
const settings = loadSettings();
if (settings.mode) engine.setMode(settings.mode);

let lastTime = performance.now();
let lastRevision = -1;

// catch-up timing — the game does NOT auto-pause when the tab is hidden.
// background tabs throttle requestAnimationFrame, so on return we apply the
// real elapsed time in small fixed sub-steps instead of freezing.
const MAX_STEP = 1 / 30; // largest physics step — keeps the speed lerp stable
const MAX_CATCHUP = 8; // cap applied catch-up so a long absence is bounded
const AWAY_THRESHOLD = 1.5; // a gap this large means the tab was backgrounded

/**
 * Advance the simulation by `rawDt` real seconds, sub-stepped. After a
 * backgrounded tab this replays the missed time so the card keeps falling
 * (and locks / ends the game) as if the player had stayed.
 */
function updateWithCatchup(rawDt) {
  let remaining = Math.min(rawDt, MAX_CATCHUP);
  // surface a noticeable absence in the log (not on every frame)
  if (rawDt > AWAY_THRESHOLD && S.status === "playing") {
    engine.logEvent("sys", `AWAY ${rawDt.toFixed(1)}s — simulation caught up`);
  }
  while (remaining > 0 && S.status === "playing") {
    const dt = Math.min(MAX_STEP, remaining);
    engine.tick(dt);
    remaining -= dt;
  }
}

function loop(now) {
  const rawDt = (now - lastTime) / 1000;
  lastTime = now;

  // gameplay is frozen only during the intro countdown — never on tab blur
  if (!countingDown) updateWithCatchup(rawDt);
  effects.update(Math.min(rawDt, MAX_STEP)); // effects don't need catch-up
  renderBoard();
  syncSpeedHud(); // keep the board HUD's DROP chip in step with the eased speed

  if (S.revision !== lastRevision) {
    lastRevision = S.revision;
    renderDynamic();
    applyChangeEffects();
  }
  requestAnimationFrame(loop);
}

requestAnimationFrame(loop);
