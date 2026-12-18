import * as THREE from 'three';
import { ICONS } from './icons.js';
import { TERRAINS, TERRAIN_BY_ID, seedFor, WORLD_HALF } from '../game/terrains.js';
import { VEHICLES, VEHICLE_BY_ID, LIVERIES } from '../vehicles/vehicleData.js';
import { formatTime, clamp, clamp01, lerp } from '../core/util.js';
import { QUALITY_PRESETS } from '../core/settings.js';

const MAX_STARS = TERRAINS.length * 3;

function terrainGlyph(id) {
  if (id === 'pine') return `<svg viewBox="0 0 48 32"><path d="M4 28 15 8l5 8 6-11 12 23Z" fill="currentColor" opacity=".9"/><path d="M30 12l3-6 3 6-3 2Z" fill="#fff" opacity=".65"/></svg>`;
  if (id === 'canyon') return `<svg viewBox="0 0 48 32"><path d="M2 28V18h8v-6h7v-5h11v5h5v6h5v-4h6v14Z" fill="currentColor" opacity=".9"/><path d="M10 26h28M14 22h22M4 29h40" stroke="#0b1110" stroke-opacity=".35" stroke-width="2"/></svg>`;
  if (id === 'dune') return `<svg viewBox="0 0 48 32"><path d="M2 28c6-12 14-14 22-4 8-14 16-12 22 4Z" fill="currentColor" opacity=".9"/><path d="M20 28c6-9 11-9 17-2" stroke="#0b1110" stroke-opacity=".3" fill="none" stroke-width="2"/></svg>`;
  if (id === 'mire') return `<svg viewBox="0 0 48 32"><path d="M24 3c5 7 9 11 9 16a9 9 0 0 1-18 0c0-5 4-9 9-16Z" fill="currentColor" opacity=".9"/><path d="M6 27c4-3 7 3 11 0s7 3 11 0 7 3 11 0 6 2 9 0" stroke="currentColor" fill="none" stroke-width="2.4" stroke-linecap="round"/></svg>`;
  if (id === 'stair') return `<svg viewBox="0 0 48 32"><path d="M2 29v-4h8v-6h8v-6h8V9h8V5h11v24Z" fill="currentColor" opacity=".9"/><path d="M10 25h6M18 19h6M26 13h6M34 8h7" stroke="#0b1110" stroke-opacity=".32" stroke-width="2" stroke-linecap="round"/><path d="M38 5l3-3 3 3-3 1.5Z" fill="#fff" opacity=".65"/></svg>`;
  if (id === 'slough') return `<svg viewBox="0 0 48 32"><path d="M2 26c5-4 9 3 14-1s9 3 14-1 9 3 14 0v6H2Z" fill="currentColor" opacity=".9"/><path d="M14 22V6m0 5l5-5m-5 9l-5-6M34 22V12m0 3l4-4m-4 7l-4-5" stroke="currentColor" fill="none" stroke-width="2.2" stroke-linecap="round"/><circle cx="24" cy="13" r="2.3" fill="currentColor" opacity=".65"/></svg>`;
  return `<svg viewBox="0 0 48 32"><path d="M4 29 20 7l6 10 4-5 14 17Z" fill="currentColor" opacity=".9"/><path d="M20 7l4 7-3 4-4-4Z" fill="#ff7a45"/><path d="M29 20c1 3 3 4 4 7h-8c0-3 3-4 4-7Z" fill="#ffcf6b"/></svg>`;
}

const SETTING_LABELS = { low: 'Low', medium: 'Medium', high: 'High', ultra: 'Ultra', off: 'Off', chase: 'Chase', close: 'Close', hood: 'Hood', kmh: 'KM/H', mph: 'MPH' };
const fmt = {
  pct: (v) => Math.round(v * 100) + '%',
  pctRaw: (v) => Math.round(v) + '%',
  deg: (v) => Math.round(v) + '°',
  x: (v) => Number(v).toFixed(2) + '×',
};

export class UI {
  constructor(store, game) {
    this.store = store;
    this.game = game;
    this.root = document.getElementById('ui');
    this.modal = null;
    this.settingsTab = 'graphics';
    this.mode = 'expedition';
    this.toasts = [];
    this._toastSeq = 0;
    this._mmKey = null;
    this._mmBase = null;
    this._hud = {};
    this._hudInit = false;
    this._hudLast = {};
    this._resTimers = [];
    this._loadingTimer = null;
    this._resetProgressArmed = false;
    this._resetProgressTimer = null;
    this._proj = new THREE.Vector3();
    this._projCS = new THREE.Vector3();
    this._buildShell();
    this._bind();
  }

  // ── Shell ───────────────────────────────────────────────────────────────────
  _buildShell() {
    const ellipse = 'M110 108 A84 84 0 0 1 110 108';
    this.root.innerHTML = `
      <div id="loading" class="loading">
        <div class="loading-inner">
          <div class="loading-logo">${ICONS.logo}</div>
          <div class="loading-title">TRAILFORGE</div>
          <div class="loading-sub" id="loading-sub">Saddling up…</div>
          <div class="loading-bar"><i></i></div>
          <div class="loading-tip">PROCEDURAL TERRAIN · SEVEN BIOMES · FIVE RIGS · FIVE ENGINES</div>
        </div>
      </div>

      <section id="menu" class="screen menu hidden">
        <header class="topbar">
          <div class="brand">
            <span class="brand-mark">${ICONS.logo}</span>
            <span class="brand-text"><b>TRAILFORGE</b><small>OFFROAD EXPEDITIONS</small></span>
          </div>
          <div class="topbar-right">
            <div class="star-chip" title="Stars earned"><span class="star-chip-ico">${ICONS.star}</span><b id="menu-stars" class="mono">0</b><span class="mono">/ ${MAX_STARS}</span></div>
            <button class="icon-btn" data-action="guide" aria-label="Field guide" title="Field guide">${ICONS.book}</button>
            <button class="icon-btn" data-action="settings" aria-label="Settings" title="Settings">${ICONS.settings}</button>
          </div>
        </header>
        <div class="menu-veil"></div>
        <main class="menu-main">
          <div class="menu-left">
            <div class="eyebrow menu-eyebrow"><span id="menu-terrain-num">EXPEDITION 01 / 05</span><i></i><span id="menu-difficulty">EASY</span></div>
            <h1 class="terrain-title" id="menu-terrain-name">Pine Ridge</h1>
            <div class="terrain-region" id="menu-terrain-region">Alpine Passage</div>
            <p class="terrain-desc" id="menu-terrain-desc"></p>
            <div class="chip-row" id="menu-conditions"></div>
            <div class="panel objectives-panel" id="menu-objectives-panel">
              <div class="panel-head"><span>EXPEDITION GOALS</span><span class="mono dim" id="menu-best-label">NO RECORD YET</span></div>
              <div id="menu-objectives"></div>
            </div>
            <div class="mode-row">
              <div class="segmented" role="tablist" aria-label="Game mode">
                <button data-action="set-mode" data-mode="expedition" class="active" id="mode-expedition">Expedition</button>
                <button data-action="set-mode" data-mode="freeroam" id="mode-freeroam">Free Roam</button>
              </div>
              <div class="route-meta mono" id="menu-route-meta">SEED 4821 · ROUTE 1/4</div>
            </div>
            <div class="cta-row">
              <button class="btn btn-primary btn-xl" data-action="start" id="btn-start"><span id="btn-start-label">START EXPEDITION</span>${ICONS.arrow}</button>
              <button class="btn btn-ghost btn-xl" data-action="new-route" title="Generate a new route layout for this biome">${ICONS.shuffle}<span>NEW ROUTE</span></button>
            </div>
            <div class="terrain-strip" id="terrain-strip" role="tablist" aria-label="Terrain"></div>
          </div>
          <div class="menu-right">
            <div class="rig-card panel" id="rig-card">
              <div class="rig-top"><span class="eyebrow">YOUR RIG <b class="mono" id="rig-index">1 / 5</b></span><button class="text-btn" data-action="garage">GARAGE ${ICONS.arrow}</button></div>
              <div class="rig-name-row">
                <button class="round-btn" data-action="prev-vehicle" aria-label="Previous vehicle">${ICONS.chevronL}</button>
                <div class="rig-title"><h3 id="rig-name">Trail Scout X4</h3><span id="rig-class">Overland Pickup · 4×4</span><span class="rig-trait" id="rig-trait">Balanced all-rounder</span></div>
                <button class="round-btn" data-action="next-vehicle" aria-label="Next vehicle">${ICONS.chevronR}</button>
              </div>
              <div class="rig-stats" id="rig-stats"></div>
              <div class="rig-foot"><span class="livery-dot" id="rig-livery-dot"></span><span id="rig-livery-name">Factory livery</span><button class="text-btn subtle" data-action="garage">CHANGE</button></div>
            </div>
            <div class="key-hints"><span><kbd>←</kbd><kbd>→</kbd> Terrain</span><span><kbd>Q</kbd><kbd>E</kbd> Rig</span><span><kbd>Enter</kbd> Start</span></div>
          </div>
        </main>
        <div class="orbit-hint">DRAG TO ORBIT · SCROLL TO ZOOM</div>
      </section>

      <section id="hud" class="hud hidden">
        <div class="hud-top">
          <div class="hud-mission glass">
            <div class="hud-terrain-row"><span class="eyebrow" id="hud-terrain-name">PINE RIDGE</span><span class="mode-pill" id="hud-mode">EXPEDITION</span></div>
            <div class="hud-target-line"><span id="hud-target-label">CHECKPOINT 01</span><span class="mono" id="hud-target-dist">0 m</span></div>
            <div class="hud-progress" id="hud-progress"></div>
          </div>
          <div class="hud-timer glass">
            <div class="hud-timer-main mono" id="hud-timer">00:00.0</div>
            <div class="hud-timer-sub" id="hud-timer-sub">DRIVE TO START THE CLOCK</div>
            <div class="hud-stars" id="hud-stars"><span>${ICONS.star}</span><span>${ICONS.star}</span><span>${ICONS.star}</span></div>
            <div class="hud-style"><span>STYLE</span><b class="mono" id="hud-style">0</b></div>
          </div>
          <div class="hud-map glass" id="hud-map-wrap">
            <canvas id="minimap" width="440" height="440"></canvas>
            <div class="hud-map-n">N</div>
            <div class="hud-cache-chip">${ICONS.cube}<b class="mono" id="hud-caches">0/3</b><span>CACHES</span></div>
          </div>
        </div>
        <div id="target-marker" class="target-marker hidden"><span class="tm-arrow"></span><span class="tm-text mono" id="tm-text">CP 01</span></div>
        <div id="air-widget" class="air-widget hidden">AIR <b class="mono" id="air-time">0.0</b>s</div>
        <div class="hud-bottom">
          <div class="hud-left">
          <div class="hud-integrity glass" id="hud-integrity">
            <span class="hi-label">${ICONS.shield}INTEGRITY</span>
            <div class="hi-bar"><i id="hud-integrity-fill"></i></div>
            <b class="mono" id="hud-integrity-val">100%</b>
          </div>
          <div class="speedo glass">
            <svg viewBox="0 0 220 190" id="speedo-svg">
              <path d="${this._arcPath(110, 104, 82, 140, 400)}" class="speedo-track" pathLength="100" />
              <path d="${this._arcPath(110, 104, 82, 140, 400)}" class="speedo-fill" id="speedo-fill" pathLength="100" stroke-dasharray="100" stroke-dashoffset="100" />
              <g id="speedo-ticks"></g>
            </svg>
            <div class="speedo-readout"><span id="hud-speed" class="mono">0</span><span class="speedo-unit" id="hud-unit">KM/H</span></div>
            <div class="speedo-gear"><span class="gear-pill mono" id="hud-gear">N</span><span class="low-badge hidden" id="hud-low">LOW RANGE</span></div>
          </div>
          </div>
          <div class="hud-vehicle glass">
            <div class="hud-vehicle-name"><span class="eyebrow">RIG</span><b id="hud-vehicle-name">Trail Scout X4</b></div>
            <div class="hud-hints">
              <span><kbd>R</kbd> Recover</span><span><kbd>C</kbd> Camera</span><span><kbd>Esc</kbd> Pause</span><span><kbd>H</kbd> Horn</span>
            </div>
          </div>
        </div>
        <div id="touch-controls" aria-hidden="true">
          <div class="touch-steer"><button data-touch="left">${ICONS.chevronL}</button><button data-touch="right">${ICONS.chevronR}</button></div>
          <div class="touch-pedals"><button class="small" data-touch="lowRange">LOW</button><button class="small" data-touch="handbrake">HB</button><button class="small" data-touch="reset">REC</button><button data-touch="brake">BRK</button><button class="gas" data-touch="throttle">GO</button></div>
        </div>
        <div id="fps" class="fps mono hidden">60 FPS</div>
      </section>

      <div id="pause" class="overlay hidden"></div>
      <div id="results" class="overlay hidden"></div>
      <div id="modal-root" class="modal-root hidden"></div>
      <div id="toasts" class="toasts" aria-live="polite"></div>
      <div id="fatal" class="fatal hidden"></div>
    `;
    this._buildSpeedoTicks();
  }

  _arcPath(cx, cy, r, startDeg, endDeg) {
    const p = (deg) => { const a = (deg - 90) * Math.PI / 180; return [cx + r * Math.cos(a), cy + r * Math.sin(a)]; };
    const [x1, y1] = p(startDeg), [x2, y2] = p(endDeg);
    const large = endDeg - startDeg > 180 ? 1 : 0;
    return `M ${x1.toFixed(2)} ${y1.toFixed(2)} A ${r} ${r} 0 ${large} 1 ${x2.toFixed(2)} ${y2.toFixed(2)}`;
  }

  _buildSpeedoTicks() {
    const g = this.root.querySelector('#speedo-ticks');
    if (!g) return;
    let html = '';
    for (let i = 0; i <= 20; i++) {
      const deg = 140 + (i / 20) * 260;
      const a = (deg - 90) * Math.PI / 180;
      const major = i % 2 === 0;
      const r1 = 82, r2 = major ? 72 : 76;
      const x1 = 110 + Math.cos(a) * r1, y1 = 104 + Math.sin(a) * r1;
      const x2 = 110 + Math.cos(a) * r2, y2 = 104 + Math.sin(a) * r2;
      html += `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" class="tick ${major ? 'major' : ''}"/>`;
      if (major && i % 4 === 0) {
        const r3 = 62;
        html += `<text x="${(110 + Math.cos(a) * r3).toFixed(1)}" y="${(104 + Math.sin(a) * r3 + 3).toFixed(1)}" text-anchor="middle" class="tick-label">${(i / 20) * 200}</text>`;
      }
    }
    g.innerHTML = html;
  }

  _bind() {
    // Click delegation.
    this.root.addEventListener('click', (e) => {
      const el = e.target.closest('[data-action]');
      if (!el) return;
      const action = el.dataset.action;
      this._handleAction(action, el, e);
    });
    // Range slider input (no re-render: keeps drag smooth).
    this.root.addEventListener('input', (e) => {
      const inp = e.target.closest('input[data-range]');
      if (!inp) return;
      const key = inp.dataset.range;
      const val = parseFloat(inp.value);
      this.game.updateSettings({ [key]: val });
      const out = inp.closest('.setting-row')?.querySelector('.range-val');
      if (out) out.textContent = this._fmtValue(key, val);
      this._refreshPresetChips();
    });
    this.root.addEventListener('change', (e) => {
      const inp = e.target.closest('input[data-range]');
      if (inp) this.game.audio.sfx('click');
    });
    // Hover sounds (throttled).
    let lastHover = 0;
    this.root.addEventListener('pointerover', (e) => {
      const el = e.target.closest('button');
      if (!el || el.disabled) return;
      const now = performance.now();
      if (now - lastHover < 60) return;
      lastHover = now;
      if (this.game.audio.ctx) this.game.audio.sfx('hover');
    });
    // Keyboard navigation in menu.
    window.addEventListener('keydown', (e) => this._onKey(e));
    // Canvas orbit/zoom in camp menu.
    const canvas = this.game.canvas;
    let dragging = false, lx = 0, ly = 0;
    canvas.addEventListener('pointerdown', (e) => {
      if (this.game.state !== 'menu' || this.modal) return;
      dragging = true; lx = e.clientX; ly = e.clientY; this.game.rig.orbit.dragging = true;
      canvas.setPointerCapture?.(e.pointerId);
    });
    window.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      this.game.rig.orbitBy(e.clientX - lx, e.clientY - ly);
      lx = e.clientX; ly = e.clientY;
    });
    window.addEventListener('pointerup', () => { dragging = false; this.game.rig.orbit.dragging = false; });
    canvas.addEventListener('wheel', (e) => {
      if (this.game.state !== 'menu' || this.modal) return;
      e.preventDefault();
      this.game.rig.orbitZoom(Math.sign(e.deltaY) * 0.55);
    }, { passive: false });
    // Touch controls.
    const touch = this.root.querySelector('#touch-controls');
    const setT = (e, on) => {
      const b = e.target.closest('[data-touch]');
      if (!b) return;
      e.preventDefault();
      const name = b.dataset.touch;
      if (name === 'reset') { if (on) this.game._onAction('reset'); return; }
      if (name === 'lowRange') { this.game.input.setTouch('lowRange', on); b.classList.toggle('pressed', on); return; }
      if (['left', 'right', 'throttle', 'brake', 'handbrake'].includes(name)) this.game.input.setTouch(name, on);
      b.classList.toggle('pressed', on);
    };
    touch.addEventListener('pointerdown', (e) => setT(e, true));
    touch.addEventListener('pointerup', (e) => setT(e, false));
    touch.addEventListener('pointercancel', (e) => setT(e, false));
    touch.addEventListener('pointerleave', (e) => setT(e, false));
  }

  _fmtValue(key, v) {
    if (['resolutionScale', 'vegetation'].includes(key)) return fmt.pct(v);
    if (['viewDistance'].includes(key)) return fmt.pctRaw(v);
    if (key === 'fov') return fmt.deg(v);
    if (key.includes('Volume')) return fmt.pct(v);
    if (key === 'steeringSensitivity') return fmt.x(v);
    return String(v);
  }

  async _handleAction(action, el, e) {
    const g = this.game;
    const s = this.store.settings;
    switch (action) {
      case 'start': g.startRun(this.mode); break;
      case 'new-route': g.audio.sfx('click'); await g.cycleVariant(); break;
      case 'set-mode':
        this.mode = el.dataset.mode === 'freeroam' ? 'freeroam' : 'expedition';
        g.audio.sfx('click'); this.syncMenu(); break;
      case 'terrain': {
        const id = el.dataset.terrain;
        if (id && id !== g.world?.def.id) { g.audio.sfx('click'); await g.setTerrain(id); }
        break;
      }
      case 'prev-vehicle': this._cycleVehicle(-1); break;
      case 'next-vehicle': this._cycleVehicle(1); break;
      case 'garage': g.audio.sfx('click'); this.openModal('garage'); break;
      case 'settings': g.audio.sfx('click'); this.openModal('settings'); break;
      case 'guide': g.audio.sfx('click'); this.openModal('guide'); break;
      case 'close-modal': g.audio.sfx('back'); this.closeModal(); break;
      case 'backdrop-close': if (!el.classList.contains('no-close')) { g.audio.sfx('back'); this.closeModal(); } break;
      case 'pick-vehicle': {
        const id = el.dataset.vehicle;
        if (g.store.isVehicleUnlocked(id)) {
          g.audio.sfx('click');
          await g.setVehicle(id);
          this._renderGarage();
        } else {
          const v = VEHICLE_BY_ID[id];
          g.audio.sfx('back');
          this.toast(`LOCKED — EARN ${v.unlockStars} ★ TO UNLOCK ${v.name.toUpperCase()}`, 'warn');
        }
        break;
      }
      case 'pick-livery': {
        const id = el.dataset.livery;
        g.setLivery(id);
        this._renderGarage();
        break;
      }
      case 'settings-tab':
        this.settingsTab = el.dataset.tab;
        g.audio.sfx('click');
        this._renderSettings();
        break;
      case 'set-quality': {
        g.audio.sfx('click');
        g.setQuality(el.dataset.quality);
        this._renderSettings();
        break;
      }
      case 'set-seg': {
        const key = el.dataset.key, value = el.dataset.value;
        g.audio.sfx('click');
        if (value === 'true' || value === 'false') g.updateSettings({ [key]: value === 'true' });
        else g.updateSettings({ [key]: value });
        this._renderSettings();
        break;
      }
      case 'toggle-setting': {
        const key = el.dataset.key;
        g.audio.sfx('click');
        g.updateSettings({ [key]: !s[key] });
        this._renderSettings();
        break;
      }
      case 'reset-settings':
        g.audio.sfx('click');
        g.resetSettings();
        this._renderSettings();
        this.toast('SETTINGS RESTORED TO DEFAULTS', 'info');
        break;
      case 'reset-progress':
        if (!this._resetProgressArmed) {
          this._resetProgressArmed = true;
          g.audio.sfx('back');
          clearTimeout(this._resetProgressTimer);
          this._resetProgressTimer = setTimeout(() => { this._resetProgressArmed = false; if (this.modal === 'settings') this._renderSettings(); }, 4000);
          this._renderSettings();
        } else {
          this._resetProgressArmed = false;
          clearTimeout(this._resetProgressTimer);
          g.audio.sfx('click');
          g.store.resetProgress();
          this.toast('PROGRESS RESET — FRESH TYRE TRACKS', 'info');
          this._renderSettings();
          if (g.state === 'menu') g.setVehicle('trailscout').then(() => { this.syncMenu(); this._renderSettings(); });
        }
        break;
      case 'test-sound':
        g.audio.resume(); g.audio.sfx(el.dataset.sound || 'checkpoint'); break;
      case 'resume': g.resume(); break;
      case 'restart': this.hidePause(); g.restartRun(); break;
      case 'pause-settings': g.audio.sfx('click'); this.openModal('settings'); break;
      case 'pause-guide': g.audio.sfx('click'); this.openModal('guide'); break;
      case 'quit': g.quitToCamp(); break;
      case 'retry': g.restartRun(); break;
      case 'next': g.nextExpedition(); break;
      default: break;
    }
  }

  _cycleVehicle(dir) {
    const g = this.game;
    const avail = VEHICLES.filter((v) => g.store.totalStars() >= v.unlockStars);
    if (avail.length <= 1) return;
    const cur = g.physics?.spec.id;
    const idx = Math.max(0, avail.findIndex((v) => v.id === cur));
    const next = avail[(idx + dir + avail.length) % avail.length];
    g.audio.sfx('click');
    g.setVehicle(next.id);
  }

  _onKey(e) {
    const g = this.game;
    const tag = e.target && e.target.tagName;
    if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
    if (this.modal) {
      if (e.code === 'Escape') { e.preventDefault(); g.audio.sfx('back'); this.closeModal(); }
      return;
    }
    if (g.state === 'menu' && !this.root.querySelector('#menu').classList.contains('hidden')) {
      const order = TERRAINS.map((t) => t.id);
      if (e.code === 'ArrowLeft' || e.code === 'ArrowRight') {
        e.preventDefault();
        const i = order.indexOf(g.world.def.id);
        const id = order[(i + (e.code === 'ArrowRight' ? 1 : -1) + order.length) % order.length];
        g.audio.sfx('click');
        g.setTerrain(id);
      } else if (e.code === 'KeyQ') { this._cycleVehicle(-1); }
      else if (e.code === 'KeyE') { this._cycleVehicle(1); }
      else if (e.code === 'Enter') {
        const tag2 = e.target && e.target.tagName;
        if (tag2 !== 'BUTTON' && tag2 !== 'A') { e.preventDefault(); g.startRun(this.mode); }
      }
    } else if (g.state === 'paused' && e.code === 'Escape') {
      // handled by Game._globalKeys
    }
  }

  // ── Loading & toasts ────────────────────────────────────────────────────────
  showLoading(title, sub = '') {
    const el = this.root.querySelector('#loading');
    clearTimeout(this._loadingTimer);
    const subEl = el.querySelector('#loading-sub');
    if (subEl) subEl.textContent = sub || 'Generating terrain…';
    const tip = el.querySelector('.loading-tip');
    if (tip) tip.textContent = (title || 'TRAILFORGE').toUpperCase() + ' · PROCEDURAL WORLD ENGINE';
    el.classList.remove('done', 'hidden');
    this.game.canvas?.classList.add('blurred');
  }

  hideLoading() {
    const el = this.root.querySelector('#loading');
    el.classList.add('done');
    this.game.canvas?.classList.remove('blurred');
    clearTimeout(this._loadingTimer);
    this._loadingTimer = setTimeout(() => el.classList.add('hidden'), 420);
  }

  toast(text, kind = 'info', extra = '', duration = 2.6) {
    const wrap = this.root.querySelector('#toasts');
    if (!wrap) return;
    const el = document.createElement('div');
    el.className = `toast toast-${kind}`;
    const icon = kind.startsWith('style') ? ICONS.star : kind === 'cache' ? ICONS.cube : kind === 'checkpoint' ? ICONS.flag : kind === 'warn' ? ICONS.info : ICONS.mountain;
    el.innerHTML = `<span class="toast-ico">${icon}</span><span class="toast-text">${text}</span>${extra ? `<span class="toast-extra mono">${extra}</span>` : ''}`;
    wrap.appendChild(el);
    while (wrap.children.length > 4) wrap.removeChild(wrap.firstChild);
    requestAnimationFrame(() => el.classList.add('in'));
    setTimeout(() => { el.classList.remove('in'); el.classList.add('out'); setTimeout(() => el.remove(), 320); }, duration * 1000);
  }

  showFatal(msg) {
    const el = this.root.querySelector('#fatal');
    el.innerHTML = `<div class="fatal-card"><h2>TRAILFORGE hit a snag</h2><p>${msg}</p><button class="btn btn-primary" onclick="location.reload()">RELOAD</button></div>`;
    el.classList.remove('hidden');
  }

  // ── Screens ─────────────────────────────────────────────────────────────────
  showMenu() {
    this.clearToasts();
    this.root.querySelector('#menu')?.classList.remove('hidden');
    this.root.querySelector('#hud')?.classList.add('hidden');
    this.root.querySelector('#pause')?.classList.add('hidden');
    this.game.canvas?.classList.remove('blurred');
    this.syncMenu();
  }

  hideMenu() { this.root.querySelector('#menu')?.classList.add('hidden'); }

  showHud() {
    const hud = this.root.querySelector('#hud');
    hud.classList.remove('hidden');
    this._hudInit = true;
    this._hudLast = {};
    this._hudLastHealth = undefined; this._hitFlash = 0;
    this._mmKey = null;
    this.game.canvas?.classList.remove('blurred');
  }

  hideHud() {
    this.root.querySelector('#hud')?.classList.add('hidden');
    this.clearToasts();
  }

  clearToasts() {
    const wrap = this.root.querySelector('#toasts');
    if (wrap) wrap.innerHTML = '';
  }

  showPause() {
    const g = this.game;
    const el = this.root.querySelector('#pause');
    const s = g.session;
    const sub = s ? `${g.world.def.name.toUpperCase()} · ${this.mode === 'freeroam' ? 'FREE ROAM' : 'EXPEDITION'} · CP ${s.gatesPassed}/${s.route.checkpointCount} · ${formatTime(s.timer)}` : '';
    el.innerHTML = `
      <div class="pause-card panel">
        <div class="pause-main">
          <span class="eyebrow">SESSION PAUSED</span>
          <h2>Take a breather.</h2>
          <p class="pause-sub mono">${sub}</p>
          <div class="pause-actions">
            <button class="btn btn-primary btn-lg" data-action="resume">${ICONS.play}<span>RESUME</span><kbd>Esc</kbd></button>
            <button class="btn btn-ghost btn-lg" data-action="restart">${ICONS.restart}<span>RESTART RUN</span></button>
            <div class="pause-row">
              <button class="btn btn-ghost" data-action="pause-settings">${ICONS.settings}<span>SETTINGS</span></button>
              <button class="btn btn-ghost" data-action="pause-guide">${ICONS.book}<span>FIELD GUIDE</span></button>
            </div>
            <button class="btn btn-ghost btn-lg danger" data-action="quit">${ICONS.home}<span>QUIT TO CAMP</span></button>
          </div>
        </div>
        <div class="pause-side">
          <span class="eyebrow">QUICK CONTROLS</span>
          <dl class="key-list">
            <div><dt><kbd>W</kbd><kbd>↑</kbd></dt><dd>Throttle</dd></div>
            <div><dt><kbd>S</kbd><kbd>↓</kbd></dt><dd>Brake / Reverse</dd></div>
            <div><dt><kbd>A</kbd><kbd>D</kbd></dt><dd>Steer</dd></div>
            <div><dt><kbd>Space</kbd></dt><dd>Handbrake</dd></div>
            <div><dt><kbd>Shift</kbd></dt><dd>Low range</dd></div>
            <div><dt><kbd>R</kbd></dt><dd>Recover vehicle</dd></div>
            <div><dt><kbd>C</kbd></dt><dd>Change camera</dd></div>
            <div><dt><kbd>H</kbd></dt><dd>Horn</dd></div>
          </dl>
          <p class="pause-tip">Timer keeps running when you recover with <kbd>R</kbd>.</p>
        </div>
      </div>`;
    el.classList.remove('hidden');
    g.canvas?.classList.add('blurred');
  }

  hidePause() {
    this.root.querySelector('#pause')?.classList.add('hidden');
    if (!this.modal) this.game.canvas?.classList.remove('blurred');
  }

  showResults(result, rec, meta) {
    const el = this.root.querySelector('#results');
    this._clearResultTimers();
    this.clearToasts();
    const stars = result.stars;
    const title = stars === 3 ? 'Flawless expedition.' : stars === 2 ? 'So close to gold.' : 'Expedition complete.';
    let sub;
    if (stars === 3) sub = 'All three caches secured and under the gold target. The trail never stood a chance.';
    else if (stars === 2) {
      sub = result.beatsGold && !result.allCaches
        ? 'You beat the gold time, but left supply caches behind. Find all three to claim the final star.'
        : `Clean finish under the silver target. Beat ${formatTime(result.goldTime, true)} with all three caches for three stars.`;
    } else sub = `You made it home. Finish under ${formatTime(result.silverTime, true)} for the silver star, then chase gold with every cache.`;

    const unlocks = [];
    if (rec.unlockedVehicle) { const v = VEHICLE_BY_ID[rec.unlockedVehicle]; if (v) unlocks.push(`<div class="unlock-item">${ICONS.trophy}<span><b>NEW RIG UNLOCKED</b>${v.name} — visit the Garage</span></div>`); }
    for (const lid of rec.unlockedLiveries || []) { const l = LIVERIES.find((x) => x.id === lid); if (l) unlocks.push(`<div class="unlock-item">${ICONS.star}<span><b>NEW LIVERY UNLOCKED</b>${l.name} — available in the Garage</span></div>`); }

    const obj = [
      { ok: true, label: 'Complete the expedition', detail: 'Finish gate crossed' },
      { ok: result.beatsSilver, label: `Finish under silver time`, detail: `${formatTime(result.silverTime, true)} target` },
      { ok: result.beatsGold && result.allCaches, label: 'Gold time + all 3 caches', detail: `${formatTime(result.goldTime, true)} target · ${result.caches}/${result.totalCaches} caches` },
    ];
    const speedUnit = this.store.settings.units === 'mph' ? 'MPH' : 'KM/H';
    const topSpeed = this.store.settings.units === 'mph' ? result.topSpeed * 0.621371 : result.topSpeed;
    el.innerHTML = `
      <div class="results-card panel">
        <div class="results-banner"><span class="eyebrow">EXPEDITION COMPLETE</span><span class="mono dim">${meta.terrainName.toUpperCase()} · ${meta.vehicleName.toUpperCase()}</span></div>
        <div class="results-hero">
          <div class="results-stars" id="res-stars">${[0, 1, 2].map((i) => `<span class="res-star" data-i="${i}">${ICONS.star}</span>`).join('')}</div>
          <h2>${title}</h2>
          <p class="results-sub">${sub}</p>
        </div>
        <div class="results-grid">
          <div class="stat-tile"><span>TIME</span><b class="mono">${formatTime(result.time, true)}</b><em class="${rec.newBestTime ? 'good' : ''}">${rec.newBestTime ? 'NEW BEST TIME' : 'BEST ' + formatTime(rec.bestTime ?? 0, true)}</em></div>
          <div class="stat-tile"><span>CACHES</span><b class="mono">${result.caches} / ${result.totalCaches}</b><em>${result.allCaches ? 'ALL SECURED' : 'DETOURS MISSED'}</em></div>
          <div class="stat-tile"><span>STYLE SCORE</span><b class="mono">${Math.round(result.style)}</b><em>DRIFT + AIR</em></div>
          <div class="stat-tile"><span>TOP SPEED</span><b class="mono">${Math.round(topSpeed)} <small>${speedUnit}</small></b><em>MAX VELOCITY</em></div>
          <div class="stat-tile"><span>AIR TIME</span><b class="mono">${result.airTotal.toFixed(1)}s</b><em>LONGEST ${result.maxAir.toFixed(1)}s</em></div>
          <div class="stat-tile"><span>CONDITION</span><b class="mono">${Math.round(result.integrity ?? 100)}%</b><em class="${(result.wrecks || 0) === 0 && (result.hits || 0) === 0 ? 'good' : ''}">${(result.wrecks || 0) ? `${result.wrecks} WRECK${result.wrecks > 1 ? 'S' : ''}` : 'NO WRECKS'} · ${result.hits || 0} HIT${(result.hits || 0) === 1 ? '' : 'S'}</em></div>
        </div>
        <div class="results-obj">
          ${obj.map((o) => `<div class="robj ${o.ok ? 'ok' : 'miss'}"><span class="robj-check">${o.ok ? ICONS.check : ICONS.close}</span><div><b>${o.label}</b><em>${o.detail}</em></div></div>`).join('')}
        </div>
        ${unlocks.length ? `<div class="unlock-banner">${unlocks.join('')}</div>` : ''}
        <div class="results-foot">
          <span class="results-total">${ICONS.star}<b class="mono">${rec.totalStars}</b><span>/ ${MAX_STARS} TOTAL STARS</span></span>
          <div class="results-actions">
            <button class="btn btn-ghost" data-action="retry">${ICONS.restart}<span>RETRY</span></button>
            <button class="btn btn-primary" data-action="next"><span>NEXT · ${meta.nextTerrainName.toUpperCase()}</span>${ICONS.arrow}</button>
            <button class="btn btn-ghost" data-action="quit">${ICONS.home}<span>CAMP</span></button>
          </div>
        </div>
      </div>`;
    el.classList.remove('hidden');
    this.game.canvas?.classList.add('blurred');
    // Animated star reveal + chimes.
    for (let i = 0; i < 3; i++) {
      const t = setTimeout(() => {
        if (i < stars) {
          const star = el.querySelector(`.res-star[data-i="${i}"]`);
          star?.classList.add('lit');
          this.game.audio.sfx('star', i);
        }
      }, 420 + i * 430);
      this._resTimers.push(t);
    }
    if (unlocks.length) {
      const t = setTimeout(() => this.game.audio.sfx('unlock'), 1900);
      this._resTimers.push(t);
      if (this.game.audio.ctx) this.game.audio.sfx('star', 2);
    }
  }

  _clearResultTimers() { for (const t of this._resTimers) clearTimeout(t); this._resTimers = []; }

  hideResults() {
    this._clearResultTimers();
    this.root.querySelector('#results')?.classList.add('hidden');
    this.game.canvas?.classList.remove('blurred');
  }

  // ── Modals ──────────────────────────────────────────────────────────────────
  hasModal() { return !!this.modal; }
  isGarageOpen() { return this.modal === 'garage'; }

  openModal(name) {
    this.modal = name;
    const mr = this.root.querySelector('#modal-root');
    mr.className = `modal-root mode-${name}`;
    mr.classList.remove('hidden');
    // Hide the underlying UI so the garage can sit beside a crisp 3D rig.
    const menu = this.root.querySelector('#menu');
    const pause = this.root.querySelector('#pause');
    if (menu) menu.style.visibility = 'hidden';
    if (pause) pause.style.visibility = 'hidden';
    this.game.canvas?.classList.remove('blurred');
    if (name === 'garage') {
      this.game.setGarageView(true);
      this._renderGarage();
    } else if (name === 'settings') {
      this._renderSettings();
    } else if (name === 'guide') {
      this._renderGuide();
    }
  }

  closeModal() {
    if (!this.modal) return;
    const was = this.modal;
    this.modal = null;
    const mr = this.root.querySelector('#modal-root');
    mr.classList.add('hidden');
    mr.innerHTML = '';
    const menu = this.root.querySelector('#menu');
    const pause = this.root.querySelector('#pause');
    if (menu) menu.style.visibility = '';
    if (pause) pause.style.visibility = '';
    if (was === 'garage') this.game.setGarageView(false);
    this._resetProgressArmed = false;
    if (this.game.state === 'menu') this.syncMenu();
  }

  // ── Menu sync ───────────────────────────────────────────────────────────────
  syncMenu() {
    const g = this.game; const store = this.store;
    if (!g.world) return;
    const def = g.world.def, route = g.world.route;
    const best = store.bestFor(def.id) || { stars: 0, bestTime: null };
    const stars = store.totalStars();
    const set = (id, text) => { const el = this.root.querySelector(id); if (el) el.textContent = text; };
    set('#menu-stars', String(stars));
    set('#menu-terrain-num', `EXPEDITION ${def.number} / 0${TERRAINS.length}`);
    set('#menu-difficulty', def.difficulty.toUpperCase());
    set('#menu-terrain-name', def.name);
    set('#menu-terrain-region', def.region);
    set('#menu-terrain-desc', def.description);
    const cond = this.root.querySelector('#menu-conditions');
    if (cond) cond.innerHTML = def.conditions.map((c, i) => `<span class="chip ${i === 0 ? 'chip-accent' : ''}">${c}</span>`).join('') + `<span class="chip chip-soft">${def.route.cpCount + 1} gates · ${route.length.toFixed(0)} m</span>`;
    set('#menu-best-label', best.bestTime != null ? `BEST ${formatTime(best.bestTime, true)} · ${'★'.repeat(best.stars)}${'☆'.repeat(3 - best.stars)}` : 'NO RECORD YET');
    const objEl = this.root.querySelector('#menu-objectives');
    if (objEl) {
      const timeLine = (label, time, extra) => `${label}<em>${extra}</em>`;
      if (this.mode === 'expedition') {
        objEl.innerHTML = `
          <div class="menu-obj ${best.stars >= 1 ? 'done' : ''}"><span class="mstar">${ICONS.star}</span><div><b>Complete the expedition</b><em>Cross ${def.route.cpCount} checkpoints, then hit the finish arch</em></div><span class="obj-tag mono">${best.stars >= 1 ? 'DONE' : '1 ★'}</span></div>
          <div class="menu-obj ${best.stars >= 2 ? 'done' : ''}"><span class="mstar">${ICONS.star}</span><div><b>Finish under silver time</b><em>Beat ${formatTime(route.silverTime, true)} — ${def.route.avgSilver.toFixed(1)} m/s average</em></div><span class="obj-tag mono">${best.stars >= 2 ? 'DONE' : '2 ★'}</span></div>
          <div class="menu-obj ${best.stars >= 3 ? 'done' : ''}"><span class="mstar">${ICONS.star}</span><div><b>Gold time + all 3 supply caches</b><em>Beat ${formatTime(route.goldTime, true)} and collect every cache — each repairs 18% integrity</em></div><span class="obj-tag mono">${best.stars >= 3 ? 'DONE' : '3 ★'}</span></div>`;
      } else {
        objEl.innerHTML = `
          <div class="menu-obj"><span class="mstar">${ICONS.map}</span><div><b>Roam the whole biome</b><em>No clock, no gates — just you, the terrain and ${route.length.toFixed(0)} m of trails</em></div><span class="obj-tag mono">FREE</span></div>
          <div class="menu-obj"><span class="mstar">${ICONS.cube}</span><div><b>Hunt down 3 supply caches</b><em>Gold beacons mark each cache. Each one repairs 18% of your rig's integrity</em></div><span class="obj-tag mono">3</span></div>
          <div class="menu-obj"><span class="mstar">${ICONS.camera}</span><div><b>Pick your line</b><em>Try any rig, any camera, any route — nothing here counts against your stars</em></div><span class="obj-tag mono">CHILL</span></div>`;
      }
    }
    // Mode buttons.
    this.root.querySelectorAll('[data-action="set-mode"]').forEach((b) => b.classList.toggle('active', b.dataset.mode === this.mode));
    set('#btn-start-label', this.mode === 'expedition' ? 'START EXPEDITION' : 'START FREE ROAM');
    // Route meta.
    const variant = g.world.variant;
    set('#menu-route-meta', `SEED ${seedFor(def, variant)} · ROUTE ${variant + 1}/4`);
    // Terrain strip.
    const strip = this.root.querySelector('#terrain-strip');
    if (strip) {
      strip.innerHTML = TERRAINS.map((t) => {
        const st = store.starsFor(t.id);
        return `<button class="terrain-tile ${t.id === def.id ? 'active' : ''}" data-action="terrain" data-terrain="${t.id}" style="--tc:${t.accent}" aria-label="${t.name}">
          <span class="tt-num mono">${t.number}</span>
          <span class="tt-glyph">${terrainGlyph(t.id)}</span>
          <span class="tt-name">${t.name}</span>
          <span class="tt-stars">${[0, 1, 2].map((i) => `<i class="${i < st ? 'on' : ''}"></i>`).join('')}</span>
        </button>`;
      }).join('');
    }
    // Rig card.
    const spec = g.physics?.spec || VEHICLE_BY_ID[store.progress.lastVehicle] || VEHICLES[0];
    const avail = VEHICLES.filter((v) => stars >= v.unlockStars);
    const overall = VEHICLES.indexOf(spec) + 1;
    set('#rig-index', `${overall} / ${VEHICLES.length}`);
    set('#rig-name', spec.name);
    set('#rig-class', `${spec.klass} · ${spec.badge}`);
    const traitEl = this.root.querySelector('#rig-trait');
    if (traitEl) { traitEl.textContent = spec.trait || ''; traitEl.style.setProperty('--rigc', spec.visual.body); }
    const statDefs = [['Power', 'power'], ['Speed', 'speed'], ['Grip', 'grip'], ['Suspension', 'suspension']];
    const statsEl = this.root.querySelector('#rig-stats');
    if (statsEl) statsEl.innerHTML = statDefs.map(([label, key]) => `<div class="stat"><span>${label}</span><div class="bar"><i style="width:${spec.stats[key]}%"></i></div><b class="mono">${spec.stats[key]}</b></div>`).join('');
    const lic = LIVERIES.find((l) => l.id === store.liveryFor(spec.id)) || LIVERIES[0];
    set('#rig-livery-name', `${lic.name} livery`);
    this.root.querySelector('.key-hints')?.classList.toggle('hidden', !store.settings.showGuide);
    this.root.querySelector('.orbit-hint')?.classList.toggle('hidden', !store.settings.showGuide);
    const dot = this.root.querySelector('#rig-livery-dot');
    if (dot) dot.style.background = `linear-gradient(135deg, ${lic.id === 'factory' ? spec.visual.body : lic.swatch[0]} 50%, ${lic.id === 'factory' ? spec.visual.accent : lic.swatch[1]} 50%)`;
    this.root.querySelector('#menu')?.classList.toggle('free-mode', this.mode === 'freeroam');
  }

  // ── Garage ──────────────────────────────────────────────────────────────────
  _renderGarage() {
    if (this.modal !== 'garage') return;
    const g = this.game, store = this.store;
    const stars = store.totalStars();
    const activeSpec = g.physics?.spec || VEHICLES[0];
    const activeLivery = store.liveryFor(activeSpec.id);
    const statDefs = [['Power', 'power'], ['Speed', 'speed'], ['Grip', 'grip'], ['Suspension', 'suspension']];
    const items = VEHICLES.map((v) => {
      const locked = stars < v.unlockStars;
      const active = v.id === activeSpec.id;
      return `<button class="garage-item ${active ? 'active' : ''} ${locked ? 'locked' : ''}" data-action="pick-vehicle" data-vehicle="${v.id}" style="--rigc:${v.visual.body};--riga:${v.visual.accent}">
        <span class="gi-paint" title="Factory colours"><i style="background:${v.visual.body}"></i><i style="background:${v.visual.accent}"></i></span>
        <span class="gi-num mono">${v.number}</span>
        <span class="gi-main">
          <span class="gi-head"><b class="gi-name">${v.name}</b><span class="gi-badge">${v.klass} · ${v.badge}</span><span class="gi-trait">${v.trait || ''}</span></span>
          <span class="gi-tag">${v.tagline}</span>
          <span class="gi-stats">${statDefs.map(([label, key]) => `<span class="gi-stat"><i>${label}</i><span class="bar"><em style="width:${v.stats[key]}%"></em></span></span>`).join('')}</span>
        </span>
        <span class="gi-side">${locked ? `${ICONS.lock}<span class="mono">${v.unlockStars} ★</span>` : active ? `<span class="selected-tag">SELECTED</span>` : `<span class="select-tag">SELECT</span>`}</span>
      </button>`;
    }).join('');
    const livs = LIVERIES.map((l) => {
      const locked = stars < l.unlockStars;
      const active = l.id === activeLivery;
      const c0 = l.id === 'factory' ? activeSpec.visual.body : l.swatch[0];
      const c1 = l.id === 'factory' ? activeSpec.visual.accent : l.swatch[1];
      return `<button class="livery-chip ${active ? 'active' : ''} ${locked ? 'locked' : ''}" data-action="pick-livery" data-livery="${l.id}">
        <span class="livery-swatch" style="background:linear-gradient(135deg, ${c0} 50%, ${c1} 50%)"></span>
        <span class="livery-name">${l.name}</span>
        <span class="livery-req mono">${locked ? `${ICONS.lock} ${l.unlockStars} ★` : active ? 'EQUIPPED' : 'EQUIP'}</span>
      </button>`;
    }).join('');
    const mr = this.root.querySelector('#modal-root');
    mr.innerHTML = `
      <div class="modal-backdrop" data-action="backdrop-close"></div>
      <aside class="garage-panel">
        <header class="garage-head">
          <div><span class="eyebrow">GARAGE</span><h2>Pick your machine.</h2></div>
          <div class="garage-head-right"><span class="star-chip small"><span class="star-chip-ico">${ICONS.star}</span><b class="mono">${stars}</b><span class="mono">/ ${MAX_STARS}</span></span><button class="icon-btn" data-action="close-modal" aria-label="Close garage">${ICONS.close}</button></div>
        </header>
        <p class="garage-lead">Five very different ways to get muddy — and five different engine notes. The slow 6×6 and crawler claw up climbs and wade through mud the quick rigs bog in, while the buggy and trophy truck trade low-end grunt for speed and drift.</p>
        <div class="garage-list">${items}</div>
        <div class="garage-livery">
          <div class="garage-livery-head"><span class="eyebrow">LIVERY</span><span class="dim small">Earn stars to unlock bold paint jobs</span></div>
          <div class="livery-row">${livs}</div>
        </div>
        <footer class="garage-foot"><span class="dim small">${ICONS.info} All five rigs are available now, each with its own engine sound · liveries unlock at 2, 4, 7, 9 &amp; 13 ★. Rocks, trees and the boulder rim are solid!</span></footer>
      </aside>`;
  }

  // ── Field guide ─────────────────────────────────────────────────────────────
  _renderGuide() {
    const mr = this.root.querySelector('#modal-root');
    mr.innerHTML = `
      <div class="modal-backdrop" data-action="backdrop-close"></div>
      <div class="modal-content guide-modal">
        <header class="modal-head">
          <div><span class="eyebrow">FIELD GUIDE</span><h2>How to forge a trail.</h2></div>
          <button class="icon-btn" data-action="close-modal" aria-label="Close guide">${ICONS.close}</button>
        </header>
        <div class="guide-grid">
          <section class="guide-card">
            <h3>${ICONS.flag} The expedition loop</h3>
            <p>Each of the seven biomes hides a generated <b>${TERRAINS[0].route.cpCount + 1}-gate loop</b> — from forest trails to the granite staircase of <b>Titan's Stair</b> and the mud pools of <b>Blackwater Slough</b>. Amber beacons mark your next gate; teal ones are still waiting. Drive through the <b>Start / Finish</b> arch to complete the run.</p>
            <p><b>Free Roam</b> drops the clock and gates entirely — explore, collect the three caches, and enjoy the view.</p>
          </section>
          <section class="guide-card">
            <h3>${ICONS.star} Earning stars</h3>
            <ul class="guide-stars">
              <li><span class="gs-ico">${ICONS.star}</span><div><b>Complete the expedition</b><em>Cross every checkpoint and the finish arch</em></div></li>
              <li><span class="gs-ico">${ICONS.star}</span><div><b>Finish under silver time</b><em>Beat the silver target shown beside the timer</em></div></li>
              <li><span class="gs-ico">${ICONS.star}</span><div><b>Gold time + all 3 caches</b><em>Collect every gold supply cache and beat the gold target</em></div></li>
            </ul>
            <p class="dim small">All five rigs are free from the start, each with its own engine voice. Seven biomes hold 21 ★; liveries unlock at 2 ★ (Sunset), 4 ★ (Sunburst), 7 ★ (Lagoon), 9 ★ (Midnight) and 13 ★ (Signal).</p>
          </section>
          <section class="guide-card">
            <h3>${ICONS.driving} Controls</h3>
            <div class="guide-keys">
              <div><kbd>W</kbd><kbd>↑</kbd><span>Throttle</span></div>
              <div><kbd>S</kbd><kbd>↓</kbd><span>Brake / hold to reverse</span></div>
              <div><kbd>A</kbd><kbd>D</kbd><span>Steer left / right</span></div>
              <div><kbd>Space</kbd><span>Handbrake — drift & rotate</span></div>
              <div><kbd>Shift</kbd><span>Low range — torque for mud & rocks</span></div>
              <div><kbd>R</kbd><span>Recover to last checkpoint</span></div>
              <div><kbd>C</kbd><span>Camera: chase / close / hood</span></div>
              <div><kbd>H</kbd><span>Horn</span></div>
              <div><kbd>Esc</kbd><span>Pause</span></div>
            </div>
            <p class="dim small">Gamepad: left stick steers, RT/LT throttle & brake, A handbrake, LB low range, X recover, B pause.</p>
          </section>
          <section class="guide-card">
            <h3>${ICONS.mountain} Trail craft</h3>
            <ul class="guide-tips">
              <li><b>Rocks and trees are solid.</b> Hit them hard and your rig loses <b>integrity</b> (top of the speedo). Below 48% it loses power; at 0% you're <b>wrecked</b> — patched to 55% with a +5 s penalty.</li>
              <li><b>Supply caches repair 18%.</b> Hard landings also cost integrity; long-travel rigs absorb them best. A clean rig pays style points.</li>
              <li><b>Match the rig to the ground.</b> Titan's Stair (35°+ granite risers) and Blackwater Slough (deep mud pools) are built for the slow trucks: Bog Titan and Rock Kraken crawl up in low range (<kbd>Shift</kbd>) and wade mud that bogs the quick rigs. Scout and Apex need a run-up on steep climbs; the Raptor spins out on them but flies on sand. Every rig has its own engine sound — listen for the diesel chug, the buggy wail and the V8 burble.</li>
              <li><b>Read the ground.</b> Mud and water kill grip and drag you down — keep momentum and use low range.</li>
              <li><b>Lava is instant recovery.</b> In Cinder Peak the glowing lake is off-limits; the boulder rim around each biome is the edge of the map.</li>
              <li><b>Stuck or upside down?</b> Press <kbd>R</kbd>. The clock keeps running, so recover only when you must.</li>
            </ul>
          </section>
        </div>
        <footer class="modal-foot"><span class="dim small">TRAILFORGE v1.1 · Autonomously built by DeepSeek-V4.1-Flash-1214 on 4× DGX Spark · Everything you see is generated in code.</span><button class="btn btn-primary" data-action="close-modal"><span>GOT IT</span>${ICONS.check}</button></footer>
      </div>`;
  }

  // ── Settings ────────────────────────────────────────────────────────────────
  _schema() {
    const s = this.store.settings;
    const seg = (key, opts) => `<div class="seg-control small">${opts.map((o) => `<button class="${String(s[key]) === String(o) ? 'active' : ''}" data-action="set-seg" data-key="${key}" data-value="${o}">${SETTING_LABELS[o] || o}</button>`).join('')}</div>`;
    const toggle = (key) => `<button class="toggle ${s[key] ? 'on' : ''}" role="switch" aria-checked="${s[key]}" data-action="toggle-setting" data-key="${key}"><span></span></button>`;
    const range = (key, min, max, step) => `<div class="range-wrap"><input type="range" min="${min}" max="${max}" step="${step}" value="${s[key]}" data-range="${key}" aria-label="${key}"/><span class="range-val mono">${this._fmtValue(key, s[key])}</span></div>`;
    const row = (label, desc, control) => `<div class="setting-row"><div class="setting-copy"><b>${label}</b><em>${desc}</em></div><div class="setting-control">${control}</div></div>`;
    return {
      graphics: [
        { custom: 'quality' },
        row('Resolution scale', 'Internal render resolution. Raise for crispness, lower for framerate.', range('resolutionScale', 0.5, 1.5, 0.05)),
        row('Shadows', 'Sun shadow quality and coverage around your rig.', seg('shadows', ['off', 'low', 'high', 'ultra'])),
        row('Terrain detail', 'Mesh density of the landscape. Ultra needs a moment to rebuild.', seg('terrainDetail', ['low', 'medium', 'high', 'ultra'])),
        row('Vegetation density', 'Trees, rocks, reeds and grass tufts across the biome.', range('vegetation', 0.2, 1.5, 0.05)),
        row('Particles', 'Dust, mud, spray, sparks and smoke budget.', seg('particles', ['low', 'medium', 'high', 'ultra'])),
        row('Post-processing', 'Filmic grading, bloom and anti-aliasing. Turn off for maximum FPS.', toggle('postprocess')),
        row('Bloom', 'Glow on sun, lava, beacons, headlights and lamps.', toggle('bloom')),
        row('Anti-aliasing', 'SMAA smoothing when post-processing is enabled.', toggle('antialias')),
        row('View distance', 'Fog draw distance. Higher shows more of the horizon.', range('viewDistance', 60, 140, 5)),
        row('Field of view', 'Base camera FOV. Speed adds a little extra.', range('fov', 55, 90, 1)),
        row('Camera shake', 'Impact and landing camera kick.', toggle('cameraShake')),
      ],
      audio: [
        row('Master volume', 'Overall output level.', range('masterVolume', 0, 1, 0.01)),
        row('Engine & tyres', 'Engine note, gravel rumble, wind and skid noise.', range('engineVolume', 0, 1, 0.01)),
        row('Ambience', 'Biome beds — birds, frogs, rain, wind and volcanic rumble.', range('ambienceVolume', 0, 1, 0.01)),
        row('Music', 'Ambient synth pad. Sits low under everything else.', range('musicVolume', 0, 1, 0.01)),
        row('Interface & SFX', 'Checkpoints, caches, horns, landings, UI clicks.', range('uiVolume', 0, 1, 0.01)),
        { custom: 'audio-test' },
      ],
      driving: [
        row('Steering sensitivity', 'Scales how quickly the front wheels respond to input.', range('steeringSensitivity', 0.6, 1.4, 0.05)),
        row('Default camera', 'Chase is classic; Close is tighter; Hood sits on the bonnet. Cycle in-game with C.', seg('cameraMode', ['chase', 'close', 'hood'])),
        row('Speed units', 'Displayed on the HUD and results.', seg('units', ['kmh', 'mph'])),
        row('Stability assist', 'Gentle self-righting on landings and two-wheel balancing. Off = raw physics.', toggle('stabilityAssist')),
        row('Auto-recover rollovers', 'Automatically recover after sitting upside down for a moment.', toggle('autoReset')),
        row('Show minimap', 'Top-right terrain map with route, gates and player arrow.', toggle('showMinimap')),
        { custom: 'keys' },
      ],
      system: [
        row('Show FPS', 'Live frame-rate counter in the corner of the HUD.', toggle('showFps')),
        row('Show control hints', 'Key hint strip on the HUD and menu.', toggle('showGuide')),
        { custom: 'data' },
        { custom: 'reset' },
      ],
    };
  }

  _renderSettings() {
    if (this.modal !== 'settings') return;
    const g = this.game, store = this.store, s = store.settings;
    const tabs = [['graphics', 'Graphics', 'graphics'], ['audio', 'Audio', 'volume'], ['driving', 'Driving', 'driving'], ['system', 'System', 'sliders']];
    const rows = this._schema()[this.settingsTab] || [];
    const mr = this.root.querySelector('#modal-root');
    const body = rows.map((r) => {
      if (!r.custom) return r;
      if (r.custom === 'quality') {
        return `<div class="setting-row quality-row"><div class="setting-copy"><b>Quality preset</b><em>One-click starting point. Tweaking any graphics option switches to Custom.</em></div><div class="setting-control"><div class="seg-control" id="quality-control">${Object.keys(QUALITY_PRESETS).map((k) => `<button class="${s.quality === k ? 'active' : ''}" data-action="set-quality" data-quality="${k}">${SETTING_LABELS[k] || k}</button>`).join('')}<span class="seg-note ${s.quality === 'custom' ? 'show' : ''}" id="seg-note">Custom</span></div></div></div>`;
      }
      if (r.custom === 'audio-test') {
        return `<div class="setting-row"><div class="setting-copy"><b>Test the mix</b><em>Preview a few sounds. Audio starts after your first click.</em></div><div class="setting-control"><div class="btn-row"><button class="btn btn-ghost btn-sm" data-action="test-sound" data-sound="checkpoint">${ICONS.flag}<span>Chime</span></button><button class="btn btn-ghost btn-sm" data-action="test-sound" data-sound="horn">${ICONS.horn}<span>Horn</span></button><button class="btn btn-ghost btn-sm" data-action="test-sound" data-sound="crash">${ICONS.info}<span>Thud</span></button></div></div></div>`;
      }
      if (r.custom === 'keys') {
        return `<div class="settings-keys"><div class="eyebrow">KEYBOARD</div><div class="keys-grid"><span><kbd>W</kbd><kbd>↑</kbd> Throttle</span><span><kbd>S</kbd><kbd>↓</kbd> Brake / Reverse</span><span><kbd>A</kbd><kbd>D</kbd> Steer</span><span><kbd>Space</kbd> Handbrake</span><span><kbd>Shift</kbd> Low range</span><span><kbd>R</kbd> Recover</span><span><kbd>C</kbd> Camera</span><span><kbd>H</kbd> Horn</span><span><kbd>Esc</kbd> Pause</span></div><div class="eyebrow" style="margin-top:14px">GAMEPAD</div><p class="dim small">Left stick steers · RT / LT throttle & brake · A handbrake · LB low range · X recover · B pause · Y camera.</p></div>`;
      }
      if (r.custom === 'data') {
        const bestCount = Object.keys(store.progress.best || {}).length;
        return `<div class="setting-row"><div class="setting-copy"><b>Save data</b><em>${bestCount} of ${TERRAINS.length} expeditions recorded · ${store.totalStars()} / ${MAX_STARS} stars. Progress and settings live in this browser's local storage.</em></div><div class="setting-control"><button class="btn btn-ghost btn-sm" data-action="reset-progress"><span>RESET PROGRESS</span></button></div></div>`;
      }
      if (r.custom === 'reset') {
        return `<div class="setting-row"><div class="setting-copy"><b>Restore defaults</b><em>Reset every graphics, audio and driving option. Progress and stars are kept.</em></div><div class="setting-control"><button class="btn btn-ghost btn-sm" data-action="reset-settings">${ICONS.restart}<span>RESET SETTINGS</span></button></div></div>`;
      }
      return '';
    }).join('');
    mr.innerHTML = `
      <div class="modal-backdrop" data-action="backdrop-close"></div>
      <div class="modal-content settings-modal">
        <header class="modal-head">
          <div><span class="eyebrow">SETTINGS</span><h2>Tune your ride.</h2></div>
          <button class="icon-btn" data-action="close-modal" aria-label="Close settings">${ICONS.close}</button>
        </header>
        <div class="settings-layout">
          <nav class="settings-tabs">${tabs.map(([id, label, icon]) => `<button class="${this.settingsTab === id ? 'active' : ''}" data-action="settings-tab" data-tab="${id}">${ICONS[icon]}<span>${label}</span></button>`).join('')}
            <div class="settings-note"><span class="mono">${g.world ? g.world.def.name.toUpperCase() + ' · ' + g.model?.spec.name.toUpperCase() : ''}</span><em>Settings save automatically.</em></div>
          </nav>
          <div class="settings-body" id="settings-body">${body}</div>
        </div>
        <footer class="modal-foot"><span class="dim small">Tip: graphics changes apply instantly — terrain density & vegetation rebuild the world for a beat.</span><button class="btn btn-primary" data-action="close-modal"><span>DONE</span>${ICONS.check}</button></footer>
      </div>`;
    if (this._resetProgressArmed) {
      const btn = mr.querySelector('[data-action="reset-progress"]');
      if (btn) { btn.classList.add('danger', 'armed'); btn.innerHTML = `<span>CLICK AGAIN TO ERASE</span>`; }
    }
  }

  _refreshPresetChips() {
    if (this.modal !== 'settings' || this.settingsTab !== 'graphics') return;
    const s = this.store.settings;
    const mr = this.root.querySelector('#modal-root');
    mr.querySelectorAll('#quality-control [data-quality]').forEach((b) => b.classList.toggle('active', b.dataset.quality === s.quality));
    mr.querySelector('#seg-note')?.classList.toggle('show', s.quality === 'custom');
  }

  // ── HUD ─────────────────────────────────────────────────────────────────────
  _initHudEls() {
    const q = (id) => this.root.querySelector(id);
    const e = this._hudEls = {
      terrain: q('#hud-terrain-name'), mode: q('#hud-mode'), targetLabel: q('#hud-target-label'), targetDist: q('#hud-target-dist'),
      progress: q('#hud-progress'), timer: q('#hud-timer'), timerSub: q('#hud-timer-sub'), stars: q('#hud-stars'),
      style: q('#hud-style'), caches: q('#hud-caches'), speed: q('#hud-speed'), unit: q('#hud-unit'), gear: q('#hud-gear'),
      low: q('#hud-low'), speedFill: q('#speedo-fill'), vehicle: q('#hud-vehicle-name'), air: q('#air-widget'), airTime: q('#air-time'),
      marker: q('#target-marker'), markerText: q('#tm-text'), markerArrow: q('#target-marker .tm-arrow'), fps: q('#fps'),
      mapWrap: q('#hud-map-wrap'), map: q('#minimap'), hints: q('.hud-hints'), touch: q('#touch-controls'),
      starEls: Array.from(q('#hud-stars').children),
      integrityWrap: q('#hud-integrity'), integrityFill: q('#hud-integrity-fill'), integrityVal: q('#hud-integrity-val'),
    };
    this._hudLastHealth = undefined; this._hitFlash = 0;
    this._hudCache = {};
    this._hudRouteKey = null;
    this._mmKey = null;
  }

  _hudSet(key, el, value, prop = 'textContent') {
    if (this._hudCache[key] === value) return;
    this._hudCache[key] = value;
    if (el) el[prop] = value;
  }

  updateHud(game, dt) {
    const hud = this.root.querySelector('#hud');
    if (!hud || hud.classList.contains('hidden')) return;
    if (!this._hudEls) this._initHudEls();
    const e = this._hudEls, ph = game.physics, s = game.session, w = game.world;
    if (!ph || !s || !w) return;
    const st = this.store.settings, def = w.def, route = w.route, tel = ph.telemetry;
    const obj = s.objectives();
    const isFree = s.mode === 'freeroam';

    // Units + speed
    const mph = st.units === 'mph';
    const spd = tel.kmh * (mph ? 0.621371 : 1);
    this._hudSet('unit', e.unit, mph ? 'MPH' : 'KM/H');
    this._hudSet('speed', e.speed, String(Math.round(spd)));
    const maxScale = mph ? 125 : 200;
    const arc = clamp01(spd / maxScale) * 100;
    const arcStr = (100 - arc).toFixed(1);
    if (this._hudCache.arc !== arcStr) { this._hudCache.arc = arcStr; e.speedFill.style.strokeDashoffset = arcStr; e.speedFill.classList.toggle('hot', spd / maxScale > 0.82); }
    this._hudSet('gear', e.gear, tel.gear);
    this._hudSet('lowCls', e.low, tel.lowRange ? 'low-badge' : 'low-badge hidden', 'className');

    // Timer
    this._hudSet('timer', e.timer, this._clock(s.timer));
    if (!s.started) this._hudSet('timerSub', e.timerSub, isFree ? 'DRIVE TO START THE CLOCK' : 'DRIVE TO START THE CLOCK');
    else if (s.finished) this._hudSet('timerSub', e.timerSub, 'FINISHED');
    else this._hudSet('timerSub', e.timerSub, `SILVER ${formatTime(route.silverTime, true)}  ·  GOLD ${formatTime(route.goldTime, true)}`);
    e.timer.classList.toggle('running', s.started && !s.finished);
    // Live star potential
    const live = [s.started && !s.finished, s.started && !s.finished && obj.silver, s.started && !s.finished && obj.gold];
    if (s.finished) { live[0] = s.stars >= 1; live[1] = s.stars >= 2; live[2] = s.stars >= 3; }
    for (let i = 0; i < 3; i++) {
      const want = live[i] ? 'lit' : '';
      if (e.starEls[i].className !== want) e.starEls[i].className = want;
    }
    this._hudSet('style', e.style, String(Math.round(s.style)));

    // Vehicle integrity: flashes on damage, colour-coded, pulses when wrecked.
    const healthPct = Math.round(clamp(tel.health ?? 100, 0, 100));
    if (this._hudLastHealth === undefined) this._hudLastHealth = healthPct;
    if (healthPct < this._hudLastHealth - 0.5) this._hitFlash = 0.5;
    this._hudLastHealth = healthPct;
    if (this._hitFlash > 0) this._hitFlash = Math.max(0, this._hitFlash - dt);
    this._hudSet('health', e.integrityVal, `${healthPct}%`);
    if (this._hudCache.healthW !== healthPct) { this._hudCache.healthW = healthPct; e.integrityFill.style.width = `${healthPct}%`; }
    const hcls = `hud-integrity glass${healthPct < 25 ? ' crit' : healthPct < 55 ? ' warn' : ''}${this._hitFlash > 0.01 ? ' hit' : ''}${tel.wrecked ? ' wrecked' : ''}`;
    if (this._hudCache.healthCls !== hcls) { this._hudCache.healthCls = hcls; e.integrityWrap.className = hcls; }

    // Mission strip
    this._hudSet('terrain', e.terrain, `${def.name.toUpperCase()} · ${def.difficulty.toUpperCase()}`);
    this._hudSet('mode', e.mode, isFree ? 'FREE ROAM' : `EXPEDITION · ${route.checkpointCount} CP`);
    const key = `${def.id}:${w.variant}:${s.mode}`;
    if (this._hudRouteKey !== key) {
      this._hudRouteKey = key;
      e.progress.innerHTML = route.gates.map((g, i) => `<i data-g="${i}" title="${g.kind === 'finish' ? 'Finish' : 'Checkpoint ' + g.number}">${g.kind === 'finish' ? 'F' : g.number}</i>`).join('');
      this._hudDots = Array.from(e.progress.children);
    }
    for (let i = 0; i < this._hudDots.length; i++) {
      const done = !!s.gatesDone[i];
      const next = !isFree && s.nextGate === i && !s.finished;
      const cls = done ? 'done' : next ? 'next' : '';
      if (this._hudDots[i].className !== cls) this._hudDots[i].className = cls;
    }
    // Caches
    this._hudSet('caches', e.caches, `${s.cachesFound}/${route.caches.length}`);
    this._hudSet('vehicle', e.vehicle, game.model.spec.name.toUpperCase());

    // Next target label + distance
    const target = s.finished ? null : s.getTarget(ph);
    let tDist = null;
    if (target) {
      const dx = target.x - ph.pos.x, dz = target.z - ph.pos.z;
      const dy = (target.y + 1.0) - ph.pos.y;
      tDist = Math.hypot(dx, dy, dz);
      const label = target.kind === 'finish' ? 'FINISH ARCH' : target.kind === 'cache' ? `SUPPLY CACHE ${target.number}` : `CHECKPOINT ${String(target.number).padStart(2, '0')}`;
      this._hudSet('tLabel', e.targetLabel, label);
      this._hudSet('tDist', e.targetDist, `${Math.round(tDist)} m`);
      const mlabel = target.kind === 'finish' ? 'FINISH' : target.kind === 'cache' ? `CACHE ${target.number}` : `CP ${String(target.number).padStart(2, '0')}`;
      this._hudSet('tmText', e.markerText, `${mlabel} · ${Math.round(tDist)} m`);
      e.marker.classList.remove('hidden');
      this._updateTargetMarker(target, game, tDist);
    } else {
      this._hudSet('tLabel', e.targetLabel, isFree ? 'FREE ROAM' : 'EXPEDITION COMPLETE');
      this._hudSet('tDist', e.targetDist, s.finished ? '—' : '');
      e.marker.classList.add('hidden');
    }

    // Air widget
    if (tel.airborne && s.currentAir > 0.28 && !s.finished) {
      e.air.classList.remove('hidden');
      this._hudSet('air', e.airTime, s.currentAir.toFixed(1));
    } else if (!e.air.classList.contains('hidden')) {
      e.air.classList.add('hidden');
    }

    // Minimap
    e.mapWrap.classList.toggle('hidden', !st.showMinimap);
    if (st.showMinimap) {
      this._ensureMinimapBase(w);
      this._mmFrames = (this._mmFrames || 0) + 1;
      if (this._mmFrames % 2 === 0 || !this._mmDrawnFor || this._mmDrawnFor !== this._hudRouteKey) {
        this._drawMinimap(w, ph, s);
        this._mmDrawnFor = this._hudRouteKey;
      }
    }

    // Hints & overlays
    e.hints?.classList.toggle('hidden', !st.showGuide);
    if (e.touch) e.touch.classList.toggle('enabled', game.input.enabled);
    // FPS
    if (st.showFps) {
      e.fps.classList.remove('hidden');
      this._hudSet('fps', e.fps, `${Math.round(game.fpsAvg)} FPS`);
    } else if (!e.fps.classList.contains('hidden')) e.fps.classList.add('hidden');
  }

  _clock(t) {
    if (!Number.isFinite(t) || t < 0) t = 0;
    const m = Math.floor(t / 60), s = Math.floor(t % 60), d = Math.floor((t % 1) * 10);
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${d}`;
  }

  _updateTargetMarker(target, game, dist) {
    const e = this._hudEls;
    const cam = game.camera;
    const W = window.innerWidth, H = window.innerHeight;
    const yOff = target.kind === 'cache' ? 1.9 : 4.2;
    const v = this._proj.set(target.x, target.y + yOff, target.z);
    const cs = this._projCS.copy(v).applyMatrix4(cam.matrixWorldInverse);
    v.project(cam);
    const behind = cs.z > 0;
    const on = !behind && v.x > -0.82 && v.x < 0.82 && v.y > -0.62 && v.y < 0.7;
    if (on) {
      const sx = (v.x * 0.5 + 0.5) * W, sy = (-v.y * 0.5 + 0.5) * H;
      e.marker.style.transform = `translate(${sx.toFixed(1)}px, ${sy.toFixed(1)}px) translate(-50%, -50%)`;
      e.marker.classList.add('on');
      e.markerArrow.style.transform = 'rotate(180deg)';
    } else {
      let dx = v.x, dy = -v.y;
      if (behind) { dx = -dx; dy = -dy; }
      if (!Number.isFinite(dx) || !Number.isFinite(dy) || (Math.abs(dx) < 1e-4 && Math.abs(dy) < 1e-4)) { dx = 0; dy = 1; }
      const len = Math.hypot(dx, dy); dx /= len; dy /= len;
      const cx = W / 2, cy = H * 0.48;
      const rx = Math.min(W * 0.36, 560), ry = Math.min(H * 0.34, 285);
      // Keep clear of the top timer card.
      const s = 1 / Math.sqrt((dx / rx) ** 2 + (dy / ry) ** 2);
      const px = cx + dx * s, py = Math.max(cy + 20, cy + dy * s);
      const ang = Math.atan2(dy, dx) * 180 / Math.PI + 90;
      e.marker.style.transform = `translate(${px.toFixed(1)}px, ${py.toFixed(1)}px) translate(-50%, -50%)`;
      e.marker.classList.remove('on');
      e.markerArrow.style.transform = `rotate(${ang.toFixed(1)}deg)`;
    }
  }

  _ensureMinimapBase(world) {
    const key = `${world.def.id}:${world.variant}:${world.seed}`;
    if (this._mmKey === key && this._mmBase) return;
    this._mmKey = key;
    const R = 116, S = 256, G = 144;
    const field = world.field, def = world.def, fluid = def.fluid;
    const base = document.createElement('canvas'); base.width = base.height = S;
    const bctx = base.getContext('2d');
    const small = document.createElement('canvas'); small.width = small.height = G;
    const sctx = small.getContext('2d');
    const img = sctx.createImageData(G, G);
    const smp = {}; const rgb = [0, 0, 0];
    const l2s = (v) => Math.pow(clamp01(v), 1 / 2.2);
    const sun = def.sky.sunDir; const sl = Math.hypot(sun[0], sun[1], sun[2]) || 1;
    const lx = sun[0] / sl, ly = sun[1] / sl, lz = sun[2] / sl;
    for (let py = 0; py < G; py++) {
      for (let px = 0; px < G; px++) {
        const x = -R + (px / (G - 1)) * 2 * R, z = -R + (py / (G - 1)) * 2 * R;
        field.sample(x, z, 1.3, smp);
        field.colorAt(x, z, smp.h, smp.slope, 99, rgb);
        const dot = smp.nx * lx + smp.ny * ly + smp.nz * lz;
        const shade = clamp(0.72 + 0.55 * Math.max(0, dot), 0.58, 1.28);
        let r = l2s(rgb[0] * shade), g = l2s(rgb[1] * shade), b = l2s(rgb[2] * shade);
        if (fluid && smp.h < fluid.level) {
          const depth = clamp01((fluid.level - smp.h) / 1.5);
          let fc;
          if (fluid.type === 'lava') fc = [1.0, 0.38 + 0.42 * (1 - depth), 0.1];
          else if (fluid.type === 'mud') fc = [0.2, 0.19, 0.13];
          else fc = [0.12, 0.36 + 0.08 * (1 - depth), 0.42];
          r = lerp(r, fc[0], 0.8); g = lerp(g, fc[1], 0.8); b = lerp(b, fc[2], 0.8);
        }
        const i = (py * G + px) * 4;
        img.data[i] = Math.round(clamp01(r) * 255); img.data[i + 1] = Math.round(clamp01(g) * 255); img.data[i + 2] = Math.round(clamp01(b) * 255); img.data[i + 3] = 255;
      }
    }
    sctx.putImageData(img, 0, 0);
    bctx.imageSmoothingEnabled = true; bctx.imageSmoothingQuality = 'high';
    bctx.drawImage(small, 0, 0, S, S);
    // Slight inner vignette for depth.
    const grad = bctx.createRadialGradient(S / 2, S / 2, S * 0.28, S / 2, S / 2, S * 0.72);
    grad.addColorStop(0, 'rgba(0,0,0,0)'); grad.addColorStop(1, 'rgba(4,8,7,0.45)');
    bctx.fillStyle = grad; bctx.fillRect(0, 0, S, S);
    // Route line.
    const sc = S / (2 * R);
    const toPx = (x) => S / 2 + x * sc;
    bctx.lineCap = 'round'; bctx.lineJoin = 'round';
    bctx.beginPath();
    world.route.samples.forEach((p, i) => { const x = toPx(p.x), y = toPx(p.z); if (i) bctx.lineTo(x, y); else bctx.moveTo(x, y); });
    bctx.closePath();
    bctx.strokeStyle = 'rgba(6,10,9,0.78)'; bctx.lineWidth = 7; bctx.stroke();
    bctx.strokeStyle = '#ffb238'; bctx.lineWidth = 3; bctx.stroke();
    this._mmBase = base; this._mmRadius = R;
  }

  _drawMinimap(world, ph, session) {
    const canvas = this._hudEls.map; if (!canvas || !this._mmBase) return;
    const ctx = canvas.getContext('2d'); const S = canvas.width, cx = S / 2, cy = S / 2, rad = S / 2 - 10;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, S, S);
    ctx.save();
    ctx.beginPath(); ctx.arc(cx, cy, rad, 0, Math.PI * 2); ctx.clip();
    ctx.drawImage(this._mmBase, 0, 0, S, S);
    const sc = S / (2 * this._mmRadius); const px = (x) => cx + x * sc, pz = (z) => cy + z * sc;
    // Gates
    world.route.gates.forEach((gate, i) => {
      const done = !!session.gatesDone[i];
      const next = session.mode === 'expedition' && session.nextGate === i && !session.finished;
      const x = px(gate.x), y = pz(gate.z);
      const col = done ? '#7cc4a1' : next ? '#ffb238' : '#6fe3c1';
      if (next) {
        const pr = 12 + 4 * Math.sin(world.elapsed * 5);
        ctx.beginPath(); ctx.arc(x, y, pr, 0, Math.PI * 2); ctx.fillStyle = 'rgba(255,178,56,0.24)'; ctx.fill();
      }
      ctx.beginPath(); ctx.arc(x, y, next ? 8 : 6, 0, Math.PI * 2);
      ctx.fillStyle = col; ctx.fill();
      ctx.lineWidth = 2.5; ctx.strokeStyle = 'rgba(7,11,10,0.9)'; ctx.stroke();
      if (gate.kind === 'finish') {
        ctx.fillStyle = '#12201c'; ctx.font = '700 9px Inter, Arial, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('F', x, y + 0.5);
      }
    });
    // Caches
    world.route.caches.forEach((c, i) => {
      if (session.cachesDone[i]) return;
      const x = px(c.x), y = pz(c.z);
      ctx.save(); ctx.translate(x, y); ctx.rotate(Math.PI / 4);
      const s = 9;
      ctx.fillStyle = '#ffd45c'; ctx.strokeStyle = 'rgba(7,11,10,0.92)'; ctx.lineWidth = 2.5;
      ctx.fillRect(-s / 2, -s / 2, s, s); ctx.strokeRect(-s / 2, -s / 2, s, s);
      ctx.restore();
    });
    // Player arrow
    const q = ph.quat;
    const yaw = Math.atan2(2 * (q.w * q.y + q.x * q.z), 1 - 2 * (q.y * q.y + q.x * q.x));
    ctx.save();
    ctx.translate(px(ph.pos.x), pz(ph.pos.z)); ctx.rotate(-yaw);
    ctx.beginPath(); ctx.arc(0, 0, 16, 0, Math.PI * 2); ctx.strokeStyle = 'rgba(255,255,255,0.28)'; ctx.lineWidth = 2.5; ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, -17); ctx.lineTo(11, 12); ctx.lineTo(0, 6); ctx.lineTo(-11, 12); ctx.closePath();
    ctx.fillStyle = '#ffffff'; ctx.fill(); ctx.lineWidth = 3; ctx.strokeStyle = '#0a100f'; ctx.stroke();
    ctx.restore();
    ctx.restore();
  }
}
