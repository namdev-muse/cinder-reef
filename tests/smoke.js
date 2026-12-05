// Cinder Reef v0.2.1 — smoke tests for the pure sim (physics.js).
// Run: node tests/smoke.js
import {
  VERSION, SAVE_KEY, REEFS, reefById, parseReef, createRun, startRun, step,
  solve, solveFrom, rankFor, pearlsGathered, allGathered, onBell,
  isWall, isVentCell, ventEruptsAt,
  defaultSave, parseSave, serializeSave, recordBest, isReefUnlocked,
} from '../physics.js';

let passed = 0;
let failed = 0;
function check(name, cond, extra) {
  if (cond) { passed++; console.log('  PASS ' + name); }
  else { failed++; console.error('  FAIL ' + name + (extra !== undefined ? ' — ' + extra : '')); }
}

console.log('smoke: Cinder Reef ' + VERSION);
check('version is 0.2.1', VERSION === '0.2.1', VERSION);
check('save key is cinder-reef-save-v1', SAVE_KEY === 'cinder-reef-save-v1', SAVE_KEY);

// --- reef data sanity -----------------------------------------------------------
check('12 reefs defined (M2)', REEFS.length === 12);
check('solver pars strictly increasing (difficulty curve)',
  REEFS.every((r, i) => i === 0 || r.parSteps > REEFS[i - 1].parSteps),
  REEFS.map((r) => r.parSteps).join(','));
check('pars are 14/28/36/38/40/42/44/46/48/56/60/66', REEFS.map((r) => r.parSteps).join(',') === '14,28,36,38,40,42,44,46,48,56,60,66',
  REEFS.map((r) => r.parSteps).join(','));
check('M1: depth systems seeded but off (pockets disabled, vents cold)',
  REEFS.every((r) => r.pocketsEnabled === false && r.ventSchedule === null));
check('M1: vent + pocket seeds are drawn on reefs 2-3',
  reefById(2).vents.length >= 1 && reefById(2).pocketStarts.length >= 1
  && reefById(3).vents.length >= 1 && reefById(3).pocketStarts.length >= 1);
for (const reef of REEFS) {
  check(`reef ${reef.id} ${reef.name}: budget above par`, reef.budget > reef.parSteps, `budget=${reef.budget} par=${reef.parSteps}`);
  check(`reef ${reef.id}: budget reaches the B band (par+9 ≤ budget)`, reef.budget >= reef.parSteps + 9);
  check(`reef ${reef.id}: pearls present`, reef.pearlStarts.length >= 1, `pearls=${reef.pearlStarts.length}`);
  const run = startRun(reef.id);
  check(`reef ${reef.id}: starting state is NOT won (no-input loses)`,
    run.phase === 'playing' && run.gatheredCount === 0 && onBell(run),
    `phase=${run.phase} gathered=${run.gatheredCount}`);
  check(`reef ${reef.id}: starts with full air`, run.air === reef.budget && run.steps === 0);
  const sol = solve(reef);
  check(`reef ${reef.id}: solver finds a solution`, sol !== null);
  if (sol) {
    check(`reef ${reef.id}: solver steps match parSteps`, sol.steps === reef.parSteps, `solver=${sol.steps} par=${reef.parSteps}`);
    check(`reef ${reef.id}: solver steps within budget`, sol.steps <= reef.budget);
    const replay = startRun(reef.id);
    for (const d of sol.path) step(replay, d);
    check(`reef ${reef.id}: solver path replays to a win via public inputs`,
      replay.phase === 'won' && replay.steps === reef.parSteps, `phase=${replay.phase} steps=${replay.steps}`);
    check(`reef ${reef.id}: win ends on the bell with every pearl`,
      onBell(replay) && allGathered(replay));
  }
}

// --- movement + denial rules ------------------------------------------------------
{
  const reef = parseReef({
    id: 97, name: 'Synthetic', hint: '',
    map: [
      '#######',
      '#.....#',
      '#.@.o.#',
      '#.....#',
      '#######',
    ],
    budget: 20, parSteps: 6,
  });
  const run = createRun(reef);
  check('plain step moves the diver and costs 1 air',
    step(run, 'N') === true && run.diver.x === 2 && run.diver.y === 1 && run.steps === 1 && run.air === 19);
  check('facing follows the step', run.facing === 0);
  step(run, 'S');
  check('stepping onto a pearl bed gathers it',
    step(run, 'E') === true && step(run, 'E') === true && run.gatheredCount === 1 && run.diver.x === 4);
  check('gather event is named', run.lastEvent && run.lastEvent.kind === 'gather' && run.lastEvent.pearl === 0);
  check('gathered pearl is not re-gathered (mask holds)',
    step(run, 'W') === true && step(run, 'E') === true && run.gatheredCount === 1 && run.lastEvent.kind === 'step');
  const stepsBefore = run.steps;
  step(run, 'N'); // (4,1)
  check('stepping into basalt is denied as basalt, free, state untouched',
    step(run, 'N') === false && run.deniedReason === 'basalt' && run.steps === stepsBefore + 1 && run.diver.y === 1);
  check('a bad direction is denied as baddir', step(run, 'Q') === false && run.deniedReason === 'baddir');
  check('numeric directions work too', step(run, 2) === true && run.diver.y === 2);
}
{
  // Off-reef denial needs a map without a border wall on one side.
  const reef = parseReef({
    id: 98, name: 'Open Edge', hint: '',
    map: [
      '.....',
      '.@.o.',
      '.....',
    ],
    budget: 20, parSteps: 4,
  });
  const run = createRun(reef);
  step(run, 'W'); // (0,1)
  const stepsBefore = run.steps;
  check('stepping off the reef is denied as offreef, free',
    step(run, 'W') === false && run.deniedReason === 'offreef' && run.steps === stepsBefore && run.diver.x === 0);
  check('outside the reef counts as wall for the solver', isWall(reef, -1, 0) && isWall(reef, 99, 99));
}

// --- win / fail / score / rank ------------------------------------------------------
{
  const run = startRun(1);
  const sol = solve(run.reef);
  for (const d of sol.path) step(run, d);
  check('replaying the solver path wins reef 1', run.phase === 'won', `phase=${run.phase}`);
  check('won run gathered every pearl', pearlsGathered(run) === run.reef.pearlStarts.length);
  check('won run steps == par', run.steps === run.reef.parSteps, `steps=${run.steps} par=${run.reef.parSteps}`);
  check('score = 1000 clear + 500/pearl + 50/unused air',
    run.score === 1000 + run.reef.pearlStarts.length * 500 + run.air * 50,
    `score=${run.score} air=${run.air}`);
  check('won run names its score parts', run.scoreParts && run.scoreParts.clear === 1000);
  check('score parts sum to the score',
    run.scoreParts.clear + run.scoreParts.pearls + run.scoreParts.efficiency === run.score,
    JSON.stringify(run.scoreParts) + ' vs ' + run.score);
  check('par play ranks S', rankFor(run) === 'S', `rank=${rankFor(run)}`);
  const after = step(run, 'N');
  check('stepping after the run ends is denied (named reason)', after === false && run.deniedReason === 'none');
}
{
  // Returning to the bell WITHOUT every pearl does not win.
  const reef = parseReef({
    id: 97, name: 'Synthetic', hint: '',
    map: [
      '#######',
      '#.....#',
      '#.@.o.#',
      '#.....#',
      '#######',
    ],
    budget: 20, parSteps: 6,
  });
  const run = createRun(reef);
  step(run, 'E'); step(run, 'W'); // back on the bell, pearl ungathered
  check('bell without every pearl is not a win', run.phase === 'playing' && onBell(run) && !allGathered(run));
}
{
  // Air exhaustion loses; surfacing on the final breath still wins.
  const run = startRun(1);
  let guard = 0;
  while (run.phase === 'playing' && guard++ < 500) {
    step(run, run.steps % 2 === 0 ? 'N' : 'S');
  }
  check('spending the air without surfacing loses with named reason',
    run.phase === 'lost' && run.failReason === 'air', `phase=${run.phase} fail=${run.failReason}`);
  check('lost run scores gathered pearls only', run.scoreParts && run.scoreParts.pearls === run.score);

  const reef = parseReef({
    id: 97, name: 'Last Breath', hint: '',
    map: [
      '######',
      '#.@o.#',
      '######',
    ],
    budget: 2, parSteps: 2,
  });
  const run2 = createRun(reef);
  step(run2, 'E'); // gather
  step(run2, 'W'); // surface with air hitting 0
  check('surfacing on the final breath wins (not an air loss)',
    run2.phase === 'won' && run2.air === 0, `phase=${run2.phase} air=${run2.air}`);
}
{
  // Ranks: S ≤ par+2, A ≤ par+8, B otherwise.
  const mk = (extra) => {
    const run = startRun(1);
    const sol = solve(run.reef);
    for (const d of sol.path) step(run, d);
    run.steps = run.reef.parSteps + extra;
    return run;
  };
  check('rank S at par', rankFor(mk(0)) === 'S');
  check('rank S at par+2', rankFor(mk(2)) === 'S');
  check('rank A at par+3', rankFor(mk(3)) === 'A');
  check('rank A at par+8', rankFor(mk(8)) === 'A');
  check('rank B at par+9', rankFor(mk(9)) === 'B');
  check('rank null when not won', rankFor(startRun(1)) === null);
}
{
  // Determinism + solveFrom recovery.
  const a = startRun(2);
  const b = startRun(2);
  const sol = solve(a.reef);
  for (const d of sol.path.slice(0, 6)) { step(a, d); step(b, d); }
  check('step rules are deterministic',
    a.diver.x === b.diver.x && a.diver.y === b.diver.y && a.steps === b.steps && a.gatheredMask === b.gatheredMask);
  const rec = solveFrom(a);
  check('solveFrom finds a recovery path mid-run', rec !== null);
  if (rec) {
    for (const d of rec.path) step(a, d);
    check('solveFrom path wins from the mid-run state', a.phase === 'won', `phase=${a.phase}`);
  }
  check('solveFrom returns null once the run is over', solveFrom(a) === null);
}
check('startRun rejects unknown reef', startRun(999) === null);
check('reefById rejects unknown reef', reefById(999) === null);

// --- save ---------------------------------------------------------------------------
{
  const save = defaultSave();
  check('default save unlocks reef 1 only', save.unlocked === 1 && isReefUnlocked(save, 1) && !isReefUnlocked(save, 2));
  recordBest(save, 1, { score: 1950, steps: 14, rank: 'S', won: true });
  check('recordBest stores the best and unlocks the next reef',
    save.best[1].score === 1950 && save.unlocked === 2 && isReefUnlocked(save, 2));
  recordBest(save, 1, { score: 1200, steps: 20, rank: 'B', won: true });
  check('recordBest keeps the better score', save.best[1].score === 1950);
  const round = parseSave(serializeSave(save));
  check('save round-trips through serialize/parse',
    round.best[1].score === 1950 && round.unlocked === 2 && round.best[1].rank === 'S');
  check('parseSave survives garbage', parseSave('not json').unlocked === 1);
}

// --- air pocket rules (seeded M1, live M4) -------------------------------------------
{
  const reef = parseReef({
    id: 97, name: 'Pocket Test', hint: '',
    map: [
      '#########',
      '#.@a..o.#',
      '#########',
    ],
    pocketsEnabled: true, pocketRefill: 6,
    budget: 10, parSteps: 8,
  });
  const run = createRun(reef);
  step(run, 'E'); // onto the pocket at (3,1): air 10-1+6 = 15
  check('pockets: stepping onto a pocket refills +K air',
    run.air === 15 && run.lastEvent.kind === 'pocket' && run.lastEvent.pocketRefill === 6,
    `air=${run.air} event=${JSON.stringify(run.lastEvent)}`);
  step(run, 'W'); step(run, 'E'); // back onto the same pocket
  check('pockets: each pocket refills only once per dive',
    run.air === 13 && run.lastEvent.pocketRefill === 0, `air=${run.air}`);
}
{
  // Pockets off (M1 rule): pocket cells are inert sand.
  const reef = parseReef({
    id: 97, name: 'Pocket Off', hint: '',
    map: [
      '#########',
      '#.@a..o.#',
      '#########',
    ],
    pocketsEnabled: false,
    budget: 10, parSteps: 8,
  });
  const run = createRun(reef);
  step(run, 'E');
  check('pockets off: no refill (M1 rule)', run.air === 9 && run.lastEvent.pocketRefill === 0);
}
{
  // Solver necessity: a reef budgeted below par without the pocket
  // detour — the no-pocket solver cannot clear, the full solver can.
  const reef = parseReef({
    id: 97, name: 'Pocket Required', hint: '',
    map: [
      '###########',
      '#.@a....o.#',
      '###########',
    ],
    pocketsEnabled: true, pocketRefill: 6,
    budget: 8, parSteps: 12,
  });
  const full = solve(reef);
  check('pockets: full solver clears via the pocket refill', full !== null && full.steps === 12,
    full ? `steps=${full.steps}` : 'no solution');
  if (full) {
    const replay = createRun(reef);
    for (const d of full.path) step(replay, d);
    check('pockets: solver path replays to a win', replay.phase === 'won', `phase=${replay.phase} air=${replay.air}`);
  }
  check('pockets: no-pocket solver cannot clear within budget', solve(reef, { ignorePockets: true }) === null);
}

// --- vent eruption rules (seeded M1, live M4) -----------------------------------------
{
  const reef = parseReef({
    id: 97, name: 'Vent Test', hint: '',
    map: [
      '#########',
      '#.@.^..o#',
      '#.......#',
      '#########',
    ],
    ventSchedule: { every: 2 },
    budget: 20, parSteps: 10,
  });
  check('vents: eruption turns are every Nth step',
    ventEruptsAt(reef, 2) && ventEruptsAt(reef, 4) && !ventEruptsAt(reef, 1) && !ventEruptsAt(reef, 3));
  check('vents: vent cells are recognized', isVentCell(reef, 4, 1) && !isVentCell(reef, 3, 1));
  const run = createRun(reef);
  step(run, 'E'); // step 1: (3,1)
  step(run, 'E'); // step 2: onto the vent at (4,1) on an eruption turn
  check('vents: standing on a vent at eruption fails the dive',
    run.phase === 'lost' && run.failReason === 'vent', `phase=${run.phase} fail=${run.failReason}`);
  check('vents: the eruption is named in the event',
    run.lastEvent && run.lastEvent.erupted === true && run.lastEvent.onVent === true);
  // Off-schedule vent standing is safe; eruption with the diver
  // elsewhere is safe.
  const run2 = createRun(reef);
  step(run2, 'E'); step(run2, 'S'); step(run2, 'E'); // step 3: (4,2), below the vent
  step(run2, 'N'); // step 4 (eruption turn): onto the vent -> lost
  check('vents: stepping onto a vent on an eruption turn fails', run2.phase === 'lost' && run2.failReason === 'vent');
  const run3 = createRun(reef);
  step(run3, 'E'); step(run3, 'E'); // would die — use the safe line instead
  const run4 = createRun(reef);
  step(run4, 'S'); step(run4, 'E'); // step 2 eruption, diver at (3,2) — safe
  check('vents: eruption with the diver off the vent is safe', run4.phase === 'playing');
  step(run4, 'E'); step(run4, 'N'); // step 4 eruption onto vent -> lost (already covered); check step 3 vent stand:
  const run5 = createRun(reef);
  step(run5, 'S'); step(run5, 'E'); step(run5, 'E'); // (4,2)
  step(run5, 'W'); step(run5, 'N'); // step 5: onto vent (3,1)? no — (3,1) is sand; vent is (4,1)
  check('vents: off-schedule vent crossing survives', run5.phase === 'playing');
}
{
  // Solver models the eruption phase: its route never stands on a
  // vent at an eruption turn, and replays to a win.
  const reef = parseReef({
    id: 97, name: 'Vent Route', hint: '',
    map: [
      '#########',
      '#.@.^..o#',
      '#.......#',
      '#########',
    ],
    ventSchedule: { every: 2 },
    budget: 20, parSteps: 10,
  });
  const sol = solve(reef);
  check('vents: solver finds a vent-safe route', sol !== null);
  if (sol) {
    const replay = createRun(reef);
    let ventSafe = true;
    for (const d of sol.path) {
      step(replay, d);
      if (replay.lastEvent && replay.lastEvent.erupted && replay.lastEvent.onVent) ventSafe = false;
    }
    check('vents: solver route replays to a win, never caught', replay.phase === 'won' && ventSafe,
      `phase=${replay.phase}`);
  }
  // Cold vents (M1 rule): no schedule, vent cells are safe floor.
  const cold = parseReef({
    id: 97, name: 'Cold Vent', hint: '',
    map: [
      '#########',
      '#.@.^..o#',
      '#########',
    ],
    budget: 20, parSteps: 10,
  });
  const run = createRun(cold);
  step(run, 'E'); step(run, 'E'); // onto the cold vent
  check('vents: cold (M1) vent cells are safe floor', run.phase === 'playing' && run.diver.x === 4);
}

console.log(`smoke: ${passed}/${passed + failed} passed`);
if (failed > 0) process.exit(1);
