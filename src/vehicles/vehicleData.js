// ─────────────────────────────────────────────────────────────────────────────
// Vehicle registry. Each entry drives BOTH the rigid-body simulation
// (VehiclePhysics) and the procedural 3D model (VehicleModel).
//
// To add a vehicle: add an entry with physics fields, axles, and visual style.
// Axles are listed front → rear. Each axle expands into left/right wheels.
// ─────────────────────────────────────────────────────────────────────────────

export const LIVERIES = [
  { id: 'factory', name: 'Factory', accent: null, body: null, unlockStars: 0, swatch: ['#e8e2d4', '#ff8a3d'] },
  { id: 'sunset', name: 'Sunset', body: '#ff7a3d', accent: '#243b6b', unlockStars: 2, swatch: ['#ff7a3d', '#243b6b'] },
  { id: 'sunburst', name: 'Sunburst', body: '#f7c12e', accent: '#1c2023', unlockStars: 4, swatch: ['#f7c12e', '#1c2023'] },
  { id: 'lagoon', name: 'Lagoon', body: '#12a39e', accent: '#fff3d6', unlockStars: 7, swatch: ['#12a39e', '#fff3d6'] },
  { id: 'midnight', name: 'Midnight', body: '#27365e', accent: '#ffb238', unlockStars: 9, swatch: ['#27365e', '#ffb238'] },
  { id: 'signal', name: 'Signal', body: '#f2eee4', accent: '#ff4b2e', unlockStars: 13, swatch: ['#f2eee4', '#ff4b2e'] },
];

// Driving character is tuned per rig. The four numbers under `stats` are
// presentation summaries; the real behaviour comes from mass, torque curve
// (`lowEnd` / `curvePower`), rev limit (`vmax`), grip distribution (`rearGrip`)
// and suspension below.
//
//  Trail Scout  – balanced 4×4 all-rounder: ~142 km/h, mild low range, bogs on steep risers
//  Dune Raptor  – light RWD drift/sand buggy: ~178 km/h, snaps to 100 km/h, spins out on climbs & in mud
//  Bog Titan    – heavy 6×6 torque monster: slow (~56 km/h) but the strongest climber & best wader
//  Rock Kraken  – tiny-wheelbase crawler: ~51 km/h, huge torque, tight turning, fastest in thick mud
//  Apex         – trophy truck: ~185 km/h, quickest launch, plush landings, loose rear; tall gearing
//                 bogs on steep climbs (crawl[0.40..0.52]) and in deep mud (mudBog)
//
// `crawl: [slopeLo, slopeHi, floor, recoverV]` is the tall-gearing bog zone (cut
// drive down to `floor` on steep grades or deep mud until rolling at recoverV m/s);
// `launch` + `launchV` is the short standstill clutch-dump assist.
export const VEHICLES = [
  {
    id: 'trailscout', name: 'Trail Scout X4', klass: 'Overland Pickup', badge: '4×4', trait: 'Balanced all-rounder', number: '04',
    tagline: 'The dependable all-rounder. Plenty of grip, plush travel and no bad habits — good at everything, extreme at nothing.',
    unlockStars: 0,
    stats: { power: 68, speed: 62, grip: 78, suspension: 72 },
    mass: 1750, track: 1.72, mountY: 0.26,
    susp: { travel: 0.38, restFrac: 0.38, damping: 0.42, maxForce: 5.2, arb: 0.68 },
    inertia: { width: 2.05, height: 1.05, length: 3.9, pitch: 1.0, yaw: 1.0, roll: 1.0 },
    engine: { maxForce: 11600, vmax: 40, lowEnd: 1.0, curvePower: 1.4, response: 5.0, reverseFactor: 0.5, lowVmax: 0.72, lowTorque: 1.15, crawl: [0.44, 0.56, 0.7, 11.5], launch: 0.2, launchV: 2.2, brakeG: 1.18, handbrakeG: 0.72, aeroDrag: 0.42, rolling: 0.014, engineBrake: 0.28 },
    tires: { steerMax: 0.6, steerRate: 2.6, steerFalloff: 0.52, cornerStiff: 10.5, grip: 1.22, rearGrip: 1.02, handbrakeGrip: 0.34 },
    airControl: 0.82,
    axles: [
      { z: -1.45, radius: 0.46, width: 0.34, steer: true, driveShare: 0.42, brakeShare: 0.34 },
      { z: 1.50, radius: 0.46, width: 0.34, steer: false, driveShare: 0.58, brakeShare: 0.66, handbrake: true },
    ],
    visual: {
      kind: 'pickup', body: '#e75a1f', accent: '#f6ecd6', trim: '#1c1e1f', rim: '#c9ccd0', seat: '#2a2b2c',
      number: '04', plate: 'TF-04', livery: 'stripes',
      lights: [{ x: -0.66, y: 0.37, z: -2.44 }, { x: 0.66, y: 0.37, z: -2.44 }],
      hoodCam: { x: 0, y: 0.99, z: -1.32, drop: 0.34 },
    },
  },
  {
    id: 'raptor', name: 'Dune Raptor', klass: 'Rear-Drive Buggy', badge: 'RWD', trait: 'Drift & dune specialist', number: '07',
    tagline: 'Bright, featherweight sand weapon. Brutal off the line and happy sideways, but it spins its rear tyres on steep climbs.',
    unlockStars: 0,
    stats: { power: 82, speed: 94, grip: 56, suspension: 88 },
    mass: 1180, track: 1.84, mountY: 0.17,
    susp: { travel: 0.46, restFrac: 0.34, damping: 0.36, maxForce: 5.8, arb: 0.4 },
    inertia: { width: 2.1, height: 0.92, length: 3.6, pitch: 1.0, yaw: 0.86, roll: 0.82 },
    engine: { maxForce: 11000, vmax: 50, lowEnd: 0.68, curvePower: 2.3, response: 7.5, reverseFactor: 0.5, lowVmax: 0.85, lowTorque: 1.0, crawl: [0.50, 0.62, 0.85, 10], launch: 0.5, launchV: 2.4, brakeG: 1.08, handbrakeG: 0.74, aeroDrag: 0.34, rolling: 0.013, engineBrake: 0.2 },
    tires: { steerMax: 0.64, steerRate: 3.15, steerFalloff: 0.5, cornerStiff: 8.8, grip: 1.03, rearGrip: 0.83, handbrakeGrip: 0.2 },
    airControl: 1.55,
    axles: [
      { z: -1.55, radius: 0.43, width: 0.31, steer: true, driveShare: 0.0, brakeShare: 0.36, travel: 0.44 },
      { z: 1.55, radius: 0.53, width: 0.46, steer: false, driveShare: 1.0, brakeShare: 0.64, handbrake: true, travel: 0.52 },
    ],
    visual: {
      kind: 'buggy', body: '#f4b52a', accent: '#0e7f83', trim: '#15191b', rim: '#1b1e21', seat: '#1d1f21',
      number: '07', plate: 'DUNE-7', livery: 'panels',
      lights: [{ x: -0.34, y: 1.43, z: -0.42 }, { x: 0.34, y: 1.43, z: -0.42 }],
      hoodCam: { x: 0, y: 1.18, z: -0.92, drop: 0.3 },
    },
  },
  {
    id: 'bogtitan', name: 'Bog Titan 6×6', klass: 'Expedition Crawler', badge: '6×6', trait: 'Climber & wader', number: '12',
    tagline: 'Nearly three tonnes of slow, stubborn torque. Six driven tyres claw up steep hills and through mud where the buggy spins out.',
    unlockStars: 0,
    stats: { power: 94, speed: 30, grip: 92, suspension: 78 },
    mass: 3050, track: 1.86, mountY: 0.34,
    susp: { travel: 0.42, restFrac: 0.36, damping: 0.56, maxForce: 6.6, arb: 0.65 },
    inertia: { width: 2.4, height: 1.35, length: 5.3, pitch: 1.05, yaw: 1.15, roll: 1.0 },
    engine: { maxForce: 19000, vmax: 15.6, lowEnd: 1.32, curvePower: 1.55, response: 1.6, reverseFactor: 0.5, lowVmax: 0.72, lowTorque: 2.3, brakeG: 0.95, handbrakeG: 0.58, aeroDrag: 0.56, rolling: 0.02, engineBrake: 0.4 },
    tires: { steerMax: 0.46, steerRate: 1.65, steerFalloff: 0.4, cornerStiff: 9.2, grip: 1.24, rearGrip: 1.02, handbrakeGrip: 0.42 },
    airControl: 0.35,
    axles: [
      { z: -1.90, radius: 0.56, width: 0.42, steer: true, driveShare: 0.16, brakeShare: 0.3 },
      { z: 0.05, radius: 0.56, width: 0.42, steer: false, driveShare: 0.42, brakeShare: 0.35 },
      { z: 1.95, radius: 0.56, width: 0.42, steer: false, driveShare: 0.42, brakeShare: 0.35, handbrake: true },
    ],
    visual: {
      kind: 'truck6', body: '#2e6b4b', accent: '#f4b63f', trim: '#1b1d1c', rim: '#3b3f3d', seat: '#2b2b27',
      number: '12', plate: 'BOG-6X', livery: 'expedition',
      lights: [{ x: -0.74, y: 0.5, z: -2.8 }, { x: 0.74, y: 0.5, z: -2.8 }],
      hoodCam: { x: 0, y: 1.34, z: -2.05, drop: 0.4 },
    },
  },
  {
    id: 'kraken', name: 'Rock Kraken', klass: 'Tube-Frame Crawler', badge: '4×4', trait: 'Rock crawler', number: '21',
    tagline: 'Short, tall and gloriously stubborn. Slow on the straights, but huge tyres, 52 cm travel and crawler gears make it king of the rocks and mud.',
    unlockStars: 0,
    stats: { power: 84, speed: 22, grip: 98, suspension: 98 },
    mass: 1780, track: 1.82, mountY: 0.44,
    susp: { travel: 0.52, restFrac: 0.4, damping: 0.36, maxForce: 6.4, arb: 1.1 },
    inertia: { width: 2.0, height: 1.08, length: 3.0, pitch: 0.95, yaw: 0.9, roll: 0.9 },
    engine: { maxForce: 12200, vmax: 14.2, lowEnd: 1.34, curvePower: 1.5, response: 1.1, reverseFactor: 0.55, lowVmax: 0.78, lowTorque: 2.12, brakeG: 1.2, handbrakeG: 0.95, aeroDrag: 0.5, rolling: 0.02, engineBrake: 0.38 },
    tires: { steerMax: 0.82, steerRate: 3.0, steerFalloff: 0.42, cornerStiff: 12.0, grip: 1.36, rearGrip: 1.03, handbrakeGrip: 0.35 },
    airControl: 0.85,
    axles: [
      { z: -1.15, radius: 0.62, width: 0.44, steer: true, driveShare: 0.5, brakeShare: 0.4 },
      { z: 1.2, radius: 0.62, width: 0.44, steer: false, driveShare: 0.5, brakeShare: 0.6, handbrake: true },
    ],
    visual: {
      kind: 'crawler', body: '#10b5a7', accent: '#ffd12e', trim: '#15181a', rim: '#ece7da', seat: '#202224',
      number: '21', plate: 'KRAKN', livery: 'panels',
      lights: [{ x: -0.32, y: 1.47, z: -0.45 }, { x: 0.32, y: 1.47, z: -0.45 }],
      hoodCam: { x: 0, y: 1.22, z: -0.82, drop: 0.32 },
    },
  },
  {
    id: 'apex', name: 'Apex Predator', klass: 'Trophy Truck', badge: '4×4', trait: 'High-speed trophy truck', number: '01',
    tagline: 'A 500 hp desert racer with 52 cm of landing gear. Quickest rig here with a loose tail — but it bogs on steep climbs and deep mud.',
    unlockStars: 0,
    stats: { power: 98, speed: 98, grip: 84, suspension: 94 },
    mass: 1850, track: 1.92, mountY: 0.38,
    susp: { travel: 0.52, restFrac: 0.35, damping: 0.42, maxForce: 5.9, arb: 0.95 },
    inertia: { width: 2.25, height: 1.0, length: 4.2, pitch: 1.0, yaw: 0.94, roll: 0.88 },
    engine: { maxForce: 16400, vmax: 52, lowEnd: 0.95, curvePower: 1.55, response: 5.5, reverseFactor: 0.52, lowVmax: 0.85, lowTorque: 1.0, crawl: [0.40, 0.52, 0.58, 12.5], launch: 0.5, launchV: 2.4, mudBog: 0.9, brakeG: 1.3, handbrakeG: 0.78, aeroDrag: 0.34, rolling: 0.014, engineBrake: 0.24 },
    tires: { steerMax: 0.56, steerRate: 2.85, steerFalloff: 0.52, cornerStiff: 11.2, grip: 1.3, rearGrip: 0.93, handbrakeGrip: 0.31 },
    airControl: 1.5,
    axles: [
      { z: -1.62, radius: 0.53, width: 0.38, steer: true, driveShare: 0.35, brakeShare: 0.38, travel: 0.5 },
      { z: 1.63, radius: 0.56, width: 0.44, steer: false, driveShare: 0.65, brakeShare: 0.62, handbrake: true, travel: 0.54 },
    ],
    visual: {
      kind: 'trophy', body: '#dc2a23', accent: '#f8f2e5', trim: '#141618', rim: '#e8be58', seat: '#1f2022',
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
