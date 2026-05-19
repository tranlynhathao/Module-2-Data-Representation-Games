// engine.js
// The headless game engine. It owns all game state and exposes a small set of
// methods; it never touches the DOM. The UI layer (main.js) drives it by
// calling `tick(dt)` each frame and reads `engine.state` to render.

import { generateProblem, checkAnswer, resetProblemIds } from "./problems.js";
import { loadHighScore, saveHighScore } from "./storage.js";

/* ------------------------------------------------------------------ *
 * tuning constants
 * ------------------------------------------------------------------ */

/** Total rows in the playfield. */
export const ROWS = 14;

/** Locked rows at which the game ends (no room left for an active problem). */
const MAX_LOCKED = ROWS - 1;

/** Locked rows at which the board enters its "danger" state. */
const DANGER_LOCKED = ROWS - 5;

/** How many upcoming problems to keep visible in the queue. */
const QUEUE_SIZE = 4;

/** Correct answers needed to advance one level. */
const LEVEL_EVERY = 8;

/** Fall speed (rows/second) at level 1, the per-level increase, and a cap. */
const BASE_DROP = 0.65;
const DROP_PER_LEVEL = 0.15;
const DROP_MAX = 3.6; // keeps the game playable for an exceptional run

/** Base fall speed for a given level, clamped to DROP_MAX. */
function dropSpeedForLevel(level) {
  return Math.min(DROP_MAX, BASE_DROP + (level - 1) * DROP_PER_LEVEL);
}

/* Wrong-answer penalty. Each miss on the active problem steps its fall-speed
 * multiplier up this table (indexed by wrongAttempts, clamped to the last
 * entry). A wrong answer ramps the *continuous* fall speed only — it never
 * moves the card's position. The effective speed eases toward the target
 * (see `tick`), so a mistake accelerates the card hard but smoothly. */
const WRONG_SPEED_MULTIPLIERS = [1, 1.75, 2.5, 3.35, 4.25, 5.0];

/** How fast the eased current speed converges on the target (per second). */
const SPEED_RAMP_RATE = 10;

/** Speed multiplier for a given number of wrong attempts. */
function wrongSpeedMultiplier(wrongAttempts) {
  const i = Math.min(wrongAttempts, WRONG_SPEED_MULTIPLIERS.length - 1);
  return WRONG_SPEED_MULTIPLIERS[i];
}

/** Wrong attempts on one problem before its expected answer is logged. */
const REVEAL_AFTER = 3;

/** A correct streak that is a multiple of this clears one locked row. */
const RELIEF_EVERY = 3;

/** Maximum log entries retained. */
const MAX_LOG = 10;

/** Score lost on a wrong answer. */
const WRONG_PENALTY = 25;

/**
 * Create a fresh engine instance.
 * @returns engine with `{ state, start, restart, returnToMenu, pause, resume,
 *   togglePause, setMode, submit, tick, getEffectiveDropSpeed, logEvent }`
 */
export function createEngine() {
  /** @type {import('./types.js').LogEntry[]} */
  const initialLog = [];

  const state = {
    /** @type {import('./types.js').GameStatus} */
    status: "idle",
    /** @type {import('./types.js').Mode} */
    mode: "binary",
    score: 0,
    level: 1,
    combo: 0,
    bestCombo: 0,
    correctCount: 0,
    highScore: loadHighScore(),
    dropSpeed: BASE_DROP, // base (level) speed; effective = getEffectiveDropSpeed()
    /** @type {import('./types.js').Problem|null} */
    active: null,
    /** @type {import('./types.js').Problem[]} */
    queue: [],
    /** @type {import('./types.js').Problem[]} locked stack, index 0 = bottom */
    locked: [],
    log: initialLog,
    danger: false,
    // `revision` bumps on every discrete event so the UI knows when to
    // re-render panels (the falling card is rendered every frame regardless).
    revision: 0,
  };

  /* ---------------------------------------------------------------- *
   * internal helpers
   * ---------------------------------------------------------------- */

  function bump() {
    state.revision += 1;
  }

  function log(kind, text) {
    state.log.unshift({ kind, text, t: Date.now() });
    if (state.log.length > MAX_LOG) state.log.pop();
  }

  /** Human-friendly form of a problem's expected answer (for the log). */
  function displayExpected(p) {
    return p.type === "ascii" ? `'${p.expectedAnswer}'` : p.expectedAnswer;
  }

  function updateDanger() {
    state.danger = state.locked.length >= DANGER_LOCKED;
  }

  /**
   * The actual fall speed (rows/second) in effect right now — the eased
   * "current speed" of the active problem. Single source of truth: the tick
   * loop moves the card by exactly this and the HUD displays it, so they can
   * never disagree. The target it eases toward is `dropSpeed * speedMul`.
   */
  function getEffectiveDropSpeed() {
    if (!state.active) return state.dropSpeed;
    return state.active.currentSpeed != null ? state.active.currentSpeed : state.dropSpeed;
  }

  /** Move the next queued problem into play and top the queue back up. */
  function spawn() {
    state.active = state.queue.shift();
    if (state.active) {
      state.active.y = 0;
      // a fresh problem falls at the level base speed — no ramp-up from zero
      state.active.currentSpeed = state.dropSpeed;
    }
    state.queue.push(generateProblem(state.mode, state.level));
  }

  function refreshHighScore() {
    if (state.score > state.highScore) {
      state.highScore = state.score;
      saveHighScore(state.highScore);
    }
  }

  function gameOver() {
    state.status = "gameover";
    state.active = null;
    refreshHighScore();
    log("over", `GAME OVER — score ${state.score}`);
  }

  /** The active problem reached the floor: push it onto the locked stack. */
  function lockActive() {
    const p = state.active;
    log("lock", `LOCKED #${p.id} — expected ${displayExpected(p)}`);
    state.locked.push(p);
    state.combo = 0; // a missed problem breaks the combo
    state.active = null;
    updateDanger();

    if (state.locked.length >= MAX_LOCKED) {
      gameOver();
    } else {
      if (state.locked.length >= DANGER_LOCKED) log("warn", "OVERFLOW WARNING");
      spawn();
    }
    bump();
  }

  /**
   * If the active problem has fallen to the lock zone, snap it to the floor
   * and lock it into the stack. Called by the tick loop every frame — a card
   * only ever locks by falling there naturally, never from a wrong answer.
   */
  function settleActive() {
    if (!state.active) return;
    const lockRow = ROWS - 1 - state.locked.length;
    if (state.active.y >= lockRow) {
      state.active.y = lockRow;
      lockActive();
    }
  }

  function onCorrect(p) {
    state.combo += 1;
    state.bestCombo = Math.max(state.bestCombo, state.combo);
    state.correctCount += 1;

    // reward scales with difficulty and the current combo streak
    const comboMul = 1 + 0.2 * (state.combo - 1);
    const points = Math.round((60 + 40 * p.difficulty) * comboMul);
    state.score += points;
    log("correct", `CORRECT +${points}${state.combo > 1 ? `  x${state.combo}` : ""}`);

    // level up every LEVEL_EVERY correct answers — faster drop, harder pool
    const newLevel = 1 + Math.floor(state.correctCount / LEVEL_EVERY);
    if (newLevel > state.level) {
      state.level = newLevel;
      state.dropSpeed = dropSpeedForLevel(state.level);
      log("level", `LEVEL UP — ${state.level}`);
    }

    // a sustained combo relieves pressure by clearing one locked row
    if (state.locked.length > 0 && state.combo % RELIEF_EVERY === 0) {
      state.locked.pop();
      log("sys", "STACK CLEARED -1");
    }

    updateDanger();
    refreshHighScore();
    spawn();
  }

  function onWrong(p) {
    state.combo = 0;
    state.score = Math.max(0, state.score - WRONG_PENALTY);
    p.wrongAttempts += 1;

    // step this problem's speed multiplier up the penalty table. only the
    // multiplier changes here — `p.y` is never touched (no shove/teleport)
    // and `currentSpeed` eases toward the new target inside `tick`.
    p.speedMul = wrongSpeedMultiplier(p.wrongAttempts);

    const mul = `x${p.speedMul.toFixed(2)}`;
    if (p.wrongAttempts >= REVEAL_AFTER) {
      // once the player has clearly struggled, surface the expected answer
      log("wrong", `WRONG — expected ${displayExpected(p)} · speed ${mul}`);
    } else {
      log("wrong", `WRONG — speed ${mul}`);
    }
  }

  /* ---------------------------------------------------------------- *
   * public API
   * ---------------------------------------------------------------- */

  /** Begin a fresh game in `mode` (defaults to the current mode). */
  function start(mode) {
    resetProblemIds();
    state.mode = mode || state.mode;
    state.status = "playing";
    state.score = 0;
    state.level = 1;
    state.combo = 0;
    state.bestCombo = 0;
    state.correctCount = 0;
    state.dropSpeed = BASE_DROP;
    state.locked = [];
    state.log = [];
    state.danger = false;
    state.active = null;
    state.queue = [];
    for (let i = 0; i < QUEUE_SIZE; i += 1) {
      state.queue.push(generateProblem(state.mode, state.level));
    }
    spawn();
    log("sys", `MODE ${state.mode.toUpperCase()}`);
    log("sys", "GAME START");
    bump();
  }

  function restart() {
    start(state.mode);
  }

  /**
   * Abandon the current run and return to the idle / title screen. All run
   * state (score, board, queue, combo, speed, log) is cleared; persistent
   * data — the high score and the selected mode — is kept. The UI is
   * responsible for cancelling its own countdown / effects.
   */
  function returnToMenu() {
    state.status = "idle";
    state.score = 0;
    state.level = 1;
    state.combo = 0;
    state.bestCombo = 0;
    state.correctCount = 0;
    state.dropSpeed = BASE_DROP;
    state.active = null;
    state.queue = [];
    state.locked = [];
    state.log = [];
    state.danger = false;
    bump();
  }

  function pause() {
    if (state.status !== "playing") return;
    state.status = "paused";
    log("sys", "PAUSED");
    bump();
  }

  function resume() {
    if (state.status !== "paused") return;
    state.status = "playing";
    log("sys", "RESUMED");
    bump();
  }

  function togglePause() {
    if (state.status === "playing") pause();
    else if (state.status === "paused") resume();
  }

  /**
   * Select a mode. Only allowed while not actively playing — the UI applies
   * it on the next start/restart.
   */
  function setMode(mode) {
    if (state.status === "playing" || state.status === "paused") return;
    state.mode = mode;
    bump();
  }

  /**
   * Submit a typed answer against the active problem.
   * @returns {'correct'|'wrong'|null} result, or null if not actionable
   *          (so the UI can flash / shake accordingly).
   */
  function submit(input) {
    if (state.status !== "playing" || !state.active) return null;
    const p = state.active;
    const result = checkAnswer(p, input) ? "correct" : "wrong";
    if (result === "correct") onCorrect(p);
    else onWrong(p);
    bump();
    return result;
  }

  /**
   * Advance the simulation by `dt` seconds. Only the falling motion lives
   * here; everything else is event-driven.
   */
  function tick(dt) {
    if (state.status !== "playing" || !state.active) return;
    const p = state.active;
    // ease the current speed toward the target (base × wrong-penalty); an
    // exponential approach makes a mistake accelerate the card hard but
    // smoothly — no instant snap, no position jump.
    const target = state.dropSpeed * p.speedMul;
    p.currentSpeed += (target - p.currentSpeed) * (1 - Math.exp(-dt * SPEED_RAMP_RATE));
    // the card falls by exactly the speed the HUD shows — y stays fractional
    p.y += p.currentSpeed * dt;
    settleActive();
  }

  /** Append a one-off entry to the event log (used by the UI for e.g. AWAY). */
  function logEvent(kind, text) {
    log(kind, text);
    bump();
  }

  return {
    state,
    start,
    restart,
    returnToMenu,
    pause,
    resume,
    togglePause,
    setMode,
    submit,
    tick,
    getEffectiveDropSpeed,
    logEvent,
  };
}
