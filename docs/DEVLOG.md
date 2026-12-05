# Cinder Reef — devlog

## v0.2.2 — Reef 12 legibility pass (2026-12-05, live; M2 gate re-test)

The v0.2.1 re-playtest left one reef unreadable: Reef 12's NE pearl is reached up a single-cell east column (wall west, border east) where the diver was occluded and floor vs wall-top read ambiguous — solver par 66 says solvable, hands said unreadable. v0.2.2 changes only presentation, never the sim (pars, budgets and bot gates untouched — smoke 182/182, bot all gates): basalt walls between the camera and the diver fade to 15% (cutaway, asserted live via `feel().fadedWalls`), a pulsing brass ring marks the diver's own cell, faint floor grid lines make columns countable, the camera steepens further on reefs ≥15 cells wide, and the dive bell fades while the diver stands in it at spawn. Reef 12 start/east-column/top-row screenshots inspected by eye: the east slot and top row now read. Live re-playtest of Reef 12 decides the M2 spread gate.

## v0.2.1 — M2 readability patch (2026-12-05, live; spread gate held)

The v0.2.0 live playtest cleared Reef 4 (FUN GO) but not Reefs 9/12 — tall basalt cubes occluded corridor floors and pearl pockets. v0.2.1 lowers the ridges, steepens the camera, raises air on reefs 9–12 to par+15 (anti-slop gates re-verified: random 0/50, greedy still fails), and clears stale toasts on end screens. Re-playtest on live v0.2.1: Reef 6 cleared at par (Score 3450, RANK S, FUN GO) and Reef 9 cleared in two independent sessions (48–54 steps, RANK S/A, FUN GO) — the occlusion fix works. Reef 12 still not cleared in 3 attempts (best 5/6 pearls): the NE pearl's entry up the single-cell east column is hard to read in 3D (diver occluded, floor vs wall-top ambiguous), even though the solver certifies par 66 — readability, not solvability. M2's spread gate stays held; a wall-cutaway / east-column legibility pass + re-playtest is next. No v1.0.0 until the spread plays fun by hand.

## v0.2.0 — M2 reef craft (2026-12-05, live)

Twelve reefs now, solver pars strictly increasing (14/28/36/38/40/42/44/46/48/56/60/66, budgets par+9). The nine new reefs each carry their own identity — chimney fields, a long vent crossing, dead-end alcoves, a silt maze, terraced stairs, a basalt spiral, pocket nooks, the black-smoker field, and the six-pearl Cinder Throne — and plant the M4 depth-system seeds (cold vent chimneys, sealed air-pocket nooks) while the stepping core stays clean. Bot gates hold on all 12: the solver clears each in exactly par; random-step (0/50), greedy nearest-pearl, spam-direction and no-input bots fail everywhere. Also fixed the M1 playtest note: pearl beds now sit on a coral-amber cell marker so the exact grid cell reads in the isometric view.

## v0.1.0 — M1 core (2026-12-05, live)

First build of Cinder Reef, game #27 in the sprint chain (first 3D game of the next loop). Built locally by the Kilnkeeper finale run; repo `namdev-muse/cinder-reef` created, Pages deployed, and live FUN playtest passed at the first milestone run (2026-12-05): all 3 reefs cleared by hand with taps only (Reef 1: 22 steps, Score 1550, RANK A; Reef 2: 28 steps at par, Score 2450, RANK S; Reef 3: 44 steps, Score 2550, RANK A). Tap-only input confirmed playable. Playtest note for M2/M3: the isometric view makes a pearl's exact grid cell slightly ambiguous — add a cell highlight under pearl beds.

**The game**: 3D deep-sea vent-field pearl-diver puzzle. Step the diver one cell per tap across a basalt reef (rock walls, sand floor, pearl beds, vent chimneys, air pockets, one brass dive bell), gather every pearl, and step back onto the bell before the air runs out. Reading the reef is the skill. Score: 1000 clear + 500/pearl + 50/air left; best + S/A/B rank saved per reef.

**What's in M1**:
- Pure deterministic sim (`physics.js`): step/gather/return rules, named denials (basalt / off-reef / baddir — cost 0, never silent), air budget, score/ranks, save key `cinder-reef-save-v1`. Exact BFS solver over (diver cell, pearl mask, pocket mask, vent phase) certifying par: First Descent par 14, Basalt Bend par 28, The Cinder Field par 36; budgets par+9.
- Depth systems seeded + unit-tested, locked in UI: air pockets (refill +6 air once per pocket per dive; a pocket-required synthetic reef proves the no-pocket solver cannot clear) and vent eruptions (per-reef schedule; standing on a vent at an eruption turn fails the dive; solver routes vent-safe). M1 reefs run pockets-off / vents-cold so the core teaches clean; "?" chips name their locks.
- 3 hand-crafted reefs with distinct identities (one-pearl teaching out-and-back around a dead-end alcove → basalt wall routing with 2 pearls → 3-pearl ordering among the chimneys).
- Live 3D menu with a demo diver stepping the solver route behind the panels, screen stack (menu / reefs / how to play / settings / pause / complete / game over), depth-gauge HUD (air biggest, pearl pips, score, time), locked "?" chips.
- Authored forms: brass-helmet diver with porthole + pearl net (gathered pearls appear in the net), brass dive bell with lamp that brightens when every pearl is gathered, pearl beds with glowing pearls, black-smoker chimneys, procedural basalt/sand canvas textures, marine snow, god rays, distant chimneys, ACES tone mapping, shadow-casting key light, fog for depth only. Custom riveted brass-porthole UI kit — no generic defaults, no neon.
- Feedback bundles per event (sound/particles/shake/flash/pop/hit-stop), Web Audio synth (step swish, gather chime, denied clunk, clear bell, fail) + generative music lifting with pearls gathered, accessibility toggles.
- Tests: smoke, bot anti-slop gates, headless render check (real key/button/click steps, solver clear of reef 1 at par), size-sweep screenshots.

**Design rules kept**: NO route preview or next-step oracle of any kind (Orbit lesson) — feedback shows where things are, never where they should go. Discrete taps only, never holds (Tide/Cycle lessons). Every denied step names its reason (Tide lesson).

**Gates (local)**: see `hidden_files/milestone-M1.md` in the sprint workspace for counts — smoke, solver-at-par, random 0/50, greedy/no-input/spam fail everywhere, render check + size sweep.

**Honest limits**: no human hand has played this yet. The FUN verdict rests on the solver + eye-checks until the first milestone live playtest. Watch in that playtest: whether cell tapping reads clearly at a glance in 3D, and whether the alcove on reef 1 teaches reading-the-reef without frustrating.
