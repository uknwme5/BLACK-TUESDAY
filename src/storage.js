/**
 * storage.js - Persistent settings & HUD layout via localStorage
 * AntiGem: Black Tuesday
 */

const STORAGE_KEY = 'blacktuesday_settings';
const LAYOUT_KEY = 'blacktuesday_hud_layout';

const DEFAULT_SETTINGS = {
  audioVolume: 0.8,
  sensitivity: 1.0,
  fpsCap: 30, // 25 / 30 / 40 / 60
  graphics: 'Medium', // Low / Medium / High
  reskin: 'Metal', // Metal (Overlord/Sandman/Frost) <-> Vanguard-1 (Atlas/Rao-Kovacs/Rook)
  invertY: false,
  autoFire: false,
  hudScale: 1.0,
};

const DEFAULT_LAYOUT = {
  // Button positions are normalized 0..1 within the HUD canvas (x = right, y = bottom)
  fire: { x: 0.88, y: 0.92, w: 0.10, h: 0.10 },
  ads: { x: 0.76, y: 0.92, w: 0.09, h: 0.09 },
  reload: { x: 0.12, y: 0.92, w: 0.10, h: 0.10 },
  crouch: { x: 0.03, y: 0.92, w: 0.08, h: 0.08 },
  peek: { x: 0.03, y: 0.82, w: 0.08, h: 0.08 },
  grenade: { x: 0.13, y: 0.82, w: 0.09, h: 0.09 },
  grenMode: { x: 0.23, y: 0.82, w: 0.10, h: 0.09 },
  interact: { x: 0.88, y: 0.82, w: 0.10, h: 0.10 },
  pause: { x: 0.94, y: 0.04, w: 0.06, h: 0.06 },
};

export class Storage {
  constructor() {
    this.settings = { ...DEFAULT_SETTINGS };
    this.layout = { ...DEFAULT_LAYOUT };
    this._loaded = false;
  }

  load() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        this.settings = { ...DEFAULT_SETTINGS, ...parsed };
      }
      const lay = localStorage.getItem(LAYOUT_KEY);
      if (lay) {
        const parsed = JSON.parse(lay);
        this.layout = { ...DEFAULT_LAYOUT, ...parsed };
      }
    } catch (e) {
      console.warn('[storage] load failed', e);
    }
    this._loaded = true;
    return this;
  }

  save() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.settings));
      localStorage.setItem(LAYOUT_KEY, JSON.stringify(this.layout));
    } catch (e) {
      console.warn('[storage] save failed', e);
    }
  }

  get(key) {
    return this.settings[key];
  }

  set(key, value) {
    this.settings[key] = value;
    this.save();
  }

  getLayout() {
    return this.layout;
  }

  setLayout(layout) {
    this.layout = { ...this.layout, ...layout };
    this.save();
  }

  resetLayout() {
    this.layout = { ...DEFAULT_LAYOUT };
    this.save();
  }
}

export const storage = new Storage();
