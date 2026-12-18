import { clamp, clamp01, lerp, moveToward, smoothstep } from '../core/util.js';
import { expandWheels } from './vehicleData.js';
import { WORLD_HALF } from '../game/terrains.js';

// ─────────────────────────────────────────────────────────────────────────────
// Custom rigid-body raycast vehicle.
//
// • One rigid chassis (position, quaternion, linear + angular velocity)
// • Per-wheel spring/damper suspension along the body's up axis
// • Slip-angle lateral tyre model with a friction circle, AWD/RWD/6×6 drive
// • Steering speed falloff, handbrake drifting, low-range transfer case
// • Terrain + fluid (water/mud) drag, chassis scrape contacts, air control
//
// Fixed-timestep friendly: call step() at 120 Hz for identical behaviour.
// Pure JS (no DOM/Three.js) so Node can run full driving simulations.
// ─────────────────────────────────────────────────────────────────────────────

const GRAVITY = 9.81;
const MIN_SUSP_LEN = 0.12;

function cross(ax, ay, az, bx, by, bz) {
  return [ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx];
}

function quatFromYaw(yaw) {
  return { x: 0, y: Math.sin(yaw * 0.5), z: 0, w: Math.cos(yaw * 0.5) };
}

function quatFromBasis(rx, ry, rz, ux, uy, uz, bx, by, bz) {
  // columns = right, up, back
  const m00 = rx, m01 = ux, m02 = bx;
  const m10 = ry, m11 = uy, m12 = by;
  const m20 = rz, m21 = uz, m22 = bz;
  const tr = m00 + m11 + m22;
  let x, y, z, w;
  if (tr > 0) {
    const s = Math.sqrt(tr + 1) * 2;
    w = 0.25 * s; x = (m21 - m12) / s; y = (m02 - m20) / s; z = (m10 - m01) / s;
  } else if (m00 > m11 && m00 > m22) {
    const s = Math.sqrt(1 + m00 - m11 - m22) * 2;
    w = (m21 - m12) / s; x = 0.25 * s; y = (m01 + m10) / s; z = (m02 + m20) / s;
  } else if (m11 > m22) {
    const s = Math.sqrt(1 + m11 - m00 - m22) * 2;
    w = (m02 - m20) / s; x = (m01 + m10) / s; y = 0.25 * s; z = (m12 + m21) / s;
  } else {
    const s = Math.sqrt(1 + m22 - m00 - m11) * 2;
    w = (m10 - m01) / s; x = (m02 + m20) / s; y = (m12 + m21) / s; z = 0.25 * s;
  }
  return { x, y, z, w };
}

export class VehiclePhysics {
  constructor(spec) {
    this.spec = spec;
    this.gravity = GRAVITY;
    this.mass = spec.mass;
    this.invMass = 1 / spec.mass;
    this.track = spec.track;
    this.mountY = spec.mountY ?? 0;
    this.nWheels = spec.axles.length * 2;
    this.cornerWeight = (spec.mass * GRAVITY) / this.nWheels;
    this.cornerMass = spec.mass / this.nWheels;

    // Suspension constants from travel + damping ratio.
    const s = spec.susp;
    this.wheels = expandWheels(spec).map((w) => {
      const travel = w.travel;
      const compStatic = s.restFrac * travel;
      const k = this.cornerWeight / compStatic;
      const c = 2 * s.damping * Math.sqrt(k * this.cornerMass);
      return {
        ...w, travel, maxLen: MIN_SUSP_LEN + travel, compStatic, k, c,
        maxForce: s.maxForce * this.cornerWeight,
        len: MIN_SUSP_LEN + travel - compStatic,
        comp: 0, contact: false, load: 0, slip: 0, spinSlip: 0, spin: 0, spinVel: 0,
        contactPoint: { x: 0, y: 0, z: 0 }, groundH: 0, fluidDepth: 0, vLong: 0, vLat: 0,
        surfaceGrip: 1, prevLen: MIN_SUSP_LEN + travel - compStatic,
      };
    });

    // Local inertia tensor (diagonal): x = pitch, y = yaw, z = roll.
    const I = spec.inertia;
    this.inertia = {
      x: (spec.mass / 12) * (I.height * I.height + I.length * I.length) * I.pitch,
      y: (spec.mass / 12) * (I.width * I.width + I.length * I.length) * I.yaw,
      z: (spec.mass / 12) * (I.width * I.width + I.height * I.height) * I.roll,
    };
    this.invInertia = { x: 1 / this.inertia.x, y: 1 / this.inertia.y, z: 1 / this.inertia.z };

    // Chassis scrape points (local space): 4 lower corners + 2 roof rails.
    const hw = I.width * 0.5 - 0.12;
    const hl = I.length * 0.5 - 0.18;
    this.bodyPoints = [
      { x: -hw, y: -0.24, z: -hl }, { x: hw, y: -0.24, z: -hl },
      { x: -hw, y: -0.24, z: hl }, { x: hw, y: -0.24, z: hl },
      { x: -hw * 0.7, y: 0.98, z: -hl * 0.35 }, { x: hw * 0.7, y: 0.98, z: -hl * 0.35 },
      { x: -hw * 0.7, y: 0.98, z: hl * 0.35 }, { x: hw * 0.7, y: 0.98, z: hl * 0.35 },
    ];
    for (const bp of this.bodyPoints) bp.y += this.mountY;

    // Chassis collision proxy: overlapping circles along the centreline used
    // against trees, rocks, landmarks and the map boundary.
    const cw = spec.inertia.width, cl = spec.inertia.length;
    this.circleRadius = Math.min(spec.track * 0.5 + 0.12, cw * 0.47);
    const cCount = spec.axles.length > 2 ? 4 : 3;
    const halfSpan = Math.max(0.3, cl * 0.5 - this.circleRadius * 0.58);
    this.collisionCircles = [];
    for (let i = 0; i < cCount; i++) this.collisionCircles.push({ z: -halfSpan + (2 * halfSpan) * (i / (cCount - 1)), r: this.circleRadius });

    // Dynamic state
    this.pos = { x: 0, y: 0, z: 0 };
    this.vel = { x: 0, y: 0, z: 0 };
    this.quat = quatFromYaw(0);
    this.omega = { x: 0, y: 0, z: 0 };
    this.steerAngle = 0;
    this.driveCmd = 0;
    this.brakeCmd = 0;
    this.lowRange = false;
    this.airTime = 0;
    this.groundTime = 0;
    this._revHold = 0;
    this._driveSmooth = 0;
    this.scrape = 0;
    this.hazard = null; // 'lava' | 'swamp' | null set by step()
    this.maxHealth = 100;
    this.health = 100;
    this.wrecked = false;
    this.impact = null;            // last damaging obstacle impact (consumed by Game)
    this.collisionCooldown = 0;
    this.boundaryContact = 0;
    this.stats = { hits: 0, wrecks: 0, damageTaken: 0, treeHits: 0, rockHits: 0 };
    this.oob = false;
    this.gear = 'N';
    this.rpm = 0.2;
    this.forwardSpeed = 0;
    this.telemetry = {
      speed: 0, kmh: 0, forwardSpeed: 0, gear: 'N', rpm: 0.2, contacts: 0,
      airborne: false, allWheels: true, steer: 0, throttle: 0, brake: 0,
      handbrake: 0, lowRange: false, slip: 0, hazard: null, health: 100, wrecked: false,
    };
    this._m = new Float64Array(9);
    this._ground = {};
    this._vM = { x: 0, y: 0, z: 0 };
  }

  rotationMatrix(q = this.quat, m = this._m) {
    const { x, y, z, w } = q;
    const xx = x * x, yy = y * y, zz = z * z, xy = x * y, xz = x * z, yz = y * z;
    const wx = w * x, wy = w * y, wz = w * z;
    m[0] = 1 - 2 * (yy + zz); m[1] = 2 * (xy - wz); m[2] = 2 * (xz + wy);
    m[3] = 2 * (xy + wz); m[4] = 1 - 2 * (xx + zz); m[5] = 2 * (yz - wx);
    m[6] = 2 * (xz - wy); m[7] = 2 * (yz + wx); m[8] = 1 - 2 * (xx + yy);
    return m;
  }

  // Vehicle-local vector -> world.
  rot(x, y, z, out = [0, 0, 0]) {
    const m = this._m;
    out[0] = m[0] * x + m[1] * y + m[2] * z;
    out[1] = m[3] * x + m[4] * y + m[5] * z;
    out[2] = m[6] * x + m[7] * y + m[8] * z;
    return out;
  }

  resetPose(x, z, yaw, field) {
    field.sample(x, z, 0.8, this._ground);
    const g = this._ground;
    const nx = g.nx, ny = g.ny, nz = g.nz;
    // Align chassis to the slope under it.
    let fx = -Math.sin(yaw), fy = 0, fz = -Math.cos(yaw);
    const fd = fx * nx + fy * ny + fz * nz;
    fx -= nx * fd; fy -= ny * fd; fz -= nz * fd;
    const fl = Math.hypot(fx, fy, fz) || 1;
    fx /= fl; fy /= fl; fz /= fl;
    let rx = fy * nz - fz * ny, ry = fz * nx - fx * nz, rz = fx * ny - fy * nx;
    const rl = Math.hypot(rx, ry, rz) || 1;
    rx /= rl; ry /= rl; rz /= rl;
    const bx = -fx, by = -fy, bz = -fz;
    this.quat = quatFromBasis(rx, ry, rz, nx, ny, nz, bx, by, bz);

    let ride = 0;
    for (const w of this.wheels) {
      ride = Math.max(ride, w.len + w.radius - this.mountY);
      w.contact = false; w.load = 0; w.slip = 0; w.spinSlip = 0; w.spinVel = 0; w.comp = 0;
      w.len = w.maxLen - w.compStatic; w.prevLen = w.len;
    }
    this.pos.x = x; this.pos.y = g.h + ride + 0.04; this.pos.z = z;
    this.vel.x = this.vel.y = this.vel.z = 0;
    this.omega.x = this.omega.y = this.omega.z = 0;
    this.steerAngle = 0; this.driveCmd = 0; this.brakeCmd = 0; this._driveSmooth = 0;
    this._avgSlope = g.slope || 0; this._avgDepth = 0;
    this.airTime = 0; this.groundTime = 0; this.scrape = 0; this.hazard = null; this.oob = false;
    this.rotationMatrix();
  }

  applyImpulse(vx, vy, vz) {
    this.vel.x += vx; this.vel.y += vy; this.vel.z += vz;
  }

  // Restore integrity (cache pickups, post-wreck patch-up). Returns amount healed.
  repair(amount) {
    const before = this.health;
    this.health = clamp(before + amount, 0, this.maxHealth);
    if (this.health > 0) this.wrecked = false;
    return this.health - before;
  }

  resetDamage() {
    this.maxHealth = 100; this.health = 100; this.wrecked = false;
    this.impact = null; this.collisionCooldown = 0; this.boundaryContact = 0;
    this.stats = { hits: 0, wrecks: 0, damageTaken: 0, treeHits: 0, rockHits: 0 };
  }

  // Apply damage from an obstacle collision, hard landing or other event.
  // `quiet` events (landings) don't emit obstacle-impact debris or count as hits.
  applyDamage(amount, type = 'rock', x = undefined, z = undefined, speed = 0, quiet = false) {
    if (this.wrecked) return 0;
    amount = Math.max(0, Number(amount) || 0);
    if (amount <= 0.01) return 0;
    if (x === undefined) x = this.pos.x;
    if (z === undefined) z = this.pos.z;
    const before = this.health;
    this.health = Math.max(0, this.health - amount);
    const dealt = before - this.health;
    this.stats.damageTaken += dealt;
    if (this.health <= 0) { this.health = 0; this.wrecked = true; this.stats.wrecks++; }
    if (!quiet) {
      this.stats.hits++;
      if (type === 'tree') this.stats.treeHits++;
      else if (type === 'rock') this.stats.rockHits++;
      this.impact = { intensity: clamp01(speed / 15 + dealt / 55), damage: dealt, type, x, z, speed };
    }
    return dealt;
  }

  step(dt, input, field, env = {}) {
    const spec = this.spec, eng = spec.engine, tires = spec.tires, surf = env.surface || {};
    const fluid = env.fluid || null;
    const assists = env.assists || {};
    const m = this.rotationMatrix();
    const mass = spec.mass;

    // World-space chassis axes.
    const rightX = m[0], rightY = m[3], rightZ = m[6];
    const upX = m[1], upY = m[4], upZ = m[7];
    const fwdX = -m[2], fwdY = -m[5], fwdZ = -m[8];

    const vFwd = this.vel.x * fwdX + this.vel.y * fwdY + this.vel.z * fwdZ;
    this.forwardSpeed = vFwd;
    const speed = Math.hypot(this.vel.x, this.vel.y, this.vel.z);
    const absFwd = Math.abs(vFwd);
    const low = !!input.lowRange;
    this.lowRange = low;

    // ── Steering ────────────────────────────────────────────────────────────
    const speedRatio = clamp01(absFwd / eng.vmax);
    const targetSteer = clamp(input.steer, -1, 1) * tires.steerMax * (1 - tires.steerFalloff * speedRatio);
    const steerRate = tires.steerRate * (1 - 0.42 * speedRatio) * (Math.abs(input.steer) > 0.01 ? 1 : 1.5);
    this.steerAngle = moveToward(this.steerAngle, targetSteer, steerRate * dt);

    // ── Throttle / brake interpretation ─────────────────────────────────────
    const throttle = clamp01(input.throttle || 0);
    const brakePedal = clamp01(input.brake || 0);
    const handbrake = clamp01(input.handbrake || 0);
    let driveCmd = 0;     // -1..1, sign = direction of travel
    let brakeCmd = 0;     // 0..1
    if (throttle > 0.001) {
      if (vFwd < -1.0) { brakeCmd = Math.max(brakeCmd, throttle); this._revHold = 0; }
      else { driveCmd = throttle; this._revHold = 0; }
    }
    if (brakePedal > 0.001) {
      if (throttle > 0.001 && vFwd > -1.0) {
        brakeCmd = Math.max(brakeCmd, brakePedal);
      } else if (vFwd > 1.0) {
        // Rolling forward: the pedal is the brake.
        brakeCmd = Math.max(brakeCmd, brakePedal);
        this._revHold = 0;
      } else {
        // Stopped (or reversing): hold briefly, then back up. Once reversing,
        // the hold timer keeps running so the brake never re-engages mid-reverse.
        if (vFwd < 0.25) this._revHold += dt;
        if (this._revHold > 0.22 && handbrake < 0.5) driveCmd = -brakePedal;
        else brakeCmd = Math.max(brakeCmd, brakePedal);
      }
    } else {
      this._revHold = 0;
    }
    // A wrecked rig is immobilised until recovery.
    if (this.wrecked) { driveCmd = 0; brakeCmd = Math.max(brakeCmd, 0.8); this._revHold = 0; }
    this.driveCmd = driveCmd;
    this.brakeCmd = Math.max(brakeCmd, handbrake * 0.9);

    const lowVmax = low ? eng.lowVmax : 1;
    const torqueMult = low ? eng.lowTorque : 1;
    const isReverse = driveCmd < 0;
    const vmaxEff = eng.vmax * (isReverse ? eng.reverseFactor : 1) * (low ? eng.lowVmax : 1);
    const absCmd = Math.abs(driveCmd);
    const speedRatioEff = clamp01(absFwd / Math.max(1, vmaxEff));
    // Per-rig torque band: torquey rigs (Bog Titan, Rock Kraken) pull hard from
    // idle; the buggy and trophy truck trade low-end force for top-end speed.
    const lowEnd = eng.lowEnd ?? 1.0;
    const curvePower = eng.curvePower ?? 1.35;
    let curve = lowEnd * (1.18 - Math.pow(speedRatioEff, curvePower));
    // Tall-gearing "bog zone" (race rigs): on a steep grade [slopeLo..slopeHi]
    // at low speed the engine can't pull hard (force drops to `floor`); it
    // recovers once rolling above `recoverV` m/s (a run-up) or on gentle ground.
    // This keeps fast rigs quick on open trails but lets them bog on slow climbs.
    const crawl = eng.crawl;
    let cutMul = 1;
    if (crawl) {
      // Deep mud loads the drivetrain like a steep grade: tall-geared race
      // rigs bog in thick mud (wheelspin, slipped clutch) while low-geared
      // trucks keep pulling.
      const mudLoad = (this._avgDepth ?? 0) * (eng.mudBog ?? 0.55);
      const loadSlope = Math.max(this._avgSlope ?? 0, mudLoad);
      const sl = clamp01((loadSlope - crawl[0]) / (crawl[1] - crawl[0]));
      const smS = sl * sl * (3 - 2 * sl);
      const rec = clamp01((absFwd - crawl[3]) / (crawl[3] * 0.4));
      const smV = rec * rec * (3 - 2 * rec);
      cutMul = 1 - (1 - crawl[2]) * smS * (1 - smV);
      curve *= cutMul;
    }
    if (eng.launch && cutMul > 0.9) {
      // Bottom-end launch assist: a clutch dump / low first gear only works
      // from a standstill and is gone once rolling (hard cutoff at launchV m/s,
      // so it never props a rig up on a long steep climb).
      const lv = eng.launchV ?? 3.0;
      curve += eng.launch * Math.max(0, 1 - absFwd / lv);
    }
    curve = Math.max(0.04, curve);
    // Electronic rev limiter makes vmax a real, rig-specific ceiling.
    const limiter = clamp01((vmaxEff - absFwd) / (vmaxEff * 0.045));
    // A damaged rig loses drive: mild below 48%, severe as it approaches zero.
    const damagePower = this.health < 48 ? lerp(0.94, 0.55, clamp01((48 - this.health) / 48)) : 1.0;
    // Throttle response: heavy rigs build torque slowly (diesel-like), the
    // buggy and trophy truck snap to attention.
    const response = eng.response ?? 6;
    this._driveSmooth += (driveCmd - this._driveSmooth) * (1 - Math.exp(-response * dt));
    const driveTotal = this._driveSmooth * eng.maxForce * torqueMult * curve * limiter * damagePower;

    // Accumulate forces & torques.
    let Fx = 0, Fy = -mass * GRAVITY, Fz = 0;
    let Tx = 0, Ty = 0, Tz = 0;
    const px = this.pos.x, py = this.pos.y, pz = this.pos.z;
    const vx = this.vel.x, vy = this.vel.y, vz = this.vel.z;
    const wx = this.omega.x, wy = this.omega.y, wz = this.omega.z;

    const g = this._ground;
    let contacts = 0;
    let wheelSlipSum = 0;
    let hazard = null;
    let inWaterWheels = 0;
    let slopeSum = 0, slopeCnt = 0;
    let depthSum = 0;

    for (let wi = 0; wi < this.wheels.length; wi++) {
      const w = this.wheels[wi];
      // Mount position in world.
      const mx = px + m[0] * w.x + m[1] * this.mountY + m[2] * w.z;
      const my = py + m[3] * w.x + m[4] * this.mountY + m[5] * w.z;
      const mz = pz + m[6] * w.x + m[7] * this.mountY + m[8] * w.z;

      // Ray along suspension axis (body up) down to terrain + wheel radius.
      let t = w.len;
      for (let it = 0; it < 4; it++) {
        const tx = mx - upX * t, ty = my - upY * t, tz = mz - upZ * t;
        const h = field.heightAt(tx, tz);
        if (upY < 0.2) { t = 50; break; } // on its side/roof: no suspension ray
        t = (my - w.radius - h) / upY;
        if (t < 0.02) t = 0.02;
      }
      const hit = t <= w.maxLen + 0.02 && upY >= 0.2;
      w.contact = hit;
      w.load = 0;
      w.spinSlip = 0;
      w.slip = 0;
      w.fluidDepth = 0;
      if (!hit) {
        // Free wheel: relax toward full droop, spin down slowly / spin up with throttle.
        w.comp = 0;
        w.len += (w.maxLen - w.len) * (1 - Math.exp(-14 * dt));
        w.prevLen = w.len;
        const spinTarget = driveCmd * 18;
        w.spinVel += (spinTarget - w.spinVel) * (1 - Math.exp(-2.5 * dt));
        w.spin += w.spinVel * dt;
        continue;
      }
      contacts++;

      const len = clamp(t, MIN_SUSP_LEN, w.maxLen);
      const comp = w.maxLen - len;
      const lenRate = (len - w.prevLen) / dt;
      w.prevLen = len;
      w.len = len;

      // Wheel centre & contact point.
      const cx = mx - upX * len, cy = my - upY * len, cz = mz - upZ * len;
      field.sample(cx, cz, 0.8, g);
      slopeSum += g.slope; slopeCnt++;
      const nx = g.nx, ny = g.ny, nz = g.nz;
      const cpx = cx - nx * w.radius, cpy = cy - ny * w.radius, cpz = cz - nz * w.radius;
      w.contactPoint.x = cpx; w.contactPoint.y = cpy; w.contactPoint.z = cpz;
      w.groundH = g.h;

      // Velocity of mounting point (for damping + contact velocity).
      const rmx = mx - px, rmy = my - py, rmz = mz - pz;
      const vMx = vx + wy * rmz - wz * rmy;
      const vMy = vy + wz * rmx - wx * rmz;
      const vMz = vz + wx * rmy - wy * rmx;
      const vAlongUp = vMx * upX + vMy * upY + vMz * upZ;

      // Spring + damper (compression increases as mount moves down).
      w.comp = comp;
      let springF = w.k * comp - w.c * vAlongUp;
      // Anti-roll bar: cross-couple left/right spring forces on the same axle.
      const other = this.wheels[wi ^ 1];
      const arbK = (spec.susp.arb ?? 0.5) * (assists.stability ? 1.2 : 1.0);
      const sideSign = (wi & 1) === 0 ? 1 : -1;
      springF += sideSign * arbK * w.k * (comp - other.comp);
      if (springF < 0) springF = 0;
      if (springF > w.maxForce) springF = w.maxForce;
      w.load = springF;

      // Contact velocity at the tyre patch.
      const rcx = cpx - px, rcy = cpy - py, rcz = cpz - pz;
      const vCx = vx + wy * rcz - wz * rcy;
      const vCy = vy + wz * rcx - wx * rcz;
      const vCz = vz + wx * rcy - wy * rcx;

      // Tyre frame projected onto terrain plane, rotated by steering for front wheels.
      const ca = w.steer ? Math.cos(this.steerAngle) : 1;
      const sa = w.steer ? Math.sin(this.steerAngle) : 0;
      let sdx = fwdX * ca + rightX * sa, sdy = fwdY * ca + rightY * sa, sdz = fwdZ * ca + rightZ * sa;
      const sd = sdx * nx + sdy * ny + sdz * nz;
      let fwx = sdx - nx * sd, fwy = sdy - ny * sd, fwz = sdz - nz * sd;
      const fl = Math.hypot(fwx, fwy, fwz) || 1;
      fwx /= fl; fwy /= fl; fwz /= fl;
      // right = forward × normal
      let rwx = fwy * nz - fwz * ny, rwy = fwz * nx - fwx * nz, rwz = fwx * ny - fwy * nx;
      const rl = Math.hypot(rwx, rwy, rwz) || 1;
      rwx /= rl; rwy /= rl; rwz /= rl;

      const vLong = vCx * fwx + vCy * fwy + vCz * fwz;
      const vLat = vCx * rwx + vCy * rwy + vCz * rwz;
      w.vLong = vLong; w.vLat = vLat;
      w._driveF = 0; w._brakeF = 0;

      // Fluid interaction.
      let fluidDepth = 0;
      let gripScale = surf.grip ?? 1.0;
      let driveFluidScale = 1.0;
      if (fluid && cpy < fluid.level) {
        fluidDepth = Math.max(0, fluid.level - g.h);
        if (fluidDepth > 0.02) {
          inWaterWheels++;
          w.fluidDepth = fluidDepth;
          if (fluid.type === 'lava') {
            gripScale *= 0.25;
            driveFluidScale *= 0.2;
            hazard = 'lava';
          } else {
            const wet = smoothstep(0.02, 0.25, fluidDepth);
            gripScale *= lerp(1.0, surf.waterGrip ?? 0.76, wet);
            driveFluidScale *= 1 - 0.45 * clamp01(fluidDepth / 0.9);
          }
        }
      }
      w.fluidDepth = fluidDepth;
      depthSum += fluidDepth;
      w.surfaceGrip = gripScale;
      const mu = tires.grip * gripScale;

      // Drive force (cut on handbrake-locked axle).
      let driveF = 0;
      if (!(w.handbrake && handbrake > 0.35)) driveF = driveTotal * w.driveShare * driveFluidScale;

      // Brake force.
      let brakeF = 0;
      const isHb = w.handbrake && handbrake > 0.01;
      const bCmd = Math.max(brakeCmd, isHb ? handbrake : 0);
      if (bCmd > 0.001) {
        const totalBrakeG = isHb && brakeCmd < handbrake ? eng.handbrakeG : eng.brakeG;
        const raw = bCmd * totalBrakeG * mass * GRAVITY * w.brakeShare;
        // Do not overshoot zero longitudinal velocity inside this step.
        const cap = (Math.abs(vLong) * this.cornerMass) / dt * 0.85;
        brakeF = -Math.sign(vLong) * Math.min(raw, cap);
      }
      w._driveF = driveF; w._brakeF = brakeF;
      let longF = driveF + brakeF;

      // Traction (friction) circle.
      const traction = mu * springF;
      let spinSlip = 0;
      if (Math.abs(longF) > traction) {
        spinSlip = clamp01((Math.abs(longF) - traction) / (traction + 1));
        longF = Math.sign(longF) * traction;
      }

      // Lateral tyre force from slip angle.
      const slipAngle = Math.atan2(vLat, Math.abs(vLong) + 2.0);
      let latLimit = traction * Math.sqrt(Math.max(0.1, 1 - 0.8 * Math.pow(clamp01(Math.abs(longF) / (traction + 1e-6)), 2)));
      if (isHb) latLimit *= tires.handbrakeGrip;
      // Rear axles can be tuned looser (Raptor / Apex) or planted (6×6 / Scout).
      if (!w.steer && !isHb) latLimit *= tires.rearGrip ?? 1.0;
      // Stability assist gently reduces rear lateral grip loss (oversteer).
      if (assists.stability && !isHb) latLimit *= 1.02;
      let latF = -clamp(slipAngle * tires.cornerStiff, -1, 1) * latLimit;
      // Low-speed lateral damping avoids creeping sideways when stationary.
      const lowSpeedDrag = Math.exp(-2.5 * dt);
      if (Math.abs(vLong) < 0.8 && absCmd < 0.05 && brakeCmd > 0.05) latF -= vLat * this.cornerMass * 3.0 * lowSpeedDrag * 0.25;

      // Rolling resistance.
      let rollF = -Math.sign(vLong) * eng.rolling * springF;
      if (absCmd < 0.03 && absFwd > 0.5 && !(brakeCmd > 0.01)) {
        // Engine braking (stronger in low range).
        const eb = eng.engineBrake * (low ? 1.5 : 1) * mass * w.brakeShare * 0.5;
        rollF -= Math.sign(vLong) * Math.min(Math.abs(vLong) * this.cornerMass / dt * 0.3, eb * 4.0);
      }

      // Fluid drag (linear + quadratic) opposes horizontal contact velocity.
      // Drag is applied per submerged wheel and does NOT scale with vehicle
      // mass, so heavy, torquey rigs with big tyres plough through thick mud
      // while light, fast rigs bog down.
      let dragX = 0, dragZ = 0;
      if (fluidDepth > 0.02 && (fluid.type === 'water' || fluid.type === 'mud')) {
        const dLin = surf.waterDragLinear ?? 0.45;
        const dQuad = surf.waterDragQuad ?? 0.055;
        const dragScale = surf.waterDragScale ?? 110;
        const hv = Math.hypot(vCx, vCz);
        if (hv > 0.01) {
          const kd = dragScale * fluidDepth * (dLin + dQuad * hv);
          dragX = -vCx * kd;
          dragZ = -vCz * kd;
        }
      }

      // Sum forces at contact patch.
      const tFx = fwx * (longF + rollF) + rwx * latF + dragX;
      const tFy = fwy * (longF + rollF) + rwy * latF;
      const tFz = fwz * (longF + rollF) + rwz * latF + dragZ;
      const sFx = upX * springF, sFy = upY * springF, sFz = upZ * springF;
      const totFx = tFx + sFx, totFy = tFy + sFy, totFz = tFz + sFz;

      Fx += totFx; Fy += totFy; Fz += totFz;
      // torque = r × F
      Tx += rcy * totFz - rcz * totFy;
      Ty += rcz * totFx - rcx * totFz;
      Tz += rcx * totFy - rcy * totFx;

      // Wheel spin + slip for visuals/audio.
      let spinTarget = vLong / w.radius;
      if (absCmd > 0.1 && spinSlip > 0.05) spinTarget += Math.sign(longF) * spinSlip * 18;
      if (bCmd > 0.5 && Math.abs(vLong) < 2.0) spinTarget = 0;
      w.spinVel += (spinTarget - w.spinVel) * (1 - Math.exp(-11 * dt));
      w.spin += w.spinVel * dt;
      w.spinSlip = absCmd > 0.1 ? spinSlip : 0;
      w.slip = clamp01(Math.abs(slipAngle) * 1.8 + spinSlip * 0.8 + (fluidDepth > 0.08 ? 0.15 : 0));
      wheelSlipSum += w.slip;
    }
    // Smoothed ground slope under the tyres (drives the tall-gearing bog zone).
    const avgSlopeNow = slopeCnt ? slopeSum / slopeCnt : 0;
    this._avgSlope = (this._avgSlope ?? 0) + (avgSlopeNow - (this._avgSlope ?? 0)) * Math.min(1, 14 * dt);
    const avgDepthNow = depthSum / this.wheels.length;
    this._avgDepth = (this._avgDepth ?? 0) + (avgDepthNow - (this._avgDepth ?? 0)) * Math.min(1, 10 * dt);

    // ── Chassis scrape / rollover contacts ─────────────────────────────────
    let scrape = 0;
    const kBody = mass * 55, cBody = mass * 5.0;
    const maxBodyF = mass * GRAVITY * 5;
    for (let bi = 0; bi < this.bodyPoints.length; bi++) {
      const bp = this.bodyPoints[bi];
      const bx = px + m[0] * bp.x + m[1] * bp.y + m[2] * bp.z;
      const by = py + m[3] * bp.x + m[4] * bp.y + m[5] * bp.z;
      const bz = pz + m[6] * bp.x + m[7] * bp.y + m[8] * bp.z;
      const h = field.heightAt(bx, bz);
      if (by >= h) continue;
      const pen = h - by;
      const rx = bx - px, ry = by - py, rz = bz - pz;
      const vPx = vx + wy * rz - wz * ry;
      const vPy = vy + wz * rx - wx * rz;
      const vPz = vz + wx * ry - wy * rx;
      let fn = kBody * pen - cBody * vPy;
      if (fn < 0) fn = 0;
      if (fn > maxBodyF) fn = maxBodyF;
      // Friction on horizontal motion.
      const hv = Math.hypot(vPx, vPz);
      let ffx = 0, ffz = 0;
      if (hv > 0.05) {
        const fric = Math.min(0.62 * fn, (hv * mass) / dt * 0.2);
        ffx = -(vPx / hv) * fric;
        ffz = -(vPz / hv) * fric;
      }
      const totFx = ffx, totFy = fn, totFz = ffz;
      Fx += totFx; Fy += totFy; Fz += totFz;
      Tx += ry * totFz - rz * totFy;
      Ty += rz * totFx - rx * totFz;
      Tz += rx * totFy - ry * totFx;
      scrape = Math.max(scrape, pen * Math.hypot(hv, vPy) + pen * 1.5);
    }
    this.scrape = lerp(this.scrape, scrape, 1 - Math.exp(-10 * dt));

    // ── Aerodynamic drag & air control ──────────────────────────────────────
    const sp = Math.hypot(this.vel.x, this.vel.y, this.vel.z);
    const aero = eng.aeroDrag * sp;
    Fx -= this.vel.x * aero; Fy -= this.vel.y * aero * 0.7; Fz -= this.vel.z * aero;

    const airborne = contacts === 0;
    if (airborne) {
      this.airTime += dt; this.groundTime = 0;
      // A little mid-air attitude control so jumps land on your terms.
      const airCtrl = (spec.airControl ?? 0.8) * mass;
      const pitchIn = (throttle - brakePedal) * airCtrl;
      const rollIn = clamp(input.steer, -1, 1) * airCtrl * 0.25;
      Tx += m[0] * pitchIn;
      Ty += m[1] * pitchIn;
      Tz += m[2] * pitchIn;
      Tx += m[6] * rollIn;
      Ty += m[7] * rollIn;
      Tz += m[8] * rollIn;
    } else {
      this.airTime = 0; this.groundTime += dt;
    }

    this._dbg = { Fx, Fy, Fz, Tx, Ty, Tz, dt, invMass: this.invMass, dvz: Fz * this.invMass * dt };
    // ── Stability assist: gentle self-righting off-road ─────────────────────
    // Off-road games need forgiving landings. When the stability assist setting
    // is on, an invisible stabiliser nudges the chassis upright while airborne
    // or balancing on two wheels. Turning it off restores raw physics.
    if (assists.stability) {
      const strength = contacts === 0 ? 0.85 : contacts <= 2 ? 0.7 : 0.0;
      if (strength > 0) {
        const k = strength * mass * 2.4;
        // torque = (bodyUp × worldUp) * k → rotates bodyUp toward worldUp
        Tx += -upZ * k;
        Tz += upX * k;
        const wd = wx * upX + wy * upY + wz * upZ;
        const kd = strength * mass * 0.42;
        Tx -= (wx - upX * wd) * kd;
        Ty -= (wy - upY * wd) * kd;
        Tz -= (wz - upZ * wd) * kd;
      }
    }

    this._dbg = { Fx, Fy, Fz, Tx, Ty, Tz, dt, invMass: this.invMass, dvz: Fz * this.invMass * dt };
    // ── Linear integration ──────────────────────────────────────────────────
    let nvx = vx + (Fx * this.invMass) * dt;
    let nvy = vy + (Fy * this.invMass) * dt;
    let nvz = vz + (Fz * this.invMass) * dt;

    // Settle tiny residual motion when parked (only once already almost stopped).
    if (contacts > 0 && absCmd < 0.03 && brakeCmd > 0.1 && Math.hypot(nvx, nvy, nvz) < 0.45) {
      const k = Math.exp(-7 * dt);
      nvx *= k; nvy *= k; nvz *= k;
    }
    this._dbg.vzBefore = vz; this._dbg.nvz = nvz; this._dbg.rawVelZ = this.vel.z;
    this.vel.x = nvx; this.vel.y = nvy; this.vel.z = nvz;
    this._dbg.storedVelZ = this.vel.z;
    this.pos.x = px + nvx * dt;
    this.pos.y = py + nvy * dt;
    this.pos.z = pz + nvz * dt;

    // ── Angular integration: α = R · (I⁻¹ · (Rᵀ · τ)) ─────────────────────
    let lx = m[0] * Tx + m[3] * Ty + m[6] * Tz;
    let ly = m[1] * Tx + m[4] * Ty + m[7] * Tz;
    let lz = m[2] * Tx + m[5] * Ty + m[8] * Tz;
    lx *= this.invInertia.x; ly *= this.invInertia.y; lz *= this.invInertia.z;
    let ax = m[0] * lx + m[1] * ly + m[2] * lz;
    let ay = m[3] * lx + m[4] * ly + m[5] * lz;
    let az = m[6] * lx + m[7] * ly + m[8] * lz;

    const angDamp = airborne ? 0.08 : 0.55;
    const dampK = Math.exp(-angDamp * dt);
    // Stability assist adds a little extra angular damping when grounded.
    const assistDamp = assists.stability && !airborne ? 0.4 : 0;
    let nwx = (wx + ax * dt) * dampK;
    let nwy = (wy + ay * dt) * dampK * Math.exp(-assistDamp * dt);
    let nwz = (wz + az * dt) * dampK;
    const wMax = 9;
    const wl = Math.hypot(nwx, nwy, nwz);
    if (wl > wMax) { const s = wMax / wl; nwx *= s; nwy *= s; nwz *= s; }
    this.omega.x = nwx; this.omega.y = nwy; this.omega.z = nwz;

    // q += 0.5 * ω⊗ * q * dt
    const q = this.quat;
    const dx = 0.5 * (nwx * q.w + nwy * q.z - nwz * q.y);
    const dy = 0.5 * (nwy * q.w + nwz * q.x - nwx * q.z);
    const dz = 0.5 * (nwz * q.w + nwx * q.y - nwy * q.x);
    const dw = 0.5 * (-nwx * q.x - nwy * q.y - nwz * q.z);
    q.x += dx * dt; q.y += dy * dt; q.z += dz * dt; q.w += dw * dt;
    const ql = Math.hypot(q.x, q.y, q.z, q.w) || 1;
    q.x /= ql; q.y /= ql; q.z /= ql; q.w /= ql;

    // ── Static world collisions & natural boundary backstop ────────────────
    this._resolveWorldCollisions(env, dt);

    // ── Hazard + bounds detection ───────────────────────────────────────────
    if (!hazard && fluid && fluid.type === 'water' && (this.pos.y + 0.3) < fluid.level) hazard = 'swamp';
    this.hazard = hazard;
    const pr = Math.hypot(this.pos.x, this.pos.z);
    this.oob = pr > WORLD_HALF - 7 || Math.abs(this.pos.x) > WORLD_HALF - 7 || Math.abs(this.pos.z) > WORLD_HALF - 7 || this.pos.y < -30;

    // ── Telemetry ───────────────────────────────────────────────────────────
    const upDot = m[4];
    const speedNow = Math.hypot(this.vel.x, this.vel.y, this.vel.z);
    const kmh = speedNow * 3.6;
    const fwdNow = this.vel.x * fwdX + this.vel.y * fwdY + this.vel.z * fwdZ;
    const speedNorm = clamp01(Math.abs(fwdNow) / (eng.vmax * (low ? eng.lowVmax : 1)));
    // Gear + RPM for audio/HUD.
    let gear = 'N', rpm = 0.2;
    if (!airborne || Math.abs(fwdNow) > 0.5) {
      if (fwdNow < -0.6) {
        gear = 'R';
        rpm = clamp(0.22 + clamp01(Math.abs(fwdNow) / (eng.vmax * eng.reverseFactor * 0.5)) * 0.68 + absCmd * 0.05, 0, 1);
      } else if (Math.abs(fwdNow) < 0.25 && absCmd < 0.02) {
        gear = low ? 'L' : 'N';
        rpm = 0.16 + absCmd * 0.1;
      } else {
        const bounds = low ? [0, 0.22, 0.46, 0.72, 1.0001] : [0, 0.16, 0.30, 0.46, 0.64, 0.82, 1.0001];
        let gi = 1;
        for (let i = 1; i < bounds.length - 1; i++) if (speedNorm >= bounds[i]) gi = i + 1;
        const a = bounds[gi - 1], b = bounds[gi];
        const frac = clamp01((speedNorm - a) / (b - a));
        gear = (low ? 'L' : 'D') + gi;
        rpm = clamp(0.24 + frac * 0.66 + absCmd * 0.07 + (airborne ? 0.1 : 0), 0, 1.05);
      }
    }
    this.gear = gear;
    this.rpm = rpm;
    this.steer = this.steerAngle;
    const t = this.telemetry;
    t.speed = speedNow; t.kmh = kmh; t.forwardSpeed = fwdNow; t.gear = gear; t.rpm = rpm;
    t.contacts = contacts; t.airborne = airborne; t.allWheels = contacts === this.nWheels;
    t.steer = this.steerAngle / tires.steerMax; t.throttle = throttle; t.brake = brakePedal;
    t.handbrake = handbrake; t.lowRange = low;
    t.slip = wheelSlipSum / this.nWheels;
    t.hazard = hazard; t.inWater = inWaterWheels;
    t.health = this.health; t.wrecked = this.wrecked;
  }

  // Circle-vs-cylinder collision against trees, rocks and notable landmarks,
  // plus a soft radial backstop just behind the visible boulder boundary ring.
  _resolveWorldCollisions(env, dt) {
    if (this.collisionCooldown > 0) this.collisionCooldown -= dt;
    if (this.boundaryContact > 0) this.boundaryContact -= dt;
    const cols = env.colliders;
    const R = env.boundaryRadius || 0;
    if ((!cols || cols.length === 0) && !R) return;

    const m = this.rotationMatrix();
    const pos = this.pos, vel = this.vel, omega = this.omega;
    let maxImpact = 0, hitType = null, hx = 0, hz = 0;
    const reach = Math.abs(this.collisionCircles[0].z) + this.circleRadius + 2.2;

    if (cols && cols.length) {
      for (let ci = 0; ci < cols.length; ci++) {
        const col = cols[ci];
        const ddx = col.x - pos.x, ddz = col.z - pos.z;
        const maxReach = reach + col.r;
        if (ddx * ddx + ddz * ddz > maxReach * maxReach) continue;
        // Low boulders can be jumped clean if the underside clears their top.
        if (pos.y - 0.45 > col.top + 0.35) continue;
        for (let k = 0; k < this.collisionCircles.length; k++) {
          const cc = this.collisionCircles[k];
          const cx = pos.x + m[1] * 0.15 + m[2] * cc.z;
          const cz = pos.z + m[7] * 0.15 + m[8] * cc.z;
          let nx = cx - col.x, nz = cz - col.z;
          let d = Math.hypot(nx, nz);
          const minD = cc.r + col.r;
          if (d >= minD) continue;
          if (d < 1e-4) { nx = 1; nz = 0; d = 1; } else { nx /= d; nz /= d; }
          const pen = minD - d;
          // Positional correction: push the chassis out of the obstacle.
          pos.x += nx * pen * 0.72; pos.z += nz * pen * 0.72;
          const cpx = cx - nx * cc.r, cpz = cz - nz * cc.r;
          const rx = cpx - pos.x, ry = -0.25, rz = cpz - pos.z;
          // Contact velocity v = vel + ω × r (horizontal response + yaw).
          const vcx = vel.x + omega.y * rz - omega.z * ry;
          const vcz = vel.z + omega.x * ry - omega.y * rx;
          const vn = vcx * nx + vcz * nz;
          if (vn < 0) {
            const crn = rx * nz - rz * nx; // (r × n)_y
            const denom = this.invMass + crn * crn * this.invInertia.y * 0.7;
            const j = -(1 + 0.14) * vn / denom;
            vel.x += nx * j * this.invMass; vel.z += nz * j * this.invMass;
            omega.y += crn * j * this.invInertia.y * 0.7;
            // Tangential friction bleeds speed along the obstacle.
            const tx = vcx - vn * nx, tz = vcz - vn * nz;
            const tl = Math.hypot(tx, tz);
            if (tl > 0.01) {
              const fr = Math.min(0.3, 0.04 + Math.abs(j) * this.invMass * 0.045);
              vel.x -= tx * fr; vel.z -= tz * fr;
            }
            const imp = -vn;
            if (imp > maxImpact) { maxImpact = imp; hitType = col.type; hx = cpx; hz = cpz; }
          }
        }
      }
    }

    // Natural boundary backstop behind the visible boulder ring.
    if (R) {
      const pr = Math.hypot(pos.x, pos.z);
      const limit = R - 0.7;
      if (pr > limit) {
        const inv = 1 / (pr || 1);
        const nx = pos.x * inv, nz = pos.z * inv;
        const pen = pr - limit;
        pos.x -= nx * pen; pos.z -= nz * pen;
        const vOut = vel.x * nx + vel.z * nz;
        if (vOut > 0) { vel.x -= nx * vOut * 1.1; vel.z -= nz * vOut * 1.1; omega.x *= 0.94; omega.z *= 0.94; }
        this.boundaryContact = 0.3;
      }
    }

    // Register one damage event per collision (cooldown merges multi-circle hits).
    if (maxImpact > 3.4 && this.collisionCooldown <= 0 && !this.wrecked) {
      const hardness = hitType === 'tree' ? 0.72 : hitType === 'rock' ? 1.0 : 0.85;
      const dmg = Math.min(46, (maxImpact - 2.2) * 2.35 * hardness);
      this.collisionCooldown = 0.24;
      this.applyDamage(dmg, hitType || 'rock', hx, hz, maxImpact);
    }
  }

  getWheelStates() {
    return this.wheels;
  }
}
