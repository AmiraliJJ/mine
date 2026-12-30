# Jungle Surf 3D

A lightweight, mobile-first **3D endless runner** (HTML5 + Three.js): ride a bright pink surfboard down a misty emerald jungle river, dodge mossy trunks, snapping crocodiles and rock pillars, hit **pink jump ramps** to pop the orange/yellow **hang-glider** and sweep through glowing green **boost rings** and sky coins.

Built as a single standalone folder for the global web-game audience (Playgama / Poki / CrazyGames / GitHub Pages) with **English UI**, **zero external assets** and **procedural Web Audio SFX**.

---

## Files

| File | Purpose |
|---|---|
| `index.html` | The whole game: HTML + CSS + JS (single file, ~119 KB, no build step) |
| `three.min.js` | Three.js **r149** UMD build bundled locally (~600 KB) so the game runs 100% offline / behind filters. If this file is ever missing, `index.html` falls back to `https://unpkg.com/three@0.149.0/build/three.min.js` automatically. |
| `playgama-bridge-config.json` | Playgama Bridge v2 config (interstitial `game_over`, rewarded placements `revive`, `double_coins`). Must sit next to `index.html` in the upload archive. |
| `README.md` | This file (not needed in the upload zip). |

The Playgama Bridge SDK is loaded the standard way as the first script in `<head>`:
`https://bridge.playgama.com/v2/stable/playgama-bridge.js`

---

## How to run locally

- **Easiest:** double-click `index.html` (works from `file://`, fully offline).
- Or serve the folder: `python3 -m http.server 8080` → open `http://localhost:8080/`.

Works in portrait **and** landscape, phones and desktop (mouse drag / keyboard).

## Controls

| Action | Touch / Mouse | Keyboard |
|---|---|---|
| Steer (smooth drag + soft lane snap) | Drag left / right anywhere on the river | `←` `→` or `A` `D` |
| Pause | ❚❚ button | `P` / `Esc` |
| Mute | speaker button | `M` |
| Start / restart | PLAY / PLAY AGAIN | `Enter` / `Space` |

Ramps launch automatically when you ride over them — the glider opens by itself.

## Gameplay

- **3 lanes** (continuous smooth steering with soft lane snapping).
- **Obstacles** — fallen mossy tree trunks (single or double-wide), snapping crocodiles (sway + jaw animation), mossy rock pillars. Every row always leaves at least one reachable free lane.
- **Pink ramps** → launch into the air, **hang-glider deploys**, you fly over ground obstacles.
- **Green boost rings** — `+50 × combo`, +1 combo (max ×9), **2.2 s speed surge + FOV zoom**.
- **Gold coins** — lines on the water, arcs along the glide path, `+10 × combo` points, +1 coin.
- **Power-ups** — **Coin Magnet** (attracts coins, 5 s + 1.5 s per level) and **Water Shield** (bubble that absorbs one crash, stacks up to 3).
- **Score** — distance + coins + rings (combo multiplies coin & ring points).
- Speed ramps from 15 → 33 u/s; row spacing scales with speed so reaction time stays fair.

## Retention / progression (saved in `localStorage` **and** Playgama `bridge.storage`)

Save key: `jungle_surf_3d_save_v1` → `{ best, coins, skins, skin, upg:{lift,magnet,shield}, muted, plays }`

- **Boards (skins):** Pink Wave (free), Gold Sun (300), Neon Cyber (800), Shadow Tiger (1500).
- **Upgrades:**
  - **Glider Lift** Lv 0–4 (200 / 400 / 800 / 1500) — higher, longer glides.
  - **Coin Magnet** Lv 0–4 (150 / 300 / 600 / 1200) — +1.5 s magnet per level.
  - **Starting Shield** Lv 0–2 (500 / 1200) — start each run with 1 or 2 shield charges.
- **Shop modal** opens from Home, Pause and Game Over (a natural place for a Playgama Advanced Banner).
- **Game Over screen:** score, NEW BEST badge, distance, best, coins earned, max combo, **REVIVE** (rewarded) and **2× COINS** (rewarded), Play Again, Shop, Home.

## Playgama Bridge wiring (all optional, wrapped in try/catch)

- Script tag in `<head>` as required; `bridge.initialize()` is called at boot; `bridge.setGameLoadingProgress(100)` + `bridge.platform.sendMessage('game_ready')` are sent once ready.
- **Pause / audio events:** `PAUSE_STATE_CHANGED` auto-pauses the run and suspends audio; `AUDIO_STATE_CHANGED` and `platform.isAudioEnabled` mute the game when the host asks.
- **Storage:** the save is read once with `bridge.storage.get([key])` and written with `bridge.storage.set` on game over, purchase, equip and mute changes. `localStorage` is only the standalone fallback.
- **Interstitial:** `bridge.advertisement.showInterstitial('game_over')` on Play Again / return to Home from the Game Over screen (Bridge handles frequency).
- **Rewarded:** `bridge.advertisement.showRewarded('revive' | 'double_coins')`; the reward is granted **only** when `REWARDED_STATE_CHANGED` reports `rewarded` (then `closed`). If the platform reports `failed` (or times out), nothing is granted and a toast explains it.
- **Standalone / demo mode** (no Bridge, e.g. `file://` or double-click): the two rewarded buttons still work and grant the reward immediately with a clear toast *"Demo reward granted (no ad network connected)"* and the note under the Game Over stats. No crashes, no dead buttons.

### Upload to Playgama (when Ali approves)

1. Zip **`index.html` + `three.min.js` + `playgama-bridge-config.json`** (all at zip root, `index.html` first).
2. Upload in the Playgama developer console (same account as AI Hunter / Love Dash).
3. Suggested metadata: **Category** Casual / Arcade · **Orientation** Any (portrait-first) · **Controls** Mouse + Touch + Keyboard · fully responsive.
4. Cover art to prepare: 1080×1920 portrait, 1920×1080 landscape, 800×800 square (reuse the captured screenshots as a base).

## Performance notes

- One draw call for all coins (`InstancedMesh`), merged static geometry for arches/logs/obstacles, 6 instanced scenery sets (trunks, fronds, canopies, bushes, rocks, lily pads).
- ~50 draw calls on the home screen, ~85 during play, ~210 K triangles; pixel ratio capped at 2; no shadow maps; no external textures (foam/sun textures are generated on a 2D canvas at boot).
- Scenery is generated lazily ahead of the player (`extendScenery`), so the world is effectively endless.

## Automated test hooks

`window.__JSS` exposes read-only getters (`state`, `score`, `distance`, `gliding`, `altitude`, `combo`, `coinsEarned`, `fps`, `objectCounts`, `drawCalls`, `tris`) and helpers used by the Playwright verification script (`start()`, `home()`, `shop()`, `pause()`, `resume()`, `rampAhead(dist)`, `coinAhead(dist,n)`, `crash()`, `grantCoins(n)`, `setLane(i)`). Nothing in the UI depends on it.

## Verification (headless Chromium + WebGL, 2026-12-30)

- 390×844 (DPR 2, mobile touch), 844×390 landscape, 1280×720 desktop: **0 console errors, 0 page errors, 0 failed requests**, WebGL2 renders on all.
- Tested: Home → PLAY → ride with coins → ramp → **glide** (altitude 2.7 → 5.4, combo ×2, score +) → landing → Pause → Shop → buy skin + upgrade (persisted) → restart → crash → Game Over → **Revive** (shield + clear ahead) → crash → **2× Coins** → Home.
- Offline `file://` test (all http(s) blocked): boots without Bridge, demo reward mode, glide works.
- Screenshots: `../jungle-surf-3d-shots/` (`home.png`, `gameplay.png`, `glide.png`, `glide2.png`, `shop.png`, `shop-bought.png`, `pause.png`, `gameover.png`, `revived.png`, plus landscape & desktop variants).
