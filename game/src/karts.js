// karts.js — the eight racers: roster, arcade physics, drift, and kart art.
// Physics is velocity-based with lateral grip, so drifting is a real slide
// you hold with the steering and cash in for a boost when you let go.

import { pointAt, nearestSample, surfaceAt, TRACK_LENGTH } from './track.js';

export const ROSTER = [
  { name: 'YOU',    body: '#e63b3b', trim: '#ffffff', helmet: '#ffd94d', skill: 1.0 },
  { name: 'Bimo',   body: '#2470e0', trim: '#bfe3ff', helmet: '#ffffff', skill: 0.985 },
  { name: 'Sari',   body: '#ff7eb6', trim: '#ffffff', helmet: '#7b2d8b', skill: 0.995 },
  { name: 'Raka',   body: '#22b573', trim: '#eaffea', helmet: '#123c2a', skill: 0.975 },
  { name: 'Tania',  body: '#ffb020', trim: '#5b3a00', helmet: '#e63b3b', skill: 0.99 },
  { name: 'Dodi',   body: '#8b46e8', trim: '#ffe9ff', helmet: '#ffd94d', skill: 0.965 },
  { name: 'Lala',   body: '#17b8c4', trim: '#ffffff', helmet: '#ff7eb6', skill: 0.98 },
  { name: 'Guntur', body: '#3a3f47', trim: '#ffd94d', helmet: '#e63b3b', skill: 1.0 },
];

export const KART_RADIUS = 23;
const SURFACE_SPEED = { road: 1, dirt: 0.82, grass: 0.52, sand: 0.46, water: 0.34 };
const SURFACE_GRIP = { road: 9.5, dirt: 6.5, grass: 5.0, sand: 4.2, water: 3.4 };

export function makeKart(index, isPlayer) {
  const row = Math.floor(index / 2), col = index % 2;
  const slot = pointAt(-70 - row * 86, col === 0 ? -44 : 44);
  return {
    index, isPlayer,
    name: ROSTER[index].name,
    colors: ROSTER[index],
    skill: ROSTER[index].skill,
    x: slot.x, y: slot.y, angle: slot.angle,
    vx: 0, vy: 0,
    steerVisual: 0,
    surface: 'road',
    s: ((-70 - row * 86) % TRACK_LENGTH + TRACK_LENGTH) % TRACK_LENGTH,
    progress: -70 - row * 86,          // unwrapped arc length, lap included
    lap: 1, place: index + 1,
    item: null, rouletteT: 0,
    shieldT: 0, starT: 0, spinT: 0, spinDir: 1,
    boostT: 0, boostPower: 0,
    drifting: false, driftDir: 0, driftCharge: 0, driftTime: 0,
    finished: false, finishTime: 0,
    offTrackT: 0,
    ai: { thinkT: Math.random() * 0.3, itemT: 2 + Math.random() * 4, lane: (col === 0 ? -0.4 : 0.4), wobble: Math.random() * 10 },
    skid: [],
  };
}

export function resetKartToGrid(kart) {
  const fresh = makeKart(kart.index, kart.isPlayer);
  Object.assign(kart, fresh);
}

export function kartSpeed(kart) {
  return Math.hypot(kart.vx, kart.vy);
}

// One physics step. input = { throttle: -1..1, steer: -1..1, drift: bool }
// Returns events the caller may turn into sound/particles: { driftBoost: tier }
export function stepKart(kart, input, dt, raceLive) {
  const events = {};
  const near = nearestSample(kart.x, kart.y, kart.s);
  kart.surface = surfaceAt(kart.x, kart.y, near.dist);

  // Unwrapped progress along the loop (shortcut jumps count, within reason).
  let delta = near.sample.s - kart.s;
  if (delta > TRACK_LENGTH / 2) delta -= TRACK_LENGTH;
  if (delta < -TRACK_LENGTH / 2) delta += TRACK_LENGTH;
  delta = Math.max(-90, Math.min(540, delta));
  kart.progress += delta;
  kart.s = near.sample.s;
  kart.lateral = near.lateral;
  kart.lap = Math.max(1, Math.floor(kart.progress / TRACK_LENGTH) + 1);

  const fx = Math.cos(kart.angle), fy = Math.sin(kart.angle);
  let fSpeed = kart.vx * fx + kart.vy * fy;
  let lSpeed = -kart.vx * fy + kart.vy * fx;

  const spinning = kart.spinT > 0;
  if (spinning) {
    kart.spinT -= dt;
    kart.angle += kart.spinDir * 11 * dt * Math.min(1, kart.spinT + 0.25);
    fSpeed *= Math.exp(-2.6 * dt);
    lSpeed *= Math.exp(-2.6 * dt);
  }

  // Drift: hold drift + steer at speed to slide; charge builds in tiers.
  const wantDrift = raceLive && input.drift && Math.abs(input.steer) > 0.25 && fSpeed > 190 && !spinning;
  if (wantDrift && !kart.drifting) {
    kart.drifting = true;
    kart.driftDir = Math.sign(input.steer);
    kart.driftTime = 0;
    kart.driftCharge = 0;
    kart.angle += kart.driftDir * 0.16;   // the hop-in flick
  }
  if (kart.drifting) {
    if (!input.drift || fSpeed < 130 || spinning) {
      if (kart.driftCharge >= 1 && !spinning) {
        const tier = kart.driftCharge >= 2 ? 2 : 1;
        kart.boostT = Math.max(kart.boostT, tier === 2 ? 1.15 : 0.65);
        kart.boostPower = Math.max(kart.boostPower, tier === 2 ? 1.34 : 1.2);
        events.driftBoost = tier;
      }
      kart.drifting = false;
      kart.driftCharge = 0;
      kart.driftTime = 0;
    } else {
      kart.driftTime += dt;
      const steerInto = input.steer * kart.driftDir;   // +1 deepens, -1 shallows
      kart.driftCharge += dt * (0.75 + Math.max(0, steerInto) * 0.85);
    }
  }

  // Steering: sharper while drifting, gentle at a crawl, stable flat-out.
  if (raceLive && !spinning) {
    const speedFactor = Math.min(1, Math.abs(fSpeed) / 170) * (1 - Math.min(0.32, Math.abs(fSpeed) / 2600));
    let turn = input.steer * 2.55 * speedFactor;
    if (kart.drifting) turn = kart.driftDir * (1.55 + Math.max(0, input.steer * kart.driftDir) * 1.15) * speedFactor;
    kart.angle += turn * dt * (fSpeed < 0 ? -1 : 1);
  }
  kart.steerVisual += ((input.steer || 0) - kart.steerVisual) * Math.min(1, dt * 10);

  const nfx = Math.cos(kart.angle), nfy = Math.sin(kart.angle);
  // Re-decompose velocity in the (possibly turned) kart frame.
  fSpeed = kart.vx * nfx + kart.vy * nfy;
  lSpeed = -kart.vx * nfy + kart.vy * nfx;

  // Engine, boost, star power, surface drag.
  let topSpeed = 432 * kart.skill * SURFACE_SPEED[kart.surface];
  if (kart.boostT > 0) { topSpeed *= kart.boostPower || 1.22; kart.boostT -= dt; }
  if (kart.starT > 0) { topSpeed *= 1.17; kart.starT -= dt; }
  if (kart.shieldT > 0) kart.shieldT -= dt;
  if (raceLive && !spinning) {
    if (input.throttle > 0) {
      const pull = fSpeed < topSpeed ? 335 * (1 - Math.max(0, fSpeed) / (topSpeed * 1.55)) : 60;
      fSpeed += pull * input.throttle * dt;
    } else if (input.throttle < 0) {
      fSpeed += (fSpeed > 12 ? -520 : -190) * dt;   // brake, then reverse
      fSpeed = Math.max(fSpeed, -128);
    }
  }
  const drag = kart.surface === 'road' ? 0.32 : 0.85;
  fSpeed *= Math.exp(-drag * dt * (Math.abs(fSpeed) > topSpeed ? 2.1 : 1));
  if (kart.drifting) fSpeed *= Math.exp(-0.16 * dt);

  // Lateral grip kills sideways slide — much less of it while drifting.
  const grip = kart.drifting ? 2.1 : SURFACE_GRIP[kart.surface];
  lSpeed *= Math.exp(-grip * dt);

  kart.vx = nfx * fSpeed - nfy * lSpeed;
  kart.vy = nfy * fSpeed + nfx * lSpeed;
  kart.x += kart.vx * dt;
  kart.y += kart.vy * dt;
  kart.fSpeed = fSpeed;
  kart.lSpeed = lSpeed;

  // Keep everyone on the island; the lagoon pushes you back to the beach.
  kart.x = Math.max(60, Math.min(2740, kart.x));
  kart.y = Math.max(60, Math.min(1940, kart.y));
  return events;
}

// Kart-vs-kart: soft circle push-apart; a star-powered kart barges through.
export function collideKarts(karts) {
  for (let i = 0; i < karts.length; i++) {
    for (let j = i + 1; j < karts.length; j++) {
      const a = karts[i], b = karts[j];
      const dx = b.x - a.x, dy = b.y - a.y;
      const dist = Math.hypot(dx, dy);
      const min = KART_RADIUS * 2 - 4;
      if (dist === 0 || dist >= min) continue;
      const nx = dx / dist, ny = dy / dist;
      const push = (min - dist) / 2;
      a.x -= nx * push; a.y -= ny * push;
      b.x += nx * push; b.y += ny * push;
      const rel = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
      if (rel < 0) {
        const bounce = -rel * 0.42;
        a.vx -= nx * bounce; a.vy -= ny * bounce;
        b.vx += nx * bounce; b.vy += ny * bounce;
      }
      if (a.starT > 0 && b.starT <= 0 && b.shieldT <= 0) spinKart(b, a);
      if (b.starT > 0 && a.starT <= 0 && a.shieldT <= 0) spinKart(a, b);
    }
  }
}

// Exactly one spin per hit: brief, readable, then control returns.
export function spinKart(kart, from) {
  if (kart.spinT > 0 || kart.finished) return false;
  kart.spinT = 1.05;
  kart.spinDir = from && from.x < kart.x ? 1 : -1;
  kart.drifting = false;
  kart.driftCharge = 0;
  kart.boostT = 0;
  return true;
}

// ------------------------------------------------------------------- art
function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function drawWheel(ctx, x, y, steer) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(steer * 0.45);
  ctx.fillStyle = '#191d22';
  roundRect(ctx, -9, -6.5, 18, 13, 5); ctx.fill();
  ctx.fillStyle = '#39414b';
  roundRect(ctx, -9, -6.5, 18, 5, 3); ctx.fill();
  ctx.fillStyle = '#cfd8e0';
  ctx.beginPath(); ctx.arc(0, 0, 3.6, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}

// Top-down kart, nose pointing +x in local space. Distinct body colour,
// white number roundel, driver helmet, rear wing, exhausts for boost flames.
export function drawKart(ctx, kart, time) {
  const c = kart.colors;
  ctx.save();
  ctx.translate(kart.x, kart.y);

  // Soft shadow, offset like the island sun.
  ctx.fillStyle = 'rgba(15,35,25,0.32)';
  ctx.beginPath(); ctx.ellipse(7, 10, 34, 22, kart.angle, 0, Math.PI * 2); ctx.fill();

  ctx.rotate(kart.angle);
  const squash = kart.drifting ? 1 + Math.sin(time * 26) * 0.02 : 1;
  ctx.scale(1, squash);

  drawWheel(ctx, 19, -21, kart.steerVisual);
  drawWheel(ctx, 19, 21, kart.steerVisual);
  drawWheel(ctx, -19, -22, 0);
  drawWheel(ctx, -19, 22, 0);

  // Rear wing.
  ctx.fillStyle = shade(c.body, -38);
  roundRect(ctx, -34, -24, 10, 48, 4); ctx.fill();
  ctx.fillStyle = c.trim;
  ctx.fillRect(-34, -24, 4, 48);

  // Body shell with a lighter top deck.
  ctx.fillStyle = c.body;
  ctx.beginPath();
  ctx.moveTo(34, 0);
  ctx.quadraticCurveTo(33, -15, 16, -18);
  ctx.lineTo(-16, -20);
  ctx.quadraticCurveTo(-30, -19, -30, -8);
  ctx.lineTo(-30, 8);
  ctx.quadraticCurveTo(-30, 19, -16, 20);
  ctx.lineTo(16, 18);
  ctx.quadraticCurveTo(33, 15, 34, 0);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = shade(c.body, 34);
  ctx.beginPath();
  ctx.moveTo(30, 0);
  ctx.quadraticCurveTo(28, -11, 14, -13);
  ctx.lineTo(-12, -14);
  ctx.quadraticCurveTo(-24, -13, -24, -5);
  ctx.lineTo(-24, 5);
  ctx.quadraticCurveTo(-24, 13, -12, 14);
  ctx.lineTo(14, 13);
  ctx.quadraticCurveTo(28, 11, 30, 0);
  ctx.closePath(); ctx.fill();

  // Racing stripe down the nose.
  ctx.fillStyle = c.trim;
  ctx.beginPath();
  ctx.moveTo(33, -4.5); ctx.lineTo(6, -4.5); ctx.lineTo(6, 4.5); ctx.lineTo(33, 4.5);
  ctx.quadraticCurveTo(35, 0, 33, -4.5);
  ctx.closePath(); ctx.fill();

  // Side pods.
  ctx.fillStyle = shade(c.body, -22);
  roundRect(ctx, -14, -23, 24, 7, 3); ctx.fill();
  roundRect(ctx, -14, 16, 24, 7, 3); ctx.fill();

  // Cockpit, seat and driver.
  ctx.fillStyle = '#20262e';
  ctx.beginPath(); ctx.ellipse(-6, 0, 15, 12.5, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = shade(c.body, -55);
  ctx.beginPath(); ctx.ellipse(-13, 0, 8, 10, 0, 0, Math.PI * 2); ctx.fill();
  // Arms to the wheel.
  ctx.strokeStyle = shade(c.body, -30);
  ctx.lineWidth = 5.5; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(-4, -8); ctx.lineTo(7, -6); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(-4, 8); ctx.lineTo(7, 6); ctx.stroke();
  // Steering wheel.
  ctx.strokeStyle = '#14181d'; ctx.lineWidth = 3.4;
  ctx.beginPath(); ctx.arc(9, 0, 6.5, 0, Math.PI * 2); ctx.stroke();
  // Helmet with visor stripe.
  ctx.fillStyle = c.helmet;
  ctx.beginPath(); ctx.arc(-5, 0, 9.5, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.55)';
  ctx.beginPath(); ctx.arc(-8, -3.5, 3.6, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#1b2733';
  ctx.beginPath(); ctx.ellipse(1.5, 0, 4.6, 7.4, 0, -1.15, 1.15); ctx.fill();
  ctx.fillStyle = c.body;
  ctx.fillRect(-13.5, -2.2, 9, 4.4);

  // Number roundel on the nose.
  ctx.fillStyle = '#ffffff';
  ctx.beginPath(); ctx.arc(21, 0, 7.6, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#1b2733';
  ctx.font = 'bold 11px Trebuchet MS, sans-serif';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(String(kart.index + 1), 21, 0.5);

  // Exhausts.
  ctx.fillStyle = '#59636e';
  ctx.fillRect(-36, -11, 6, 5);
  ctx.fillRect(-36, 6, 6, 5);

  ctx.restore();

  // Boost flames lick out of the exhausts while boosting.
  if (kart.boostT > 0 || kart.starT > 0) {
    ctx.save();
    ctx.translate(kart.x, kart.y);
    ctx.rotate(kart.angle);
    const flick = 0.8 + Math.random() * 0.55;
    const len = (kart.starT > 0 ? 40 : 34) * flick;
    for (const off of [-8.5, 8.5]) {
      const grad = ctx.createLinearGradient(-34, off, -34 - len, off);
      grad.addColorStop(0, 'rgba(255,255,220,0.95)');
      grad.addColorStop(0.35, kart.driftCharge >= 2 ? 'rgba(120,200,255,0.9)' : 'rgba(255,170,40,0.9)');
      grad.addColorStop(1, 'rgba(255,80,30,0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(-34, off - 4.5);
      ctx.lineTo(-34 - len, off);
      ctx.lineTo(-34, off + 4.5);
      ctx.closePath(); ctx.fill();
    }
    ctx.restore();
  }

  // Shield bubble / star sparkle ring.
  if (kart.shieldT > 0) {
    ctx.save();
    ctx.translate(kart.x, kart.y);
    const pulse = 40 + Math.sin(time * 6) * 2.5;
    ctx.strokeStyle = 'rgba(110,220,255,0.9)';
    ctx.lineWidth = 3;
    ctx.fillStyle = 'rgba(110,220,255,0.13)';
    ctx.beginPath(); ctx.arc(0, 0, pulse, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,0.75)';
    ctx.beginPath(); ctx.arc(0, 0, pulse - 5, time * 2.4, time * 2.4 + 1.5); ctx.stroke();
    ctx.restore();
  }
  if (kart.starT > 0) {
    ctx.save();
    ctx.translate(kart.x, kart.y);
    for (let i = 0; i < 6; i++) {
      const a = time * 7 + (i / 6) * Math.PI * 2;
      drawStar(ctx, Math.cos(a) * 38, Math.sin(a) * 38, 7, '#ffd94d');
    }
    ctx.restore();
  }
  if (kart.spinT > 0) {
    ctx.save();
    ctx.translate(kart.x, kart.y - 40);
    for (let i = 0; i < 3; i++) {
      const a = time * 9 + (i / 3) * Math.PI * 2;
      drawStar(ctx, Math.cos(a) * 17, Math.sin(a) * 6, 6, '#ffe27a');
    }
    ctx.restore();
  }
}

export function drawStar(ctx, x, y, r, color) {
  ctx.save();
  ctx.translate(x, y);
  ctx.fillStyle = color;
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const rad = i % 2 === 0 ? r : r * 0.45;
    const a = (i / 10) * Math.PI * 2 - Math.PI / 2;
    if (i === 0) ctx.moveTo(Math.cos(a) * rad, Math.sin(a) * rad);
    else ctx.lineTo(Math.cos(a) * rad, Math.sin(a) * rad);
  }
  ctx.closePath(); ctx.fill();
  ctx.restore();
}

// Lighten/darken a #rrggbb colour by an amount.
export function shade(hex, amt) {
  const n = parseInt(hex.slice(1), 16);
  const clamp = (v) => Math.max(0, Math.min(255, v));
  const r = clamp((n >> 16) + amt), g = clamp(((n >> 8) & 0xff) + amt), b = clamp((n & 0xff) + amt);
  return `rgb(${r},${g},${b})`;
}
