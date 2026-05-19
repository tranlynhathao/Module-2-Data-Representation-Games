import {
  decToBin,
  binToDec,
  decToHex,
  hexToBin,
  asciiFromDec,
  asciiFromHex,
  bytesForDataType,
  littleEndian,
} from "./src/game/converters.js";
import { generateProblem, checkAnswer } from "./src/game/problems.js";
import { createEngine, ROWS } from "./src/game/engine.js";
import { installKeyboard } from "./src/game/keyboard.js";
import { createEffects } from "./src/game/effects.js";
import { createSound } from "./src/game/sound.js";
import { initWallpaper } from "./src/game/wallpaper.js";

let pass = 0,
  fail = 0;
function eq(label, got, want) {
  const ok = String(got) === String(want);
  if (ok) pass++;
  else {
    fail++;
    console.log(`FAIL ${label}: got ${JSON.stringify(got)} want ${JSON.stringify(want)}`);
  }
}

// converters per spec examples
eq("decToBin(42)", decToBin(42, 8), "00101010");
eq("binToDec", binToDec("11001010"), 202);
eq("decToHex(255)", decToHex(255), "FF");
eq("hexToBin(0x41)", hexToBin("0x41", 8), "01000001");
eq("asciiFromDec(65)", asciiFromDec(65), "A");
eq("asciiFromHex(0x41)", asciiFromHex("0x41"), "A");
eq("bytesForDataType(dword)", bytesForDataType("dword"), 4);
eq("littleEndian", littleEndian("0x12345678", 4), "78 56 34 12");

// checkAnswer tolerance
const binP = { type: "binary", acceptedAnswers: ["00101010", "101010"] };
eq("check bin padded", checkAnswer(binP, "00101010"), true);
eq("check bin stripped", checkAnswer(binP, "101010"), true);
eq("check bin wrong", checkAnswer(binP, "111"), false);
const hexP = { type: "hex", acceptedAnswers: ["ff", "0xff"] };
eq("check hex 0xFF", checkAnswer(hexP, "0xFF"), true);
eq("check hex FF", checkAnswer(hexP, "FF"), true);
const leP = { type: "memory", acceptedAnswers: ["78 56 34 12", "78563412"] };
eq("check LE spaced", checkAnswer(leP, "78 56 34 12"), true);
eq("check LE nospace", checkAnswer(leP, "78563412"), true);
const aP = { type: "ascii", caseSensitive: true, acceptedAnswers: ["A"] };
eq("check ascii A", checkAnswer(aP, "A"), true);
eq("check ascii a (case)", checkAnswer(aP, "a"), false);

// generator sanity: every mode/level produces a valid, self-consistent problem
let genOk = true;
for (const mode of ["binary", "hex", "ascii", "memory", "mixed"]) {
  for (let lvl = 1; lvl <= 6; lvl++) {
    for (let i = 0; i < 60; i++) {
      const p = generateProblem(mode, lvl);
      const valid = p.prompt && p.expectedAnswer !== "" && p.acceptedAnswers.length > 0;
      if (!valid) {
        genOk = false;
        console.log("FAIL bad problem", mode, lvl, JSON.stringify(p));
      }
      // the canonical expected answer must itself pass the checker
      if (!checkAnswer(p, p.expectedAnswer)) {
        genOk = false;
        console.log("FAIL self-check", mode, lvl, JSON.stringify(p));
      }
    }
  }
}
eq("all generators self-consistent", genOk, true);

// queue safety: every problem must carry a `nextPreview` showing the
// conversion direction only — never the prompt's value or expected answer,
// so upcoming problems in the queue can't be pre-solved.
let previewOk = true;
for (const mode of ["binary", "hex", "ascii", "memory", "mixed"]) {
  for (let lvl = 1; lvl <= 6; lvl++) {
    for (let i = 0; i < 60; i++) {
      const p = generateProblem(mode, lvl);
      const np = p.nextPreview;
      const safe =
        typeof np === "string" &&
        np.length > 0 &&
        np.includes("→") && // a direction label, e.g. "DEC → 8-bit BIN"
        np !== p.prompt &&
        np !== p.expectedAnswer;
      if (!safe) {
        previewOk = false;
        console.log("FAIL unsafe nextPreview", mode, lvl, JSON.stringify(p));
      }
    }
  }
}
eq("nextPreview is queue-safe (direction only)", previewOk, true);

// engine flow
const e = createEngine();
e.start("binary");
eq("engine playing", e.state.status, "playing");
eq("engine has active", !!e.state.active, true);
eq("engine queue size", e.state.queue.length, 4);

const before = e.state.score;
const r1 = e.submit(e.state.active.expectedAnswer);
eq("submit correct result", r1, "correct");
eq("score increased", e.state.score > before, true);
eq("combo is 1", e.state.combo, 1);

const speedBefore = e.state.active.speedMul;
const r2 = e.submit("definitely-wrong-zzz");
eq("submit wrong result", r2, "wrong");
eq("combo reset", e.state.combo, 0);
eq("speedMul increased", e.state.active.speedMul > speedBefore, true);

for (let i = 0; i < 2000 && e.state.status === "playing"; i++) e.tick(0.1);
eq("something locked or game over", e.state.locked.length > 0 || e.state.status === "gameover", true);

// wrong-answer penalty: a multiplier table, eased into the fall speed.
// it ramps SPEED only — it must never move the card's y.
const ds = createEngine();
ds.start("binary");
const dsBase = ds.state.dropSpeed;
eq("level-1 base drop speed is 0.65", dsBase, 0.65);
eq("fresh effective == base", ds.getEffectiveDropSpeed(), dsBase);
eq("fresh problem starts at top", ds.state.active.y, 0);

const aId = ds.state.active.id;
ds.submit("wrong-1");
eq("same problem after one wrong", ds.state.active.id, aId);
eq("wrong does NOT move the card", ds.state.active.y, 0);
eq("wrong 1 -> multiplier x1.75", ds.state.active.speedMul, 1.75);
ds.submit("wrong-2");
eq("wrong 2 -> multiplier x2.5", ds.state.active.speedMul, 2.5);
ds.submit("wrong-3");
eq("wrong 3 -> multiplier x3.35", ds.state.active.speedMul, 3.35);
ds.submit("wrong-4");
eq("wrong 4 -> multiplier x4.25", ds.state.active.speedMul, 4.25);
ds.submit("wrong-5");
eq("wrong 5 -> multiplier x5.0", ds.state.active.speedMul, 5);
ds.submit("wrong-6");
eq("wrong 6 -> multiplier clamps at x5.0", ds.state.active.speedMul, 5);
eq("repeated wrongs never moved the card", ds.state.active.y, 0);

// a correct answer clears the problem -> the next one starts fresh
ds.submit(ds.state.active.expectedAnswer);
eq("new problem resets multiplier to 1", ds.state.active.speedMul, 1);
eq("new problem resets wrongAttempts", ds.state.active.wrongAttempts, 0);
eq("new problem starts at the top", ds.state.active.y, 0);
eq("effective back to base after correct", ds.getEffectiveDropSpeed(), ds.state.dropSpeed);

// the displayed speed eases smoothly toward base × multiplier (no snap)
const rmp = createEngine();
rmp.start("binary");
const rBase = rmp.state.dropSpeed;
rmp.submit("a-wrong-answer"); // multiplier -> x1.75
eq("speed is not snapped instantly on a wrong answer", rmp.getEffectiveDropSpeed(), rBase);
for (let i = 0; i < 14; i += 1) rmp.tick(0.05); // ~0.7s of easing
eq("speed eases up toward base x multiplier", rmp.getEffectiveDropSpeed().toFixed(2), (rBase * 1.75).toFixed(2));
eq("the card fell smoothly while ticking", rmp.state.active.y > 0, true);
eq("y stays fractional, never snapped to a row", rmp.state.active.y !== Math.floor(rmp.state.active.y), true);

// a penalised card visibly outpaces a fresh one over the same ticks
const slow = createEngine();
slow.start("binary");
for (let i = 0; i < 14; i += 1) slow.tick(0.05);
eq("penalised card falls faster than a fresh one", rmp.state.active.y > slow.state.active.y, true);

// restart resets penalty + position state
ds.submit("wrong-again");
ds.restart();
eq("restart resets effective to base", ds.getEffectiveDropSpeed(), ds.state.dropSpeed);
eq("restart resets multiplier", ds.state.active.speedMul, 1);
eq("restart resets active y", ds.state.active.y, 0);

// drive to game over
const e2 = createEngine();
e2.start("mixed");
let guard = 0;
while (e2.state.status === "playing" && guard++ < 200000) e2.tick(0.5);
eq("reaches game over", e2.state.status, "gameover");
eq("ROWS const", ROWS, 14);

// the central keyboard / effects / sound modules are wired up
eq("installKeyboard is exported", typeof installKeyboard, "function");
eq("createEffects is exported", typeof createEffects, "function");
eq("createSound is exported", typeof createSound, "function");
eq("initWallpaper is exported", typeof initWallpaper, "function");

// initWallpaper tolerates a missing layer element (headless / SSR safety)
eq("initWallpaper handles a null layer", typeof initWallpaper(null).next, "function");

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
