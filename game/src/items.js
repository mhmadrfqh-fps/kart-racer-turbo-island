// items.js — item boxes, the roulette, and everything racers throw at each other.
// Comeback design: the further back you run, the stronger your draw, so a
// race is never settled until the flag — but first place still gets defence.

import { pointAt, TRACK_LENGTH } from './track.js';
import { spinKart, drawStar } from './karts.js';

export const ITEMS = {
  boost:  { label: 'TURBO',  icon: '»', color: '#ff9f1c' },
  shell:  { label: 'SHELL',  icon: '●', color: '#22b573' },
  banana: { label: 'BANANA', icon: '◐', color: '#ffd94d' },
  shield: { label: 'SHIELD', icon: '◯', color: '#4dc3ff' },
  star:   { label: 'STAR',   icon: '★', color: '#ffe27a' },
};

// Weighted draw by race position: leaders defend, trailers gamble big.
const DRAW_TABLE = [
  // boost shell banana shield star   (1st .. 8th)
  [0.10, 0.22, 0.42, 0.26, 0.00],
  [0.18, 0.30, 0.30, 0.22, 0.00],
  [0.26, 0.32, 0.20, 0.16, 0.06],
  [0.32, 0.30, 0.14, 0.12, 0.12],
  [0.36, 0.26, 0.10, 0.10, 0.18],
  [0.38, 0.22, 0.08, 0.08, 0.24],
  [0.40, 0.18, 0.06, 0.06, 0.30],
  [0.42, 0.16, 0.04, 0.04, 0.34],
];
const DRAW_ORDER = ['boost', 'shell', 'banana', 'shield', 'star'];

export function drawItem(place) {
  const row = DRAW_TABLE[Math.max(0, Math.min(7, place - 1))];
  let roll = Math.random();
  for (let i = 0; i < row.length; i++) {
    roll -= row[i];
    if (roll <= 0) return DRAW_ORDER[i];
  }
  return 'boost';
}

// Four rows of floating item boxes across the road, plus two boost pads.
export function makeItemBoxes() {
  const boxes = [];
  for (const frac of [0.13, 0.37, 0.60, 0.85]) {
    for (const lateral of [-58, -20, 20, 58]) {
      const p = pointAt(frac * TRACK_LENGTH, lateral);
      boxes.push({ x: p.x, y: p.y, active: true, respawnT: 0, phase: Math.random() * 6 });
    }
  }
  return boxes;
}

export function makeBoostPads() {
  const pads = [];
  for (const frac of [0.30, 0.72]) {
    for (const lateral of [-38, 38]) {
      const p = pointAt(frac * TRACK_LENGTH, lateral);
      pads.push({ x: p.x, y: p.y, angle: p.angle });
    }
  }
  return pads;
}

export function makeProjectiles() { return []; }   // shells in flight
export function makeBananas() { return []; }       // peels waiting on the road

// Fire / drop / trigger whatever the kart is holding. Returns an event name.
export function useItem(kart, world) {
  if (!kart.item || kart.spinT > 0) return null;
  const item = kart.item;
  kart.item = null;
  const fx = Math.cos(kart.angle), fy = Math.sin(kart.angle);
  if (item === 'boost') {
    kart.boostT = Math.max(kart.boostT, 1.5);
    kart.boostPower = Math.max(kart.boostPower, 1.36);
    return 'boost';
  }
  if (item === 'shield') {
    kart.shieldT = 9;
    return 'shield';
  }
  if (item === 'star') {
    kart.starT = 6.5;
    kart.boostT = Math.max(kart.boostT, 6.5);
    kart.boostPower = Math.max(kart.boostPower, 1.18);
    return 'star';
  }
  if (item === 'shell') {
    world.shells.push({
      x: kart.x + fx * 42, y: kart.y + fy * 42,
      vx: fx * 640 + kart.vx * 0.35, vy: fy * 640 + kart.vy * 0.35,
      owner: kart, life: 6, armT: 0.35,
    });
    return 'shell';
  }
  if (item === 'banana') {
    world.bananas.push({
      x: kart.x - fx * 44, y: kart.y - fy * 44,
      owner: kart, life: 45, armT: 0.8,
    });
    return 'banana';
  }
  return null;
}

// Advance boxes, shells and bananas; resolve hits. Events go to the caller
// for sound and particles: [{type:'pickup'|'hit'|'blocked'|'pad', kart, x, y}]
export function stepItems(world, karts, dt) {
  const events = [];

  for (const box of world.boxes) {
    if (!box.active) {
      box.respawnT -= dt;
      if (box.respawnT <= 0) box.active = true;
      continue;
    }
    for (const kart of karts) {
      if (kart.item || kart.rouletteT > 0 || kart.finished) continue;
      if (Math.hypot(kart.x - box.x, kart.y - box.y) < 40) {
        box.active = false;
        box.respawnT = 6;
        kart.rouletteT = 0.75;
        events.push({ type: 'pickup', kart, x: box.x, y: box.y });
        break;
      }
    }
  }

  for (const kart of karts) {
    if (kart.rouletteT > 0) {
      kart.rouletteT -= dt;
      if (kart.rouletteT <= 0 && !kart.item) {
        kart.item = drawItem(kart.place);
        events.push({ type: 'rouletteDone', kart, x: kart.x, y: kart.y });
      }
    }
    for (const pad of world.pads) {
      const dx = kart.x - pad.x, dy = kart.y - pad.y;
      const along = dx * Math.cos(pad.angle) + dy * Math.sin(pad.angle);
      const across = -dx * Math.sin(pad.angle) + dy * Math.cos(pad.angle);
      if (Math.abs(along) < 34 && Math.abs(across) < 30 && kart.boostT < 0.55) {
        kart.boostT = 0.85;
        kart.boostPower = Math.max(kart.boostPower, 1.3);
        events.push({ type: 'pad', kart, x: pad.x, y: pad.y });
      }
    }
  }

  // Shells home gently toward the nearest rival ahead of their owner.
  for (const shell of world.shells) {
    shell.life -= dt;
    shell.armT -= dt;
    let target = null, bestDist = 620;
    for (const kart of karts) {
      if (kart === shell.owner || kart.finished) continue;
      const d = Math.hypot(kart.x - shell.x, kart.y - shell.y);
      if (d < bestDist && kart.progress > shell.owner.progress - 60) {
        bestDist = d; target = kart;
      }
    }
    if (target) {
      const want = Math.atan2(target.y - shell.y, target.x - shell.x);
      const have = Math.atan2(shell.vy, shell.vx);
      let turn = want - have;
      while (turn > Math.PI) turn -= Math.PI * 2;
      while (turn < -Math.PI) turn += Math.PI * 2;
      const speed = Math.hypot(shell.vx, shell.vy);
      const next = have + Math.max(-2.4 * dt, Math.min(2.4 * dt, turn));
      shell.vx = Math.cos(next) * speed;
      shell.vy = Math.sin(next) * speed;
    }
    shell.x += shell.vx * dt;
    shell.y += shell.vy * dt;
    for (const kart of karts) {
      if (kart.finished) continue;
      if (kart === shell.owner && shell.armT > 0) continue;
      if (Math.hypot(kart.x - shell.x, kart.y - shell.y) < 34) {
        shell.life = 0;
        events.push(resolveHit(kart, shell.owner, shell.x, shell.y));
        break;
      }
    }
  }
  world.shells = world.shells.filter((s) => s.life > 0);

  for (const banana of world.bananas) {
    banana.life -= dt;
    banana.armT -= dt;
    for (const kart of karts) {
      if (kart.finished) continue;
      if (kart === banana.owner && banana.armT > 0) continue;
      if (Math.hypot(kart.x - banana.x, kart.y - banana.y) < 30) {
        banana.life = 0;
        events.push(resolveHit(kart, banana.owner, banana.x, banana.y));
        break;
      }
    }
  }
  world.bananas = world.bananas.filter((b) => b.life > 0);
  return events;
}

function resolveHit(kart, owner, x, y) {
  if (kart.starT > 0) return { type: 'blocked', kart, x, y };
  if (kart.shieldT > 0) {
    kart.shieldT = 0;
    return { type: 'blocked', kart, x, y };
  }
  const spun = spinKart(kart, owner);
  return { type: spun ? 'hit' : 'blocked', kart, x, y };
}

// ------------------------------------------------------------------- art
export function drawItemBox(ctx, box, time) {
  if (!box.active) return;
  const bob = Math.sin(time * 3.2 + box.phase) * 4;
  ctx.save();
  ctx.translate(box.x, box.y + bob);
  ctx.fillStyle = 'rgba(20,50,40,0.3)';
  ctx.beginPath(); ctx.ellipse(3, 20 - bob, 20, 7, 0, 0, Math.PI * 2); ctx.fill();
  const glow = ctx.createRadialGradient(0, 0, 4, 0, 0, 40);
  glow.addColorStop(0, 'rgba(140,230,255,0.55)');
  glow.addColorStop(1, 'rgba(140,230,255,0)');
  ctx.fillStyle = glow;
  ctx.beginPath(); ctx.arc(0, 0, 40, 0, Math.PI * 2); ctx.fill();
  ctx.rotate(Math.sin(time * 2 + box.phase) * 0.14);
  const grad = ctx.createLinearGradient(-19, -19, 19, 19);
  grad.addColorStop(0, '#8fe8ff'); grad.addColorStop(0.5, '#35b6e8'); grad.addColorStop(1, '#1c7fd4');
  ctx.fillStyle = grad;
  roundRectPath(ctx, -19, -19, 38, 38, 9); ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.95)';
  ctx.lineWidth = 3;
  roundRectPath(ctx, -19, -19, 38, 38, 9); ctx.stroke();
  ctx.fillStyle = 'rgba(255,255,255,0.35)';
  roundRectPath(ctx, -19, -19, 38, 15, 8); ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 27px Trebuchet MS, sans-serif';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.shadowColor = 'rgba(0,60,110,0.6)'; ctx.shadowBlur = 4; ctx.shadowOffsetY = 2;
  ctx.fillText('?', 0, 1);
  ctx.restore();
}

export function drawBoostPad(ctx, pad, time) {
  ctx.save();
  ctx.translate(pad.x, pad.y);
  ctx.rotate(pad.angle);
  ctx.fillStyle = '#123a5e';
  roundRectPath(ctx, -32, -28, 64, 56, 8); ctx.fill();
  const pulse = 0.65 + Math.sin(time * 7) * 0.35;
  for (let i = 0; i < 3; i++) {
    ctx.fillStyle = `rgba(80,220,255,${pulse - i * 0.18})`;
    ctx.beginPath();
    const x = -20 + i * 17;
    ctx.moveTo(x, -17); ctx.lineTo(x + 13, 0); ctx.lineTo(x, 17); ctx.lineTo(x + 6, 0);
    ctx.closePath(); ctx.fill();
  }
  ctx.strokeStyle = 'rgba(160,235,255,0.8)';
  ctx.lineWidth = 2.5;
  roundRectPath(ctx, -32, -28, 64, 56, 8); ctx.stroke();
  ctx.restore();
}

export function drawShell(ctx, shell, time) {
  ctx.save();
  ctx.translate(shell.x, shell.y);
  ctx.fillStyle = 'rgba(20,50,40,0.3)';
  ctx.beginPath(); ctx.ellipse(3, 7, 17, 7, 0, 0, Math.PI * 2); ctx.fill();
  ctx.rotate(time * 14);
  ctx.fillStyle = '#22b573';
  ctx.beginPath(); ctx.arc(0, 0, 16, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#178a55';
  ctx.beginPath(); ctx.arc(0, 0, 11, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = '#eaffea'; ctx.lineWidth = 3;
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * 4, Math.sin(a) * 4);
    ctx.lineTo(Math.cos(a) * 14, Math.sin(a) * 14);
    ctx.stroke();
  }
  ctx.fillStyle = '#ffffff';
  ctx.beginPath(); ctx.arc(0, 0, 4.6, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}

export function drawBanana(ctx, banana, time) {
  ctx.save();
  ctx.translate(banana.x, banana.y);
  ctx.fillStyle = 'rgba(20,50,40,0.28)';
  ctx.beginPath(); ctx.ellipse(3, 6, 16, 6, 0, 0, Math.PI * 2); ctx.fill();
  ctx.rotate(Math.sin(banana.x * 0.7) * 0.8 + Math.sin(time * 2) * 0.05);
  for (const a of [-0.85, 0, 0.85]) {
    ctx.save(); ctx.rotate(a);
    ctx.fillStyle = '#ffd94d';
    ctx.beginPath();
    ctx.moveTo(0, 2);
    ctx.quadraticCurveTo(13, -4, 19, -16);
    ctx.quadraticCurveTo(9, -9, 2, -8);
    ctx.quadraticCurveTo(-2, -3, 0, 2);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = '#d9a91e'; ctx.lineWidth = 1.6; ctx.stroke();
    ctx.restore();
  }
  ctx.fillStyle = '#8a6d1f';
  ctx.fillRect(-2.5, -4, 5, 7);
  ctx.restore();
}

export function drawItemIcon(ctx, item, x, y, size) {
  const meta = ITEMS[item];
  if (!meta) return;
  ctx.save();
  ctx.translate(x, y);
  if (item === 'star') {
    drawStar(ctx, 0, 0, size * 0.62, '#ffd94d');
    ctx.strokeStyle = '#d9a91e'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(0, 0, size * 0.62, 0, Math.PI * 2); ctx.stroke();
  } else if (item === 'shell') {
    ctx.fillStyle = '#22b573';
    ctx.beginPath(); ctx.arc(0, 0, size * 0.5, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#eaffea';
    ctx.beginPath(); ctx.arc(0, 0, size * 0.22, 0, Math.PI * 2); ctx.fill();
  } else if (item === 'banana') {
    drawBanana(ctx, { x: 0, y: 4 }, 0);
  } else if (item === 'shield') {
    ctx.strokeStyle = '#4dc3ff'; ctx.lineWidth = 4;
    ctx.fillStyle = 'rgba(77,195,255,0.2)';
    ctx.beginPath(); ctx.arc(0, 0, size * 0.5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,0.85)'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(0, 0, size * 0.36, -2.4, -1.2); ctx.stroke();
  } else {
    ctx.fillStyle = '#ff9f1c';
    for (let i = 0; i < 2; i++) {
      const ox = -size * 0.28 + i * size * 0.34;
      ctx.beginPath();
      ctx.moveTo(ox, -size * 0.42);
      ctx.lineTo(ox + size * 0.4, 0);
      ctx.lineTo(ox, size * 0.42);
      ctx.lineTo(ox + size * 0.14, 0);
      ctx.closePath(); ctx.fill();
    }
  }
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
