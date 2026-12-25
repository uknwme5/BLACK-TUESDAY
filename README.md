# BLACK TUESDAY

A playable 3D tactical FPS built with HTML5, ES Module Three.js, and Web Audio API synthesis.
Reskin-ready as **Signal Dead / Vanguard-1** via the Settings menu.

Setting: Lower Manhattan / Wall Street, NYC (Financial District, Stock Exchange, harbor backdrop).
Tone: Urban counter-invasion, blackout comms, CQB -> rooftop hold -> aerial support payoff.

## Run locally

Serve the folder over HTTP (ES modules require a server, not `file://`):

```bash
cd black-tuesday-web
python3 -m http.server 8000
```

Then open `http://localhost:8000/` in a browser.
For LAN mobile testing on Vivo T2x 5G, open `http://<your-computer-ip>:8000/` on the phone.

No build step, no npm install, no external network dependencies. `vendor/three.module.js` is bundled locally.
`assets/` is reserved for optional local `.glb` models with automatic procedural fallback.

## Controls

### Mobile / Touch
- **Left joystick zone** (bottom-left): move
- **Right look zone** (bottom-right): drag to aim
- **HUD buttons**: FIRE, ADS, RELOAD, CROUCH, LEAN (peek), GREN, USE (interact/plant), `||` pause
- **HUD EDIT** button (top-left): drag buttons to reposition, saved in `localStorage`. Tap again to save.

### Desktop
- `WASD`: move · Mouse: look (click canvas for pointer lock)
- Left click: fire · Right click: ADS · `R`: reload · `G`: frag grenade
- `E`: interact / plant / breach · `C`: crouch · `Q`/`F`: peek/lean · `V`: swap weapon
- `Esc`/`P`: pause · `1`-`7`: act jump when **DEV: ON**

## Campaign (7 Acts)
1. **Cold Open & Blackout Briefing** — skippable briefing; jamming kills air support/GPS/radio. Destroy Stock Exchange roof jamming tower.
2. **Street Push & Urban Attrition** — ~500m Wall Street push, cover/barricades, enemy squads (cover/flank/suppress/last-stand), loot-swap weapons, ammo scarcity, flashbang/9-bang stun.
3. **Stock Exchange Breach & Ascent** — lobby/stairwell CQB, breachable doors, smoke/dust/glass particles, Sandman callouts, staggered reinforcements.
4. **Jammer Sabotage** — plant charge, countdown, blast-radius retreat, explosion, static clears, Overlord radio lock.
5. **3-Minute Rooftop Hold & Exfil** — 360-degree defense waves, Blackhawk extraction sprint & lift-off (180s default; configurable timer for QA via `acts.actDuration`).
6. **Chopper Gunner & Strike Climax** — door-gunner camera vs enemy choppers/harbor vessels + Lightning 3-1 JDAM strike cleanup VFX.
7. **End Hook** — mission stats + Act 2 teaser (Oscar II submarine, SEAL link-up, Brooklyn Battery Tunnel).

## Settings
Audio volume, look sensitivity, FPS cap targets (25 / 30 / 40 / 60), Graphics presets (Low / Medium / High), and Metal <-> Vanguard-1 reskin toggle.

## PowerVR GE8300 / Mobile Safety
- Renderer pixelRatio capped at `Math.min(window.devicePixelRatio || 1, 1.5)` (1.0 on Low, 1.25 on Medium).
- Shadows OFF on Low, basic/capped on Medium/High.
- Procedural canvas textures + clean modular Three.js geometry.
- Local `./assets/*.glb` optional loader with automatic procedural fallback.

## Fast-QA Act Jump
Tap **DEV: OFF** to enable **DEV: ON**, then press `1`-`7` on desktop to jump to any act. On touch, use `game.acts.jumpTo(n)` in the console.

## Project Files
- `index.html` — entry point, import map, overlays, settings UI
- `src/main.js` — Three.js renderer, world geometry, player, enemy AI, game loop
- `src/acts.js` — 7-act campaign state machine
- `src/combat.js` — weapons, ballistics, penetration/ricochet, grenades, hit feedback
- `src/audio.js` — Web Audio API synthesis
- `src/ui.js` — HUD, multi-touch controls, HUD editor
- `src/storage.js` — localStorage settings & HUD layout
- `vendor/three.module.js` — bundled Three.js ES module
