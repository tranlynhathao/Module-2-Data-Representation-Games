# Wallpapers

Datafall shows a fullscreen scenic wallpaper behind the game. Everything
here is a **local asset** — nothing is ever downloaded.

## Bundled scenes

Twelve calm scenic landscapes ship bundled as lightweight **SVG** files:

```
scene-dawn.svg      sunrise over a mountain range
scene-alpine.svg    snow peaks above a still lake
scene-dusk.svg      sunset over a calm coastline
scene-valley.svg    calm rolling green hills
scene-fjord.svg     misty cliffs over still water
scene-night.svg     calm twilight over dark hills
scene-aurora.svg    northern lights over dark hills
scene-desert.svg    warm rolling desert dunes
scene-ocean.svg     a calm sea horizon
scene-canyon.svg    layered red-rock mesas
scene-meadow.svg    misty layered morning hills
scene-pines.svg     a pine treeline at dusk
```

The set **rotates** on every app load (the next scene in the list), so the
game feels fresh each session. For development you can cycle to the next
scene from the browser console:

```js
datafallNextWallpaper()
```

## Using your own photography

Prefer real photos? Drop `.jpg`, `.png` or `.webp` images into this folder
and list their filenames in the `WALLPAPERS` array in
`src/game/wallpaper.js`. 1920×1080 or larger looks best — images are shown
with `background-size: cover` and `background-position: center`.

## Fallback

`placeholder.svg` (bundled here) is a scenic gradient layered *beneath* the
chosen wallpaper. If a user-supplied image ever fails to load, the
placeholder simply shows through — so the game always has a background. No
third-party assets are included or fetched; the bundled scenes are
hand-built SVGs.
