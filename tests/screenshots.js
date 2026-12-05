// Cinder Reef v0.2.0 — size sweep screenshots.
// Serves the game dir over local HTTP and captures the menu + gameplay
// at 1280x720, 2560x1080 and 1080x2340 (portrait), plus reef 2,
// reef 3 and a fail state at 1280x720 (active-play evidence).
// Inspect every shot by eye: no clipped or overlapping elements,
// no cut-off text, HUD fits. The 1280x720 menu + gameplay shots are
// also copied to docs/screenshots/ for the README.
//
// Run: node tests/screenshots.js (Firefox by default — headless
// Chromium throttles rAF in this VM; PW_BROWSER=chromium for the shell).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { execFile } from 'node:child_process';

const GAME_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SHOTS_DIR = path.join(os.tmpdir(), 'cinder-reef-size-sweep');
// Same offline discipline as render-check.js: fulfil the pinned
// Three.js import-map URL from a local curl cache.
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
const DOCS_DIR = path.join(GAME_DIR, 'docs', 'screenshots');
const SIZES = [
  { name: '1280x720', width: 1280, height: 720, deviceScaleFactor: 1 },
  { name: '2560x1080', width: 2560, height: 1080, deviceScaleFactor: 0.5 },
  { name: '1080x2340', width: 1080, height: 2340, deviceScaleFactor: 0.5 },
];

const MIME = {
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css',
  '.svg': 'image/svg+xml', '.json': 'application/json',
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
  fs.mkdirSync(DOCS_DIR, { recursive: true });
  for (const size of SIZES) {
    const context = await browser.newContext({
      viewport: { width: size.width, height: size.height },
      deviceScaleFactor: size.deviceScaleFactor,
      timezoneId: 'Asia/Bangkok',
    });
    await context.addInitScript(() => {
      localStorage.setItem('cinder-reef-save-v1', JSON.stringify({
        version: 1,
        best: {
          1: { score: 1950, steps: 14, rank: 'S' },
          2: { score: 2950, steps: 28, rank: 'S' },
        },
        unlocked: 3,
        settings: { volume: 0.8, shake: 100, music: true, sfx: true, flash: true, muted: false, textSize: 'normal', contrast: false },
      }));
    });
    const page = await context.newPage();
    await routeThree(page, cachedThree);
    page.on('console', (msg) => { if (msg.type() === 'error') errors.push(`${size.name} console: ${msg.text()}`); });
    page.on('pageerror', (err) => errors.push(`${size.name} pageerror: ${String(err)}`));
    await page.goto(`http://127.0.0.1:${port}/`, { waitUntil: 'domcontentloaded', timeout: 90000 });
    await page.waitForFunction(() => window.__reef, null, { timeout: 30000 });
    await page.waitForTimeout(5000); // menu pop-in + demo running
    await page.screenshot({ timeout: 300000, path: path.join(SHOTS_DIR, `menu-${size.name}.png`) });
    // Mid-play gameplay shot: deep-link reef 1 and step along the
    // solver route so the reef reads mid-dive with the HUD up.
    await page.goto(`http://127.0.0.1:${port}/?reef=1`, { waitUntil: 'domcontentloaded', timeout: 90000 });
    await page.waitForFunction(() => window.__reef.state.phase === 'playing', null, { timeout: 60000 });
    await page.evaluate(() => {
      const sol = window.__reef.solution(1);
      for (const d of sol.path.slice(0, 5)) window.__reef.step(d);
    });
    await page.waitForTimeout(900); // step tweens settle
    await page.screenshot({ timeout: 300000, path: path.join(SHOTS_DIR, `gameplay-${size.name}.png`) });
    if (size.name === '1280x720') {
      // Reef 2 + reef 3 + fail state (active-play evidence).
      await page.goto(`http://127.0.0.1:${port}/?reef=2`, { waitUntil: 'domcontentloaded', timeout: 90000 });
      await page.waitForFunction(() => window.__reef.state.phase === 'playing' && window.__reef.state.reefId === 2, null, { timeout: 60000 });
      await page.evaluate(() => {
        const sol = window.__reef.solution(2);
        for (const d of sol.path.slice(0, 8)) window.__reef.step(d);
      });
      await page.waitForTimeout(900);
      await page.screenshot({ timeout: 300000, path: path.join(SHOTS_DIR, 'reef2-1280x720.png') });
      await page.goto(`http://127.0.0.1:${port}/?reef=3`, { waitUntil: 'domcontentloaded', timeout: 90000 });
      await page.waitForFunction(() => window.__reef.state.phase === 'playing' && window.__reef.state.reefId === 3, null, { timeout: 60000 });
      await page.evaluate(() => {
        const sol = window.__reef.solution(3);
        for (const d of sol.path.slice(0, 10)) window.__reef.step(d);
      });
      await page.waitForTimeout(900);
      await page.screenshot({ timeout: 300000, path: path.join(SHOTS_DIR, 'reef3-1280x720.png') });
      // Fail state: pace out the air, capture the game-over screen.
      await page.goto(`http://127.0.0.1:${port}/?reef=1`, { waitUntil: 'domcontentloaded', timeout: 90000 });
      await page.waitForFunction(() => window.__reef.state.phase === 'playing', null, { timeout: 60000 });
      await page.evaluate(() => { for (let i = 0; i < 23; i++) window.__reef.step(i % 2 === 0 ? 'N' : 'S'); });
      await page.waitForFunction(() => window.__reef.state.phase === 'gameover', null, { timeout: 10000 });
      await page.waitForTimeout(600);
      await page.screenshot({ timeout: 300000, path: path.join(SHOTS_DIR, 'fail-1280x720.png') });
    }
    await page.evaluate(() => window.__reef.quitToMenu());
    await page.waitForFunction(() => window.__reef.state.phase === 'menu', null, { timeout: 5000 });
    await page.click('#btn-reefs');
    await page.waitForFunction(() => !document.getElementById('reefs').classList.contains('hidden'), null, { timeout: 5000 });
    await page.waitForTimeout(2000);
    await page.screenshot({ timeout: 300000, path: path.join(SHOTS_DIR, `reefs-${size.name}.png`) });
    console.log(`size-sweep: ${size.name} captured (menu, gameplay, reefs)`);
    await context.close();
  }
  for (const name of ['menu-1280x720.png', 'gameplay-1280x720.png']) {
    fs.copyFileSync(path.join(SHOTS_DIR, name), path.join(DOCS_DIR, name));
  }
  console.log(`size-sweep: docs copies written to ${DOCS_DIR}`);
  if (errors.length > 0) {
    console.error('size-sweep: console/page errors:');
    for (const e of errors) console.error('  ' + e);
    throw new Error(`${errors.length} console/page error(s)`);
  }
  console.log(`size-sweep: PASS — shots in ${SHOTS_DIR} — INSPECT BY EYE at all 3 sizes (no clipped/overlapping elements)`);
} catch (err) {
  console.error('size-sweep: FAIL —', err.message);
  process.exitCode = 1;
} finally {
  if (browser) await browser.close().catch(() => {});
  server.close();
}
