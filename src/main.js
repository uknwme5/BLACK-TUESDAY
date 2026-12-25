/**
 * main.js - Core engine: Three.js setup, world, player, enemies, game loop
 * BLACK TUESDAY / Signal Dead (reskin-ready)
 * AntiGem: Black Tuesday
 */

import * as THREE from 'three';
import { storage } from './storage.js';
import { audio } from './audio.js';
import { Combat } from './combat.js';
import { UI } from './ui.js';
import { ActManager } from './acts.js';

// ---------------------------------------------------------------------------
// Global reskin config (Metal <-> Vanguard-1)
// ---------------------------------------------------------------------------

const CAST = {
  Metal: {
    callSigns: ['Overlord', 'Sandman', 'Frost'],
    enemyName: 'OpFor',
    banner: 'METAL - OVERLORD / SANDMAN / FROST',
  },
  'Vanguard-1': {
    callSigns: ['Atlas', 'Rao/Kovacs', 'Rook'],
    enemyName: 'Vanguard Hostiles',
    banner: 'VANGUARD-1 - ATLAS / RAO-KOVACS / ROOK',
  },
};

window.GAME_CONFIG = { reskin: 'Metal' };

// Three.js module import (ES module from local vendor or CDN fallback)
// We import 'three' via import map in index.html; this keeps zero external links
// when ./vendor/three.module.js is present.

// ---------------------------------------------------------------------------
// Procedural canvas textures (offline safe, PowerVR GE8300 friendly)
// ---------------------------------------------------------------------------

function makeTexture(kind, color = '#666') {
  const c = document.createElement('canvas');
  c.width = 128; c.height = 128;
  const ctx = c.getContext('2d');
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, 128, 128);
  if (kind === 'brick') {
    ctx.strokeStyle = 'rgba(0,0,0,0.25)';
    ctx.lineWidth = 2;
    for (let y = 0; y < 128; y += 16) {
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(128, y); ctx.stroke();
      for (let x = (y % 32 === 0 ? 0 : 16); x < 128; x += 32) {
        ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x, y + 16); ctx.stroke();
      }
    }
  } else if (kind === 'window') {
    ctx.fillStyle = 'rgba(90,130,160,0.6)';
    for (let y = 8; y < 128; y += 32) {
      for (let x = 8; x < 128; x += 32) {
        ctx.fillRect(x, y, 20, 20);
        ctx.strokeStyle = '#222'; ctx.lineWidth = 2;
        ctx.strokeRect(x, y, 20, 20);
      }
    }
  } else if (kind === 'asphalt') {
    for (let i = 0; i < 800; i++) {
      const v = 30 + Math.floor(Math.random() * 50);
      ctx.fillStyle = `rgba(${v},${v},${v},0.4)`;
      ctx.fillRect(Math.random() * 128, Math.random() * 128, 2, 2);
    }
  } else if (kind === 'concrete') {
    for (let i = 0; i < 150; i++) {
      ctx.fillStyle = 'rgba(0,0,0,0.06)';
      ctx.fillRect(Math.random() * 128, Math.random() * 128, 8 + Math.random() * 20, 2);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

// ---------------------------------------------------------------------------
// Optional local ./assets/*.glb loader with automatic procedural fallback
// ---------------------------------------------------------------------------

let _gltfLoader = null;
export async function loadOptionalGLB(filename) {
  try {
    const res = await fetch(`./assets/${filename}`, { method: 'HEAD' });
    if (!res.ok) return null; // no asset -> procedural fallback
    if (!_gltfLoader) {
      const { GLTFLoader } = await import('../vendor/GLTFLoader.js');
      _gltfLoader = new GLTFLoader();
    }
    const gltf = await _gltfLoader.loadAsync(`./assets/${filename}`);
    return gltf.scene;
  } catch (e) {
    console.info(`[assets] ${filename} unavailable, using procedural geometry`);
    return null;
  }
}

// ---------------------------------------------------------------------------
// World: scene geometry + collision + raycasting + entity registries
// ---------------------------------------------------------------------------

export class World {
  constructor(scene) {
    this.scene = scene;
    this.colliders = []; // {mesh, box, penetrable, material}
    this.objectives = []; // shootable mission targets
    this.enemies = [];
    this.grenades = [];
    this.pickups = [];
    this.doors = [];
    this.props = [];
    this.effects = [];
    this.jammer = null;
    this.buildEnvironment();
  }

  addCollider(mesh, opts = {}) {
    mesh.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(mesh);
    this.colliders.push({ mesh, box, penetrable: opts.penetrable !== false, kind: opts.kind || 'wall' });
    return mesh;
  }

  // Build Lower Manhattan / Wall Street / Stock Exchange / harbor backdrop
  buildEnvironment() {
    const asphalt = makeTexture('asphalt', '#333');
    asphalt.repeat.set(30, 80);
    const groundMat = new THREE.MeshLambertMaterial({ map: asphalt });
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(400, 1000), groundMat);
    ground.rotation.x = -Math.PI / 2;
    ground.position.set(0, 0, -300);
    this.scene.add(ground);
    this.ground = ground;

    // Street lines
    const lineMat = new THREE.MeshBasicMaterial({ color: 0xcccccc });
    for (let z = 0; z > -600; z -= 20) {
      const line = new THREE.Mesh(new THREE.PlaneGeometry(0.3, 8), lineMat);
      line.rotation.x = -Math.PI / 2;
      line.position.set(0, 0.02, z);
      this.scene.add(line);
    }

    // Buildings flanking Wall Street
    const brick = makeTexture('brick', '#6b5d55');
    const win = makeTexture('window', '#5a636c');
    const bMat = new THREE.MeshLambertMaterial({ map: brick });
    const wMat = new THREE.MeshLambertMaterial({ map: win });

    for (let i = 0; i < 14; i++) {
      const z = -i * 38 - 20;
      for (const side of [-1, 1]) {
        const height = 25 + (i % 4) * 12;
        const width = 18 + (i % 3) * 4;
        const depth = 30;
        const b = new THREE.Mesh(new THREE.BoxGeometry(width, height, depth), bMat);
        b.position.set(side * (22 + width / 2), height / 2, z);
        this.scene.add(b);
        this.addCollider(b);

        // Window bands procedural (separate thin boxes)
        const band = new THREE.Mesh(new THREE.BoxGeometry(width + 0.1, height * 0.65, 0.2), wMat);
        band.position.set(b.position.x, height / 2, b.position.z + depth / 2 + 0.05);
        if (side === -1) band.position.z = b.position.z + depth / 2;
        this.scene.add(band);
      }
    }

    // Stock Exchange building at end of street (z ~ -560)
    const seMat = new THREE.MeshLambertMaterial({ map: makeTexture('concrete', '#a8a096') });
    const exchange = new THREE.Mesh(new THREE.BoxGeometry(65, 32, 50), seMat);
    exchange.position.set(0, 16, -560);
    this.scene.add(exchange);
    this.addCollider(exchange);

    // Exchange columns (facade)
    const colMat = new THREE.MeshLambertMaterial({ color: 0xd0c8bc });
    for (let x = -25; x <= 25; x += 10) {
      const col = new THREE.Mesh(new THREE.CylinderGeometry(1.2, 1.2, 22, 8), colMat);
      col.position.set(x, 11, -534);
      this.scene.add(col);
    }

    // Roof jamming tower (main hardware, Act 4 sabotage target)
    const towerMat = new THREE.MeshLambertMaterial({ color: 0x444444 });
    this.jammerTower = new THREE.Mesh(new THREE.BoxGeometry(4, 12, 4), towerMat);
    this.jammerTower.position.set(0, 38, -560);
    this.scene.add(this.jammerTower);
    this.addCollider(this.jammerTower, { kind: 'objective' });

    // Act 1 forward jamming relay mast (shootable from the Wall Street start)
    const mastMat = new THREE.MeshLambertMaterial({ color: 0x555555, emissive: 0x220000 });
    this.relayTower = new THREE.Mesh(new THREE.BoxGeometry(3, 8, 3), mastMat);
    this.relayTower.position.set(0, 14, -95);
    this.scene.add(this.relayTower);
    // Objective raycast is handled via this.objectives (not colliders)
    this.objectives.push({
      mesh: this.relayTower,
      hp: 120,
      dead: false,
      takeDamage(dmg) {
        if (this.dead) return;
        this.hp -= dmg;
        if (this.hp <= 0) {
          this.dead = true;
          this.mesh.parent && this.mesh.parent.remove(this.mesh);
          this.onDestroyed && this.onDestroyed();
        }
      },
      isDead() { return this.dead; },
    });

    // Harbor backdrop (water plane beyond buildings)
    const waterMat = new THREE.MeshLambertMaterial({ color: 0x1d3c52 });
    const water = new THREE.Mesh(new THREE.PlaneGeometry(800, 400), waterMat);
    water.rotation.x = -Math.PI / 2;
    water.position.set(0, -0.5, -900);
    this.scene.add(water);
    this.water = water;

    // Distant skyline silhouettes
    const skyMat = new THREE.MeshBasicMaterial({ color: 0x1b2028 });
    for (let i = 0; i < 20; i++) {
      const h = 40 + Math.random() * 90;
      const s = new THREE.Mesh(new THREE.BoxGeometry(20, h, 20), skyMat);
      s.position.set((i - 10) * 45, h / 2, -1020 - Math.random() * 80);
      this.scene.add(s);
    }
  }

  getFloorY(pos) {
    // Rooftop handling for Act 4/5
    if (pos.z < -535 && pos.z > -585 && Math.abs(pos.x) < 33) return 32;
    return 0;
  }

  // Raycast against colliders + enemies, with wall penetration & ricochet
  raycastFirst(start, end, opts = {}) {
    const dir = end.clone().sub(start);
    const dist = dir.length();
    dir.normalize();
    const ray = new THREE.Ray(start.clone(), dir);
    let best = null;
    let bestDist = dist;

    const tmp = new THREE.Vector3();
    const hitPoint = new THREE.Vector3();
    const normal = new THREE.Vector3();

    // Check colliders
    for (const c of this.colliders) {
      if (opts.ignore && c.mesh === opts.ignore) continue;
      if (ray.intersectBox(c.box, hitPoint)) {
        const d = hitPoint.distanceTo(start);
        if (d < bestDist) {
          bestDist = d;
          const faceNormal = this._boxNormal(c.box, hitPoint);
          best = {
            type: 'world',
            mesh: c.mesh,
            point: hitPoint.clone(),
            normal: faceNormal,
            distance: d,
            penetrable: c.penetrable,
            kind: c.kind,
          };
        }
      }
    }

    // Check mission objectives
    for (const o of this.objectives) {
      if (o.dead) continue;
      const obox = new THREE.Box3().setFromObject(o.mesh);
      if (ray.intersectBox(obox, hitPoint)) {
        const d = hitPoint.distanceTo(start);
        if (d < bestDist) {
          bestDist = d;
          best = {
            type: 'objective',
            target: o,
            point: hitPoint.clone(),
            normal: this._boxNormal(obox, hitPoint),
            distance: d,
            penetrable: false,
          };
        }
      }
    }

    // Check enemies (sphere-ish box)
    for (const e of this.enemies) {
      if (e.dead || e === opts.ignore) continue;
      const ebox = new THREE.Box3().setFromCenterAndSize(
        e.mesh.position.clone().add(new THREE.Vector3(0, 0.9, 0)),
        new THREE.Vector3(0.8, 1.8, 0.8),
      );
      if (ray.intersectBox(ebox, hitPoint)) {
        const d = hitPoint.distanceTo(start);
        if (d < bestDist) {
          bestDist = d;
          best = {
            type: 'enemy',
            target: e,
            point: hitPoint.clone(),
            normal: new THREE.Vector3(0, 1, 0),
            distance: d,
            headshot: hitPoint.y > e.mesh.position.y + 1.45,
            penetrable: false,
          };
        }
      }
    }

    // Check pickups / doors
    for (const d of this.doors) {
      if (d.broken) continue;
      const dbox = new THREE.Box3().setFromObject(d.mesh);
      if (ray.intersectBox(dbox, hitPoint)) {
        const distD = hitPoint.distanceTo(start);
        if (distD < bestDist) {
          bestDist = distD;
          best = {
            type: 'door',
            door: d,
            point: hitPoint.clone(),
            normal: this._boxNormal(dbox, hitPoint),
            distance: distD,
            penetrable: false,
          };
        }
      }
    }

    if (!best) return null;

    // Penetration / ricochet
    const weapon = opts.weapon || null;
    let penetrated = false;
    let reflected = null;
    if (best.type === 'world' && best.penetrable) {
      if ((opts.penetrationLeft || 0) > 0) {
        // Pass through: attenuate damage and continue
        penetrated = true;
        best.penetrationLeft = (opts.penetrationLeft || 0) - 1;
        best.damage = (weapon ? weapon.damage : 20) * 0.5;
      } else if (Math.random() < (opts.ricochetChance || 0)) {
        reflected = dir.clone().reflect(best.normal).normalize();
      }
    } else {
      best.penetrationLeft = 0;
    }

    if (best.type === 'enemy' || best.type === 'objective') {
      best.damage = weapon ? weapon.damage : 20;
    }
    best.reflected = reflected;
    best.penetrated = penetrated;
    return best;
  }

  _boxNormal(box, p) {
    const eps = 0.02;
    if (Math.abs(p.x - box.min.x) < eps) return new THREE.Vector3(-1, 0, 0);
    if (Math.abs(p.x - box.max.x) < eps) return new THREE.Vector3(1, 0, 0);
    if (Math.abs(p.y - box.min.y) < eps) return new THREE.Vector3(0, -1, 0);
    if (Math.abs(p.y - box.max.y) < eps) return new THREE.Vector3(0, 1, 0);
    if (Math.abs(p.z - box.min.z) < eps) return new THREE.Vector3(0, 0, -1);
    return new THREE.Vector3(0, 0, 1);
  }

  damageRadius(pos, radius, source) {
    for (const e of this.enemies) {
      if (e.dead) continue;
      const d = e.mesh.position.distanceTo(pos);
      if (d < radius) {
        e.takeDamage(120 * (1 - d / radius), false);
      }
    }
    // Jammer / tower blast
    if (this.jammer && this.jammer.active) {
      if (this.jammer.position.distanceTo(pos) < radius + 4) {
        this.game && this.game.onJammerBlast();
      }
    }
    this.spawnExplosionVFX(pos);
  }

  flash(pos, radius) {
    for (const e of this.enemies) {
      if (e.dead) continue;
      if (e.mesh.position.distanceTo(pos) < radius) e.stun(3.0);
    }
    if (this.game) this.game.flashPlayer(pos, radius);
  }

  smoke(pos, radius) {
    this.spawnSmokeVFX(pos, radius);
  }

  spawnExplosionVFX(pos, scale = 1) {
    const mesh = new THREE.Mesh(
      new THREE.SphereGeometry(1, 8, 6),
      new THREE.MeshBasicMaterial({ color: 0xff9900, transparent: true, opacity: 0.85 }),
    );
    mesh.position.copy(pos);
    mesh.scale.setScalar(scale);
    this.scene.add(mesh);
    this.effects.push({ mesh, life: 0.5, max: 0.5, type: 'explosion', scale });
  }

  // Glass / dust / debris burst for breach & impacts (cheap modular shards)
  spawnDebris(pos, kind = 'glass', count = 10) {
    const color = kind === 'glass' ? 0xaaddee : kind === 'dust' ? 0x9b8e7a : 0x555555;
    for (let i = 0; i < count; i++) {
      const s = 0.08 + Math.random() * 0.16;
      const m = new THREE.Mesh(
        new THREE.BoxGeometry(s, s, s),
        new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.8 }),
      );
      m.position.copy(pos);
      m.userData.vel = new THREE.Vector3(
        (Math.random() - 0.5) * 8,
        Math.random() * 6 + 1,
        (Math.random() - 0.5) * 8,
      );
      this.scene.add(m);
      this.effects.push({ mesh: m, life: 0.8 + Math.random() * 0.6, max: 1.4, type: 'debris' });
    }
  }

  spawnSmokeVFX(pos, radius) {
    const mesh = new THREE.Mesh(
      new THREE.SphereGeometry(radius * 0.5, 8, 6),
      new THREE.MeshBasicMaterial({ color: 0x888888, transparent: true, opacity: 0.4 }),
    );
    mesh.position.copy(pos);
    this.scene.add(mesh);
    this.effects.push({ mesh, life: 4.0, max: 4.0, type: 'smoke' });
  }

  addGrenade(g) {
    this.grenades.push(g);
  }

  update(dt) {
    for (const g of this.grenades) {
      g.update(dt, this);
    }
    this.grenades = this.grenades.filter((g) => g.active);
    for (const e of this.effects) {
      e.life -= dt;
      const t = 1 - e.life / e.max;
      if (e.type === 'explosion') {
        const s = (e.scale || 1) * (1 + t * 6);
        e.mesh.scale.setScalar(s);
        e.mesh.material.opacity = Math.max(0, 0.85 * (1 - t));
      } else if (e.type === 'debris') {
        const v = e.mesh.userData.vel;
        v.y -= 12 * dt;
        e.mesh.position.add(v.clone().multiplyScalar(dt));
        e.mesh.rotation.x += dt * 4;
        e.mesh.rotation.y += dt * 3;
        e.mesh.material.opacity = Math.max(0, 0.8 * (1 - e.life / e.max));
      } else {
        e.mesh.scale.setScalar(1 + t * 0.4);
        e.mesh.material.opacity = Math.max(0, 0.4 * (1 - t));
      }
    }
    this.effects = this.effects.filter((e) => {
      if (e.life <= 0) { this.scene.remove(e.mesh); return false; }
      return true;
    });
  }
}

// ---------------------------------------------------------------------------
// Enemy entity & AI squad behaviors
// ---------------------------------------------------------------------------

export class Enemy {
  constructor(world, x, z, behavior = 'cover', tier = 1) {
    this.world = world;
    this.behavior = behavior; // cover | flank | suppress | last-stand
    this.hp = 60 + tier * 15;
    this.maxHp = this.hp;
    this.dead = false;
    this.stunTimer = 0;
    this.fireCooldown = 0;
    this.behaviorTimer = Math.random() * 2;
    this.strafeDir = Math.random() < 0.5 ? -1 : 1;
    this.coverTarget = null;

    // Procedural soldier mesh (modular, low poly)
    const g = new THREE.Group();
    const mat = new THREE.MeshLambertMaterial({ color: 0x4a4a3a });
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.6, 1.1, 0.35), mat);
    body.position.y = 1.0;
    g.add(body);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.22, 6, 5), new THREE.MeshLambertMaterial({ color: 0x8a7a62 }));
    head.position.y = 1.75;
    g.add(head);
    const rifle = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 0.8), new THREE.MeshLambertMaterial({ color: 0x222222 }));
    rifle.position.set(0.35, 1.2, 0.4);
    g.add(rifle);
    g.position.set(x, 0, z);
    world.scene.add(g);
    this.mesh = g;
    world.enemies.push(this);
  }

  takeDamage(dmg) {
    if (this.dead) return;
    this.hp -= dmg;
    if (this.hp <= 0) {
      this.dead = true;
      this.mesh.rotation.z = Math.PI / 2;
      this.mesh.position.y = 0.2;
      this.world.game && this.world.game.acts.onEnemyKilled();
      // chance to drop weapon pickup
      if (Math.random() < 0.35) {
        this.world.game && this.world.game.spawnPickup(this.mesh.position);
      }
    }
  }

  stun(seconds) {
    this.stunTimer = Math.max(this.stunTimer, seconds);
  }

  isDead() { return this.dead; }

  update(dt, player) {
    if (this.dead || this.stunTimer > 0) {
      if (this.stunTimer > 0) this.stunTimer -= dt;
      return;
    }
    const pos = this.mesh.position;
    const toPlayer = player.position.clone().sub(pos);
    const dist = toPlayer.length();
    const dir = toPlayer.clone().normalize();
    this.mesh.rotation.y = Math.atan2(dir.x, dir.z);

    this.behaviorTimer -= dt;
    this.fireCooldown -= dt;

    // Behavior-driven movement
    let move = new THREE.Vector3();
    if (this.behavior === 'cover') {
      if (dist > 35) move.add(dir);
      else if (dist < 12) move.add(dir.clone().negate());
      else move.add(new THREE.Vector3(-dir.z, 0, dir.x).multiplyScalar(this.strafeDir * 0.4));
      if (this.behaviorTimer <= 0) { this.strafeDir *= -1; this.behaviorTimer = 2 + Math.random() * 2; }
    } else if (this.behavior === 'flank') {
      const tangent = new THREE.Vector3(-dir.z, 0, dir.x).multiplyScalar(this.strafeDir);
      move.add(tangent).add(dir.clone().multiplyScalar(dist > 50 ? 0.6 : 0.1));
    } else if (this.behavior === 'suppress') {
      move.add(new THREE.Vector3(-dir.z, 0, dir.x).multiplyScalar(this.strafeDir * 0.25));
      if (dist > 40) move.add(dir);
    } else if (this.behavior === 'last-stand') {
      // hold ground, fire faster
      if (dist > 18) move.add(dir);
    }

    if (move.lengthSq() > 0.001) {
      move.normalize().multiplyScalar((this.behavior === 'last-stand' ? 1.8 : 2.8) * dt);
      const next = pos.clone().add(move);
      // Simple collision avoidance against colliders
      let blocked = false;
      for (const c of this.world.colliders) {
        if (c.box.containsPoint(next.clone().add(new THREE.Vector3(0, 1, 0)))) { blocked = true; break; }
      }
      if (!blocked) pos.copy(next);
    }

    // Fire at player
    if (dist < 80 && this.fireCooldown <= 0) {
      this.fireCooldown = (this.behavior === 'last-stand' ? 0.9 : 1.4) + Math.random() * 0.8;
      const origin = pos.clone().add(new THREE.Vector3(0, 1.4, 0));
      const aim = player.position.clone().add(new THREE.Vector3(0, 1.2, 0)).sub(origin).normalize();
      aim.x += (Math.random() - 0.5) * 0.07;
      aim.y += (Math.random() - 0.5) * 0.05;
      // Raycast to see if blocked
      const hit = this.world.raycastFirst(origin, origin.clone().add(aim.multiplyScalar(80)), { ignore: this });
      if (!hit || hit.type === 'enemy' || hit.type === 'door') {
        player.takeDamage(8 + Math.random() * 6, origin);
      }
    }
  }
}

// ---------------------------------------------------------------------------
// Main Game class
// ---------------------------------------------------------------------------

export class Game {
  constructor() {
    this.storage = storage.load();
    window.GAME_CONFIG.reskin = this.storage.get('reskin');
    this.audio = audio;

    // Renderer (PowerVR GE8300 safe)
    const canvas = document.getElementById('game');
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this._applyGraphics(this.storage.get('graphics'));

    // Scene & camera
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x1a2230); // blackout dusk
    this.scene.fog = new THREE.Fog(0x1a2230, 60, 480);
    this.camera = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.1, 1500);

    // Lights (no shadow maps on Low)
    const hemi = new THREE.HemisphereLight(0x6b7a90, 0x222018, 0.9);
    this.scene.add(hemi);
    const sun = new THREE.DirectionalLight(0xd0b090, 0.7);
    sun.position.set(80, 150, 40);
    this.scene.add(sun);
    this.lights = { hemi, sun };

    // World, combat, HUD, acts
    this.world = new World(this.scene);
    this.world.game = this;
    this.world.objectives[0].onDestroyed = () => {
      this.world.spawnExplosionVFX(this.world.relayTower.position, 2);
      this.audio.explosion(0.6);
      this.acts.onTowerDestroyed();
    };
    this.ui = new UI(this);
    this.combat = new Combat(this.world, this.ui, this.camera);
    this.combat.onHit = () => { this.acts.stats.hits++; };
    this.combat.onKill = () => {};
    this.acts = new ActManager(this);

    // Player state
    this.player = {
      position: new THREE.Vector3(0, 1.7, 0),
      yaw: 0,
      pitch: 0,
      hp: 100,
      maxHp: 100,
      crouch: false,
      lean: 0,
      takeDamage: (dmg, from) => this.damagePlayer(dmg, from),
    };

    this.input = { fire: false, ads: false, crouch: false, grenade: false, interact: false };
    this.lookDelta = { x: 0, y: 0 };
    this.paused = false;
    this.settingsOpen = false;
    this.actText = '';
    this.frameTime = 0;
    this.lastFrame = performance.now();
    this.accumulator = 0;
    this.grenadeCooldown = 0;
    this.interactCooldown = 0;
    this.flashTime = 0;
    this.chopperGunnerActive = false;
    this.grenadeMode = 'frag'; // frag | flash | smoke
    this.calloutText = '';
    this.calloutSpeaker = '';
    this.calloutTime = 0;
    this.blackhawkLift = 0;
    this.jdamStrikes = [];
    this.cameraShake = 0;

    // Optional local GLB model hook (falls back to procedural geometry)
    loadOptionalGLB('player_rifle.glb').then((model) => {
      if (model) this.scene.add(model);
    });

    // Keys / mouse desktop fallback
    this.keys = {};
    this._bindDesktop();

    // Act jump dev toggle button in DOM
    this._initDevControls();

    // Start Act 1
    this.acts.start();
    this.loop();
  }

  _applyGraphics(preset) {
    if (preset === 'Low') {
      this.renderer.shadowMap.enabled = false;
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.0));
    } else if (preset === 'Medium') {
      this.renderer.shadowMap.enabled = true;
      this.renderer.shadowMap.type = THREE.BasicShadowMap;
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.25));
    } else {
      this.renderer.shadowMap.enabled = true;
      this.renderer.shadowMap.type = THREE.PCFShadowMap;
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    }
  }

  _bindDesktop() {
    window.addEventListener('keydown', (e) => {
      this.keys[e.code] = true;
      if (e.code === 'KeyR') this.combat.startReload();
      if (e.code === 'KeyG') this.input.grenade = true;
      if (e.code === 'KeyE') this.input.interact = true;
      if (e.code === 'KeyC') this.input.crouch = !this.input.crouch;
      if (e.code === 'KeyQ') this.input.lean = -1;
      if (e.code === 'KeyF') this.input.lean = 1;
      if (e.code === 'Escape' || e.code === 'KeyP') this.togglePause();
      if (e.code === 'KeyV') this.combat.swapWeapon();
      if (e.code === 'KeyH') this.cycleGrenade();
      if (this.acts.devJump && /^Digit[1-7]$/.test(e.code)) {
        this.acts.jumpTo(Number(e.code.slice(-1)));
      }
    });
    window.addEventListener('keyup', (e) => {
      this.keys[e.code] = false;
      if (e.code === 'KeyQ' || e.code === 'KeyF') this.input.lean = 0;
    });
    window.addEventListener('mousemove', (e) => {
      if (document.pointerLockElement && !this.paused) {
        const s = this.storage.get('sensitivity') * 0.0022;
        this.lookDelta.x += e.movementX * s;
        this.lookDelta.y += (this.storage.get('invertY') ? -e.movementY : e.movementY) * s;
      }
    });
    document.addEventListener('mousedown', (e) => {
      if (!document.pointerLockElement) return;
      if (e.button === 0) this.input.fire = true;
      if (e.button === 2) this.input.ads = true;
    });
    document.addEventListener('mouseup', (e) => {
      if (e.button === 0) this.input.fire = false;
      if (e.button === 2) this.input.ads = false;
    });
    window.addEventListener('contextmenu', (e) => e.preventDefault());
    window.addEventListener('resize', () => {
      this.camera.aspect = window.innerWidth / window.innerHeight;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(window.innerWidth, window.innerHeight);
    });
  }

  _initDevControls() {
    // Fast-QA act-jump debug/dev toggle (accessible via menu and hotkey)
    const devBtn = document.getElementById('devToggle');
    if (devBtn) {
      devBtn.addEventListener('click', () => {
        this.acts.setDevJump(!this.acts.devJump);
        devBtn.textContent = this.acts.devJump ? 'DEV: ON (1-7)' : 'DEV: OFF';
        const bar = document.getElementById('devActs');
        if (bar) bar.style.display = this.acts.devJump ? 'flex' : 'none';
        this.audio.click();
      });
    }
    const settingsBtn = document.getElementById('settingsBtn');
    if (settingsBtn) settingsBtn.addEventListener('click', () => this.openSettings());
    const castEl = document.getElementById('briefCast');
    if (castEl) castEl.textContent = (CAST[window.GAME_CONFIG.reskin] || CAST.Metal).banner;
    document.title = window.GAME_CONFIG.reskin === 'Metal'
      ? 'BLACK TUESDAY - Signal Dead: Metal 0-1'
      : 'BLACK TUESDAY - Signal Dead: Vanguard-1';
  }

  // ---------- act integration callbacks ----------

  showBriefing(show) {
    const el = document.getElementById('briefing');
    if (!el) return;
    el.style.display = show ? 'flex' : 'none';
  }

  skipBriefing() {
    this.showBriefing(false);
    this.acts.state = 'playing';
  }

  cycleGrenade() {
    const modes = ['frag', 'flash', 'smoke'];
    this.grenadeMode = modes[(modes.indexOf(this.grenadeMode) + 1) % modes.length];
    this.audio.click();
  }

  resetRelay() {
    const o = this.world.objectives[0];
    if (!o) return;
    o.hp = 120;
    o.dead = false;
    if (!o.mesh.parent) this.scene.add(o.mesh);
  }

  // Reskin-aware radio callout subtitle (Metal <-> Vanguard-1)
  callout(speaker, text, duration = 4) {
    const cast = CAST[window.GAME_CONFIG.reskin] || CAST.Metal;
    const mapped = { Overlord: cast.callSigns[0], Sandman: cast.callSigns[1], Frost: cast.callSigns[2] }[speaker] || speaker;
    this.calloutSpeaker = mapped;
    this.calloutText = text;
    this.calloutTime = duration;
    this.audio.click();
  }

  spawnSquad({ x, z, count = 3, behavior = 'cover' }) {
    for (let i = 0; i < count; i++) {
      new Enemy(this.world, x + (Math.random() - 0.5) * 16, z + (Math.random() - 0.5) * 16, behavior);
      this.acts.enemiesAlive++;
    }
  }

  spawnReinforcements(delay, behavior) {
    // Handled by act update timers
  }

  spawnCover({ x, z }) {
    const mat = new THREE.MeshLambertMaterial({ color: 0x8a7b5a });
    const barrier = new THREE.Mesh(new THREE.BoxGeometry(6, 1.2, 1.2), mat);
    barrier.position.set(x, 0.6, z);
    this.world.scene.add(barrier);
    this.world.addCollider(barrier, { penetrable: true });
  }

  spawnDoor({ x, z, breakable = true }) {
    // Lobby shell (walls + doorway) for indoor CQB
    const wallMat = new THREE.MeshLambertMaterial({ color: 0x9a9288 });
    const left = new THREE.Mesh(new THREE.BoxGeometry(6, 4, 0.5), wallMat);
    left.position.set(x - 4.25, 2, z);
    const right = new THREE.Mesh(new THREE.BoxGeometry(6, 4, 0.5), wallMat);
    right.position.set(x + 4.25, 2, z);
    const lintel = new THREE.Mesh(new THREE.BoxGeometry(3, 1, 0.5), wallMat);
    lintel.position.set(x, 3.5, z);
    const sideL = new THREE.Mesh(new THREE.BoxGeometry(0.5, 4, 28), wallMat);
    sideL.position.set(x - 7, 2, z - 14);
    const sideR = new THREE.Mesh(new THREE.BoxGeometry(0.5, 4, 28), wallMat);
    sideR.position.set(x + 7, 2, z - 14);
    const back = new THREE.Mesh(new THREE.BoxGeometry(14.5, 4, 0.5), wallMat);
    back.position.set(x, 2, z - 28);
    for (const m of [left, right, lintel, sideL, sideR, back]) {
      this.world.scene.add(m);
      this.world.addCollider(m, { penetrable: true });
    }
    // Stairwell marker glow at the back of the lobby
    const stair = new THREE.Mesh(
      new THREE.BoxGeometry(2.6, 0.1, 2.6),
      new THREE.MeshBasicMaterial({ color: 0x33ff88 }),
    );
    stair.position.set(x, 0.05, z - 22);
    this.world.scene.add(stair);
    this.stairwell = stair;

    const mat = new THREE.MeshLambertMaterial({ color: 0x553322 });
    const door = new THREE.Mesh(new THREE.BoxGeometry(2.5, 3, 0.25), mat);
    door.position.set(x, 1.5, z);
    this.world.scene.add(door);
    const d = { mesh: door, broken: false, breakable };
    this.world.doors.push(d);
    return d;
  }

  spawnJammer({ x, z }) {
    const mat = new THREE.MeshLambertMaterial({ color: 0x333333 });
    const m = new THREE.Mesh(new THREE.BoxGeometry(2, 3, 2), mat);
    m.position.set(x, 33.5, z);
    this.world.scene.add(m);
    this.jammer = { mesh: m, position: m.position, active: true, planted: false };
    this.world.jammer = this.jammer;
  }

  showPlantPrompt(show) {
    const el = document.getElementById('plantPrompt');
    if (el) el.style.display = show ? 'block' : 'none';
  }

  showRadioBanner() {
    const el = document.getElementById('radioBanner');
    if (!el) return;
    const cast = CAST[window.GAME_CONFIG.reskin] || CAST.Metal;
    el.textContent = `${cast.callSigns[0].toUpperCase()} // RADIO LOCK ACQUIRED - STATIC CLEARED`;
    el.style.display = 'block';
    setTimeout(() => { el.style.display = 'none'; }, 3500);
  }

  spawnHelipad() {
    const mat = new THREE.MeshLambertMaterial({ color: 0x444444 });
    const pad = new THREE.Mesh(new THREE.CylinderGeometry(9, 9, 0.3, 16), mat);
    pad.position.set(0, 32.15, -560);
    this.world.scene.add(pad);
    this.helipad = pad;
  }

  spawnBlackhawk() {
    const g = new THREE.Group();
    const body = new THREE.Mesh(new THREE.BoxGeometry(3, 2, 8), new THREE.MeshLambertMaterial({ color: 0x2b3328 }));
    g.add(body);
    const rotor = new THREE.Mesh(new THREE.BoxGeometry(12, 0.1, 0.4), new THREE.MeshLambertMaterial({ color: 0x111111 }));
    rotor.position.y = 1.5;
    g.add(rotor);
    g.position.set(0, 35, -560);
    this.world.scene.add(g);
    this.blackhawk = g;
  }

  startWave(w) {
    const n = 3 + Math.min(w, 5);
    for (let i = 0; i < n; i++) {
      const angle = (i / n) * Math.PI * 2;
      const r = 70;
      const x = Math.cos(angle) * r;
      const z = -560 + Math.sin(angle) * r;
      const e = new Enemy(this.world, x, z, i % 2 ? 'flank' : 'suppress', 2);
      e.mesh.position.y = 32; // rooftop wave
      this.acts.enemiesAlive++;
    }
  }

  enterChopperGunner() {
    this.chopperGunnerActive = true;
    this.scene.background = new THREE.Color(0x101820);
    this.camera.fov = 60;
    this.camera.updateProjectionMatrix();
    this.player.position.set(0, 60, -520);
    this.camera.position.copy(this.player.position);
    this.camera.lookAt(0, 30, -700);
  }

  spawnEnemyChopper({ x, z }) {
    const g = new THREE.Group();
    const body = new THREE.Mesh(new THREE.BoxGeometry(3, 2, 8), new THREE.MeshLambertMaterial({ color: 0x3a2a2a }));
    g.add(body);
    const rotor = new THREE.Mesh(new THREE.BoxGeometry(11, 0.1, 0.3), new THREE.MeshBasicMaterial({ color: 0x111 }));
    rotor.position.y = 1.4;
    g.add(rotor);
    g.position.set(x, 45, z);
    this.world.scene.add(g);
    this.enemyChoppers = this.enemyChoppers || [];
    this.enemyChoppers.push({ mesh: g, hp: 200, dead: false, rotor, strafe: Math.random() < 0.5 ? 1 : -1 });
  }

  spawnHarborVessel({ x, z }) {
    const g = new THREE.Group();
    const hull = new THREE.Mesh(new THREE.BoxGeometry(12, 3, 30), new THREE.MeshLambertMaterial({ color: 0x444444 }));
    g.add(hull);
    g.position.set(x, 1, z);
    this.world.scene.add(g);
    this.harborVessels = this.harborVessels || [];
    this.harborVessels.push({ mesh: g, hp: 300, dead: false });
  }

  updateChopperGunner(dt) {
    // Door-gunner turret aim (yaw/pitch already updated from look input in _update)
    this.player.pitch = Math.max(-0.65, Math.min(0.35, this.player.pitch));
    this.camera.position.copy(this.player.position);
    this.camera.rotation.order = 'YXZ';
    this.camera.rotation.set(this.player.pitch, this.player.yaw, 0);

    // Enemy choppers drift & spin rotors
    for (const c of this.enemyChoppers || []) {
      if (c.dead) continue;
      c.rotor.rotation.y += dt * 28;
      const p = c.mesh.position;
      p.x += c.strafe * 7 * dt;
      if (Math.abs(p.x) > 180) c.strafe *= -1;
      p.y = 45 + Math.sin(performance.now() * 0.001 + p.x) * 2;
    }

    const aimDir = new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion);
    if (this.input.fire && this.combat.canFire()) {
      this.acts.stats.shots++;
      this.combat.fire(this.camera.position.clone().add(aimDir.clone().multiplyScalar(0.8)), aimDir);
      const start = this.camera.position.clone().add(aimDir.clone().multiplyScalar(0.8));
      const end = start.clone().add(aimDir.clone().multiplyScalar(400));
      const ray = new THREE.Ray(start.clone(), aimDir.clone());
      let hitTarget = null;
      let bestD = Infinity;
      let hitPoint = null;

      const targets = [
        ...(this.enemyChoppers || []).filter((t) => !t.dead),
        ...(this.harborVessels || []).filter((t) => !t.dead),
      ];
      for (const t of targets) {
        const box = new THREE.Box3().setFromObject(t.mesh).expandByScalar(1.2);
        const pt = new THREE.Vector3();
        if (ray.intersectBox(box, pt)) {
          const d = pt.distanceTo(start);
          if (d < bestD) { bestD = d; hitTarget = t; hitPoint = pt; }
        }
      }

      if (hitTarget && hitPoint) {
        this.acts.stats.hits++;
        this.combat.feedback.addHit({
          x: (hitPoint.clone().project(this.camera).x * 0.5 + 0.5) * window.innerWidth,
          y: (-hitPoint.clone().project(this.camera).y * 0.5 + 0.5) * window.innerHeight,
        }, false);
        hitTarget.hp -= this.combat.weapon.damage * 3;
        this.world.spawnDebris(hitPoint, 'dust', 5);
        if (hitTarget.hp <= 0) {
          hitTarget.dead = true;
          this.world.scene.remove(hitTarget.mesh);
          this.world.spawnExplosionVFX(hitPoint, 2);
          this.audio.explosion(0.7);
          this.acts.stats.kills++;
          this.audio.killConfirm();
        }
      } else {
        const worldHit = this.world.raycastFirst(start, end);
        if (worldHit) this.world.spawnDebris(worldHit.point, 'dust', 3);
      }
    }
  }

  // Lightning 3-1 JDAM strike cleanup VFX
  launchJDAMStrike() {
    this.callout('FROST', 'Lightning 3-1: JDAM strike away. Stand by for cleanup.', 5);
    this.audio.explosion(0.8);
    const positions = [
      new THREE.Vector3(-60, 2, -190),
      new THREE.Vector3(40, 2, -230),
      new THREE.Vector3(110, 2, -260),
      new THREE.Vector3(-120, 2, -280),
    ];
    positions.forEach((p, i) => {
      setTimeout(() => {
        const beam = new THREE.Mesh(
          new THREE.CylinderGeometry(0.4, 0.4, 120, 6),
          new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9 }),
        );
        beam.position.set(p.x, 60, p.z);
        this.scene.add(beam);
        this.world.effects.push({ mesh: beam, life: 0.35, max: 0.35, type: 'explosion', scale: 1 });
        this.world.spawnExplosionVFX(p, 3);
        this.audio.explosion(0.65);
        this.cameraShake = 0.35;
      }, i * 350);
    });
  }

  spawnPickup(pos) {
    const ids = ['ak47', 'm14', 'mp5', '870'];
    const id = ids[Math.floor(Math.random() * ids.length)];
    this.spawnPickupAt(pos.x, pos.z, id, pos.y);
  }

  spawnPickupAt(x, z, id = 'ak47', y = 0) {
    const mat = new THREE.MeshBasicMaterial({ color: 0xffd700 });
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.2, 0.9), mat);
    mesh.position.set(x, y + 0.3, z);
    this.world.scene.add(mesh);
    this.world.pickups.push({ mesh, weaponId: id });
  }

  showEndHook() {
    const el = document.getElementById('endHook');
    if (!el) return;
    el.style.display = 'flex';
    const s = this.acts.stats;
    const cast = CAST[window.GAME_CONFIG.reskin];
    el.querySelector('.stats').textContent =
      `${cast.banner} | KILLS: ${s.kills} | ACCURACY: ${s.shots ? Math.round((s.hits / s.shots) * 100) : 0}% | TIME: ${Math.round(s.timePlayed)}s`;
  }

  flashPlayer(pos, radius) {
    if (this.player.position.distanceTo(pos) < radius) this.flashTime = 2.5;
  }

  onJammerBlast() {
    if (this.jammer && this.jammer.active) {
      this.jammer.active = false;
      this.world.scene.remove(this.jammer.mesh);
      this.world.jammerTower && this.world.scene.remove(this.world.jammerTower);
      this.acts.onTowerDestroyed();
    }
  }

  damagePlayer(dmg, from) {
    if (this.chopperGunnerActive) return;
    this.player.hp = Math.max(0, this.player.hp - dmg);
    const dir = from.clone().sub(this.player.position);
    this.combat.feedback.takeDamage(new THREE.Vector2(dir.x, dir.z).normalize());
    if (this.player.hp <= 0) {
      // Respawn at last act start for playability
      this.player.hp = this.player.maxHp;
      this.player.position.set(0, 1.7, 0);
      this.audio.warning();
    }
  }

  requestPointerLock() {
    if (this.paused || this.settingsOpen || this.ui.editing || document.pointerLockElement) return;
    const el = document.getElementById('hud') || document.getElementById('game');
    el && el.requestPointerLock && el.requestPointerLock();
  }

  togglePause() {
    this.paused = !this.paused;
    if (this.paused && document.pointerLockElement) document.exitPointerLock();
  }

  openSettings() {
    this.settingsOpen = !this.settingsOpen;
    const el = document.getElementById('settingsPanel');
    if (el) el.style.display = this.settingsOpen ? 'flex' : 'none';
  }

  // ---------- main loop ----------

  loop(now = performance.now()) {
    requestAnimationFrame((t) => this.loop(t));
    const fpsCap = this.storage.get('fpsCap') || 30;
    const interval = 1000 / fpsCap;
    const elapsed = now - this.lastFrame;
    if (elapsed < interval) return;
    const dt = Math.min(elapsed / 1000, 0.05); // cap dt
    this.lastFrame = now;
    this.frameTime = dt;
    this.accumulator += dt;

    if (!this.paused && !this.settingsOpen) {
      this._update(dt);
    }

    this.renderer.render(this.scene, this.camera);
    this.ui.draw(dt);
  }

  _update(dt) {
    this.audio.start();
    const actBar = document.getElementById('actBar');
    if (actBar) actBar.textContent = `ACT ${this.acts.act}/7 - ${this.acts.objectiveText}`;
    const look = this.ui.getLook();
    const move = this.ui.getMove();

    // Desktop look accumulation (mouse uses lookDelta directly)
    if (!this.ui.joystick.active) {
      this.player.yaw += look.x;
      this.player.pitch = Math.max(-1.4, Math.min(1.4, this.player.pitch - look.y));
    } else {
      this.player.yaw += look.x;
      this.player.pitch = Math.max(-1.4, Math.min(1.4, this.player.pitch - look.y));
    }

    if (!this.chopperGunnerActive) this._updatePlayer(dt, move);
    this.combat.isADS = this.input.ads;
    this.combat.update(dt);
    this.world.update(dt);
    this.acts.update(dt);

    for (const e of this.world.enemies) e.update(dt, this.player);
    this.world.enemies = this.world.enemies.filter((e) => {
      if (e.dead) { this.world.scene.remove(e.mesh); return false; }
      return true;
    });

    // Pickup proximity
    for (const p of this.world.pickups) {
      if (p.mesh.position.distanceTo(this.player.position) < 2.2) {
        this.combat.setWeapon(p.weaponId);
        this.combat.ammo.reserve += 30;
        this.world.scene.remove(p.mesh);
      }
    }
    this.world.pickups = this.world.pickups.filter((p) => p.mesh.parent);

    // Interact / Plant / Breach
    this.interactCooldown -= dt;
    if (this.input.interact && this.interactCooldown <= 0) {
      this.interactCooldown = 0.6;
      this._handleInteract();
      this.input.interact = false;
    }

    // Grenade throw (type depends on act / GREN tap cycles)
    this.grenadeCooldown -= dt;
    if (this.input.grenade && this.grenadeCooldown <= 0) {
      this.grenadeCooldown = 1.0;
      const dir = new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion);
      this.combat.throwGrenade(this.camera.position.clone().add(dir.clone().multiplyScalar(0.6)), dir, this.grenadeMode);
      this.input.grenade = false;
    }

    // Flash / 9-bang disorientation fade
    if (this.flashTime > 0) this.flashTime -= dt;
    if (this.calloutTime > 0) this.calloutTime -= dt;
    if (this.cameraShake > 0) this.cameraShake -= dt;

    // Blackhawk lift-off animation after exfil
    if (this.blackhawkLift > 0 && this.blackhawk) {
      this.blackhawkLift -= dt;
      this.blackhawk.position.y += 8 * dt;
      if (this.blackhawk.children[1]) this.blackhawk.children[1].rotation.y += dt * 30;
    }
  }

  _updatePlayer(dt, move) {
    const p = this.player;
    const speed = p.crouch ? 2.8 : this.input.ads ? 3.2 : 5.5;
    const forward = new THREE.Vector3(-Math.sin(p.yaw), 0, -Math.cos(p.yaw));
    const right = new THREE.Vector3(Math.cos(p.yaw), 0, -Math.sin(p.yaw));
    const vel = new THREE.Vector3();
    vel.add(forward.clone().multiplyScalar(-move.y));
    vel.add(right.clone().multiplyScalar(move.x));
    if (this.keys['KeyW']) vel.add(forward);
    if (this.keys['KeyS']) vel.add(forward.clone().negate());
    if (this.keys['KeyA']) vel.add(right.clone().negate());
    if (this.keys['KeyD']) vel.add(right);
    if (vel.lengthSq() > 0) {
      vel.normalize().multiplyScalar(speed * dt);
      const next = p.position.clone().add(vel);
      next.y = this.world.getFloorY(next) + (p.crouch ? 0.95 : 1.7);
      // Collision against colliders
      let blocked = false;
      const testBox = new THREE.Box3().setFromCenterAndSize(next.clone(), new THREE.Vector3(0.6, 1.6, 0.6));
      for (const c of this.world.colliders) {
        if (testBox.intersectsBox(c.box)) { blocked = true; break; }
      }
      if (!blocked) {
        p.position.copy(next);
        if (Math.random() < 0.12) this.audio.footstep();
      }
    }

    p.position.y = this.world.getFloorY(p.position) + (p.crouch ? 0.95 : 1.7);
    this.camera.position.copy(p.position);
    const leanOffset = (this.input.lean || 0) * 0.25;
    this.camera.position.add(new THREE.Vector3(Math.cos(p.yaw) * leanOffset, 0, -Math.sin(p.yaw) * leanOffset));
    this.camera.rotation.order = 'YXZ';
    const shake = this.cameraShake > 0 ? this.cameraShake * 0.06 : 0;
    this.camera.rotation.set(
      p.pitch + this.combat.recoilPitch + (Math.random() - 0.5) * shake,
      p.yaw + this.combat.recoilYaw + (Math.random() - 0.5) * shake,
      -(this.input.lean || 0) * 0.08,
    );
    this.camera.fov = this.input.ads ? 48 : 75;
    this.camera.updateProjectionMatrix();

    // Firing
    if (this.input.fire || this.storage.get('autoFire')) {
      const dir = new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion);
      this.acts.stats.shots++;
      this.combat.fire(this.camera.position.clone().add(dir.clone().multiplyScalar(0.5)), dir);
    }
  }

  _handleInteract() {
    // Jammer plant (Act 4)
    if (this.acts.act === 4 && this.jammer && this.jammer.active && !this.jammer.planted) {
      if (this.player.position.distanceTo(this.jammer.position) < 6) {
        this.jammer.planted = true;
        this.showPlantPrompt(false);
        this.acts.onChargePlanted();
        return;
      }
    }
    // Breachable door (Act 3) - smoke/dust/glass debris
    for (const d of this.world.doors) {
      if (!d.broken && d.mesh.position.distanceTo(this.player.position) < 3.5) {
        d.broken = true;
        this.lobbyDoorBreached = true;
        const pos = d.mesh.position.clone();
        this.world.scene.remove(d.mesh);
        this.world.spawnSmokeVFX(pos, 3);
        this.world.spawnDebris(pos, 'glass', 14);
        this.world.spawnDebris(pos, 'dust', 10);
        this.audio.explosion(0.45);
        this.callout('SANDMAN', 'Door is open! Flash and stack up!', 3);
        return;
      }
    }
    // Blackhawk exfil (Act 5)
    if (this.acts.act === 5 && this.acts.state === 'exfil' && this.blackhawk) {
      if (this.player.position.distanceTo(this.blackhawk.position) < 8) {
        this.callout('OVERLORD', 'Blackhawk has you. Lifting off!', 4);
        this.blackhawkLift = 3.0;
        this.player.position.copy(this.blackhawk.position);
        setTimeout(() => this.acts.nextAct(), 2500);
        return;
      }
    }
    // Briefing skip
    if (this.acts.state === 'briefing') this.skipBriefing();
  }
}

// Boot
window.addEventListener('DOMContentLoaded', () => {
  try {
    window.game = new Game();
  } catch (err) {
    console.error(err);
    const b = document.getElementById('errorBanner');
    if (b) {
      b.textContent = 'GAME BOOT ERROR: ' + (err && err.message ? err.message : String(err));
      b.style.display = 'block';
    }
  }
});
