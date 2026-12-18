/* ============================================================
   PRISON WALL — WARDEN VANCE  (v8)
   - Top toolbar HUD (fixed layout: 5 shop cells + kill strip)
   - Boss uses guns escalating by power (starts with Pistol)
   - Boss teleports ANYWHERE, leaves mines, kills guards
   - Friendly fire (Vance↔guards, guard↔guard)
   - Web Audio synthesized SFX
   - Guards are PRIMARY target for Boss / Enforcers / Hitmen
   - More Hitmen, especially when guards are on the field
   - Esc pause / resume
   - 10 guards · 11 player guns · repurchasable HP & armor
   ============================================================ */

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const W = canvas.width, H = canvas.height;

// ============================================================
//  AUDIO (Web Audio — synthesized, no files)
// ============================================================
let audioCtx = null;
let audioUnlocked = false;

function unlockAudio() {
  if (audioUnlocked) return;
  try {
    audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    audioUnlocked = true;
  } catch (e) { /* no audio available */ }
}

function beep({ freq = 440, dur = 0.08, type = 'square', vol = 0.08, slideTo = null }) {
  if (!audioUnlocked || !audioCtx) return;
  const t = audioCtx.currentTime;
  const osc = audioCtx.createOscillator();
  const gain = audioCtx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t);
  if (slideTo !== null) osc.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t + dur);
  gain.gain.setValueAtTime(vol, t);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  osc.connect(gain).connect(audioCtx.destination);
  osc.start(t);
  osc.stop(t + dur + 0.02);
}

function noise({ dur = 0.15, vol = 0.08, filterFreq = 1200 }) {
  if (!audioUnlocked || !audioCtx) return;
  const t = audioCtx.currentTime;
  const len = Math.floor(audioCtx.sampleRate * dur);
  const buf = audioCtx.createBuffer(1, len, audioCtx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1);
  const src = audioCtx.createBufferSource();
  src.buffer = buf;
  const flt = audioCtx.createBiquadFilter();
  flt.type = 'lowpass';
  flt.frequency.value = filterFreq;
  const gain = audioCtx.createGain();
  gain.gain.setValueAtTime(vol, t);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(flt).connect(gain).connect(audioCtx.destination);
  src.start(t);
}

const SFX = {
  playerShot:   () => beep({ freq: 720, dur: 0.05, type: 'square', vol: 0.04, slideTo: 380 }),
  guardShot:    () => beep({ freq: 900, dur: 0.04, type: 'square', vol: 0.03, slideTo: 520 }),
  enemyShot:    () => beep({ freq: 320, dur: 0.07, type: 'sawtooth', vol: 0.04, slideTo: 180 }),
  bossShot:     () => beep({ freq: 220, dur: 0.09, type: 'sawtooth', vol: 0.05, slideTo: 100 }),
  hitEnemy:     () => noise({ dur: 0.06, vol: 0.05, filterFreq: 1800 }),
  hitGuard:     () => beep({ freq: 500, dur: 0.05, type: 'triangle', vol: 0.04, slideTo: 300 }),
  hitVance:     () => beep({ freq: 200, dur: 0.15, type: 'sawtooth', vol: 0.09, slideTo: 80 }),
  killEnemy:    () => noise({ dur: 0.2, vol: 0.07, filterFreq: 900 }),
  explosion:    () => { noise({ dur: 0.4, vol: 0.14, filterFreq: 600 }); beep({ freq: 120, dur: 0.35, type: 'sine', vol: 0.1, slideTo: 40 }); },
  bossTeleport: () => { beep({ freq: 880, dur: 0.18, type: 'sine', vol: 0.07, slideTo: 200 }); },
  bossDown:     () => { noise({ dur: 0.7, vol: 0.18, filterFreq: 500 }); beep({ freq: 80, dur: 0.6, type: 'sawtooth', vol: 0.14, slideTo: 30 }); },
  upgrade:      () => { beep({ freq: 660, dur: 0.1, type: 'square', vol: 0.06 }); beep({ freq: 990, dur: 0.12, type: 'square', vol: 0.05 }); },
  deny:         () => beep({ freq: 200, dur: 0.12, type: 'square', vol: 0.05, slideTo: 140 }),
  guardDown:    () => beep({ freq: 380, dur: 0.2, type: 'triangle', vol: 0.06, slideTo: 120 })
};

window.addEventListener('keydown', unlockAudio, { once: true });
window.addEventListener('pointerdown', unlockAudio, { once: true });

// ============================================================
//  CONSTANTS
// ============================================================
const STATE = { MENU: 'menu', PLAY: 'play', PAUSED: 'paused', LOSE: 'lose' };

const ENEMY_TYPES = {
  GRUNT: {
    label: 'Grunt', color: '#f59e0b',
    baseHp: 1, baseSpeed: 1.4, speedVar: 0.5,
    reward: 5, radius: 14,
    ranged: false, melee: false
  },
  ENFORCER: {
    label: 'Enforcer', color: '#ef4444',
    baseHp: 2, baseSpeed: 1.1, speedVar: 0.4,
    reward: 12, radius: 14,
    ranged: true,
    fireRate: 130, bulletDamage: 2, bulletSpeed: 5, range: 260
  },
  HITMAN: {
    label: 'Hitman', color: '#a855f7',
    baseHp: 2, baseSpeed: 1.7, speedVar: 0.5,
    reward: 15, radius: 14,
    ranged: false, melee: true,
    meleeDamage: 3, meleeRange: 46, meleeCooldown: 75
  }
};

const BOSS = {
  radius: 32,
  baseHp: 60,
  hpStep: 20,
  reward: 500,
  buffRadius: 200,
  buffSpeedMult: 1.3,
  buffFireMult: 0.7,
  teleportCooldown: 180,
  teleportDuration: 22,
  mineDamage: 3,
  mineTrigger: 34,
  mineRadius: 60,
  mineLifetime: 600,
  guardPriorityRange: 320
};

const BOSS_GUNS = [
  { minPower: 0,   name: 'Pistol',        fireRate: 100,  pellets: 1, spreadArc: 0.05, speed: 5,  damage: 2 },
  { minPower: 3,   name: 'SMG',           fireRate: 55,   pellets: 1, spreadArc: 0.12, speed: 6,  damage: 2 },
  { minPower: 6,   name: 'Shotgun',       fireRate: 95,   pellets: 5, spreadArc: 0.7,  speed: 5,  damage: 2 },
  { minPower: 10,  name: 'Rifle',         fireRate: 60,   pellets: 1, spreadArc: 0.05, speed: 9,  damage: 3 },
  { minPower: 15,  name: 'Minigun',       fireRate: 25,   pellets: 1, spreadArc: 0.18, speed: 7,  damage: 2 },
  { minPower: 22,  name: 'Plasma Cannon', fireRate: 75,   pellets: 3, spreadArc: 0.4,  speed: 8,  damage: 3 },
  { minPower: 30,  name: 'Rail Cannon',   fireRate: 110,  pellets: 1, spreadArc: 0.02, speed: 14, damage: 5 }
];

const GUN_LEVELS = [
  { name: 'Pistol',          fireRate: 38, bulletSpeed: 11, pellets: 1, special: null,        cost: 0 },
  { name: 'SMG',             fireRate: 22, bulletSpeed: 12, pellets: 1, special: null,        cost: 25 },
  { name: 'Rifle',           fireRate: 20, bulletSpeed: 14, pellets: 1, special: null,        cost: 60 },
  { name: 'Shotgun',         fireRate: 30, bulletSpeed: 10, pellets: 3, special: 'spread',    cost: 120 },
  { name: 'Minigun',         fireRate: 8,  bulletSpeed: 15, pellets: 1, special: null,        cost: 220 },
  { name: 'Plasma Rifle',    fireRate: 18, bulletSpeed: 16, pellets: 1, special: 'piercing',  cost: 400 },
  { name: 'Auto-Cannon',     fireRate: 24, bulletSpeed: 13, pellets: 1, special: 'explosive', cost: 700 },
  { name: 'Assault Rifle',   fireRate: 12, bulletSpeed: 16, pellets: 1, special: null,        cost: 1100 },
  { name: 'Rail Gun',        fireRate: 40, bulletSpeed: 22, pellets: 1, special: 'piercing',  cost: 1700 },
  { name: 'Laser Cannon',    fireRate: 14, bulletSpeed: 24, pellets: 1, special: 'piercing',  cost: 2500 },
  { name: 'Rocket Launcher', fireRate: 42, bulletSpeed: 12, pellets: 1, special: 'explosive', cost: 3600 }
];

const ARMOR_LEVELS = [
  { name: 'None',  reduction: 0.0,  maxHp: 10, cost: 0 },
  { name: 'Vest',  reduction: 0.35, maxHp: 14, cost: 30 },
  { name: 'Riot',  reduction: 0.5,  maxHp: 18, cost: 80 },
  { name: 'Heavy', reduction: 0.65, maxHp: 24, cost: 160 }
];

const MEDKIT_COST = 25;
const MEDKIT_HEAL = 4;

const MINE_COST = 40;
const MINE_MAX_STOCK = 5;
const MINE_RADIUS = 58;
const MINE_TRIGGER = 30;

const GUARD_COST = 100;
const GUARD_MAX = 10;
const GUARD_RADIUS = 10;
const GUARD_HP = 8;
const GUARD_FIRE_RATE = 30;
const GUARD_BULLET_SPEED = 12;

const WAVE_QUOTA_BASE = 8;
const WAVE_QUOTA_STEP = 4;
const START_INTERVAL_BASE = 150;
const START_INTERVAL_STEP = 12;
const START_INTERVAL_MIN = 45;

const HUD_H = 90;

// ============================================================
//  GAME STATE
// ============================================================
let state = STATE.MENU;

let vance, enemies, boss, bullets, enemyBullets, particles, floatTexts;
let mines, gateGuards, bossMines;

let cash, kills, cycleNumber;
let bossPower, bossMoney;
let cycleQuota, cycleSpawned;
let bossActive;
let spawnTimer, spawnInterval;
let damageFlash;

let killStats;

let bossPlan;

function initGame() {
  state = STATE.PLAY;

  vance = {
    x: W * 0.28,
    y: H / 2 + 40,
    radius: 18,
    speed: 5,
    angle: 0,
    hp: ARMOR_LEVELS[0].maxHp,
    maxHp: ARMOR_LEVELS[0].maxHp,
    fireCooldown: 0,
    gunLevel: 0,
    armorLevel: 0,
    mines: 2
  };

  enemies = [];
  boss = null;
  bullets = [];
  enemyBullets = [];
  particles = [];
  floatTexts = [];
  mines = [];
  gateGuards = [];
  bossMines = [];

  cash = 0;
  kills = 0;
  cycleNumber = 1;
  bossPower = 0;
  bossMoney = 0;
  damageFlash = 0;

  killStats = { GRUNT: 0, ENFORCER: 0, HITMAN: 0, BOSS: 0 };

  bossActive = false;
  boss = null;
  bossPlan = [];

  startCycle();
}

function startCycle() {
  cycleQuota = WAVE_QUOTA_BASE + (cycleNumber - 1) * WAVE_QUOTA_STEP;
  cycleSpawned = 0;
  bossActive = false;
  boss = null;
  spawnTimer = 0;
  spawnInterval = Math.max(
    START_INTERVAL_MIN,
    START_INTERVAL_BASE - (cycleNumber - 1) * START_INTERVAL_STEP
  );
  bossPlan = [];
  bossMines = [];

  buildBossPlan();
}

// Boss strategy: guards are primary target → more Hitmen & Enforcers
function buildBossPlan() {
  const remaining = cycleQuota;
  const plan = [];
  let prev = null, repeat = 0;

  for (let i = 0; i < remaining; i++) {
    const progress = i / remaining;
    const weights = { GRUNT: 1, ENFORCER: 0, HITMAN: 0 };

    weights.GRUNT    = 2.5 - progress * 1.8;
    weights.ENFORCER = 0.8 + progress * 2.0;
    weights.HITMAN   = 1.0 + progress * 2.5;

    // Guards exist → strongly favor Hitmen (stab) + Enforcers (shoot)
    if (gateGuards.length > 0) {
      weights.ENFORCER += 1.2;
      weights.HITMAN   += 1.5;
    }
    if (vance.armorLevel >= 2) weights.HITMAN += 1.0;
    if (vance.hp < vance.maxHp * 0.4) weights.ENFORCER += 0.8;

    if (prev && repeat >= 2) weights[prev] = 0;

    const total = weights.GRUNT + weights.ENFORCER + weights.HITMAN;
    let r = Math.random() * total;
    let pick = 'GRUNT';
    if (r < weights.GRUNT) pick = 'GRUNT';
    else if (r < weights.GRUNT + weights.ENFORCER) pick = 'ENFORCER';
    else pick = 'HITMAN';

    if (pick === prev) repeat++; else { prev = pick; repeat = 1; }
    plan.push(pick);
  }

  // Late-wave enforcement
  const lateStart = Math.floor(remaining * 0.6);
  for (let i = lateStart; i < remaining; i++) {
    if (plan[i] === 'GRUNT' && Math.random() < 0.6) {
      plan[i] = Math.random() < 0.5 ? 'ENFORCER' : 'HITMAN';
    }
  }

  // Guarantee at least ~25% Hitmen when guards are on the field
  if (gateGuards.length > 0) {
    const wantedHitmen = Math.max(2, Math.floor(remaining * 0.25));
    let haveHitmen = plan.filter(t => t === 'HITMAN').length;
    for (let i = 0; i < plan.length && haveHitmen < wantedHitmen; i++) {
      if (plan[i] === 'GRUNT') { plan[i] = 'HITMAN'; haveHitmen++; }
    }
  }

  bossPlan = plan;
}

// ============================================================
//  INPUT
// ============================================================
const keys = { up: false, down: false, left: false, right: false };

window.addEventListener('keydown', (e) => {
  unlockAudio();
  const k = e.key.toLowerCase();
  if (k === 'w' || e.key === 'ArrowUp')    keys.up = true;
  if (k === 's' || e.key === 'ArrowDown')  keys.down = true;
  if (k === 'a' || e.key === 'ArrowLeft')  keys.left = true;
  if (k === 'd' || e.key === 'ArrowRight') keys.right = true;

  if (e.code === 'Space') {
    e.preventDefault();
    if (state === STATE.MENU || state === STATE.LOSE) initGame();
    else if (state === STATE.PAUSED) state = STATE.PLAY;
  }

  if (e.key === 'Escape') {
    e.preventDefault();
    if (state === STATE.PLAY) state = STATE.PAUSED;
    else if (state === STATE.PAUSED) state = STATE.PLAY;
  }

  if (state === STATE.PLAY) {
    if (e.key === '1') tryUpgradeGun();
    if (e.key === '2') tryUpgradeArmor();
    if (e.key === '3') tryPlaceMine();
    if (e.key === '4') tryHireGuard();
    if (e.key === '5') tryBuyMedkit();
  }
});

window.addEventListener('keyup', (e) => {
  const k = e.key.toLowerCase();
  if (k === 'w' || e.key === 'ArrowUp')    keys.up = false;
  if (k === 's' || e.key === 'ArrowDown')  keys.down = false;
  if (k === 'a' || e.key === 'ArrowLeft')  keys.left = false;
  if (k === 'd' || e.key === 'ArrowRight') keys.right = false;
});

// ============================================================
//  HELPERS
// ============================================================
function rand(min, max) { return Math.random() * (max - min) + min; }
function dist(ax, ay, bx, by) { return Math.hypot(bx - ax, by - ay); }
function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }

function circleRectOverlap(cx, cy, cr, rx, ry, rw, rh) {
  const nx = clamp(cx, rx, rx + rw);
  const ny = clamp(cy, ry, ry + rh);
  return dist(cx, cy, nx, ny) <= cr;
}

function addParticles(x, y, n, color, big = false) {
  for (let i = 0; i < n; i++) {
    const a = rand(0, Math.PI * 2);
    const sp = big ? rand(2, 7) : rand(1, 4);
    particles.push({
      x, y,
      vx: Math.cos(a) * sp,
      vy: Math.sin(a) * sp,
      life: rand(15, 40),
      color,
      size: big ? rand(2, 5) : rand(1.5, 3.5)
    });
  }
}

function addFloatText(x, y, text, color) {
  floatTexts.push({ x, y, text, color, life: 70 });
}

// ============================================================
//  SHOP
// ============================================================
function tryUpgradeGun() {
  const next = vance.gunLevel + 1;
  if (next >= GUN_LEVELS.length) return;
  const cost = GUN_LEVELS[next].cost;
  if (cash < cost) { addFloatText(vance.x, vance.y - 40, 'Not enough $', '#f87171'); SFX.deny(); return; }
  cash -= cost;
  vance.gunLevel = next;
  addFloatText(vance.x, vance.y - 40, `Gun: ${GUN_LEVELS[next].name}`, '#60a5fa');
  SFX.upgrade();
}

function tryUpgradeArmor() {
  const next = vance.armorLevel + 1;
  if (next >= ARMOR_LEVELS.length) {
    if (vance.hp < vance.maxHp) {
      const refillCost = 60;
      if (cash < refillCost) { addFloatText(vance.x, vance.y - 40, 'Not enough $', '#f87171'); SFX.deny(); return; }
      cash -= refillCost;
      vance.hp = vance.maxHp;
      addFloatText(vance.x, vance.y - 40, 'Armor Repaired', '#4ade80');
      SFX.upgrade();
    }
    return;
  }
  const cost = ARMOR_LEVELS[next].cost;
  if (cash < cost) { addFloatText(vance.x, vance.y - 40, 'Not enough $', '#f87171'); SFX.deny(); return; }
  cash -= cost;
  vance.armorLevel = next;
  const newMax = ARMOR_LEVELS[next].maxHp;
  const delta = newMax - vance.maxHp;
  vance.maxHp = newMax;
  vance.hp = Math.min(vance.maxHp, vance.hp + Math.max(0, delta));
  addFloatText(vance.x, vance.y - 40, `Armor: ${ARMOR_LEVELS[next].name}`, '#4ade80');
  SFX.upgrade();
}

function tryBuyMedkit() {
  if (vance.hp >= vance.maxHp) { addFloatText(vance.x, vance.y - 40, 'HP Full', '#f87171'); SFX.deny(); return; }
  if (cash < MEDKIT_COST) { addFloatText(vance.x, vance.y - 40, 'Not enough $', '#f87171'); SFX.deny(); return; }
  cash -= MEDKIT_COST;
  vance.hp = Math.min(vance.maxHp, vance.hp + MEDKIT_HEAL);
  addFloatText(vance.x, vance.y - 40, `+${MEDKIT_HEAL} HP`, '#4ade80');
  SFX.upgrade();
}

function tryPlaceMine() {
  if (vance.mines <= 0) {
    if (cash < MINE_COST) { addFloatText(vance.x, vance.y - 40, 'No mines / $', '#f87171'); SFX.deny(); return; }
    cash -= MINE_COST;
    vance.mines++;
  }
  if (mines.length >= MINE_MAX_STOCK) { addFloatText(vance.x, vance.y - 40, 'Max mines', '#f87171'); SFX.deny(); return; }
  vance.mines--;
  mines.push({ x: vance.x, y: vance.y, radius: MINE_RADIUS, triggerRadius: MINE_TRIGGER, armed: true });
  addFloatText(vance.x, vance.y - 40, 'Mine placed', '#fbbf24');
  SFX.upgrade();
}

function tryHireGuard() {
  if (gateGuards.length >= GUARD_MAX) { addFloatText(vance.x, vance.y - 40, 'Max guards', '#f87171'); SFX.deny(); return; }
  if (cash < GUARD_COST) { addFloatText(vance.x, vance.y - 40, 'Not enough $', '#f87171'); SFX.deny(); return; }
  cash -= GUARD_COST;
  gateGuards.push({
    x: rand(30, 90),
    y: rand(HUD_H + 30, H - 60),
    radius: GUARD_RADIUS,
    hp: GUARD_HP,
    maxHp: GUARD_HP,
    angle: 0,
    fireCooldown: 0
  });
  addFloatText(vance.x, vance.y - 40, 'Guard hired', '#22d3ee');
  SFX.upgrade();
}

// ============================================================
//  SPAWN
// ============================================================
function spawnEnemyByType(typeKey) {
  const def = ENEMY_TYPES[typeKey];
  const r = def.radius;

  const hpScale = 1 + (cycleNumber - 1) * 0.5 + bossPower * 0.06;
  const speedScale = 1 + (cycleNumber - 1) * 0.06 + bossPower * 0.008;

  const hp = Math.max(1, Math.round(def.baseHp * hpScale));
  const speed = (def.baseSpeed + rand(0, def.speedVar)) * speedScale;
  const y = rand(HUD_H + 30, H - 30);

  enemies.push({
    type: typeKey,
    def,
    x: W + r,
    y,
    r,
    hp,
    maxHp: hp,
    speed,
    shootTimer: rand(0, def.fireRate || 60),
    meleeTimer: 0,
    bob: Math.random() * Math.PI * 2,
    alive: true,
    buffed: false
  });
}

function randomBossPosition() {
  const margin = BOSS.radius + 20;
  return {
    x: rand(margin, W - margin),
    y: rand(HUD_H + margin, H - margin)
  };
}

function spawnBoss() {
  const hp = BOSS.baseHp + (cycleNumber - 1) * BOSS.hpStep + Math.floor(bossPower * 0.5);
  const p = randomBossPosition();
  boss = {
    x: p.x,
    y: p.y,
    r: BOSS.radius,
    hp,
    maxHp: hp,
    bob: 0,
    alive: true,
    fireCooldown: 60,
    teleportCooldown: BOSS.teleportCooldown,
    teleportPhase: 0,
    teleportTimer: 0,
    alpha: 1
  };
  bossActive = true;
  addFloatText(p.x, p.y - 60, 'SYNDICATE BOSS', '#fbbf24');
  SFX.bossTeleport();
}

function currentBossGun() {
  let chosen = BOSS_GUNS[0];
  for (const g of BOSS_GUNS) {
    if (bossPower >= g.minPower) chosen = g;
  }
  return chosen;
}

// ============================================================
//  UPDATE
// ============================================================
function update() {
  if (state !== STATE.PLAY) {
    if (state === STATE.PAUSED) return;   // freeze while paused
    updateEffects();
    return;
  }

  damageFlash = Math.max(0, damageFlash - 1);

  // Move Vance
  if (keys.up)    vance.y -= vance.speed;
  if (keys.down)  vance.y += vance.speed;
  if (keys.left)  vance.x -= vance.speed;
  if (keys.right) vance.x += vance.speed;
  vance.x = clamp(vance.x, vance.radius, W - vance.radius);
  vance.y = clamp(vance.y, HUD_H + vance.radius, H - vance.radius);

  // Spawn
  if (!bossActive) {
    if (cycleSpawned < cycleQuota) {
      spawnTimer++;
      if (spawnTimer >= spawnInterval) {
        const typeKey = bossPlan[cycleSpawned] || 'GRUNT';
        spawnEnemyByType(typeKey);
        cycleSpawned++;
        spawnTimer = 0;
      }
    } else if (!boss) {
      spawnBoss();
    }
  }

  updateVanceShooting();
  updateGateGuards();
  updateEnemies();
  updateBoss();
  updateMines();
  updateBossMines();
  updateBullets();
  updateEffects();

  enemies = enemies.filter(e => e.alive);
  gateGuards = gateGuards.filter(g => g.hp > 0);
  mines = mines.filter(m => m.armed);
  bossMines = bossMines.filter(m => m.life > 0);

  if (vance.hp <= 0) {
    vance.hp = 0;
    state = STATE.LOSE;
  }
}

// ---------- Vance shooting ----------
function updateVanceShooting() {
  const gun = GUN_LEVELS[vance.gunLevel];
  if (vance.fireCooldown > 0) vance.fireCooldown--;

  let target = null, best = Infinity;
  for (const e of enemies) {
    if (!e.alive) continue;
    const d = dist(vance.x, vance.y, e.x, e.y);
    if (d < best) { best = d; target = e; }
  }
  if (boss && boss.alive && boss.teleportPhase === 0 && boss.alpha > 0.5) {
    const d = dist(vance.x, vance.y, boss.x, boss.y);
    if (d < best) { best = d; target = boss; }
  }

  if (target) {
    vance.angle = Math.atan2(target.y - vance.y, target.x - vance.x);
  }

  if (target && vance.fireCooldown <= 0) {
    vance.fireCooldown = gun.fireRate;

    for (let i = 0; i < gun.pellets; i++) {
      const spread = gun.pellets > 1 ? rand(-0.25, 0.25) : rand(-0.02, 0.02);
      const a = vance.angle + spread;
      bullets.push({
        x: vance.x + Math.cos(a) * (vance.radius + 4),
        y: vance.y + Math.sin(a) * (vance.radius + 4),
        vx: Math.cos(a) * gun.bulletSpeed,
        vy: Math.sin(a) * gun.bulletSpeed,
        life: 130,
        special: gun.special,
        source: 'vance',
        hit: []
      });
    }
    addParticles(vance.x + Math.cos(vance.angle) * 22,
                 vance.y + Math.sin(vance.angle) * 22,
                 4, '#fde047');
    SFX.playerShot();
  }
}

// ---------- Gate guards ----------
function updateGateGuards() {
  for (const g of gateGuards) {
    if (g.fireCooldown > 0) g.fireCooldown--;

    let target = null, best = Infinity;
    for (const e of enemies) {
      if (!e.alive) continue;
      const d = dist(g.x, g.y, e.x, e.y);
      if (d < best) { best = d; target = e; }
    }
    if (boss && boss.alive && boss.teleportPhase === 0) {
      const d = dist(g.x, g.y, boss.x, boss.y);
      if (d < best) { best = d; target = boss; }
    }

    if (target) {
      g.angle = Math.atan2(target.y - g.y, target.x - g.x);
      if (g.fireCooldown <= 0) {
        g.fireCooldown = GUARD_FIRE_RATE;
        const a = g.angle + rand(-0.03, 0.03);
        bullets.push({
          x: g.x + Math.cos(a) * (g.radius + 3),
          y: g.y + Math.sin(a) * (g.radius + 3),
          vx: Math.cos(a) * GUARD_BULLET_SPEED,
          vy: Math.sin(a) * GUARD_BULLET_SPEED,
          life: 90,
          special: null,
          source: 'guard',
          owner: g,
          hit: []
        });
        SFX.guardShot();
      }
    }
  }
}

// ---------- Enemies ----------
function updateEnemies() {
  for (const e of enemies) {
    if (!e.alive) continue;
    e.bob += 0.15;
    e.buffed = false;

    let speedMult = 1, fireMult = 1;
    if (boss && boss.alive && dist(e.x, e.y, boss.x, boss.y) < BOSS.buffRadius) {
      speedMult = BOSS.buffSpeedMult;
      fireMult = BOSS.buffFireMult;
      e.buffed = true;
    }

    e.x -= e.speed * speedMult;

    // Hitmen drift toward nearby guards so they actually reach them
    if (e.def.melee && gateGuards.length > 0) {
      let closest = null, cd = 180;
      for (const g of gateGuards) {
        const d = dist(e.x, e.y, g.x, g.y);
        if (d < cd) { cd = d; closest = g; }
      }
      if (closest) {
        const a = Math.atan2(closest.y - e.y, closest.x - e.x);
        e.x += Math.cos(a) * e.speed * 0.35;
        e.y += Math.sin(a) * e.speed * 0.35;
      }
    }

    // Enforcers — prefer guards, else Vance
    if (e.def.ranged) {
      e.shootTimer -= fireMult;

      let tx = vance.x, ty = vance.y;
      let bestTargetD = dist(e.x, e.y, vance.x, vance.y);
      for (const g of gateGuards) {
        const d = dist(e.x, e.y, g.x, g.y);
        if (d < bestTargetD) { bestTargetD = d; tx = g.x; ty = g.y; }
      }

      const d = dist(e.x, e.y, tx, ty);
      if (d < e.def.range && e.shootTimer <= 0) {
        e.shootTimer = e.def.fireRate;
        const a = Math.atan2(ty - e.y, tx - e.x);
        enemyBullets.push({
          x: e.x + Math.cos(a) * (e.r + 4),
          y: e.y + Math.sin(a) * (e.r + 4),
          vx: Math.cos(a) * e.def.bulletSpeed,
          vy: Math.sin(a) * e.def.bulletSpeed,
          damage: e.def.bulletDamage,
          source: 'enforcer',
          life: 170
        });
        SFX.enemyShot();
      }
    }

    // Hitmen — stab nearest of guards/Vance
    if (e.def.melee) {
      e.meleeTimer -= fireMult;

      let target = null;
      let bestD = Infinity;
      for (const g of gateGuards) {
        const d = dist(e.x, e.y, g.x, g.y);
        if (d < e.def.meleeRange && d < bestD) { bestD = d; target = g; }
      }
      if (!target) {
        const dV = dist(e.x, e.y, vance.x, vance.y);
        if (dV < e.def.meleeRange) { bestD = dV; target = vance; }
      }

      if (target && e.meleeTimer <= 0) {
        e.meleeTimer = e.def.meleeCooldown;
        if (target === vance) {
          damageVance(e.def.meleeDamage);
          addFloatText(vance.x, vance.y - 30, `-${e.def.meleeDamage} STAB`, '#a855f7');
          addParticles(vance.x, vance.y, 8, '#a855f7');
        } else {
          target.hp -= e.def.meleeDamage;
          addFloatText(target.x, target.y - 16, `-${e.def.meleeDamage} STAB`, '#a855f7');
          addParticles(target.x, target.y, 8, '#a855f7');
          SFX.hitGuard();
        }
      }
    }

    if (e.x + e.r < 0) {
      e.alive = false;
      bossPower += 1;
      bossMoney += e.def.reward;
      damageVance(1);
      damageFlash = 20;
      addFloatText(50, e.y, 'ESCAPED!', '#f87171');
    }
  }
}

// ---------- Boss ----------
function updateBoss() {
  if (!boss || !boss.alive) return;

  boss.bob += 0.08;

  if (boss.teleportPhase === 0) {
    boss.alpha = 1;
    boss.teleportCooldown--;
    if (boss.teleportCooldown <= 0) {
      boss.teleportPhase = 1;
      boss.teleportTimer = BOSS.teleportDuration;
      SFX.bossTeleport();
    }
  } else if (boss.teleportPhase === 1) {
    boss.alpha = boss.teleportTimer / BOSS.teleportDuration;
    boss.teleportTimer--;
    if (boss.teleportTimer <= 0) {
      dropBossMine(boss.x, boss.y);

      const p = randomBossPosition();
      boss.x = p.x;
      boss.y = p.y;
      boss.teleportPhase = 2;
      boss.teleportTimer = BOSS.teleportDuration;
      addParticles(boss.x, boss.y, 18, '#fbbf24', true);
      SFX.bossTeleport();

      // Kill any guard caught near arrival
      for (const g of gateGuards) {
        if (dist(boss.x, boss.y, g.x, g.y) < boss.r + g.radius + 40) {
          g.hp = 0;
          addParticles(g.x, g.y, 10, '#22d3ee');
          addFloatText(g.x, g.y - 20, 'GUARD DOWN', '#f87171');
          SFX.guardDown();
        }
      }
    }
  } else if (boss.teleportPhase === 2) {
    boss.alpha = 1 - (boss.teleportTimer / BOSS.teleportDuration);
    boss.teleportTimer--;
    if (boss.teleportTimer <= 0) {
      boss.teleportPhase = 0;
      boss.alpha = 1;
      boss.teleportCooldown = BOSS.teleportCooldown;
    }
  }

  // Shooting — prefer guards in priority range, else Vance
  if (boss.teleportPhase === 0) {
    const gun = currentBossGun();
    if (gun.pellets > 0) {
      boss.fireCooldown--;
      if (boss.fireCooldown <= 0) {
        boss.fireCooldown = gun.fireRate;

        let target = { x: vance.x, y: vance.y };
        let bestGuardD = Infinity;
        let closestGuard = null;
        for (const g of gateGuards) {
          const d = dist(boss.x, boss.y, g.x, g.y);
          if (d < bestGuardD) { bestGuardD = d; closestGuard = g; }
        }
        if (closestGuard && bestGuardD <= BOSS.guardPriorityRange) {
          target = { x: closestGuard.x, y: closestGuard.y };
        }

        const baseAngle = Math.atan2(target.y - boss.y, target.x - boss.x);

        for (let i = 0; i < gun.pellets; i++) {
          const offset = gun.pellets > 1
            ? (i - (gun.pellets - 1) / 2) * (gun.spreadArc / gun.pellets)
            : rand(-gun.spreadArc, gun.spreadArc);
          const a = baseAngle + offset;
          enemyBullets.push({
            x: boss.x + Math.cos(a) * (boss.r + 4),
            y: boss.y + Math.sin(a) * (boss.r + 4),
            vx: Math.cos(a) * gun.speed,
            vy: Math.sin(a) * gun.speed,
            damage: gun.damage,
            source: 'boss',
            life: 220
          });
        }
        SFX.bossShot();
      }
    }
  }

  // Contact damage to guards
  for (const g of gateGuards) {
    if (dist(boss.x, boss.y, g.x, g.y) < boss.r + g.radius + 6) {
      g.hp -= 2;
      addParticles(g.x, g.y, 5, '#22d3ee');
    }
  }
}

function dropBossMine(x, y) {
  bossMines.push({
    x, y,
    radius: BOSS.mineRadius,
    triggerRadius: BOSS.mineTrigger,
    damage: BOSS.mineDamage,
    life: BOSS.mineLifetime
  });
}

function updateBossMines() {
  for (const m of bossMines) {
    m.life--;
    let hit = false;

    if (dist(m.x, m.y, vance.x, vance.y) <= m.triggerRadius) {
      damageVance(m.damage);
      addParticles(m.x, m.y, 20, '#f87171', true);
      addFloatText(m.x, m.y - 20, 'MINE!', '#f87171');
      SFX.explosion();
      hit = true;
    }

    if (!hit) {
      for (const g of gateGuards) {
        if (dist(m.x, m.y, g.x, g.y) <= m.triggerRadius) {
          g.hp -= m.damage;
          addParticles(m.x, m.y, 12, '#f87171', true);
          addFloatText(g.x, g.y - 16, 'MINE!', '#f87171');
          SFX.explosion();
          hit = true;
          break;
        }
      }
    }

    if (hit) m.life = 0;
  }
}

function updateMines() {
  for (const m of mines) {
    if (!m.armed) continue;
    let triggered = false;

    for (const e of enemies) {
      if (!e.alive) continue;
      if (dist(m.x, m.y, e.x, e.y) <= m.triggerRadius) { triggered = true; break; }
    }
    if (boss && boss.alive && boss.teleportPhase === 0 &&
        dist(m.x, m.y, boss.x, boss.y) <= m.triggerRadius + boss.r) {
      triggered = true;
    }

    if (triggered) {
      m.armed = false;
      for (const e of enemies) {
        if (!e.alive) continue;
        if (dist(m.x, m.y, e.x, e.y) <= m.radius) killEnemy(e, true);
      }
      if (boss && boss.alive && boss.teleportPhase === 0 &&
          dist(m.x, m.y, boss.x, boss.y) <= m.radius + boss.r) {
        damageBoss(8);
      }
      addParticles(m.x, m.y, 30, '#fbbf24', true);
      addFloatText(m.x, m.y - 20, 'BOOM!', '#fbbf24');
      SFX.explosion();
    }
  }
}

// ---------- Bullets (with friendly fire) ----------
function updateBullets() {
  for (let i = bullets.length - 1; i >= 0; i--) {
    const b = bullets[i];
    b.x += b.vx; b.y += b.vy; b.life--;
    if (b.life <= 0 || b.x < -20 || b.x > W + 20 || b.y < -20 || b.y > H + 20) {
      bullets.splice(i, 1); continue;
    }
    let consumed = false;

    // Vance bullets can hurt guards
    if (b.source === 'vance') {
      for (const g of gateGuards) {
        if (b.hit.includes(g)) continue;
        if (dist(b.x, b.y, g.x, g.y) <= g.radius + 3) {
          b.hit.push(g);
          g.hp -= 1;
          addParticles(b.x, b.y, 5, '#f87171');
          addFloatText(g.x, g.y - 16, '-1 FF', '#fbbf24');
          SFX.hitGuard();
          consumed = true;
          break;
        }
      }
      if (consumed) { bullets.splice(i, 1); continue; }
    }

    // Guard bullets can hurt Vance or other guards
    if (b.source === 'guard') {
      if (dist(b.x, b.y, vance.x, vance.y) <= vance.radius + 3) {
        damageVance(1);
        addFloatText(vance.x, vance.y - 30, 'FF!', '#fbbf24');
        SFX.hitVance();
        bullets.splice(i, 1); continue;
      }
      let hitOther = false;
      for (const g of gateGuards) {
        if (g === b.owner) continue;
        if (b.hit.includes(g)) continue;
        if (dist(b.x, b.y, g.x, g.y) <= g.radius + 3) {
          b.hit.push(g);
          g.hp -= 1;
          addParticles(b.x, b.y, 5, '#f87171');
          addFloatText(g.x, g.y - 16, '-1 FF', '#fbbf24');
          SFX.hitGuard();
          hitOther = true;
          break;
        }
      }
      if (hitOther) { bullets.splice(i, 1); continue; }
    }

    // Enemies
    for (const e of enemies) {
      if (!e.alive) continue;
      if (b.hit.includes(e)) continue;
      if (circleRectOverlap(b.x, b.y, 3, e.x - e.r, e.y - e.r, e.r * 2, e.r * 2)) {
        b.hit.push(e);
        e.hp -= 1;
        addParticles(b.x, b.y, 5, '#f87171');
        SFX.hitEnemy();
        if (e.hp <= 0) killEnemy(e, true);
        if (b.special === 'explosive') { explosiveSplash(b.x, b.y); consumed = true; }
        else if (b.special === 'piercing') { /* keep flying */ }
        else consumed = true;
        break;
      }
    }
    if (consumed) { bullets.splice(i, 1); continue; }

    // Boss
    if (boss && boss.alive && boss.teleportPhase === 0 && !b.hit.includes(boss)) {
      if (dist(b.x, b.y, boss.x, boss.y) <= boss.r + 3) {
        b.hit.push(boss);
        damageBoss(1);
        addParticles(b.x, b.y, 6, '#fbbf24');
        SFX.hitEnemy();
        if (b.special === 'explosive') { explosiveSplash(b.x, b.y); consumed = true; }
        else if (b.special === 'piercing') { /* keep flying */ }
        else consumed = true;
      }
    }

    if (consumed) bullets.splice(i, 1);
  }

  // Enemy bullets (Enforcer + Boss) — hit Vance or guards
  for (let i = enemyBullets.length - 1; i >= 0; i--) {
    const b = enemyBullets[i];
    b.x += b.vx; b.y += b.vy; b.life--;
    if (b.life <= 0 || b.x < -20 || b.x > W + 20 || b.y < -20 || b.y > H + 20) {
      enemyBullets.splice(i, 1); continue;
    }

    if (dist(b.x, b.y, vance.x, vance.y) <= vance.radius + 3) {
      damageVance(b.damage);
      addParticles(b.x, b.y, 6, '#f87171');
      enemyBullets.splice(i, 1);
      continue;
    }

    let hitGuard = false;
    for (const g of gateGuards) {
      if (dist(b.x, b.y, g.x, g.y) <= g.radius + 3) {
        g.hp -= b.damage;
        addParticles(b.x, b.y, 6, '#22d3ee');
        addFloatText(g.x, g.y - 16, `-${b.damage}`, '#22d3ee');
        SFX.hitGuard();
        enemyBullets.splice(i, 1);
        hitGuard = true;
        break;
      }
    }
    if (hitGuard) continue;
  }
}

function explosiveSplash(x, y) {
  const splashR = 60;
  for (const e of enemies) {
    if (!e.alive) continue;
    if (dist(x, y, e.x, e.y) <= splashR) killEnemy(e, true);
  }
  if (boss && boss.alive && boss.teleportPhase === 0 &&
      dist(x, y, boss.x, boss.y) <= splashR + boss.r) {
    damageBoss(4);
  }
  for (const g of gateGuards) {
    if (dist(x, y, g.x, g.y) <= splashR) {
      g.hp -= 2;
      addFloatText(g.x, g.y - 16, '-2 FF', '#fbbf24');
    }
  }
  addParticles(x, y, 16, '#fb923c', true);
  SFX.explosion();
}

function killEnemy(e, reward) {
  e.alive = false;
  kills++;
  killStats[e.type] = (killStats[e.type] || 0) + 1;
  if (reward) cash += e.def.reward;
  addFloatText(e.x, e.y - 20, reward ? `+$${e.def.reward}` : 'KILL', reward ? '#4ade80' : '#f87171');
  addParticles(e.x, e.y, 12, e.def.color);
  SFX.killEnemy();
}

function damageBoss(amount) {
  if (!boss || !boss.alive || boss.teleportPhase !== 0) return;
  boss.hp -= amount;
  if (boss.hp <= 0) {
    boss.alive = false;
    kills++;
    killStats.BOSS++;
    cash += BOSS.reward;
    addFloatText(boss.x, boss.y - 40, `+$${BOSS.reward}`, '#fbbf24');
    addParticles(boss.x, boss.y, 50, '#fbbf24', true);
    addParticles(boss.x, boss.y, 50, '#dc2626', true);
    SFX.bossDown();

    cycleNumber++;
    bossPower = Math.floor(bossPower * 0.5);
    bossMoney = 0;
    boss = null;
    bossActive = false;
    startCycle();
    addFloatText(W / 2, HUD_H + 40, `CYCLE ${cycleNumber}`, '#60a5fa');
  }
}

function damageVance(raw) {
  const reduction = ARMOR_LEVELS[vance.armorLevel].reduction;
  const dmg = Math.max(1, Math.round(raw * (1 - reduction)));
  vance.hp -= dmg;
  damageFlash = 14;
  addFloatText(vance.x, vance.y - 30, `-${dmg}`, '#f87171');
  SFX.hitVance();
}

function updateEffects() {
  for (let i = particles.length - 1; i >= 0; i--) {
    const p = particles[i];
    p.x += p.vx; p.y += p.vy;
    p.vx *= 0.94; p.vy *= 0.94;
    p.life--;
    if (p.life <= 0) particles.splice(i, 1);
  }
  for (let i = floatTexts.length - 1; i >= 0; i--) {
    const t = floatTexts[i];
    t.y -= 0.8; t.life--;
    if (t.life <= 0) floatTexts.splice(i, 1);
  }
}

// ============================================================
//  DRAW
// ============================================================
function draw() {
  ctx.fillStyle = '#14141a';
  ctx.fillRect(0, 0, W, H);

  ctx.strokeStyle = '#1f1f28';
  ctx.lineWidth = 1;
  for (let x = 0; x < W; x += 40) {
    ctx.beginPath(); ctx.moveTo(x, HUD_H); ctx.lineTo(x, H); ctx.stroke();
  }
  for (let y = HUD_H; y < H; y += 40) {
    ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke();
  }

  ctx.fillStyle = '#2a2a33';
  ctx.fillRect(W - 8, HUD_H, 8, H - HUD_H);
  ctx.fillStyle = '#3a3a44';
  for (let y = HUD_H; y < H; y += 22) ctx.fillRect(W - 14, y, 14, 12);

  const grad = ctx.createLinearGradient(0, 0, 28, 0);
  grad.addColorStop(0, 'rgba(220,38,38,0.35)');
  grad.addColorStop(1, 'rgba(220,38,38,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, HUD_H, 28, H - HUD_H);
  ctx.fillStyle = '#7f1d1d';
  ctx.fillRect(0, HUD_H, 5, H - HUD_H);

  if (damageFlash > 0) {
    ctx.fillStyle = `rgba(239,68,68,${damageFlash / 40})`;
    ctx.fillRect(0, HUD_H, W, H - HUD_H);
  }

  // Player mines
  for (const m of mines) {
    if (!m.armed) continue;
    const pulse = 0.5 + 0.5 * Math.sin(performance.now() / 180);
    ctx.strokeStyle = `rgba(251,191,36,${0.4 + pulse * 0.4})`;
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(m.x, m.y, m.triggerRadius + pulse * 3, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = '#fbbf24';
    ctx.beginPath(); ctx.arc(m.x, m.y, 6, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#7c2d12';
    ctx.beginPath(); ctx.arc(m.x, m.y, 3, 0, Math.PI * 2); ctx.fill();
  }

  // Boss mines
  for (const m of bossMines) {
    const pulse = 0.5 + 0.5 * Math.sin(performance.now() / 140);
    ctx.strokeStyle = `rgba(239,68,68,${0.5 + pulse * 0.4})`;
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(m.x, m.y, m.triggerRadius + pulse * 2, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = '#dc2626';
    ctx.beginPath(); ctx.arc(m.x, m.y, 6, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#7f1d1d';
    ctx.beginPath(); ctx.arc(m.x, m.y, 3, 0, Math.PI * 2); ctx.fill();
  }

  for (const p of particles) {
    ctx.globalAlpha = Math.max(0, p.life / 40);
    ctx.fillStyle = p.color;
    ctx.fillRect(p.x, p.y, p.size, p.size);
  }
  ctx.globalAlpha = 1;

  for (const e of enemies) {
    if (!e.alive) continue;
    drawEnemy(e);
  }
  if (boss && boss.alive) drawBoss();
  for (const g of gateGuards) drawGateGuard(g);

  for (const b of bullets) {
    ctx.fillStyle = b.source === 'guard' ? '#22d3ee' : '#fde047';
    ctx.beginPath(); ctx.arc(b.x, b.y, 3, 0, Math.PI * 2); ctx.fill();
  }
  for (const b of enemyBullets) {
    ctx.fillStyle = b.source === 'boss' ? '#fbbf24' : '#f87171';
    const r = b.source === 'boss' ? 4 : 3;
    ctx.beginPath(); ctx.arc(b.x, b.y, r, 0, Math.PI * 2); ctx.fill();
  }

  if (state !== STATE.MENU) drawVance();

  for (const t of floatTexts) {
    ctx.globalAlpha = Math.min(1, t.life / 50);
    ctx.fillStyle = t.color;
    ctx.font = 'bold 14px monospace';
    ctx.textAlign = 'center';
    ctx.fillText(t.text, t.x, t.y);
    ctx.textAlign = 'left';
  }
  ctx.globalAlpha = 1;

  drawHUD();

  if (state === STATE.MENU) {
    overlay('PRISON WALL — WARDEN VANCE',
      'Endless Lockdown Cycles. The Boss hunts you and your guards.',
      'WASD/Arrows: move · [1] Weapon [2] Armor [3] Mine [4] Guard [5] Medkit · ESC: pause',
      'Press SPACE to start');
  } else if (state === STATE.PAUSED) {
    overlay('PAUSED',
      `Cycle ${cycleNumber} · Kills ${kills} · $${cash}`,
      'Esc: resume  ·  Space: resume',
      'Press ESC to continue');
  } else if (state === STATE.LOSE) {
    overlay('WARDEN DOWN',
      `Cycle ${cycleNumber} · Kills ${kills} · G:${killStats.GRUNT} E:${killStats.ENFORCER} H:${killStats.HITMAN} B:${killStats.BOSS}`,
      'Press SPACE to retry');
  }
}

// ---------- Vance ----------
function drawVance() {
  const v = vance;
  const armor = v.armorLevel;

  ctx.fillStyle = 'rgba(0,0,0,0.4)';
  ctx.beginPath();
  ctx.ellipse(v.x, v.y + v.radius + 4, v.radius, 6, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#1e3a8a';
  ctx.beginPath(); ctx.arc(v.x, v.y, v.radius, 0, Math.PI * 2); ctx.fill();

  if (armor === 1) {
    ctx.fillStyle = '#374151';
    ctx.fillRect(v.x - 12, v.y - 6, 24, 14);
    ctx.strokeStyle = '#1f2937'; ctx.lineWidth = 2;
    ctx.strokeRect(v.x - 12, v.y - 6, 24, 14);
  } else if (armor === 2) {
    ctx.fillStyle = '#4b5563';
    ctx.fillRect(v.x - 18, v.y - 8, 10, 16);
    ctx.fillRect(v.x + 8, v.y - 8, 10, 16);
    ctx.strokeStyle = 'rgba(147,197,253,0.85)'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(v.x, v.y, v.radius + 6, 0, Math.PI * 2); ctx.stroke();
  } else if (armor === 3) {
    ctx.fillStyle = '#4b5563';
    ctx.beginPath(); ctx.arc(v.x, v.y, v.radius + 4, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#6b7280';
    ctx.fillRect(v.x - 20, v.y - 10, 40, 20);
    ctx.strokeStyle = '#fbbf24'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(v.x, v.y, v.radius + 4, 0, Math.PI * 2); ctx.stroke();
  }

  ctx.fillStyle = '#111827';
  ctx.beginPath(); ctx.arc(v.x - 14, v.y - 10, 6, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(v.x + 14, v.y - 10, 6, 0, Math.PI * 2); ctx.fill();

  ctx.fillStyle = '#fbbf24';
  ctx.beginPath();
  ctx.moveTo(v.x, v.y - 12);
  ctx.lineTo(v.x + 5, v.y - 5);
  ctx.lineTo(v.x - 5, v.y - 5);
  ctx.closePath(); ctx.fill();

  ctx.fillStyle = '#ffd7a8';
  ctx.beginPath(); ctx.arc(v.x, v.y - 4, v.radius * 0.55, 0, Math.PI * 2); ctx.fill();

  ctx.fillStyle = '#0f172a';
  ctx.beginPath(); ctx.arc(v.x, v.y - 8, v.radius * 0.58, Math.PI, Math.PI * 2); ctx.fill();
  ctx.fillRect(v.x - v.radius * 0.58, v.y - 8, v.radius * 1.16, 4);

  ctx.save();
  ctx.translate(v.x, v.y - 4);
  ctx.rotate(v.angle);
  ctx.fillStyle = 'rgba(96,165,250,0.9)';
  ctx.fillRect(v.radius * 0.25, -4, 8, 8);
  ctx.shadowColor = '#60a5fa'; ctx.shadowBlur = 10;
  ctx.fillRect(v.radius * 0.25, -4, 8, 8);
  ctx.restore();
  ctx.shadowBlur = 0;

  drawVanceGun();

  const gun = GUN_LEVELS[v.gunLevel];
  if (v.fireCooldown > gun.fireRate - 4) {
    ctx.fillStyle = '#fde047';
    const mx = v.x + Math.cos(v.angle) * (v.radius + 24 + v.gunLevel * 3);
    const my = v.y + Math.sin(v.angle) * (v.radius + 24 + v.gunLevel * 3);
    ctx.beginPath(); ctx.arc(mx, my, 8, 0, Math.PI * 2); ctx.fill();
  }
}

function drawVanceGun() {
  const v = vance;
  const lvl = v.gunLevel;
  ctx.save();
  ctx.translate(v.x, v.y);
  ctx.rotate(v.angle);

  const len = 14 + lvl * 2;
  ctx.fillStyle = '#374151';
  ctx.fillRect(v.radius - 2, -3, len, 6);

  if (lvl >= 3 && lvl <= 4) {
    ctx.fillStyle = '#4b5563';
    ctx.fillRect(v.radius + len - 4, -5, 8, 10);
  }
  if (lvl === 5) {
    ctx.fillStyle = '#c084fc';
    ctx.fillRect(v.radius + len - 2, -3, 8, 6);
    ctx.shadowColor = '#c084fc'; ctx.shadowBlur = 10;
    ctx.fillRect(v.radius + len - 2, -3, 8, 6);
    ctx.shadowBlur = 0;
  }
  if (lvl === 6) {
    ctx.fillStyle = '#fb923c';
    ctx.fillRect(v.radius + len - 4, -5, 10, 10);
    ctx.fillStyle = '#111';
    ctx.fillRect(v.radius + len + 2, -2, 6, 4);
  }
  if (lvl === 7) {
    ctx.fillStyle = '#374151';
    ctx.fillRect(v.radius + len - 2, -2, 10, 4);
  }
  if (lvl === 8) {
    ctx.fillStyle = '#c084fc';
    ctx.fillRect(v.radius + len - 2, -3, 12, 6);
  }
  if (lvl === 9) {
    ctx.fillStyle = '#f87171';
    ctx.fillRect(v.radius + len - 2, -4, 14, 8);
    ctx.shadowColor = '#f87171'; ctx.shadowBlur = 12;
  }
  if (lvl === 10) {
    ctx.fillStyle = '#fb923c';
    ctx.fillRect(v.radius + len - 2, -6, 14, 12);
    ctx.fillStyle = '#fef3c7';
    ctx.fillRect(v.radius + len + 6, -3, 8, 6);
  }
  ctx.restore();
}

// ---------- Enemies ----------
function drawEnemy(e) {
  const bobY = Math.sin(e.bob) * 2;
  const x = e.x, y = e.y + bobY, r = e.r;

  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  ctx.beginPath(); ctx.ellipse(x, y + r + 3, r, 4, 0, 0, Math.PI * 2); ctx.fill();

  if (e.buffed) {
    ctx.strokeStyle = 'rgba(251,191,36,0.6)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(x, y, r + 4, 0, Math.PI * 2); ctx.stroke();
  }

  ctx.fillStyle = e.def.color;
  ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();

  ctx.fillStyle = '#ffd7a8';
  ctx.beginPath(); ctx.arc(x, y - 5, r * 0.55, 0, Math.PI * 2); ctx.fill();

  if (e.type === 'GRUNT') {
    ctx.fillStyle = '#111';
    ctx.fillRect(x - r + 2, y + 2, r * 2 - 4, 3);
    ctx.fillRect(x - r + 2, y + 8, r * 2 - 4, 3);
  } else if (e.type === 'ENFORCER') {
    ctx.fillStyle = '#111';
    ctx.fillRect(x - r, y - 2, r * 2, 4);
    ctx.fillRect(x - r - 10, y - 2, 12, 4);
  } else if (e.type === 'HITMAN') {
    ctx.fillStyle = '#4c1d95';
    ctx.beginPath(); ctx.arc(x, y - 6, r * 0.6, Math.PI, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#e5e7eb';
    ctx.beginPath();
    ctx.moveTo(x - r - 2, y);
    ctx.lineTo(x - r - 14, y - 3);
    ctx.lineTo(x - r - 2, y + 4);
    ctx.closePath(); ctx.fill();
  }

  if (e.hp < e.maxHp) {
    const bw = 30, bh = 4;
    const bx = x - bw / 2, by = y - r - 14;
    ctx.fillStyle = '#333'; ctx.fillRect(bx, by, bw, bh);
    ctx.fillStyle = '#4ade80'; ctx.fillRect(bx, by, bw * (e.hp / e.maxHp), bh);
  }
}

// ---------- Boss ----------
function drawBoss() {
  const b = boss;
  const bobY = Math.sin(b.bob) * 3;
  const x = b.x, y = b.y + bobY, r = b.r;

  ctx.strokeStyle = `rgba(251,191,36,${0.18 * b.alpha})`;
  ctx.lineWidth = 3;
  ctx.beginPath(); ctx.arc(x, y, BOSS.buffRadius, 0, Math.PI * 2); ctx.stroke();

  if (b.teleportPhase !== 0) {
    ctx.strokeStyle = `rgba(251,191,36,${b.alpha * 0.8})`;
    ctx.lineWidth = 3;
    for (let i = 0; i < 3; i++) {
      ctx.beginPath();
      ctx.arc(x, y, r + 10 + i * 10 + (1 - b.alpha) * 30, 0, Math.PI * 2);
      ctx.stroke();
    }
  }

  ctx.globalAlpha = b.alpha;

  ctx.fillStyle = 'rgba(0,0,0,0.45)';
  ctx.beginPath(); ctx.ellipse(x, y + r + 6, r, 8, 0, 0, Math.PI * 2); ctx.fill();

  ctx.fillStyle = '#1a0a0a';
  ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();

  ctx.strokeStyle = '#fbbf24'; ctx.lineWidth = 4;
  ctx.beginPath(); ctx.arc(x, y, r - 2, 0, Math.PI * 2); ctx.stroke();

  ctx.fillStyle = '#dc2626';
  ctx.beginPath(); ctx.arc(x, y, r * 0.55, 0, Math.PI * 2); ctx.fill();

  ctx.fillStyle = '#ffd7a8';
  ctx.beginPath(); ctx.arc(x, y - r * 0.3, r * 0.35, 0, Math.PI * 2); ctx.fill();

  ctx.fillStyle = '#000';
  ctx.fillRect(x - r * 0.35, y - r * 0.4, r * 0.7, 6);

  const gun = currentBossGun();
  ctx.fillStyle = '#fbbf24';
  ctx.font = 'bold 10px monospace';
  ctx.textAlign = 'center';
  ctx.fillText(gun.name.toUpperCase(), x, y + r + 22);
  ctx.textAlign = 'left';

  const bw = 80, bh = 8;
  const bx = x - bw / 2, by = y - r - 20;
  ctx.fillStyle = '#333'; ctx.fillRect(bx, by, bw, bh);
  ctx.fillStyle = '#fbbf24'; ctx.fillRect(bx, by, bw * (b.hp / b.maxHp), bh);
  ctx.strokeStyle = '#fbbf24'; ctx.lineWidth = 1; ctx.strokeRect(bx, by, bw, bh);

  if (b.teleportPhase !== 0) {
    ctx.fillStyle = '#fbbf24';
    ctx.font = 'bold 12px monospace';
    ctx.textAlign = 'center';
    ctx.fillText('TELEPORTING', x, y - r - 28);
    ctx.textAlign = 'left';
  }

  ctx.globalAlpha = 1;
}

function drawGateGuard(g) {
  ctx.fillStyle = 'rgba(0,0,0,0.3)';
  ctx.beginPath(); ctx.ellipse(g.x, g.y + g.radius + 3, g.radius, 3, 0, 0, Math.PI * 2); ctx.fill();

  ctx.fillStyle = '#0ea5e9';
  ctx.beginPath(); ctx.arc(g.x, g.y, g.radius, 0, Math.PI * 2); ctx.fill();

  ctx.fillStyle = '#ffd7a8';
  ctx.beginPath(); ctx.arc(g.x, g.y - 2, g.radius * 0.5, 0, Math.PI * 2); ctx.fill();

  ctx.fillStyle = '#075985';
  ctx.beginPath(); ctx.arc(g.x, g.y - 4, g.radius * 0.55, Math.PI, Math.PI * 2); ctx.fill();

  ctx.save();
  ctx.translate(g.x, g.y);
  ctx.rotate(g.angle);
  ctx.fillStyle = '#374151';
  ctx.fillRect(g.radius - 1, -2, 12, 4);
  ctx.restore();

  if (g.hp < g.maxHp) {
    const bw = 22, bh = 3;
    const bx = g.x - bw / 2, by = g.y - g.radius - 10;
    ctx.fillStyle = '#333'; ctx.fillRect(bx, by, bw, bh);
    ctx.fillStyle = '#22d3ee'; ctx.fillRect(bx, by, bw * (g.hp / g.maxHp), bh);
  }
}

// ---------- Top toolbar HUD (fixed layout) ----------
function drawHUD() {
  ctx.fillStyle = 'rgba(10,10,14,0.92)';
  ctx.fillRect(0, 0, W, HUD_H);
  ctx.strokeStyle = '#2a2a33';
  ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(0, HUD_H); ctx.lineTo(W, HUD_H); ctx.stroke();

  ctx.font = '11px monospace';
  ctx.textAlign = 'left';

  // ---- Left block: cash / kills / cycle / boss power ----
  ctx.fillStyle = '#fbbf24';
  ctx.font = 'bold 15px monospace';
  ctx.fillText(`$${cash}`, 14, 24);

  ctx.fillStyle = '#ddd';
  ctx.font = '11px monospace';
  ctx.fillText(`Kills: ${kills}`, 14, 42);
  ctx.fillText(`Cycle: ${cycleNumber}`, 14, 58);
  ctx.fillStyle = '#f87171';
  ctx.fillText(`Boss Power: ${bossPower}`, 14, 74);

  // ---- HP bar ----
  const hpX = 130, hpY = 14, hpW = 200, hpH = 18;
  ctx.fillStyle = '#222'; ctx.fillRect(hpX, hpY, hpW, hpH);
  const hpRatio = vance.hp / vance.maxHp;
  ctx.fillStyle = hpRatio > 0.5 ? '#4ade80' : hpRatio > 0.25 ? '#fbbf24' : '#ef4444';
  ctx.fillRect(hpX, hpY, hpW * hpRatio, hpH);
  ctx.strokeStyle = '#555'; ctx.strokeRect(hpX, hpY, hpW, hpH);
  ctx.fillStyle = '#fff';
  ctx.font = '11px monospace';
  ctx.fillText(`HP ${vance.hp}/${vance.maxHp}`, hpX + 6, hpY + 13);

  // ---- Wave progress / boss ----
  if (!bossActive) {
    const progX = hpX, progY = 38, progW = hpW, progH = 10;
    ctx.fillStyle = '#333'; ctx.fillRect(progX, progY, progW, progH);
    ctx.fillStyle = '#60a5fa';
    const p = Math.min(1, cycleSpawned / Math.max(1, cycleQuota));
    ctx.fillRect(progX, progY, progW * p, progH);
    ctx.fillStyle = '#999';
    ctx.font = '10px monospace';
    ctx.fillText(`Wave ${cycleSpawned}/${cycleQuota}`, progX, progY + 24);
  } else {
    ctx.fillStyle = '#fbbf24';
    ctx.font = 'bold 12px monospace';
    ctx.fillText('⚔ BOSS ACTIVE ⚔', hpX, 50);
    if (boss) {
      const bx = hpX, by = 38, bw = hpW, bh = 12;
      ctx.fillStyle = '#333'; ctx.fillRect(bx, by, bw, bh);
      ctx.fillStyle = '#dc2626'; ctx.fillRect(bx, by, bw * (boss.hp / boss.maxHp), bh);
      ctx.strokeStyle = '#fbbf24'; ctx.lineWidth = 1;
      ctx.strokeRect(bx, by, bw, bh);
    }
  }

  // ---- Vertical divider between shop zone and kill strip ----
  ctx.strokeStyle = '#2a2a33';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(W - 130, 6);
  ctx.lineTo(W - 130, HUD_H - 6);
  ctx.stroke();

  // ---- Shop cells: 5 cells × 82px from x=340 to x=750 ----
  const cellW = 82;
  const startX = 340;
  const items = [
    { key: '1', label: 'GUN',    value: GUN_LEVELS[vance.gunLevel].name,
      next: vance.gunLevel < GUN_LEVELS.length - 1 ? `$${GUN_LEVELS[vance.gunLevel + 1].cost}` : 'MAX',
      color: '#93c5fd' },
    { key: '2', label: 'ARMOR',  value: ARMOR_LEVELS[vance.armorLevel].name,
      next: vance.armorLevel < ARMOR_LEVELS.length - 1 ? `$${ARMOR_LEVELS[vance.armorLevel + 1].cost}` : 'REFILL $60',
      color: '#86efac' },
    { key: '3', label: 'MINES',  value: `${vance.mines}`,
      next: `$${MINE_COST}`, color: '#fbbf24' },
    { key: '4', label: 'GUARDS', value: `${gateGuards.length}/${GUARD_MAX}`,
      next: `$${GUARD_COST}`, color: '#22d3ee' },
    { key: '5', label: 'MEDKIT', value: `+${MEDKIT_HEAL} HP`,
      next: `$${MEDKIT_COST}`, color: '#f472b6' }
  ];

  items.forEach((it, i) => {
    const x = startX + i * cellW;
    ctx.fillStyle = '#1a1a24';
    ctx.fillRect(x + 2, 10, cellW - 4, 70);
    ctx.strokeStyle = '#2a2a33';
    ctx.strokeRect(x + 2, 10, cellW - 4, 70);

    ctx.fillStyle = it.color;
    ctx.font = 'bold 11px monospace';
    ctx.fillText(`[${it.key}]`, x + 6, 26);
    ctx.fillStyle = '#888';
    ctx.font = '8px monospace';
    ctx.fillText(it.label, x + 30, 26);

    ctx.fillStyle = '#fff';
    ctx.font = 'bold 10px monospace';
    const val = it.value.length > 11 ? it.value.slice(0, 10) + '…' : it.value;
    ctx.fillText(val, x + 6, 46);

    ctx.fillStyle = '#999';
    ctx.font = '9px monospace';
    ctx.fillText(it.next, x + 6, 66);
  });

  // ---- Kill strip on far right (x = W-120..W-8) ----
  const kx = W - 120;
  ctx.fillStyle = '#888';
  ctx.font = '9px monospace';
  ctx.fillText('KILLS', kx, 20);

  ctx.fillStyle = ENEMY_TYPES.GRUNT.color;
  ctx.fillRect(kx, 26, 8, 8);
  ctx.fillStyle = '#ddd';
  ctx.font = '10px monospace';
  ctx.fillText(`${killStats.GRUNT}`, kx + 14, 34);

  ctx.fillStyle = ENEMY_TYPES.ENFORCER.color;
  ctx.fillRect(kx, 40, 8, 8);
  ctx.fillStyle = '#ddd';
  ctx.fillText(`${killStats.ENFORCER}`, kx + 14, 48);

  ctx.fillStyle = ENEMY_TYPES.HITMAN.color;
  ctx.fillRect(kx, 54, 8, 8);
  ctx.fillStyle = '#ddd';
  ctx.fillText(`${killStats.HITMAN}`, kx + 14, 62);

  ctx.fillStyle = '#fbbf24';
  ctx.fillRect(kx, 68, 8, 8);
  ctx.fillStyle = '#ddd';
  ctx.fillText(`${killStats.BOSS}`, kx + 14, 76);

  // ---- Boss health bar at bottom ----
  if (boss && boss.alive) {
    const bw = 420, bh = 16;
    const bx = (W - bw) / 2, by = H - 36;
    ctx.fillStyle = 'rgba(0,0,0,0.7)';
    ctx.fillRect(bx - 6, by - 22, bw + 12, bh + 30);
    ctx.fillStyle = '#fff'; ctx.font = 'bold 12px monospace';
    ctx.textAlign = 'center';
    ctx.fillText('SYNDICATE BOSS', W / 2, by - 8);
    ctx.textAlign = 'left';
    ctx.fillStyle = '#333'; ctx.fillRect(bx, by, bw, bh);
    ctx.fillStyle = '#dc2626'; ctx.fillRect(bx, by, bw * (boss.hp / boss.maxHp), bh);
    ctx.strokeStyle = '#fbbf24'; ctx.lineWidth = 2;
    ctx.strokeRect(bx, by, bw, bh);
  }
}

function overlay(title, sub, hint1, hint2) {
  ctx.fillStyle = 'rgba(0,0,0,0.78)';
  ctx.fillRect(0, 0, W, H);
  ctx.textAlign = 'center';

  ctx.fillStyle = '#fbbf24';
  ctx.font = 'bold 38px monospace';
  ctx.fillText(title, W / 2, H / 2 - 60);

  ctx.fillStyle = '#ccc';
  ctx.font = '15px monospace';
  ctx.fillText(sub, W / 2, H / 2 - 16);

  ctx.fillStyle = '#888';
  ctx.font = '13px monospace';
  ctx.fillText(hint1, W / 2, H / 2 + 20);

  ctx.fillStyle = '#60a5fa';
  ctx.font = 'bold 16px monospace';
  ctx.fillText(hint2, W / 2, H / 2 + 66);

  ctx.textAlign = 'left';
}

// ============================================================
//  LOOP
// ============================================================
function loop() {
  update();
  draw();
  requestAnimationFrame(loop);
}

initGame();
state = STATE.MENU;
loop();