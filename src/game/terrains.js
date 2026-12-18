import { Noise2D } from '../core/noise.js';
import { clamp01, lerp, smoothstep, lin, mulberry32 } from '../core/util.js';

// ─────────────────────────────────────────────────────────────────────────────
// Terrain biome registry.
//
// Each biome is pure data + a pure height function + a pure color function.
// That keeps gameplay physics identical in the browser and in Node simulations.
// To add a terrain: add an entry here (height, col, sky, fluid, decor, route).
// ─────────────────────────────────────────────────────────────────────────────

export const WORLD_HALF = 170;
export const WORLD_SIZE = WORLD_HALF * 2;
export const PLAY_RADIUS = 112;
// Natural boulder-ring guard around the playable bowl (routes/caches stay inside ≈106 m).
export const BOUNDARY_RADIUS = 116;

function rim(x, z, c, r0, r1, amp, ridgeAmp, roughAmp, phase = 0) {
  const r = Math.hypot(x, z);
  if (r <= r0 - 6) return 0;
  const a = Math.atan2(z, x);
  const edge = r0 + 4 * Math.sin(a * 3 + 1.3 + phase) + 2.5 * Math.sin(a * 5 - 0.4 + phase * 2);
  const t = smoothstep(edge, r1, r);
  if (t <= 0) return 0;
  return t * (amp + ridgeAmp * c.ridged(x * 0.019 + 3.7 + phase, z * 0.019 - 2.2, 4) + roughAmp * c.fbm(x * 0.07, z * 0.07, 2));
}

function pal(obj) {
  const out = {};
  for (const k of Object.keys(obj)) out[k] = lin(obj[k]);
  return out;
}

function set(out, a) {
  out[0] = a[0];
  out[1] = a[1];
  out[2] = a[2];
  return out;
}

function mixTo(out, a, t) {
  out[0] += (a[0] - out[0]) * t;
  out[1] += (a[1] - out[1]) * t;
  out[2] += (a[2] - out[2]) * t;
  return out;
}

export function makeTerrainContext(seed) {
  const s = seed >>> 0;
  const n = new Noise2D(s);
  const n2 = new Noise2D((s ^ 0x9e3779b9) >>> 0);
  return {
    n,
    n2,
    seed: s,
    fbm(x, y, o = 4, l = 2, g = 0.5) { return n.fbm(x, y, o, l, g); },
    ridged(x, y, o = 4, l = 2.05, g = 0.5) { return n.ridged(x, y, o, l, g); },
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// 1. PINE RIDGE — alpine forest, snow caps, glacier tarn
// ─────────────────────────────────────────────────────────────────────────────
const pinePal = pal({
  grassDark: '#344a2e', grassLight: '#70864a', meadow: '#929a58', rock: '#7b8180',
  rockDark: '#444b52', snow: '#eef3f9', shore: '#928a70', trail: '#7c6a50',
});

const PINE = {
  id: 'pine', name: 'Pine Ridge', region: 'Alpine Passage', number: '01',
  difficulty: 'Easy', level: 1, icon: 'pine', accent: '#77c9a3',
  description: 'Cold morning air, loamy forest trails and a mirror-still tarn. A flowing loop over soft ridges — the perfect place to learn your rig.',
  conditions: ['Loam & bedrock', 'Clear dawn · 6°C', 'All-rounder'],
  defaultSeed: 4821, terrain: { detail: 'alpine' },
  trailWidth: 2.6, trailColor: pinePal.trail,
  height(x, z, c) {
    const roll = c.fbm(x * 0.012 + 3.1, z * 0.012 - 1.7, 4);
    const bumps = c.fbm(x * 0.045 - 2.0, z * 0.045 + 5.0, 3);
    const ridge = c.ridged(x * 0.010 + 11, z * 0.010 + 4, 4);
    let h = 13.0 + roll * 6.2 + bumps * 1.2 + (ridge - 0.45) * 5.0;
    // Glacier tarn bowl inside the route loop, west of centre.
    const dx = x + 32, dz = z - 24;
    const lx = dx * 0.92 + dz * 0.38, lz = -dx * 0.38 + dz * 0.92;
    const lake = 1 - smoothstep(0.60, 1.0, Math.hypot(lx / 34, lz / 27));
    if (lake > 0) h = lerp(h, 1.55 + bumps * 0.5 + roll * 0.25, lake * 0.97);
    h += rim(x, z, c, 117, 172, 20, 12, 3, 0.3);
    return h;
  },
  col(h, slope, x, z, c, out) {
    const P = pinePal;
    const n = c.fbm(x * 0.035 + 1.3, z * 0.035 - 2.2, 3) * 0.5 + 0.5;
    const nf = c.n2.noise(x * 0.22, z * 0.22) * 0.5 + 0.5;
    set(out, P.grassDark);
    mixTo(out, P.grassLight, smoothstep(0.22, 0.8, n));
    const meadow = smoothstep(0.55, 0.85, c.n2.noise(x * 0.09 + 5.1, z * 0.09 - 3.2) * 0.5 + 0.5);
    mixTo(out, P.meadow, meadow * 0.65);
    mixTo(out, P.rock, smoothstep(0.33, 0.78, slope + (nf - 0.5) * 0.08));
    mixTo(out, P.rockDark, smoothstep(0.55, 0.95, slope) * 0.6);
    const snowT = smoothstep(26.5, 32.0, h + (n - 0.5) * 5.0) * (1 - smoothstep(0.6, 1.0, slope));
    mixTo(out, P.snow, snowT);
    const shoreT = 1 - smoothstep(3.2, 4.4, h + (n - 0.5) * 0.8);
    mixTo(out, P.shore, shoreT * 0.9);
    const v = 0.9 + nf * 0.18;
    out[0] *= v; out[1] *= v; out[2] *= v;
    return out;
  },
  fluid: {
    type: 'water', level: 2.9,
    shallow: '#63b0aa', deep: '#0c3442', foam: '#e9f5f3', sunTint: '#ffe9c9',
    opacity: 0.9, waveScale: 1.0, flowSpeed: 0.22, reflectivity: 0.92, roughness: 0.11,
  },
  surface: { grip: 1.0, drag: 0.0 },
  sky: {
    zenith: '#1c5aa3', mid: '#6ba8da', horizon: '#eee6d2',
    sunDir: [0.66, 0.40, -0.12], sunColor: '#ffe4b6', sunIntensity: 5.2,
    hemiSky: '#c4dcff', hemiGround: '#56604a', hemiIntensity: 1.85,
    exposure: 1.16, fogColor: '#c3d3dd', fogDensity: 0.0030,
    clouds: { cover: 0.34, sharpness: 0.55, speed: 0.008, scale: 1.0, light: '#fff4e4', shadow: '#8fa4bf' },
    stars: 0, envIntensity: 0.85, headlights: 0.35,
    grade: { sat: 1.08, contrast: 1.04, tint: [1.0, 1.01, 0.99], lift: [0.0, 0.004, 0.008] },
  },
  decor: {
    trees: { kind: 'pine', count: 360, minH: 4.2, maxH: 36, minSlope: 0, maxSlope: 0.72, scale: [0.75, 1.65], colors: ['#274630', '#34583a', '#3f6642', '#4a7046'] },
    rocks: { kind: 'rock', count: 150, minSlope: 0.05, maxSlope: 0.8, scale: [0.35, 1.9], colors: ['#7b8186', '#646b70', '#8b8f8f'] },
    ground: { kind: 'tuft', count: 4200, maxSlope: 0.45, scale: [0.55, 1.25], colors: ['#5d7838', '#738d44', '#89964c', '#4c6a36'] },
    ground2: { kind: 'flower', count: 950, maxSlope: 0.34, scale: [0.85, 1.45], colors: ['#fff4df', '#ffe27a', '#e6c9ff', '#ffd3dc', '#ffffff'] },
    landmarks: ['cairn'],
  },
  route: { startAngle: -2.25, baseRadius: 84, wobble: 6, cpCount: 7, minClear: 1.0, avgSilver: 9.15, avgGold: 11.65, extraTime: 7 },
  weather: 'motes', dust: { color: '#b7a686', alpha: 0.32, size: 1.0, tracks: '#3d3226' },
  mist: { count: 26, color: '#e2ebef', opacity: 0.16, size: [16, 34], lift: [1.0, 3.4] },
  soundscape: 'alpine',
};

// ─────────────────────────────────────────────────────────────────────────────
// 2. COPPER CANYON — layered sandstone mesas & a meandering dry riverbed
// ─────────────────────────────────────────────────────────────────────────────
const canyonPal = pal({
  sand: '#d79b62', sandLight: '#e4b47c', red: '#a34b2d', orange: '#c86d3e',
  dark: '#6f3025', cream: '#dbab7d', trail: '#caa47b',
});

const CANYON = {
  id: 'canyon', name: 'Copper Canyon', region: 'Red Rock Badlands', number: '02',
  difficulty: 'Moderate', level: 2, icon: 'canyon', accent: '#f08b55',
  description: 'Layered mesas, tight terraced ledges and a winding dry riverbed. Golden hour turns every sandstone wall a different shade of fire.',
  conditions: ['Sandstone ledges', 'Golden hour · 24°C', 'Momentum helps'],
  defaultSeed: 9137, terrain: { detail: 'sandstone' },
  trailWidth: 2.6, trailColor: canyonPal.trail,
  height(x, z, c) {
    const roll = c.fbm(x * 0.011 + 7.2, z * 0.011 - 4.1, 4);
    const rid = c.ridged(x * 0.010 - 2.5, z * 0.010 + 8.0, 4);
    let h = 18.0 + roll * 5.5 + (rid - 0.45) * 8.0;
    const step = 3.6;
    const tt = h / step;
    const fl = Math.floor(tt);
    const fr = tt - fl;
    const st = (fl + smoothstep(0.04, 0.96, fr)) * step;
    h = lerp(h, st, 0.52);
    const curve = 31 * Math.sin(x * 0.0205 + 0.65) + 12 * Math.sin(x * 0.047 - 0.9) + 4 * Math.sin(z * 0.03);
    const cw = 15 + 4.5 * Math.sin(x * 0.032 + 0.4);
    const cd = Math.abs(z - curve);
    const cut = 1 - smoothstep(cw * 0.22, cw * 2.45, cd);
    const floorH = 7.2 + c.fbm(x * 0.055 + 1.0, z * 0.055 - 2.0, 2) * 1.2;
    h = lerp(h, floorH, cut * 0.93);
    h += rim(x, z, c, 116, 168, 24, 25, 4, 1.7);
    return h;
  },
  col(h, slope, x, z, c, out) {
    const P = canyonPal;
    const n = c.fbm(x * 0.03 + 4.2, z * 0.03 - 7.1, 3) * 0.5 + 0.5;
    const nf = c.n2.noise(x * 0.25, z * 0.25) * 0.5 + 0.5;
    const band = Math.sin(h * 1.55 + n * 4.8 + x * 0.022);
    set(out, P.red);
    mixTo(out, P.orange, 0.5 + 0.5 * band);
    if (band > 0.55) mixTo(out, P.dark, (band - 0.55) * 0.8);
    if (band < -0.35) mixTo(out, P.cream, (-0.35 - band) * 1.0);
    // Sandy plateau tops and canyon floor.
    const top = smoothstep(16.5, 19.5, h - (n - 0.5) * 3.0) * (1 - smoothstep(0.35, 0.7, slope));
    mixTo(out, P.sand, top * 0.5);
    const floor = 1 - smoothstep(8.8, 12.2, h + (n - 0.5) * 1.5);
    mixTo(out, P.sand, floor * 0.9);
    mixTo(out, P.sandLight, floor * 0.3 * n);
    // Shaded cliff faces.
    mixTo(out, P.dark, smoothstep(0.45, 0.95, slope) * 0.55);
    const v = 0.88 + nf * 0.22;
    out[0] *= v; out[1] *= v; out[2] *= v;
    return out;
  },
  fluid: null,
  surface: { grip: 1.0, drag: 0.0 },
  sky: {
    zenith: '#2b5b97', mid: '#dc9a6e', horizon: '#ffd49b',
    sunDir: [-0.70, 0.24, 0.50], sunColor: '#ffd08a', sunIntensity: 5.2,
    hemiSky: '#ffd7b0', hemiGround: '#7a4532', hemiIntensity: 1.65,
    exposure: 1.14, fogColor: '#edc49d', fogDensity: 0.0029,
    clouds: { cover: 0.28, sharpness: 0.6, speed: 0.006, scale: 1.15, light: '#ffe5c6', shadow: '#98687a' },
    stars: 0, envIntensity: 0.82, headlights: 0.5,
    grade: { sat: 1.1, contrast: 1.05, tint: [1.02, 1.0, 0.97], lift: [0.012, 0.004, -0.004] },
  },
  decor: {
    trees: { kind: 'cactus', count: 150, minH: 7.5, maxH: 23, minSlope: 0, maxSlope: 0.34, scale: [0.7, 1.5], colors: ['#4e7040', '#5c7c47', '#44633a'] },
    rocks: { kind: 'sandstone', count: 170, minSlope: 0.02, maxSlope: 0.9, scale: [0.45, 2.6], colors: ['#b4603c', '#9e4b2e', '#c77b4d', '#8a3f2a'] },
    ground: { kind: 'drybush', count: 2200, maxSlope: 0.35, scale: [0.5, 1.1], colors: ['#8a7a4c', '#9b8a58', '#6f7a4a', '#7c6a45'] },
    ground2: { kind: 'pebble', count: 520, maxSlope: 0.62, scale: [0.07, 0.22], colors: ['#b98a62', '#a47753', '#c99d75', '#8d684c'] },
    landmarks: ['arch'],
  },
  route: { startAngle: 0.55, baseRadius: 82, wobble: 8, cpCount: 7, minClear: 0.6, avgSilver: 8.75, avgGold: 11.1, extraTime: 7 },
  weather: 'dust', dust: { color: '#d8a676', alpha: 0.42, size: 1.1, tracks: '#6a3f2a' },
  mist: { count: 18, color: '#f1d3ae', opacity: 0.1, size: [18, 36], lift: [1.5, 4.5] },
  soundscape: 'desert',
};

// ─────────────────────────────────────────────────────────────────────────────
// 3. DUNE SEA — transverse dunes with razor crests and slip faces
// ─────────────────────────────────────────────────────────────────────────────
const dunePal = pal({
  deep: '#b67f47', mid: '#dba968', light: '#eec986', crest: '#f7dca5',
  rock: '#a66e4a', rockDark: '#7f4f37', trail: '#d9b681',
});

const DUNE = {
  id: 'dune', name: 'Dune Sea', region: 'Erg Namira', number: '03',
  difficulty: 'Moderate', level: 2, icon: 'dune', accent: '#ffc65c',
  description: 'Endless wind-carved ridges and steep slip faces under a hard blue sky. Carry momentum up the windward slopes and launch off the crests.',
  conditions: ['Loose sand', 'High sun · 38°C', 'Big air, soft landings'],
  defaultSeed: 2731, terrain: { detail: 'dune' },
  trailWidth: 2.4, trailColor: dunePal.trail,
  height(x, z, c) {
    const ang = 0.62, ca = Math.cos(ang), sa = Math.sin(ang);
    const u = x * ca + z * sa;
    const v = -x * sa + z * ca;
    const warp = c.fbm(x * 0.014 + 4.3, z * 0.014 - 2.1, 3);
    const warp2 = c.fbm(x * 0.04 - 1.0, z * 0.04 + 6.0, 2);
    const phase = (u + warp * 32) / 56 + 0.15;
    const f = phase - Math.floor(phase);
    const prof = f < 0.60 ? Math.pow(f / 0.60, 1.25) : 1 - smoothstep(0.60, 1.0, f);
    const phase2 = (v + warp2 * 30) / 42 + 0.6;
    const f2 = phase2 - Math.floor(phase2);
    const prof2 = f2 < 0.64 ? Math.pow(f2 / 0.64, 1.25) : 1 - smoothstep(0.64, 1.0, f2);
    const swell = c.fbm(x * 0.012 + 9, z * 0.012 + 2, 3);
    let h = 10.0 + prof * 7.4 + prof2 * 1.55 + swell * 2.8 + warp * 0.6;
    h += rim(x, z, c, 115, 168, 22, 27, 3, 2.8);
    return h;
  },
  col(h, slope, x, z, c, out) {
    const P = dunePal;
    const n = c.fbm(x * 0.03 + 1.0, z * 0.03 - 4.0, 3) * 0.5 + 0.5;
    const nf = c.n2.noise(x * 0.28, z * 0.28) * 0.5 + 0.5;
    set(out, P.deep);
    mixTo(out, P.mid, smoothstep(8.0, 14.5, h + (n - 0.5) * 3.0));
    mixTo(out, P.light, smoothstep(0.3, 0.85, n) * 0.7);
    const crest = smoothstep(15.0, 21.0, h + (n - 0.5) * 3.0);
    mixTo(out, P.crest, crest * 0.85);
    const slip = smoothstep(0.38, 0.62, slope);
    mixTo(out, P.rock, slip * 0.32);
    const mesa = smoothstep(29, 40, h) * (0.35 + 0.65 * smoothstep(0.35, 0.8, slope));
    mixTo(out, P.rock, mesa * 0.85);
    mixTo(out, P.rockDark, mesa * smoothstep(0.5, 0.9, slope) * 0.5);
    const v = 0.9 + nf * 0.17;
    out[0] *= v; out[1] *= v; out[2] *= v;
    return out;
  },
  fluid: null,
  surface: { grip: 0.94, drag: 0.012 },
  sky: {
    zenith: '#1765bf', mid: '#76b7e6', horizon: '#f5e9cf',
    sunDir: [0.34, 0.78, 0.42], sunColor: '#fff3d4', sunIntensity: 5.4,
    hemiSky: '#cfe8ff', hemiGround: '#a87c4a', hemiIntensity: 1.75,
    exposure: 1.07, fogColor: '#eedcbe', fogDensity: 0.0024,
    clouds: { cover: 0.18, sharpness: 0.65, speed: 0.007, scale: 1.25, light: '#ffffff', shadow: '#aebfd5' },
    stars: 0, envIntensity: 0.95, headlights: 0.0,
    grade: { sat: 1.08, contrast: 1.04, tint: [1.015, 1.0, 0.98], lift: [0.006, 0.002, -0.002] },
  },
  decor: {
    trees: { kind: 'drybush', count: 110, minH: 8, maxH: 26, minSlope: 0, maxSlope: 0.3, scale: [0.7, 1.5], colors: ['#7c7a4b', '#8f8552', '#6a6d44'] },
    rocks: { kind: 'sandstone', count: 130, minSlope: 0.05, maxSlope: 0.85, scale: [0.5, 3.2], colors: ['#c08a5c', '#ad7248', '#d39b68', '#9a623f'] },
    ground: { kind: 'drybush', count: 900, maxSlope: 0.3, scale: [0.4, 0.9], colors: ['#9a8754', '#ac9962', '#877547'] },
    ground2: { kind: 'pebble', count: 320, maxSlope: 0.5, scale: [0.06, 0.16], colors: ['#c9a06a', '#b78a57', '#dbb682'] },
    landmarks: ['arch'],
  },
  route: { startAngle: -1.1, baseRadius: 82, wobble: 9, cpCount: 7, minClear: 0.6, avgSilver: 8.0, avgGold: 9.8, extraTime: 7 },
  weather: 'sand', dust: { color: '#efd7a9', alpha: 0.45, size: 1.25, tracks: '#9c703f' },
  mist: { count: 14, color: '#f5e6c8', opacity: 0.11, size: [20, 40], lift: [1.5, 4.0] },
  soundscape: 'dunes',
};

// ─────────────────────────────────────────────────────────────────────────────
// 4. MIREFEN — flooded peat bog, walls of mist, cypress and reeds
// ─────────────────────────────────────────────────────────────────────────────
const mirePal = pal({
  mud: '#3b3122', wet: '#28241a', moss: '#566033', olive: '#78804a', reed: '#9c9658',
  peat: '#4b3a2a', rock: '#5b5d55', forest: '#33402b', trail: '#5d4b35',
});

const MIREFEN = {
  id: 'mire', name: 'Mirefen', region: 'Drowned Peatlands', number: '04',
  difficulty: 'Hard', level: 3, icon: 'mire', accent: '#b6c96a',
  description: 'A flooded bog of black peat, reed islands and slow brown water. Deep pools drag at your tyres while wet mud washes away your grip.',
  conditions: ['Mud & peat', 'Mist · 11°C', 'Low range advised'],
  defaultSeed: 6043, terrain: { detail: 'marsh' },
  trailWidth: 2.7, trailColor: mirePal.trail,
  height(x, z, c) {
    const roll = c.fbm(x * 0.018 + 2.3, z * 0.018 + 9.1, 4);
    const bumps = c.fbm(x * 0.06 - 4.0, z * 0.06 + 3.0, 3);
    let h = 6.5 + roll * 1.9 + bumps * 0.45;
    const pn = c.fbm(x * 0.021 - 8.4, z * 0.021 + 3.7, 3) * 0.5 + 0.5 + 0.11 * Math.sin(x * 0.055 + z * 0.037 + 1.2);
    const pool = smoothstep(0.48, 0.82, pn);
    h -= pool * 2.3;
    const hm = c.ridged(x * 0.035 + 5, z * 0.035 - 7, 2);
    h += (hm - 0.5) * 1.2;
    h += rim(x, z, c, 116, 168, 23, 15, 5, 4.1);
    return h;
  },
  col(h, slope, x, z, c, out) {
    const P = mirePal;
    const n = c.fbm(x * 0.045 + 2.0, z * 0.045 - 5.0, 3) * 0.5 + 0.5;
    const nf = c.n2.noise(x * 0.16, z * 0.16) * 0.5 + 0.5;
    set(out, P.moss);
    mixTo(out, P.olive, n);
    const reed = smoothstep(0.56, 0.86, nf);
    mixTo(out, P.reed, reed * 0.65);
    const wet = 1 - smoothstep(3.92, 4.85, h + (n - 0.5) * 0.6);
    mixTo(out, P.wet, wet * 0.92);
    const mud = smoothstep(4.8, 5.9, h + (n - 0.5) * 0.8) * (1 - smoothstep(7.2, 9.5, h));
    mixTo(out, P.mud, mud * 0.35);
    mixTo(out, P.peat, smoothstep(0.38, 0.85, slope) * 0.6);
    const high = smoothstep(15, 26, h);
    mixTo(out, P.forest, high * 0.55);
    mixTo(out, P.rock, smoothstep(22, 36, h) * 0.5 + smoothstep(0.65, 1.0, slope) * 0.35);
    const v = 0.88 + nf * 0.2;
    out[0] *= v; out[1] *= v; out[2] *= v;
    return out;
  },
  fluid: {
    type: 'mud', level: 3.8,
    shallow: '#7a6a43', deep: '#1a1c11', foam: '#b9ad80', sunTint: '#d8dcc4',
    opacity: 0.94, waveScale: 0.45, flowSpeed: 0.07, reflectivity: 0.34, roughness: 0.28,
  },
  surface: { grip: 0.95, drag: 0.006, waterGrip: 0.72, waterDragLinear: 0.45, waterDragQuad: 0.055 },
  sky: {
    zenith: '#566763', mid: '#97a69d', horizon: '#d6dac9',
    sunDir: [0.28, 0.52, -0.58], sunColor: '#eef0dd', sunIntensity: 2.7,
    hemiSky: '#cfdad3', hemiGround: '#4b5440', hemiIntensity: 2.2,
    exposure: 1.16, fogColor: '#b6c1b4', fogDensity: 0.0052,
    clouds: { cover: 0.86, sharpness: 0.42, speed: 0.005, scale: 1.05, light: '#e6e7db', shadow: '#65736d' },
    stars: 0, envIntensity: 0.65, headlights: 0.85,
    grade: { sat: 0.98, contrast: 1.04, tint: [0.99, 1.01, 0.99], lift: [-0.004, 0.004, 0.006] },
  },
  decor: {
    trees: { kind: 'cypress', count: 230, minH: 3.85, maxH: 18, minSlope: 0, maxSlope: 0.5, scale: [0.75, 1.6], colors: ['#2d4029', '#3a4f31', '#465a36', '#31452c'] },
    rocks: { kind: 'mossrock', count: 90, minSlope: 0.03, maxSlope: 0.7, scale: [0.35, 1.5], colors: ['#555b50', '#4a5048', '#5f6555'] },
    ground: { kind: 'reed', count: 5200, maxSlope: 0.32, scale: [0.6, 1.35], colors: ['#87864c', '#9c9457', '#6f7742', '#777d45'] },
    ground2: { kind: 'flower', count: 430, maxSlope: 0.25, scale: [0.8, 1.2], colors: ['#f3e9ff', '#ffd9e6', '#fff3c4'] },
    landmarks: ['stumps'],
  },
  route: { startAngle: 2.35, baseRadius: 81, wobble: 8, cpCount: 7, minClear: 0.45, avgSilver: 8.8, avgGold: 10.9, extraTime: 7 },
  weather: 'rain', dust: { color: '#8f876f', alpha: 0.34, size: 1.1, tracks: '#18140d' },
  mist: { count: 48, color: '#d3dccd', opacity: 0.22, size: [16, 38], lift: [0.8, 3.6] },
  soundscape: 'swamp',
};

// ─────────────────────────────────────────────────────────────────────────────
// 5. CINDER PEAK — basalt caldera, burning sky, lava lake at dusk
// ─────────────────────────────────────────────────────────────────────────────
const cinderPal = pal({
  basalt: '#443c3f', charcoal: '#2c272b', rust: '#7c4b37', ash: '#978c82',
  hot: '#a54d2a', ochre: '#876441', trail: '#7e6d60',
});

const CINDER = {
  id: 'cinder', name: 'Cinder Peak', region: 'Ashfall Caldera', number: '05',
  difficulty: 'Expert', level: 4, icon: 'cinder', accent: '#ff7a45',
  description: 'A volcanic caldera at last light. Jagged basalt shelves, steep ash chutes and a molten lake that ends any argument with your tyres.',
  conditions: ['Basalt & volcanic ash', 'Dusk · 31°C', 'Headlights on · Lava hazard'],
  defaultSeed: 8814, terrain: { detail: 'basalt' },
  trailWidth: 2.5, trailColor: cinderPal.trail,
  height(x, z, c) {
    const roll = c.fbm(x * 0.014 + 5.2, z * 0.014 - 8.3, 4);
    const rid = c.ridged(x * 0.013 - 3.1, z * 0.013 + 6.2, 4);
    const crag = c.ridged(x * 0.055 + 1.5, z * 0.055 - 4.2, 2);
    let h = 13.8 + roll * 4.3 + (rid - 0.45) * 7.2 + (crag - 0.5) * 1.5;
    // Central caldera lava lake, encircled by the expedition loop.
    const dx = x + 32, dz = z - 24;
    const lx = dx * 0.93 + dz * 0.36, lz = -dx * 0.36 + dz * 0.93;
    const basin = 1 - smoothstep(0.58, 1.0, Math.hypot(lx / 33, lz / 26));
    if (basin > 0) h = lerp(h, 1.75 + roll * 0.45 + crag * 0.35, basin * 0.975);
    h += rim(x, z, c, 115, 168, 35, 25, 5, 5.3);
    return h;
  },
  col(h, slope, x, z, c, out) {
    const P = cinderPal;
    const n = c.fbm(x * 0.035 + 6.0, z * 0.035 - 1.0, 3) * 0.5 + 0.5;
    const nf = c.n2.noise(x * 0.23, z * 0.23) * 0.5 + 0.5;
    set(out, P.basalt);
    mixTo(out, P.rust, smoothstep(0.42, 0.82, n) * 0.7);
    const band = Math.sin(h * 0.95 + n * 5.2 + x * 0.015);
    mixTo(out, P.charcoal, smoothstep(0.25, 0.9, band) * 0.45);
    mixTo(out, P.ochre, smoothstep(0.55, 0.9, c.n2.noise(x * 0.07 + 3.0, z * 0.07 - 8.0) * 0.5 + 0.5) * 0.35);
    mixTo(out, P.ash, smoothstep(0.58, 0.88, nf) * 0.32);
    mixTo(out, P.charcoal, smoothstep(0.42, 0.9, slope) * 0.6);
    const hot = 1 - smoothstep(3.25, 4.7, h + (n - 0.5) * 0.6);
    mixTo(out, P.hot, hot * 0.85);
    const high = smoothstep(33, 52, h) * (1 - smoothstep(0.5, 0.9, slope) * 0.5);
    mixTo(out, P.ash, high * 0.55);
    const v = 0.88 + nf * 0.2;
    out[0] *= v; out[1] *= v; out[2] *= v;
    return out;
  },
  fluid: {
    type: 'lava', level: 3.0,
    shallow: '#ffb238', deep: '#ff3608', foam: '#2a1512', sunTint: '#ffd08a',
    opacity: 1.0, waveScale: 0.32, flowSpeed: 0.11, reflectivity: 0.08, roughness: 0.5, emissive: 1.45,
  },
  surface: { grip: 1.0, drag: 0.0 },
  sky: {
    zenith: '#101a38', mid: '#5a3354', horizon: '#ff8745',
    sunDir: [0.62, 0.11, -0.25], sunColor: '#ffad6e', sunIntensity: 4.4,
    hemiSky: '#9286c4', hemiGround: '#6b3728', hemiIntensity: 1.7,
    exposure: 1.28, fogColor: '#57384a', fogDensity: 0.0038,
    clouds: { cover: 0.5, sharpness: 0.58, speed: 0.009, scale: 1.0, light: '#ff9a60', shadow: '#241c33' },
    stars: 1.0, envIntensity: 0.9, headlights: 1.25,
    grade: { sat: 1.1, contrast: 1.06, tint: [1.02, 0.99, 0.99], lift: [0.012, 0.0, 0.01] },
  },
  decor: {
    trees: { kind: 'charred', count: 90, minH: 5, maxH: 28, minSlope: 0, maxSlope: 0.45, scale: [0.7, 1.5], colors: ['#1a1719', '#242022', '#2c2526'] },
    rocks: { kind: 'basalt', count: 150, minSlope: 0.02, maxSlope: 0.95, scale: [0.55, 1.8], colors: ['#3d3639', '#4a4144', '#594845', '#332f33'] },
    ground: { kind: 'charredtuft', count: 1000, maxSlope: 0.4, scale: [0.4, 1.0], colors: ['#2e2a2b', '#3f3633', '#4a3b33'] },
    ground2: { kind: 'pebble', count: 420, maxSlope: 0.62, scale: [0.07, 0.2], colors: ['#3a3336', '#4b4144', '#2d2a2c'] },
    landmarks: ['columns', 'vent'],
  },
  route: { startAngle: -2.6, baseRadius: 84, wobble: 6, cpCount: 7, minClear: 1.2, avgSilver: 9.1, avgGold: 11.3, extraTime: 7 },
  weather: 'embers', dust: { color: '#8d8079', alpha: 0.36, size: 1.1, tracks: '#131012' },
  mist: { count: 26, color: '#7a4f4c', opacity: 0.2, size: [18, 40], lift: [1.5, 5.0] },
  soundscape: 'volcano',
};

// ─────────────────────────────────────────────────────────────────────────────
// 6. TITAN'S STAIR — granite escarpment: steep risers & short benches
//    The slow trucks' home turf: long, hard climbs reward low range and torque.
// ─────────────────────────────────────────────────────────────────────────────
const stairPal = pal({
  granite: '#8b8e90', graniteDark: '#585e66', warm: '#a08e7a', scree: '#74787e',
  grass: '#5a6e43', grassDry: '#838753', lichen: '#96965a', snow: '#eef2f6', trail: '#9c9489',
});

const STAIR = {
  id: 'stair', name: "Titan's Stair", region: 'Granite Escarpment', number: '06',
  difficulty: 'Hard', level: 3, icon: 'stair', accent: '#dcc27c',
  description: 'A giant staircase cut into bare granite. Long, punishing risers of 30°+ sap momentum from fast rigs — drop into low range and let torque do the climbing.',
  conditions: ['Granite risers · 30°+', 'Thin cold air · 2°C', 'Low range essential'],
  defaultSeed: 3319, terrain: { detail: 'granite' },
  trailWidth: 2.6, trailColor: stairPal.trail,
  height(x, z, c) {
    const roll = c.fbm(x * 0.013 + 2.4, z * 0.013 - 5.1, 3);
    const rid = c.ridged(x * 0.011 + 8.3, z * 0.011 + 1.7, 3);
    const bumps = c.fbm(x * 0.05 - 1.2, z * 0.05 + 4.4, 2);
    const warp = c.fbm(x * 0.022 - 3.0, z * 0.022 + 6.0, 2) * 0.12; // gentle bend, in periods
    const ang = 0.58, ca = Math.cos(ang), sa = Math.sin(ang);
    const u = x * ca + z * sa, v = -x * sa + z * ca;
    // Up-and-down granite staircase: broad benches split by steep risers
    // (rise fraction of each period), three steps up then three steps down.
    const period = 44, steps = 3, rise = 0.72;
    const ph = u / period + warp + 0.35;
    const cyc = 2 * steps;
    const q = ph - Math.floor(ph / cyc) * cyc; // 0..cyc: climbing half, then descending half
    const i = Math.min(cyc - 1, Math.floor(q));
    const f = q - i;
    const ramp = clamp01((f - (1 - rise)) / rise);
    const stair = q < steps ? i + ramp : cyc - i - ramp;
    const stepH = 20.4 * (0.94 + 0.08 * Math.sin(v * 0.032 + 0.7) * Math.sin(v * 0.015 + 2.0));
    let h = 8.4 + roll * 2.0 + (rid - 0.5) * 2.4 + stair * stepH + bumps * 0.5;
    h += rim(x, z, c, 116, 168, 30, 22, 4, 2.1);
    return h;
  },
  col(h, slope, x, z, c, out) {
    const P = stairPal;
    const n = c.fbm(x * 0.035 + 2.4, z * 0.035 - 3.1, 3) * 0.5 + 0.5;
    const nf = c.n2.noise(x * 0.21, z * 0.21) * 0.5 + 0.5;
    set(out, P.granite);
    mixTo(out, P.warm, smoothstep(0.4, 0.85, n) * 0.6);
    // Steep risers are darker, weathered rock.
    mixTo(out, P.graniteDark, smoothstep(0.42, 0.9, slope + (nf - 0.5) * 0.1) * 0.7);
    // Alpine turf clings to the gentle benches.
    const ledge = (1 - smoothstep(0.16, 0.38, slope + (nf - 0.5) * 0.06)) * smoothstep(0.3, 0.72, n);
    mixTo(out, P.grass, ledge * 0.62);
    mixTo(out, P.grassDry, ledge * smoothstep(0.55, 0.9, nf) * 0.35);
    mixTo(out, P.lichen, smoothstep(0.62, 0.92, nf) * 0.28);
    // Scree streaks across mid slopes.
    const band = smoothstep(0.55, 0.9, Math.sin(h * 0.7 + n * 5.0 + x * 0.02 + z * 0.015) * 0.5 + 0.5);
    mixTo(out, P.scree, band * smoothstep(0.28, 0.7, slope) * 0.42);
    // Snow caps the highest benches.
    const snowT = smoothstep(24.5, 30.0, h + (n - 0.5) * 4.0) * (1 - smoothstep(0.35, 0.78, slope));
    mixTo(out, P.snow, snowT * 0.9);
    const v = 0.9 + nf * 0.17;
    out[0] *= v; out[1] *= v; out[2] *= v;
    return out;
  },
  fluid: null,
  surface: { grip: 1.0, drag: 0.0 },
  sky: {
    zenith: '#1f4f8f', mid: '#7fb0dd', horizon: '#e8eef2',
    sunDir: [0.55, 0.55, -0.30], sunColor: '#fff0d0', sunIntensity: 5.4,
    hemiSky: '#cfe2ff', hemiGround: '#5c6266', hemiIntensity: 1.9,
    exposure: 1.12, fogColor: '#cfdbe6', fogDensity: 0.0026,
    clouds: { cover: 0.25, sharpness: 0.6, speed: 0.009, scale: 1.05, light: '#fff6ea', shadow: '#8a9db8' },
    stars: 0, envIntensity: 0.9, headlights: 0.3,
    grade: { sat: 1.04, contrast: 1.055, tint: [0.99, 1.005, 1.02], lift: [0.0, 0.004, 0.012] },
  },
  decor: {
    trees: { kind: 'pine', count: 130, minH: 6, maxH: 70, minSlope: 0, maxSlope: 0.5, scale: [0.6, 1.25], colors: ['#274630', '#34583a', '#3f6642', '#4a7046'] },
    rocks: { kind: 'rock', count: 170, minSlope: 0.05, maxSlope: 0.9, scale: [0.45, 2.2], colors: ['#8b8e90', '#767a7e', '#9a9c9c', '#656a70'] },
    ground: { kind: 'tuft', count: 1900, maxSlope: 0.32, scale: [0.5, 1.1], colors: ['#5d7838', '#738d44', '#89964c', '#6c7d46'] },
    ground2: { kind: 'flower', count: 430, maxSlope: 0.3, scale: [0.8, 1.3], colors: ['#fff8ea', '#ffe88f', '#d9c8ff'] },
    landmarks: ['cairn'],
  },
  route: {
    startAngle: 2.75, baseRadius: 82, wobble: 6, cpCount: 7, minClear: 0.4,
    hardSlope: 0.96, softSlope: 0.86, preferSteep: 0.5, steepBonus: 70,
    avgSilver: 10.0, avgGold: 13.0, extraTime: 8,
  },
  weather: 'motes', dust: { color: '#b9b5aa', alpha: 0.3, size: 1.0, tracks: '#4d4943' },
  mist: { count: 26, color: '#eef3f8', opacity: 0.15, size: [18, 40], lift: [1.0, 4.5] },
  soundscape: 'summit',
};

// ─────────────────────────────────────────────────────────────────────────────
// 7. BLACKWATER SLOUGH — flooded mud pit: broad pools of black gumbo
//    Momentum dies in the mud; torque, tyre size and low range rule here.
// ─────────────────────────────────────────────────────────────────────────────
const sloughPal = pal({
  peat: '#3a3226', mud: '#4a3d2c', wet: '#221e16', ochre: '#8b7444', olive: '#666b3a',
  reed: '#a39a5e', silt: '#6e6046', forest: '#2f3a28', rock: '#55584f', trail: '#4f4130',
});

const SLOUGH = {
  id: 'slough', name: 'Blackwater Slough', region: 'Sunken Bottoms', number: '07',
  difficulty: 'Expert', level: 4, icon: 'slough', accent: '#d8a94e',
  description: 'A drowned mud pit of black gumbo and coffee-dark pools. Fast rigs bog down and spin; heavy trucks wade through on torque and big tyres. Keep the revs up.',
  conditions: ['Deep black mud', 'Overcast dusk · 14°C', 'Wading · low range advised'],
  defaultSeed: 7412, terrain: { detail: 'bog' },
  trailWidth: 2.8, trailColor: sloughPal.trail,
  height(x, z, c) {
    const roll = c.fbm(x * 0.016 + 4.6, z * 0.016 - 3.2, 4);
    const bumps = c.fbm(x * 0.055 - 2.4, z * 0.055 + 5.6, 3);
    let h = 6.0 + roll * 1.25 + bumps * 0.3;
    // Broad mud pools scooped to a fairly even ~1 m depth (level 3.9 → floor ≈ 3.0).
    const pn = c.fbm(x * 0.019 - 6.2, z * 0.019 + 4.8, 3) * 0.5 + 0.5 + 0.07 * Math.sin(x * 0.05 - z * 0.043 + 0.8);
    const pool = smoothstep(0.36, 0.52, pn);
    const bottom = 3.12 + bumps * 0.1 + roll * 0.04;
    h = lerp(h, bottom, pool);
    // Low levees along the pool margins.
    h += (1 - smoothstep(0.16, 0.38, pn)) * 0.9;
    // Central hummock for the elder cypress grove.
    const mound = 1 - smoothstep(5, 24, Math.hypot(x - 1, z + 3));
    h = lerp(h, 6.1 + bumps * 0.25, mound * 0.92);
    h += rim(x, z, c, 116, 168, 21, 12, 4, 3.3);
    return h;
  },
  col(h, slope, x, z, c, out) {
    const P = sloughPal;
    const n = c.fbm(x * 0.045 + 2.0, z * 0.045 - 5.0, 3) * 0.5 + 0.5;
    const nf = c.n2.noise(x * 0.17, z * 0.17) * 0.5 + 0.5;
    set(out, P.olive);
    mixTo(out, P.ochre, smoothstep(0.45, 0.85, n) * 0.55);
    const reed = smoothstep(0.58, 0.88, nf);
    mixTo(out, P.reed, reed * 0.6);
    // Wet, black gumbo at and below the mud line.
    const wet = 1 - smoothstep(3.95, 5.05, h + (n - 0.5) * 0.6);
    mixTo(out, P.wet, wet * 0.93);
    const mud = smoothstep(4.9, 6.0, h + (n - 0.5) * 0.8) * (1 - smoothstep(6.8, 8.6, h));
    mixTo(out, P.mud, mud * 0.5);
    mixTo(out, P.silt, smoothstep(0.32, 0.8, slope) * 0.55);
    const high = smoothstep(14, 24, h);
    mixTo(out, P.forest, high * 0.55);
    mixTo(out, P.rock, smoothstep(22, 36, h) * 0.5 + smoothstep(0.62, 1.0, slope) * 0.35);
    const v = 0.87 + nf * 0.2;
    out[0] *= v; out[1] *= v; out[2] *= v;
    return out;
  },
  fluid: {
    type: 'mud', level: 3.9,
    shallow: '#6c5b37', deep: '#13130c', foam: '#a3956c', sunTint: '#e2c9a0',
    opacity: 0.96, waveScale: 0.36, flowSpeed: 0.05, reflectivity: 0.26, roughness: 0.3,
  },
  surface: { grip: 0.93, drag: 0.01, waterGrip: 0.7, waterDragLinear: 1.0, waterDragQuad: 0.07, waterDragScale: 560 },
  sky: {
    zenith: '#343652', mid: '#7c6660', horizon: '#e2a05e',
    sunDir: [-0.45, 0.22, 0.42], sunColor: '#ffc98a', sunIntensity: 3.0,
    hemiSky: '#bba9a8', hemiGround: '#3c3a2e', hemiIntensity: 1.95,
    exposure: 1.18, fogColor: '#8d7d76', fogDensity: 0.0046,
    clouds: { cover: 0.82, sharpness: 0.42, speed: 0.006, scale: 1.1, light: '#e9b98d', shadow: '#3d3848' },
    stars: 0.15, envIntensity: 0.65, headlights: 1.15,
    grade: { sat: 1.03, contrast: 1.045, tint: [1.015, 0.995, 0.975], lift: [0.008, 0.003, 0.008] },
  },
  decor: {
    trees: { kind: 'cypress', count: 210, minH: 3.65, maxH: 20, minSlope: 0, maxSlope: 0.45, scale: [0.7, 1.5], colors: ['#2c3d28', '#38492f', '#434f33', '#2f4229'] },
    rocks: { kind: 'mossrock', count: 85, minSlope: 0.03, maxSlope: 0.65, scale: [0.35, 1.3], colors: ['#53584d', '#484d45', '#5c6152'] },
    ground: { kind: 'reed', count: 6200, maxSlope: 0.3, scale: [0.6, 1.4], colors: ['#8f8a50', '#a69b5c', '#747a44', '#7d7b48'] },
    ground2: { kind: 'flower', count: 260, maxSlope: 0.25, scale: [0.8, 1.2], colors: ['#fff2c8', '#ffd7e2'] },
    landmarks: ['stumps'],
  },
  route: {
    startAngle: 0.9, baseRadius: 83, wobble: 7, cpCount: 7, minClear: 0.35, wade: 0.95, wadeBonus: 90,
    avgSilver: 6.3, avgGold: 7.7, extraTime: 8,
  },
  weather: 'rain', dust: { color: '#8d846d', alpha: 0.34, size: 1.1, tracks: '#14110b' },
  mist: { count: 46, color: '#d8c3a6', opacity: 0.2, size: [16, 38], lift: [0.7, 3.2] },
  soundscape: 'slough',
};

export const TERRAINS = [PINE, CANYON, DUNE, MIREFEN, CINDER, STAIR, SLOUGH];
export const TERRAIN_BY_ID = Object.fromEntries(TERRAINS.map((t) => [t.id, t]));

// Deterministic seed from a terrain's default seed + variant number.
export function seedFor(def, variant = 0) {
  if (!variant) return def.defaultSeed >>> 0;
  return (def.defaultSeed + variant * 7919) >>> 0;
}

// Route preferences are pure; helper for UI copy about conditions.
export function terrainOrder() {
  return TERRAINS.map((t) => t.id);
}
