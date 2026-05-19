// types.js
// Shared JSDoc typedefs. This file emits no runtime code — it exists so the
// problem/engine modules have a single, documented description of the data
// shapes they pass around.

/**
 * @typedef {'binary'|'hex'|'ascii'|'memory'} Topic
 *   The learning topic a problem belongs to (drives the HUD tag/colour).
 */

/**
 * @typedef {'binary'|'hex'|'ascii'|'memory'|'mixed'} Mode
 *   A selectable program/mode. `mixed` draws from every generator.
 */

/**
 * @typedef {'idle'|'playing'|'paused'|'gameover'} GameStatus
 */

/**
 * A single falling problem.
 * @typedef {Object} Problem
 * @property {number}   id              monotonically increasing id
 * @property {Topic}    type            learning topic
 * @property {string}   directive       code-like opcode, e.g. "ASCII_DECODE"
 * @property {string}   topic           short HUD tag, e.g. "BIN"
 * @property {string}   prompt          human-readable question
 * @property {string}   expectedAnswer  canonical answer for display
 * @property {string[]} acceptedAnswers normalised answers treated as correct
 * @property {boolean}  [caseSensitive] true for ASCII (so 'A' !== 'a')
 * @property {number}   difficulty      1..5, scales the score reward
 * @property {string}   hint            one-line description of expected input
 * @property {string}   nextPreview     queue-safe label — conversion direction
 *                                      only, never the value or answer
 * @property {number}   y               row position (0 = top), float
 * @property {number}   speedMul        per-problem speed multiplier
 * @property {number}   [currentSpeed]  eased fall speed (rows/s), set on spawn
 * @property {number}   wrongAttempts   wrong submissions against this problem
 */

/**
 * A single log/event entry.
 * @typedef {Object} LogEntry
 * @property {string} kind  one of correct|wrong|level|warn|lock|sys|over
 * @property {string} text  display text
 * @property {number} t     timestamp (ms)
 */

export {}; // keep this a module
