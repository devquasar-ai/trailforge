import { deepMerge, deepClone, clamp } from './util.js';
import { DEFAULT_SETTINGS, DEFAULT_PROGRESS, QUALITY_PRESETS, GRAPHICS_KEYS, applyPreset } from './settings.js';
import { VEHICLE_BY_ID, unlockedVehicles, unlockedLiveries } from '../vehicles/vehicleData.js';
import { TERRAIN_BY_ID } from '../game/terrains.js';

const KEY = 'trailforge.save.v2';

function sanitizeSettings(raw) {
  const s = deepMerge(DEFAULT_SETTINGS, raw && typeof raw === 'object' ? raw : {});
  s.masterVolume = clamp(Number(s.masterVolume) || 0, 0, 1);
  s.engineVolume = clamp(Number(s.engineVolume) || 0, 0, 1);
  s.ambienceVolume = clamp(Number(s.ambienceVolume) || 0, 0, 1);
  s.musicVolume = clamp(Number(s.musicVolume) || 0, 0, 1);
  s.uiVolume = clamp(Number(s.uiVolume) || 0, 0, 1);
  s.resolutionScale = clamp(Number(s.resolutionScale) || 1, 0.5, 1.5);
  s.vegetation = clamp(Number(s.vegetation) || 1, 0.2, 1.5);
  s.viewDistance = clamp(Number(s.viewDistance) || 110, 60, 140);
  s.fov = clamp(Number(s.fov) || 70, 50, 95);
  s.steeringSensitivity = clamp(Number(s.steeringSensitivity) || 1, 0.5, 1.5);
  if (!['low', 'medium', 'high', 'ultra', 'custom'].includes(s.quality)) s.quality = 'custom';
  if (!['off', 'low', 'high', 'ultra'].includes(s.shadows)) s.shadows = 'high';
  if (!['low', 'medium', 'high', 'ultra'].includes(s.terrainDetail)) s.terrainDetail = 'high';
  if (!['low', 'medium', 'high', 'ultra'].includes(s.particles)) s.particles = 'high';
  if (!['kmh', 'mph'].includes(s.units)) s.units = 'kmh';
  if (!['chase', 'close', 'hood'].includes(s.cameraMode)) s.cameraMode = 'chase';
  return s;
}

export class SaveStore {
  constructor() {
    this.settings = sanitizeSettings(DEFAULT_SETTINGS);
    this.progress = deepClone(DEFAULT_PROGRESS);
    this._listeners = new Set();
    this.load();
  }

  load() {
    try {
      const raw = localStorage.getItem(KEY);
      if (!raw) return;
      const data = JSON.parse(raw);
      if (data && typeof data === 'object') {
        this.settings = sanitizeSettings(data.settings);
        const p = deepMerge(DEFAULT_PROGRESS, data.progress && typeof data.progress === 'object' ? data.progress : {});
        p.best = p.best && typeof p.best === 'object' ? p.best : {};
        p.liveryByVehicle = p.liveryByVehicle && typeof p.liveryByVehicle === 'object' ? p.liveryByVehicle : {};
        p.variants = p.variants && typeof p.variants === 'object' ? p.variants : {};
        this.progress = p;
      }
    } catch (e) {
      console.warn('Save load failed; starting fresh.', e);
    }
    this._validateSelections();
  }

  _validateSelections() {
    const p = this.progress;
    if (!TERRAIN_BY_ID[p.lastTerrain]) p.lastTerrain = 'pine';
    const stars = this.totalStars();
    const avail = unlockedVehicles(stars);
    if (!VEHICLE_BY_ID[p.lastVehicle] || !avail.includes(p.lastVehicle)) p.lastVehicle = avail[0] || 'trailscout';
    const livs = unlockedLiveries(stars);
    for (const [vid, lid] of Object.entries(p.liveryByVehicle)) {
      if (!VEHICLE_BY_ID[vid] || !livs.includes(lid)) p.liveryByVehicle[vid] = 'factory';
    }
  }

  save() {
    try {
      localStorage.setItem(KEY, JSON.stringify({ version: 2, settings: this.settings, progress: this.progress }));
    } catch (e) { /* storage may be unavailable (private mode) — game still works */ }
  }

  onChange(fn) { this._listeners.add(fn); return () => this._listeners.delete(fn); }
  _emit() { for (const fn of this._listeners) fn(this); }

  updateSettings(patch) {
    const merged = { ...this.settings, ...patch };
    const graphicsTouched = GRAPHICS_KEYS.some((k) => k in patch);
    if (graphicsTouched && !('quality' in patch)) {
      const match = Object.keys(QUALITY_PRESETS).find((pid) => GRAPHICS_KEYS.every((k) => merged[k] === QUALITY_PRESETS[pid][k]));
      merged.quality = match || 'custom';
    }
    this.settings = sanitizeSettings(merged);
    this.save();
    return this.settings;
  }

  setQuality(presetId) {
    if (presetId === 'custom') return this.settings;
    this.settings = sanitizeSettings(applyPreset(this.settings, presetId));
    this.save();
    return this.settings;
  }

  resetSettings() {
    this.settings = sanitizeSettings(applyPreset(DEFAULT_SETTINGS, 'high'));
    this.settings = sanitizeSettings(DEFAULT_SETTINGS);
    this.save();
    return this.settings;
  }

  resetProgress() {
    this.progress = deepClone(DEFAULT_PROGRESS);
    this.save();
    this._emit();
  }

  // ── Progress helpers ───────────────────────────────────────────────────────
  totalStars() {
    let n = 0;
    for (const t of Object.values(this.progress.best || {})) n += clamp(Number(t?.stars) || 0, 0, 3);
    return n;
  }

  starsFor(terrainId) { return clamp(Number(this.progress.best?.[terrainId]?.stars) || 0, 0, 3); }
  bestFor(terrainId) { return this.progress.best?.[terrainId] || null; }
  isVehicleUnlocked(id) { const v = VEHICLE_BY_ID[id]; return !!v && this.totalStars() >= v.unlockStars; }
  isLiveryUnlocked(lic) { return this.totalStars() >= lic.unlockStars; }
  liveryFor(vehicleId) { return this.progress.liveryByVehicle[vehicleId] || 'factory'; }
  setLastTerrain(id) { if (TERRAIN_BY_ID[id]) { this.progress.lastTerrain = id; this.save(); } }
  setLastVehicle(id) { if (this.isVehicleUnlocked(id)) { this.progress.lastVehicle = id; this.save(); } }
  setLivery(vehicleId, liveryId) { this.progress.liveryByVehicle[vehicleId] = liveryId; this.save(); }
  variantFor(terrainId) { return this.progress.variants[terrainId] || 0; }
  setVariant(terrainId, v) { this.progress.variants[terrainId] = v; this.save(); }

  // Records a finished expedition. Returns { newBestTime, newBestStars, starsGained, unlockedVehicle, unlockedLiveries }.
  recordRun(terrainId, run) {
    const prevStars = this.starsFor(terrainId);
    const beforeVehicles = unlockedVehicles(this.totalStars());
    const beforeLivs = unlockedLiveries(this.totalStars());
    const prev = this.progress.best[terrainId] || { stars: 0, bestTime: null, caches: 0, style: 0, topSpeed: 0 };
    const stars = clamp(Math.max(prev.stars || 0, run.stars || 0), 0, 3);
    const newBestTime = prev.bestTime == null || (run.time != null && run.time < prev.bestTime);
    this.progress.best[terrainId] = {
      stars,
      bestTime: newBestTime ? Math.round(run.time * 1000) / 1000 : prev.bestTime,
      caches: Math.max(prev.caches || 0, run.caches || 0),
      style: Math.max(prev.style || 0, run.style || 0),
      topSpeed: Math.max(prev.topSpeed || 0, run.topSpeed || 0),
      lastTime: Math.round(run.time * 1000) / 1000,
    };
    this.save();
    const afterStars = this.totalStars();
    const afterVehicles = unlockedVehicles(afterStars);
    const afterLivs = unlockedLiveries(afterStars);
    this._validateSelections();
    this._emit();
    return {
      prevStars, stars, newStars: stars > prevStars, newBestTime, starsGained: stars - prevStars,
      unlockedVehicle: afterVehicles.find((v) => !beforeVehicles.includes(v)) || null,
      unlockedLiveries: afterLivs.filter((l) => !beforeLivs.includes(l)),
      totalStars: afterStars,
    };
  }
}
