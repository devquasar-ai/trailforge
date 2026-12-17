// Pure-simulation regression + tuning harness. Runs under Node with no browser.
// Usage: node tests/sim.mjs [--verbose]
import { VEHICLES } from '../src/vehicles/vehicleData.js';
import { VehiclePhysics } from '../src/vehicles/VehiclePhysics.js';
import { TERRAINS, seedFor } from '../src/game/terrains.js';
import { TerrainField } from '../src/world/TerrainField.js';
import { generateRoute, yawFromDir } from '../src/game/route.js';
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
  const look = opts.look ?? 13;
  const throttleBase = opts.throttle ?? 0.82;
  const speedCap = opts.speedCap ?? 999;
  let idx = 0, nextGate = 0, t = 0, resets = 0, flipTimer = 0, stuckTimer = 0;
  let finished = false, finishTime = 0, maxKmh = 0, airTotal = 0, maxAir = 0, hazards = 0, invalid = false;
  let started = false, startTime = 0, maxSlip = 0;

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
    flipTimer = 0; stuckTimer = 0;
    // Snap bot progress to the matching route index.
    let bestI = 0, bestD = Infinity;
    for (let i = 0; i < samples.length; i++) { const d = (samples[i].x - rx) ** 2 + (samples[i].z - rz) ** 2; if (d < bestD) { bestD = d; bestI = i; } }
    idx = bestI;
  }

  while (t < 170 && !finished) {
    // Track progress along the route near the current index.
    let bestI = idx, bestD = Infinity;
    for (let k = -2; k < 26; k++) {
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
    const lowRange = !!opts.lowRange && def.level >= 3;
    car.step(DT, { throttle, brake, steer, handbrake, lowRange }, field, env);
    t += DT;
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
  return { finished, time: finishTime, resets, gates: nextGate, maxKmh, airTotal, maxAir, hazards, invalid, route };
}

// ── 3. Flat handling metrics ─────────────────────────────────────────────────
function flatMetrics(spec) {
  const env = envFor(null);
  const car = new VehiclePhysics(spec);
  car.resetPose(0, 0, 0, flat);
  for (let i = 0; i < 150; i++) car.step(DT, { throttle: 0, brake: 0.3, steer: 0, handbrake: 1 }, flat, env);
  let t100 = null, maxTilt = 0;
  for (let i = 0; i < 120 * 16; i++) {
    car.step(DT, { throttle: 1, brake: 0, steer: 0, handbrake: 0 }, flat, env);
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
  return { top, t100, brake: bt, brakeDist, maxTilt, turnTilt, flipped, yawRate };
}

let failures = 0;
console.log('TRAILFORGE simulation suite');
console.log('─────────────────────────────────────────────────────────────────────────');
for (const spec of VEHICLES) settleTest(spec);
console.log('✓ suspension settle tests passed (all vehicles × 2 terrains)');
console.log('\nFlat handling metrics:');
for (const spec of VEHICLES) {
  const m = flatMetrics(spec);
  console.log(`  ${spec.id.padEnd(10)} top ${m.top.toFixed(0).padStart(3)} km/h  t100 ${m.t100?.toFixed(1) ?? '—'}s  brake ${m.brake.toFixed(1)}s/${m.brakeDist.toFixed(0)}m  tilt(acc) ${m.maxTilt.toFixed(1)}°  turn50 ${m.flipped ? 'ROLLOVER' : m.turnTilt.toFixed(1) + '°'} yaw ${m.yawRate.toFixed(2)}`);
  if (m.flipped) failures++;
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
      let bad = 0;
      for (const p of r.samples) {
        const rad = Math.hypot(p.x, p.z);
        if (!Number.isFinite(p.x + p.z + p.h) || rad > 110 || rad < 28) bad++;
        if (hazard && p.h < def.fluid.level + def.route.minClear) bad++;
      }
      if (r.gates.length !== 8 || r.caches.length !== 3 || bad > 0 || !(r.goldTime < r.silverTime) || (hazard && r.start.h < def.fluid.level + 0.2)) {
        problems.push(`${def.id}:v${variant} invalid (bad samples ${bad})`);
      }
    }
  }
  if (problems.length) { console.log('Route generator problems:', problems.join('; ')); failures += problems.length; }
  else console.log('✓ route generator: 5 biomes × 4 variants valid, hazard-free and loop-closed');
}

const skills = [
  { name: 'fast', opts: { throttle: 0.9, look: 12, speedCap: 999 } },
  { name: 'human', opts: { throttle: 0.7, look: 14, speedCap: 68 } },
];
console.log('\nRoute runs (time s · resets · max km/h · longest air s):');
for (const def of TERRAINS) {
  const field = new TerrainField(def, seedFor(def));
  const route = generateRoute(def, field, 0);
  console.log(`\n${def.name} — ${route.length.toFixed(0)} m · silver ${route.silverTime}s · gold ${route.goldTime}s · max slope ${route.maxRouteSlope.toFixed(2)}`);
  for (const skill of skills) {
    const row = [];
    for (const spec of VEHICLES) {
      const r = runRouteBot(spec, def, 0, skill.opts);
      if (!r.finished) failures++;
      row.push(`${spec.id.slice(0, 5)}:${r.finished ? r.time.toFixed(1) : 'DNF'}${r.resets ? `(${r.resets}r)` : ''}`);
    }
    console.log(`  ${skill.name.padEnd(5)} ${row.join('  ')}`);
  }
}
console.log(`\n${failures === 0 ? 'ALL SIM CHECKS PASSED' : failures + ' issue(s) found'}`);
process.exitCode = failures ? 1 : 0;
