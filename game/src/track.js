// track.js — the island circuit: spline centerline, surfaces, scenery, prerender.
// Turbo Island is one hand-laid loop around a lagoon, with a dirt shortcut
// that cuts the lighthouse hairpin for drivers brave enough to leave the asphalt.

export const WORLD_W = 2800;
export const WORLD_H = 2000;
export const ROAD_HALF = 96;          // half the asphalt width, world px
export const TOTAL_LAPS = 3;

// Control points of the racing loop, clockwise from the start straight.
const CONTROL = [
  [560, 1460], [920, 1610], [1420, 1590], [1860, 1480], [2210, 1300],
  [2390, 1040], [2310, 750], [2060, 555], [1760, 655], [1510, 475],
  [1160, 415], [855, 520], [625, 765], [705, 1060], [520, 1285],
];

// The dirt shortcut: leaves the road before the hairpin, rejoins after it.
const SHORTCUT_HINTS = [[2075, 575], [1900, 470], [1700, 440], [1525, 490]];

function catmullRom(p0, p1, p2, p3, t) {
  const t2 = t * t, t3 = t2 * t;
  return [
    0.5 * ((2 * p1[0]) + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3),
    0.5 * ((2 * p1[1]) + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3),
  ];
}

// Build the sampled centerline: position, tangent, normal, arc length, curvature.
export function buildCenterline() {
  const raw = [];
  const n = CONTROL.length;
  for (let i = 0; i < n; i++) {
    const p0 = CONTROL[(i - 1 + n) % n], p1 = CONTROL[i];
    const p2 = CONTROL[(i + 1) % n], p3 = CONTROL[(i + 2) % n];
    for (let j = 0; j < 40; j++) raw.push(catmullRom(p0, p1, p2, p3, j / 40));
  }
  // Resample to near-even spacing so arc-length math stays honest.
  const samples = [];
  let acc = 0, prev = raw[raw.length - 1];
  for (const p of raw) {
    acc += Math.hypot(p[0] - prev[0], p[1] - prev[1]);
    prev = p;
    if (acc >= 13) { samples.push({ x: p[0], y: p[1], s: 0 }); acc = 0; }
  }
  // Rotate the loop so s = 0 sits on the bottom straight: the grid, gantry
  // and grandstand all line up on flat, readable asphalt.
  let origin = 0, originDist = Infinity;
  samples.forEach((p, i) => {
    const d = Math.hypot(p.x - 1150, p.y - 1605);
    if (d < originDist) { originDist = d; origin = i; }
  });
  const rotated = samples.slice(origin).concat(samples.slice(0, origin));
  samples.length = 0;
  samples.push(...rotated);

  let length = 0;
  for (let i = 0; i < samples.length; i++) {
    const a = samples[i], b = samples[(i + 1) % samples.length];
    a.s = length;
    length += Math.hypot(b.x - a.x, b.y - a.y);
  }
  for (let i = 0; i < samples.length; i++) {
    const a = samples[(i - 1 + samples.length) % samples.length];
    const b = samples[(i + 1) % samples.length];
    const c = samples[i];
    const dx = b.x - a.x, dy = b.y - a.y, m = Math.hypot(dx, dy) || 1;
    c.tx = dx / m; c.ty = dy / m;          // tangent (direction of travel)
    c.nx = -c.ty; c.ny = c.tx;             // left normal
    c.angle = Math.atan2(c.ty, c.tx);
  }
  // Curvature per sample, smoothed: drives the AI racing line and brake points.
  for (let i = 0; i < samples.length; i++) {
    let turn = 0;
    for (let k = -4; k <= 4; k++) {
      const a = samples[(i + k + samples.length) % samples.length];
      const b = samples[(i + k + 1 + samples.length) % samples.length];
      let d = b.angle - a.angle;
      while (d > Math.PI) d -= Math.PI * 2;
      while (d < -Math.PI) d += Math.PI * 2;
      turn += d;
    }
    samples[i].curv = turn / 9;
  }
  return { samples, length };
}

export const TRACK = buildCenterline();
export const SAMPLES = TRACK.samples;
export const TRACK_LENGTH = TRACK.length;

// Point on the centerline at arc length s (wraps), with lateral offset.
export function pointAt(s, lateral = 0) {
  const L = TRACK_LENGTH;
  const wrapped = ((s % L) + L) % L;
  let lo = 0, hi = SAMPLES.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (SAMPLES[mid].s < wrapped) lo = mid + 1; else hi = mid;
  }
  const b = SAMPLES[lo], a = SAMPLES[(lo - 1 + SAMPLES.length) % SAMPLES.length];
  const segLen = ((b.s - a.s) + L) % L || 1;
  const t = (((wrapped - a.s) + L) % L) / segLen;
  const x = a.x + (b.x - a.x) * t, y = a.y + (b.y - a.y) * t;
  return {
    x: x + a.nx * lateral, y: y + a.ny * lateral,
    tx: a.tx, ty: a.ty, nx: a.nx, ny: a.ny, angle: a.angle, curv: a.curv,
  };
}

// Nearest centerline sample to a world point. A continuity penalty on arc
// distance keeps karts from snapping to a parallel stretch of road, while
// still letting the shortcut register as the progress it earns.
export function nearestSample(x, y, hintS) {
  let best = null, bestScore = Infinity;
  const L = TRACK_LENGTH;
  for (let i = 0; i < SAMPLES.length; i++) {
    const p = SAMPLES[i];
    const dx = p.x - x, dy = p.y - y;
    const dist = Math.hypot(dx, dy);
    let arcDelta = Math.abs(p.s - hintS);
    if (arcDelta > L / 2) arcDelta = L - arcDelta;
    const score = dist + arcDelta * 0.22;
    if (score < bestScore) { bestScore = score; best = { index: i, sample: p, dist }; }
  }
  const p = best.sample;
  best.lateral = (x - p.x) * p.nx + (y - p.y) * p.ny;
  return best;
}

// Shortcut polyline, endpoints snapped onto the road.
export const SHORTCUT = SHORTCUT_HINTS.map(([x, y], i) => {
  if (i === 0 || i === SHORTCUT_HINTS.length - 1) {
    const near = nearestSample(x, y, 0);
    return { x: near.sample.x, y: near.sample.y };
  }
  return { x, y };
});
export const SHORTCUT_HALF = 52;

function distToSegment(px, py, a, b) {
  const vx = b.x - a.x, vy = b.y - a.y;
  const t = Math.max(0, Math.min(1, ((px - a.x) * vx + (py - a.y) * vy) / (vx * vx + vy * vy || 1)));
  return Math.hypot(px - (a.x + vx * t), py - (a.y + vy * t));
}

export function shortcutDistance(x, y) {
  let d = Infinity;
  for (let i = 0; i < SHORTCUT.length - 1; i++) {
    d = Math.min(d, distToSegment(x, y, SHORTCUT[i], SHORTCUT[i + 1]));
  }
  return d;
}

// What is under the kart: 'road' | 'dirt' | 'grass' | 'sand' | 'water'
export function surfaceAt(x, y, roadDist) {
  if (roadDist <= ROAD_HALF) return 'road';
  if (shortcutDistance(x, y) <= SHORTCUT_HALF) return 'dirt';
  const edge = islandEdgeDistance(x, y);
  if (edge > 130) return 'water';
  if (edge > 55) return 'sand';
  return 'grass';
}

// Signed distance outside the island blob (negative = safely inland).
const ISLAND = { cx: 1460, cy: 1010, rx: 1330, ry: 900 };
export function islandEdgeDistance(x, y) {
  const nx = (x - ISLAND.cx) / ISLAND.rx, ny = (y - ISLAND.cy) / ISLAND.ry;
  const wobble = 1 + 0.05 * Math.sin(Math.atan2(ny, nx) * 5 + 1.3);
  return (Math.hypot(nx, ny) / wobble - 1) * 900;
}

// ---------------------------------------------------------------- scenery
// Deterministic scatter so every visit to the island looks the same.
function mulberry(seed) {
  return () => {
    seed |= 0; seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function scatterScenery() {
  const rand = mulberry(20261223);
  const palms = [], rocks = [], flowers = [], tufts = [];
  let guard = 0;
  while (palms.length < 90 && guard++ < 4000) {
    const x = 120 + rand() * (WORLD_W - 240), y = 110 + rand() * (WORLD_H - 220);
    if (nearestSample(x, y, 0).dist < ROAD_HALF + 46) continue;
    if (shortcutDistance(x, y) < SHORTCUT_HALF + 34) continue;
    if (islandEdgeDistance(x, y) > 40) continue;
    palms.push({ x, y, size: 0.8 + rand() * 0.55, lean: rand() * Math.PI * 2, hue: rand() });
  }
  guard = 0;
  while (rocks.length < 46 && guard++ < 3000) {
    const x = 90 + rand() * (WORLD_W - 180), y = 90 + rand() * (WORLD_H - 180);
    if (nearestSample(x, y, 0).dist < ROAD_HALF + 30) continue;
    if (shortcutDistance(x, y) < SHORTCUT_HALF + 22) continue;
    rocks.push({ x, y, r: 12 + rand() * 26, seed: rand() * 10 });
  }
  guard = 0;
  while (flowers.length < 260 && guard++ < 6000) {
    const x = 140 + rand() * (WORLD_W - 280), y = 130 + rand() * (WORLD_H - 260);
    if (nearestSample(x, y, 0).dist < ROAD_HALF + 16) continue;
    if (islandEdgeDistance(x, y) > 10) continue;
    flowers.push({ x, y, c: ['#ffd94d', '#ff7eb6', '#ffffff', '#ff9f43'][Math.floor(rand() * 4)] });
  }
  guard = 0;
  while (tufts.length < 420 && guard++ < 8000) {
    const x = 130 + rand() * (WORLD_W - 260), y = 120 + rand() * (WORLD_H - 240);
    if (nearestSample(x, y, 0).dist < ROAD_HALF + 8) continue;
    if (islandEdgeDistance(x, y) > 20) continue;
    tufts.push({ x, y, a: rand() * Math.PI });
  }
  return { palms, rocks, flowers, tufts };
}

// ------------------------------------------------------------- prerender
function pathFromSamples(ctx, lateral) {
  ctx.beginPath();
  for (let i = 0; i <= SAMPLES.length; i++) {
    const p = SAMPLES[i % SAMPLES.length];
    const x = p.x + p.nx * lateral, y = p.y + p.ny * lateral;
    if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  }
  ctx.closePath();
}

function strokeRoad(ctx, width, style) {
  ctx.lineWidth = width;
  ctx.strokeStyle = style;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  pathFromSamples(ctx, 0);
  ctx.stroke();
}

function drawPalm(ctx, palm) {
  const s = palm.size;
  ctx.save();
  ctx.translate(palm.x, palm.y);
  ctx.fillStyle = 'rgba(20,60,30,0.28)';
  ctx.beginPath(); ctx.ellipse(14 * s, 10 * s, 34 * s, 13 * s, 0.4, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = '#8a5a33';
  ctx.lineWidth = 7 * s; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(0, 0);
  ctx.quadraticCurveTo(Math.cos(palm.lean) * 10 * s, -26 * s, Math.cos(palm.lean) * 20 * s, -46 * s);
  ctx.stroke();
  const topX = Math.cos(palm.lean) * 20 * s, topY = -46 * s;
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2 + palm.lean;
    ctx.strokeStyle = palm.hue > 0.5 ? '#1f9d55' : '#27b463';
    ctx.lineWidth = 5.5 * s;
    ctx.beginPath(); ctx.moveTo(topX, topY);
    ctx.quadraticCurveTo(topX + Math.cos(a) * 30 * s, topY + Math.sin(a) * 16 * s - 12 * s,
      topX + Math.cos(a) * 46 * s, topY + Math.sin(a) * 26 * s + 6 * s);
    ctx.stroke();
  }
  ctx.fillStyle = '#6d4423';
  ctx.beginPath(); ctx.arc(topX - 5 * s, topY + 4 * s, 5 * s, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(topX + 6 * s, topY + 5 * s, 5 * s, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}

function drawRock(ctx, rock) {
  ctx.save();
  ctx.translate(rock.x, rock.y);
  ctx.fillStyle = 'rgba(30,40,50,0.25)';
  ctx.beginPath(); ctx.ellipse(6, 8, rock.r, rock.r * 0.45, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#8d99a6';
  ctx.beginPath();
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2;
    const r = rock.r * (0.75 + 0.3 * Math.abs(Math.sin(rock.seed + i * 2.1)));
    const x = Math.cos(a) * r, y = Math.sin(a) * r * 0.78;
    if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  }
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.35)';
  ctx.beginPath(); ctx.ellipse(-rock.r * 0.3, -rock.r * 0.35, rock.r * 0.42, rock.r * 0.2, -0.5, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}

// Paint the whole island once onto an offscreen canvas; frames just blit it.
export function prerenderIsland() {
  const c = document.createElement('canvas');
  c.width = WORLD_W; c.height = WORLD_H;
  const ctx = c.getContext('2d');
  const rand = mulberry(777);

  // Lagoon water with soft depth rings.
  const water = ctx.createRadialGradient(1460, 1010, 500, 1460, 1010, 1900);
  water.addColorStop(0, '#19b3c9'); water.addColorStop(0.55, '#0e8fb8'); water.addColorStop(1, '#076b96');
  ctx.fillStyle = water;
  ctx.fillRect(0, 0, WORLD_W, WORLD_H);
  ctx.strokeStyle = 'rgba(255,255,255,0.16)';
  for (let i = 0; i < 130; i++) {
    const x = rand() * WORLD_W, y = rand() * WORLD_H;
    if (islandEdgeDistance(x, y) < 90) continue;
    ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.arc(x, y, 14 + rand() * 30, rand() * 3, rand() * 3 + 1.6); ctx.stroke();
  }

  // Island: sand rim, then grass.
  const islandPath = (scale) => {
    ctx.beginPath();
    for (let i = 0; i <= 90; i++) {
      const a = (i / 90) * Math.PI * 2;
      const wobble = 1 + 0.05 * Math.sin(a * 5 + 1.3);
      const x = ISLAND.cx + Math.cos(a) * ISLAND.rx * wobble * scale;
      const y = ISLAND.cy + Math.sin(a) * ISLAND.ry * wobble * scale;
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.closePath();
  };
  islandPath(1.045); ctx.fillStyle = '#f7e3ac'; ctx.fill();
  islandPath(1.0); ctx.fillStyle = '#f2d492'; ctx.fill();
  islandPath(0.955); ctx.fillStyle = '#57b84c'; ctx.fill();
  islandPath(0.90); ctx.fillStyle = '#4cab43'; ctx.fill();

  // Mowed grass stripes for speed readability.
  ctx.save();
  islandPath(0.955); ctx.clip();
  ctx.fillStyle = 'rgba(255,255,255,0.05)';
  for (let x = -400; x < WORLD_W + 400; x += 170) {
    ctx.save(); ctx.translate(x, 0); ctx.rotate(0.32);
    ctx.fillRect(0, -500, 85, WORLD_H + 1000);
    ctx.restore();
  }
  ctx.restore();

  const scenery = scatterScenery();
  for (const t of scenery.tufts) {
    ctx.strokeStyle = 'rgba(28,110,40,0.55)';
    ctx.lineWidth = 2;
    for (let k = -1; k <= 1; k++) {
      ctx.beginPath(); ctx.moveTo(t.x, t.y);
      ctx.lineTo(t.x + Math.cos(t.a + k * 0.5) * 9, t.y - 8 - Math.abs(k) * -2);
      ctx.stroke();
    }
  }
  for (const f of scenery.flowers) {
    ctx.fillStyle = f.c;
    ctx.beginPath(); ctx.arc(f.x, f.y, 3.4, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#fff7cc';
    ctx.beginPath(); ctx.arc(f.x, f.y, 1.4, 0, Math.PI * 2); ctx.fill();
  }

  // Dirt shortcut under the road so its mouths blend into the asphalt.
  ctx.lineJoin = 'round'; ctx.lineCap = 'round';
  const shortcutPath = () => {
    ctx.beginPath();
    SHORTCUT.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
  };
  ctx.lineWidth = SHORTCUT_HALF * 2 + 16; ctx.strokeStyle = '#a9743f'; shortcutPath(); ctx.stroke();
  ctx.lineWidth = SHORTCUT_HALF * 2; ctx.strokeStyle = '#c98d4e'; shortcutPath(); ctx.stroke();
  ctx.lineWidth = SHORTCUT_HALF * 1.2; ctx.strokeStyle = '#d9a35f'; shortcutPath(); ctx.stroke();
  for (let i = 0; i < 90; i++) {
    const t = rand();
    const seg = Math.min(SHORTCUT.length - 2, Math.floor(t * (SHORTCUT.length - 1)));
    const a = SHORTCUT[seg], b = SHORTCUT[seg + 1], f = t * (SHORTCUT.length - 1) - seg;
    const x = a.x + (b.x - a.x) * f + (rand() - 0.5) * 70;
    const y = a.y + (b.y - a.y) * f + (rand() - 0.5) * 70;
    ctx.fillStyle = rand() > 0.5 ? 'rgba(120,78,38,0.5)' : 'rgba(255,230,180,0.5)';
    ctx.beginPath(); ctx.arc(x, y, 2 + rand() * 4, 0, Math.PI * 2); ctx.fill();
  }

  // Road: gravel shoulder, red/white curbs, asphalt, edge lines, dashes.
  strokeRoad(ctx, ROAD_HALF * 2 + 44, '#d8c49a');
  strokeRoad(ctx, ROAD_HALF * 2 + 26, '#e8e8e8');
  // Curb stripes: short alternating segments hugging both edges.
  for (let i = 0; i < SAMPLES.length; i += 2) {
    const p = SAMPLES[i];
    ctx.fillStyle = (Math.floor(i / 4) % 2 === 0) ? '#e63b3b' : '#ffffff';
    for (const side of [-1, 1]) {
      ctx.save();
      ctx.translate(p.x + p.nx * side * (ROAD_HALF + 7), p.y + p.ny * side * (ROAD_HALF + 7));
      ctx.rotate(p.angle);
      ctx.fillRect(-14, -8, 28, 16);
      ctx.restore();
    }
  }
  const asphalt = ctx.createLinearGradient(0, 0, WORLD_W, WORLD_H);
  asphalt.addColorStop(0, '#4a5058'); asphalt.addColorStop(0.5, '#434a52'); asphalt.addColorStop(1, '#4d545e');
  strokeRoad(ctx, ROAD_HALF * 2, asphalt);
  for (const side of [-1, 1]) {
    ctx.lineWidth = 5; ctx.strokeStyle = 'rgba(255,255,255,0.92)';
    pathFromSamples(ctx, side * (ROAD_HALF - 7)); ctx.stroke();
  }
  ctx.lineWidth = 6; ctx.strokeStyle = 'rgba(255,225,120,0.75)';
  ctx.setLineDash([34, 40]);
  pathFromSamples(ctx, 0); ctx.stroke();
  ctx.setLineDash([]);

  // Start/finish checker band at s = 0.
  const start = pointAt(0);
  ctx.save();
  ctx.translate(start.x, start.y);
  ctx.rotate(start.angle);
  const cell = 16;
  for (let row = 0; row < 3; row++) {
    for (let col = 0; col < Math.floor((ROAD_HALF * 2) / cell); col++) {
      ctx.fillStyle = (row + col) % 2 === 0 ? '#14181d' : '#ffffff';
      ctx.fillRect(row * cell - cell, -ROAD_HALF + col * cell, cell, cell);
    }
  }
  ctx.restore();

  // Grid slots painted behind the line: two columns of four.
  for (let slot = 0; slot < 8; slot++) {
    const row = Math.floor(slot / 2), col = slot % 2;
    const p = pointAt(-70 - row * 86, col === 0 ? -44 : 44);
    ctx.save();
    ctx.translate(p.x, p.y); ctx.rotate(p.angle);
    ctx.strokeStyle = 'rgba(255,255,255,0.85)'; ctx.lineWidth = 4;
    ctx.strokeRect(-30, -24, 60, 48);
    ctx.fillStyle = 'rgba(255,255,255,0.9)';
    ctx.font = 'bold 20px Trebuchet MS, sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(String(slot + 1), 0, 1);
    ctx.restore();
  }

  // Tire stacks guarding the sharpest corners.
  for (let i = 0; i < SAMPLES.length; i += 6) {
    const p = SAMPLES[i];
    if (Math.abs(p.curv) < 0.055) continue;
    const side = p.curv > 0 ? -1 : 1;
    const x = p.x + p.nx * side * (ROAD_HALF + 34);
    const y = p.y + p.ny * side * (ROAD_HALF + 34);
    for (let t = 0; t < 3; t++) {
      ctx.fillStyle = t === 1 ? '#e63b3b' : '#22262c';
      ctx.beginPath(); ctx.arc(x, y - t * 9, 15, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.25)';
      ctx.beginPath(); ctx.arc(x - 4, y - t * 9 - 4, 5, 0, Math.PI * 2); ctx.fill();
    }
  }

  for (const rock of scenery.rocks) drawRock(ctx, rock);
  // Palms sorted by y so nearer ones overlap correctly in the static layer.
  for (const palm of [...scenery.palms].sort((a, b) => a.y - b.y)) drawPalm(ctx, palm);

  drawLighthouse(ctx, 2265, 470);
  drawGrandstand(ctx);
  drawBeachUmbrellas(ctx, rand);
  return c;
}

function drawLighthouse(ctx, x, y) {
  ctx.save(); ctx.translate(x, y);
  ctx.fillStyle = 'rgba(20,50,40,0.3)';
  ctx.beginPath(); ctx.ellipse(26, 16, 64, 20, 0.3, 0, Math.PI * 2); ctx.fill();
  for (let i = 0; i < 5; i++) {
    ctx.fillStyle = i % 2 === 0 ? '#ffffff' : '#e63b3b';
    const wTop = 26 - i * 2.4, wBot = 28 - i * 2.4;
    ctx.beginPath();
    ctx.moveTo(-wBot, -i * 34); ctx.lineTo(wBot, -i * 34);
    ctx.lineTo(wTop, -(i + 1) * 34); ctx.lineTo(-wTop, -(i + 1) * 34);
    ctx.closePath(); ctx.fill();
  }
  ctx.fillStyle = '#22303c';
  ctx.fillRect(-20, -196, 40, 26);
  ctx.fillStyle = '#ffe27a';
  ctx.fillRect(-13, -190, 26, 15);
  ctx.fillStyle = '#e63b3b';
  ctx.beginPath(); ctx.moveTo(-24, -196); ctx.lineTo(24, -196); ctx.lineTo(0, -226); ctx.closePath(); ctx.fill();
  ctx.restore();
}

function drawGrandstand(ctx) {
  const p = pointAt(-40, -(ROAD_HALF + 120));
  ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.angle);
  ctx.fillStyle = 'rgba(20,50,40,0.3)';
  ctx.fillRect(-158, -52, 330, 118);
  ctx.fillStyle = '#2b6cb0'; ctx.fillRect(-165, -62, 330, 104);
  const crowd = ['#ffd94d', '#ff7eb6', '#7ee2a8', '#ffffff', '#ffb35c', '#8ecbff'];
  const rand = mulberry(4242);
  for (let row = 0; row < 5; row++) {
    for (let i = 0; i < 34; i++) {
      ctx.fillStyle = crowd[Math.floor(rand() * crowd.length)];
      ctx.beginPath();
      ctx.arc(-150 + i * 9.2 + (row % 2) * 4, -44 + row * 17, 4.4, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.fillStyle = '#e63b3b'; ctx.fillRect(-172, -84, 344, 20);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 17px Trebuchet MS, sans-serif';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText('TURBO ISLAND GRAND PRIX', 0, -73);
  ctx.restore();
}

function drawBeachUmbrellas(ctx, rand) {
  const spots = [[330, 1150], [360, 1400], [2380, 1450], [2540, 920], [1000, 215], [1850, 205]];
  const cols = ['#ff5d5d', '#ffb35c', '#4dc3ff', '#7ee2a8', '#ff7eb6', '#ffd94d'];
  spots.forEach(([x, y], i) => {
    ctx.save(); ctx.translate(x, y);
    ctx.fillStyle = 'rgba(120,90,40,0.3)';
    ctx.beginPath(); ctx.ellipse(16, 12, 42, 14, 0.4, 0, Math.PI * 2); ctx.fill();
    for (let k = 0; k < 8; k++) {
      ctx.fillStyle = k % 2 === 0 ? cols[i % cols.length] : '#ffffff';
      ctx.beginPath(); ctx.moveTo(0, 0);
      ctx.arc(0, 0, 44, (k / 8) * Math.PI * 2, ((k + 1) / 8) * Math.PI * 2);
      ctx.closePath(); ctx.fill();
    }
    ctx.fillStyle = '#8a5a33';
    ctx.beginPath(); ctx.arc(0, 0, 4, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
    void rand;
  });
}

// Start gantry drawn live (above karts) so the grid shot reads as a start line.
export function drawStartGantry(ctx, time) {
  const p = pointAt(6);
  ctx.save();
  ctx.translate(p.x, p.y);
  ctx.rotate(p.angle);
  for (const side of [-1, 1]) {
    ctx.fillStyle = '#22303c';
    ctx.fillRect(-8, side * (ROAD_HALF + 26) - 8, 16, 16);
    ctx.fillStyle = '#3d556b';
    ctx.fillRect(-8, side * (ROAD_HALF + 26) - 8, 6, 16);
  }
  ctx.fillStyle = '#16222e';
  ctx.fillRect(-13, -(ROAD_HALF + 34), 26, (ROAD_HALF + 34) * 2);
  ctx.fillStyle = '#ffd94d';
  ctx.fillRect(-13, -(ROAD_HALF + 34), 26, 8);
  ctx.fillRect(-13, ROAD_HALF + 26, 26, 8);
  ctx.save();
  ctx.rotate(Math.PI / 2);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 21px Trebuchet MS, sans-serif';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText('★ TURBO ISLAND GP ★', 0, 1);
  ctx.restore();
  // Bunting flags fluttering along the beam.
  const cols = ['#ff5d5d', '#ffd94d', '#4dc3ff', '#7ee2a8', '#ff7eb6'];
  for (let i = 0; i < 11; i++) {
    const y = -ROAD_HALF - 18 + i * ((ROAD_HALF + 18) * 2 / 10);
    const sway = Math.sin(time * 5 + i * 1.3) * 3;
    ctx.fillStyle = cols[i % cols.length];
    ctx.beginPath();
    ctx.moveTo(-16, y); ctx.lineTo(-16, y + 16); ctx.lineTo(-16 - 15, y + 8 + sway);
    ctx.closePath(); ctx.fill();
  }
  ctx.restore();
}
