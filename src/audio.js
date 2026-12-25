/**
 * audio.js - Web Audio API synthesis (no external assets)
 * All sounds are synthesized at runtime for offline safety.
 * AntiGem: Black Tuesday
 */

const CONTEXT_STATE = { started: false };

export class AudioEngine {
  constructor() {
    const AudioContext = window.AudioContext || window.webkitAudioContext;
    if (!AudioContext) {
      console.warn('[audio] Web Audio API not available');
      this.enabled = false;
      return;
    }
    this.ctx = new AudioContext();
    this.master = this.ctx.createGain();
    this.master.connect(this.ctx.destination);
    this.master.gain.value = 0.8;
    this.enabled = true;
    this._pool = [];
    this._maxPool = 32;
  }

  start() {
    if (!this.enabled || CONTEXT_STATE.started) return Promise.resolve();
    CONTEXT_STATE.started = true;
    return this.ctx.resume();
  }

  setVolume(v) {
    if (!this.enabled) return;
    this.master.gain.value = Math.max(0, Math.min(1, v));
  }

  // ---------- Synthesis helpers ----------

  _tone({ type = 'sine', freq, dur = 0.1, vol = 0.1, when = 0, ramp = false }) {
    if (!this.enabled) return;
    const t = this.ctx.currentTime + when;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    osc.connect(gain);
    gain.connect(this.master);
    const start = t;
    const end = t + dur;
    gain.setValueAtTime(vol, start);
    if (ramp) gain.exponentialRampToValueAtTime(0.001, end);
    else gain.linearRampToValueAtTime(0, end);
    osc.start(start);
    osc.stop(end);
    return { osc, gain };
  }

  _noise({ dur = 0.1, vol = 0.1, when = 0, filterFreq = 800, q = 10 }) {
    if (!this.enabled) return;
    const t = this.ctx.currentTime + when;
    const bufferSize = this.ctx.sampleRate * dur;
    const buffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) data[i] = Math.random() * 2 - 1;
    const noise = this.ctx.createBufferSource();
    noise.buffer = buffer;
    const filt = this.ctx.createBiquadFilter();
    filt.type = 'bandpass';
    filt.frequency.value = filterFreq;
    filt.Q.value = q;
    const gain = this.ctx.createGain();
    noise.connect(filt);
    filt.connect(gain);
    gain.connect(this.master);
    gain.setValueAtTime(vol, t);
    gain.exponentialRampToValueAtTime(0.001, t + dur);
    noise.start(t);
    noise.stop(t + dur);
    return { noise, gain };
  }

  // ---------- Game sounds ----------

  // Gunshot: sharp noise burst + low thump
  shoot(vol = 0.3, kind = 'rifle') {
    if (!this.enabled) return;
    const filterFreq = kind === 'shotgun' ? 400 : kind === 'smg' ? 1200 : 800;
    this._noise({ dur: 0.08, vol, when: 0, filterFreq, q: 8 });
    // Low thump for body
    this._tone({ type: 'sawtooth', freq: kind === 'shotgun' ? 60 : 110, dur: 0.06, vol: vol * 0.6, when: 0 });
    // High crack
    this._tone({ type: 'square', freq: kind === 'shotgun' ? 400 : 2200, dur: 0.03, vol: vol * 0.35, when: 0 });
  }

  // Reload: mechanical clacks
  reload() {
    if (!this.enabled) return;
    const t = this.ctx.currentTime;
    this._tone({ type: 'square', freq: 900, dur: 0.05, vol: 0.15, when: 0 });
    this._tone({ type: 'square', freq: 600, dur: 0.05, vol: 0.12, when: 0.06 });
    this._tone({ type: 'sine', freq: 200, dur: 0.12, vol: 0.1, when: 0.12 });
  }

  // Empty click
  dryFire() {
    if (!this.enabled) return;
    this._tone({ type: 'square', freq: 180, dur: 0.08, vol: 0.2, when: 0 });
  }

  // Footstep: soft thud
  footstep(surface = 'concrete') {
    if (!this.enabled) return;
    const freq = surface === 'metal' ? 140 : surface === 'wood' ? 110 : 90;
    this._tone({ type: 'sine', freq, dur: 0.06, vol: 0.06, when: 0 });
    this._noise({ dur: 0.04, vol: 0.04, when: 0, filterFreq: 600, q: 6 });
  }

  // Grenade pin / throw
  grenadeThrow() {
    if (!this.enabled) return;
    const t = this.ctx.currentTime;
    this._tone({ type: 'sine', freq: 400, dur: 0.06, vol: 0.15, when: 0 });
    this._tone({ type: 'sine', freq: 550, dur: 0.06, vol: 0.12, when: 0.07 });
  }

  // Explosion: low rumble + noise
  explosion(vol = 0.5) {
    if (!this.enabled) return;
    const t = this.ctx.currentTime;
    this._noise({ dur: 0.9, vol, when: 0, filterFreq: 120, q: 4 });
    this._tone({ type: 'sawtooth', freq: 55, dur: 0.6, vol: vol * 0.8, when: 0 });
    this._tone({ type: 'sawtooth', freq: 35, dur: 0.8, vol: vol * 0.5, when: 0.05 });
  }

  // Flashbang: high whine + ringing
  flashbang() {
    if (!this.enabled) return;
    const t = this.ctx.currentTime;
    for (let i = 0; i < 4; i++) {
      this._tone({ type: 'sine', freq: 900 + i * 300, dur: 1.2, vol: 0.18 - i * 0.04, when: i * 0.15 });
    }
    this._noise({ dur: 0.6, vol: 0.12, when: 0, filterFreq: 4000, q: 20 });
  }

  // Hit marker: short click
  hitMarker() {
    if (!this.enabled) return;
    this._tone({ type: 'square', freq: 1200, dur: 0.05, vol: 0.25, when: 0 });
  }

  // Kill confirm: rising arpeggio
  killConfirm() {
    if (!this.enabled) return;
    const t = this.ctx.currentTime;
    [440, 554, 659, 880].forEach((f, i) => {
      this._tone({ type: 'sine', freq: f, dur: 0.12, vol: 0.18, when: i * 0.08 });
    });
  }

  // Objective complete: fanfare
  objective() {
    if (!this.enabled) return;
    const t = this.ctx.currentTime;
    [523, 659, 784, 1047].forEach((f, i) => {
      this._tone({ type: 'square', freq: f, dur: 0.18, vol: 0.22, when: i * 0.1 });
    });
  }

  // UI click
  click() {
    if (!this.enabled) return;
    this._tone({ type: 'square', freq: 1600, dur: 0.04, vol: 0.12, when: 0 });
  }

  // Low alert / warning
  warning() {
    if (!this.enabled) return;
    this._tone({ type: 'sawtooth', freq: 220, dur: 0.3, vol: 0.3, when: 0 });
  }
}

export const audio = new AudioEngine();
