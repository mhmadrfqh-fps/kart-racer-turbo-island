// ai.js — rival drivers: racing line, braking, drifting, item use, rubber band.
// Each AI aims at a point up the road, offset toward the inside of the coming
// corner, and lifts off when the curvature ahead asks for respect.

import { pointAt, ROAD_HALF } from './track.js';
import { kartSpeed } from './karts.js';

// Lateral offset of the racing line at arc length s: hug the inside of bends.
export function racingLineOffset(s) {
  let offset = 0, weight = 0;
  for (const [ahead, w] of [[0, 1], [90, 1.4], [190, 1.8], [320, 1.2]]) {
    const p = pointAt(s + ahead);
    offset += Math.max(-1, Math.min(1, -p.curv * 26)) * w;
    weight += w;
  }
  return (offset / weight) * (ROAD_HALF - 34);
}

// Worst curvature in the braking zone ahead, 0 (straight) .. ~0.09 (hairpin).
function curvatureAhead(s, speed) {
  let worst = 0;
  const reach = 130 + speed * 0.85;
  for (let d = 40; d < reach; d += 45) {
    worst = Math.max(worst, Math.abs(pointAt(s + d).curv));
  }
  return worst;
}

// Produce one frame of input for an AI kart. playerProgress feeds the gentle
// rubber band: trailing rivals find a little pace, runaway leaders ease off.
export function driveAI(kart, dt, playerProgress, raceLive) {
  const input = { throttle: 0, steer: 0, drift: false, useItem: false };
  if (!raceLive || kart.finished) return input;

  const speed = kartSpeed(kart);
  const lookahead = 120 + speed * 0.52;
  kart.ai.wobble += dt;
  const laneDrift = Math.sin(kart.ai.wobble * 0.35 + kart.index * 2.1) * 16;
  const target = pointAt(
    kart.s + lookahead,
    racingLineOffset(kart.s + lookahead * 0.6) + kart.ai.lane * 26 + laneDrift,
  );

  const want = Math.atan2(target.y - kart.y, target.x - kart.x);
  let diff = want - kart.angle;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  input.steer = Math.max(-1, Math.min(1, diff * 2.3));

  // Corner speed from curvature; skill and rubber band bend the number.
  const curv = curvatureAhead(kart.s, speed);
  let cornerSpeed = 470 - curv * 4300;
  cornerSpeed = Math.max(215, Math.min(470, cornerSpeed));
  const gap = playerProgress - kart.progress;      // + when the AI trails
  const band = Math.max(-0.045, Math.min(0.075, gap / 9000));
  cornerSpeed *= kart.skill * (1 + band);
  if (kart.surface !== 'road' && kart.surface !== 'dirt') cornerSpeed = Math.min(cornerSpeed, 300);

  input.throttle = speed < cornerSpeed ? 1 : (speed > cornerSpeed + 55 ? -0.55 : 0.25);

  // Drift the sharp ones when carrying speed, like a player would, and
  // hold the slide until the boost is charged before letting go.
  if (curv > 0.033 && speed > 275 && Math.abs(diff) > 0.15) input.drift = true;
  if (kart.drifting) input.drift = kart.driftCharge < 1.1 && speed > 190;

  // Item manners: shells when a rival is in range ahead, bananas dropped on
  // the racing line, boosts saved for straights, shield/star at once.
  kart.ai.itemT -= dt;
  if (kart.item && kart.ai.itemT <= 0) {
    if (kart.item === 'shield' || kart.item === 'star') input.useItem = true;
    else if (kart.item === 'boost' && curv < 0.02) input.useItem = true;
    else if (kart.item === 'banana' && curv > 0.025) input.useItem = true;
    else if (kart.item === 'shell') input.useItem = true;
    if (input.useItem) kart.ai.itemT = 2.5 + Math.random() * 4;
  }
  return input;
}

// Aim an AI through the shortcut: returns a steering target while inside the
// shortcut window, or null when the kart should just follow the road.
// Waypoints advance in order, with a timeout that bails straight for the
// exit so nobody ever circles in the dirt.
export function shortcutTarget(kart, shortcut, trackLength) {
  if (kart.index !== 2 && kart.index !== 7) return null;
  if (kart.lap < 2) return null;
  const entry = shortcut[0], exit = shortcut[shortcut.length - 1];
  const nearEntry = Math.hypot(kart.x - entry.x, kart.y - entry.y);
  const frac = kart.s / trackLength;
  if (frac < 0.2) { kart.ai.cutStage = 0; kart.ai.cutT = 0; }
  if (!kart.ai.cutStage && nearEntry < 340 && frac > 0.28 && frac < 0.46) {
    kart.ai.cutStage = 1;
    kart.ai.cutT = 0;
  }
  if (!kart.ai.cutStage) return null;
  kart.ai.cutT = (kart.ai.cutT || 0) + 1 / 60;
  if (kart.ai.cutT > 7) kart.ai.cutStage = shortcut.length - 1;
  const target = shortcut[Math.min(kart.ai.cutStage, shortcut.length - 1)];
  if (Math.hypot(kart.x - target.x, kart.y - target.y) < 130) {
    kart.ai.cutStage++;
    if (kart.ai.cutStage >= shortcut.length) { kart.ai.cutStage = 0; return null; }
    return shortcut[kart.ai.cutStage];
  }
  if (kart.surface === 'road' && kart.ai.cutStage >= shortcut.length - 1) {
    kart.ai.cutStage = 0;
    return null;
  }
  void exit;
  return target;
}
