# datafall

> CyberJutsu Game — Data Representation Falling Puzzle

A static, dependency-free browser game for practising data representation: binary, hex, ASCII, data sizes and little-endian byte order. Rows of problems fall down a vertical playfield — answer the active one before it lands.

## Run

No build step and no dependencies. Serve the folder with any static server — ES modules require `http://` (opening `index.html` via `file://` will not load the modules).

```sh
cd datafall
npm run dev          # -> http://localhost:4321  (Node static server)
```

Equivalent alternatives:

```sh
node server.mjs 4321
npx serve .
```

Then open the printed URL.

## Run the logic tests

```sh
npm test             # node .smoke-test.mjs — converters, generators, engine
```

## Controls

Datafall is keyboard-driven — type answers on the real keyboard. Every shortcut needs `Enter`, `Esc`, `?`, or a modifier, so a normal keystroke never collides with answer typing. All shortcut logic lives in one place: `src/game/keyboard.js`.

| Shortcut                  | Action                              |
| ------------------------- | ----------------------------------- |
| `Enter`                   | Submit answer (start/resume if idle)|
| `Esc`                     | Pause / resume · close help modal   |
| `Shift`+`P`               | Pause / resume                      |
| `Shift`+`R`               | Restart game (fast — no confirm)    |
| `Shift`+`M`               | Return to the title screen          |
| `Ctrl`/`⌘`+`K`            | Focus the answer input              |
| `Ctrl`/`⌘`+`Backspace`    | Clear the answer input              |
| `Shift`+`1`…`5`           | Switch mode (binary/hex/ascii/memory/mixed) |
| `Shift`+`H` or `?`        | Open the keyboard-shortcuts overlay |

The answer field autofocuses while playing. `Ctrl`/`⌘`+`R` is left alone (browser refresh). Opening the help overlay pauses the game; closing it resumes. A compact hint sits under the answer dock, and a **Shortcuts** button there opens the overlay.

**Title / menu.** The top bar has three controls: **START** (begin a run — plays the `3·2·1·GO` countdown), **RESTART** (restart the run — also counts down) and **MENU** (return to the idle/title screen — *no* countdown). `Shift`+`M` does the same as MENU. Returning to the menu during an active run first pauses and asks to confirm (`Enter` confirms, `Esc` cancels) so a run is never lost by accident; from the title screen or game over it returns immediately. The pause overlay also offers **Resume / Restart / Menu**, and the game-over overlay offers **Retry / Change Mode / Menu**. The high score is preserved across all of this.

**Pausing is explicit only.** The game pauses solely on a deliberate action (`Esc`, `Shift`+`P`, the help overlay) — it does **not** pause when the tab or window loses focus. If the tab is backgrounded mid-game the loop keeps real elapsed time: on return the simulation is replayed in fixed sub-steps (`1/30 s`, capped at `8 s` of catch-up), so a card can land or the game can end while you were away — it never silently freezes. A long absence is noted once in the log (`AWAY 5.2s — simulation caught up`).

**Pause is a privacy screen.** A blur is not enough — text stays readable — so a pause fully *redacts* gameplay information rather than dimming it:

- the playfield is covered by an **opaque** `.board-privacy-mask`, and the falling/locked card text is removed from the DOM entirely (cards repopulate on resume);
- the **active-problem** panel shows `problem hidden while paused`;
- the **next queue** shows `queue hidden while paused`;
- the **log** is hidden (`log hidden while paused`) since lines can spell out expected answers;
- the **answer dock** is covered by an opaque mask, the typed answer is stashed out of the input (preserved internally, restored verbatim on resume) and submission is disabled.

The `STAND BY` modal renders above the privacy mask. Nothing readable — prompt, value, expected answer — is left on screen or in the DOM behind it.

Note: because `Shift`+`R`/`P`/`H` are global, typing the uppercase letters `R`/`P`/`H` as an ASCII answer needs Caps Lock instead of Shift.
