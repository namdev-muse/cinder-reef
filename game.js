// Cinder Reef v0.3.0 — Three.js presentation layer (M3 feel & juice).
// Pure sim lives in physics.js (no DOM, no Three.js). This file owns
// rendering, input, audio, game feel and the screen stack.
//
// Every input is a discrete tap (step buttons / WASD / arrow keys /
// click an adjacent cell), never a hold, so tap-only playtest
// tooling can genuinely play it (Tide/Cycle lessons). NO route
// preview or next-step oracle of any kind — feedback shows where
// things ARE (pearls in the net, the bell lamp brightening), never
// where they should go (Orbit lesson).
import * as THREE from 'three';
import {
  VERSION, SAVE_KEY, DIRS, DIR_BY_NAME, REEFS, reefById,
  createRun, startRun, step as simStep, solve, rankFor,
  defaultSave, parseSave, serializeSave, recordBest, isReefUnlocked,
  FEEDBACK, clamp, mulberry32,
} from './physics.js';

const $ = (id) => document.getElementById(id);

// ------------------------------------------------------------------ save
let save;
try {
  save = parseSave(localStorage.getItem(SAVE_KEY) || '');
} catch {
  save = defaultSave();
}
function persistSave() {
  try { localStorage.setItem(SAVE_KEY, serializeSave(save)); } catch { /* private mode */ }
}
const settings = save.settings;

const params = new URLSearchParams(location.search);
const urlReef = Number(params.get('reef') || 0);
const urlUnlock = params.get('unlock') === '1';
if (urlUnlock) {
  save.unlocked = REEFS.length;
  persistSave();
}

// ------------------------------------------------------------------ state
const state = {
  phase: 'menu', // 'menu' | 'playing' | 'pause' | 'complete' | 'gameover'
  screenStack: ['menu'],
  reefId: 1,
  run: null, // active sim run (real or demo)
  demo: true,
  demoReef: 1,
  demoTimer: 0,
  demoPath: [],
  demoIndex: 0,
  runTime: 0,
  timeScale: 1,
  hitStopUntil: 0,
  trauma: 0,
  flashT: 0,
  lastDenied: null,
  autopilot: false,
  autoTimer: 0,
  autoIndex: 0,
  autoPath: [],
  selectedReef: 1,
  toastUntil: 0,
  bumpT: 0, bumpDir: 0, // denied-step diver nudge (M3)
  glintT: 0, glintPos: null, // gather glint ring (M3)
  lowAirTick: 0, // low-air heartbeat timer (M3)
  helmetTimer: 0, // continuous helmet bubble stream (M3)
  ventTimer: 0, // vent idle wisp timer (M3)
  bellFlare: 0, // bell lamp flare on surface (M3)
};
const fxCounts = {
  step: 0, gather: 0, pocket: 0, denied: 0, bell: 0, vent: 0,
  clear: 0, fail: 0, restart: 0,
};
const DENIED_TEXT = {
  basalt: 'Basalt — rock blocks that step.',
  offreef: 'Off the reef — that way is open trench.',
  baddir: 'Not a direction.',
  none: 'The dive is over.',
};

// ------------------------------------------------------------------ audio
let audioCtx = null;
let masterGain = null;
let musicOn = settings.music !== false;
let musicTimer = null;
let musicBeat = 0;
let musicPlaying = false;
function ensureAudio() {
  if (audioCtx) {
    if (audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
    return true;
  }
  try {
    audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    masterGain = audioCtx.createGain();
    masterGain.gain.value = settings.muted ? 0 : (settings.volume ?? 0.8);
    masterGain.connect(audioCtx.destination);
    return true;
  } catch {
    return false;
  }
}
function tone(freq, dur, type = 'sine', vol = 0.2, slideTo = null, delay = 0) {
  if (!audioCtx || settings.sfx === false) return;
  const t0 = audioCtx.currentTime + delay;
  const osc = audioCtx.createOscillator();
  const g = audioCtx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t0);
  if (slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t0 + dur);
  g.gain.setValueAtTime(0, t0);
  g.gain.linearRampToValueAtTime(vol, t0 + 0.012);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  osc.connect(g); g.connect(masterGain);
  osc.start(t0); osc.stop(t0 + dur + 0.05);
}
function noiseBurst(dur, vol, freq, delay = 0) {
  if (!audioCtx || settings.sfx === false) return;
  const t0 = audioCtx.currentTime + delay;
  const len = Math.max(1, Math.floor(audioCtx.sampleRate * dur));
  const buf = audioCtx.createBuffer(1, len, audioCtx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = audioCtx.createBufferSource();
  src.buffer = buf;
  const filter = audioCtx.createBiquadFilter();
  filter.type = 'bandpass'; filter.frequency.value = freq; filter.Q.value = 0.9;
  const g = audioCtx.createGain();
  g.gain.setValueAtTime(vol, t0);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  src.connect(filter); filter.connect(g); g.connect(masterGain);
  src.start(t0);
}
const SFX = {
  step() { noiseBurst(0.12, 0.12, 700); tone(180, 0.08, 'sine', 0.05, 120); noiseBurst(0.06, 0.04, 1800, 0.02); },
  gather() { tone(880, 0.18, 'sine', 0.22); tone(1318, 0.3, 'sine', 0.18, null, 0.06); tone(1760, 0.22, 'sine', 0.1, null, 0.12); noiseBurst(0.14, 0.08, 2800); },
  pocket() { tone(440, 0.2, 'sine', 0.16, 660); noiseBurst(0.25, 0.1, 900); tone(660, 0.18, 'sine', 0.1, null, 0.08); },
  denied() { tone(110, 0.14, 'square', 0.16, 80); noiseBurst(0.1, 0.12, 300); tone(85, 0.1, 'square', 0.08, 60, 0.03); },
  bell() { tone(659, 0.5, 'sine', 0.16); tone(988, 0.4, 'sine', 0.1, null, 0.03); tone(1318, 0.3, 'sine', 0.06, null, 0.08); },
  bellReady() { tone(784, 0.35, 'sine', 0.14); tone(1175, 0.3, 'sine', 0.1, null, 0.05); },
  vent() { noiseBurst(0.6, 0.26, 500); tone(90, 0.5, 'sawtooth', 0.14, 50); noiseBurst(0.3, 0.1, 1200, 0.05); },
  clear() { [523, 659, 784, 1046, 1318].forEach((f, i) => tone(f, 0.45, 'sine', 0.16, null, i * 0.09)); tone(392, 0.8, 'triangle', 0.12, null, 0.05); noiseBurst(0.4, 0.06, 2000, 0.1); },
  fail() { tone(220, 0.6, 'sawtooth', 0.14, 60); noiseBurst(0.5, 0.12, 400); tone(110, 0.5, 'sine', 0.1, 55, 0.1); },
  restart() { noiseBurst(0.22, 0.1, 1200); tone(330, 0.14, 'sine', 0.08, 440); tone(440, 0.12, 'sine', 0.06, null, 0.06); },
  lowair() { tone(440, 0.08, 'sine', 0.1); tone(440, 0.08, 'sine', 0.08, null, 0.12); },
  ui() { tone(520, 0.07, 'sine', 0.08); },
};
function playSfx(name) {
  if (!ensureAudio()) return;
  try { (SFX[name] || SFX.ui)(); } catch { /* audio is best-effort */ }
}
// Generative trench music: slow pads + sparse plucks; density and
// brightness lift as pearls are gathered (world-visible progression
// has an audible twin).
const MUSIC_SCALE = [220, 261.6, 293.7, 329.6, 392, 440, 523.3];
function musicTick() {
  if (!audioCtx || !musicOn) return;
  const gathered = state.run && !state.demo ? state.run.gatheredCount : 0;
  const total = state.run && !state.demo ? state.run.reef.pearlStarts.length : 1;
  const voices = 1 + Math.min(2, gathered);
  const beat = musicBeat++;
  const root = MUSIC_SCALE[(beat >> 2) % 4];
  tone(root / 2, 1.6, 'triangle', 0.05);
  if (voices >= 2 && beat % 2 === 0) tone(root * 1.5, 0.8, 'sine', 0.045);
  if (voices >= 3) tone(MUSIC_SCALE[(beat * 3 + 2) % MUSIC_SCALE.length] * 2, 0.35, 'sine', 0.05);
  // M3: when every pearl is gathered, add a bright bell-arp layer so
  // the surface leg sounds different — progression you can hear.
  if (gathered >= total && total > 0 && beat % 2 === 1) {
    tone(MUSIC_SCALE[(beat + 4) % MUSIC_SCALE.length] * 3, 0.25, 'sine', 0.04);
  }
  if (beat % 4 === 0) noiseBurst(0.3, 0.015, 600);
}
function startMusic() {
  if (!ensureAudio() || !musicOn) return;
  if (musicTimer) return;
  musicPlaying = true;
  musicTimer = setInterval(musicTick, 480);
}
function stopMusic() {
  musicPlaying = false;
  if (musicTimer) { clearInterval(musicTimer); musicTimer = null; }
}
function audioInfo() {
  const gathered = state.run && !state.demo ? state.run.gatheredCount : 0;
  return {
    hasAudio: !!audioCtx,
    musicOn,
    musicPlaying,
    lift: gathered * 2,
    voices: 1 + Math.min(2, gathered),
  };
}

// ------------------------------------------------------------------ three
let renderer = null;
let scene = null;
let camera = null;
let reefGroup = null;
let diverGroup = null;
let diverParts = null;
let pearlMeshes = [];
let wallMeshes = [];
let diverRing = null;
let glintRing = null;
let ventMeshes = [];
let bellFadeMats = [];
let bellLamp = null;
let bellLight = null;
let snowPoints = null;
let bubblePool = null;
let camBase = new THREE.Vector3(0, 10, 12);
let camTarget = new THREE.Vector3(0, 0, 0);
let diverVis = { x: 0, z: 0, tx: 0, tz: 0, angle: 0, tangle: 0 };
let fpsSamples = [];
let webglOk = false;

function canvasTexture(size, draw) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  draw(c.getContext('2d'), size);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
function basaltTexture() {
  return canvasTexture(256, (g, s) => {
    g.fillStyle = '#23262b'; g.fillRect(0, 0, s, s);
    const rng = mulberry32(1234);
    for (let i = 0; i < 900; i++) {
      const v = 28 + Math.floor(rng() * 36);
      g.fillStyle = `rgb(${v},${v + 3},${v + 8})`;
      g.fillRect(rng() * s, rng() * s, 2 + rng() * 7, 2 + rng() * 5);
    }
    g.strokeStyle = 'rgba(8,10,12,0.55)';
    for (let i = 0; i < 14; i++) {
      g.beginPath();
      let x = rng() * s, y = rng() * s;
      g.moveTo(x, y);
      for (let j = 0; j < 4; j++) { x += (rng() - 0.5) * 60; y += (rng() - 0.5) * 60; g.lineTo(x, y); }
      g.stroke();
    }
    // faint mineral veins
    g.strokeStyle = 'rgba(150,130,90,0.18)';
    for (let i = 0; i < 6; i++) {
      g.beginPath(); g.moveTo(rng() * s, 0); g.lineTo(rng() * s, s); g.stroke();
    }
  });
}
function sandTexture() {
  return canvasTexture(256, (g, s) => {
    g.fillStyle = '#5d5a4e'; g.fillRect(0, 0, s, s);
    const rng = mulberry32(777);
    for (let i = 0; i < 2600; i++) {
      const v = 80 + Math.floor(rng() * 60);
      g.fillStyle = `rgb(${v},${v - 4},${v - 18})`;
      g.fillRect(rng() * s, rng() * s, 1.6, 1.6);
    }
    for (let i = 0; i < 26; i++) { // shell flecks
      g.fillStyle = 'rgba(230,220,195,0.5)';
      g.beginPath(); g.arc(rng() * s, rng() * s, 1.5 + rng() * 2.5, 0, 7); g.fill();
    }
  });
}

function cellToWorld(reef, x, y) {
  return { wx: x - (reef.cols - 1) / 2, wz: y - (reef.rows - 1) / 2 };
}

function initThree() {
  try {
    renderer = new THREE.WebGLRenderer({ antialias: true });
  } catch {
    $('webgl-error').classList.remove('hidden');
    return;
  }
  webglOk = true;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.12;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  $('game-container').appendChild(renderer.domElement);

  scene = new THREE.Scene();
  scene.background = new THREE.Color(0x06222e);
  scene.fog = new THREE.Fog(0x06222e, 18, 46);
  camera = new THREE.PerspectiveCamera(40, window.innerWidth / window.innerHeight, 0.1, 120);

  const hemi = new THREE.HemisphereLight(0x7fb8c9, 0x1a2422, 0.85);
  scene.add(hemi);
  const key = new THREE.DirectionalLight(0xbfe3e8, 1.6);
  key.position.set(6, 14, 4);
  key.castShadow = true;
  key.shadow.mapSize.set(1024, 1024);
  key.shadow.camera.left = -12; key.shadow.camera.right = 12;
  key.shadow.camera.top = 12; key.shadow.camera.bottom = -12;
  scene.add(key);
  const rim = new THREE.DirectionalLight(0xe08a4a, 0.35);
  rim.position.set(-8, 4, -6);
  scene.add(rim);

  // Trench backdrop: distant chimneys + god rays + marine snow.
  const backdrop = new THREE.Group();
  const chimneyMat = new THREE.MeshStandardMaterial({ color: 0x14181c, roughness: 0.95 });
  const rng = mulberry32(42);
  for (let i = 0; i < 14; i++) {
    const h = 3 + rng() * 7;
    const cone = new THREE.Mesh(new THREE.CylinderGeometry(0.25 + rng() * 0.4, 0.8 + rng() * 1.1, h, 7), chimneyMat);
    const ang = rng() * Math.PI * 2;
    const dist = 15 + rng() * 14;
    cone.position.set(Math.cos(ang) * dist, h / 2 - 0.5, Math.sin(ang) * dist - 6);
    backdrop.add(cone);
  }
  const rayMat = new THREE.MeshBasicMaterial({ color: 0x9fd4de, transparent: true, opacity: 0.05, depthWrite: false, side: THREE.DoubleSide });
  for (let i = 0; i < 4; i++) {
    const ray = new THREE.Mesh(new THREE.ConeGeometry(2.2 + i, 26, 12, 1, true), rayMat);
    ray.position.set(-6 + i * 4, 12, -8 - i * 2);
    ray.rotation.z = 0.18;
    backdrop.add(ray);
  }
  scene.add(backdrop);

  // Marine snow.
  const snowCount = 420;
  const snowPos = new Float32Array(snowCount * 3);
  for (let i = 0; i < snowCount; i++) {
    snowPos[i * 3] = (rng() - 0.5) * 30;
    snowPos[i * 3 + 1] = rng() * 12;
    snowPos[i * 3 + 2] = (rng() - 0.5) * 30;
  }
  const snowGeo = new THREE.BufferGeometry();
  snowGeo.setAttribute('position', new THREE.BufferAttribute(snowPos, 3));
  snowPoints = new THREE.Points(snowGeo, new THREE.PointsMaterial({ color: 0xcfe6ea, size: 0.07, transparent: true, opacity: 0.55 }));
  scene.add(snowPoints);

  // Bubble particle pool (feel bursts).
  const bubCount = 300;
  const bubPos = new Float32Array(bubCount * 3);
  const bubGeo = new THREE.BufferGeometry();
  bubGeo.setAttribute('position', new THREE.BufferAttribute(bubPos, 3));
  const bubPoints = new THREE.Points(bubGeo, new THREE.PointsMaterial({ color: 0xdff4f7, size: 0.11, transparent: true, opacity: 0.85 }));
  bubPoints.frustumCulled = false;
  scene.add(bubPoints);
  bubblePool = {
    points: bubPoints,
    parts: Array.from({ length: bubCount }, () => ({ x: 0, y: -99, z: 0, vx: 0, vy: 0, vz: 0, life: 0 })),
    cursor: 0,
  };

  window.addEventListener('resize', onResize);
  renderer.domElement.addEventListener('webglcontextlost', (e) => { e.preventDefault(); });
}

function onResize() {
  if (!renderer || !camera) return;
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
  fitCamera();
}

function fitCamera() {
  if (!camera || !state.run) return;
  const reef = state.run.reef;
  const span = Math.max(reef.cols, reef.rows);
  const aspect = window.innerWidth / Math.max(1, window.innerHeight);
  const dist = span * (aspect < 1 ? 2.05 : 1.42);
  const steep = span >= 15 ? { y: 1.3, z: 0.54 } : { y: 1.12, z: 0.66 };
  camBase.set(0, dist * steep.y, dist * steep.z); // steeper isometric: less occlusion on big reefs (M2 playtest fix)
  // In the menu the demo reef sits right of the panel so the live
  // scene reads beside it, never hidden behind it.
  const menuOffset = state.demo && aspect >= 1 ? -span * 0.42 : 0;
  camTarget.set(menuOffset, 0, 0.4);
}

function spawnBubbles(wx, wz, n, spread = 0.35, up = 1.1) {
  if (!bubblePool) return;
  const rng = Math.random;
  for (let i = 0; i < n; i++) {
    const p = bubblePool.parts[bubblePool.cursor];
    bubblePool.cursor = (bubblePool.cursor + 1) % bubblePool.parts.length;
    p.x = wx + (rng() - 0.5) * spread;
    p.y = 0.25 + rng() * 0.4;
    p.z = wz + (rng() - 0.5) * spread;
    p.vx = (rng() - 0.5) * 0.35;
    p.vy = up * (0.6 + rng() * 0.7);
    p.vz = (rng() - 0.5) * 0.35;
    p.life = 0.7 + rng() * 0.8;
  }
}
function bubblesAlive() {
  if (!bubblePool) return 0;
  return bubblePool.parts.filter((p) => p.life > 0).length;
}

function buildDiver() {
  const group = new THREE.Group();
  const brass = new THREE.MeshStandardMaterial({ color: 0xb08d57, metalness: 0.85, roughness: 0.35 });
  const brassBright = new THREE.MeshStandardMaterial({ color: 0xd9b77c, metalness: 0.9, roughness: 0.25 });
  const suit = new THREE.MeshStandardMaterial({ color: 0x6b5a43, roughness: 0.9 });
  const darkGlass = new THREE.MeshStandardMaterial({ color: 0x0a1a20, metalness: 0.4, roughness: 0.15 });
  // Body: canvas standard dress.
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.26, 0.52, 10), suit);
  body.position.y = 0.42; body.castShadow = true;
  group.add(body);
  const belt = new THREE.Mesh(new THREE.CylinderGeometry(0.27, 0.27, 0.08, 10), brass);
  belt.position.y = 0.3;
  group.add(belt);
  // Legs + boots.
  for (const sx of [-0.11, 0.11]) {
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.08, 0.3, 8), suit);
    leg.position.set(sx, 0.15, 0); leg.castShadow = true;
    group.add(leg);
    const boot = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.07, 0.22), new THREE.MeshStandardMaterial({ color: 0x3a332a, roughness: 0.8 }));
    boot.position.set(sx, 0.035, 0.03);
    group.add(boot);
  }
  // Arms.
  for (const sx of [-0.3, 0.3]) {
    const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.06, 0.4, 8), suit);
    arm.position.set(sx, 0.5, 0);
    arm.rotation.z = sx > 0 ? -0.35 : 0.35;
    arm.castShadow = true;
    group.add(arm);
  }
  // Brass helmet with porthole.
  const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.21, 18, 14), brassBright);
  helmet.position.y = 0.84; helmet.castShadow = true;
  group.add(helmet);
  const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.2, 0.1, 12), brass);
  collar.position.y = 0.66;
  group.add(collar);
  const porthole = new THREE.Mesh(new THREE.TorusGeometry(0.09, 0.025, 8, 18), brass);
  porthole.position.set(0, 0.84, 0.19);
  group.add(porthole);
  const glass = new THREE.Mesh(new THREE.CircleGeometry(0.085, 18), darkGlass);
  glass.position.set(0, 0.84, 0.195);
  group.add(glass);
  // Air hose stub on top.
  const hose = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.22, 8), brass);
  hose.position.set(0.08, 1.05, -0.04); hose.rotation.z = -0.4;
  group.add(hose);
  // Pearl net at the side: gathered pearls appear here.
  const netGroup = new THREE.Group();
  netGroup.position.set(0.34, 0.34, 0.08);
  const netMat = new THREE.MeshStandardMaterial({ color: 0x8a7a5c, roughness: 1, wireframe: true });
  const net = new THREE.Mesh(new THREE.SphereGeometry(0.16, 8, 6), netMat);
  netGroup.add(net);
  const netPearls = [];
  const pearlMat = new THREE.MeshStandardMaterial({ color: 0xf6f1e2, metalness: 0.25, roughness: 0.2, emissive: 0x554e3a, emissiveIntensity: 0.5 });
  for (let i = 0; i < 3; i++) {
    const p = new THREE.Mesh(new THREE.SphereGeometry(0.055, 10, 8), pearlMat);
    p.position.set((i - 1) * 0.07, -0.03 + (i % 2) * 0.06, 0.02);
    p.visible = false;
    netGroup.add(p);
    netPearls.push(p);
  }
  group.add(netGroup);
  return { group, netPearls, helmet };
}

function buildReefView(reef) {
  if (!scene) return;
  if (reefGroup) {
    scene.remove(reefGroup);
    reefGroup.traverse((o) => { if (o.geometry) o.geometry.dispose(); });
  }
  reefGroup = new THREE.Group();
  pearlMeshes = [];
  const basaltTex = basaltTexture();
  const sandTex = sandTexture();
  sandTex.repeat.set(reef.cols, reef.rows);

  // Sand floor + surrounding trench floor.
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(reef.cols, reef.rows),
    new THREE.MeshStandardMaterial({ map: sandTex, roughness: 1 }),
  );
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  floor.name = 'floor';
  reefGroup.add(floor);
  const outer = new THREE.Mesh(
    new THREE.PlaneGeometry(80, 80),
    new THREE.MeshStandardMaterial({ color: 0x2c2f2c, roughness: 1 }),
  );
  outer.rotation.x = -Math.PI / 2;
  outer.position.y = -0.06;
  outer.receiveShadow = true;
  reefGroup.add(outer);

  // Floor grid lines: cell edges read at a glance so corridors and
  // columns can be counted in the isometric view (Reef 12 fix).
  {
    const pts = [];
    const hw = reef.cols / 2, hh = reef.rows / 2;
    for (let gx = 0; gx <= reef.cols; gx++) pts.push(-hw + gx, 0.015, -hh, -hw + gx, 0.015, hh);
    for (let gz = 0; gz <= reef.rows; gz++) pts.push(-hw, 0.015, -hh + gz, hw, 0.015, -hh + gz);
    const gg = new THREE.BufferGeometry();
    gg.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    const grid = new THREE.LineSegments(gg, new THREE.LineBasicMaterial({ color: 0x14181a, transparent: true, opacity: 0.35 }));
    reefGroup.add(grid);
  }

  // Diver locator ring: marks the diver's own cell (where things ARE,
  // never where to go) so the diver reads inside single-cell slots.
  diverRing = new THREE.Mesh(
    new THREE.RingGeometry(0.3, 0.44, 28),
    new THREE.MeshBasicMaterial({ color: 0xe8b45a, transparent: true, opacity: 0.8, side: THREE.DoubleSide, depthWrite: false }),
  );
  diverRing.rotation.x = -Math.PI / 2;
  diverRing.position.y = 0.03;
  diverRing.renderOrder = 2;
  reefGroup.add(diverRing);
  // Gather glint ring (M3): expands from the pearl bed on gather.
  glintRing = new THREE.Mesh(
    new THREE.RingGeometry(0.2, 0.34, 28),
    new THREE.MeshBasicMaterial({ color: 0xfff3c9, transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false }),
  );
  glintRing.rotation.x = -Math.PI / 2;
  glintRing.position.y = 0.06;
  glintRing.renderOrder = 3;
  reefGroup.add(glintRing);

  // Basalt walls.
  const wallMat = new THREE.MeshStandardMaterial({ map: basaltTex, roughness: 0.95 });
  const wallGeo = new THREE.BoxGeometry(0.98, 1, 0.98);
  wallMeshes = [];
  const rng = mulberry32(reef.id * 31 + 7);
  for (let y = 0; y < reef.rows; y++) {
    for (let x = 0; x < reef.cols; x++) {
      if (!reef.walls[y][x]) continue;
      const { wx, wz } = cellToWorld(reef, x, y);
      const h = 0.42 + rng() * 0.2; // low ridges: corridors behind stay readable (M2 playtest fix)
      const wall = new THREE.Mesh(wallGeo, wallMat.clone());
      wall.material.transparent = true;
      wallMeshes.push({ mesh: wall, x, y });
      wall.scale.y = h;
      wall.position.set(wx, h / 2, wz);
      wall.castShadow = true; wall.receiveShadow = true;
      reefGroup.add(wall);
    }
  }

  // Pearl beds: shell + glowing pearl.
  const shellMat = new THREE.MeshStandardMaterial({ color: 0xc9b8a3, roughness: 0.6 });
  const pearlMat = new THREE.MeshStandardMaterial({ color: 0xf8f3e4, metalness: 0.3, roughness: 0.15, emissive: 0x8a7f5c, emissiveIntensity: 0.9 });
  reef.pearlStarts.forEach((p, i) => {
    const { wx, wz } = cellToWorld(reef, p.x, p.y);
    const bed = new THREE.Group();
    const shell = new THREE.Mesh(new THREE.SphereGeometry(0.3, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), shellMat);
    shell.scale.set(1, 0.45, 1);
    shell.rotation.x = Math.PI;
    shell.position.y = 0.14;
    shell.castShadow = true;
    bed.add(shell);
    const pearl = new THREE.Mesh(new THREE.SphereGeometry(0.13, 14, 10), pearlMat);
    pearl.position.y = 0.2;
    pearl.castShadow = true;
    bed.add(pearl);
    // Cell marker: a coral-amber ring on the sand under the bed so the
    // pearl's exact grid cell reads in the isometric view (M1 playtest fix).
    const marker = new THREE.Mesh(
      new THREE.RingGeometry(0.34, 0.46, 24),
      new THREE.MeshBasicMaterial({ color: 0xd98a3d, transparent: true, opacity: 0.85, side: THREE.DoubleSide }),
    );
    marker.rotation.x = -Math.PI / 2;
    marker.position.y = 0.02;
    bed.add(marker);
    bed.position.set(wx, 0, wz);
    reefGroup.add(bed);
    pearlMeshes.push({ bed, pearl, marker, index: i });
  });

  // Vent chimneys (cold in M1 — seeds for M4 eruptions). M3: warm
  // ember rim + idle wisp source so they read as chimneys, not rocks.
  const ventMat = new THREE.MeshStandardMaterial({ color: 0x1c1f23, roughness: 0.95 });
  const ventRimMat = new THREE.MeshStandardMaterial({ color: 0x8a5a33, roughness: 0.85, emissive: 0x5a2e12, emissiveIntensity: 0.55 });
  ventMeshes = [];
  for (const v of reef.vents) {
    const { wx, wz } = cellToWorld(reef, v.x, v.y);
    const chim = new THREE.Group();
    const cone = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.34, 0.62, 9), ventMat);
    cone.position.y = 0.31; cone.castShadow = true;
    chim.add(cone);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.13, 0.045, 8, 14), ventRimMat);
    rim.rotation.x = Math.PI / 2;
    rim.position.y = 0.62;
    chim.add(rim);
    const ember = new THREE.Mesh(new THREE.SphereGeometry(0.07, 8, 6), new THREE.MeshStandardMaterial({ color: 0xe0684a, emissive: 0xb23c1a, emissiveIntensity: 1.1 }));
    ember.position.y = 0.6;
    chim.add(ember);
    chim.position.set(wx, 0, wz);
    reefGroup.add(chim);
    ventMeshes.push({ group: chim, ember, wx, wz });
  }

  // Air pockets (inert seeds in M1): glassy domes on the sand.
  const pocketMat = new THREE.MeshStandardMaterial({ color: 0x9fd4de, transparent: true, opacity: 0.32, roughness: 0.1, metalness: 0.1 });
  for (const pk of reef.pocketStarts) {
    const { wx, wz } = cellToWorld(reef, pk.x, pk.y);
    const dome = new THREE.Mesh(new THREE.SphereGeometry(0.34, 14, 10, 0, Math.PI * 2, 0, Math.PI / 2), pocketMat);
    dome.position.set(wx, 0.02, wz);
    reefGroup.add(dome);
  }

  // Dive bell at the bell cell: brass dome, lamp, cable.
  const bellPos = cellToWorld(reef, reef.bell.x, reef.bell.y);
  const bellGroup = new THREE.Group();
  const brass = new THREE.MeshStandardMaterial({ color: 0xb08d57, metalness: 0.85, roughness: 0.35, transparent: true });
  bellFadeMats = [brass];
  const dome = new THREE.Mesh(new THREE.SphereGeometry(0.42, 18, 12, 0, Math.PI * 2, 0, Math.PI / 2), brass);
  dome.position.y = 0.34; dome.castShadow = true;
  bellGroup.add(dome);
  const skirt = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.46, 0.34, 18, 1, true), brass);
  skirt.position.y = 0.17; skirt.castShadow = true;
  bellGroup.add(skirt);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.46, 0.04, 8, 22), brass);
  ring.rotation.x = Math.PI / 2; ring.position.y = 0.04;
  bellGroup.add(ring);
  bellLamp = new THREE.Mesh(
    new THREE.SphereGeometry(0.09, 12, 10),
    new THREE.MeshStandardMaterial({ color: 0xffd9a0, emissive: 0xffb46b, emissiveIntensity: 1.2 }),
  );
  bellLamp.position.y = 0.86;
  bellGroup.add(bellLamp);
  const cable = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 9, 6), new THREE.MeshStandardMaterial({ color: 0x2a2a2e, roughness: 0.7 }));
  cable.position.y = 5.2;
  bellGroup.add(cable);
  bellLight = new THREE.PointLight(0xffb46b, 6, 7, 1.6);
  bellLight.position.y = 1.0;
  bellGroup.add(bellLight);
  bellGroup.position.set(bellPos.wx, 0, bellPos.wz);
  reefGroup.add(bellGroup);

  scene.add(reefGroup);

  // Diver (rebuilt per reef view so net state resets cleanly).
  if (diverGroup) scene.remove(diverGroup);
  const built = buildDiver();
  diverGroup = built.group;
  diverParts = built;
  scene.add(diverGroup);
  syncDiverVisual(true);
  syncPearlVisuals();
  fitCamera();
}

function syncPearlVisuals() {
  if (!state.run) return;
  for (const pm of pearlMeshes) {
    const gathered = !!(state.run.gatheredMask & (1 << pm.index));
    pm.pearl.visible = !gathered;
    if (pm.marker) pm.marker.visible = !gathered;
  }
  if (diverParts) {
    diverParts.netPearls.forEach((p, i) => { p.visible = i < state.run.gatheredCount; });
  }
  if (bellLamp) {
    const all = state.run.gatheredCount === state.run.reef.pearlStarts.length;
    const base = all ? 3.4 : 1.2;
    bellLamp.material.emissiveIntensity = base + state.bellFlare * 3;
    if (bellLight) bellLight.intensity = (all ? 15 : 6) + state.bellFlare * 18;
  }
}

function syncDiverVisual(snap = false) {
  if (!state.run || !diverGroup) return;
  const { wx, wz } = cellToWorld(state.run.reef, state.run.diver.x, state.run.diver.y);
  // M3: on the bell cell, stand the diver at the bell's rim so the
  // helmet reads beside the dome instead of inside it at spawn.
  const onBellCell = state.run.diver.x === state.run.reef.bell.x && state.run.diver.y === state.run.reef.bell.y;
  diverVis.tx = wx + (onBellCell ? 0.28 : 0);
  diverVis.tz = wz + (onBellCell ? 0.28 : 0);
  const dirAngle = [Math.PI, Math.PI / 2, 0, -Math.PI / 2][state.run.facing];
  diverVis.tangle = dirAngle;
  if (snap) {
    diverVis.x = wx; diverVis.z = wz; diverVis.angle = dirAngle;
    diverGroup.position.set(wx, 0, wz);
    diverGroup.rotation.y = dirAngle;
  }
}

// ------------------------------------------------------------------ feel
function fireFx(kind, opts = {}) {
  const spec = FEEDBACK[kind] || FEEDBACK.step;
  fxCounts[kind] = (fxCounts[kind] || 0) + 1;
  const shakeSetting = (settings.shake ?? 100) / 100;
  state.trauma = clamp(state.trauma + spec.trauma * shakeSetting, 0, 1);
  if (spec.hitStop > 0) {
    state.timeScale = 0.05;
    state.hitStopUntil = performance.now() + spec.hitStop * 1000;
  }
  if (spec.flash > 0 && settings.flash !== false) {
    state.flashT = spec.flash;
    $('hit-flash').style.opacity = String(spec.flash);
  }
  if (state.run && diverGroup) {
    const spread = kind === 'clear' ? 1.4 : kind === 'vent' ? 0.9 : 0.35;
    const up = kind === 'vent' ? 2.2 : kind === 'clear' ? 1.8 : 1.1;
    spawnBubbles(diverGroup.position.x, diverGroup.position.z, spec.particles, spread, up);
    // M3: gather bursts also spawn at the pearl bed for legibility.
    if (kind === 'gather' && opts.pearlPos) {
      spawnBubbles(opts.pearlPos.wx, opts.pearlPos.wz, 14, 0.5, 1.4);
    }
    if (kind === 'clear' && state.run) {
      const bp = cellToWorld(state.run.reef, state.run.reef.bell.x, state.run.reef.bell.y);
      spawnBubbles(bp.wx, bp.wz, 30, 0.8, 2.0);
    }
  }
  if (opts.pop) showPop(opts.pop);
  playSfx(spec.sfx);
}
function showPop(text) {
  const el = document.createElement('div');
  el.className = 'pop';
  el.textContent = text;
  el.style.left = `${46 + Math.random() * 8}%`;
  el.style.top = '38%';
  el.style.fontSize = '1.4em';
  $('pops').appendChild(el);
  setTimeout(() => el.remove(), 950);
}
function showToast(text, ms = 2200) {
  const toast = $('hud-toast');
  toast.textContent = text;
  toast.classList.remove('hidden');
  state.toastUntil = performance.now() + ms;
  $('sr-status').textContent = text;
}
function feelInfo() {
  return {
    fxCounts: { ...fxCounts },
    particlesAlive: bubblesAlive(),
    trauma: state.trauma,
    flashT: state.flashT,
    zoomT: 0,
    shakeSetting: (settings.shake ?? 100) / 100,
    flashEnabled: settings.flash !== false,
    bellLamp: bellLamp ? bellLamp.material.emissiveIntensity : 0,
    bellFlare: state.bellFlare,
    snow: snowPoints ? snowPoints.geometry.attributes.position.count : 0,
    netPearls: diverParts ? diverParts.netPearls.filter((p) => p.visible).length : 0,
    fadedWalls: wallMeshes.filter((w) => w.mesh.material.opacity < 0.5).length,
    diverRing: !!diverRing,
    glint: state.glintT > 0,
    bump: state.bumpT > 0,
    vents: ventMeshes.length,
    lowAir: !!(state.run && !state.demo && state.run.air <= 5 && state.run.phase === 'playing'),
  };
}

// ------------------------------------------------------------------ screens
const SCREENS = ['menu', 'reefs', 'howto', 'settings', 'pause', 'complete', 'gameover'];
function showScreen(name) {
  for (const s of SCREENS) $(s).classList.toggle('hidden', s !== name);
  const inGame = name === null;
  $('hud').classList.toggle('hidden', !inGame && name !== 'pause');
  $('dpad').classList.toggle('hidden', !inGame);
}
function pushScreen(name) {
  state.screenStack.push(name);
  showScreen(name);
  const focusId = {
    menu: 'btn-play', reefs: 'btn-reefs-back', howto: 'btn-howto-close',
    settings: 'btn-settings-close', pause: 'btn-resume',
    complete: 'btn-next', gameover: 'btn-retry',
  }[name];
  if (focusId) setTimeout(() => { const el = $(focusId); if (el) el.focus(); }, 30);
}
function popScreen() {
  state.screenStack.pop();
  const top = state.screenStack[state.screenStack.length - 1];
  if (top) showScreen(top);
  else showScreen(null);
}
function resetScreens(name) {
  state.screenStack = name ? [name] : [];
  showScreen(name);
}

function renderReefCards() {
  const grid = $('reef-grid');
  grid.innerHTML = '';
  for (const reef of REEFS) {
    const unlocked = isReefUnlocked(save, reef.id) || urlUnlock;
    const best = save.best[reef.id];
    const card = document.createElement('button');
    card.type = 'button';
    card.className = 'level-card';
    card.disabled = !unlocked;
    card.innerHTML = unlocked
      ? `Reef ${reef.id} — ${reef.name} · ${reef.pearlStarts.length} pearl${reef.pearlStarts.length === 1 ? '' : 's'} · par ${reef.parSteps}${best ? ` · Best ${best.score} <span class="card-rank">RANK ${best.rank || ''}</span>` : ''}`
      : `Reef ${reef.id} — Locked`;
    card.addEventListener('click', () => { playSfx('ui'); startReefById(reef.id); });
    grid.appendChild(card);
  }
  $('reefs-hint').textContent = 'Clear a reef to unlock the next. Ranks: S within 2 steps of par · A within 8 · B any clear.';
}

function updateMenuLines() {
  const cleared = Object.keys(save.best).length;
  $('menu-best').textContent = cleared > 0
    ? `${cleared} of ${REEFS.length} reefs cleared — best scores saved per reef.`
    : 'Twelve reefs to dive. Gather every pearl and surface at the bell.';
}

function nextUnclearedId() {
  for (const reef of REEFS) {
    if (!save.best[reef.id]) return reef.id;
  }
  return REEFS.length;
}

// ------------------------------------------------------------------ game flow
function startDemo() {
  state.demo = true;
  state.demoReef = 1;
  startDemoReef(1);
}
function startDemoReef(id) {
  const run = startRun(id);
  if (!run) return;
  state.run = run;
  state.demoReef = id;
  const sol = solve(run.reef);
  state.demoPath = sol ? sol.path : [];
  state.demoIndex = 0;
  state.demoTimer = 0;
  buildReefView(run.reef);
}
function startReefById(id) {
  const run = startRun(id);
  if (!run) return false;
  state.demo = false;
  state.reefId = id;
  state.run = run;
  state.phase = 'playing';
  state.runTime = 0;
  state.autopilot = false;
  state.autoIndex = 0;
  buildReefView(run.reef);
  resetScreens(null);
  updateHud();
  ensureAudio();
  startMusic();
  showToast(`${run.reef.name} — ${run.reef.hint}`, 3600);
  return true;
}
function restartReef() {
  if (state.demo || !state.run) return;
  const id = state.reefId;
  startReefById(id);
  fireFx('restart');
  showToast('Reef reset — full air.', 1400);
}
function quitToMenu() {
  state.phase = 'menu';
  state.autopilot = false;
  resetScreens('menu');
  renderReefCards();
  updateMenuLines();
  startDemo();
}
function pauseGame() {
  if (state.phase !== 'playing') return;
  state.phase = 'pause';
  pushScreen('pause');
}
function resumeGame() {
  if (state.phase !== 'pause') return;
  state.phase = 'playing';
  state.screenStack = [];
  showScreen(null);
}

function onRunEnd() {
  const run = state.run;
  if (run.phase === 'won') {
    state.bellFlare = 1;
    fireFx('clear', { pop: `+${run.score}` });
    const rank = rankFor(run);
    recordBest(save, run.reef.id, { score: run.score, steps: run.steps, rank, won: true });
    persistSave();
    state.phase = 'complete';
    $('hud-toast').classList.add('hidden'); state.toastUntil = 0;
    $('complete-title').textContent = `${run.reef.name} Cleared`;
    $('complete-score').textContent = `Score ${run.score}`;
    const p = run.scoreParts;
    $('complete-parts').textContent = `Clear ${p.clear} + Pearls ${p.pearls} + Air left ${p.efficiency} = ${run.score}`;
    $('complete-detail').textContent = `Surfaced in ${run.steps} steps (par ${run.reef.parSteps}) with ${run.air} air to spare.`;
    $('complete-rank').textContent = `RANK ${rank}`;
    $('btn-next').disabled = run.reef.id >= REEFS.length;
    pushScreen('complete');
  } else if (run.phase === 'lost') {
    fireFx('fail');
    state.phase = 'gameover';
    $('hud-toast').classList.add('hidden'); state.toastUntil = 0;
    if (run.failReason === 'vent') {
      $('gameover-title').textContent = 'Caught by the Vent';
      $('gameover-detail').textContent = 'The chimney erupted under the diver. Time your crossings — or stay off the vents on eruption turns.';
    } else {
      $('gameover-title').textContent = 'Out of Air';
      $('gameover-detail').textContent = `The tank ran dry with ${run.gatheredCount} of ${run.reef.pearlStarts.length} pearls gathered. Shorter loops, more air.`;
    }
    pushScreen('gameover');
  }
}

function doStep(dirName) {
  if (!state.run || state.demo) return false;
  if (state.phase !== 'playing') return false;
  const run = state.run;
  const ok = simStep(run, dirName);
  if (!ok) {
    state.lastDenied = run.deniedReason;
    // M3: diver bumps toward the blocked cell and back — the denial
    // reads in the world, not only in text.
    const d = DIR_BY_NAME[dirName];
    if (d !== undefined) { state.bumpDir = d; state.bumpT = 0.22; }
    fireFx('denied');
    showToast(DENIED_TEXT[run.deniedReason] || 'That step is blocked.', 1600);
    updateHud();
    return false;
  }
  state.lastDenied = null;
  const ev = run.lastEvent;
  syncDiverVisual();
  syncPearlVisuals();
  if (ev && ev.kind === 'gather') {
    const p = run.reef.pearlStarts[ev.pearl];
    const pearlPos = p ? cellToWorld(run.reef, p.x, p.y) : null;
    state.glintT = 0.45;
    state.glintPos = pearlPos;
    fireFx('gather', { pop: '+500 pearl', pearlPos });
    if (ev.allGathered) {
      playSfx('bellReady');
      showToast('Every pearl gathered — the bell lamp is bright. Surface at the bell!', 2600);
    }
  } else if (ev && ev.kind === 'pocket') {
    fireFx('pocket', { pop: `+${ev.pocketRefill} air` });
  } else if (ev && ev.atBell && !ev.allGathered && run.phase === 'playing') {
    // Stepping onto the bell without every pearl: named, free info.
    fireFx('bell');
    const left = run.reef.pearlStarts.length - run.gatheredCount;
    showToast(`The bell waits — ${left} pearl${left === 1 ? '' : 's'} still on the reef.`, 1800);
  } else {
    fireFx('step');
  }
  if (run.phase === 'lost' && run.failReason === 'vent') fireFx('vent');
  updateHud();
  if (run.phase !== 'playing') onRunEnd();
  return true;
}

function updateHud() {
  const run = state.run;
  if (!run || state.demo) return;
  $('hud-reef').textContent = `Reef ${run.reef.id} — ${run.reef.name}`;
  const t = Math.floor(state.runTime);
  $('hud-time').textContent = `Time ${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
  $('hud-score').textContent = `Score ${run.score}`;
  $('hud-steps').textContent = `Steps ${run.steps} · par ${run.reef.parSteps}`;
  const airEl = $('hud-air');
  airEl.textContent = `AIR ${run.air}`;
  airEl.classList.toggle('low', run.air <= 5 && run.phase === 'playing');
  const fill = $('hud-air-fill');
  if (fill) {
    const pct = Math.max(0, Math.min(100, (run.air / Math.max(1, run.reef.budget)) * 100));
    fill.style.width = `${pct}%`;
    fill.classList.toggle('low', run.air <= 5 && run.phase === 'playing');
  }
  $('hud-pearls-count').textContent = `${run.gatheredCount}/${run.reef.pearlStarts.length}`;
  const pips = $('hud-pearls-pips');
  pips.innerHTML = '';
  run.reef.pearlStarts.forEach((p, i) => {
    const pip = document.createElement('span');
    pip.className = 'pearl-pip' + (run.gatheredMask & (1 << i) ? ' gathered' : '');
    pips.appendChild(pip);
  });
  const left = run.reef.pearlStarts.length - run.gatheredCount;
  $('hud-hint').textContent = left > 0
    ? `${left} pearl${left === 1 ? '' : 's'} to gather — then back to the bell.`
    : 'All pearls gathered — surface at the bell!';
}

// ------------------------------------------------------------------ input
function wireUi() {
  $('btn-play').addEventListener('click', () => { playSfx('ui'); startReefById(nextUnclearedId()); });
  $('btn-reefs').addEventListener('click', () => { playSfx('ui'); renderReefCards(); pushScreen('reefs'); });
  $('btn-reefs-back').addEventListener('click', () => { playSfx('ui'); popScreen(); });
  $('btn-howto').addEventListener('click', () => { playSfx('ui'); pushScreen('howto'); });
  $('btn-howto-close').addEventListener('click', () => { playSfx('ui'); popScreen(); });
  $('btn-settings').addEventListener('click', () => { playSfx('ui'); pushScreen('settings'); });
  $('btn-settings-close').addEventListener('click', () => { playSfx('ui'); popScreen(); });
  $('btn-next').addEventListener('click', () => { playSfx('ui'); startReefById(Math.min(REEFS.length, state.reefId + 1)); });
  $('btn-replay').addEventListener('click', () => { playSfx('ui'); startReefById(state.reefId); });
  $('btn-menu-complete').addEventListener('click', () => { playSfx('ui'); quitToMenu(); });
  $('btn-retry').addEventListener('click', () => { playSfx('ui'); startReefById(state.reefId); });
  $('btn-menu-gameover').addEventListener('click', () => { playSfx('ui'); quitToMenu(); });
  $('btn-resume').addEventListener('click', () => { playSfx('ui'); resumeGame(); });
  $('btn-restart').addEventListener('click', () => { playSfx('ui'); resumeGame(); restartReef(); });
  $('btn-quit').addEventListener('click', () => { playSfx('ui'); quitToMenu(); });
  $('btn-pause').addEventListener('click', () => { playSfx('ui'); pauseGame(); });
  const toggleMute = () => {
    settings.muted = !settings.muted;
    if (masterGain) masterGain.gain.value = settings.muted ? 0 : (settings.volume ?? 0.8);
    persistSave();
    applySettings();
  };
  $('btn-mute-menu').addEventListener('click', toggleMute);
  $('btn-mute-hud').addEventListener('click', toggleMute);
  $('btn-mute-pause').addEventListener('click', toggleMute);
  $('chip-pockets').addEventListener('click', () => {
    playSfx('denied');
    showToast('Air pockets are locked — they refill your tank in later reefs. For now, they are just sand.', 2600);
  });
  $('chip-vents').addEventListener('click', () => {
    playSfx('denied');
    showToast('Vent eruptions are locked — the chimneys are cold in these reefs. Later they erupt on a schedule.', 2600);
  });
  // Step buttons.
  const bindStep = (id, dir) => {
    $(id).addEventListener('click', () => doStep(dir));
  };
  bindStep('btn-up', 'N');
  bindStep('btn-down', 'S');
  bindStep('btn-left', 'W');
  bindStep('btn-right', 'E');
  // Hover tick on menu buttons (small-tier feedback).
  document.querySelectorAll('.btn, .level-card, .step-btn, .chip, .icon-btn').forEach((el) => {
    el.addEventListener('mouseenter', () => { if (audioCtx) tone(700, 0.05, 'sine', 0.04); });
  });
}

function wireSettings() {
  const vol = $('volume-range');
  const shake = $('shake-range');
  vol.value = String(Math.round((settings.volume ?? 0.8) * 100));
  $('volume-value').textContent = `${vol.value}%`;
  shake.value = String(settings.shake ?? 100);
  $('shake-value').textContent = `${shake.value}%`;
  $('music-toggle').checked = settings.music !== false;
  $('sfx-toggle').checked = settings.sfx !== false;
  $('reduce-flashing').checked = settings.flash === false;
  $('text-size-select').value = settings.textSize || 'normal';
  $('high-contrast-toggle').checked = !!settings.contrast;
  vol.addEventListener('input', () => {
    settings.volume = Number(vol.value) / 100;
    $('volume-value').textContent = `${vol.value}%`;
    if (masterGain && !settings.muted) masterGain.gain.value = settings.volume;
    persistSave();
  });
  shake.addEventListener('input', () => {
    settings.shake = Number(shake.value);
    $('shake-value').textContent = `${shake.value}%`;
    persistSave();
  });
  $('music-toggle').addEventListener('change', (e) => {
    settings.music = e.target.checked;
    musicOn = settings.music;
    persistSave();
    if (musicOn) startMusic(); else stopMusic();
  });
  $('sfx-toggle').addEventListener('change', (e) => { settings.sfx = e.target.checked; persistSave(); });
  $('reduce-flashing').addEventListener('change', (e) => { settings.flash = !e.target.checked; persistSave(); applySettings(); });
  $('text-size-select').addEventListener('change', (e) => { settings.textSize = e.target.value; persistSave(); applySettings(); });
  $('high-contrast-toggle').addEventListener('change', (e) => { settings.contrast = e.target.checked; persistSave(); applySettings(); });
}
function applySettings() {
  document.body.classList.toggle('text-large', settings.textSize === 'large');
  document.body.classList.toggle('text-xlarge', settings.textSize === 'xlarge');
  document.body.classList.toggle('high-contrast', !!settings.contrast);
  document.body.classList.toggle('reduce-flashing', settings.flash === false);
  const label = settings.muted ? 'Sound: Off' : 'Sound: On';
  for (const id of ['btn-mute-menu', 'btn-mute-hud', 'btn-mute-pause']) {
    const el = $(id);
    if (el) el.textContent = label;
  }
  if (settings.flash === false) { state.flashT = 0; $('hit-flash').style.opacity = '0'; }
}

function wirePointer() {
  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  renderer.domElement.addEventListener('pointerdown', (e) => {
    if (state.phase !== 'playing' || state.demo || !state.run) return;
    pointer.x = (e.clientX / window.innerWidth) * 2 - 1;
    pointer.y = -(e.clientY / window.innerHeight) * 2 + 1;
    raycaster.setFromCamera(pointer, camera);
    const floor = reefGroup ? reefGroup.getObjectByName('floor') : null;
    if (!floor) return;
    const hits = raycaster.intersectObject(floor);
    if (!hits.length) return;
    const reef = state.run.reef;
    const cx = Math.round(hits[0].point.x + (reef.cols - 1) / 2);
    const cy = Math.round(hits[0].point.z + (reef.rows - 1) / 2);
    const dx = cx - state.run.diver.x;
    const dy = cy - state.run.diver.y;
    if (Math.abs(dx) + Math.abs(dy) === 1) {
      const dir = dx === 1 ? 'E' : dx === -1 ? 'W' : dy === 1 ? 'S' : 'N';
      doStep(dir);
    } else if (dx !== 0 || dy !== 0) {
      showToast('Step to a cell next to the diver.', 1400);
    }
  });
}

window.addEventListener('keydown', (e) => {
  const key = e.key;
  if (state.phase === 'playing') {
    const map = {
      ArrowUp: 'N', ArrowDown: 'S', ArrowLeft: 'W', ArrowRight: 'E',
      w: 'N', s: 'S', a: 'W', d: 'E', W: 'N', S: 'S', A: 'W', D: 'E',
    };
    if (map[key]) { e.preventDefault(); doStep(map[key]); return; }
    if (key === 'r' || key === 'R') { restartReef(); return; }
    if (key === 'p' || key === 'P') { pauseGame(); return; }
    if (key === 'Escape') { pauseGame(); return; }
  } else if (state.phase === 'pause') {
    if (key === 'Enter' || key === 'Escape' || key === 'p' || key === 'P') { resumeGame(); return; }
  } else {
    if (key === 'Escape' && state.screenStack.length > 1) { popScreen(); return; }
  }
  if (key === 'm' || key === 'M') {
    settings.muted = !settings.muted;
    if (masterGain) masterGain.gain.value = settings.muted ? 0 : (settings.volume ?? 0.8);
    persistSave();
    applySettings();
  }
});

// ------------------------------------------------------------------ hooks
function info() {
  const run = state.run;
  const W = window.innerWidth;
  const H = window.innerHeight;
  if (!run) return { phase: state.phase, steps: 0, layout: { W, H, portrait: H > W } };
  return {
    phase: run.phase,
    steps: run.steps,
    air: run.air,
    budget: run.reef.budget,
    gathered: run.gatheredCount,
    total: run.reef.pearlStarts.length,
    diver: { x: run.diver.x, y: run.diver.y },
    facing: run.facing,
    score: run.score,
    pearls: run.reef.pearlStarts.map((p, i) => ({ x: p.x, y: p.y, gathered: !!(run.gatheredMask & (1 << i)) })),
    layout: { W, H, portrait: H > W },
  };
}
function cellScreen(x, y) {
  if (!state.run || !camera) return { x: 0, y: 0 };
  const { wx, wz } = cellToWorld(state.run.reef, x, y);
  const v = new THREE.Vector3(wx, 0.3, wz).project(camera);
  return { x: (v.x * 0.5 + 0.5) * window.innerWidth, y: (-v.y * 0.5 + 0.5) * window.innerHeight };
}

window.__reef = {
  version: VERSION,
  reefs: () => REEFS.map((r) => ({
    id: r.id, name: r.name, pearls: r.pearlStarts.length,
    budget: r.budget, parSteps: r.parSteps,
    cols: r.cols, rows: r.rows,
  })),
  solution: (n) => {
    const reef = reefById(n);
    if (!reef) return null;
    const sol = solve(reef);
    if (!sol) return null;
    return { steps: sol.steps, path: sol.path.map((d) => DIRS[d].name) };
  },
  get state() {
    return {
      phase: state.phase, reefId: state.reefId, run: state.run,
      demo: state.demo, demoReef: state.demoReef,
      screenStack: [...state.screenStack],
    };
  },
  get save() { return save; },
  info,
  startReef: (n) => startReefById(n),
  step: (dir) => doStep(dir),
  restart: () => restartReef(),
  cellScreen,
  autopilot: (on) => {
    state.autopilot = !!on;
    if (on && state.run) {
      const sol = solve(state.run.reef);
      state.autoPath = sol ? sol.path : [];
      state.autoIndex = 0;
      state.autoTimer = 0.2;
    }
  },
  pause: () => pauseGame(),
  resume: () => resumeGame(),
  quitToMenu: () => quitToMenu(),
  feel: feelInfo,
  audio: audioInfo,
  setShake: (v) => { settings.shake = Math.round(v * 100); persistSave(); applySettings(); },
  setFlash: (on) => { settings.flash = !!on; persistSave(); applySettings(); },
  setMusic: (on) => { settings.music = !!on; musicOn = !!on; persistSave(); if (on) startMusic(); else stopMusic(); },
  setTextSize: (v) => { settings.textSize = v; persistSave(); applySettings(); },
  setContrast: (on) => { settings.contrast = !!on; persistSave(); applySettings(); },
};

// ------------------------------------------------------------------ loop
let lastNow = performance.now();
function loop(now) {
  requestAnimationFrame(loop);
  const rawDt = Math.min(0.1, (now - lastNow) / 1000);
  lastNow = now;
  fpsSamples.push(1 / Math.max(rawDt, 0.0001));
  if (fpsSamples.length > 60) fpsSamples.shift();
  if (state.hitStopUntil && now > state.hitStopUntil) {
    state.timeScale = 1;
    state.hitStopUntil = 0;
  }
  const dt = rawDt * state.timeScale;

  // Trauma decay (real time, so shake settles during hit-stop).
  state.trauma = Math.max(0, state.trauma - rawDt * 1.8);
  if (state.flashT > 0) {
    state.flashT = Math.max(0, state.flashT - rawDt * 2.2);
    $('hit-flash').style.opacity = String(state.flashT);
  }
  if (state.toastUntil && now > state.toastUntil) {
    $('hud-toast').classList.add('hidden');
    state.toastUntil = 0;
  }
  const perf = $('perf-readout');
  if (perf && fpsSamples.length) {
    const avg = fpsSamples.reduce((a, b) => a + b, 0) / fpsSamples.length;
    perf.textContent = `Performance: ${Math.round(avg)} fps`;
  }

  if (state.phase === 'playing' && !state.demo) {
    state.runTime += dt;
    if (state.run) state.run.time = state.runTime;
    updateHudTimeOnly();
  }

  // Demo diver: solver loop behind the menu.
  if (state.demo && state.run) {
    state.demoTimer += dt;
    if (state.demoTimer > 0.55) {
      state.demoTimer = 0;
      if (state.demoIndex < state.demoPath.length && state.run.phase === 'playing') {
        simStep(state.run, state.demoPath[state.demoIndex++]);
        syncDiverVisual();
        syncPearlVisuals();
        if (state.run.lastEvent && state.run.lastEvent.kind === 'gather') {
          spawnBubbles(diverGroup.position.x, diverGroup.position.z, 10);
        }
      } else {
        const next = (state.demoReef % REEFS.length) + 1;
        startDemoReef(next);
      }
    }
  }

  // Autopilot: solver route through public steps (playtest hook).
  if (state.autopilot && !state.demo && state.run && state.phase === 'playing') {
    state.autoTimer += dt;
    if (state.autoTimer > 0.28 && state.autoIndex < state.autoPath.length) {
      state.autoTimer = 0;
      doStep(DIRS[state.autoPath[state.autoIndex++]].name);
    }
  }

  // Diver tween + bob (+ M3 denied bump nudge).
  if (diverGroup) {
    const k = 1 - Math.pow(0.0001, dt); // fast ease-out
    diverVis.x += (diverVis.tx - diverVis.x) * Math.min(1, k * 1.6);
    diverVis.z += (diverVis.tz - diverVis.z) * Math.min(1, k * 1.6);
    let da = diverVis.tangle - diverVis.angle;
    while (da > Math.PI) da -= Math.PI * 2;
    while (da < -Math.PI) da += Math.PI * 2;
    diverVis.angle += da * Math.min(1, dt * 14);
    const bob = Math.sin(now / 620) * 0.03;
    let bx = 0, bz = 0;
    if (state.bumpT > 0) {
      state.bumpT = Math.max(0, state.bumpT - rawDt);
      const nudge = Math.sin((0.22 - state.bumpT) / 0.22 * Math.PI) * 0.16;
      bx = DIRS[state.bumpDir].x * nudge;
      bz = DIRS[state.bumpDir].y * nudge;
    }
    diverGroup.position.set(diverVis.x + bx, bob, diverVis.z + bz);
    diverGroup.rotation.y = diverVis.angle;
    // M3: continuous helmet bubble stream — the diver breathes.
    if (state.run && state.run.phase === 'playing') {
      state.helmetTimer += dt;
      if (state.helmetTimer > 0.5) {
        state.helmetTimer = 0;
        spawnBubbles(diverVis.x + 0.08, diverVis.z - 0.04, 2, 0.08, 0.7);
      }
    }
  }
  // M3: vent idle wisps — slow ember motes from each chimney.
  if (ventMeshes.length && state.run && state.run.phase === 'playing') {
    state.ventTimer += dt;
    if (state.ventTimer > 0.35) {
      state.ventTimer = 0;
      for (const vm of ventMeshes) {
        spawnBubbles(vm.wx, vm.wz, 1, 0.1, 0.55);
        if (vm.ember) vm.ember.material.emissiveIntensity = 0.9 + Math.sin(now / 400 + vm.wx) * 0.4;
      }
    }
  }
  // M3: gather glint ring expands and fades.
  if (glintRing) {
    if (state.glintT > 0 && state.glintPos) {
      state.glintT = Math.max(0, state.glintT - rawDt);
      const p = 1 - state.glintT / 0.45;
      const s = 0.5 + p * 2.2;
      glintRing.scale.set(s, s, s);
      glintRing.position.x = state.glintPos.wx;
      glintRing.position.z = state.glintPos.wz;
      glintRing.material.opacity = (1 - p) * 0.9;
    } else {
      glintRing.material.opacity = 0;
    }
  }
  // M3: low-air heartbeat + bell flare decay.
  if (state.run && !state.demo && state.phase === 'playing' && state.run.phase === 'playing' && state.run.air <= 5) {
    state.lowAirTick += rawDt;
    if (state.lowAirTick > 1.0) { state.lowAirTick = 0; playSfx('lowair'); }
  } else {
    state.lowAirTick = 0;
  }
  if (state.bellFlare > 0) {
    state.bellFlare = Math.max(0, state.bellFlare - rawDt * 0.5);
    syncPearlVisuals();
  }

  // Bubbles.
  if (bubblePool) {
    const pos = bubblePool.points.geometry.attributes.position;
    bubblePool.parts.forEach((p, i) => {
      if (p.life > 0) {
        p.life -= dt;
        p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
        p.vy += dt * 0.6;
      } else {
        p.y = -99;
      }
      pos.setXYZ(i, p.x, p.y, p.z);
    });
    pos.needsUpdate = true;
  }
  // Marine snow drift.
  if (snowPoints) {
    snowPoints.rotation.y += dt * 0.008;
    snowPoints.position.y = Math.sin(now / 4000) * 0.3;
  }
  // Pearl glint pulse.
  if (pearlMeshes.length) {
    const pulse = 0.85 + Math.sin(now / 480) * 0.25;
    for (const pm of pearlMeshes) {
      if (pm.pearl.visible) pm.pearl.material.emissiveIntensity = pulse;
    }
  }

  // Wall cutaway: basalt between the camera and the diver fades so
  // single-cell corridors and the top row stay readable (Reef 12 fix).
  // M3: faded walls also darken so their tops never read as floor.
  if (state.run && wallMeshes.length) {
    const dv = state.run.diver;
    for (const w of wallMeshes) {
      const hides = w.y > dv.y && w.y - dv.y <= 2 && Math.abs(w.x - dv.x) <= 1;
      const target = hides ? 0.15 : 1;
      const m = w.mesh.material;
      m.opacity += (target - m.opacity) * Math.min(1, dt * 10);
      const shade = 0.35 + m.opacity * 0.65;
      m.color.setScalar(shade);
      w.mesh.castShadow = m.opacity > 0.5;
    }
    if (diverRing) {
      diverRing.position.x = diverVis.x;
      diverRing.position.z = diverVis.z;
      diverRing.material.opacity = 0.6 + Math.sin(now / 320) * 0.2;
    }
    if (bellFadeMats.length) {
      const onBell = dv.x === state.run.reef.bell.x && dv.y === state.run.reef.bell.y;
      for (const m of bellFadeMats) m.opacity = onBell ? 0.35 : 1;
    }
  }

  // Camera: base + trauma shake (visual only).
  if (camera) {
    const shake = state.trauma * state.trauma * ((settings.shake ?? 100) / 100);
    const sx = (Math.random() - 0.5) * shake * 0.5;
    const sy = (Math.random() - 0.5) * shake * 0.35;
    camera.position.set(camBase.x + sx, camBase.y + sy, camBase.z);
    camera.lookAt(camTarget);
  }

  if (renderer && scene && camera) renderer.render(scene, camera);
}
function updateHudTimeOnly() {
  const t = Math.floor(state.runTime);
  $('hud-time').textContent = `Time ${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
}

// ------------------------------------------------------------------ boot
initThree();
applySettings();
wireSettings();
wireUi();
if (renderer) wirePointer();
state.selectedReef = nextUnclearedId();
renderReefCards();
updateMenuLines();
if (urlReef >= 1 && urlReef <= REEFS.length) {
  startReefById(urlReef);
} else {
  resetScreens('menu');
  startDemo();
}
requestAnimationFrame(loop);
