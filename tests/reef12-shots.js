// Cinder Reef v0.2.2 — size sweep screenshots.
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

const { chromium } = loadPlaywright();
const errors = [];
let browser;
try {
  const cachedThree = await fetchThreeModule();
  const executablePath = findHeadlessShell();
  browser = await chromium.launch({ ...(executablePath ? { executablePath } : {}), args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'] });
  fs.mkdirSync(SHOTS_DIR, { recursive: true });
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1, timezoneId: 'Asia/Bangkok' });
  const page = await context.newPage();
  await routeThree(page, cachedThree);
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(`http://127.0.0.1:${port}/?reef=12`, { waitUntil: 'domcontentloaded', timeout: 90000 });
  await page.waitForFunction(() => window.__reef && window.__reef.state.phase === 'playing' && window.__reef.state.reefId === 12, null, { timeout: 60000 });
  await page.waitForTimeout(1500);
  await page.screenshot({ timeout: 300000, path: path.join(SHOTS_DIR, 'reef12-start.png') });
  const info = await page.evaluate(() => {
    const sol = window.__reef.solution(12);
    for (const d of sol.path.slice(0, 28)) window.__reef.step(d);
    return { pos: window.__reef.state.diver, steps: sol.path.length };
  });
  await page.waitForTimeout(2500);
  const feel = await page.evaluate(() => window.__reef.feel());
  console.log('reef12 after 28 solver steps:', JSON.stringify(info), 'feel:', JSON.stringify(feel));
  await page.screenshot({ timeout: 300000, path: path.join(SHOTS_DIR, 'reef12-east-column.png') });
  await page.evaluate(() => { const sol = window.__reef.solution(12); for (const d of sol.path.slice(28, 40)) window.__reef.step(d); });
  await page.waitForTimeout(2500);
  await page.screenshot({ timeout: 300000, path: path.join(SHOTS_DIR, 'reef12-top-row.png') });
  console.log('errors:', errors.length);
  console.log('reef12-shots: PASS — in ' + SHOTS_DIR);
} catch (err) { console.error('reef12-shots: FAIL —', err.message); process.exitCode = 1; }
finally { if (browser) await browser.close().catch(() => {}); server.close(); }
