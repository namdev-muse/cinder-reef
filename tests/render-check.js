// Cinder Reef v0.2.2 — headless browser render check.
// Serves the game dir over local HTTP, loads it in a headless browser,
// and asserts the M1 build by hook and by eye:
//   - the menu renders over a LIVE demo (a demo diver steps the
//     solver route behind the panels), with the version readable,
//     no engine text, one clear primary Play action, and 12 reefs
//   - Play starts reef 1 with the HUD; real keyboard steps, real
//     step-button taps and a real adjacent-cell click all step
//   - named denied cues: stepping into basalt names the reason
//     (Tide lesson), never silence; locked pocket/vent chips name
//     their locks
//   - the autopilot (solver, real steps) clears reef 1 at exactly
//     par in the real browser; the complete screen shows score +
//     parts + rank S; the best score is saved; reef 2 unlocks
//   - restart (R) resets the reef; pause focuses Resume; Enter resumes
//   - air fail: pacing out the air ends the run with a summary
//   - ?reef=2 jumps straight in; ?unlock=1 unlocks all cards
//   - accessibility toggles (shake/flash/music/text/contrast) apply
//     and persist; portrait layout fits with the HUD visible
//   - zero console errors and zero page errors
//
// Run: node tests/render-check.js (Firefox by default — headless
// Chromium throttles rAF in this VM; PW_BROWSER=chromium for the shell).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { execFile } from 'node:child_process';

const GAME_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SHOTS_DIR = path.join(os.tmpdir(), 'cinder-reef-render-check');
// The headless browser cannot reach the CDN through this VM's proxy,
// so fetch the pinned Three.js module via curl (which honours the
// proxy env) and fulfil the import-map URL locally — the tidebound-
// foundry pattern. The shipped game still loads from jsdelivr.
const THREE_URL = 'https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js';
const THREE_CACHE = path.join(os.tmpdir(), 'cinder-reef-three-0.160.0.module.js');
const THREE_CACHE_FALLBACKS = [
  path.join(os.tmpdir(), 'tidebound-foundry-three-0.160.0.module.js'),
  path.join(os.tmpdir(), 'neon-barrage-three-0.160.0.module.js'),
];
async function fetchThreeModule() {
  for (const candidate of [THREE_CACHE, ...THREE_CACHE_FALLBACKS]) {
    try {
      const st = fs.statSync(candidate);
      if (st.size > 100000) return candidate;
    } catch { /* not cached yet */ }
  }
  await new Promise((resolve, reject) => {
    execFile('curl', ['-s', '-o', THREE_CACHE, THREE_URL], (err) => (err ? reject(err) : resolve()));
  });
  const st = fs.statSync(THREE_CACHE);
  if (st.size < 100000) throw new Error('downloaded Three.js module is unexpectedly small');
  return THREE_CACHE;
}
async function routeThree(page, cached) {
  await page.route(THREE_URL, (route) => route.fulfill({ path: cached, contentType: 'text/javascript' }));
}

const MIME = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.json': 'application/json',
};
function findHeadlessShell() {
  const base = path.join(os.homedir(), '.cache', 'ms-playwright');
  try {
    for (const entry of fs.readdirSync(base)) {
      const candidate = path.join(base, entry, 'chrome-headless-shell-linux64', 'chrome-headless-shell');
      if (fs.existsSync(candidate)) return candidate;
    }
  } catch { /* cache dir missing */ }
  return null;
}
function loadPlaywright() {
  const require = createRequire(import.meta.url);
  const candidates = [
    '../node_modules/playwright-core',
    '../../neon-surge/node_modules/playwright-core',
    '../../neon-hexfall/node_modules/playwright-core',
  ];
  for (const c of candidates) {
    try { return require(fileURLToPath(new URL(c, import.meta.url))); } catch { /* try next */ }
  }
  throw new Error('playwright-core not found (looked in cinder-reef, neon-surge and neon-hexfall node_modules)');
}

let passed = 0;
let failed = 0;
function check(name, cond, extra) {
  if (cond) { passed++; console.log('  PASS ' + name); }
  else { failed++; console.error('  FAIL ' + name + (extra !== undefined ? ' — ' + extra : '')); }
}
async function shot(page, name) {
  try {
    await page.screenshot({ timeout: 45000, path: path.join(SHOTS_DIR, name) });
    return;
  } catch (err) {
    console.log(`  (screenshot ${name} timed out — falling back to canvas capture)`);
  }
  const dataUrl = await page.evaluate(() => document.querySelector('#game-container canvas').toDataURL('image/png'));
  fs.writeFileSync(path.join(SHOTS_DIR, name), Buffer.from(dataUrl.split(',')[1], 'base64'));
}

const server = http.createServer((req, res) => {
  const urlPath = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
  const file = path.join(GAME_DIR, urlPath === '/' ? 'index.html' : urlPath);
  if (!file.startsWith(GAME_DIR) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    res.writeHead(404); res.end('not found'); return;
  }
  res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const port = server.address().port;

const { chromium, firefox } = loadPlaywright();
const PW_BROWSER = process.env.PW_BROWSER || 'chromium';
const errors = [];
let browser;
try {
  const cachedThree = await fetchThreeModule();
  if (PW_BROWSER === 'firefox') {
    browser = await firefox.launch({ args: ['--no-sandbox'] });
  } else {
    const executablePath = findHeadlessShell();
    browser = await chromium.launch({
      ...(executablePath ? { executablePath } : {}),
      args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'],
    });
  }
  fs.mkdirSync(SHOTS_DIR, { recursive: true });
  const context = await browser.newContext({
    viewport: { width: 1280, height: 720 },
    deviceScaleFactor: 2,
    timezoneId: 'Asia/Bangkok',
  });
  const page = await context.newPage();
  await routeThree(page, cachedThree);
  page.on('console', (msg) => {
    if (msg.type() !== 'error') return;
    if (msg.text().includes('InvalidStateError: Navigated away from page')) return;
    errors.push(`console: ${msg.text()}`);
  });
  page.on('pageerror', (err) => errors.push(`pageerror: ${String(err)}`));

  await page.goto(`http://127.0.0.1:${port}/`, { waitUntil: 'domcontentloaded', timeout: 90000 });
  await page.waitForFunction(() => window.__reef, null, { timeout: 30000 });
  await page.waitForTimeout(2000);
  const menuText = await page.evaluate(() => document.body.innerText);
  check('menu shows the game title', /CINDER REEF/i.test(menuText));
  check('menu has one clear primary Play action', await page.evaluate(() => {
    const primaries = [...document.querySelectorAll('#menu button.primary')];
    return primaries.length === 1 && primaries[0].id === 'btn-play';
  }));
  check('menu shows the game version (live version verifiable by eye)', /Cinder Reef v0\.2\.2/.test(menuText), menuText.slice(0, 200));
  check('no engine text on the player-facing menu', !/three\.js|webgl/i.test(menuText.replace(/needs WebGL/i, '')));
  check('menu lists 12 reefs (M2)', await page.evaluate(() => window.__reef.reefs().length === 12));
  check('hook reports version 0.2.2', await page.evaluate(() => window.__reef.version === '0.2.2'));
  check('hook certifies pars 14/28/36/38/40/42/44/46/48/56/60/66', await page.evaluate(() => {
    const rs = window.__reef.reefs();
    const want = [14, 28, 36, 38, 40, 42, 44, 46, 48, 56, 60, 66];
    return rs.length === 12 && rs.every((r, i) => r.parSteps === want[i]);
  }));
  const demo1 = await page.evaluate(() => ({ info: window.__reef.info(), demoReef: window.__reef.state.demoReef }));
  check('live demo runs behind the menu (diver + pearls present)', demo1.info.total >= 1 && demo1.info.diver.x >= 0, JSON.stringify(demo1));
  check('marine snow drifts behind the menu', await page.evaluate(() => window.__reef.feel().snow > 0));
  // Software rendering runs the sim clock slowly (dt clamp), so wait
  // for the demo to advance rather than sleeping a fixed span.
  await page.waitForFunction((s) => {
    const i = window.__reef.info();
    return i.steps !== s.steps || window.__reef.state.demoReef !== s.demoReef || i.diver.x !== s.x || i.diver.y !== s.y;
  }, { steps: demo1.info.steps, demoReef: demo1.demoReef, x: demo1.info.diver.x, y: demo1.info.diver.y }, { timeout: 90000 }).catch(() => {});
  const demo2 = await page.evaluate(() => ({ info: window.__reef.info(), demoReef: window.__reef.state.demoReef }));
  check('live demo plays behind the menu (steps advance / reef cycles)',
    demo2.info.steps !== demo1.info.steps || demo2.demoReef !== demo1.demoReef || demo2.info.diver.x !== demo1.info.diver.x,
    JSON.stringify({ demo1, demo2 }));
  await shot(page, 'menu-1280x720.png');

  await page.click('#btn-reefs');
  await page.waitForFunction(() => !document.getElementById('reefs').classList.contains('hidden'), null, { timeout: 5000 });
  await page.waitForTimeout(800);
  check('reef select shows 12 reef cards', await page.evaluate(() => document.querySelectorAll('#reef-grid .level-card').length === 12));
  check('reef 1 unlocked, reefs 2-12 locked on a fresh save', await page.evaluate(() => {
    const cards = [...document.querySelectorAll('#reef-grid .level-card')];
    return cards.length === 12 && !cards[0].disabled && cards.slice(1).every((c) => c.disabled);
  }));
  await shot(page, 'reefs-1280x720.png');
  await page.click('#btn-reefs-back');
  await page.waitForFunction(() => window.__reef.state.phase === 'menu', null, { timeout: 5000 });

  await page.click('#btn-play');
  await page.waitForFunction(() => window.__reef.state.phase === 'playing', null, { timeout: 5000 });
  check('Play starts reef 1', await page.evaluate(() => window.__reef.state.reefId === 1));
  check('HUD is visible while playing', await page.evaluate(() => !document.getElementById('hud').classList.contains('hidden')));
  check('step buttons are visible while playing', await page.evaluate(() => !document.getElementById('dpad').classList.contains('hidden')));
  check('HUD clock shows run time (Time M:SS)', await page.evaluate(() =>
    /^Time \d+:\d{2}$/.test(document.getElementById('hud-time').textContent)));
  check('HUD shows current state only (air biggest, pearls + score, no best/max)', await page.evaluate(() => {
    const hud = document.getElementById('hud').textContent;
    return !/best|max/i.test(hud) && /AIR 23/.test(hud) && /Score 0/.test(hud);
  }), await page.evaluate(() => document.getElementById('hud').textContent.slice(0, 200)));
  check('dynamic hint names pearls to gather (current state, no oracle)', await page.evaluate(() =>
    /pearl to gather|pearls to gather/.test(document.getElementById('hud-hint').textContent)),
    await page.evaluate(() => document.getElementById('hud-hint').textContent));
  check('HUD shows one pearl pip (ungathered)', await page.evaluate(() => {
    const pips = document.querySelectorAll('#hud-pearls-pips .pearl-pip');
    return pips.length === 1 && !pips[0].classList.contains('gathered');
  }));
  const audio = await page.evaluate(() => window.__reef.audio());
  check('music loop runs after Play (audio live, scheduler on)', audio.hasAudio && audio.musicOn && audio.musicPlaying, JSON.stringify(audio));
  check('reef 1 starts unwon with full air', await page.evaluate(() => {
    const i = window.__reef.info();
    return i.phase === 'playing' && i.gathered === 0 && i.total === 1 && i.steps === 0 && i.air === 23;
  }));

  // Real keyboard step: ArrowRight steps east (diver starts at (2,3), (3,3) is sand).
  await page.keyboard.press('ArrowRight');
  await page.waitForFunction(() => window.__reef.info().steps === 1, null, { timeout: 5000 });
  const afterKey = await page.evaluate(() => ({ info: window.__reef.info(), feel: window.__reef.feel() }));
  check('real key step moves the diver east (step counted, air spent)',
    afterKey.info.diver.x === 3 && afterKey.info.diver.y === 3 && afterKey.info.air === 22, JSON.stringify(afterKey.info));
  check('step bundle fires (step counter + bubble particles)',
    afterKey.feel.fxCounts.step >= 1 && afterKey.feel.particlesAlive >= 3, JSON.stringify(afterKey.feel));
  check('HUD air gauge follows the step', await page.evaluate(() =>
    /AIR 22/.test(document.getElementById('hud-air').textContent)));

  // Real step-button tap: the brass south button steps to (3,4).
  await page.click('#btn-down');
  await page.waitForFunction(() => window.__reef.info().steps === 2, null, { timeout: 5000 });
  check('real step-button tap steps south', await page.evaluate(() => window.__reef.info().diver.y === 4));

  // Real adjacent-cell click: click the cell south of the diver (3,5).
  const clickPoint = await page.evaluate(() => {
    const i = window.__reef.info();
    return window.__reef.cellScreen(i.diver.x, i.diver.y + 1);
  });
  await page.mouse.click(clickPoint.x, clickPoint.y);
  await page.waitForFunction(() => window.__reef.info().steps === 3, null, { timeout: 5000 });
  check('real adjacent-cell click steps', await page.evaluate(() => window.__reef.info().diver.y === 5));

  // Denied step names its reason (basalt ahead), free of charge.
  await page.evaluate(() => window.__reef.startReef(1));
  await page.waitForFunction(() => window.__reef.info().steps === 0, null, { timeout: 5000 });
  await page.keyboard.press('ArrowUp'); // (2,3)->(2,2)
  await page.waitForFunction(() => window.__reef.info().steps === 1, null, { timeout: 5000 });
  await page.keyboard.press('ArrowUp'); // (2,2)->(2,1)
  await page.waitForFunction(() => window.__reef.info().steps === 2, null, { timeout: 5000 });
  const denied = await page.evaluate(() => {
    window.__reef.step('N'); // into the north basalt border: denied
    const toast = document.getElementById('hud-toast');
    return { steps: window.__reef.info().steps, toast: toast.textContent, hidden: toast.classList.contains('hidden'), deniedFx: window.__reef.feel().fxCounts.denied, trauma: window.__reef.feel().trauma };
  });
  check('stepping into basalt is denied with a named reason (never silence)',
    denied.steps === 2 && denied.deniedFx >= 1 && !denied.hidden && /basalt/i.test(denied.toast), JSON.stringify(denied));
  check('denied bundle includes shake (full tier)', denied.trauma > 0.02, JSON.stringify(denied));

  // Locked depth-system slots name their locks.
  await page.click('#chip-pockets');
  await page.waitForTimeout(200);
  check('locked pockets slot names its lock', await page.evaluate(() =>
    /locked/i.test(document.getElementById('hud-toast').textContent) && !document.getElementById('hud-toast').classList.contains('hidden')),
    await page.evaluate(() => document.getElementById('hud-toast').textContent));
  await page.click('#chip-vents');
  await page.waitForTimeout(200);
  check('locked vents slot names its lock (cold chimneys)', await page.evaluate(() =>
    /cold/i.test(document.getElementById('hud-toast').textContent)),
    await page.evaluate(() => document.getElementById('hud-toast').textContent));

  // Restart resets the reef (R key).
  await page.keyboard.press('r');
  await page.waitForFunction(() => window.__reef.info().steps === 0, null, { timeout: 5000 });
  check('R restarts the reef (steps 0, diver home, full air)', await page.evaluate(() => {
    const i = window.__reef.info();
    return i.diver.x === 2 && i.diver.y === 3 && i.air === 23;
  }));
  check('restart bundle fired (counter + named reset toast)', await page.evaluate(() =>
    window.__reef.feel().fxCounts.restart >= 1 &&
    /Reef reset/.test(document.getElementById('hud-toast').textContent)),
    await page.evaluate(() => document.getElementById('hud-toast').textContent));

  // Solver route clears reef 1 at exactly par (autopilot, real steps).
  await page.evaluate(() => { window.__reef.startReef(1); window.__reef.autopilot(true); });
  await page.waitForTimeout(1500);
  await shot(page, 'gameplay-1280x720.png');
  await page.waitForFunction(() => window.__reef.state.phase === 'complete', null, { timeout: 90000 });
  const final = await page.evaluate(() => ({ state: window.__reef.state, info: window.__reef.info() }));
  check('autopilot (solver) clears reef 1 in the real browser', final.info.phase === 'won' && final.state.reefId === 1, JSON.stringify(final.info));
  check('solver route clears at exactly par (14 steps)', final.info.steps === 14, JSON.stringify(final.info));
  check('score at par is 1950 (1000 + 500 + 50×9)', final.info.score === 1950, `score=${final.info.score}`);
  check('complete screen shows the score', await page.evaluate(() => /Score 1950/.test(document.getElementById('complete-score').textContent)));
  check('clear + gather bundles fired', await page.evaluate(() => {
    const f = window.__reef.feel().fxCounts;
    return f.clear >= 1 && f.gather >= 1;
  }));
  check('gathered pearl sits in the net (screen-space asserted)', await page.evaluate(() =>
    window.__reef.feel().netPearls === 1),
    JSON.stringify(await page.evaluate(() => window.__reef.feel())));
  check('bell lamp brightens with every pearl gathered', await page.evaluate(() =>
    window.__reef.feel().bellLamp > 2),
    JSON.stringify(await page.evaluate(() => window.__reef.feel())));
  check('music lifts with pearls gathered (1 pearl: lift 2, 2 voices)', await page.evaluate(() => {
    const a = window.__reef.audio();
    return a.lift === 2 && a.voices === 2;
  }), JSON.stringify(await page.evaluate(() => window.__reef.audio())));
  check('complete screen names the score parts', await page.evaluate(() =>
    /Clear 1000 \+ Pearls 500 \+ Air left 450 = 1950/.test(document.getElementById('complete-parts').textContent)),
    await page.evaluate(() => document.getElementById('complete-parts').textContent));
  check('complete screen shows rank S at par', await page.evaluate(() => /RANK S/.test(document.getElementById('complete-rank').textContent)));
  check('complete screen names par steps (rank transparency)', await page.evaluate(() =>
    /14 steps \(par 14\)/.test(document.getElementById('complete-detail').textContent)),
    await page.evaluate(() => document.getElementById('complete-detail').textContent));
  check('best score saved and reef 2 unlocked', await page.evaluate(() =>
    !!window.__reef.save.best[1] && window.__reef.save.best[1].score === 1950 && window.__reef.save.unlocked >= 2));
  await page.evaluate(() => window.__reef.autopilot(false));

  // Pause focuses Resume; Enter resumes.
  await page.click('#btn-next');
  await page.waitForFunction(() => window.__reef.state.phase === 'playing' && window.__reef.state.reefId === 2, null, { timeout: 5000 });
  check('Next Reef starts reef 2', true);
  await page.evaluate(() => window.__reef.pause());
  await page.waitForFunction(() => window.__reef.state.phase === 'pause', null, { timeout: 5000 });
  await page.waitForFunction(() => document.activeElement && document.activeElement.id === 'btn-resume', null, { timeout: 15000 }).catch(() => {});
  check('pause focuses Resume', await page.evaluate(() => document.activeElement && document.activeElement.id === 'btn-resume'));
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => window.__reef.state.phase === 'playing', null, { timeout: 5000 });
  check('Enter resumes from pause', true);

  // Air fail: pace the air away without surfacing.
  await page.evaluate(() => window.__reef.startReef(1));
  await page.waitForFunction(() => window.__reef.state.phase === 'playing' && window.__reef.state.reefId === 1, null, { timeout: 5000 });
  await page.evaluate(() => { for (let i = 0; i < 23; i++) window.__reef.step(i % 2 === 0 ? 'N' : 'S'); });
  await page.waitForFunction(() => window.__reef.state.phase === 'gameover', null, { timeout: 10000 });
  check('air-fail bundle fired (fail counter + game-over screen)', await page.evaluate(() =>
    window.__reef.feel().fxCounts.fail >= 1 &&
    !document.getElementById('gameover').classList.contains('hidden') &&
    /Out of Air/.test(document.getElementById('gameover-title').textContent)));
  await shot(page, 'fail-1280x720.png');
  await page.click('#btn-retry');
  await page.waitForFunction(() => window.__reef.state.phase === 'playing' && window.__reef.info().steps === 0, null, { timeout: 5000 });
  check('Try Again restarts reef 1 fresh', true);
  await page.evaluate(() => window.__reef.quitToMenu());
  await page.waitForFunction(() => window.__reef.state.phase === 'menu', null, { timeout: 5000 });

  // Reef card carries the saved best + RANK badge.
  await page.click('#btn-reefs');
  await page.waitForFunction(() => !document.getElementById('reefs').classList.contains('hidden'), null, { timeout: 5000 });
  check('reef card shows saved best + RANK badge', await page.evaluate(() => {
    const card = document.querySelectorAll('#reef-grid .level-card')[0];
    return /Best 1950/.test(card.textContent) && /RANK S/.test(card.textContent);
  }), await page.evaluate(() => document.querySelectorAll('#reef-grid .level-card')[0].textContent));
  await page.click('#btn-reefs-back');
  await page.waitForFunction(() => window.__reef.state.phase === 'menu', null, { timeout: 5000 });

  // Deep links.
  await page.goto(`http://127.0.0.1:${port}/?reef=2`, { waitUntil: 'domcontentloaded', timeout: 90000 });
  await page.waitForFunction(() => window.__reef && window.__reef.state.phase === 'playing' && window.__reef.state.reefId === 2, null, { timeout: 60000 });
  check('?reef=2 jumps straight into reef 2', true);
  check('reef 2 has 2 pearls, a vent and a pocket seed drawn', await page.evaluate(() => {
    const i = window.__reef.info();
    return i.total === 2 && window.__reef.state.run.reef.vents.length >= 1 && window.__reef.state.run.reef.pocketStarts.length >= 1;
  }));
  await shot(page, 'reef2-1280x720.png');

  await page.goto(`http://127.0.0.1:${port}/?unlock=1`, { waitUntil: 'domcontentloaded', timeout: 90000 });
  await page.waitForFunction(() => window.__reef && window.__reef.state.phase === 'menu', null, { timeout: 60000 });
  await page.click('#btn-reefs');
  await page.waitForFunction(() => !document.getElementById('reefs').classList.contains('hidden'), null, { timeout: 5000 });
  check('?unlock=1 unlocks all reef cards', await page.evaluate(() => {
    const cards = [...document.querySelectorAll('#reef-grid .level-card')];
    return cards.length === 12 && cards.every((c) => !c.disabled);
  }));
  await page.click('#btn-reefs-back');
  await page.waitForFunction(() => window.__reef.state.phase === 'menu', null, { timeout: 5000 });

  // Feel returns to rest; toggles work.
  await page.waitForTimeout(2500);
  const rest = await page.evaluate(() => window.__reef.feel());
  check('feel state returns to rest (trauma/flash settled)',
    rest.trauma < 0.05 && rest.flashT === 0, JSON.stringify(rest));
  await page.evaluate(() => { window.__reef.setShake(0); window.__reef.setFlash(false); window.__reef.setMusic(false); });
  const toggled = await page.evaluate(() => ({ feel: window.__reef.feel(), audio: window.__reef.audio() }));
  check('shake/flash/music toggles take effect',
    toggled.feel.shakeSetting === 0 && toggled.feel.flashEnabled === false && toggled.audio.musicOn === false, JSON.stringify(toggled));
  await page.evaluate(() => { window.__reef.setShake(1); window.__reef.setFlash(true); window.__reef.setMusic(true); });

  const a11y = await page.evaluate(() => {
    window.__reef.setTextSize('large');
    window.__reef.setContrast(true);
    const large = document.body.classList.contains('text-large');
    const contrast = document.body.classList.contains('high-contrast');
    const saved = JSON.parse(localStorage.getItem('cinder-reef-save-v1'));
    window.__reef.setTextSize('normal');
    window.__reef.setContrast(false);
    const cleared = !document.body.classList.contains('text-large') && !document.body.classList.contains('high-contrast');
    return { large, contrast, savedLarge: saved.settings.textSize === 'large', savedContrast: saved.settings.contrast === true, cleared };
  });
  check('accessibility toggles (large text + high contrast) apply + persist + clear',
    a11y.large && a11y.contrast && a11y.savedLarge && a11y.savedContrast && a11y.cleared, JSON.stringify(a11y));
  check('settings performance readout shows fps', await page.evaluate(() =>
    /fps/.test(document.getElementById('perf-readout').textContent)),
    await page.evaluate(() => document.getElementById('perf-readout').textContent));

  // Portrait layout fits with the HUD visible.
  await page.setViewportSize({ width: 540, height: 1170 });
  await page.goto(`http://127.0.0.1:${port}/?reef=1`, { waitUntil: 'domcontentloaded', timeout: 90000 });
  await page.waitForFunction(() => window.__reef && window.__reef.state.phase === 'playing', null, { timeout: 60000 });
  await page.waitForTimeout(1200);
  const portrait = await page.evaluate(() => {
    const i = window.__reef.info();
    const hud = document.getElementById('hud');
    return { layout: i.layout, hudVisible: !hud.classList.contains('hidden') };
  });
  check('portrait layout fits (HUD visible, portrait flagged)',
    portrait.hudVisible && portrait.layout.portrait === true,
    JSON.stringify(portrait));
  await shot(page, 'portrait-gameplay.png');

  check('zero console/page errors', errors.length === 0, errors.join(' | '));
  console.log(`render-check: ${passed}/${passed + failed} passed — shots in ${SHOTS_DIR} — INSPECT BY EYE`);
  if (failed > 0) process.exitCode = 1;
} catch (err) {
  console.error('render-check: FAIL —', err.message);
  process.exitCode = 1;
} finally {
  if (browser) await browser.close().catch(() => {});
  server.close();
}
