import { deepMerge, deepClone } from './util.js';

// Graphics presets only contain graphics fields; tweaking any slider switches
// the preset label to "custom" without losing the other settings.
export const QUALITY_PRESETS = {
  low: { resolutionScale: 0.72, shadows: 'off', postprocess: false, bloom: false, antialias: false, terrainDetail: 'low', vegetation: 0.45, particles: 'low', viewDistance: 85 },
  medium: { resolutionScale: 0.9, shadows: 'low', postprocess: true, bloom: false, antialias: true, terrainDetail: 'medium', vegetation: 0.75, particles: 'medium', viewDistance: 100 },
  high: { resolutionScale: 1.0, shadows: 'high', postprocess: true, bloom: true, antialias: true, terrainDetail: 'high', vegetation: 1.0, particles: 'high', viewDistance: 110 },
  ultra: { resolutionScale: 1.15, shadows: 'ultra', postprocess: true, bloom: true, antialias: true, terrainDetail: 'ultra', vegetation: 1.35, particles: 'ultra', viewDistance: 130 },
};

export const GRAPHICS_KEYS = ['resolutionScale', 'shadows', 'postprocess', 'bloom', 'antialias', 'terrainDetail', 'vegetation', 'particles', 'viewDistance'];

export const DEFAULT_SETTINGS = {
  quality: 'high',
  resolutionScale: 1.0,
  shadows: 'high',
  postprocess: true,
  bloom: true,
  antialias: true,
  terrainDetail: 'high',
  vegetation: 1.0,
  particles: 'high',
  viewDistance: 110,
  fov: 70,
  cameraShake: true,
  showFps: false,
  // Audio
  masterVolume: 0.8,
  engineVolume: 0.72,
  ambienceVolume: 0.6,
  musicVolume: 0.42,
  uiVolume: 0.65,
  // Controls & gameplay
  steeringSensitivity: 1.0,
  stabilityAssist: true,
  autoReset: true,
  units: 'kmh',
  cameraMode: 'chase',
  showMinimap: true,
  showGuide: true,
};

export const DEFAULT_PROGRESS = {
  best: {},
  lastTerrain: 'pine',
  lastVehicle: 'trailscout',
  liveryByVehicle: {},
  variants: {},
  seenIntro: false,
};

export function applyPreset(settings, presetId) {
  const preset = QUALITY_PRESETS[presetId];
  if (!preset) return settings;
  const next = { ...settings, ...deepClone(preset), quality: presetId };
  return next;
}

export function applyGraphicChange(settings, key, value) {
  let next = { ...settings, [key]: value };
  if (GRAPHICS_KEYS.includes(key)) {
    const preset = QUALITY_PRESETS[next.quality];
    const matches = preset && GRAPHICS_KEYS.every((k) => preset[k] === next[k]);
    if (!matches) next.quality = 'custom';
  }
  return next;
}
