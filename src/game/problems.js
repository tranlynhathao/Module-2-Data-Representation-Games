// problems.js
// Problem generators + the answer checker. A "problem" is a plain serialisable
// object; generators only fill the descriptive fields and `generateProblem`
// stamps on the runtime fields (id / y / speedMul / wrongAttempts).

import { decToBin, decToHex, hexToBin, asciiFromDec, littleEndian, DATA_TYPES } from "./converters.js";

/* ------------------------------------------------------------------ *
 * small random / utility helpers
 * ------------------------------------------------------------------ */

let problemSeq = 0;

/** Reset the id counter — called by the engine on every fresh game. */
export function resetProblemIds() {
  problemSeq = 0;
}

function nextId() {
  problemSeq += 1;
  return problemSeq;
}

/** Inclusive integer in [min, max]. */
function rand(min, max) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

function pick(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}

function uniq(arr) {
  return [...new Set(arr)];
}

/** Binary answers: accept both the padded form and a leading-zero-stripped form. */
function acceptBinary(bin) {
  const stripped = bin.replace(/^0+(?=.)/, "");
  return uniq([bin, stripped]);
}

/** Hex answers: accept padded/stripped, with and without an "0x" prefix. */
function acceptHex(hex) {
  const lower = hex.toLowerCase();
  const stripped = lower.replace(/^0+(?=.)/, "");
  return uniq([lower, stripped, `0x${lower}`, `0x${stripped}`]);
}

/* ------------------------------------------------------------------ *
 * generators — each returns a partial problem (no runtime fields)
 * ------------------------------------------------------------------ */

// decimal -> binary. Width widens to 16-bit from level 4 onward.
function genDecToBin(level) {
  const bits = level >= 4 ? pick([8, 8, 16]) : pick([4, 8]);
  const max = bits === 4 ? 15 : bits === 8 ? 255 : 65535;
  const n = rand(1, max);
  const bin = decToBin(n, bits);
  return {
    type: "binary",
    directive: "CONVERT_BIN",
    topic: "BIN",
    prompt: `convert ${n} to ${bits}-bit binary`,
    expectedAnswer: bin,
    acceptedAnswers: acceptBinary(bin),
    difficulty: bits === 4 ? 1 : bits === 8 ? 2 : 3,
    hint: `expects a ${bits}-digit binary string`,
    // queue-safe preview: direction only, never the actual value
    nextPreview: `DEC → ${bits}-bit BIN`,
  };
}

// binary -> decimal.
function genBinToDec(level) {
  const bits = level >= 4 ? pick([8, 8, 16]) : pick([4, 8]);
  const max = bits === 4 ? 15 : bits === 8 ? 255 : 65535;
  const n = rand(1, max);
  const bin = decToBin(n, bits);
  return {
    type: "binary",
    directive: "CONVERT_DEC",
    topic: "DEC",
    prompt: `convert ${bin} to decimal`,
    expectedAnswer: String(n),
    acceptedAnswers: [String(n)],
    difficulty: bits === 4 ? 1 : bits === 8 ? 2 : 3,
    hint: "expects a decimal number",
    nextPreview: `${bits}-bit BIN → DEC`,
  };
}

// decimal -> hex. Widens to 16-bit (4 hex digits) from level 4 onward.
function genDecToHex(level) {
  const wide = level >= 4 && Math.random() < 0.5;
  const n = wide ? rand(256, 65535) : rand(1, 255);
  const hex = decToHex(n, wide ? 4 : 2);
  return {
    type: "hex",
    directive: "CONVERT_HEX",
    topic: "HEX",
    prompt: `convert ${n} to hex`,
    expectedAnswer: hex,
    acceptedAnswers: acceptHex(hex),
    difficulty: wide ? 4 : 2,
    hint: "expects hex digits, e.g. FF or 0xFF",
    nextPreview: `DEC → ${wide ? "16-bit " : ""}HEX`,
  };
}

// hex -> binary.
function genHexToBin() {
  const n = rand(1, 255);
  const hex = decToHex(n, 2);
  const bin = hexToBin(hex, 8);
  return {
    type: "hex",
    directive: "HEX_TO_BIN",
    topic: "BIN",
    prompt: `convert 0x${hex} to 8-bit binary`,
    expectedAnswer: bin,
    acceptedAnswers: acceptBinary(bin),
    difficulty: 3,
    hint: "expects an 8-digit binary string",
    nextPreview: "HEX → 8-bit BIN",
  };
}

// ASCII decode. The encoded value is shown as decimal/hex/binary; binary form
// only appears from level 5 to keep early ASCII rounds approachable.
function genAscii(level) {
  const code = rand(33, 126); // printable, no space/control chars
  const ch = asciiFromDec(code);
  const fmt = pick(level >= 5 ? ["dec", "hex", "bin"] : ["dec", "hex"]);
  let shown;
  if (fmt === "dec") shown = String(code);
  else if (fmt === "hex") shown = `0x${decToHex(code, 2)}`;
  else shown = decToBin(code, 8);
  return {
    type: "ascii",
    directive: "ASCII_DECODE",
    topic: "ASCII",
    prompt: `decode ASCII ${shown}`,
    expectedAnswer: ch,
    acceptedAnswers: [ch],
    caseSensitive: true,
    difficulty: fmt === "bin" ? 4 : 3,
    hint: "expects a single character",
    nextPreview: `${fmt.toUpperCase()} → ASCII`,
  };
}

// Data-size questions. Asks either byte-count or bit-count; byte-count is
// limited to whole-byte types so the answer is always an integer.
function genMemory() {
  const askBytes = Math.random() < 0.5;
  if (askBytes) {
    const type = pick(["word", "dword", "qword"]);
    return {
      type: "memory",
      directive: "SIZEOF",
      topic: "SIZE",
      prompt: `how many bytes is a ${type}?`,
      expectedAnswer: String(DATA_TYPES[type].bytes),
      acceptedAnswers: [String(DATA_TYPES[type].bytes)],
      difficulty: 2,
      hint: "expects a count of bytes",
      nextPreview: "DATA TYPE → BYTES",
    };
  }
  const type = pick(["nibble", "byte", "word", "dword", "qword"]);
  return {
    type: "memory",
    directive: "SIZEOF",
    topic: "SIZE",
    prompt: `how many bits is a ${type}?`,
    expectedAnswer: String(DATA_TYPES[type].bits),
    acceptedAnswers: [String(DATA_TYPES[type].bits)],
    difficulty: 2,
    hint: "expects a count of bits",
    nextPreview: "DATA TYPE → BITS",
  };
}

// Little-endian byte ordering (advanced).
function genLittleEndian() {
  const byteCount = pick([2, 4]);
  let hex = "";
  for (let i = 0; i < byteCount; i += 1) hex += decToHex(rand(0, 255), 2);
  const le = littleEndian(hex, byteCount);
  return {
    type: "memory",
    directive: "LITTLE_ENDIAN",
    topic: "ENDIAN",
    prompt: `little endian of 0x${hex}`,
    expectedAnswer: le,
    // accept the spaced form and the run-together form, case-insensitively
    acceptedAnswers: uniq([le.toLowerCase(), le.replace(/ /g, "").toLowerCase()]),
    difficulty: 5,
    hint: "expects bytes low-to-high, e.g. 78 56 34 12",
    nextPreview: `HEX ${byteCount === 2 ? "WORD" : "DWORD"} → LE ORDER`,
  };
}

/* ------------------------------------------------------------------ *
 * mode -> generator selection
 * ------------------------------------------------------------------ */

const GENERATORS = {
  binary: [genDecToBin, genBinToDec],
  hex: [genDecToHex, genHexToBin],
  ascii: [genAscii],
  memory: [genMemory],
};

/**
 * Build the next problem for a given mode/level.
 * In `mixed` the topic pool widens with the level so new concepts are
 * introduced gradually (binary -> hex -> ascii -> memory -> little-endian).
 * @param {import('./types.js').Mode} mode
 * @param {number} level
 * @returns {import('./types.js').Problem}
 */
export function generateProblem(mode, level) {
  let gen;
  if (mode === "mixed") {
    const pool = [genDecToBin, genBinToDec];
    if (level >= 2) pool.push(genDecToHex, genHexToBin);
    if (level >= 3) pool.push(genAscii);
    if (level >= 4) pool.push(genMemory);
    if (level >= 5) pool.push(genLittleEndian);
    gen = pick(pool);
  } else if (mode === "memory") {
    // memory mode unlocks little-endian (the other byte-ordering concept)
    const pool = [genMemory];
    if (level >= 3) pool.push(genLittleEndian);
    gen = pick(pool);
  } else {
    gen = pick(GENERATORS[mode] || GENERATORS.binary);
  }

  return {
    id: nextId(),
    y: 0,
    speedMul: 1,
    wrongAttempts: 0,
    ...gen(level),
  };
}

/**
 * Check a typed answer against a problem.
 * ASCII problems compare exactly (case matters); every other topic is
 * normalised to lower-case and tolerant of whitespace.
 * @param {import('./types.js').Problem} problem
 * @param {string} input
 * @returns {boolean}
 */
export function checkAnswer(problem, input) {
  const raw = String(input).trim();
  if (raw === "") return false;

  if (problem.caseSensitive) {
    return problem.acceptedAnswers.some((a) => a === raw);
  }

  const norm = raw.toLowerCase().replace(/\s+/g, " ");
  const noSpace = norm.replace(/ /g, "");
  return problem.acceptedAnswers.some((a) => {
    const an = a.toLowerCase().replace(/\s+/g, " ");
    return an === norm || an.replace(/ /g, "") === noSpace;
  });
}
