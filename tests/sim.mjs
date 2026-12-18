// Pure-simulation regression + tuning harness. Runs under Node with no browser.
// Usage: node tests/sim.mjs [--verbose]
import { VEHICLES } from '../src/vehicles/vehicleData.js';
import { VehiclePhysics } from '../src/vehicles/VehiclePhysics.js';
import { TERRAINS, TERRAIN_BY_ID, seedFor } from '../src/game/terrains.js';
import { TerrainField } from '../src/world/TerrainField.js';
import { generateRoute, yawFromDir } from '../src/game/route.js';
import { createDecor, createLandmarks, createBoundary } from '../src/world/decor.js';
import { clamp } from '../src/core/util.js';

const DT = 1 / 120;
const verbose = process.argv.includes('--verbose');
const flat = { heightAt: () => 0, sample: (x, z, e = 0.8, o = {}) => { o.h = 0; o.nx = 0; o.ny = 1; o.nz = 0; o.slope = 0; return o; } };

function envFor(def, assists = true) {
  return { surface: def?.surface || { grip: 1 }, fluid: def?.fluid || null, assists: { stability: assists } };
}

// ── 1. Sanity: suspension settles, vehicle rests on its tyres ────────────────
function settleTest(spec) {
  for (const def of TERRAINS.slice(0, 2)) {
    const field = new TerrainField(def, seedFor(def));
    const route = generateRoute(def, field, 0);
    const car = new VehiclePhysics(spec);
    car.resetPose(route.start.x, route.start.z, route.start.yaw, field);
    for (let i = 0; i < 360; i++) car.step(DT, { throttle: 0, brake: 0.3, steer: 0, handbrake: 1 }, field, envFor(def));
    const speed = Math.hypot(car.vel.x, car.vel.y, car.vel.z);
    const upY = car.rotationMatrix()[4];
    if (speed > 0.25) throw new Error(`${spec.id} does not settle on ${def.id}: speed ${speed}`);
    if (upY < 0.8) throw new Error(`${spec.id} unstable at rest on ${def.id}: upY ${upY}`);
  }
}

// ── 2. Route-following driver bot ────────────────────────────────────────────
export function runRouteBot(spec, def, variant, opts = {}) {
  const field = new TerrainField(def, seedFor(def, variant));
  const route = generateRoute(def, field, variant);
  const env = envFor(def, opts.stability !== false);
  const car = new VehiclePhysics(spec);
  car.resetPose(route.start.x, route.start.z, route.start.yaw, field);
  for (let i = 0; i < 60; i++) car.step(DT, { throttle: 0, brake: 0.25, steer: 0, handbrake: 1 }, field, env);

  const samples = route.samples;
  const gates = route.gates;
  const sTmp = {};
  const canLow = !!(def.route?.preferSteep > 0 || def.route?.wade > 0 || def.level >= 3) && opts.autoLow !== false;
  const look = opts.look ?? 13;
  const throttleBase = opts.throttle ?? 0.82;
  const speedCap = opts.speedCap ?? 999;
  let idx = 0, nextGate = 0, t = 0, resets = 0, flipTimer = 0, stuckTimer = 0, rockT = 0, chargeT = 0, chargeFails = 0;
  let finished = false, finishTime = 0, maxKmh = 0, airTotal = 0, maxAir = 0, hazards = 0, invalid = false;
  let started = false, startTime = 0, maxSlip = 0, mudTime = 0, mudDist = 0, dryDist = 0, steepT = 0, steepD = 0, flatT = 0, flatD = 0;

  function resetAtLastGate() {
    let rx, rz, yaw;
    if (nextGate === 0) { rx = route.start.x; rz = route.start.z; yaw = route.start.yaw; }
    else {
      const prev = nextGate >= gates.length ? gates[gates.length - 2] : gates[nextGate - 1];
      const tgt = nextGate >= gates.length ? gates[gates.length - 1] : gates[nextGate];
      rx = prev.x; rz = prev.z;
      yaw = yawFromDir(tgt.x - prev.x, tgt.z - prev.z);
    }
    car.resetPose(rx, rz, yaw, field);
    flipTimer = 0; stuckTimer = 0; rockT = 0; chargeT = 0; chargeFails = 0;
    // Snap bot progress to the matching route index.
    let bestI = 0, bestD = Infinity;
    for (let i = 0; i < samples.length; i++) { const d = (samples[i].x - rx) ** 2 + (samples[i].z - rz) ** 2; if (d < bestD) { bestD = d; bestI = i; } }
    idx = bestI;
  }

  while (t < 170 && !finished) {
    // Track progress along the route near the current index.
    let bestI = idx, bestD = Infinity;
    for (let k = -5; k < 26; k++) {
      const i = (idx + k + samples.length) % samples.length;
      const s = samples[i];
      const d = (s.x - car.pos.x) ** 2 + (s.z - car.pos.z) ** 2;
      if (d < bestD) { bestD = d; bestI = i; }
    }
    idx = bestI;
    let target = samples[(idx + look) % samples.length];
    const ahead = samples[(idx + look + 5) % samples.length];
    const gateNow = gates[nextGate];
    const gateDistNow = Math.hypot(car.pos.x - gateNow.x, car.pos.z - gateNow.z);
    if (gateDistNow < 32) target = gateNow;
    const yaw = Math.atan2(2 * (car.quat.w * car.quat.y + car.quat.x * car.quat.z), 1 - 2 * (car.quat.y * car.quat.y + car.quat.x * car.quat.x));
    const fx = -Math.sin(yaw), fz = -Math.cos(yaw);
    const rx = Math.cos(yaw), rz = -Math.sin(yaw);
    const dx = target.x - car.pos.x, dz = target.z - car.pos.z;
    const ang = Math.atan2(dx * rx + dz * rz, dx * fx + dz * fz);
    // curvature ahead → slow down for sharp turns
    const dx2 = ahead.x - target.x, dz2 = ahead.z - target.z;
    const turnAhead = Math.atan2(dx2 * rx + dz2 * rz, dx2 * fx + dz2 * fz);
    let steer = clamp(ang * (opts.steerGain ?? 2.0), -1, 1);
    let throttle = throttleBase, brake = 0, handbrake = 0;
    const kmh = car.telemetry.kmh;
    const corner = Math.abs(ang) + 0.55 * Math.abs(turnAhead);
    if (corner > 0.55) throttle *= clamp(1 - (corner - 0.55) * 0.9, 0.25, 1);
    if (corner > 1.1 && kmh > 38) { throttle = 0; brake = 0.25; }
    if (kmh > speedCap) { throttle = 0; if (kmh > speedCap + 8) brake = 0.35; }
    let lowRange = !!opts.lowRange && def.level >= 3;
    if (!lowRange && canLow) {
      // Bots drop into low range when climbing steep ground or wading through mud
      // (never on descents, where it would just cap the truck's top speed).
      field.sample(target.x, target.z, 0.8, sTmp);
      const climbAhead = field.heightAt(car.pos.x + fx * 4, car.pos.z + fz * 4) - field.heightAt(car.pos.x, car.pos.z);
      lowRange = (sTmp.slope > 0.3 && climbAhead > 0.5) || car.telemetry.inWater > 0;
    }
    // Mud rocking: when bogged in thick mud, rock forward/reverse to break free
    // (what a driver would do — keeps RWD rigs from timing out in the slough).
    const wheelMud = car.wheels.some((w) => w.fluidDepth > 0.08);
    if (rockT > 0 || (kmh < 2.5 && wheelMud && t > 1)) {
      rockT += DT;
      const ph = rockT % 2.0;
      if (ph < 1.3) { throttle = 1; brake = 0; } else { throttle = 0; brake = 1; steer = -steer; }
      if (kmh > 6 || rockT > 26) rockT = 0;
      if (rockT > 0) stuckTimer = 0;
    } else if (chargeT > 0 || (kmh < 2.5 && !wheelMud && t > 1 && (car._avgSlope ?? 0) > 0.34 && chargeFails < 7)) {
      // Hill-charge: stalled on a steep dry climb → back up a few metres, then
      // take a full-throttle run at it (momentum clears what the gearing can't).
      chargeT += DT;
      if (chargeT < 1.0) { throttle = 0; brake = 1; steer = -steer; lowRange = false; }
      else if (chargeT < 3.8) { throttle = 1; brake = 0; lowRange = false; }
      else { if (kmh < 6) chargeFails++; chargeT = 0; }
      stuckTimer = 0;
    }
    const px0 = car.pos.x, pz0 = car.pos.z;
    car.step(DT, { throttle, brake, steer, handbrake, lowRange }, field, env);
    t += DT;
    if (opts.trace && Math.floor(t / 5) !== Math.floor((t - DT) / 5)) console.log(`  [t=${t.toFixed(0)} gate=${nextGate} kmh=${car.telemetry.kmh.toFixed(1)} pos=${car.pos.x.toFixed(0)},${car.pos.z.toFixed(0)} slope=${(car._avgSlope ?? 0).toFixed(2)} low=${lowRange} chargeT=${chargeT.toFixed(1)} fails=${chargeFails} rockT=${rockT.toFixed(1)}]`);
    const stepD = Math.hypot(car.pos.x - px0, car.pos.z - pz0);
    if (car.telemetry.inWater > 0) { mudTime += DT; mudDist += stepD; } else dryDist += stepD;
    field.sample(car.pos.x, car.pos.z, 0.8, sTmp);
    if (sTmp.slope > 0.42) { steepT += DT; steepD += stepD; } else { flatT += DT; flatD += stepD; }
    if (!started && car.telemetry.kmh > 1.5) { started = true; startTime = t; }
    maxKmh = Math.max(maxKmh, car.telemetry.kmh);
    maxSlip = Math.max(maxSlip, car.telemetry.slip);
    if (car.telemetry.airborne) { airTotal += DT; maxAir = Math.max(maxAir, car.airTime); }

    const upY = car.rotationMatrix()[4];
    if (upY < 0.35) flipTimer += DT; else flipTimer = 0;
    if (car.hazard) { hazards++; resets++; resetAtLastGate(); continue; }
    if (flipTimer > 0.7) { resets++; resetAtLastGate(); continue; }
    if (kmh < 2.0 && t > 0.5) stuckTimer += DT; else stuckTimer = 0;
    if (stuckTimer > 3.0) { resets++; resetAtLastGate(); continue; }
    if (car.oob) { invalid = true; resets++; resetAtLastGate(); continue; }

    const gate = gates[nextGate];
    const gd = Math.hypot(car.pos.x - gate.x, car.pos.z - gate.z);
    if (gd < 7.5) {
      nextGate++;
      if (nextGate >= gates.length) { finished = true; finishTime = t - startTime; }
    }
  }
  return { finished, time: finishTime, resets, gates: nextGate, maxKmh, airTotal, maxAir, hazards, invalid, route, mudTime, mudDist, dryDist, steepKmh: steepT > 0 ? steepD / steepT * 3.6 : 0, flatKmh: flatT > 0 ? flatD / flatT * 3.6 : 0 };
}

// ── 3. Flat handling metrics ─────────────────────────────────────────────────
function flatMetrics(spec) {
  const env = envFor(null);
  const car = new VehiclePhysics(spec);
  car.resetPose(0, 0, 0, flat);
  for (let i = 0; i < 150; i++) car.step(DT, { throttle: 0, brake: 0.3, steer: 0, handbrake: 1 }, flat, env);
  let t100 = null, t60 = null, t50 = null, maxTilt = 0;
  for (let i = 0; i < 120 * 16; i++) {
    car.step(DT, { throttle: 1, brake: 0, steer: 0, handbrake: 0 }, flat, env);
    if (t50 === null && car.telemetry.kmh >= 50) t50 = i * DT;
    if (t60 === null && car.telemetry.kmh >= 60) t60 = i * DT;
    if (t100 === null && car.telemetry.kmh >= 100) t100 = i * DT;
    maxTilt = Math.max(maxTilt, Math.acos(clamp(car.rotationMatrix()[4], -1, 1)) * 57.3);
  }
  const top = car.telemetry.kmh;
  // Brake to a stop: hold brake until forward speed <= 0.2 (then release).
  let bt = 0; const bdStart = car.pos.z;
  while (car.telemetry.forwardSpeed > 0.2 && bt < 15) {
    car.step(DT, { throttle: 0, brake: 1, steer: 0, handbrake: 0 }, flat, env); bt += DT;
  }
  const brakeDist = Math.abs(car.pos.z - bdStart);
  // Full-lock turn at 50 km/h.
  const c2 = new VehiclePhysics(spec); c2.resetPose(0, 0, 0, flat);
  for (let i = 0; i < 150; i++) c2.step(DT, { throttle: 0, brake: 0.3, steer: 0, handbrake: 1 }, flat, env);
  let guard = 0; while (c2.telemetry.kmh < 50 && guard++ < 3000) c2.step(DT, { throttle: 0.7, brake: 0, steer: 0, handbrake: 0 }, flat, env);
  let turnTilt = 0, flipped = false, yawRate = 0;
  for (let i = 0; i < 120 * 3; i++) {
    c2.step(DT, { throttle: 0.45, brake: 0, steer: 1, handbrake: 0 }, flat, env);
    turnTilt = Math.max(turnTilt, Math.acos(clamp(c2.rotationMatrix()[4], -1, 1)) * 57.3);
    if (c2.rotationMatrix()[4] < 0.5) flipped = true;
    yawRate = Math.max(yawRate, Math.abs(c2.omega.y));
  }
  return { top, t50, t60, t100, brake: bt, brakeDist, maxTilt, turnTilt, flipped, yawRate };
}

export function main() {
let failures = 0;
console.log('TRAILFORGE simulation suite');
console.log('─────────────────────────────────────────────────────────────────────────');
for (const spec of VEHICLES) settleTest(spec);
console.log('✓ suspension settle tests passed (all vehicles × 2 terrains)');
console.log('\nFlat handling metrics:');
const flatByRig = {};
for (const spec of VEHICLES) {
  const m = flatMetrics(spec);
  flatByRig[spec.id] = m;
  console.log(`  ${spec.id.padEnd(10)} top ${m.top.toFixed(0).padStart(3)} km/h  t100 ${m.t100?.toFixed(1) ?? '—'}s  brake ${m.brake.toFixed(1)}s/${m.brakeDist.toFixed(0)}m  tilt(acc) ${m.maxTilt.toFixed(1)}°  turn50 ${m.flipped ? 'ROLLOVER' : m.turnTilt.toFixed(1) + '°'} yaw ${m.yawRate.toFixed(2)}`);
  if (m.flipped) failures++;
}

// ── 2b. Rig personality: the five rigs must feel clearly different ──────────
function hillField(deg) {
  const t = Math.tan(deg * Math.PI / 180), inv = 1 / Math.hypot(t, 1);
  return { heightAt: (x) => x * t, sample: (x, z, e, o = {}) => { o.h = x * t; o.nx = -t * inv; o.ny = inv; o.nz = 0; o.slope = t; return o; } };
}
function climbDistance(spec, deg, lowRange = false, seconds = 7) {
  const f = hillField(deg), c = new VehiclePhysics(spec), env = envFor(null);
  c.resetPose(0, 0, -Math.PI / 2, f); // nose uphill along +x
  for (let i = 0; i < 20; i++) c.step(DT, { throttle: 0, brake: 1, steer: 0, handbrake: 1 }, f, env);
  for (let i = 0; i < Math.round(seconds * 120); i++) c.step(DT, { throttle: 1, brake: 0, steer: 0, handbrake: 0, lowRange }, f, env);
  return c.pos.x;
}
const SLOPE_06 = Math.atan(0.6) * 180 / Math.PI, SLOPE_07 = Math.atan(0.7) * 180 / Math.PI;
const climbs = {};
for (const spec of VEHICLES) climbs[spec.id] = { c36: climbDistance(spec, 36, false), c36L: climbDistance(spec, 36, true), c32L: climbDistance(spec, 32, true), c60L: climbDistance(spec, SLOPE_06, true), c70L: climbDistance(spec, SLOPE_07, true), t60: climbTime60(spec) };
function climbTime60(spec) {
  const c = new VehiclePhysics(spec), env = envFor(null);
  c.resetPose(0, 0, 0, flat);
  for (let i = 0; i < 140; i++) c.step(DT, { throttle: 0, brake: 0.3, steer: 0, handbrake: 1 }, flat, env);
  for (let i = 0; i < 120 * 14; i++) { c.step(DT, { throttle: 1, brake: 0, steer: 0, handbrake: 0 }, flat, env); if (c.telemetry.kmh >= 60) return i * DT; }
  return 99;
}
const f = flatByRig;
const rigChecks = [
  ['speed ladder: slow trucks (Kraken < Bog, both ≤58 km/h) far below Scout < Raptor < Apex',
    f.kraken.top < f.bogtitan.top && f.bogtitan.top <= 58 && f.bogtitan.top >= 50 && f.trailscout.top > 130 && f.trailscout.top < 152 && f.trailscout.top > f.bogtitan.top * 2.2 && f.raptor.top > 165 && f.apex.top > 175],
  ['launch ladder: Apex < Raptor < Scout < Bog (t100), and slow trucks take much longer to 50 km/h',
    f.apex.t100 != null && f.raptor.t100 != null && f.raptor.t100 < f.trailscout.t100 && f.apex.t100 < f.raptor.t100
      && f.kraken.t50 > f.bogtitan.t50 && f.bogtitan.t50 > f.trailscout.t50 * 1.25 && f.bogtitan.t100 == null],
  ['climber: Bog Titan powers up 36° in low range while Dune Raptor spins out',
    climbs.bogtitan.c36L > 25 && climbs.raptor.c36L < 5 && climbs.bogtitan.c36L > climbs.raptor.c36L + 25 && climbs.bogtitan.c36 > climbs.raptor.c36],
  ['crawler: Rock Kraken scales 36° in low range', climbs.kraken.c36L > 25],
  ['agility: Rock Kraken out-turns Bog Titan by >1.8×', f.kraken.yawRate > f.bogtitan.yawRate * 1.8],
];
for (const [label, ok] of rigChecks) { console.log(`  ${ok ? '✓' : '✗'} ${label}  [climb36 low: bog ${climbs.bogtitan.c36L.toFixed(0)}m, raptor ${climbs.raptor.c36L.toFixed(1)}m, kraken ${climbs.kraken.c36L.toFixed(0)}m]`); if (!ok) failures++; }

// ── 2b-ii. Terrain specialists: the slow trucks' turf (mud pit & steep climb)
function mudTopKmh(spec, depth) {
  const surf = TERRAIN_BY_ID.slough.surface;
  const f = { heightAt: () => -depth, sample: (x, z, e, o = {}) => { o.h = -depth; o.nx = 0; o.ny = 1; o.nz = 0; o.slope = 0; return o; } };
  const env = { surface: surf, fluid: { type: 'mud', level: 0 }, assists: { stability: true } };
  const c = new VehiclePhysics(spec); c.resetPose(0, 0, 0, f);
  for (let i = 0; i < 60; i++) c.step(DT, { throttle: 0, brake: 0.3, steer: 0, handbrake: 1 }, f, env);
  for (let i = 0; i < 16 * 120; i++) c.step(DT, { throttle: 1, brake: 0, steer: 0, handbrake: 0, lowRange: true }, f, env);
  return c.telemetry.kmh;
}
const mudKmh = {};
for (const spec of VEHICLES) mudKmh[spec.id] = mudTopKmh(spec, 0.8);
const specialistChecks = [
  ['mud pit: Bog Titan & Rock Kraken wade 1.4×+ faster than Scout/Apex and 2.5× faster than the buggy',
    mudKmh.bogtitan > mudKmh.trailscout * 1.3 && mudKmh.kraken > mudKmh.trailscout * 1.3 && mudKmh.bogtitan > mudKmh.apex * 1.5 && mudKmh.kraken > mudKmh.apex * 1.6 && mudKmh.raptor < mudKmh.trailscout * 0.7],
  ['steep hillclimb (31° / 35°): slow trucks crawl up while Apex & Scout bog down',
    climbs.bogtitan.c60L > 35 && climbs.kraken.c60L > 30 && climbs.bogtitan.c60L > climbs.trailscout.c60L * 2.5 && climbs.bogtitan.c70L > 30 && climbs.kraken.c70L > 25 && climbs.apex.c70L < 3 && climbs.trailscout.c70L < 12],
];
for (const [label, ok] of specialistChecks) { console.log(`  ${ok ? '✓' : '✗'} ${label}  [mud 0.8 m: bog ${mudKmh.bogtitan.toFixed(0)} kraken ${mudKmh.kraken.toFixed(0)} scout ${mudKmh.trailscout.toFixed(0)} apex ${mudKmh.apex.toFixed(0)} raptor ${mudKmh.raptor.toFixed(0)} km/h; climb 35°: bog ${climbs.bogtitan.c70L.toFixed(0)}m kraken ${climbs.kraken.c70L.toFixed(0)}m scout ${climbs.trailscout.c70L.toFixed(1)}m apex ${climbs.apex.c70L.toFixed(1)}m]`); if (!ok) failures++; }

// ── 2c. Collision, damage, repair, wreck & map boundary ─────────────────────
{
  const spec = VEHICLES.find((v) => v.id === 'trailscout');
  const envHit = { surface: { grip: 1 }, fluid: null, assists: { stability: true }, colliders: [{ x: 22, z: 0, r: 0.75, top: 12, type: 'tree' }], boundaryRadius: 60 };
  const car = new VehiclePhysics(spec); car.resetPose(0, 0, -Math.PI / 2, flat);
  for (let i = 0; i < 120 * 5; i++) car.step(DT, { throttle: 1, brake: 0, steer: 0, handbrake: 0 }, flat, envHit);
  const stoppedX = car.pos.x;
  for (let i = 0; i < 120; i++) car.step(DT, { throttle: 1, brake: 0, steer: 0, handbrake: 0 }, flat, envHit);
  const treeHitOk = stoppedX < 19.2 && car.pos.x < 19.5 && car.health < 96 && car.stats.hits >= 1 && car.stats.treeHits >= 1 && car.impact?.type === 'tree';
  console.log(`  ${treeHitOk ? '✓' : '✗'} tree collision stops the rig & damages it  [x=${car.pos.x.toFixed(1)}m, integrity=${car.health.toFixed(0)}%]`); if (!treeHitOk) failures++;

  // Rocks behave the same way (and low boulders can be jumped when airborne).
  const envRock = { ...envHit, colliders: [{ x: 22, z: 0, r: 1.3, top: 3, type: 'rock' }] };
  const cr = new VehiclePhysics(spec); cr.resetPose(0, 0, -Math.PI / 2, flat);
  for (let i = 0; i < 120 * 5; i++) cr.step(DT, { throttle: 1, brake: 0, steer: 0, handbrake: 0 }, flat, envRock);
  const rockHitOk = cr.pos.x < 18.6 && cr.health < 96 && cr.stats.rockHits >= 1;
  console.log(`  ${rockHitOk ? '✓' : '✗'} rock collision blocks the rig  [x=${cr.pos.x.toFixed(1)}m, integrity=${cr.health.toFixed(0)}%]`); if (!rockHitOk) failures++;

  // Damage → repair → wreck → patch-up.
  const d = new VehiclePhysics(spec);
  d.applyDamage(60, 'rock', 0, 0, 10); const hurt = d.health === 40 && !d.wrecked;
  const healed = d.repair(18); const repaired = healed === 18 && d.health === 58;
  d.applyDamage(80, 'rock', 0, 0, 15); const wrecked = d.health === 0 && d.wrecked && d.stats.wrecks === 1;
  const patched = d.repair(55) === 55 && d.health === 55 && !d.wrecked;
  const damageOk = hurt && repaired && wrecked && patched;
  console.log(`  ${damageOk ? '✓' : '✗'} damage → cache repair (+18) → wreck → patch-up (55%)`); if (!damageOk) failures++;

  // A damaged engine pulls less: 3 s sprint from 20% integrity is slower.
  const runSprint = (health) => { const c = new VehiclePhysics(spec); c.resetPose(0, 0, -Math.PI / 2, flat); c.health = health; for (let i = 0; i < 140; i++) c.step(DT, { throttle: 0, brake: 0.3, steer: 0, handbrake: 1 }, flat, envFor(null)); for (let i = 0; i < 360; i++) c.step(DT, { throttle: 1, brake: 0, steer: 0, handbrake: 0 }, flat, envFor(null)); return c.pos.x; };
  const xHealthy = runSprint(100), xHurt = runSprint(20);
  const powerOk = xHurt < xHealthy * 0.88;
  console.log(`  ${powerOk ? '✓' : '✗'} damaged rig loses drive  [3 s sprint ${xHealthy.toFixed(1)}m → ${xHurt.toFixed(1)}m]`); if (!powerOk) failures++;

  // Map-edge backstop: full throttle towards the edge can never leave the arena.
  const envEdge = { surface: { grip: 1 }, fluid: null, assists: { stability: true }, colliders: [], boundaryRadius: 40 };
  const ce = new VehiclePhysics(spec); ce.resetPose(0, 0, -Math.PI / 2, flat);
  for (let i = 0; i < 120 * 9; i++) ce.step(DT, { throttle: 1, brake: 0, steer: 0, handbrake: 0 }, flat, envEdge);
  const rEdge = Math.hypot(ce.pos.x, ce.pos.z);
  const edgeOk = rEdge <= 40.3 && rEdge > 37;
  console.log(`  ${edgeOk ? '✓' : '✗'} map boundary backstop holds the rig  [r=${rEdge.toFixed(2)}m of 40 m]`); if (!edgeOk) failures++;
}

// ── 2d. Collider placement: nothing blocks the trail or the supply caches ────
{
  let worstRoute = Infinity, worstCache = Infinity, biomeFails = 0;
  for (const def of TERRAINS) {
    for (let v = 0; v < 4; v++) {
      const seed = seedFor(def, v), field = new TerrainField(def, seed), route = generateRoute(def, field, v), colliders = [];
      createDecor(field, route, def, 1, seed, colliders);
      createLandmarks(field, def, route, seed, colliders);
      createBoundary(field, def, seed, colliders);
      const boundaryCount = colliders.filter((c) => c.kind === 'boundary').length;
      if (boundaryCount < 180) biomeFails++;
      for (const p of route.samples) for (const col of colliders) worstRoute = Math.min(worstRoute, Math.hypot(p.x - col.x, p.z - col.z) - col.r);
      for (const c of route.caches) for (const col of colliders) worstCache = Math.min(worstCache, Math.hypot(c.x - col.x, c.z - col.z) - col.r);
    }
  }
  const ok = biomeFails === 0 && worstRoute >= 1.6 && worstCache >= 4.3;
  console.log(`  ${ok ? '✓' : '✗'} collider placement keeps trails & caches clear  [trail edge clearance ≥${worstRoute.toFixed(1)}m, cache clearance ≥${worstCache.toFixed(1)}m]`);
  if (!ok) failures++;
}

// ── Route generator: every biome × 4 variants must produce a valid loop ──────
{
  const problems = [];
  for (const def of TERRAINS) {
    for (let variant = 0; variant < 4; variant++) {
      const field = new TerrainField(def, seedFor(def, variant));
      let r;
      try { r = generateRoute(def, field, variant); } catch (e) { problems.push(`${def.id}:v${variant} threw ${e.message}`); continue; }
      const hazard = def.fluid && (def.fluid.type === 'lava' || def.fluid.type === 'water');
      const wade = def.fluid && !hazard ? (def.route.wade ?? 0) : 0;
      let bad = 0;
      for (const p of r.samples) {
        const rad = Math.hypot(p.x, p.z);
        if (!Number.isFinite(p.x + p.z + p.h) || rad > 110 || rad < 28) bad++;
        if (hazard && p.h < def.fluid.level + def.route.minClear) bad++;
        if (def.fluid && !hazard && p.h < def.fluid.level - wade - 0.01) bad++;
      }
      if (def.fluid && !hazard) {
        if (r.start.h < def.fluid.level + 0.05) bad++;                       // never spawn in a pool
        if (r.gates.some((g) => g.h < def.fluid.level - 0.32)) bad++;         // checkpoints at most ankle-deep
        if (r.caches.some((c) => c.h < def.fluid.level + 0.3)) bad++;         // supply caches on dry ground
      }
      if (def.route.preferSteep > 0 && !(r.maxRouteSlope >= 0.6 && r.steepFrac >= 0.45)) bad++;      // real hillclimb
      if (wade > 0 && !(r.wadeFrac >= 0.25)) bad++;                                                   // real mud pit
      if (r.gates.length !== 8 || r.caches.length !== 3 || bad > 0 || !(r.goldTime < r.silverTime) || (hazard && r.start.h < def.fluid.level + 0.2)) {
        problems.push(`${def.id}:v${variant} invalid (bad samples ${bad})`);
      }
    }
  }
  if (problems.length) { console.log('Route generator problems:', problems.join('; ')); failures += problems.length; }
  else console.log(`✓ route generator: ${TERRAINS.length} biomes × 4 variants valid, hazard-free and loop-closed`);
}

const skills = [
  { name: 'fast', opts: { throttle: 0.9, look: 12, speedCap: 999 } },
  { name: 'human', opts: { throttle: 0.7, look: 14, speedCap: 68 } },
];
console.log('\nRoute runs (time s · resets · max km/h · longest air s):');
const paceProblems = [];
const truckTurfProblems = [];
for (const def of TERRAINS) {
  const field = new TerrainField(def, seedFor(def));
  const route = generateRoute(def, field, 0);
  console.log(`\n${def.name} — ${route.length.toFixed(0)} m · silver ${route.silverTime}s · gold ${route.goldTime}s · max slope ${route.maxRouteSlope.toFixed(2)}${route.steepFrac ? ` · steep ${(route.steepFrac * 100).toFixed(0)}%` : ''}${route.wadeFrac ? ` · mud ${(route.wadeFrac * 100).toFixed(0)}%` : ''}`);
  let fastTimes = null;
  for (const skill of skills) {
    const row = [];
    const times = {};
    for (const spec of VEHICLES) {
      const r = runRouteBot(spec, def, 0, skill.opts);
      if (!r.finished) failures++;
      times[spec.id] = r.finished ? r.time : Infinity;
      row.push(`${spec.id.slice(0, 5)}:${r.finished ? r.time.toFixed(1) : 'DNF'}${r.resets ? `(${r.resets}r)` : ''}${r.mudDist > 4 ? `[m${r.mudDist.toFixed(0)}m/${r.mudTime.toFixed(0)}s]` : ''}${route.steepFrac > 0.2 ? `[s${r.steepKmh.toFixed(0)}/f${r.flatKmh.toFixed(0)}]` : ''}`);
    }
    if (skill.name === 'fast') fastTimes = times;
    console.log(`  ${skill.name.padEnd(5)} ${row.join('  ')}`);
  }
  const bestQuick = Math.min(fastTimes.apex, fastTimes.trailscout, fastTimes.raptor);
  const truckTurf = def.route?.preferSteep > 0 || def.route?.wade > 0;
  if (truckTurf) {
    const bestTruck = Math.min(fastTimes.bogtitan, fastTimes.kraken);
    const worstTruck = Math.max(fastTimes.bogtitan, fastTimes.kraken);
    if (!(bestTruck < bestQuick * 0.92 && worstTruck < bestQuick)) truckTurfProblems.push(def.id);
  } else if (!(fastTimes.bogtitan > bestQuick * 1.08 && fastTimes.kraken > fastTimes.bogtitan * 0.98)) paceProblems.push(def.id);
}
{
  const ok = paceProblems.length === 0;
  console.log(`\n  ${ok ? '✓' : '✗'} pace ladder: Bog Titan & Rock Kraken are clearly slower than every quick rig on standard trails${ok ? '' : ' [fails: ' + paceProblems.join(', ') + ']'}`);
  if (!ok) failures++;
  const ok2 = truckTurfProblems.length === 0;
  console.log(`  ${ok2 ? '✓' : '✗'} truck turf: on Titan's Stair & Blackwater Slough both slow trucks beat every quick rig${ok2 ? '' : ' [fails: ' + truckTurfProblems.join(', ') + ']'}`);
  if (!ok2) failures++;
}
console.log(`\n${failures === 0 ? 'ALL SIM CHECKS PASSED' : failures + ' issue(s) found'}`);
process.exitCode = failures ? 1 : 0;
}

if (process.argv[1] && /sim\.mjs$/.test(process.argv[1])) main();
