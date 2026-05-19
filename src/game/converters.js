// converters.js
// Pure data-representation helpers. No DOM, no game state — just maths on
// numbers and strings so the functions stay trivially testable.

/**
 * Decimal -> zero-padded binary string.
 * @param {number} n     value to convert
 * @param {number} bits  width of the result (default 8)
 */
export function decToBin(n, bits = 8) {
  return Math.trunc(n).toString(2).padStart(bits, "0");
}

/**
 * Binary string -> decimal number.
 * @param {string} binaryString
 */
export function binToDec(binaryString) {
  return parseInt(String(binaryString).trim(), 2);
}

/**
 * Decimal -> uppercase, zero-padded hex string (no "0x" prefix).
 * @param {number} n      value to convert
 * @param {number} width  minimum number of hex digits (default 2)
 */
export function decToHex(n, width = 2) {
  return Math.trunc(n).toString(16).toUpperCase().padStart(width, "0");
}

/**
 * Hex string -> zero-padded binary string. Tolerates a leading "0x".
 * @param {string} hex
 * @param {number} bits  width of the result (default 8)
 */
export function hexToBin(hex, bits = 8) {
  const clean = String(hex).trim().replace(/^0x/i, "");
  return parseInt(clean, 16).toString(2).padStart(bits, "0");
}

/** ASCII code point -> character. */
export function asciiFromDec(n) {
  return String.fromCharCode(Math.trunc(n));
}

/** Hex byte -> ASCII character. Tolerates a leading "0x". */
export function asciiFromHex(hex) {
  return String.fromCharCode(parseInt(String(hex).replace(/^0x/i, ""), 16));
}

/**
 * Canonical data-size table. `bits` is the authoritative figure; `bytes` is
 * derived (and fractional for sub-byte units, which is intentional).
 */
export const DATA_TYPES = {
  bit: { bits: 1, bytes: 1 / 8 },
  nibble: { bits: 4, bytes: 1 / 2 },
  byte: { bits: 8, bytes: 1 },
  word: { bits: 16, bytes: 2 },
  dword: { bits: 32, bytes: 4 },
  qword: { bits: 64, bytes: 8 },
};

/** Number of bytes occupied by a named data type. */
export function bytesForDataType(type) {
  const entry = DATA_TYPES[String(type).toLowerCase()];
  return entry ? entry.bytes : NaN;
}

/** Number of bits occupied by a named data type. */
export function bitsForDataType(type) {
  const entry = DATA_TYPES[String(type).toLowerCase()];
  return entry ? entry.bits : NaN;
}

/**
 * Re-order a hex value into little-endian byte order.
 * littleEndian('0x12345678', 4) -> '78 56 34 12'
 * @param {string} hexValue   hex digits, optional "0x" prefix
 * @param {number} byteCount  number of bytes the value should occupy
 */
export function littleEndian(hexValue, byteCount) {
  const clean = String(hexValue).trim().replace(/^0x/i, "").toUpperCase();
  const padded = clean.padStart(byteCount * 2, "0");
  const bytes = [];
  for (let i = 0; i < padded.length; i += 2) {
    bytes.push(padded.slice(i, i + 2));
  }
  return bytes.reverse().join(" ");
}
