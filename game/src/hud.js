// hud.js — everything drawn over the race: lap counter, position, item slot,
// minimap, countdown, banners, title menu, pause and the results podium.

import { SAMPLES, WORLD_W, WORLD_H, TOTAL_LAPS } from './track.js';
import { ITEMS, drawItemIcon } from './items.js';
import { drawStar } from './karts.js';

export const VIEW_W = 1280;
export const VIEW_H = 720;

function panel(ctx, x, y, w, h, r = 14, fill = 'rgba(10,32,48,0.72)') {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.28)';
  ctx.lineWidth = 2;
  ctx.stroke();
}

export function formatTime(seconds) {
  if (!isFinite(seconds)) return '--:--.-';
  const m = Math.floor(seconds / 60);
  const s = seconds - m * 60;
  return `${m}:${s.toFixed(1).padStart(4, '0')}`;
}

const PLACE_SUFFIX = ['st', 'nd', 'rd', 'th', 'th', 'th', 'th', 'th'];
export function placeLabel(place) {
  return `${place}${PLACE_SUFFIX[place - 1] || 'th'}`;
}

// --------------------------------------------------------------- race HUD
export function drawRaceHud(ctx, state) {
  const player = state.karts[0];

  // Lap counter + race clock, top left.
  panel(ctx, 18, 16, 238, 86);
  ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#9fd8f2';
  ctx.font = 'bold 17px Trebuchet MS, sans-serif';
  ctx.fillText('LAP', 36, 46);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 44px Trebuchet MS, sans-serif';
  ctx.fillText(`${Math.min(player.lap, TOTAL_LAPS)}/${TOTAL_LAPS}`, 92, 58);
  ctx.fillStyle = '#ffe9a8';
  ctx.font = 'bold 20px Trebuchet MS, sans-serif';
  ctx.fillText(formatTime(state.raceTime), 36, 88);
  ctx.fillStyle = '#9fd8f2';
  ctx.font = '15px Trebuchet MS, sans-serif';
  ctx.fillText(`best ${formatTime(state.bestLap)}`, 128, 88);

  // Position, top right — the number every kart racer lives by.
  panel(ctx, VIEW_W - 196, 16, 178, 96);
  ctx.textAlign = 'center';
  ctx.fillStyle = player.place === 1 ? '#ffd94d' : '#ffffff';
  ctx.font = 'bold 58px Trebuchet MS, sans-serif';
  ctx.fillText(placeLabel(player.place), VIEW_W - 107, 78);
  ctx.fillStyle = '#9fd8f2';
  ctx.font = 'bold 14px Trebuchet MS, sans-serif';
  ctx.fillText('OF 8 RACERS', VIEW_W - 107, 100);

  drawStandings(ctx, state);
  drawItemSlot(ctx, state);
  drawSpeedometer(ctx, state);
  drawMinimap(ctx, state);
  drawDriftMeter(ctx, state);

  if (state.banner && state.bannerT > 0) drawBanner(ctx, state);
  if (state.state === 'countdown') drawCountdown(ctx, state);
}

function drawStandings(ctx, state) {
  const order = [...state.karts].sort((a, b) => a.place - b.place);
  panel(ctx, 18, 114, 168, 8 * 25 + 14, 12, 'rgba(10,32,48,0.55)');
  ctx.textAlign = 'left';
  order.forEach((kart, i) => {
    const y = 140 + i * 25;
    if (kart.isPlayer) {
      ctx.fillStyle = 'rgba(255,217,77,0.28)';
      ctx.fillRect(26, y - 16, 152, 22);
    }
    ctx.fillStyle = kart.colors.body;
    ctx.beginPath(); ctx.arc(44, y - 5, 8, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.8)'; ctx.lineWidth = 1.6; ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.font = kart.isPlayer ? 'bold 16px Trebuchet MS, sans-serif' : '15px Trebuchet MS, sans-serif';
    ctx.fillText(`${kart.place}. ${kart.name}`, 60, y);
    if (kart.finished) {
      ctx.fillStyle = '#7ee2a8';
      ctx.font = 'bold 13px Trebuchet MS, sans-serif';
      ctx.fillText('FIN', 148, y);
    }
  });
}

function drawItemSlot(ctx, state) {
  const player = state.karts[0];
  const x = VIEW_W / 2 - 52, y = 16;
  panel(ctx, x, y, 104, 104, 16, 'rgba(10,32,48,0.66)');
  ctx.textAlign = 'center';
  if (player.rouletteT > 0) {
    const cycle = ['boost', 'shell', 'banana', 'shield', 'star'];
    const shown = cycle[Math.floor(state.time * 14) % cycle.length];
    drawItemIcon(ctx, shown, x + 52, y + 46, 54);
    ctx.fillStyle = '#ffe9a8';
    ctx.font = 'bold 15px Trebuchet MS, sans-serif';
    ctx.fillText('···', x + 52, y + 92);
  } else if (player.item) {
    const bob = Math.sin(state.time * 4) * 3;
    drawItemIcon(ctx, player.item, x + 52, y + 44 + bob, 56);
    ctx.fillStyle = ITEMS[player.item].color;
    ctx.font = 'bold 17px Trebuchet MS, sans-serif';
    ctx.fillText(ITEMS[player.item].label, x + 52, y + 94);
  } else {
    ctx.fillStyle = 'rgba(255,255,255,0.4)';
    ctx.font = 'bold 40px Trebuchet MS, sans-serif';
    ctx.fillText('?', x + 52, y + 62);
    ctx.fillStyle = '#9fd8f2';
    ctx.font = '13px Trebuchet MS, sans-serif';
    ctx.fillText('grab a box!', x + 52, y + 92);
  }
}

function drawSpeedometer(ctx, state) {
  const player = state.karts[0];
  const kmh = Math.round(Math.abs(player.fSpeed || 0) * 0.36);
  panel(ctx, VIEW_W - 196, VIEW_H - 92, 178, 76);
  ctx.textAlign = 'center';
  ctx.fillStyle = player.boostT > 0 ? '#ffd94d' : '#ffffff';
  ctx.font = 'bold 42px Trebuchet MS, sans-serif';
  ctx.fillText(String(kmh), VIEW_W - 122, VIEW_H - 42);
  ctx.fillStyle = '#9fd8f2';
  ctx.font = 'bold 15px Trebuchet MS, sans-serif';
  ctx.fillText('km/h', VIEW_W - 58, VIEW_H - 42);
  // Boost bar.
  ctx.fillStyle = 'rgba(255,255,255,0.18)';
  ctx.fillRect(VIEW_W - 178, VIEW_H - 32, 142, 8);
  ctx.fillStyle = '#ff9f1c';
  ctx.fillRect(VIEW_W - 178, VIEW_H - 32, 142 * Math.min(1, player.boostT / 1.5), 8);
}

function drawDriftMeter(ctx, state) {
  const player = state.karts[0];
  if (!player.drifting && player.driftCharge <= 0) return;
  const w = 240, x = VIEW_W / 2 - w / 2, y = VIEW_H - 64;
  panel(ctx, x - 12, y - 30, w + 24, 58, 12, 'rgba(10,32,48,0.6)');
  ctx.textAlign = 'center';
  ctx.fillStyle = player.driftCharge >= 2 ? '#8fd8ff' : player.driftCharge >= 1 ? '#ffb35c' : '#ffffff';
  ctx.font = 'bold 16px Trebuchet MS, sans-serif';
  ctx.fillText(player.driftCharge >= 2 ? 'SUPER DRIFT BOOST!' : player.driftCharge >= 1 ? 'DRIFT BOOST READY!' : 'DRIFTING…', VIEW_W / 2, y - 8);
  ctx.fillStyle = 'rgba(255,255,255,0.18)';
  ctx.fillRect(x, y, w, 12);
  const grad = ctx.createLinearGradient(x, 0, x + w, 0);
  grad.addColorStop(0, '#ffd94d'); grad.addColorStop(0.5, '#ff9f1c'); grad.addColorStop(1, '#4dc3ff');
  ctx.fillStyle = grad;
  ctx.fillRect(x, y, w * Math.min(1, player.driftCharge / 2), 12);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(x + w / 2 - 1.5, y - 3, 3, 18);
}

export function drawMinimap(ctx, state) {
  const w = 252, h = 184, x = 18, y = VIEW_H - h - 16;
  panel(ctx, x, y, w, h, 14, 'rgba(8,42,64,0.78)');
  const sx = (w - 28) / WORLD_W, sy = (h - 28) / WORLD_H;
  const px = (wx) => x + 14 + wx * sx;
  const py = (wy) => y + 14 + wy * sy;
  ctx.strokeStyle = 'rgba(255,255,255,0.9)';
  ctx.lineWidth = 7; ctx.lineJoin = 'round';
  ctx.beginPath();
  SAMPLES.forEach((p, i) => (i === 0 ? ctx.moveTo(px(p.x), py(p.y)) : ctx.lineTo(px(p.x), py(p.y))));
  ctx.closePath(); ctx.stroke();
  ctx.strokeStyle = '#3d556b';
  ctx.lineWidth = 4;
  ctx.stroke();
  // Start tick.
  ctx.fillStyle = '#ffd94d';
  ctx.fillRect(px(SAMPLES[0].x) - 2, py(SAMPLES[0].y) - 7, 4, 14);
  const order = [...state.karts].sort((a, b) => b.place - a.place);
  for (const kart of order) {
    ctx.fillStyle = kart.colors.body;
    ctx.beginPath();
    ctx.arc(px(kart.x), py(kart.y), kart.isPlayer ? 7 : 5.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = kart.isPlayer ? '#ffd94d' : '#ffffff';
    ctx.lineWidth = kart.isPlayer ? 3 : 1.8;
    ctx.stroke();
  }
}

function drawBanner(ctx, state) {
  const t = state.bannerT;
  const scale = t > 2.2 ? 1 + (t - 2.2) * 0.9 : 1;
  const alpha = Math.min(1, t / 0.4);
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(VIEW_W / 2, 196);
  ctx.scale(scale, scale);
  ctx.textAlign = 'center';
  ctx.font = 'bold 54px Trebuchet MS, sans-serif';
  ctx.lineWidth = 10; ctx.strokeStyle = 'rgba(8,32,48,0.85)';
  ctx.strokeText(state.banner, 0, 0);
  ctx.fillStyle = state.bannerColor || '#ffd94d';
  ctx.fillText(state.banner, 0, 0);
  ctx.restore();
}

function drawCountdown(ctx, state) {
  const n = Math.ceil(state.countdownT);
  const frac = state.countdownT - Math.floor(state.countdownT);
  ctx.save();
  ctx.textAlign = 'center';
  // Start lights.
  const lit = 3 - n + 1;
  panel(ctx, VIEW_W / 2 - 92, 150, 184, 64, 32, 'rgba(10,24,36,0.85)');
  for (let i = 0; i < 3; i++) {
    ctx.fillStyle = i < lit ? '#ff4444' : '#4a2b2b';
    ctx.beginPath(); ctx.arc(VIEW_W / 2 - 52 + i * 52, 182, 19, 0, Math.PI * 2); ctx.fill();
    if (i < lit) {
      ctx.fillStyle = 'rgba(255,120,120,0.5)';
      ctx.beginPath(); ctx.arc(VIEW_W / 2 - 52 + i * 52, 182, 27, 0, Math.PI * 2); ctx.fill();
    }
  }
  const scale = 1.3 - frac * 0.3;
  ctx.translate(VIEW_W / 2, 292);
  ctx.scale(scale, scale);
  ctx.font = 'bold 96px Trebuchet MS, sans-serif';
  ctx.lineWidth = 16; ctx.strokeStyle = 'rgba(8,32,48,0.9)';
  ctx.strokeText(String(n), 0, 40);
  ctx.fillStyle = '#ffffff';
  ctx.fillText(String(n), 0, 40);
  ctx.restore();
}

// ------------------------------------------------------------- menu screens
export const MENU_BUTTONS = [
  { id: 'race', label: '▶  START RACE', x: VIEW_W / 2 - 170, y: 452, w: 340, h: 66 },
  { id: 'howto', label: 'HOW TO PLAY', x: VIEW_W / 2 - 170, y: 532, w: 340, h: 54 },
];

export function drawButton(ctx, btn, hover, time) {
  const lift = hover ? -3 : 0;
  ctx.save();
  ctx.translate(0, lift);
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  roundRectPath(ctx, btn.x, btn.y + 6, btn.w, btn.h, 16); ctx.fill();
  const grad = ctx.createLinearGradient(btn.x, btn.y, btn.x, btn.y + btn.h);
  if (btn.id === 'race' || btn.id === 'again') {
    grad.addColorStop(0, '#ffb020'); grad.addColorStop(1, '#f07d12');
  } else {
    grad.addColorStop(0, '#2b8fd4'); grad.addColorStop(1, '#17679f');
  }
  ctx.fillStyle = grad;
  roundRectPath(ctx, btn.x, btn.y, btn.w, btn.h, 16); ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.85)';
  ctx.lineWidth = 3;
  roundRectPath(ctx, btn.x, btn.y, btn.w, btn.h, 16); ctx.stroke();
  ctx.fillStyle = '#ffffff';
  ctx.font = `bold ${btn.h > 60 ? 30 : 24}px Trebuchet MS, sans-serif`;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.shadowColor = 'rgba(0,0,0,0.35)'; ctx.shadowBlur = 3; ctx.shadowOffsetY = 2;
  ctx.fillText(btn.label, btn.x + btn.w / 2, btn.y + btn.h / 2 + 1);
  if (hover) {
    drawStar(ctx, btn.x + 26, btn.y + btn.h / 2, 10 + Math.sin(time * 8) * 2, '#ffffff');
    drawStar(ctx, btn.x + btn.w - 26, btn.y + btn.h / 2, 10 + Math.cos(time * 8) * 2, '#ffffff');
  }
  ctx.restore();
}

export function drawTitle(ctx, state, hoverId) {
  ctx.save();
  const grad = ctx.createLinearGradient(0, 0, 0, VIEW_H);
  grad.addColorStop(0, 'rgba(4,40,66,0.25)');
  grad.addColorStop(0.55, 'rgba(4,40,66,0.05)');
  grad.addColorStop(1, 'rgba(4,40,66,0.45)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);

  ctx.textAlign = 'center';
  const bob = Math.sin(state.time * 2.2) * 5;
  ctx.font = 'bold 92px Trebuchet MS, sans-serif';
  ctx.lineWidth = 18; ctx.strokeStyle = 'rgba(6,44,70,0.92)';
  ctx.strokeText('TURBO ISLAND', VIEW_W / 2, 168 + bob);
  const titleGrad = ctx.createLinearGradient(0, 90, 0, 180);
  titleGrad.addColorStop(0, '#fff3b0'); titleGrad.addColorStop(0.55, '#ffd94d'); titleGrad.addColorStop(1, '#ff9f1c');
  ctx.fillStyle = titleGrad;
  ctx.fillText('TURBO ISLAND', VIEW_W / 2, 168 + bob);
  ctx.font = 'bold 64px Trebuchet MS, sans-serif';
  ctx.lineWidth = 14;
  ctx.strokeText('KART GP', VIEW_W / 2, 240 + bob);
  ctx.fillStyle = '#ffffff';
  ctx.fillText('KART GP', VIEW_W / 2, 240 + bob);

  // Checkered ribbon under the title.
  const cell = 17, cols = 30, rx = VIEW_W / 2 - (cols * cell) / 2, ry = 262 + bob;
  for (let row = 0; row < 2; row++) {
    for (let col = 0; col < cols; col++) {
      ctx.fillStyle = (row + col) % 2 === 0 ? '#14181d' : '#ffffff';
      ctx.fillRect(rx + col * cell, ry + row * cell, cell, cell);
    }
  }
  ctx.fillStyle = '#eaf6ff';
  ctx.font = 'bold 23px Trebuchet MS, sans-serif';
  ctx.shadowColor = 'rgba(0,30,50,0.8)'; ctx.shadowBlur = 6;
  ctx.fillText('8 karts · 3 laps · items, drifts and one sneaky dirt shortcut', VIEW_W / 2, 352);
  ctx.shadowBlur = 0;

  for (const btn of MENU_BUTTONS) drawButton(ctx, btn, hoverId === btn.id, state.time);

  ctx.fillStyle = 'rgba(234,246,255,0.92)';
  ctx.font = '17px Trebuchet MS, sans-serif';
  ctx.fillText('WASD / arrows drive · SHIFT drift · E or click item · P pause', VIEW_W / 2, 640);
  ctx.restore();
}

export function drawHowTo(ctx, state, hoverId) {
  ctx.save();
  ctx.fillStyle = 'rgba(4,32,52,0.78)';
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);
  panel(ctx, VIEW_W / 2 - 400, 92, 800, 500, 22, 'rgba(10,42,66,0.95)');
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffd94d';
  ctx.font = 'bold 42px Trebuchet MS, sans-serif';
  ctx.fillText('HOW TO PLAY', VIEW_W / 2, 158);
  const lines = [
    ['Drive', 'WASD or arrow keys. Mouse clicks menus and fires your item.'],
    ['Drift', 'Hold SHIFT / SPACE and steer through corners. Release for a boost —'],
    ['', 'hold longer for the blue SUPER boost.'],
    ['Items', 'Drive through ? boxes: TURBO, SHELL, BANANA, SHIELD and STAR.'],
    ['', 'Running at the back? The draw favours comeback items.'],
    ['Shortcut', 'A dirt track cuts the lighthouse hairpin. Slower ground,'],
    ['', 'shorter road — if you dare. Grass, sand and water all drag.'],
    ['Win', 'First across the line after 3 laps takes the island crown.'],
  ];
  ctx.textAlign = 'left';
  lines.forEach(([head, body], i) => {
    const y = 216 + i * 40;
    ctx.fillStyle = '#8fd8ff';
    ctx.font = 'bold 21px Trebuchet MS, sans-serif';
    ctx.fillText(head, VIEW_W / 2 - 350, y);
    ctx.fillStyle = '#eaf6ff';
    ctx.font = '20px Trebuchet MS, sans-serif';
    ctx.fillText(body, VIEW_W / 2 - 225, y);
  });
  drawButton(ctx, { id: 'back', label: '◀  BACK', x: VIEW_W / 2 - 130, y: 516, w: 260, h: 54 }, hoverId === 'back', state.time);
  ctx.restore();
}

export const PAUSE_BUTTONS = [
  { id: 'resume', label: '▶  RESUME', x: VIEW_W / 2 - 160, y: 300, w: 320, h: 60 },
  { id: 'restart', label: '↻  RESTART RACE', x: VIEW_W / 2 - 160, y: 376, w: 320, h: 60 },
  { id: 'menu', label: 'TITLE MENU', x: VIEW_W / 2 - 160, y: 452, w: 320, h: 60 },
];

export function drawPause(ctx, state, hoverId) {
  ctx.save();
  ctx.fillStyle = 'rgba(4,32,52,0.62)';
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);
  ctx.textAlign = 'center';
  ctx.font = 'bold 64px Trebuchet MS, sans-serif';
  ctx.lineWidth = 13; ctx.strokeStyle = 'rgba(6,44,70,0.92)';
  ctx.strokeText('PAUSED', VIEW_W / 2, 238);
  ctx.fillStyle = '#ffffff';
  ctx.fillText('PAUSED', VIEW_W / 2, 238);
  for (const btn of PAUSE_BUTTONS) drawButton(ctx, btn, hoverId === btn.id, state.time);
  ctx.fillStyle = '#bfe3f5';
  ctx.font = '17px Trebuchet MS, sans-serif';
  ctx.fillText('P or ESC to resume', VIEW_W / 2, 566);
  ctx.restore();
}

export const RESULT_BUTTONS = [
  { id: 'again', label: '↻  RACE AGAIN', x: VIEW_W / 2 - 330, y: 596, w: 310, h: 62 },
  { id: 'menu', label: 'TITLE MENU', x: VIEW_W / 2 + 20, y: 596, w: 310, h: 62 },
];

export function drawResults(ctx, state, hoverId) {
  ctx.save();
  ctx.fillStyle = 'rgba(4,32,52,0.55)';
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);
  const player = state.karts[0];
  ctx.textAlign = 'center';
  const headline = player.place === 1 ? '🏆 YOU WIN THE ISLAND GP!'
    : player.place <= 3 ? `PODIUM FINISH — ${placeLabel(player.place)}!`
    : `FINISHED ${placeLabel(player.place).toUpperCase()}`;
  ctx.font = 'bold 52px Trebuchet MS, sans-serif';
  ctx.lineWidth = 12; ctx.strokeStyle = 'rgba(6,44,70,0.92)';
  ctx.strokeText(headline, VIEW_W / 2, 104);
  ctx.fillStyle = player.place === 1 ? '#ffd94d' : '#ffffff';
  ctx.fillText(headline, VIEW_W / 2, 104);
  ctx.fillStyle = '#eaf6ff';
  ctx.font = 'bold 21px Trebuchet MS, sans-serif';
  ctx.fillText(`Your time ${formatTime(player.finishTime)} · best lap ${formatTime(state.bestLap)}`, VIEW_W / 2, 140);

  panel(ctx, VIEW_W / 2 - 340, 164, 680, 8 * 46 + 26, 20, 'rgba(10,42,66,0.92)');
  const order = [...state.karts].sort((a, b) => a.place - b.place);
  const medals = ['#ffd94d', '#e8eef4', '#ffb35c'];
  order.forEach((kart, i) => {
    const y = 164 + 22 + i * 46;
    if (kart.isPlayer) {
      ctx.fillStyle = 'rgba(255,217,77,0.25)';
      roundRectPath(ctx, VIEW_W / 2 - 322, y - 4, 644, 42, 10); ctx.fill();
    }
    ctx.textAlign = 'center';
    ctx.fillStyle = medals[i] || '#9fd8f2';
    ctx.font = 'bold 27px Trebuchet MS, sans-serif';
    ctx.fillText(String(kart.place), VIEW_W / 2 - 282, y + 27);
    ctx.fillStyle = kart.colors.body;
    ctx.beginPath(); ctx.arc(VIEW_W / 2 - 228, y + 18, 14, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 2.4; ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 14px Trebuchet MS, sans-serif';
    ctx.fillText(String(kart.index + 1), VIEW_W / 2 - 228, y + 23);
    ctx.textAlign = 'left';
    ctx.font = kart.isPlayer ? 'bold 25px Trebuchet MS, sans-serif' : '23px Trebuchet MS, sans-serif';
    ctx.fillText(kart.name, VIEW_W / 2 - 198, y + 27);
    ctx.textAlign = 'right';
    ctx.fillStyle = '#ffe9a8';
    ctx.font = 'bold 22px Trebuchet MS, sans-serif';
    ctx.fillText(kart.finished ? formatTime(kart.finishTime) : '— racing —', VIEW_W / 2 + 300, y + 27);
    if (i === 0) drawStar(ctx, VIEW_W / 2 - 330 + 26, y + 18, 13, '#ffd94d');
  });

  for (const btn of RESULT_BUTTONS) drawButton(ctx, btn, hoverId === btn.id, state.time);
  ctx.restore();
}

function roundRectPath(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export function buttonAt(buttons, x, y) {
  for (const btn of buttons) {
    if (x >= btn.x && x <= btn.x + btn.w && y >= btn.y && y <= btn.y + btn.h) return btn.id;
  }
  return null;
}
