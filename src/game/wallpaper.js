// wallpaper.js
// Fullscreen scenic wallpaper background. LOCAL assets only — nothing is ever
// fetched from the internet. A set of bundled scenic landscape SVGs ships in
// assets/wallpapers/ so the background is always beautiful with zero
// downloads; drop your own photos in there and list them below to use them.

const WALLPAPER_DIR = "./assets/wallpapers/";
const PLACEHOLDER = `${WALLPAPER_DIR}placeholder.svg`;
const ROTATION_KEY = "datafall.wallpaper";

/**
 * The scenic wallpaper set — twelve calm landscape scenes, bundled as
 * lightweight local SVGs. To use your own photography, drop
 * `.jpg` / `.png` / `.webp` files into assets/wallpapers/ and list their
 * filenames here.
 * @type {{ file: string, name: string }[]}
 */
const WALLPAPERS = [
  { file: "scene-dawn.svg", name: "Dawn" },
  { file: "scene-alpine.svg", name: "Alpine Lake" },
  { file: "scene-dusk.svg", name: "Dusk Coast" },
  { file: "scene-valley.svg", name: "Green Valley" },
  { file: "scene-fjord.svg", name: "Misty Fjord" },
  { file: "scene-night.svg", name: "Twilight" },
  { file: "scene-aurora.svg", name: "Aurora" },
  { file: "scene-desert.svg", name: "Desert Dunes" },
  { file: "scene-ocean.svg", name: "Ocean Horizon" },
  { file: "scene-canyon.svg", name: "Red Canyon" },
  { file: "scene-meadow.svg", name: "Misty Meadow" },
  { file: "scene-pines.svg", name: "Pine Treeline" },
];

/** Read the persisted rotation index (guarded — storage can throw). */
function loadRotation() {
  try {
    return Number(localStorage.getItem(ROTATION_KEY)) || 0;
  } catch {
    return 0;
  }
}

/** Persist the rotation index (no-op if storage is unavailable). */
function saveRotation(i) {
  try {
    localStorage.setItem(ROTATION_KEY, String(i));
  } catch {
    /* storage unavailable — ignore */
  }
}

/**
 * Initialise the fullscreen wallpaper layer. The scene ROTATES on each app
 * load (the next one in the set) so the game feels fresh every session.
 * @param {HTMLElement|null} layerEl  the `.wallpaper` element
 * @returns {{ next: () => void, current: () => string }}
 */
export function initWallpaper(layerEl) {
  if (!layerEl) {
    return { next() {}, current: () => "" };
  }

  // advance one step from the last load — sequential rotation across sessions
  let index = (loadRotation() + 1) % WALLPAPERS.length;
  saveRotation(index);

  function apply() {
    const { file, name } = WALLPAPERS[index % WALLPAPERS.length];
    // chosen scene on top, bundled placeholder beneath — the placeholder
    // simply shows through if a (user-supplied) image ever fails to load
    layerEl.style.backgroundImage = `url("${WALLPAPER_DIR}${file}"), url("${PLACEHOLDER}")`;
    layerEl.dataset.scene = name;
  }

  apply();

  return {
    /** Switch to the next scene in the set (console / rotation helper). */
    next() {
      index = (index + 1) % WALLPAPERS.length;
      saveRotation(index);
      apply();
    },
    /** The current scene's filename. */
    current() {
      return WALLPAPERS[index % WALLPAPERS.length].file;
    },
  };
}
