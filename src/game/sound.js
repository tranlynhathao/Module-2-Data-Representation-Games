// sound.js
// Tiny Web Audio sound effects — no audio assets, every tone is synthesised.
// The AudioContext is created lazily on first use (a user gesture, e.g. the
// Start button), and every call is wrapped so a failure can never break the
// game. Sound is on by default but can be muted with the toggle.

export function createSound() {
  /** @type {AudioContext|null} */
  let ctx = null;
  let muted = false;

  function ensureCtx() {
    if (ctx) return ctx;
    try {
      const AC = window.AudioContext || window["webkitAudioContext"];
      ctx = AC ? new AC() : null;
    } catch {
      ctx = null;
    }
    return ctx;
  }

  /** Play one short tone with a quick attack / exponential decay envelope. */
  function tone({ freq, freq2, type = "sine", dur = 0.12, gain = 0.14, delay = 0 }) {
    const c = ensureCtx();
    if (!c || muted) return;
    try {
      if (c.state === "suspended") c.resume();
      const t0 = c.currentTime + delay;
      const osc = c.createOscillator();
      const env = c.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, t0);
      if (freq2) osc.frequency.exponentialRampToValueAtTime(freq2, t0 + dur);
      env.gain.setValueAtTime(0.0001, t0);
      env.gain.exponentialRampToValueAtTime(gain, t0 + 0.012);
      env.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      osc.connect(env).connect(c.destination);
      osc.start(t0);
      osc.stop(t0 + dur + 0.03);
    } catch {
      /* a synthesis failure must never interrupt gameplay */
    }
  }

  // named effects — kept gentle (low gain, short) so they never annoy
  const SFX = {
    correct: () => tone({ freq: 680, freq2: 1020, type: "triangle", dur: 0.14, gain: 0.16 }),
    wrong: () => tone({ freq: 190, freq2: 90, type: "sawtooth", dur: 0.22, gain: 0.13 }),
    lock: () => tone({ freq: 140, freq2: 66, type: "sine", dur: 0.17, gain: 0.2 }),
    tick: () => tone({ freq: 540, type: "square", dur: 0.05, gain: 0.07 }),
    go: () => tone({ freq: 540, freq2: 920, type: "triangle", dur: 0.24, gain: 0.18 }),
    levelup: () => {
      tone({ freq: 560, freq2: 850, type: "triangle", dur: 0.14, gain: 0.15 });
      tone({
        freq: 850,
        freq2: 1180,
        type: "triangle",
        dur: 0.18,
        gain: 0.15,
        delay: 0.12,
      });
    },
    gameover: () => tone({ freq: 340, freq2: 70, type: "sawtooth", dur: 0.55, gain: 0.16 }),
  };

  return {
    /** Play a named effect (no-op if muted or audio is unavailable). */
    play(name) {
      const fn = SFX[name];
      if (fn) fn();
    },
    /** Resume the context from a user gesture — call this on Start. */
    unlock() {
      const c = ensureCtx();
      if (c && c.state === "suspended") {
        try {
          c.resume();
        } catch {
          /* ignore */
        }
      }
    },
    /** Flip mute and return the new muted state. */
    toggleMute() {
      muted = !muted;
      return muted;
    },
    isMuted() {
      return muted;
    },
  };
}
