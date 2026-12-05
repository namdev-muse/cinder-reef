# Cinder Reef — devlog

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
