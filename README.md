# Cinder Reef

A 3D deep-sea vent-field pearl-diver puzzle built with Three.js. Step the diver one cell per tap across a basalt reef, gather every pearl, and return to the dive bell before your air runs out. Reading the reef is the skill.

**Status: v0.1.0 — M1 core, live and playtested FUN GO** (repo created, Pages deployed, all 3 reefs cleared by hand with taps only on the live site, 2026-12-05). Play live: https://namdev-muse.github.io/cinder-reef/ · Local play: `npm run serve` (port 8956), then open the printed URL.

![Cinder Reef menu — the demo diver at work behind the panels](docs/screenshots/menu-1280x720.png)

![Reef gameplay — stepping the diver across the basalt reef](docs/screenshots/gameplay-1280x720.png)

3 hand-crafted reefs with solver-certified pars in a strictly increasing difficulty curve (par 14 → 28 → 36), a live animated menu (a demo diver steps the solver route behind the panels), full feedback bundles for every event (step swish / pearl-gather chime + glint / basalt-vs-off-reef denials that always name their reason / clear bell / out-of-air fail / restart — gathered pearls sit in the diver's net, the bell lamp brightens when the last pearl is gathered), Web Audio SFX + generative trench music that lifts as pearls are gathered, particles / trauma shake / hit-stop, per-reef best scores with S/A/B clear ranks, accessibility toggles, and bot-verified sim rules. **Depth systems are seeded, not live:** air pockets (refill +6 air once per dive) and vent eruptions (per-reef schedules; standing on a vent at an eruption turn fails the dive) are defined and unit-tested in `physics.js` but locked in the UI as "?" chips — M4 unlocks them.

## How to play

- **Step one cell per tap** — arrow keys / WASD, the brass step buttons, or click a cell next to the diver. Discrete taps only, never holds. Every successful step costs **1 air**.
- **Stepping onto a pearl bed gathers the pearl** into the diver's net. Gather **every pearl**, then step back onto the **dive bell** to surface and clear the reef. The bell lamp brightens when the last pearl is gathered.
- Basalt rock blocks a step — denied steps cost nothing and always name the reason ("Basalt", "Off the reef"). There is **no route preview**: reading the reef is the skill. Restart is instant with full air — failure is cheap.
- Score: 1000 for the clear + 500 per pearl + 50 per air left over. Best score and rank (S within 2 steps of par · A within 8 · B any other clear) are saved per reef; clearing unlocks the next.

## Reefs (3)

| # | Reef | Pearls | Par steps | Budget (air) | Identity |
|---|------|--------|-----------|--------------|----------|
| 1 | First Descent | 1 | 14 | 23 | Teaching reef — one pearl out-and-back around a basalt alcove that dead-ends |
| 2 | Basalt Bend | 2 | 28 | 37 | Two pearl beds split by a basalt wall; route around the rock (cold vent + pocket seeds drawn) |
| 3 | The Cinder Field | 3 | 36 | 45 | Three pearl beds among the chimneys; ordering matters |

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
npm run bot           # anti-slop gates: solver clears all 3 reefs in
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

## Known limits (v0.1.0)

- **No human FUN playtest yet** — bots + headless checks only; the first milestone run owns the live playtest.
- Air pockets and vent eruptions are sim-tested but locked in the UI by design (M4 unlocks them).
- Not deployed; no GitHub repo yet.

## License

MIT — see [LICENSE](LICENSE).
