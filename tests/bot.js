// Cinder Reef v0.2.0 — bot harness (anti-slop gates).
// Run: node tests/bot.js
//
// Gates:
//  - Decision bot (BFS solver over diver + pearl mask + pocket mask
//    + vent phase, replayed through the public step() hook) clears
//    every reef within budget, in exactly parSteps.
//  - No-input bot loses every reef (starting state unwon).
//  - Greedy nearest-pearl bot loses every reef: it steps toward the
//    nearest ungathered pearl (then the bell) by Manhattan distance
//    and falls for the basalt alcoves/walls — reading the reef is
//    the skill, beelining is not.
//  - Spam bots lose every reef: one fixed direction forever.
//  - Random-step bot (uniform random direction each step, 50 seeds
//    per reef) wins 0/50 on every reef: budgets sit at par+9 so
//    flailing spends the air before luck can gather every pearl and
//    surface (verified 0/50 per reef during M1 tuning).
import { REEFS, startRun, step, solve, mulberry32 } from '../physics.js';

let failed = 0;
function check(name, cond, extra) {
  if (cond) console.log('  PASS ' + name);
  else { failed++; console.error('  FAIL ' + name + (extra !== undefined ? ' — ' + extra : '')); }
}

const GUARD = 10000;

// Greedy nearest-pearl bot: target the nearest ungathered pearl by
// Manhattan distance (the bell once all are gathered); step along
// the larger axis first, then the other axis, then any direction.
function greedyRun(reef) {
  const run = startRun(reef.id);
  let guard = 0;
  while (run.phase === 'playing' && guard++ < GUARD) {
    let target = reef.bell;
    let bd = Infinity;
    reef.pearlStarts.forEach((p, i) => {
      if (run.gatheredMask & (1 << i)) return;
      const d = Math.abs(p.x - run.diver.x) + Math.abs(p.y - run.diver.y);
      if (d < bd) { bd = d; target = p; }
    });
    const dx = target.x - run.diver.x;
    const dy = target.y - run.diver.y;
    const order = [];
    if (Math.abs(dx) >= Math.abs(dy)) {
      if (dx) order.push(dx > 0 ? 1 : 3);
      if (dy) order.push(dy > 0 ? 2 : 0);
    } else {
      if (dy) order.push(dy > 0 ? 2 : 0);
      if (dx) order.push(dx > 0 ? 1 : 3);
    }
    order.push(0, 1, 2, 3);
    let moved = false;
    for (const d of order) {
      if (step(run, d)) { moved = true; break; }
    }
    if (!moved) break;
  }
  return run;
}

for (const reef of REEFS) {
  const sol = solve(reef);
  check(`reef ${reef.id} ${reef.name}: solver finds a solution`, sol !== null);
  if (sol) {
    const run = startRun(reef.id);
    for (const d of sol.path) step(run, d);
    check(`reef ${reef.id}: decision bot clears within budget`,
      run.phase === 'won' && run.steps <= reef.budget,
      `phase=${run.phase} steps=${run.steps}/${reef.budget}`);
    check(`reef ${reef.id}: decision bot steps == parSteps (${reef.parSteps})`,
      sol.steps === reef.parSteps && run.steps === reef.parSteps,
      `solver=${sol.steps} replayed=${run.steps}`);
  }

  const idle = startRun(reef.id);
  check(`reef ${reef.id}: no-input bot loses`, idle.phase !== 'won');

  const greedy = greedyRun(reef);
  check(`reef ${reef.id}: greedy nearest-pearl bot loses`, greedy.phase !== 'won',
    `phase=${greedy.phase} gathered=${greedy.gatheredCount}/${reef.pearlStarts.length} steps=${greedy.steps}`);

  for (let d = 0; d < 4; d++) {
    const spam = startRun(reef.id);
    let guard = 0;
    while (spam.phase === 'playing' && guard++ < GUARD) step(spam, d);
    check(`reef ${reef.id}: spam-direction-${d} bot loses`, spam.phase !== 'won', `phase=${spam.phase}`);
  }

  let wins = 0;
  const SEEDS = 50;
  for (let s = 0; s < SEEDS; s++) {
    const rng = mulberry32(1000 + reef.id * 101 + s);
    const run = startRun(reef.id);
    let guard = 0;
    while (run.phase === 'playing' && guard++ < GUARD) {
      step(run, Math.floor(rng() * 4));
    }
    if (run.phase === 'won') wins++;
  }
  check(`reef ${reef.id}: random-step bot wins 0/${SEEDS}`, wins === 0, `wins=${wins}`);
}

if (failed > 0) { console.error(`bot: ${failed} failure(s)`); process.exit(1); }
console.log('bot: all gates pass');
