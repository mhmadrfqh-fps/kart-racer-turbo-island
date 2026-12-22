// audio.js — every sound is synthesized with WebAudio; no audio files.
// Engine hum tracks speed, items chirp, hits thud, the finish gets a fanfare.

let ctx = null;
let master = null;
let engineOsc = null;
let engineOsc2 = null;
let engineGain = null;
let engineFilter = null;
let muted = false;

export function initAudio() {
  if (ctx) {
    if (ctx.state === 'suspended') ctx.resume();
    return;
  }
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  ctx = new AC();
  master = ctx.createGain();
  master.gain.value = muted ? 0 : 0.5;
  master.connect(ctx.destination);
  startEngine();
}

export function toggleMute() {
  muted = !muted;
  if (master) master.gain.value = muted ? 0 : 0.5;
  return muted;
}

export function isMuted() { return muted; }

function startEngine() {
  engineOsc = ctx.createOscillator();
  engineOsc.type = 'sawtooth';
  engineOsc2 = ctx.createOscillator();
  engineOsc2.type = 'square';
  engineFilter = ctx.createBiquadFilter();
  engineFilter.type = 'lowpass';
  engineFilter.frequency.value = 700;
  engineFilter.Q.value = 2.2;
  engineGain = ctx.createGain();
  engineGain.gain.value = 0;
  engineOsc.connect(engineFilter);
  engineOsc2.connect(engineFilter);
  engineFilter.connect(engineGain);
  engineGain.connect(master);
  engineOsc.start();
  engineOsc2.start();
}

// Called every frame with the player's speed and whether the race is live.
export function updateEngine(speed, live, boosting) {
  if (!ctx || !engineOsc) return;
  const t = ctx.currentTime;
  const rev = Math.min(1, Math.abs(speed) / 560);
  const base = 62 + rev * 210 + (boosting ? 34 : 0);
  engineOsc.frequency.setTargetAtTime(base, t, 0.05);
  engineOsc2.frequency.setTargetAtTime(base * 1.5 + 3, t, 0.05);
  engineFilter.frequency.setTargetAtTime(520 + rev * 1900, t, 0.08);
  engineGain.gain.setTargetAtTime(live ? 0.05 + rev * 0.075 : 0.012, t, 0.09);
}

function tone(freq, dur, type = 'sine', vol = 0.22, when = 0, slideTo = null) {
  if (!ctx) return;
  const t0 = ctx.currentTime + when;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t0);
  if (slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(30, slideTo), t0 + dur);
  gain.gain.setValueAtTime(0, t0);
  gain.gain.linearRampToValueAtTime(vol, t0 + 0.012);
  gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  osc.connect(gain); gain.connect(master);
  osc.start(t0); osc.stop(t0 + dur + 0.05);
}

function noiseBurst(dur, vol, freqFrom, freqTo, when = 0) {
  if (!ctx) return;
  const t0 = ctx.currentTime + when;
  const len = Math.max(1, Math.floor(ctx.sampleRate * dur));
  const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = ctx.createBufferSource();
  src.buffer = buffer;
  const filter = ctx.createBiquadFilter();
  filter.type = 'bandpass';
  filter.Q.value = 1.1;
  filter.frequency.setValueAtTime(freqFrom, t0);
  filter.frequency.exponentialRampToValueAtTime(Math.max(60, freqTo), t0 + dur);
  const gain = ctx.createGain();
  gain.gain.value = vol;
  src.connect(filter); filter.connect(gain); gain.connect(master);
  src.start(t0);
}

export const sfx = {
  countBeep(final) {
    tone(final ? 880 : 440, final ? 0.5 : 0.18, 'square', 0.16);
  },
  pickup() {
    tone(660, 0.09, 'sine', 0.2);
    tone(990, 0.12, 'sine', 0.2, 0.07);
  },
  rouletteTick() { tone(1180, 0.04, 'square', 0.06); },
  rouletteDone() {
    tone(784, 0.1, 'triangle', 0.22);
    tone(1047, 0.16, 'triangle', 0.22, 0.08);
  },
  boost() { noiseBurst(0.55, 0.32, 500, 2600); tone(220, 0.4, 'sawtooth', 0.08, 0, 660); },
  driftBoost(tier) {
    noiseBurst(0.45, 0.3, 700, tier >= 2 ? 3400 : 2400);
    tone(tier >= 2 ? 988 : 784, 0.22, 'triangle', 0.2);
  },
  shellFire() { tone(520, 0.22, 'square', 0.12, 0, 1180); },
  bananaDrop() { tone(392, 0.14, 'sine', 0.16, 0, 262); },
  shieldUp() {
    tone(523, 0.3, 'sine', 0.16);
    tone(784, 0.34, 'sine', 0.14, 0.06);
  },
  starUp() {
    [659, 784, 988, 1319].forEach((f, i) => tone(f, 0.22, 'triangle', 0.2, i * 0.07));
  },
  hit() {
    noiseBurst(0.3, 0.4, 900, 160);
    tone(180, 0.35, 'sawtooth', 0.2, 0, 70);
  },
  blocked() { tone(1047, 0.16, 'sine', 0.2); tone(1568, 0.2, 'sine', 0.16, 0.05); },
  pad() { noiseBurst(0.35, 0.26, 800, 3000); },
  lapBell(finalLap) {
    tone(1319, 0.3, 'sine', 0.2);
    tone(1760, 0.4, 'sine', 0.18, 0.12);
    if (finalLap) tone(2093, 0.5, 'sine', 0.2, 0.26);
  },
  positionUp() { tone(880, 0.1, 'triangle', 0.16); tone(1175, 0.14, 'triangle', 0.16, 0.07); },
  fanfare() {
    const notes = [523, 659, 784, 1047, 784, 1047, 1319];
    notes.forEach((f, i) => tone(f, 0.34, 'triangle', 0.24, i * 0.16));
    noiseBurst(0.8, 0.1, 3000, 5000, 0.4);
  },
  click() { tone(740, 0.06, 'square', 0.1); },
};
