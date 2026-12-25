/**
 * acts.js - 7-act campaign state machine
 * All acts playable/reachable with a fast-QA act-jump dev toggle.
 * AntiGem: Black Tuesday
 */

export const ACTS = {
  1: { id: 1, name: 'ACT 1 - BLACKOUT BRIEFING', desc: 'Jamming tower on Stock Exchange roof' },
  2: { id: 2, name: 'ACT 2 - STREET PUSH', desc: '~500m Wall Street push, loot-swap weapons' },
  3: { id: 3, name: 'ACT 3 - EXCHANGE BREACH', desc: 'Lobby/stairwell CQB, breachable doors' },
  4: { id: 4, name: 'ACT 4 - JAMMER SABOTAGE', desc: 'Plant charge, countdown, retreat' },
  5: { id: 5, name: 'ACT 5 - ROOFTOP HOLD', desc: '180s 360-degree defense, Blackhawk exfil' },
  6: { id: 6, name: 'ACT 6 - CHOPPER GUNNER', desc: 'Door-gunner vs choppers/harbor vessels' },
  7: { id: 7, name: 'ACT 7 - END HOOK', desc: 'Stats + Oscar II submarine teaser' },
};

export class ActManager {
  constructor(game) {
    this.game = game;
    this.act = 1;
    this.state = 'briefing'; // briefing | playing | objective | complete | failed
    this.timer = 0;
    this.actDuration = 0; // for timed acts
    this.objectiveText = '';
    this.completed = new Set();
    this.devJump = false; // fast QA act-jump
    this.wave = 0;
    this.waveTimer = 0;
    this.enemiesAlive = 0;
    this.stats = {
      kills: 0,
      shots: 0,
      hits: 0,
      damageDealt: 0,
      timePlayed: 0,
    };
    this._actStartTime = 0;
    this._jumpKeyBound = false;
    this.holdDuration = 180; // configurable for QA; 180s default
    this.strikeLaunched = false;
    this.briefingSeen = false;
  }

  // ---------- public API ----------

  setDevJump(enabled) {
    this.devJump = enabled;
  }

  // QA-configurable rooftop hold timer (seconds)
  setHoldDuration(seconds) {
    this.holdDuration = Math.max(5, Math.min(600, Number(seconds) || 180));
  }

  start() {
    this._startAct(this.act);
  }

  nextAct() {
    if (this.act >= 7) return;
    this.completed.add(this.act);
    this.act++;
    this._startAct(this.act);
  }

  jumpTo(actId) {
    if (actId < 1 || actId > 7) return;
    this.completed = new Set();
    for (let a = 1; a < actId; a++) this.completed.add(a);
    this.act = actId;
    this._startAct(this.act);
  }

  // called each frame
  update(dt) {
    this.timer += dt;
    this.stats.timePlayed += dt;

    switch (this.act) {
      case 1: this._updateAct1(dt); break;
      case 2: this._updateAct2(dt); break;
      case 3: this._updateAct3(dt); break;
      case 4: this._updateAct4(dt); break;
      case 5: this._updateAct5(dt); break;
      case 6: this._updateAct6(dt); break;
      case 7: this._updateAct7(dt); break;
    }
  }

  // ---------- act starters ----------

  _startAct(act) {
    this.state = 'playing';
    this.timer = 0;
    this.actDuration = 0;
    this.wave = 0;
    this.enemiesAlive = 0;
    this._actStartTime = performance.now();
    const game = this.game;

    switch (act) {
      case 1:
        game.resetRelay && game.resetRelay();
        this.state = 'briefing';
        this.objectiveText = 'BRIEFING: Comms blacked out. Destroy the jamming tower on the Stock Exchange roof.';
        game.actText = this.objectiveText;
        game.audio && game.audio.warning();
        game.callout('OVERLORD', 'Air support and GPS are dead. Take the roof jamming tower.', 5);
        game.showBriefing(true);
        break;
      case 2:
        this.objectiveText = 'Push up Wall Street. Clear enemy squads. Loot-swap weapons as needed.';
        game.actText = this.objectiveText;
        game.callout('SANDMAN', 'Movement on Wall Street. Stay behind cover, swap weapons off the dead.', 5);
        game.grenadeMode = 'flash'; // 9-bang stun available for CQB push
        game.spawnSquad({ x: 180, z: -40, count: 4, behavior: 'cover' });
        game.spawnSquad({ x: 320, z: -90, count: 4, behavior: 'flank' });
        game.spawnCover({ x: 150, z: -30 });
        game.spawnCover({ x: 300, z: -80 });
        game.spawnPickupAt(120, -25, 'ak47');
        game.spawnPickupAt(260, -70, 'mp5');
        game.spawnPickupAt(380, -100, 'm14');
        game.spawnPickupAt(0, -340, 'rpg');
        break;
      case 3:
        this.objectiveText = 'Breach the lobby. Ascend to the roof. CQB - watch corners.';
        game.actText = this.objectiveText;
        game.callout('SANDMAN', 'Breaching the lobby. Flash and go. Watch the stairwell.', 5);
        game.grenadeMode = 'flash';
        game.player.position.set(0, 1.7, 25);
        game.lobbyDoorBreached = false;
        game.spawnDoor({ x: 0, z: 0, breakable: true });
        game.spawnCover({ x: -5, z: 12 });
        game.spawnSquad({ x: 0, z: -14, count: 3, behavior: 'cover' });
        game.spawnReinforcements(12, 'staggered');
        break;
      case 4:
        this.objectiveText = 'Plant charge on jammer hardware. Retreat before blast.';
        game.actText = this.objectiveText;
        game.callout('FROST', 'Charge is live. Plant on the hardware and get clear of the blast radius.', 5);
        game.player.position.set(0, 33.7, -520);
        this.actDuration = 45; // 45s to plant + retreat
        game.spawnJammer({ x: 0, z: -560 });
        game.showPlantPrompt(true);
        break;
      case 5:
        this.objectiveText = `Hold the roof for ${this.holdDuration}s. Blackhawk extraction at the helipad.`;
        game.actText = this.objectiveText;
        game.callout('OVERLORD', `Hold the roof ${this.holdDuration} seconds. Blackhawk inbound on exfil.`, 5);
        game.player.position.set(0, 33.7, -550);
        this.actDuration = this.holdDuration;
        game.spawnHelipad();
        game.spawnPickupAt(8, -545, 'rpg', 32);
        game.startWave(1);
        break;
      case 6:
        this.objectiveText = 'Door-gunner: destroy enemy choppers and harbor vessels.';
        game.actText = this.objectiveText;
        game.callout('FROST', 'Lightning 3-1 is inbound. Clear the harbor for JDAM strike!', 5);
        game.enterChopperGunner();
        game.spawnEnemyChopper({ x: 120, z: -200 });
        game.spawnEnemyChopper({ x: -140, z: -240 });
        game.spawnHarborVessel({ x: -80, z: -180 });
        game.spawnHarborVessel({ x: 90, z: -210 });
        this.strikeLaunched = false;
        break;
      case 7:
        this.objectiveText = 'Mission complete. Teaser: Oscar II submarine, SEAL link-up, Brooklyn Battery Tunnel.';
        game.actText = this.objectiveText;
        game.callout('OVERLORD', 'Comms clean. Next phase: Oscar II, SEAL link-up, Brooklyn Battery Tunnel.', 6);
        game.showEndHook();
        break;
    }

    game.audio && game.audio.objective();
  }

  // ---------- act updates ----------

  _updateAct1(dt) {
    // Briefing: wait for player to acknowledge (skip via interact or dev jump)
    if (this.state === 'briefing') return;
    // Move to act 2 when tower destroyed (handled by combat callback)
  }

  _updateAct2(dt) {
    // Street push: reinforce squads over time
    this.waveTimer += dt;
    if (this.waveTimer > 25 && this.enemiesAlive < 6) {
      this.waveTimer = 0;
      const x = (Math.random() - 0.5) * 12;
      const z = Math.max(-500, this.game.player.position.z - 80);
      this.game.spawnSquad({ x, z, count: 3, behavior: 'suppress' });
    }
    // Reach the Stock Exchange facade to advance
    const remaining = Math.max(0, Math.round(this.game.player.position.z + 490));
    this.objectiveText = `WALL STREET PUSH - ${remaining}m TO STOCK EXCHANGE. Clear squads, loot weapons.`;
    this.game.actText = this.objectiveText;
    if (this.game.player.position.z <= -490) {
      this.objectiveText = 'Stock Exchange reached. Breaching lobby.';
      this.game.actText = this.objectiveText;
      this.game.audio.objective();
      this.nextAct();
    }
  }

  _updateAct3(dt) {
    // Indoor CQB: staggered reinforcements
    this.waveTimer += dt;
    if (this.waveTimer > 18 && this.enemiesAlive < 5) {
      this.waveTimer = 0;
      this.game.spawnSquad({ x: (Math.random() - 0.5) * 8, z: -6 - Math.random() * 16, count: 2, behavior: 'last-stand' });
    }
    this.objectiveText = this.game.lobbyDoorBreached
      ? 'Lobby breached. Push through the stairwell to the roof.'
      : 'Breach the lobby door [USE], then ascend the stairwell.';
    this.game.actText = this.objectiveText;
    if (this.game.lobbyDoorBreached && this.game.player.position.z <= -18) {
      this.objectiveText = 'Stairwell cleared. Ascending to jammer roof.';
      this.game.actText = this.objectiveText;
      this.game.audio.objective();
      this.nextAct();
    }
  }

  _updateAct4(dt) {
    // Countdown + blast-radius retreat
    if (this.actDuration > 0) {
      this.actDuration -= dt;
      if (this.actDuration <= 0 && !this.jammerPlanted) {
        // failed - too slow
        this.objectiveText = 'Charge timer expired - retrying sabotage...';
        this.game.actText = this.objectiveText;
        this.game.audio && this.game.audio.warning();
        setTimeout(() => this.jumpTo(4), 1200);
      }
    }
  }

  _updateAct5(dt) {
    // Rooftop hold waves (360-degree)
    if (this.actDuration > 0) {
      this.actDuration -= dt;
      if (this.game.ui) this.game.ui.holdTimer = Math.max(0, this.actDuration);
    }
    this.waveTimer += dt;
    if (this.waveTimer > 14 && this.enemiesAlive < 8 && this.state === 'playing') {
      this.waveTimer = 0;
      this.wave++;
      this.game.startWave(this.wave);
    }
    if (this.actDuration <= 0 && this.state === 'playing') {
      this.state = 'exfil';
      this.objectiveText = 'Time up - sprint to the Blackhawk helipad!';
      this.game.actText = this.objectiveText;
      this.game.callout('OVERLORD', 'Hold complete. Blackhawk on final, get to the helipad!', 5);
      this.game.spawnBlackhawk();
    }
  }

  _updateAct6(dt) {
    // Door-gunner rail shooter + Lightning 3-1 JDAM cleanup
    if (this.game.chopperGunnerActive) {
      this.game.updateChopperGunner(dt);
      const remaining = (this.game.enemyChoppers || []).filter((t) => !t.dead).length
        + (this.game.harborVessels || []).filter((t) => !t.dead).length;
      if (remaining === 0 && !this.strikeLaunched) {
        this.strikeLaunched = true;
        this.game.launchJDAMStrike();
        setTimeout(() => this.nextAct(), 3500);
      }
    }
  }

  _updateAct7(dt) {
    // End hook - just display
  }

  // ---------- combat callbacks ----------

  onTowerDestroyed() {
    if (this.act === 1) {
      this.objectiveText = 'Jamming tower destroyed. Comms restored.';
      this.game.actText = this.objectiveText;
      this.game.audio && this.game.audio.objective();
      setTimeout(() => this.nextAct(), 1500);
    }
  }

  onChargePlanted() {
    if (this.act === 4) {
      this.jammerPlanted = true;
      this.objectiveText = 'CHARGE PLANTED - 8s. RETREAT FROM BLAST RADIUS!';
      this.game.actText = this.objectiveText;
      this.game.callout('FROST', 'Charge set! Move clear of the blast radius!', 5);
      this.actDuration = 8; // 8s retreat
      this.game.audio && this.game.audio.warning();
      setTimeout(() => {
        this.game.audio && this.game.audio.explosion(0.75);
        this.game.onJammerBlast();
        this.objectiveText = 'Jammer silenced. Overlord radio lock acquired.';
        this.game.actText = this.objectiveText;
        this.game.callout('OVERLORD', 'Radio lock confirmed. Static cleared. Moving to rooftop exfil.', 6);
        this.game.showRadioBanner && this.game.showRadioBanner();
        this.game.audio && this.game.audio.objective();
        setTimeout(() => this.nextAct(), 2500);
      }, 8000);
    }
  }

  onEnemyKilled() {
    this.stats.kills++;
    this.enemiesAlive = Math.max(0, this.enemiesAlive - 1);
  }

  onWaveComplete() {
    if (this.act === 5 && this.actDuration > 0) {
      // wave cleared, wait for next
    }
  }

  // ---------- debug dev jump UI hint ----------

  devHint() {
    return this.devJump ? 'DEV: Press 1-7 to jump acts' : '';
  }
}
