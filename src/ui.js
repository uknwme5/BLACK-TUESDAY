/**
 * ui.js - HUD, multi-touch controls, settings menu, hit feedback rendering
 * AntiGem: Black Tuesday
 */

import { storage } from './storage.js';

const ACT_NAMES = {
  1: 'ACT 1 - BLACKOUT BRIEFING',
  2: 'ACT 2 - STREET PUSH',
  3: 'ACT 3 - EXCHANGE BREACH',
  4: 'ACT 4 - JAMMER SABOTAGE',
  5: 'ACT 5 - ROOFTOP HOLD',
  6: 'ACT 6 - CHOPPER GUNNER',
  7: 'ACT 7 - END HOOK',
};

export class UI {
  constructor(game) {
    this.game = game;
    this.canvas = document.getElementById('hud');
    this.ctx = this.canvas.getContext('2d');
    this.resize();
    window.addEventListener('resize', () => this.resize());

    // Touch state
    this.touches = {}; // id -> {x,y,startX,startY,button}
    this.joystick = { active: false, origin: { x: 0, y: 0 }, delta: { x: 0, y: 0 }, id: null };
    this.lookStart = { id: null, x: 0, y: 0 };

    // Buttons drawn from layout
    this.buttons = {};
    this._rebuildButtons();

    // Editing state
    this.editing = false;
    this.dragButton = null;

    // HUD animation state
    this.muzzleFlashAlpha = 0;
    this.hitScreenAlpha = 0;

    // Bind input
    this._bindTouch();
    this._bindMouse();
  }

  resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    this.canvas.width = window.innerWidth * dpr;
    this.canvas.height = window.innerHeight * dpr;
    this.canvas.style.width = window.innerWidth + 'px';
    this.canvas.style.height = window.innerHeight + 'px';
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.w = window.innerWidth;
    this.h = window.innerHeight;
    this._rebuildButtons();
  }

  _rebuildButtons() {
    const L = storage.getLayout();
    const scale = storage.get('hudScale') || 1;
    const w = this.w, h = this.h;
    this.buttons = {};
    for (const [key, b] of Object.entries(L)) {
      this.buttons[key] = {
        x: b.x * w, y: b.y * h,
        w: b.w * w * scale, h: b.h * h * scale,
        label: this._label(key),
      };
    }
  }

  _label(key) {
    const map = {
      fire: 'FIRE', ads: 'ADS', reload: 'RELOAD', crouch: 'CROUCH',
      peek: 'LEAN', grenade: 'GREN', grenMode: 'TYPE', interact: 'USE', pause: '||',
    };
    return map[key] || key;
  }

  // ---------- input binding ----------

  _bindTouch() {
    const onStart = (e) => {
      for (const t of e.changedTouches) {
        this._touchStart(t.identifier, t.clientX, t.clientY);
      }
      e.preventDefault();
    };
    const onMove = (e) => {
      for (const t of e.changedTouches) {
        this._touchMove(t.identifier, t.clientX, t.clientY);
      }
      e.preventDefault();
    };
    const onEnd = (e) => {
      for (const t of e.changedTouches) {
        this._touchEnd(t.identifier);
      }
      e.preventDefault();
    };
    this.canvas.addEventListener('touchstart', onStart, { passive: false });
    this.canvas.addEventListener('touchmove', onMove, { passive: false });
    this.canvas.addEventListener('touchend', onEnd, { passive: false });
    this.canvas.addEventListener('touchcancel', onEnd, { passive: false });
  }

  _bindMouse() {
    this.canvas.addEventListener('mousedown', (e) => {
      if (this.editing) return;
      const b = this._hitButton(e.clientX, e.clientY);
      if (b === 'pause') { this.game.togglePause(); return; }
      if (b === 'fire') this.game.input.fire = true;
      if (b === 'ads') this.game.input.ads = true;
      if (b === 'reload') this.game.combat.startReload();
      if (b === 'crouch') this.game.input.crouch = !this.game.input.crouch;
      if (b === 'grenade') this.game.input.grenade = true;
      if (b === 'grenMode') this.game.cycleGrenade();
      if (b === 'interact') this.game.input.interact = true;
    });
    this.canvas.addEventListener('mouseup', (e) => {
      const b = this._hitButton(e.clientX, e.clientY);
      if (b === 'fire') this.game.input.fire = false;
      if (b === 'ads') this.game.input.ads = false;
    });
  }

  _touchStart(id, x, y) {
    if (this.editing) {
      const b = this._hitButton(x, y);
      if (b) { this.dragButton = b; this.touches[id] = { x, y, button: b }; }
      return;
    }
    // Joystick zone (left third)
    if (x < this.w * 0.33 && y > this.h * 0.55) {
      this.joystick = { active: true, origin: { x, y }, delta: { x: 0, y: 0 }, id };
      this.touches[id] = { x, y, button: 'joystick' };
      return;
    }
    // Look zone (right area)
    if (x > this.w * 0.55 && y > this.h * 0.55) {
      this.lookStart = { id, x, y };
      this.touches[id] = { x, y, button: 'look' };
      return;
    }
    const b = this._hitButton(x, y);
    this.touches[id] = { x, y, button: b };
    this._fireButton(b, true);
  }

  _touchMove(id, x, y) {
    const t = this.touches[id];
    if (!t) return;
    t.x = x; t.y = y;
    if (t.button === 'joystick' && this.joystick.id === id) {
      const dx = (x - this.joystick.origin.x) / (this.w * 0.25);
      const dy = (y - this.joystick.origin.y) / (this.h * 0.25);
      this.joystick.delta = {
        x: Math.max(-1, Math.min(1, dx)),
        y: Math.max(-1, Math.min(1, dy)),
      };
    } else if (t.button === 'look' && this.lookStart.id === id) {
      this.game.lookDelta = {
        x: (x - this.lookStart.x) * 0.003 * storage.get('sensitivity'),
        y: (y - this.lookStart.y) * 0.003 * storage.get('sensitivity'),
      };
      this.lookStart.x = x; this.lookStart.y = y;
    } else if (this.editing && this.dragButton === t.button) {
      this._moveButton(t.button, x, y);
    }
  }

  _touchEnd(id) {
    const t = this.touches[id];
    if (!t) return;
    if (this.editing) {
      this.dragButton = null;
    } else if (t.button === 'fire') {
      this.game.input.fire = false;
    } else if (t.button === 'ads') {
      this.game.input.ads = false;
    } else if (t.button === 'joystick') {
      this.joystick = { active: false, origin: { x: 0, y: 0 }, delta: { x: 0, y: 0 }, id: null };
    } else if (t.button === 'look') {
      this.lookStart = { id: null, x: 0, y: 0 };
    }
    delete this.touches[id];
  }

  _fireButton(b, down) {
    if (!b) return;
    if (b === 'pause') { if (!down) this.game.togglePause(); }
    else if (b === 'fire') this.game.input.fire = down;
    else if (b === 'ads') this.game.input.ads = down;
    else if (b === 'reload') { if (down) this.game.combat.startReload(); }
    else if (b === 'crouch') { if (down) this.game.input.crouch = !this.game.input.crouch; }
    else if (b === 'grenade') { if (down) this.game.input.grenade = true; }
    else if (b === 'grenMode') { if (down) this.game.cycleGrenade(); }
    else if (b === 'interact') { if (down) this.game.input.interact = true; }
  }

  _hitButton(x, y) {
    for (const [key, b] of Object.entries(this.buttons)) {
      if (x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) return key;
    }
    return null;
  }

  _moveButton(key, x, y) {
    const L = storage.getLayout();
    const b = L[key];
    b.x = x / this.w;
    b.y = y / this.h;
    this._rebuildButtons();
    storage.setLayout(L);
  }

  // ---------- public input getters ----------

  getMove() {
    if (this.joystick.active) return this.joystick.delta;
    return { x: 0, y: 0 };
  }

  getLook() {
    const d = this.game.lookDelta || { x: 0, y: 0 };
    this.game.lookDelta = { x: 0, y: 0 };
    return d;
  }

  // ---------- rendering ----------

  setAmmo(mag, reserve) {
    this.ammo = { mag, reserve };
  }

  triggerMuzzleFlash() {
    this.muzzleFlashAlpha = 0.35;
  }

  beginEdit() {
    this.editing = true;
  }

  endEdit() {
    this.editing = false;
    this.dragButton = null;
  }

  draw(frame) {
    const ctx = this.ctx;
    const w = this.w, h = this.h;
    ctx.clearRect(0, 0, w, h);

    // Crosshair (center screen)
    this._drawCrosshair();

    // Muzzle flash (center bloom)
    if (this.muzzleFlashAlpha > 0) {
      ctx.save();
      ctx.globalAlpha = this.muzzleFlashAlpha;
      ctx.fillStyle = '#fff';
      ctx.beginPath();
      ctx.arc(w / 2, h / 2, 14, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      this.muzzleFlashAlpha *= 0.5;
      if (this.muzzleFlashAlpha < 0.02) this.muzzleFlashAlpha = 0;
    }

    // Hit feedback (blood overlay + markers)
    const fb = this.game && this.game.combat ? this.game.combat.feedback : null;
    if (fb) {
      fb.bloodOverlay(ctx, w, h);
      fb.draw(ctx);
    }

    // Flashbang / 9-bang whiteout disorientation
    const ft = this.game ? this.game.flashTime : 0;
    if (ft > 0) {
      ctx.save();
      ctx.globalAlpha = Math.min(0.95, ft / 1.8);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, w, h);
      ctx.restore();
    }

    // Ammo bottom center
    this._drawAmmo();

    // Act objective top center
    this._drawObjective();

    // Hold timer (Act 5)
    if (this.holdTimer !== undefined && this.holdTimer !== null && this.game.acts.act === 5) {
      ctx.save();
      ctx.fillStyle = 'rgba(0,0,0,0.6)';
      ctx.fillRect(w / 2 - 70, 56, 140, 30);
      ctx.fillStyle = this.holdTimer < 15 ? '#ff4444' : '#ffd700';
      ctx.font = 'bold 20px monospace';
      ctx.textAlign = 'center';
      ctx.fillText('HOLD ' + Math.ceil(this.holdTimer) + 's', w / 2, 77);
      ctx.restore();
    }

    // Radio callout subtitle
    if (this.game && this.game.calloutTime > 0) {
      ctx.save();
      ctx.globalAlpha = Math.min(1, this.game.calloutTime);
      ctx.fillStyle = 'rgba(0,0,0,0.7)';
      ctx.fillRect(20, h - 145, w - 40, 44);
      ctx.fillStyle = '#ffcc33';
      ctx.font = 'bold 14px monospace';
      ctx.textAlign = 'left';
      ctx.fillText(this.game.calloutSpeaker + ':', 30, h - 126);
      ctx.fillStyle = '#fff';
      ctx.font = '14px sans-serif';
      ctx.fillText(this.game.calloutText, 30, h - 108);
      ctx.restore();
    }

    // Health bar + grenade mode (bottom left)
    const hp = this.game ? this.game.player.hp : 100;
    ctx.save();
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    ctx.fillRect(16, h - 42, 130, 12);
    ctx.fillStyle = hp > 35 ? '#33cc33' : '#ff3333';
    ctx.fillRect(16, h - 42, 130 * (hp / 100), 12);
    ctx.fillStyle = '#ddd';
    ctx.font = '12px monospace';
    ctx.textAlign = 'left';
    ctx.fillText('HP ' + Math.ceil(hp) + '  |  GREN: ' + (this.game ? this.game.grenadeMode.toUpperCase() : 'FRAG'), 16, h - 48);
    ctx.restore();

    // Buttons
    this._drawButtons();

    // Joystick
    this._drawJoystick();

    // Pause / edit indicator
    if (this.game.paused) this._drawPause();
    if (this.editing) this._drawEditHint();
  }

  _drawCrosshair() {
    const ctx = this.ctx;
    const w = this.w, h = this.h;
    const cx = w / 2, cy = h / 2;
    const size = 10;
    const gap = 6;
    ctx.save();
    ctx.strokeStyle = '#0f0';
    ctx.lineWidth = 2;
    ctx.globalAlpha = this.game && this.game.combat ? (this.game.combat.isADS ? 0.9 : 0.6) : 0.6;
    ctx.beginPath();
    ctx.moveTo(cx - size - gap, cy); ctx.lineTo(cx - gap, cy);
    ctx.moveTo(cx + size + gap, cy); ctx.lineTo(cx + gap, cy);
    ctx.moveTo(cx, cy - size - gap); ctx.lineTo(cx, cy - gap);
    ctx.moveTo(cx, cy + size + gap); ctx.lineTo(cx, cy + gap);
    ctx.stroke();
    ctx.restore();
  }

  _drawAmmo() {
    const ctx = this.ctx;
    const w = this.w, h = this.h;
    const combat = this.game ? this.game.combat : null;
    if (!combat) return;
    const ammo = combat.ammo;
    const weaponName = combat.getWeaponName ? combat.getWeaponName() : combat.weaponId;
    ctx.save();
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 18px monospace';
    ctx.textAlign = 'right';
    ctx.fillText(`${ammo.inMag} / ${ammo.reserve}`, w - 20, h - 30);
    ctx.font = '14px monospace';
    ctx.fillStyle = '#cfc';
    ctx.fillText(weaponName, w - 20, h - 52);
    ctx.restore();
  }

  _drawObjective() {
    const ctx = this.ctx;
    const w = this.w;
    const game = this.game;
    if (!game || !game.actText) return;
    ctx.save();
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    ctx.fillRect(w / 2 - 210, 18, 420, 34);
    ctx.fillStyle = '#ffd700';
    ctx.font = 'bold 16px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(game.actText, w / 2, 38);
    ctx.restore();
  }

  _drawButtons() {
    const ctx = this.ctx;
    for (const [key, b] of Object.entries(this.buttons)) {
      const active = this.touches && Object.values(this.touches).some((t) => t.button === key);
      this._drawButton(b, active);
    }
  }

  _drawButton(b, active) {
    const ctx = this.ctx;
    const { x, y, w, h, label } = b;
    ctx.save();
    ctx.fillStyle = active ? 'rgba(0,255,0,0.35)' : 'rgba(255,255,255,0.14)';
    ctx.strokeStyle = active ? '#0f0' : 'rgba(255,255,255,0.55)';
    ctx.lineWidth = 2;
    const r = 10;
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r);
    ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 13px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, x + w / 2, y + h / 2);
    ctx.restore();
  }

  _drawJoystick() {
    const ctx = this.ctx;
    const j = this.joystick;
    const base = j.origin;
    const active = j.active;
    ctx.save();
    // outer ring
    ctx.beginPath();
    ctx.arc(base.x, base.y, 44, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255,255,255,0.08)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.35)';
    ctx.lineWidth = 2;
    ctx.stroke();
    // inner stick
    const sx = base.x + j.delta.x * 34;
    const sy = base.y + j.delta.y * 34;
    ctx.beginPath();
    ctx.arc(sx, sy, active ? 20 : 16, 0, Math.PI * 2);
    ctx.fillStyle = active ? 'rgba(0,255,0,0.6)' : 'rgba(255,255,255,0.35)';
    ctx.fill();
    ctx.restore();
  }

  _drawPause() {
    const ctx = this.ctx;
    const w = this.w, h = this.h;
    ctx.save();
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 26px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('PAUSED', w / 2, h / 2 - 20);
    ctx.font = '14px sans-serif';
    ctx.fillStyle = '#cfc';
    ctx.fillText('Tap || to resume', w / 2, h / 2 + 10);
    ctx.restore();
  }

  _drawEditHint() {
    const ctx = this.ctx;
    const w = this.w, h = this.h;
    ctx.save();
    ctx.fillStyle = 'rgba(255,165,0,0.9)';
    ctx.font = 'bold 14px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('HUD EDIT - drag buttons. Tap SAVE when done.', w / 2, h - 60);
    ctx.restore();
  }

  // ---------- settings menu overlay ----------

  drawSettings(ctx, w, h, onClose) {
    ctx.save();
    ctx.fillStyle = 'rgba(0,0,0,0.75)';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 22px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('SETTINGS', w / 2, h / 2 - 150);

    const rows = [
      { k: 'audioVolume', label: 'Audio Volume', min: 0, max: 1, step: 0.1, fmt: (v) => Math.round(v * 100) + '%' },
      { k: 'sensitivity', label: 'Look Sensitivity', min: 0.3, max: 2.5, step: 0.2, fmt: (v) => v.toFixed(1) + 'x' },
      { k: 'fpsCap', label: 'FPS Cap', options: [25, 30, 40, 60] },
      { k: 'graphics', label: 'Graphics', options: ['Low', 'Medium', 'High'] },
      { k: 'reskin', label: 'Unit Reskin', options: ['Metal', 'Vanguard-1'] },
    ];

    let yy = h / 2 - 80;
    for (const r of rows) {
      const v = storage.get(r.k);
      ctx.fillStyle = '#ddd';
      ctx.font = '15px sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText(r.label, w / 2 - 190, yy);
      const disp = r.options ? v : r.fmt(v);
      ctx.fillStyle = '#ffd700';
      ctx.font = 'bold 16px sans-serif';
      ctx.textAlign = 'right';
      ctx.fillText(disp, w / 2 + 190, yy);
      yy += 40;
    }
    yy += 20;
    ctx.fillStyle = '#cfc';
    ctx.font = '14px sans-serif';
    ctx.fillText('Tap a row to cycle. Close to apply.', w / 2, yy);
    ctx.restore();
  }
}
