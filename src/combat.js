/**
 * combat.js - Weapons, ballistics (raycast), damage, hit markers
 * Raycast + drop/travel option, shotgun spread, wall penetration/ricochet,
 * RPG/frag/breach damage, red blood hit markers & screen feedback.
 * AntiGem: Black Tuesday
 */

import * as THREE from 'three';
import { audio } from './audio.js';

// ---------------------------------------------------------------------------
// Weapon definitions (reskin-ready names keyed by internal id)
// ---------------------------------------------------------------------------

export const WEAPONS = {
  m4a1: {
    id: 'm4a1',
    nameMetal: 'M4A1 Holo',
    nameVanguard: 'Vanguard Carbine',
    kind: 'rifle',
    damage: 34,
    range: 120,
    rpm: 750,
    spread: 0.0018,
    pellets: 1,
    mag: 30,
    magMax: 30,
    reloadTime: 2.1,
    aimSpreadMult: 0.35,
    recoil: 0.9,
    penetration: 2, // wall penetration layers
    ricochetChance: 0.05,
  },
  ak47: {
    id: 'ak47',
    nameMetal: 'AK-47',
    nameVanguard: 'Vanguard Kalina',
    kind: 'rifle',
    damage: 42,
    range: 110,
    rpm: 600,
    spread: 0.0026,
    pellets: 1,
    mag: 30,
    magMax: 30,
    reloadTime: 2.6,
    aimSpreadMult: 0.4,
    recoil: 1.3,
    penetration: 3,
    ricochetChance: 0.1,
  },
  m14: {
    id: 'm14',
    nameMetal: 'M14 ACOG (Suppressed)',
    nameVanguard: 'Vanguard Marksman',
    kind: 'rifle',
    damage: 65,
    range: 160,
    rpm: 380,
    spread: 0.001,
    pellets: 1,
    mag: 20,
    magMax: 20,
    reloadTime: 2.8,
    aimSpreadMult: 0.25,
    recoil: 1.0,
    penetration: 4,
    ricochetChance: 0.08,
  },
  mp5: {
    id: 'mp5',
    nameMetal: 'MP5 SMG',
    nameVanguard: 'Vanguard Storm',
    kind: 'smg',
    damage: 22,
    range: 55,
    rpm: 850,
    spread: 0.003,
    pellets: 1,
    mag: 30,
    magMax: 30,
    reloadTime: 1.9,
    aimSpreadMult: 0.45,
    recoil: 0.5,
    penetration: 1,
    ricochetChance: 0.03,
  },
  870: {
    id: '870',
    nameMetal: '870 Shotgun',
    nameVanguard: 'Vanguard Breacher',
    kind: 'shotgun',
    damage: 14,
    range: 25,
    rpm: 180,
    spread: 0.07,
    pellets: 8,
    mag: 6,
    magMax: 6,
    reloadTime: 3.2,
    aimSpreadMult: 0.6,
    recoil: 1.6,
    penetration: 1,
    ricochetChance: 0.0,
  },
  rpg: {
    id: 'rpg',
    nameMetal: 'RPG-7',
    nameVanguard: 'Vanguard Launcher',
    kind: 'launcher',
    damage: 120,
    range: 200,
    rpm: 60,
    spread: 0.0,
    pellets: 1,
    mag: 1,
    magMax: 1,
    reloadTime: 4.5,
    aimSpreadMult: 1.0,
    recoil: 2.5,
    penetration: 0,
    ricochetChance: 0.0,
  },
};

// Weapon drop-order for loot swap
export const LOOT_ORDER = ['m4a1', 'ak47', 'm14', 'mp5', '870'];

// ---------------------------------------------------------------------------
// Projectile / travel model (raycast with optional drop + travel time)
// ---------------------------------------------------------------------------

export class Projectile {
  constructor({ origin, direction, weapon, source, onHit }) {
    this.origin = origin.clone();
    this.direction = direction.clone().normalize();
    this.weapon = weapon;
    this.source = source; // entity that fired
    this.onHit = onHit;
    this.life = 0;
    this.maxLife = weapon.range / (weapon.kind === 'launcher' ? 90 : 700); // seconds
    this.drop = weapon.kind !== 'shotgun' && weapon.kind !== 'launcher';
    this.active = true;
    this.penetrationLeft = weapon.penetration;
    this.ricochetChance = weapon.ricochetChance;
    // Travel simulation step (m per frame @60fps) - interpolated in update(dt)
    this.speed = weapon.kind === 'launcher' ? 90 : 700;
  }

  update(dt, world) {
    if (!this.active) return false;
    this.life += dt;
    if (this.life > this.maxLife) {
      this.active = false;
      return false;
    }

    const step = this.speed * dt;
    const start = this.origin.clone();
    const dir = this.direction.clone();

    // Apply bullet drop over distance (simple gravity arc)
    if (this.drop) {
      const g = 9.81;
      const t = this.life;
      // Drop displacement: 0.5 * g * t^2 downward, added to direction
      const drop = new THREE.Vector3(0, -0.5 * g * t * t, 0);
      dir.add(drop).normalize();
    }

    const end = start.clone().add(dir.multiplyScalar(step));

    // Raycast from start to end
    const hit = world.raycastFirst(start, end, {
      weapon: this.weapon,
      penetrationLeft: this.penetrationLeft,
      ricochetChance: this.ricochetChance,
    });

    if (hit) {
      this.origin.copy(hit.point);
      this.direction.copy(hit.reflected || dir);
      this.penetrationLeft = hit.penetrationLeft;
      this.onHit(hit);
      if (!hit.penetrated) {
        this.active = false;
        return true;
      }
      return true; // keep going through
    }

    this.origin.copy(end);
    return true;
  }
}

// ---------------------------------------------------------------------------
// Hit marker / screen feedback manager
// ---------------------------------------------------------------------------

export class HitFeedback {
  constructor(ui) {
    this.ui = ui;
    this.markers = []; // {x,y,life}
    this.bloodTime = 0;
    this.damageDir = new THREE.Vector2();
    this.bloodScreenDuration = 0.45;
  }

  addHit(point, isHeadshot = false) {
    this.markers.push({ x: point.x, y: point.y, life: 0.28, headshot: isHeadshot });
    audio.hitMarker();
    if (isHeadshot) audio.killConfirm();
  }

  takeDamage(dir) {
    this.bloodTime = this.bloodScreenDuration;
    this.damageDir.copy(dir);
    // Red screen flash handled by caller/UI
  }

  update(dt) {
    for (const m of this.markers) m.life -= dt;
    this.markers = this.markers.filter((m) => m.life > 0);
    if (this.bloodTime > 0) this.bloodTime -= dt;
  }

  draw(ctx) {
    // Draw hit markers (crosshair-centered small sprites)
    for (const m of this.markers) {
      const alpha = m.life / 0.28;
      const s = 14 + (1 - alpha) * 6;
      ctx.save();
      ctx.translate(m.x, m.y);
      ctx.globalAlpha = alpha * 0.9;
      ctx.strokeStyle = m.headshot ? '#ffd700' : '#ff3333';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-s, 0); ctx.lineTo(-s / 2, 0);
      ctx.moveTo(s, 0); ctx.lineTo(s / 2, 0);
      ctx.moveTo(0, -s); ctx.lineTo(0, -s / 2);
      ctx.moveTo(0, s); ctx.lineTo(0, s / 2);
      ctx.stroke();
      ctx.restore();
    }
  }

  bloodOverlay(ctx, w, h) {
    if (this.bloodTime <= 0) return;
    const t = 1 - this.bloodTime / this.bloodScreenDuration;
    const alpha = Math.sin(t * Math.PI) * 0.35;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.fillStyle = '#660000';
    ctx.fillRect(0, 0, w, h);
    // directional vignette
    const d = this.damageDir;
    const cx = w / 2 + d.x * 120;
    const cy = h / 2 + d.y * 120;
    const grad = ctx.createRadialGradient(cx, cy, 10, cx, cy, Math.max(w, h));
    grad.addColorStop(0, 'rgba(102,0,0,0.5)');
    grad.addColorStop(1, 'rgba(102,0,0,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);
    ctx.restore();
  }
}

// ---------------------------------------------------------------------------
// Combat system: owns weapons, ammo, firing, projectiles
// ---------------------------------------------------------------------------

export class Combat {
  constructor(world, ui, camera) {
    this.world = world;
    this.ui = ui;
    this.camera = camera;
    this.weaponId = 'm4a1';
    this.weapon = { ...WEAPONS[this.weaponId] };
    this.ammo = { inMag: this.weapon.mag, reserve: 90 };
    this.lastShot = 0;
    this.recoilPitch = 0;
    this.recoilYaw = 0;
    this.projectiles = [];
    this.feedback = new HitFeedback(ui);
    this.isADS = false;
    this.isReloading = false;
    this.onKill = null; // callback(entity)
    this.onHit = null; // callback(target, dmg)
  }

  // ---------- weapon handling ----------

  setWeapon(id) {
    const def = WEAPONS[id];
    if (!def) return false;
    this.weaponId = id;
    this.weapon = { ...def };
    this.ammo.inMag = this.weapon.mag;
    audio.reload();
    if (this.ui) this.ui.setAmmo(this.ammo.inMag, this.ammo.reserve);
    return true;
  }

  swapWeapon() {
    const idx = LOOT_ORDER.indexOf(this.weaponId);
    const next = LOOT_ORDER[(idx + 1) % LOOT_ORDER.length];
    this.setWeapon(next);
  }

  getWeaponName() {
    const reskin = (window.GAME_CONFIG && window.GAME_CONFIG.reskin) || 'Metal';
    const key = reskin === 'Metal' ? 'nameMetal' : 'nameVanguard';
    return this.weapon[key] || this.weaponId;
  }

  // ---------- firing ----------

  canFire() {
    return !this.isReloading && this.ammo.inMag > 0 && Date.now() - this.lastShot > (60000 / this.weapon.rpm);
  }

  fire(origin, direction) {
    if (!this.canFire()) {
      if (this.ammo.inMag <= 0 && !this.isReloading) audio.dryFire();
      return;
    }
    this.lastShot = Date.now();
    this.ammo.inMag--;

    // recoil kick
    this.recoilPitch += this.weapon.recoil * 0.012;
    this.recoilYaw += (Math.random() - 0.5) * this.weapon.recoil * 0.008;

    const spread = this.isADS ? this.weapon.spread * this.weapon.aimSpreadMult : this.weapon.spread;

    const projectiles = [];
    for (let i = 0; i < this.weapon.pellets; i++) {
      const dir = this._spreadDirection(direction, spread);
      const p = new Projectile({
        origin,
        direction: dir,
        weapon: this.weapon,
        source: this,
        onHit: (hit) => this._processHit(hit),
      });
      projectiles.push(p);
    }
    this.projectiles.push(...projectiles);

    audio.shoot(0.3, this.weapon.kind);
    if (this.ui) this.ui.setAmmo(this.ammo.inMag, this.ammo.reserve);
    this.ui && this.ui.triggerMuzzleFlash && this.ui.triggerMuzzleFlash();
  }

  _spreadDirection(dir, spread) {
    const offset = new THREE.Vector3(
      (Math.random() - 0.5) * spread,
      (Math.random() - 0.5) * spread,
      (Math.random() - 0.5) * spread,
    );
    return dir.clone().add(offset).normalize();
  }

  startReload() {
    if (this.isReloading || this.ammo.inMag >= this.weapon.magMax || this.ammo.reserve <= 0)
      return;
    this.isReloading = true;
    audio.reload();
    setTimeout(() => {
      const needed = this.weapon.magMax - this.ammo.inMag;
      const take = Math.min(needed, this.ammo.reserve);
      this.ammo.inMag += take;
      this.ammo.reserve -= take;
      this.isReloading = false;
      if (this.ui) this.ui.setAmmo(this.ammo.inMag, this.ammo.reserve);
    }, this.weapon.reloadTime * 1000);
  }

  // ---------- update ----------

  update(dt) {
    this.feedback.update(dt);
    // decay recoil
    this.recoilPitch *= Math.pow(0.7, dt * 60);
    this.recoilYaw *= Math.pow(0.7, dt * 60);

    const alive = [];
    for (const p of this.projectiles) {
      if (p.update(dt, this.world)) alive.push(p);
    }
    this.projectiles = alive;
  }

  _processHit(hit) {
    const { target, damage, headshot } = hit;
    // Project hit point to screen coordinates for hit markers
    const projected = hit.point.clone().project(this.camera);
    const screenX = (projected.x * 0.5 + 0.5) * window.innerWidth;
    const screenY = (-projected.y * 0.5 + 0.5) * window.innerHeight;
    this.feedback.addHit({ x: screenX, y: screenY }, headshot);

    if (target) {
      target.takeDamage(damage, headshot);
      if (this.onHit) this.onHit(target, damage);
      if (target.isDead() && this.onKill) this.onKill(target);
    }
    // RPG / launcher detonation
    if (this.weapon && this.weapon.kind === 'launcher' && this.world.damageRadius) {
      audio.explosion(0.65);
      this.world.damageRadius(hit.point, 12, this);
    }
  }

  // ---------- grenades ----------

  throwGrenade(origin, direction, kind = 'frag') {
    audio.grenadeThrow();
    const g = new Grenade(this.world, origin, direction, kind);
    this.world.addGrenade(g);
    return g;
  }
}

// ---------------------------------------------------------------------------
// Grenade / flashbang entity
// ---------------------------------------------------------------------------

export class Grenade {
  constructor(world, origin, direction, kind = 'frag') {
    this.origin = origin.clone();
    this.direction = direction.clone().normalize();
    this.kind = kind; // 'frag' | 'flash' | 'smoke'
    this.life = 0;
    this.fuse = kind === 'flash' ? 2.2 : 3.5;
    this.active = true;
    this.bounced = 0;
    this.velocity = this.direction.multiplyScalar(14);
    this.position = this.origin.clone();
  }

  update(dt, world) {
    if (!this.active) return;
    this.life += dt;

    // Simple physics: gravity + bounce
    this.velocity.y -= 9.81 * dt * 1.5;
    this.position.add(this.velocity.clone().multiplyScalar(dt));

    // Floor bounce (world provides floor height)
    const floorY = world.getFloorY ? world.getFloorY(this.position) : 0;
    if (this.position.y < floorY + 0.2) {
      this.position.y = floorY + 0.2;
      this.velocity.y *= -0.45;
      this.velocity.x *= 0.7;
      this.velocity.z *= 0.7;
      this.bounced++;
    }

    if (this.life >= this.fuse) {
      this.detonate(world);
    }
  }

  detonate(world) {
    this.active = false;
    const pos = this.position;
    const rad = this.kind === 'flash' ? 12 : this.kind === 'smoke' ? 8 : 10;

    if (this.kind === 'flash') {
      audio.flashbang();
      if (world.flash) world.flash(pos, rad);
    } else if (this.kind === 'smoke') {
      if (world.smoke) world.smoke(pos, rad);
    } else {
      audio.explosion(0.6);
      if (world.damageRadius) world.damageRadius(pos, rad, this);
    }
  }
}
