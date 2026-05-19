// effects.js
// Centralised visual-effects + feedback system. Game code calls a single
// `trigger(name, data)` entry point instead of poking CSS classes all over
// the UI. Two kinds of effect:
//   - transient DOM elements that animate via CSS keyframes (countdown, GO,
//     banners, floating score/warning text) — created, then self-removed;
//   - particle bursts — DOM spans moved each frame by `update(dt)`.
// Synthesised sound (game/sound.js) is wired in here too.

import { createSound } from "./sound.js";

/** glyphs for the "data bit" particle burst */
const GLYPHS = ["0", "1", "0", "1", "A", "F", "1", "0"];

/**
 * @param {{ fxLayer: HTMLElement, boardWrap: HTMLElement,
 *           answerRow: HTMLElement }} refs
 */
export function createEffects(refs) {
  const { fxLayer, boardWrap, answerRow } = refs;
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const sound = createSound();

  /** @type {{el:HTMLElement,x:number,y:number,vx:number,vy:number,life:number,max:number}[]} */
  const particles = [];

  /* ---- transient DOM helpers ------------------------------------- */

  // append a self-removing element carrying a CSS-keyframe animation
  function spawn(cls, text, ttl, style) {
    const el = document.createElement("div");
    el.className = cls;
    if (text != null) el.textContent = text;
    if (style) Object.assign(el.style, style);
    fxLayer.appendChild(el);
    let done = false;
    const remove = () => {
      if (done) return;
      done = true;
      el.remove();
    };
    el.addEventListener("animationend", remove, { once: true });
    setTimeout(remove, ttl); // safety net if animationend never fires
    return el;
  }

  // floating text near a point given as percentages of the playfield
  function floatText(text, cls, xPct, yPct) {
    spawn(`fx-text fx-float ${cls}`, text, 900, {
      left: `${xPct}%`,
      top: `${yPct}%`,
    });
  }

  // replay a CSS shake animation on a persistent element
  function shake(el, cls) {
    if (reduced || !el) return;
    el.classList.remove(cls);
    void el.offsetWidth; // reflow so the animation restarts
    el.classList.add(cls);
    el.addEventListener("animationend", () => el.classList.remove(cls), {
      once: true,
    });
  }

  /* ---- particle burst -------------------------------------------- */

  function burst(xPct, yPct, count, opts = {}) {
    if (reduced) return;
    const glyphs = opts.glyphs || GLYPHS;
    const allRed = opts.red === true;
    const rect = fxLayer.getBoundingClientRect();
    const ox = (xPct / 100) * rect.width;
    const oy = (yPct / 100) * rect.height;
    for (let i = 0; i < count; i += 1) {
      const el = document.createElement("span");
      el.className = allRed || i % 3 === 0 ? "fx-particle fx-particle--red" : "fx-particle";
      el.textContent = glyphs[(Math.random() * glyphs.length) | 0];
      fxLayer.appendChild(el);
      const ang = Math.random() * Math.PI * 2;
      const spd = 70 + Math.random() * 180;
      particles.push({
        el,
        x: ox,
        y: oy,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - 70, // bias upward
        life: 0,
        max: 0.45 + Math.random() * 0.4,
      });
    }
  }

  /**
   * Drop every active effect at once — removes all transient fx-layer
   * elements (countdown text, banners, floating text) and clears the
   * particle pool. Used when the game returns to the title screen so no
   * animation outlives the run.
   */
  function clear() {
    fxLayer.replaceChildren();
    particles.length = 0;
  }

  /** Per-frame particle physics — called from the main rAF loop. */
  function update(dt) {
    if (!particles.length) return;
    const gravity = 560;
    for (let i = particles.length - 1; i >= 0; i -= 1) {
      const p = particles[i];
      p.life += dt;
      if (p.life >= p.max) {
        p.el.remove();
        particles.splice(i, 1);
        continue;
      }
      p.vy += gravity * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.el.style.transform = `translate(${p.x}px, ${p.y}px)`;
      p.el.style.opacity = String(1 - p.life / p.max);
    }
  }

  /* ---- the central trigger --------------------------------------- */

  /**
   * Fire a named effect.
   * @param {string} name
   * @param {object} [data]
   */
  function trigger(name, data = {}) {
    switch (name) {
      case "countdown":
        spawn("fx-center fx-count", data.text, 700);
        sound.play("tick");
        break;

      case "go":
        spawn("fx-center fx-go", "GO", 800);
        spawn("fx-flash", null, 600);
        sound.play("go");
        break;

      case "correct": {
        // local + satisfying — floats, a particle burst, no board flash
        const y = data.cardY != null ? data.cardY : 60;
        floatText(`+${data.score}`, "fx-float--score", 50, y);
        if (data.combo > 1) {
          floatText(`COMBO x${data.combo}`, "fx-float--combo", 50, Math.max(6, y - 10));
        }
        burst(50, y, 15);
        sound.play("correct");
        break;
      }

      case "wrong": {
        // strictly LOCAL feedback — the board itself never shakes or flashes.
        // the card's own red pulse is driven by main.js (a persistent node).
        const y = data.cardY != null ? data.cardY : 50;
        shake(answerRow, "fx-shake"); // input dock shake only
        floatText("WRONG", "fx-float--warn", 50, y);
        if (data.multiplier) {
          floatText(`SPEED x${data.multiplier.toFixed(2)}`, "fx-float--warn-sub", 50, y + 8);
        }
        burst(50, y, 7, { red: true }); // tiny red burst near the card
        sound.play("wrong");
        break;
      }

      case "lock":
        // the board stays stable on a lock — the card's own settle animation
        // (driven by main.js) carries the feedback, plus small floating text
        floatText("LOCKED", "fx-float--lock", 50, 88);
        sound.play("lock");
        break;

      case "danger":
        spawn("fx-banner fx-banner--danger", "DANGER", 1000);
        sound.play("wrong");
        break;

      case "levelup":
        spawn("fx-banner fx-banner--level", `LEVEL ${data.level}`, 1100);
        sound.play("levelup");
        break;

      case "gameover":
        // cinematic stack-overflow sequence — no harsh full-screen flash:
        //   0ms    impact shake
        //   ~120ms a red scan wave sweeps top -> bottom of the board
        //   ~200ms a burst of "corruption" glyphs
        // the STACK OVERFLOW overlay then fades in (delayed via CSS).
        shake(boardWrap, "fx-shake");
        setTimeout(() => spawn("fx-wave", null, 620), 110);
        setTimeout(
          () =>
            burst(50, 42, 22, {
              red: true,
              glyphs: ["0", "1", "FF", "ERR", "NULL", "0xDEAD"],
            }),
          200,
        );
        sound.play("gameover");
        break;

      default:
        break;
    }
  }

  return { trigger, update, clear, sound, reduced };
}
