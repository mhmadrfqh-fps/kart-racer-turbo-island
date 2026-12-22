// main.js — Turbo Island Kart GP: game states, race direction, camera,
// particles and input. The island, karts, items, AI, HUD and sound each
// live in their own module; this file conducts them.

import {
  prerenderIsland, drawStartGantry, pointAt, TRACK_LENGTH, TOTAL_LAPS,
  WORLD_W, WORLD_H, SHORTCUT,
} from './track.js';
import { makeKart, resetKartToGrid, stepKart, collideKarts, drawKart, kartSpeed } from './karts.js';
import {
  makeItemBoxes, makeBoostPads, makeProjectiles, makeBananas,
  useItem, stepItems, drawItemBox, drawBoostPad, drawShell, drawBanana,
} from './items.js';
import { driveAI, shortcutTarget } from './ai.js';
import {
  drawRaceHud, drawTitle, drawHowTo, drawPause, drawResults, buttonAt,
  MENU_BUTTONS, PAUSE_BUTTONS, RESULT_BUTTONS, VIEW_W, VIEW_H,
} from './hud.js';
import { initAudio, toggleMute, updateEngine, sfx } from './audio.js';

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const island = prerenderIsland();

const params = new URLSearchParams(location.search);
const SHOT = params.get('shot');           // screenshot staging: grid|race|drift|finish
const DEMO = params.has('demo');           // attract mode: AI drives everyone
if (SHOT || params.has('full')) document.body.classList.add('full');

const state = {
  state: 'menu',          // menu | howto | countdown | race | paused | results
  time: 0,
  raceTime: 0,
  countdownT: 0,
  lastCountShown: 4,
  karts: [],
  world: null,
  particles: [],
  confetti: [],
  skids: [],
  banner: '',
  bannerColor: '#ffd94d',
  bannerT: 0,
  bestLap: Infinity,
  lapStartedAt: 0,
  playerLapSeen: 1,
  playerPlaceSeen: 1,
  resultsT: 0,
  hoverId: null,
  mouse: { x: -100, y: -100 },
  camera: { x: WORLD_W / 2, y: WORLD_H / 2, zoom: 0.8 },
  frozen: false,
};

const keys = new Set();
let itemQueued = false;

function freshWorld() {
  return {
    boxes: makeItemBoxes(),
    pads: makeBoostPads(),
    shells: makeProjectiles(),
    bananas: makeBananas(),
  };
}

function resetRace() {
  state.karts = [];
  for (let i = 0; i < 8; i++) state.karts.push(makeKart(i, i === 0));
  state.world = freshWorld();
  state.particles = [];
  state.confetti = [];
  state.skids = [];
  state.raceTime = 0;
  state.bestLap = Infinity;
  state.lapStartedAt = 0;
  state.playerLapSeen = 1;
  state.banner = '';
  state.bannerT = 0;
  updatePlaces();
  state.playerPlaceSeen = state.karts[0].place;
}

function startCountdown() {
  resetRace();
  state.state = 'countdown';
  state.countdownT = 3.4;
  state.lastCountShown = 4;
  const p = pointAt(-150);
  state.camera.x = p.x; state.camera.y = p.y; state.camera.zoom = 0.98;
}

function showBanner(text, color = '#ffd94d', seconds = 2.4) {
  state.banner = text;
  state.bannerColor = color;
  state.bannerT = seconds;
}

// ------------------------------------------------------------------ input
const GAME_KEYS = ['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '];
window.addEventListener('keydown', (e) => {
  const key = e.key.toLowerCase();
  if (GAME_KEYS.includes(key)) e.preventDefault();
  initAudio();
  if (e.repeat) return;
  keys.add(key);
  if (key === 'e' || key === 'enter') {
    if (state.state === 'race') itemQueued = true;
    else if (state.state === 'menu') startCountdown();
    else if (state.state === 'results') startCountdown();
  }
  if (key === 'm') showBanner(toggleMute() ? 'SOUND OFF' : 'SOUND ON', '#8fd8ff', 1.1);
  if (key === 'f') document.body.classList.toggle('full');
  if (key === 'p' || key === 'escape') {
    if (state.state === 'race') state.state = 'paused';
    else if (state.state === 'paused') state.state = 'race';
    else if (state.state === 'howto') state.state = 'menu';
  }
  if (key === 'r' && (state.state === 'race' || state.state === 'paused' || state.state === 'results')) {
    startCountdown();
  }
});
window.addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));
window.addEventListener('blur', () => {
  keys.clear();
  if (state.state === 'race') state.state = 'paused';
});

function canvasPoint(e) {
  const rect = canvas.getBoundingClientRect();
  return {
    x: (e.clientX - rect.left) * (VIEW_W / rect.width),
    y: (e.clientY - rect.top) * (VIEW_H / rect.height),
  };
}
canvas.addEventListener('mousemove', (e) => { state.mouse = canvasPoint(e); });
canvas.addEventListener('mousedown', (e) => {
  initAudio();
  const p = canvasPoint(e);
  state.mouse = p;
  if (state.state === 'menu') {
    const id = buttonAt(MENU_BUTTONS, p.x, p.y);
    if (id === 'race') { sfx.click(); startCountdown(); }
    if (id === 'howto') { sfx.click(); state.state = 'howto'; }
  } else if (state.state === 'howto') {
    if (buttonAt([{ id: 'back', x: VIEW_W / 2 - 130, y: 516, w: 260, h: 54 }], p.x, p.y)) {
      sfx.click(); state.state = 'menu';
    }
  } else if (state.state === 'paused') {
    const id = buttonAt(PAUSE_BUTTONS, p.x, p.y);
    if (id === 'resume') state.state = 'race';
    if (id === 'restart') startCountdown();
    if (id === 'menu') { resetRace(); state.state = 'menu'; }
  } else if (state.state === 'results') {
    const id = buttonAt(RESULT_BUTTONS, p.x, p.y);
    if (id === 'again') startCountdown();
    if (id === 'menu') { resetRace(); state.state = 'menu'; }
  } else if (state.state === 'race') {
    itemQueued = true;    // mouse fires the item, keyboard steers
  }
});

function playerInput() {
  const steer = (keys.has('a') || keys.has('arrowleft') ? -1 : 0)
    + (keys.has('d') || keys.has('arrowright') ? 1 : 0);
  const throttle = (keys.has('w') || keys.has('arrowup') ? 1 : 0)
    + (keys.has('s') || keys.has('arrowdown') ? -1 : 0);
  return {
    throttle,
    steer,
    drift: keys.has('shift') || keys.has(' '),
    useItem: itemQueued,
  };
}

// ----------------------------------------------------------------- racing
function updatePlaces() {
  const order = [...state.karts].sort((a, b) => {
    if (a.finished && b.finished) return a.finishTime - b.finishTime;
    if (a.finished) return -1;
    if (b.finished) return 1;
    return b.progress - a.progress;
  });
  order.forEach((kart, i) => { kart.place = i + 1; });
}

function spawnParticles(x, y, count, opts = {}) {
  for (let i = 0; i < count; i++) {
    const a = Math.random() * Math.PI * 2;
    const sp = (opts.speed || 90) * (0.3 + Math.random() * 0.9);
    state.particles.push({
      x, y,
      vx: Math.cos(a) * sp + (opts.vx || 0),
      vy: Math.sin(a) * sp + (opts.vy || 0),
      life: 0, maxLife: (opts.life || 0.6) * (0.6 + Math.random() * 0.8),
      size: (opts.size || 6) * (0.6 + Math.random() * 0.9),
      color: Array.isArray(opts.color) ? opts.color[Math.floor(Math.random() * opts.color.length)] : (opts.color || '#ffffff'),
      grow: opts.grow || 0,
      drag: opts.drag ?? 2.2,
    });
  }
  if (state.particles.length > 900) state.particles.splice(0, state.particles.length - 900);
}

function spawnConfetti() {
  const cols = ['#ff5d5d', '#ffd94d', '#4dc3ff', '#7ee2a8', '#ff7eb6', '#ffffff'];
  for (let i = 0; i < 170; i++) {
    state.confetti.push({
      x: Math.random() * VIEW_W, y: -30 - Math.random() * 320,
      vx: (Math.random() - 0.5) * 90, vy: 90 + Math.random() * 150,
      w: 7 + Math.random() * 8, h: 4 + Math.random() * 6,
      rot: Math.random() * Math.PI, vr: (Math.random() - 0.5) * 9,
      color: cols[i % cols.length],
    });
  }
}

function handleItemEvents(events) {
  for (const ev of events) {
    const mine = ev.kart.isPlayer;
    if (ev.type === 'pickup') {
      spawnParticles(ev.x, ev.y, 14, { color: ['#8fe8ff', '#ffffff', '#ffd94d'], speed: 130, life: 0.55 });
      if (mine) sfx.pickup();
    } else if (ev.type === 'rouletteDone') {
      if (mine) sfx.rouletteDone();
    } else if (ev.type === 'pad') {
      spawnParticles(ev.x, ev.y, 10, { color: ['#8fe8ff', '#ffffff'], speed: 150, life: 0.4, vx: ev.kart.vx * 0.3, vy: ev.kart.vy * 0.3 });
      if (mine) sfx.pad();
    } else if (ev.type === 'hit') {
      spawnParticles(ev.x, ev.y, 26, { color: ['#ffd94d', '#ff9f1c', '#ffffff'], speed: 220, life: 0.7, size: 7 });
      if (mine) { sfx.hit(); showBanner('SPUN OUT!', '#ff7b7b', 1.3); }
    } else if (ev.type === 'blocked') {
      spawnParticles(ev.x, ev.y, 16, { color: ['#8fe8ff', '#ffffff'], speed: 170, life: 0.5 });
      if (mine) sfx.blocked();
    }
  }
}

function fireItem(kart) {
  const used = useItem(kart, state.world);
  if (!used) return;
  if (kart.isPlayer) {
    if (used === 'boost') sfx.boost();
    else if (used === 'shell') sfx.shellFire();
    else if (used === 'banana') sfx.bananaDrop();
    else if (used === 'shield') sfx.shieldUp();
    else if (used === 'star') sfx.starUp();
  }
  if (used === 'boost' || used === 'star') {
    spawnParticles(kart.x, kart.y, 18, { color: ['#ffd94d', '#ff9f1c', '#ffffff'], speed: 120, life: 0.5, vx: -kart.vx * 0.4, vy: -kart.vy * 0.4 });
  }
}

function stepRace(dt, demoDrive) {
  state.raceTime += dt;
  const player = state.karts[0];

  for (const kart of state.karts) {
    let input;
    if (kart.isPlayer && !demoDrive && !kart.finished) {
      input = playerInput();
    } else {
      input = driveAI(kart, dt, player.progress, true);
      const cut = shortcutTarget(kart, SHORTCUT, TRACK_LENGTH);
      if (cut && !kart.finished) {
        const want = Math.atan2(cut.y - kart.y, cut.x - kart.x);
        let diff = want - kart.angle;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        input.steer = Math.max(-1, Math.min(1, diff * 2.2));
        input.throttle = 1;
        input.drift = false;
      }
    }
    if (kart.finished) input = { throttle: 0.55, steer: input.steer, drift: false, useItem: false };
    if (input.useItem) fireItem(kart);

    const events = stepKart(kart, input, dt, true);
    if (events.driftBoost && kart.isPlayer) {
      sfx.driftBoost(events.driftBoost);
      if (events.driftBoost >= 2) showBanner('SUPER DRIFT BOOST!', '#8fd8ff', 1.2);
    }

    // Tire smoke, surface dust, boost sparks.
    const speed = kartSpeed(kart);
    if (kart.drifting && speed > 160) {
      const bx = kart.x - Math.cos(kart.angle) * 20, by = kart.y - Math.sin(kart.angle) * 20;
      spawnParticles(bx, by, 2, {
        color: kart.driftCharge >= 2 ? ['#8fd8ff', '#ffffff'] : kart.driftCharge >= 1 ? ['#ffb35c', '#ffffff'] : ['#e8eef4', '#cfd8e0'],
        speed: 46, life: 0.65, size: 8, grow: 15, vx: -kart.vx * 0.22, vy: -kart.vy * 0.22, drag: 1.4,
      });
      state.skids.push({ x: bx, y: by, angle: kart.angle, life: 5 });
      if (state.skids.length > 700) state.skids.splice(0, state.skids.length - 700);
    }
    if ((kart.surface === 'grass' || kart.surface === 'sand' || kart.surface === 'dirt') && speed > 150) {
      spawnParticles(kart.x, kart.y, 1, {
        color: kart.surface === 'dirt' ? ['#c98d4e', '#a9743f'] : kart.surface === 'sand' ? ['#f2d492'] : ['#7ec850', '#57b84c'],
        speed: 70, life: 0.55, size: 6, grow: 8, vx: -kart.vx * 0.3, vy: -kart.vy * 0.3,
      });
    }
    if (kart.starT > 0 && Math.random() < 0.7) {
      spawnParticles(kart.x, kart.y, 1, { color: ['#ffd94d', '#ffffff'], speed: 40, life: 0.5, size: 5 });
    }

    // Finish line.
    if (!kart.finished && kart.progress >= TOTAL_LAPS * TRACK_LENGTH) {
      kart.finished = true;
      kart.finishTime = state.raceTime;
      spawnParticles(kart.x, kart.y, 34, { color: ['#ffd94d', '#ffffff', kart.colors.body], speed: 240, life: 0.9 });
      if (kart.isPlayer && !demoDrive) finishPlayerRace();
    }
  }
  itemQueued = false;

  collideKarts(state.karts);
  handleItemEvents(stepItems(state.world, state.karts, dt));
  updatePlaces();

  // Player lap + position announcements.
  if (!demoDrive) {
    if (player.lap > state.playerLapSeen && player.lap <= TOTAL_LAPS) {
      const lapTime = state.raceTime - state.lapStartedAt;
      if (state.playerLapSeen >= 1 && lapTime > 5) state.bestLap = Math.min(state.bestLap, lapTime);
      state.lapStartedAt = state.raceTime;
      state.playerLapSeen = player.lap;
      if (player.lap === TOTAL_LAPS) { showBanner('FINAL LAP!', '#ffd94d', 2.6); sfx.lapBell(true); }
      else { showBanner(`LAP ${player.lap}/${TOTAL_LAPS}`, '#ffffff', 2.0); sfx.lapBell(false); }
    }
    if (player.place < state.playerPlaceSeen && state.raceTime > 2) sfx.positionUp();
    state.playerPlaceSeen = player.place;
  }
}

function finishPlayerRace() {
  state.state = 'results';
  state.resultsT = 0;
  updatePlaces();
  sfx.fanfare();
  if (state.karts[0].place <= 3) spawnConfetti();
}

// ----------------------------------------------------------------- update
function update(dt) {
  state.time += dt;
  if (state.bannerT > 0) state.bannerT -= dt;

  // Particles and skids always breathe, even behind menus.
  for (const p of state.particles) {
    p.life += dt;
    p.x += p.vx * dt; p.y += p.vy * dt;
    const damp = Math.exp(-p.drag * dt);
    p.vx *= damp; p.vy *= damp;
    p.size += p.grow * dt;
  }
  state.particles = state.particles.filter((p) => p.life < p.maxLife);
  for (const s of state.skids) s.life -= dt;
  state.skids = state.skids.filter((s) => s.life > 0);
  for (const c of state.confetti) {
    c.x += (c.vx + Math.sin(state.time * 3 + c.rot) * 36) * dt;
    c.y += c.vy * dt;
    c.rot += c.vr * dt;
    if (c.y > VIEW_H + 40) { c.y = -30; c.x = Math.random() * VIEW_W; }
  }

  if (state.frozen) return;

  if (state.state === 'menu' || state.state === 'howto') {
    // Attract race behind the title: the whole field driven by AI.
    stepRace(dt, true);
    if (state.raceTime > 95) resetRace();
    const leader = state.karts.reduce((a, b) => (b.progress > a.progress ? b : a));
    moveCamera(leader.x, leader.y, 0.82, dt, 1.6);
    updateEngine(0, false, false);
  } else if (state.state === 'countdown') {
    state.countdownT -= dt;
    const shown = Math.ceil(state.countdownT);
    if (shown !== state.lastCountShown && shown >= 1) {
      state.lastCountShown = shown;
      sfx.countBeep(false);
    }
    // Karts shiver on the grid, engines revving.
    for (const kart of state.karts) kart.steerVisual = Math.sin(state.time * 9 + kart.index * 2) * 0.14;
    const p = pointAt(-150);
    moveCamera(p.x, p.y, 0.98, dt, 2.2);
    updateEngine(60 + Math.sin(state.time * 7) * 26, true, false);
    if (state.countdownT <= 0) {
      state.state = 'race';
      state.raceTime = 0;
      state.lapStartedAt = 0;
      showBanner('GO!', '#7ee2a8', 1.5);
      sfx.countBeep(true);
    }
  } else if (state.state === 'race') {
    stepRace(dt, DEMO);
    const player = state.karts[0];
    const speed = kartSpeed(player);
    moveCamera(
      player.x + player.vx * 0.34, player.y + player.vy * 0.34,
      1.04 - Math.min(0.16, speed / 3600), dt, 4.2,
    );
    updateEngine(player.fSpeed || 0, true, player.boostT > 0);
  } else if (state.state === 'results') {
    state.resultsT += dt;
    stepRace(dt, true);
    const player = state.karts[0];
    moveCamera(player.x, player.y, 0.9, dt, 1.8);
    updateEngine(0, false, false);
  } else if (state.state === 'paused') {
    updateEngine(0, false, false);
  }

  // Hover state for whichever buttons are on screen.
  const buttons = state.state === 'menu' ? MENU_BUTTONS
    : state.state === 'paused' ? PAUSE_BUTTONS
    : state.state === 'results' ? RESULT_BUTTONS
    : state.state === 'howto' ? [{ id: 'back', x: VIEW_W / 2 - 130, y: 516, w: 260, h: 54 }]
    : [];
  state.hoverId = buttonAt(buttons, state.mouse.x, state.mouse.y);
  canvas.style.cursor = state.hoverId ? 'pointer' : state.state === 'race' ? 'crosshair' : 'default';
}

function moveCamera(x, y, zoom, dt, rate) {
  const t = 1 - Math.exp(-rate * dt);
  state.camera.x += (x - state.camera.x) * t;
  state.camera.y += (y - state.camera.y) * t;
  state.camera.zoom += (zoom - state.camera.zoom) * t;
  const halfW = VIEW_W / 2 / state.camera.zoom;
  const halfH = VIEW_H / 2 / state.camera.zoom;
  state.camera.x = Math.max(halfW - 260, Math.min(WORLD_W - halfW + 260, state.camera.x));
  state.camera.y = Math.max(halfH - 220, Math.min(WORLD_H - halfH + 220, state.camera.y));
}

// ----------------------------------------------------------------- render
function render() {
  const cam = state.camera;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = '#076b96';
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);

  ctx.save();
  ctx.translate(VIEW_W / 2, VIEW_H / 2);
  ctx.scale(cam.zoom, cam.zoom);
  ctx.translate(-cam.x, -cam.y);

  ctx.drawImage(island, 0, 0);

  // Skid marks under everything that moves.
  for (const s of state.skids) {
    ctx.save();
    ctx.translate(s.x, s.y);
    ctx.rotate(s.angle);
    ctx.fillStyle = `rgba(24,28,34,${Math.min(0.5, s.life * 0.16)})`;
    ctx.fillRect(-13, -17, 26, 6);
    ctx.fillRect(-13, 11, 26, 6);
    ctx.restore();
  }

  for (const pad of state.world.pads) drawBoostPad(ctx, pad, state.time);
  for (const banana of state.world.bananas) drawBanana(ctx, banana, state.time);
  for (const box of state.world.boxes) drawItemBox(ctx, box, state.time);
  drawStartGantry(ctx, state.time);
  for (const shell of state.world.shells) drawShell(ctx, shell, state.time);

  const drawOrder = [...state.karts].sort((a, b) => a.y - b.y);
  for (const kart of drawOrder) drawKart(ctx, kart, state.time);

  // Particles above karts (smoke), then name plates.
  for (const p of state.particles) {
    const alpha = 1 - p.life / p.maxLife;
    ctx.globalAlpha = alpha * 0.75;
    ctx.fillStyle = p.color;
    ctx.beginPath(); ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2); ctx.fill();
  }
  ctx.globalAlpha = 1;

  if (state.state !== 'menu' && state.state !== 'howto') {
    for (const kart of state.karts) drawNamePlate(kart);
  }
  ctx.restore();

  // Speed streaks while boosting.
  const player = state.karts[0];
  if (state.state === 'race' && player.boostT > 0 && kartSpeed(player) > 380) {
    ctx.save();
    ctx.strokeStyle = 'rgba(255,255,255,0.35)';
    ctx.lineWidth = 3;
    for (let i = 0; i < 14; i++) {
      const edge = Math.random();
      const x = edge < 0.5 ? Math.random() * 190 : VIEW_W - Math.random() * 190;
      const y = Math.random() * VIEW_H;
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + (x < VIEW_W / 2 ? -46 : 46), y + 8); ctx.stroke();
    }
    ctx.restore();
  }

  if (state.state === 'race' || state.state === 'countdown' || state.state === 'paused') {
    drawRaceHud(ctx, state);
    drawWrongWay();
  }
  if (state.state === 'menu') drawTitle(ctx, state, state.hoverId);
  if (state.state === 'howto') drawHowTo(ctx, state, state.hoverId);
  if (state.state === 'paused') drawPause(ctx, state, state.hoverId);
  if (state.state === 'results') drawResults(ctx, state, state.hoverId);

  for (const c of state.confetti) {
    ctx.save();
    ctx.translate(c.x, c.y);
    ctx.rotate(c.rot);
    ctx.fillStyle = c.color;
    ctx.fillRect(-c.w / 2, -c.h / 2, c.w, c.h);
    ctx.restore();
  }
}

function drawNamePlate(kart) {
  ctx.save();
  ctx.translate(kart.x, kart.y - 52);
  ctx.textAlign = 'center';
  if (kart.isPlayer) {
    const bounce = Math.abs(Math.sin(state.time * 4.5)) * 7;
    ctx.fillStyle = '#ffd94d';
    ctx.strokeStyle = 'rgba(8,32,48,0.9)';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(0, -6 - bounce);
    ctx.lineTo(-11, -22 - bounce);
    ctx.lineTo(11, -22 - bounce);
    ctx.closePath(); ctx.fill(); ctx.stroke();
  } else {
    ctx.font = 'bold 15px Trebuchet MS, sans-serif';
    ctx.lineWidth = 4;
    ctx.strokeStyle = 'rgba(8,32,48,0.75)';
    ctx.strokeText(kart.name, 0, 0);
    ctx.fillStyle = '#ffffff';
    ctx.fillText(kart.name, 0, 0);
  }
  ctx.restore();
}

function drawWrongWay() {
  if (state.state !== 'race') return;
  const player = state.karts[0];
  const ahead = pointAt(player.s + 30);
  const facing = Math.cos(player.angle) * ahead.tx + Math.sin(player.angle) * ahead.ty;
  if (facing > -0.35 || kartSpeed(player) < 90 || player.spinT > 0) return;
  if (Math.sin(state.time * 7) < -0.25) return;
  ctx.save();
  ctx.textAlign = 'center';
  ctx.font = 'bold 40px Trebuchet MS, sans-serif';
  ctx.lineWidth = 9; ctx.strokeStyle = 'rgba(8,32,48,0.9)';
  ctx.strokeText('⚠ WRONG WAY ⚠', VIEW_W / 2, 300);
  ctx.fillStyle = '#ff7b7b';
  ctx.fillText('⚠ WRONG WAY ⚠', VIEW_W / 2, 300);
  ctx.restore();
}

// ------------------------------------------------------- screenshot staging
// ?shot=grid|race|drift|finish arranges a real race moment and holds it, so
// screenshots are honest renders of the game. Normal play never sees this.
function placeKart(kart, s, lateral, speed, lap) {
  const p = pointAt(s, lateral);
  kart.x = p.x; kart.y = p.y; kart.angle = p.angle;
  kart.vx = p.tx * speed; kart.vy = p.ty * speed;
  kart.fSpeed = speed;
  kart.s = ((s % TRACK_LENGTH) + TRACK_LENGTH) % TRACK_LENGTH;
  kart.lap = lap;
  kart.progress = (lap - 1) * TRACK_LENGTH + kart.s;
}

function stageShot(name) {
  resetRace();
  state.frozen = true;
  const k = state.karts;
  if (name === 'grid') {
    state.state = 'countdown';
    state.countdownT = 1.4;
    state.raceTime = 0;
    const p = pointAt(-150);
    state.camera = { x: p.x + 40, y: p.y, zoom: 1.0 };
  } else if (name === 'race') {
    state.state = 'race';
    state.raceTime = 26.4;
    state.bestLap = 19.2;
    const base = TRACK_LENGTH * 0.335;
    placeKart(k[1], base + 210, -30, 420, 2);
    placeKart(k[2], base + 130, 34, 415, 2);
    placeKart(k[0], base, -6, 428, 2);
    placeKart(k[4], base - 105, 42, 408, 2);
    placeKart(k[3], base - 190, -48, 400, 2);
    placeKart(k[6], base - 300, 10, 392, 2);
    placeKart(k[5], base - 430, -24, 385, 2);
    placeKart(k[7], base - 560, 30, 378, 2);
    k[0].item = 'shell';
    k[2].shieldT = 6;
    k[4].item = 'banana';
    const bananaSpot = pointAt(base + 340, 24);
    const shellSpot = pointAt(base + 470, -14);
    state.world.bananas.push({ x: bananaSpot.x, y: bananaSpot.y, owner: k[4], life: 40, armT: 0 });
    state.world.shells.push({ x: shellSpot.x, y: shellSpot.y, vx: shellSpot.tx * 560, vy: shellSpot.ty * 560, owner: k[0], life: 5, armT: 0 });
    showBanner('LAP 2/3', '#ffffff', 3);
    updatePlaces();
    state.camera = { x: k[0].x - 60, y: k[0].y + 30, zoom: 0.97 };
  } else if (name === 'drift') {
    state.state = 'race';
    state.raceTime = 45.8;
    state.bestLap = 18.7;
    const base = TRACK_LENGTH * 0.455;
    placeKart(k[0], base, 18, 402, 3);
    k[0].angle += 0.52;
    k[0].drifting = true;
    k[0].driftDir = 1;
    k[0].driftCharge = 1.65;
    k[0].steerVisual = 0.85;
    k[0].item = 'boost';
    placeKart(k[7], base + 235, -26, 120, 3);
    k[7].spinT = 0.8; k[7].angle += 2.1;
    placeKart(k[2], base - 150, -44, 414, 3);
    placeKart(k[1], base - 290, 36, 405, 3);
    placeKart(k[4], base + 420, 30, 418, 3);
    placeKart(k[3], base - 470, -12, 388, 3);
    placeKart(k[6], base - 620, 44, 380, 3);
    placeKart(k[5], base - 780, -38, 372, 3);
    for (let i = 0; i < 46; i++) {
      const back = i * 7;
      spawnParticles(
        k[0].x - Math.cos(k[0].angle) * (24 + back * 0.55) + (Math.random() - 0.5) * 26,
        k[0].y - Math.sin(k[0].angle) * (24 + back * 0.55) + (Math.random() - 0.5) * 26 + back * 0.12,
        1, { color: ['#ffb35c', '#ffffff', '#e8eef4'], speed: 22, life: 1.4, size: 9 + i * 0.22, grow: 6, drag: 0.4 },
      );
      state.skids.push({
        x: k[0].x - Math.cos(k[0].angle) * (20 + back * 0.6),
        y: k[0].y - Math.sin(k[0].angle) * (20 + back * 0.6) + back * 0.14,
        angle: k[0].angle - 0.3, life: 5,
      });
    }
    spawnParticles(k[7].x, k[7].y, 22, { color: ['#ffd94d', '#ff9f1c', '#ffffff'], speed: 150, life: 1.1, size: 7, drag: 0.6 });
    showBanner('FINAL LAP!', '#ffd94d', 3);
    updatePlaces();
    state.camera = { x: k[0].x + 90, y: k[0].y - 95, zoom: 0.96 };
  } else if (name === 'finish') {
    state.state = 'results';
    state.raceTime = 57.9;
    state.bestLap = 18.5;
    const times = [57.9, 59.4, 60.8, 62.3, 64.0, 65.9, 67.8, 69.9];
    const orderIdx = [0, 2, 7, 1, 4, 3, 6, 5];
    orderIdx.forEach((kartIdx, placeIdx) => {
      const kart = k[kartIdx];
      placeKart(kart, 160 - placeIdx * 95, (placeIdx % 2 === 0 ? -34 : 34), 240, 3);
      kart.finished = true;
      kart.finishTime = times[placeIdx];
      kart.progress = TOTAL_LAPS * TRACK_LENGTH + (8 - placeIdx) * 10;
    });
    updatePlaces();
    spawnConfetti();
    for (const c of state.confetti) c.y = Math.random() * VIEW_H;
    const p = pointAt(-60);
    state.camera = { x: p.x + 60, y: p.y, zoom: 0.95 };
  }
  document.title = `Turbo Island Kart GP — ${name}`;
}

// ------------------------------------------------------------------- loop
resetRace();
if (SHOT) stageShot(SHOT);
else if (DEMO) { state.state = 'race'; }

let lastNow = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  let dt = (now - lastNow) / 1000;
  lastNow = now;
  dt = Math.min(dt, 1 / 30);
  // Fixed substeps keep kart physics stable on slow frames.
  const steps = Math.max(1, Math.round(dt / (1 / 120)));
  const sub = dt / steps;
  for (let i = 0; i < steps; i++) update(sub);
  render();
}
requestAnimationFrame(frame);
