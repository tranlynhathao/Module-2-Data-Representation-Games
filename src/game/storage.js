// storage.js
// Thin localStorage wrapper for the persistent high score and settings.
// Every access is guarded: localStorage can throw (private mode, disabled
// storage, or simply running outside a browser), and the game must still run.

const HS_KEY = "datafall.highScore";
const SETTINGS_KEY = "datafall.settings";

/** @returns {number} the stored high score, or 0 if none/unavailable. */
export function loadHighScore() {
  try {
    return Number(localStorage.getItem(HS_KEY)) || 0;
  } catch {
    return 0;
  }
}

/** Persist the high score (no-op if storage is unavailable). */
export function saveHighScore(score) {
  try {
    localStorage.setItem(HS_KEY, String(Math.trunc(score)));
  } catch {
    /* storage unavailable — ignore */
  }
}

/** @returns {{mode?: string}} the stored settings object, or {}. */
export function loadSettings() {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

/** Persist the settings object (no-op if storage is unavailable). */
export function saveSettings(settings) {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    /* storage unavailable — ignore */
  }
}
