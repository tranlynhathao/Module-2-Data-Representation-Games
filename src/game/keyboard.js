// keyboard.js
// Central keyboard-shortcut handler for Datafall. All keydown logic lives
// here rather than scattered across the UI. The caller passes an `actions`
// object of semantic callbacks; `installKeyboard` wires a single global
// listener and returns a teardown function.
//
// Design rule — the answer input is the primary interaction, so there are
// NO bare single-letter shortcuts. Every shortcut needs Enter, Escape, "?",
// or a modifier (Shift or Ctrl/Cmd). A normal keystroke therefore never
// matches a shortcut and `preventDefault()` is only called on a real match,
// so ordinary answer typing is never disturbed.

/** Physical digit keys -> mode. `event.code` is layout-independent — with
 *  Shift held `event.key` would be "!", "@", … so the code is what we test. */
const MODE_BY_CODE = {
  Digit1: "binary",
  Digit2: "hex",
  Digit3: "ascii",
  Digit4: "memory",
  Digit5: "mixed",
};

/** True when the event originated from a text input / textarea. */
function isTypingTarget(event) {
  const t = event.target;
  return t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement;
}

/**
 * Install the global keyboard-shortcut handler.
 *
 * @param {{
 *   submitAnswer: () => void,
 *   togglePause: () => void,
 *   restartGame: () => void,
 *   focusAnswerInput: () => void,
 *   clearAnswerInput: () => void,
 *   switchMode: (mode: string) => void,
 *   openShortcutHelp: () => void,
 *   closeShortcutHelp: () => void,
 *   isHelpOpen: () => boolean,
 *   requestMenu: () => void,
 *   confirmMenuReturn: () => void,
 *   cancelMenuReturn: () => void,
 *   isMenuConfirmOpen: () => boolean,
 * }} actions
 * @returns {() => void} teardown — removes the listener
 */
export function installKeyboard(actions) {
  const isMac = /mac|iphone|ipad/i.test(navigator.platform || navigator.userAgent || "");

  function onKeyDown(event) {
    // ignore key auto-repeat and in-progress IME composition
    if (event.repeat || event.isComposing) return;

    const key = event.key;
    const mod = isMac ? event.metaKey : event.ctrlKey;

    // --- while the help modal is open it traps the keyboard: only Escape
    //     (close) is honoured; every other shortcut is swallowed ---
    if (actions.isHelpOpen()) {
      if (key === "Escape") {
        event.preventDefault();
        actions.closeShortcutHelp();
      }
      return;
    }

    // --- while the return-to-menu confirm is open it traps the keyboard:
    //     Enter confirms, Escape cancels; everything else is swallowed ---
    if (actions.isMenuConfirmOpen()) {
      if (key === "Enter") {
        event.preventDefault();
        actions.confirmMenuReturn();
      } else if (key === "Escape") {
        event.preventDefault();
        actions.cancelMenuReturn();
      }
      return;
    }

    // never override the browser's refresh — Ctrl/Cmd+R (and Ctrl+Shift+R)
    if (mod && key.toLowerCase() === "r") return;

    // Enter — submit the current answer
    if (key === "Enter" && !event.shiftKey && !event.altKey && !mod) {
      event.preventDefault();
      actions.submitAnswer();
      return;
    }

    // Escape — pause / resume
    if (key === "Escape") {
      event.preventDefault();
      actions.togglePause();
      return;
    }

    // Ctrl/Cmd + K — focus the answer input
    if (mod && !event.shiftKey && !event.altKey && key.toLowerCase() === "k") {
      event.preventDefault();
      actions.focusAnswerInput();
      return;
    }

    // Ctrl/Cmd + Backspace — clear the answer input
    if (mod && !event.shiftKey && !event.altKey && key === "Backspace") {
      event.preventDefault();
      actions.clearAnswerInput();
      return;
    }

    // Shift-only combos (no Ctrl/Cmd/Alt — leaves Ctrl+Shift+… free)
    if (event.shiftKey && !mod && !event.altKey) {
      const letter = key.toLowerCase();
      if (letter === "r") {
        event.preventDefault();
        actions.restartGame();
        return;
      }
      if (letter === "p") {
        event.preventDefault();
        actions.togglePause();
        return;
      }
      if (letter === "h") {
        event.preventDefault();
        actions.openShortcutHelp();
        return;
      }
      if (letter === "m") {
        event.preventDefault();
        actions.requestMenu();
        return;
      }
      const mode = MODE_BY_CODE[event.code];
      if (mode) {
        event.preventDefault();
        actions.switchMode(mode);
        return;
      }
    }

    // "?" — open help, but only when not typing into the answer field
    // (an ASCII answer can legitimately be "?", so typing must win there)
    if (key === "?" && !mod && !isTypingTarget(event)) {
      event.preventDefault();
      actions.openShortcutHelp();
    }
  }

  window.addEventListener("keydown", onKeyDown);
  return () => window.removeEventListener("keydown", onKeyDown);
}
