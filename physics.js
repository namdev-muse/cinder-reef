// Cinder Reef v0.2.0 — pure simulation core (no DOM, no Three.js).
//
// A 3D deep-sea vent-field pearl-diver puzzle. The ONE verb: STEP.
// The diver steps one cell per tap (step buttons / WASD / arrow keys
// / click an adjacent cell — all discrete taps, never holds, so
// tap-only playtest tooling can genuinely play it). Stepping onto a
// pearl bed gathers that pearl. Gather every pearl and step back
// onto the dive bell before the air runs out to clear the reef.
// Reading the reef is the skill.
//
// Feedback shows where things ARE — gathered pearls sit in the
// diver's net, the bell lamp brightens when every pearl is
// gathered — never where they should go. There is no route preview,
// no "go this way" hint, no next-step indicator (no oracle).
//
// Coordinates: grid cells (x east, y south, matching map rows).
// Directions: N=0, E=1, S=2, W=3 (clockwise).
//
// Deterministic: reefs are hand-built from fixed definitions; the
// step rules and the BFS solver give identical results for
// identical inputs. No Math.random anywhere in the sim.
//
// Depth systems (seeded at M1, LIVE from M4):
//  (a) Air pockets — pocket cells on the floor refill +K air when
//      stepped on, each pocket once per dive (K = reef.pocketRefill,
//      default 6). M1 reefs run with pocketsEnabled=false (pocket
//      cells are inert sand drawn as seeds) so the stepping core is
//      taught clean; the rule is defined + unit-tested here.
//  (b) Vent eruptions — vent chimney cells with a per-reef eruption
//      schedule { every }: after every Nth successful step, every
//      vent cell erupts. If the diver is standing on a vent cell at
//      the eruption moment (including having just stepped onto it),
//      the dive fails (failReason 'vent'). M1 reefs run with
//      ventSchedule=null (chimneys drawn cold) so they play clean;
//      the rule is defined + unit-tested here, and the solver models
//      the eruption phase exactly.
// The systems interact (M4): pocket routing changes arrival timing
// at vents; vent timing changes which pearl order is affordable.

export const VERSION = '0.2.0';
export const SAVE_KEY = 'cinder-reef-save-v1';

export const DIRS = [
  { name: 'N', x: 0, y: -1 },
  { name: 'E', x: 1, y: 0 },
  { name: 'S', x: 0, y: 1 },
  { name: 'W', x: -1, y: 0 },
];
export const DIR_BY_NAME = { N: 0, E: 1, S: 2, W: 3 };
export const DEFAULT_POCKET_REFILL = 6;

export const SCORE = { clear: 1000, pearl: 500, airBonus: 50 };

export function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------------------------------------------------------------- reefs
// Reefs are authored as ASCII maps so the reef reads at a glance:
//   '#' basalt rock   '.' sand   '@' diver start / dive bell
//   'o' pearl bed   '^' vent chimney (cold in M1)   'a' air pocket
// parSteps is certified by the BFS solver below (tests/bot.js
// replays it through the public step() hook); budget = par + slack,
// tuned so a random-step bot clears 0/50 on every reef (the
// anti-slop gate outranks convenience — Windward Ledger M1 lesson).

export function parseReef(def) {
  const rows = def.map.length;
  const cols = def.map[0].length;
  const walls = [];
  const diver = { x: 0, y: 0 };
  const pearls = [];
  const vents = [];
  const pockets = [];
  for (let y = 0; y < rows; y++) {
    if (def.map[y].length !== cols) throw new Error(`reef ${def.id}: ragged map row ${y}`);
    const row = [];
    for (let x = 0; x < cols; x++) {
      const ch = def.map[y][x];
      row.push(ch === '#');
      if (ch === '@') { diver.x = x; diver.y = y; }
      else if (ch === 'o') pearls.push({ x, y });
      else if (ch === '^') vents.push({ x, y });
      else if (ch === 'a') pockets.push({ x, y });
    }
    walls.push(row);
  }
  return {
    ...def,
    cols,
    rows,
    walls,
    diverStart: diver,
    bell: { ...diver },
    pearlStarts: pearls,
    vents,
    pocketStarts: pockets,
    pocketsEnabled: !!def.pocketsEnabled,
    pocketRefill: def.pocketRefill ?? DEFAULT_POCKET_REFILL,
    ventSchedule: def.ventSchedule || null, // null | { every }
  };
}

export const REEFS = [
  parseReef({
    id: 1,
    name: 'First Descent',
    hint: 'Step to the pearl bed to gather it, then step back to the bell before your air runs out. Mind the basalt alcove — it dead-ends.',
    map: [
      '#########',
      '#......o#',
      '#..###..#',
      '#.@.#.#.#',
      '#...#.#.#',
      '#.......#',
      '#########',
    ],
    budget: 23, parSteps: 14,
  }),
  parseReef({
    id: 2,
    name: 'Basalt Bend',
    hint: 'Two pearl beds and a basalt wall between them. Route around the rock — the short way is walled off.',
    map: [
      '##########',
      '#o...#...#',
      '#....#..o#',
      '#.@..#...#',
      '#....#^..#',
      '#..a.....#',
      '##########',
    ],
    budget: 37, parSteps: 28,
  }),
  parseReef({
    id: 3,
    name: 'The Cinder Field',
    hint: 'Three pearl beds among the chimneys. Order matters — plan the loop that brings you home.',
    map: [
      '###########',
      '#o....#..o#',
      '#..^..#...#',
      '#.@...#^..#',
      '#.....#...#',
      '#..a..#..o#',
      '#.........#',
      '###########',
    ],
    budget: 45, parSteps: 36,
  }),
  parseReef({
    id: 4,
    name: 'Ember Chimneys',
    hint: 'Three pearl beds among the chimneys. The chimneys are cold — for now. Route the loop, mind the dead-end rock.',
    map: [
      '############',
      '#o...^....o#',
      '#..#####.#.#',
      '#@.#.....#.#',
      '#..#.###.#.#',
      '#.^#...#...#',
      '#..#.#.#.###',
      '#....#.#..o#',
      '#..a.#.....#',
      '############',
    ],
    budget: 47, parSteps: 38,
  }),
  parseReef({
    id: 5,
    name: 'The Long Vent',
    hint: 'Four pearl beds and a long chimney crossing. Order the loop so the crossing only happens once.',
    map: [
      '##############',
      '#o.....^.....#',
      '#.#####.####.#',
      '#@....#.#..o.#',
      '#.###.#.#.##.#',
      '#...#...#....#',
      '#o..#.###.##.#',
      '#...#....^...#',
      '#..a....#..o.#',
      '##############',
    ],
    budget: 49, parSteps: 40,
  }),
  parseReef({
    id: 6,
    name: 'Coral Alcoves',
    hint: 'Four pearl beds tucked in alcoves. Every alcove dead-ends — enter, gather, back out clean.',
    map: [
      '############',
      '#o#....#..o#',
      '#.#.##.#.#.#',
      '#@..#..#.#.#',
      '#.###.##...#',
      '#....^#..#.#',
      '#..a..#..o.#',
      '#o.........#',
      '############',
    ],
    budget: 51, parSteps: 42,
  }),
  parseReef({
    id: 7,
    name: 'The Silt Maze',
    hint: 'Three pearl beds in silt corridors. The maze doubles back on itself — read the turns before you spend air.',
    map: [
      '#############',
      '#o....#.....#',
      '#.###.#.###.#',
      '#@..#.#.#o#.#',
      '#.##..#.#.#.#',
      '#.....#.#...#',
      '#.#####.###.#',
      '#..^....a.o.#',
      '#...........#',
      '#############',
    ],
    budget: 53, parSteps: 44,
  }),
  parseReef({
    id: 8,
    name: 'The Drowned Stair',
    hint: 'Four pearl beds on terraced rock. Climb the stair once, gather on the way, descend home.',
    map: [
      '###############',
      '#o....#.......#',
      '#.###.#.#####.#',
      '#@..#.#.#...#.#',
      '#.##..#.#.#o#.#',
      '#.....#.#.#.#.#',
      '#.#####...#...#',
      '#....#..###.#.#',
      '#..^.#......#.#',
      '#o...a....o...#',
      '###############',
    ],
    budget: 55, parSteps: 46,
  }),
  parseReef({
    id: 9,
    name: 'Basalt Spiral',
    hint: 'Four pearl beds in a basalt spiral. Walk the spiral in, gather at the heart, walk it back out.',
    map: [
      '#############',
      '#o..........#',
      '#.#########.#',
      '#.#o......#.#',
      '#.#.#####.#.#',
      '#.#.#...#.#.#',
      '#.#.#.#o#.#.#',
      '#@..#.#...#.#',
      '#...#..^a.o.#',
      '#############',
    ],
    budget: 57, parSteps: 48,
  }),
  parseReef({
    id: 10,
    name: 'Pocket Reef',
    hint: 'Five pearl beds among air-pocket nooks. The pockets are sealed — for now. Plan the long loop carefully.',
    map: [
      '##############',
      '#o..a....#..o#',
      '#.####.#.#.#.#',
      '#@#..#.#.#.#.#',
      '#.##.#...#.#.#',
      '#..#..####...#',
      '#o.#....^..#.#',
      '#..####.##.#.#',
      '#a....o....#o#',
      '##############',
    ],
    budget: 65, parSteps: 56,
  }),
  parseReef({
    id: 11,
    name: 'The Black Smokers',
    hint: 'Five pearl beds in the black-smoker field. Chimneys everywhere, none erupting — yet. Keep the loop tight.',
    map: [
      '###############',
      '#o.^...#....o.#',
      '#.###.#.#.###.#',
      '#@..#.#.#...#.#',
      '#.##..#..##.#.#',
      '#...^....#..#.#',
      '#o.####.#.#...#',
      '#....#..#..##.#',
      '#.^..#.a...#o.#',
      '#....#......o.#',
      '###############',
    ],
    budget: 69, parSteps: 60,
  }),
  parseReef({
    id: 12,
    name: 'Cinder Throne',
    hint: 'Six pearl beds around the cinder throne. The longest dive on the reef — every step counted, no wasted air.',
    map: [
      '################',
      '#o.....#......o#',
      '#.####.#.#####.#',
      '#@...#.#.....#.#',
      '#.##.#.#######.#',
      '#..#...^.....#.#',
      '#o.#.####.##.#.#',
      '##.#....#..#.#.#',
      '#.#####.##.#...#',
      '#a....o....^...#',
      '#.....o......o.#',
      '################',
    ],
    budget: 75, parSteps: 66,
  }),
];

export function reefById(id) {
  return REEFS.find((r) => r.id === id) || null;
}

// ---------------------------------------------------------------- grid helpers
export function inBounds(reef, x, y) {
  return x >= 0 && y >= 0 && x < reef.cols && y < reef.rows;
}

export function isWall(reef, x, y) {
  if (!inBounds(reef, x, y)) return true; // outside the reef is rock
  return reef.walls[y][x];
}

export function isOffReef(reef, x, y) {
  return !inBounds(reef, x, y);
}

function pearlIndexAt(reef, x, y) {
  for (let i = 0; i < reef.pearlStarts.length; i++) {
    if (reef.pearlStarts[i].x === x && reef.pearlStarts[i].y === y) return i;
  }
  return -1;
}

function pocketIndexAt(reef, x, y) {
  for (let i = 0; i < reef.pocketStarts.length; i++) {
    if (reef.pocketStarts[i].x === x && reef.pocketStarts[i].y === y) return i;
  }
  return -1;
}

export function isVentCell(reef, x, y) {
  return reef.vents.some((v) => v.x === x && v.y === y);
}

// True when the step count lands on an eruption turn.
export function ventEruptsAt(reef, steps) {
  const sched = reef.ventSchedule;
  return !!(sched && sched.every > 0 && steps > 0 && steps % sched.every === 0);
}

// ---------------------------------------------------------------- runs
export function createRun(reef) {
  const run = {
    reef,
    diver: { ...reef.diverStart },
    facing: 1, // E
    gatheredMask: 0,
    pocketMask: 0,
    steps: 0,
    air: reef.budget,
    time: 0,
    phase: 'playing', // 'playing' | 'won' | 'lost'
    failReason: null, // 'air' | 'vent'
    deniedReason: null, // 'basalt' | 'offreef' | 'none' | 'baddir'
    lastEvent: null, // { kind: 'step'|'gather'|'pocket'|'vent'|'bell', ... }
    gatheredCount: 0,
    score: 0,
    scoreParts: null,
  };
  refreshDerived(run);
  return run;
}

export function startRun(reefId) {
  const reef = reefById(reefId);
  if (!reef) return null;
  return createRun(reef);
}

function popcount(n) {
  let c = 0;
  while (n) { n &= n - 1; c++; }
  return c;
}

function refreshDerived(run) {
  run.gatheredCount = popcount(run.gatheredMask);
}

export function pearlsGathered(run) {
  return run.gatheredCount;
}

export function allGathered(run) {
  return run.reef.pearlStarts.length > 0
    && run.gatheredCount === run.reef.pearlStarts.length;
}

export function onBell(run) {
  return run.diver.x === run.reef.bell.x && run.diver.y === run.reef.bell.y;
}

export function finishScore(run) {
  if (run.phase === 'won') {
    const eff = Math.max(0, run.air) * SCORE.airBonus;
    run.scoreParts = {
      clear: SCORE.clear,
      pearls: run.gatheredCount * SCORE.pearl,
      efficiency: eff,
    };
    run.score = SCORE.clear + run.gatheredCount * SCORE.pearl + eff;
  } else {
    run.scoreParts = { pearls: run.gatheredCount * SCORE.pearl };
    run.score = run.gatheredCount * SCORE.pearl;
  }
  return run.score;
}

// Clear ranks by steps vs solver par: S ≤ par+2, A ≤ par+8, B otherwise.
export function rankFor(run) {
  if (run.phase !== 'won') return null;
  if (run.steps <= run.reef.parSteps + 2) return 'S';
  if (run.steps <= run.reef.parSteps + 8) return 'A';
  return 'B';
}

// One diver step in direction `dir` (0-3 or 'N'/'E'/'S'/'W').
//  - A successful step costs 1 air and moves one cell. Stepping
//    onto a pearl bed gathers that pearl; stepping onto a live air
//    pocket refills +K air (once per pocket per dive).
//  - Denied steps cost 0, change nothing, and NAME the reason:
//    'basalt' (rock ahead), 'offreef' (off the reef), 'none' (run
//    over), 'baddir' (not a direction). Never silence.
//  - After the step, vent eruptions resolve: on an eruption turn,
//    a diver standing on a vent cell loses the dive ('vent').
//  - Win: every pearl gathered AND diver back on the bell cell —
//    checked before the air fail, so surfacing on the last breath
//    still wins. Air fail: air reaches 0 without winning.
// Returns true when the step happened.
export function step(run, dir) {
  run.deniedReason = null;
  run.lastEvent = null;
  if (run.phase !== 'playing') { run.deniedReason = 'none'; return false; }
  const d = typeof dir === 'string' ? DIR_BY_NAME[dir] : dir;
  if (d === undefined || d === null || d < 0 || d > 3) { run.deniedReason = 'baddir'; return false; }
  const reef = run.reef;
  const nx = run.diver.x + DIRS[d].x;
  const ny = run.diver.y + DIRS[d].y;
  if (isOffReef(reef, nx, ny)) { run.deniedReason = 'offreef'; return false; }
  if (isWall(reef, nx, ny)) { run.deniedReason = 'basalt'; return false; }

  run.diver.x = nx;
  run.diver.y = ny;
  run.facing = d;
  run.steps++;
  run.air--;

  let gathered = -1;
  const pi = pearlIndexAt(reef, nx, ny);
  if (pi >= 0 && !(run.gatheredMask & (1 << pi))) {
    run.gatheredMask |= (1 << pi);
    gathered = pi;
  }

  let pocketRefill = 0;
  if (reef.pocketsEnabled) {
    const ki = pocketIndexAt(reef, nx, ny);
    if (ki >= 0 && !(run.pocketMask & (1 << ki))) {
      run.pocketMask |= (1 << ki);
      pocketRefill = reef.pocketRefill;
      run.air += pocketRefill;
    }
  }

  refreshDerived(run);
  const erupted = ventEruptsAt(reef, run.steps);
  const onVent = isVentCell(reef, nx, ny);
  const atBell = onBell(run);

  run.lastEvent = {
    kind: gathered >= 0 ? 'gather' : (pocketRefill > 0 ? 'pocket' : 'step'),
    dir: d,
    pearl: gathered,
    pocketRefill,
    erupted,
    onVent,
    atBell,
    allGathered: allGathered(run),
  };

  if (erupted && onVent) {
    run.phase = 'lost';
    run.failReason = 'vent';
    finishScore(run);
  } else if (allGathered(run) && atBell) {
    run.phase = 'won';
    finishScore(run);
  } else if (run.air <= 0) {
    run.phase = 'lost';
    run.failReason = 'air';
    finishScore(run);
  } else {
    run.score = run.gatheredCount * SCORE.pearl;
  }
  return true;
}

// ---------------------------------------------------------------- solver
// Exact minimum-step solver: BFS over (diver cell, gathered-pearl
// mask, pocket mask, vent phase) with every successful step costing
// 1 (denied steps are no-ops and never solver moves). Certifies
// each reef's par under the FULL rules (air pockets + vent
// eruptions modeled exactly as step() applies them). The first
// goal popped is optimal because every edge costs 1. A state is
// pruned when its air would be ≤ 0 without winning — air is fully
// determined by (steps, pocket mask), so the visited key stays
// sound: the same key reached in fewer steps always has more air.
//
// Options (bot gates): { ignorePockets: true } solves as if pockets
// were inert (the no-pocket one-strategy bot); { ignoreVents: true }
// solves as if chimneys never erupt (the vent-blind bot).
//
// Returns { steps, path } or null if unsolvable within the budget.

function solveFromState(reef, start, maxSteps, opts = {}) {
  const pocketsOn = reef.pocketsEnabled && !opts.ignorePockets;
  const sched = opts.ignoreVents ? null : reef.ventSchedule;
  const ventsOn = !!(sched && sched.every > 0);
  const refillOf = (pocketMask) => (pocketsOn ? popcount(pocketMask) * reef.pocketRefill : 0);
  const airAt = (steps, pocketMask) => reef.budget - steps + refillOf(pocketMask);
  const fullMask = (1 << reef.pearlStarts.length) - 1;
  const phaseOf = (steps) => (ventsOn ? steps % sched.every : 0);
  const keyOf = (x, y, mask, pmask, phase) =>
    (((y * reef.cols + x) * (1 << Math.max(1, reef.pearlStarts.length)) + mask)
      * (1 << Math.max(1, reef.pocketStarts.length)) + pmask) * 64 + phase;

  const startNode = {
    x: start.diver.x, y: start.diver.y,
    mask: start.gatheredMask || 0,
    pmask: start.pocketMask || 0,
    g: 0,
  };
  const isGoal = (n) => n.mask === fullMask && n.x === reef.bell.x && n.y === reef.bell.y;
  if (isGoal(startNode)) return { steps: 0, path: [] };

  const parent = new Map(); // key -> { prevKey, dir }
  const seen = new Set();
  const startKey = keyOf(startNode.x, startNode.y, startNode.mask, startNode.pmask, phaseOf(start.steps || 0));
  seen.add(startKey);
  startNode.key = startKey;
  let frontier = [startNode];

  while (frontier.length > 0) {
    const next = [];
    for (const node of frontier) {
      if (node.g >= maxSteps) continue;
      for (let d = 0; d < 4; d++) {
        const nx = node.x + DIRS[d].x;
        const ny = node.y + DIRS[d].y;
        if (isWall(reef, nx, ny)) continue;
        let mask = node.mask;
        const pi = pearlIndexAt(reef, nx, ny);
        if (pi >= 0) mask |= (1 << pi);
        let pmask = node.pmask;
        if (pocketsOn) {
          const ki = pocketIndexAt(reef, nx, ny);
          if (ki >= 0) pmask |= (1 << ki);
        }
        const g = node.g + 1;
        const totalSteps = (start.steps || 0) + g;
        // Vent eruption: standing on a vent at the eruption moment
        // ends the dive — the solver never routes there.
        if (ventsOn && totalSteps % sched.every === 0 && isVentCell(reef, nx, ny)) continue;
        const child = { x: nx, y: ny, mask, pmask, g };
        const won = isGoal(child);
        if (!won && airAt(totalSteps, pmask) <= 0) continue;
        const key = keyOf(nx, ny, mask, pmask, phaseOf(totalSteps));
        if (seen.has(key)) continue;
        seen.add(key);
        child.key = key;
        parent.set(key, { prevKey: node.key, dir: d });
        if (won) {
          const path = [];
          let k = key;
          while (parent.has(k)) {
            const rec = parent.get(k);
            path.unshift(rec.dir);
            k = rec.prevKey;
          }
          return { steps: g, path };
        }
        next.push(child);
      }
    }
    frontier = next;
  }
  return null;
}

export function solve(reef, opts = {}) {
  return solveFromState(reef, {
    diver: reef.diverStart, gatheredMask: 0, pocketMask: 0, steps: 0,
  }, reef.budget + (reef.pocketsEnabled ? reef.pocketStarts.length * reef.pocketRefill : 0), opts);
}

export function solveFrom(run) {
  if (run.phase !== 'playing') return null;
  const remaining = run.air + (run.reef.pocketsEnabled
    ? (run.reef.pocketStarts.length - popcount(run.pocketMask)) * run.reef.pocketRefill
    : 0);
  return solveFromState(run.reef, {
    diver: run.diver, gatheredMask: run.gatheredMask, pocketMask: run.pocketMask, steps: run.steps,
  }, remaining);
}

// ---------------------------------------------------------------- save
export function defaultSave() {
  return {
    version: 1,
    unlocked: 1,
    best: {},
    settings: {
      volume: 0.8,
      shake: 100,
      music: true,
      sfx: true,
      muted: false,
      flash: true,
      textSize: 'normal',
      contrast: false,
    },
  };
}

export function serializeSave(save) {
  return JSON.stringify(save);
}

export function parseSave(text) {
  const base = defaultSave();
  try {
    const data = JSON.parse(text);
    if (!data || typeof data !== 'object') return base;
    if (typeof data.unlocked === 'number') base.unlocked = clamp(Math.floor(data.unlocked), 1, REEFS.length);
    if (data.best && typeof data.best === 'object') {
      for (const [k, v] of Object.entries(data.best)) {
        if (v && typeof v.score === 'number') {
          base.best[k] = {
            score: v.score,
            steps: typeof v.steps === 'number' ? v.steps : 0,
            rank: ['S', 'A', 'B'].includes(v.rank) ? v.rank : null,
          };
        }
      }
    }
    if (data.settings && typeof data.settings === 'object') {
      Object.assign(base.settings, data.settings);
    }
    return base;
  } catch {
    return base;
  }
}

export function recordBest(save, reefId, result) {
  const prev = save.best[reefId];
  if (!prev || result.score > prev.score) {
    save.best[reefId] = { score: result.score, steps: result.steps || 0, rank: result.rank || null };
  }
  if (result.won) {
    save.unlocked = Math.max(save.unlocked, Math.min(REEFS.length, reefId + 1));
  }
  return save;
}

export function isReefUnlocked(save, reefId) {
  return reefId <= (save.unlocked || 1);
}

// ---------------------------------------------------------------- feedback tiers
export const FEEDBACK_TIERS = {
  small: { trauma: [0.10, 0.20], hitStop: 0 },
  medium: { trauma: [0.30, 0.50], hitStop: 0.05 },
  large: { trauma: [0.70, 1.00], hitStop: 0.12 },
};
export const FEEDBACK = {
  step: { tier: 'small', trauma: 0.10, hitStop: 0, sfx: 'step', particles: 5, flash: 0 },
  gather: { tier: 'medium', trauma: 0.32, hitStop: 0.05, sfx: 'gather', particles: 22, flash: 0.18 },
  pocket: { tier: 'medium', trauma: 0.30, hitStop: 0.05, sfx: 'pocket', particles: 18, flash: 0.12 },
  denied: { tier: 'small', trauma: 0.16, hitStop: 0, sfx: 'denied', particles: 6, flash: 0 },
  bell: { tier: 'small', trauma: 0.12, hitStop: 0, sfx: 'bell', particles: 10, flash: 0.05 },
  vent: { tier: 'medium', trauma: 0.45, hitStop: 0.05, sfx: 'vent', particles: 30, flash: 0.2 },
  clear: { tier: 'large', trauma: 0.85, hitStop: 0.12, sfx: 'clear', particles: 70, flash: 0.45 },
  fail: { tier: 'large', trauma: 0.75, hitStop: 0.12, sfx: 'fail', particles: 40, flash: 0.25 },
  restart: { tier: 'small', trauma: 0.12, hitStop: 0, sfx: 'restart', particles: 8, flash: 0 },
};
