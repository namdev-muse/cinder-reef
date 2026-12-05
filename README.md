# Cinder Reef

A 3D deep-sea vent-field pearl-diver puzzle built with Three.js. Step the diver one cell per tap across a basalt reef, gather every pearl, and return to the dive bell before your air runs out. Reading the reef is the skill.

**Status: v0.2.2 — M2 reef craft, live** (12 reefs, solver pars strictly increasing 14 → 66. Live spread playtest 2026-12-05: Reef 4 FUN GO; on v0.2.1 (lower basalt ridges, steeper camera, par+15 air on reefs 9–12) Reef 6 cleared at par FUN GO and Reef 9 cleared in two sessions FUN GO, but Reef 12 was not cleared in 3 attempts — its single-cell east column and top row read poorly in 3D (the solver certifies par 66, so readability, not solvability). v0.2.2 is the Reef 12 legibility pass: basalt between the camera and the diver fades out (wall cutaway), a brass ring marks the diver's own cell, floor grid lines make columns countable, the camera steepens further on large reefs, and the dive bell fades while the diver stands in it. Live re-playtest on v0.2.2: Reef 12 cleared 3/3 by hand (78 steps vs par 66, Score 4150, RANK B, FUN GO) — the east column and top row now read, and the M2 spread gate is met. Next: M3 feel & juice). Play live: https://namdev-muse.github.io/cinder-reef/ · Local play: `npm run serve` (port 8956), then open the printed URL.

![Cinder Reef menu — the demo diver at work behind the panels](docs/screenshots/menu-1280x720.png)

![Reef gameplay — stepping the diver across the basalt reef](docs/screenshots/gameplay-1280x720.png)

12 hand-crafted reefs with solver-certified pars in a strictly increasing difficulty curve (par 14 → 66), a live animated menu (a demo diver steps the solver route behind the panels), full feedback bundles for every event (step swish / pearl-gather chime + glint / basalt-vs-off-reef denials that always name their reason / clear bell / out-of-air fail / restart — gathered pearls sit in the diver's net, the bell lamp brightens when the last pearl is gathered), Web Audio SFX + generative trench music that lifts as pearls are gathered, particles / trauma shake / hit-stop, per-reef best scores with S/A/B clear ranks, accessibility toggles, and bot-verified sim rules. **Depth systems are seeded, not live:** air pockets (refill +6 air once per dive) and vent eruptions (per-reef schedules; standing on a vent at an eruption turn fails the dive) are defined and unit-tested in `physics.js` but locked in the UI as "?" chips — M4 unlocks them.

## How to play

- **Step one cell per tap** — arrow keys / WASD, the brass step buttons, or click a cell next to the diver. Discrete taps only, never holds. Every successful step costs **1 air**.
- **Stepping onto a pearl bed gathers the pearl** into the diver's net. Gather **every pearl**, then step back onto the **dive bell** to surface and clear the reef. The bell lamp brightens when the last pearl is gathered.
- Basalt rock blocks a step — denied steps cost nothing and always name the reason ("Basalt", "Off the reef"). There is **no route preview**: reading the reef is the skill. Restart is instant with full air — failure is cheap.
- Score: 1000 for the clear + 500 per pearl + 50 per air left over. Best score and rank (S within 2 steps of par · A within 8 · B any other clear) are saved per reef; clearing unlocks the next.

## Reefs (12)

| # | Reef | Pearls | Par steps | Budget (air) | Identity |
|---|------|--------|-----------|--------------|----------|
| 1 | First Descent | 1 | 14 | 23 | Teaching reef — one pearl out-and-back around a basalt alcove that dead-ends |
| 2 | Basalt Bend | 2 | 28 | 37 | Two pearl beds split by a basalt wall; route around the rock (cold vent + pocket seeds drawn) |
| 3 | The Cinder Field | 3 | 36 | 45 | Three pearl beds among the chimneys; ordering matters |
| 4 | Ember Chimneys | 3 | 38 | 47 | Chimney field; the chimneys are cold — for now (M4 seeds) |
| 5 | The Long Vent | 4 | 40 | 49 | A long chimney crossing; cross it once, not twice |
| 6 | Coral Alcoves | 4 | 42 | 51 | Alcove beds that dead-end — enter, gather, back out clean |
| 7 | The Silt Maze | 3 | 44 | 53 | Silt corridors that double back; read the turns first |
| 8 | The Drowned Stair | 4 | 46 | 55 | Terraced rock — climb once, gather on the way, descend home |
| 9 | Basalt Spiral | 4 | 48 | 63 | A basalt spiral; walk in, gather at the heart, walk out |
| 10 | Pocket Reef | 5 | 56 | 71 | Air-pocket nooks (sealed until M4); the long loop |
| 11 | The Black Smokers | 5 | 60 | 75 | Dense black-smoker field; keep the loop tight |
| 12 | Cinder Throne | 6 | 66 | 81 | The longest dive on the reef; every step counted |

## Design rules

- **One verb: step.** Discrete taps only, never holds — so tap-only playtest tooling can genuinely play it.
- **No oracle:** no route preview, no "go this way" hint, no next-step indicator. Feedback shows where things *are* (pearls in the net, bell lamp brightening), never where they should go.
- **Every denied step names its reason** (basalt / off the reef) — never silence.
- Budgets sit at solver par + 9, so flailing spends the air before luck can gather every pearl and surface (random-step bot: 0/50 per reef; greedy nearest-pearl bot fails every reef — it falls for the alcoves).
- **Depth systems seeded at M1:** air pockets + vent eruptions are sim-complete and unit-tested (including a pocket-required solver gate and vent-safe routing), locked in the UI until M4.

## Tech

- Three.js **0.160.0** pinned via jsdelivr import map (`three` + `three/addons/`), no build step, static files.
- `physics.js` is a pure, deterministic simulation core (grid reefs, step/gather/return rules, named denials, exact BFS solver over diver + pearl mask + pocket mask + vent phase, air-pocket + vent-eruption rules — no DOM/Three.js, no randomness). `game.js` is the presentation layer (rendering, input, audio, feel, screen stack).
- ACES tone mapping, shadow-casting key light, procedural canvas textures (basalt, sand), marine snow, god rays, distant chimneys. Custom brass-porthole UI kit — no generic defaults, no neon.
- Web Audio synth SFX + generative music that lifts as pearls are gathered. Accessibility toggles: shake %, reduce flashing, text size, high contrast.

## Tests

```sh
npm test              # smoke + bot gates
npm run smoke         # sim rules (steps/denials/gather/win/fail/score/rank/save,
                      # par certification, seeded pocket + vent rules)
npm run bot           # anti-slop gates: solver clears all 12 reefs in
                      # exactly par steps; random-step / greedy / spam /
                      # no-input bots fail everywhere
npm run render-check  # headless browser: menu over live demo, real
                      # button/key/click steps, denied named, solver route
                      # clears reef 1 at par, portrait, zero errors
npm run screenshots   # size sweep 1280x720 / 2560x1080 / 1080x2340
npm run serve         # local server on port 8956
```

## Playtest path (not in the player UI)

- `?reef=N` jumps straight into reef N; `?unlock=1` unlocks all reefs.

## Known limits (v0.2.2)

- Air pockets and vent eruptions are sim-tested but locked in the UI by design (M4 unlocks them); reefs 4–12 plant their seeds (cold chimneys, sealed pocket nooks).
- Pearl beds carry a coral-amber cell marker so the exact grid cell reads in the isometric view (M1 playtest fix); v0.2.2 adds the diver cell ring, floor grid and wall cutaway for single-cell corridors.

## License

MIT — see [LICENSE](LICENSE).
