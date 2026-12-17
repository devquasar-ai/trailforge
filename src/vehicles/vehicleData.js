// ─────────────────────────────────────────────────────────────────────────────
// Vehicle registry. Each entry drives BOTH the rigid-body simulation
// (VehiclePhysics) and the procedural 3D model (VehicleModel).
//
// To add a vehicle: add an entry with physics fields, axles, and visual style.
// Axles are listed front → rear. Each axle expands into left/right wheels.
// ─────────────────────────────────────────────────────────────────────────────

export const LIVERIES = [
  { id: 'factory', name: 'Factory', accent: null, body: null, unlockStars: 0, swatch: ['#e8e2d4', '#ff8a3d'] },
  { id: 'sunburst', name: 'Sunburst', body: '#f2b632', accent: '#1c2023', unlockStars: 4, swatch: ['#f2b632', '#1c2023'] },
  { id: 'midnight', name: 'Midnight', body: '#1d2a3a', accent: '#62e0c2', unlockStars: 9, swatch: ['#1d2a3a', '#62e0c2'] },
  { id: 'signal', name: 'Signal', body: '#e8e4da', accent: '#ff4b2e', unlockStars: 13, swatch: ['#e8e4da', '#ff4b2e'] },
];

export const VEHICLES = [
  {
    id: 'trailscout', name: 'Trail Scout X4', klass: 'Overland Pickup', badge: '4×4', number: '04',
    tagline: 'The dependable all-rounder. Balanced power, plush travel and grip for days.',
    unlockStars: 0,
    stats: { power: 68, speed: 66, grip: 78, suspension: 72 },
    mass: 1750, track: 1.72, mountY: 0.26,
    susp: { travel: 0.36, restFrac: 0.38, damping: 0.42, maxForce: 5.2, arb: 0.62 },
    inertia: { width: 2.05, height: 1.05, length: 3.9, pitch: 1.0, yaw: 1.0, roll: 1.0 },
    engine: { maxForce: 11800, vmax: 44, reverseFactor: 0.55, lowVmax: 0.56, lowTorque: 1.38, brakeG: 1.18, handbrakeG: 0.72, aeroDrag: 0.42, rolling: 0.014, engineBrake: 0.28 },
    tires: { steerMax: 0.6, steerRate: 2.6, steerFalloff: 0.52, cornerStiff: 10.5, grip: 1.22, handbrakeGrip: 0.34 },
    airControl: 0.85,
    axles: [
      { z: -1.45, radius: 0.46, width: 0.34, steer: true, driveShare: 0.42, brakeShare: 0.34 },
      { z: 1.50, radius: 0.46, width: 0.34, steer: false, driveShare: 0.58, brakeShare: 0.66, handbrake: true },
    ],
    visual: {
      kind: 'pickup', body: '#d95f2b', accent: '#f3eee2', trim: '#1c1e1f', rim: '#c2c6cb', seat: '#2a2b2c',
      number: '04', plate: 'TF-04', livery: 'stripes',
      lights: [{ x: -0.66, y: 0.37, z: -2.44 }, { x: 0.66, y: 0.37, z: -2.44 }],
      hoodCam: { x: 0, y: 0.99, z: -1.32, drop: 0.34 },
    },
  },
  {
    id: 'raptor', name: 'Dune Raptor', klass: 'Rear-Drive Buggy', badge: 'RWD', number: '07',
    tagline: 'Featherweight sand weapon. Enormous rear tyres, long travel and a tail that loves to dance.',
    unlockStars: 0,
    stats: { power: 82, speed: 88, grip: 62, suspension: 86 },
    mass: 1320, track: 1.84, mountY: 0.2,
    susp: { travel: 0.46, restFrac: 0.36, damping: 0.4, maxForce: 5.6, arb: 0.5 },
    inertia: { width: 2.1, height: 0.92, length: 3.6, pitch: 1.0, yaw: 0.92, roll: 0.88 },
    engine: { maxForce: 12200, vmax: 50, reverseFactor: 0.58, lowVmax: 0.58, lowTorque: 1.2, brakeG: 1.12, handbrakeG: 0.7, aeroDrag: 0.36, rolling: 0.013, engineBrake: 0.22 },
    tires: { steerMax: 0.58, steerRate: 2.9, steerFalloff: 0.5, cornerStiff: 9.8, grip: 1.18, handbrakeGrip: 0.3 },
    airControl: 1.35,
    axles: [
      { z: -1.55, radius: 0.43, width: 0.31, steer: true, driveShare: 0.0, brakeShare: 0.36, travel: 0.44 },
      { z: 1.55, radius: 0.53, width: 0.46, steer: false, driveShare: 1.0, brakeShare: 0.64, handbrake: true, travel: 0.52 },
    ],
    visual: {
      kind: 'buggy', body: '#f07a2b', accent: '#f6f1e3', trim: '#1a1c1e', rim: '#2e3134', seat: '#1d1f21',
      number: '07', plate: 'DUNE-7', livery: 'panels',
      lights: [{ x: -0.34, y: 1.43, z: -0.42 }, { x: 0.34, y: 1.43, z: -0.42 }],
      hoodCam: { x: 0, y: 1.18, z: -0.92, drop: 0.3 },
    },
  },
  {
    id: 'bogtitan', name: 'Bog Titan 6×6', klass: 'Expedition Crawler', badge: '6×6', number: '12',
    tagline: 'Two-and-a-half tonnes of go-anywhere. Six driven tyres and unstoppable wading torque.',
    unlockStars: 0,
    stats: { power: 74, speed: 46, grip: 86, suspension: 76 },
    mass: 2650, track: 1.86, mountY: 0.34,
    susp: { travel: 0.42, restFrac: 0.36, damping: 0.48, maxForce: 5.6, arb: 0.68 },
    inertia: { width: 2.3, height: 1.3, length: 5.2, pitch: 1.0, yaw: 1.0, roll: 1.0 },
    engine: { maxForce: 22500, vmax: 34, reverseFactor: 0.55, lowVmax: 0.6, lowTorque: 1.5, brakeG: 1.05, handbrakeG: 0.68, aeroDrag: 0.55, rolling: 0.016, engineBrake: 0.34 },
    tires: { steerMax: 0.56, steerRate: 2.3, steerFalloff: 0.5, cornerStiff: 10.2, grip: 1.3, handbrakeGrip: 0.38 },
    airControl: 0.5,
    axles: [
      { z: -1.90, radius: 0.56, width: 0.42, steer: true, driveShare: 0.16, brakeShare: 0.3 },
      { z: 0.05, radius: 0.56, width: 0.42, steer: false, driveShare: 0.42, brakeShare: 0.35 },
      { z: 1.95, radius: 0.56, width: 0.42, steer: false, driveShare: 0.42, brakeShare: 0.35, handbrake: true },
    ],
    visual: {
      kind: 'truck6', body: '#3d5a3c', accent: '#e9dfc4', trim: '#1b1d1c', rim: '#3a3d3b', seat: '#2b2b27',
      number: '12', plate: 'BOG-6X', livery: 'expedition',
      lights: [{ x: -0.74, y: 0.5, z: -2.8 }, { x: 0.74, y: 0.5, z: -2.8 }],
      hoodCam: { x: 0, y: 1.34, z: -2.05, drop: 0.4 },
    },
  },
  {
    id: 'kraken', name: 'Rock Kraken', klass: 'Tube-Frame Crawler', badge: '4×4', number: '21',
    tagline: 'Short, tall and gloriously stubborn. Monstrous tyres, 50 cm of travel and crawler gears.',
    unlockStars: 0,
    stats: { power: 86, speed: 34, grip: 94, suspension: 96 },
    mass: 1480, track: 1.8, mountY: 0.44,
    susp: { travel: 0.5, restFrac: 0.4, damping: 0.38, maxForce: 6.0, arb: 1.0 },
    inertia: { width: 2.0, height: 1.08, length: 3.0, pitch: 0.95, yaw: 0.9, roll: 0.9 },
    engine: { maxForce: 17200, vmax: 27, reverseFactor: 0.62, lowVmax: 0.66, lowTorque: 1.55, brakeG: 1.25, handbrakeG: 0.9, aeroDrag: 0.5, rolling: 0.017, engineBrake: 0.36 },
    tires: { steerMax: 0.72, steerRate: 2.9, steerFalloff: 0.46, cornerStiff: 11.6, grip: 1.34, handbrakeGrip: 0.35 },
    airControl: 0.95,
    axles: [
      { z: -1.15, radius: 0.62, width: 0.44, steer: true, driveShare: 0.5, brakeShare: 0.4 },
      { z: 1.2, radius: 0.62, width: 0.44, steer: false, driveShare: 0.5, brakeShare: 0.6, handbrake: true },
    ],
    visual: {
      kind: 'crawler', body: '#19a39b', accent: '#f1c232', trim: '#17191b', rim: '#d6d3c9', seat: '#202224',
      number: '21', plate: 'KRAKN', livery: 'panels',
      lights: [{ x: -0.32, y: 1.47, z: -0.45 }, { x: 0.32, y: 1.47, z: -0.45 }],
      hoodCam: { x: 0, y: 1.22, z: -0.82, drop: 0.32 },
    },
  },
  {
    id: 'apex', name: 'Apex Predator', klass: 'Trophy Truck', badge: '4×4', number: '01',
    tagline: 'A 500 hp desert racer with 52 cm of landing gear. Earn 6 stars to unlock the flagship.',
    unlockStars: 6,
    stats: { power: 96, speed: 94, grip: 84, suspension: 92 },
    mass: 1850, track: 1.92, mountY: 0.38,
    susp: { travel: 0.52, restFrac: 0.36, damping: 0.44, maxForce: 5.8, arb: 0.9 },
    inertia: { width: 2.25, height: 1.0, length: 4.2, pitch: 1.0, yaw: 0.95, roll: 0.9 },
    engine: { maxForce: 15800, vmax: 52, reverseFactor: 0.55, lowVmax: 0.56, lowTorque: 1.3, brakeG: 1.28, handbrakeG: 0.75, aeroDrag: 0.36, rolling: 0.014, engineBrake: 0.24 },
    tires: { steerMax: 0.56, steerRate: 2.8, steerFalloff: 0.52, cornerStiff: 11.0, grip: 1.3, handbrakeGrip: 0.32 },
    airControl: 1.45,
    axles: [
      { z: -1.62, radius: 0.53, width: 0.38, steer: true, driveShare: 0.35, brakeShare: 0.38, travel: 0.5 },
      { z: 1.63, radius: 0.56, width: 0.44, steer: false, driveShare: 0.65, brakeShare: 0.62, handbrake: true, travel: 0.54 },
    ],
    visual: {
      kind: 'trophy', body: '#c8322b', accent: '#f5f0e6', trim: '#151719', rim: '#d6b25e', seat: '#1f2022',
      number: '01', plate: 'APEX-1', livery: 'racing',
      lights: [{ x: -0.58, y: 0.46, z: -2.5 }, { x: 0.58, y: 0.46, z: -2.5 }],
      hoodCam: { x: 0, y: 1.1, z: -1.18, drop: 0.34 },
    },
  },
];

export const VEHICLE_BY_ID = Object.fromEntries(VEHICLES.map((v) => [v.id, v]));

// Expand axles into per-wheel simulation records (left, right for each axle).
export function expandWheels(spec) {
  const wheels = [];
  for (const ax of spec.axles) {
    for (const side of [-1, 1]) {
      wheels.push({
        x: side * spec.track * 0.5, z: ax.z, side,
        radius: ax.radius, width: ax.width, steer: !!ax.steer,
        driveShare: ax.driveShare * 0.5, brakeShare: ax.brakeShare * 0.5,
        handbrake: !!ax.handbrake, travel: ax.travel ?? spec.susp.travel,
      });
    }
  }
  return wheels;
}

export function unlockedVehicles(totalStars) {
  return VEHICLES.filter((v) => totalStars >= v.unlockStars).map((v) => v.id);
}

export function unlockedLiveries(totalStars) {
  return LIVERIES.filter((l) => totalStars >= l.unlockStars).map((l) => l.id);
}
