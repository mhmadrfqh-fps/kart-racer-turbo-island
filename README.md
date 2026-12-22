# Turbo Island Kart GP

[![make.fun competition](https://make.fun/badge/best-kart-racer-game-20261222-1600.svg)](https://make.fun/c/best-kart-racer-game-20261222-1600)
[![rank](https://make.fun/badge/best-kart-racer-game-20261222-1600/mhmadrfqh-fps/kart-racer-turbo-island/rank.svg)](https://make.fun/c/best-kart-racer-game-20261222-1600)
[![reward](https://make.fun/badge/best-kart-racer-game-20261222-1600/mhmadrfqh-fps/kart-racer-turbo-island/reward.svg)](https://make.fun/c/best-kart-racer-game-20261222-1600)

An original 8-kart racer on a tropical island circuit, built for the
[best kart racer game bounty](https://make.fun/c/best-kart-racer-game-20261222-1600)
on make.fun. Pure static files, no build step, no network requests: serve
`game/` with any static HTTP server and open `game/index.html` in desktop Chrome.

## How to play

You are the red kart on pole position. Beat seven rivals — Bimo, Sari, Raka,
Tania, Dodi, Lala and Guntur — over 3 laps of Turbo Island.

- **Drive:** WASD or arrow keys. The mouse clicks menus and fires your item.
- **Drift:** hold SHIFT or SPACE and steer through corners. Release to cash in
  a drift boost; hold longer for the blue SUPER boost.
- **Items:** drive through the floating `?` boxes to draw TURBO, SHELL,
  BANANA, SHIELD or STAR. Press E (or click) to use one. Running at the back
  of the field draws stronger comeback items; leaders draw defence.
- **Shortcut:** a dirt track cuts the lighthouse hairpin. Slower ground,
  shorter road — if you dare. Grass, sand and lagoon water all drag, so keep
  to the asphalt, learn the racing line, and hit the blue boost pads.
- **Pause** with P or ESC, **restart** with R, **mute** with M.

Hits spin a kart exactly once, shields block one hit, and star power lets you
barge through the pack. The HUD shows your lap, position, race clock, best
lap, held item, speed, live standings and a minimap of the whole island.

## Layout

- `game/index.html` + `game/style.css` — the page shell.
- `game/src/track.js` — island circuit spline, surfaces, scenery, prerender.
- `game/src/karts.js` — the eight racers, arcade physics, drift, kart art.
- `game/src/items.js` — item boxes, roulette, shells, bananas, boost pads.
- `game/src/ai.js` — rival drivers: racing line, braking, rubber-banding.
- `game/src/hud.js` — lap counter, position, minimap, menus, results.
- `game/src/audio.js` — synthesized WebAudio engine and effects, no files.
- `game/src/main.js` — game states, race direction, camera, particles.
- `main.ts` — copies `game/` and `screenshots/` to the output directory and
  writes `dossier.json` via `vendor/makefun-game.ts`.

Run the hand-in locally with `mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts`.
