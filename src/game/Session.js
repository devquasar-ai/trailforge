import { clamp, clamp01 } from '../core/util.js';

// Gameplay rules for one run: checkpoints, finish line, caches, live star
// criteria, air/drift style points, reset tracking. UI/render callbacks are
// injected so this stays testable and easy to extend with new modes.

export class Session {
  constructor({ mode, route, def, callbacks = {} }) {
    this.mode = mode; // 'expedition' | 'freeroam'
    this.route = route;
    this.def = def;
    this.cb = callbacks;
    this.nextGate = 0;
    this.gatesDone = new Array(route.gates.length).fill(false);
    this.cachesDone = new Array(route.caches.length).fill(false);
    this.gatesPassed = 0;
    this.cachesFound = 0;
    this.timer = 0;
    this.started = false;
    this.finished = false;
    this.stars = 0;
    this.style = 0;
    this.airTotal = 0;
    this.maxAir = 0;
    this.currentAir = 0;
    this.wasAirborne = false;
    this.topSpeed = 0;
    this.resets = 0;
    this.driftTime = 0;
    this.driftCooldown = 0;
    this.runTime = 0;
  }

  // Live objective checks shown in the HUD panel.
  objectives() {
    const t = this.timer;
    const cachesAll = this.cachesFound >= this.route.caches.length;
    return {
      finish: this.finished,
      silver: this.finished ? t <= this.route.silverTime : t <= this.route.silverTime && this.started,
      gold: (this.finished ? t <= this.route.goldTime : t <= this.route.goldTime) && cachesAll,
      caches: cachesAll,
      cachesFound: this.cachesFound,
      cachesTotal: this.route.caches.length,
      silverTime: this.route.silverTime,
      goldTime: this.route.goldTime,
      nextIsFinish: this.nextGate === this.route.gates.length - 1,
    };
  }

  // Target the HUD arrow should point at. In free roam: nearest uncollected cache.
  getTarget(physics) {
    if (this.finished) return null;
    if (this.mode === 'expedition') {
      const g = this.route.gates[this.nextGate];
      return g ? { kind: g.kind, x: g.x, y: g.h, z: g.z, index: this.nextGate, number: g.number } : null;
    }
    // freeroam: nearest remaining cache
    let best = null, bd = Infinity;
    for (let i = 0; i < this.route.caches.length; i++) {
      if (this.cachesDone[i]) continue;
      const c = this.route.caches[i];
      const d = physics ? (c.x - physics.pos.x) ** 2 + (c.z - physics.pos.z) ** 2 : i;
      if (d < bd) { bd = d; best = { kind: 'cache', x: c.x, y: c.h, z: c.z, index: i, number: c.number }; }
    }
    return best;
  }

  // Reset pose: last passed gate (or start) in expedition mode. In free roam
  // recover onto the nearest point of the trail, facing along the route.
  resetPose(physics = null) {
    const gates = this.route.gates;
    if (this.mode !== 'expedition') {
      if (this.mode === 'freeroam' && physics) {
        let best = 0, bd = Infinity;
        const samples = this.route.samples;
        for (let i = 0; i < samples.length; i++) {
          const d = (samples[i].x - physics.pos.x) ** 2 + (samples[i].z - physics.pos.z) ** 2;
          if (d < bd) { bd = d; best = i; }
        }
        const a = samples[best], b = samples[(best + 5) % samples.length];
        const dx = b.x - a.x, dz = b.z - a.z, l = Math.hypot(dx, dz) || 1;
        return { x: a.x, z: a.z, yaw: Math.atan2(-dx / l, -dz / l) };
      }
      const s = this.route.start;
      return { x: s.x, z: s.z, yaw: s.yaw };
    }
    if (this.nextGate === 0) {
      const s = this.route.start;
      return { x: s.x, z: s.z, yaw: s.yaw };
    }
    const prev = this.nextGate >= gates.length ? gates[gates.length - 2] : gates[this.nextGate - 1];
    const target = this.nextGate >= gates.length ? gates[gates.length - 1] : gates[this.nextGate];
    const dx = target.x - prev.x, dz = target.z - prev.z;
    const l = Math.hypot(dx, dz) || 1;
    return { x: prev.x, z: prev.z, yaw: Math.atan2(-dx / l, -dz / l) };
  }

  registerReset() { this.resets++; }

  // Wreck repairs cost time: add a penalty directly to the running clock.
  addTimePenalty(seconds) { this.timer += Math.max(0, seconds); this.penalties = (this.penalties || 0) + Math.max(0, seconds); }


  update(dt, physics) {
    if (this.finished) return;
    const tel = physics.telemetry;
    this.runTime += dt;
    this.topSpeed = Math.max(this.topSpeed, tel.kmh);

    // Clock starts when the driver first asks the car to move.
    if (!this.started) {
      if (tel.throttle > 0.12 || tel.brake > 0.12 || Math.abs(tel.forwardSpeed) > 1.0) {
        this.started = true;
        this.cb.onStart?.();
      }
    }
    if (this.started) this.timer += dt;

    // ── Air time & landings ──────────────────────────────────────────────
    if (tel.airborne) {
      this.currentAir += dt;
      this.wasAirborne = true;
      this.airTotal += dt;
      this.maxAir = Math.max(this.maxAir, this.currentAir);
    } else if (this.wasAirborne) {
      const air = this.currentAir;
      const crash = physics.vel.y < -9.5 ? 1 : 0;
      this.cb.onLand?.(air, physics.vel.y, tel.contacts);
      if (air > 0.42 && this.started) {
        const pts = Math.round(air * 140 + (this.started ? 0 : 0));
        this.style += pts;
        this.cb.onStyle?.(`${air.toFixed(1)}s AIR`, pts, 'air');
      }
      this.currentAir = 0;
      this.wasAirborne = false;
    }

    // ── Drift / slide style ──────────────────────────────────────────────
    if (!tel.airborne && tel.contacts >= 2 && tel.kmh > 24 && tel.slip > 0.34 && Math.abs(tel.steer) > 0.15) {
      this.driftTime += dt; this.driftCooldown = 0.35;
    } else if (this.driftCooldown > 0) {
      this.driftCooldown -= dt;
      if (this.driftCooldown <= 0) {
        if (this.driftTime > 0.55 && this.started) {
          const pts = Math.round(this.driftTime * 110);
          this.style += pts;
          this.cb.onStyle?.(`${this.driftTime.toFixed(1)}s DRIFT`, pts, 'drift');
        }
        this.driftTime = 0;
      }
    }

    // ── Caches ───────────────────────────────────────────────────────────
    for (let i = 0; i < this.route.caches.length; i++) {
      if (this.cachesDone[i]) continue;
      const c = this.route.caches[i];
      const dx = physics.pos.x - c.x, dz = physics.pos.z - c.z;
      if (dx * dx + dz * dz < 3.6 * 3.6) {
        this.cachesDone[i] = true;
        this.cachesFound++;
        this.cb.onCache?.(i, c, this.cachesFound === this.route.caches.length);
      }
    }

    // ── Gates ────────────────────────────────────────────────────────────
    if (this.mode === 'expedition' && this.nextGate < this.route.gates.length) {
      const gate = this.route.gates[this.nextGate];
      const dx = physics.pos.x - gate.x, dz = physics.pos.z - gate.z;
      const r = gate.kind === 'finish' ? 8.0 : 7.2;
      if (dx * dx + dz * dz < r * r) {
        this.gatesDone[this.nextGate] = true;
        this.gatesPassed++;
        if (gate.kind === 'finish') {
          this.complete(physics);
        } else {
          this.cb.onCheckpoint?.(this.nextGate, gate, this.nextGate + 1, this.route.gates.length - 1);
          this.nextGate++;
        }
      }
    }
  }

  complete(physics) {
    if (this.finished) return;
    this.finished = true;
    const t = this.timer;
    const allCaches = this.cachesFound >= this.route.caches.length;
    let stars = 1;
    if (t <= this.route.silverTime) stars = 2;
    if (t <= this.route.goldTime && allCaches) stars = 3;
    this.stars = stars;
    const integrity = physics ? Math.round(physics.health) : 100;
    const pstats = physics?.stats || { wrecks: 0, hits: 0, damageTaken: 0 };
    this.style += Math.max(0, Math.round((this.route.silverTime - t) * 12));
    // Keeping the rig in one piece pays style points.
    this.style += Math.round(Math.max(0, integrity) * 1.5);
    const result = {
      mode: this.mode, terrainId: this.def.id, terrainName: this.def.name,
      time: t, stars, silverTime: this.route.silverTime, goldTime: this.route.goldTime,
      caches: this.cachesFound, totalCaches: this.route.caches.length,
      allCaches, style: this.style, topSpeed: this.topSpeed,
      airTotal: this.airTotal, maxAir: this.maxAir, resets: this.resets,
      integrity, wrecks: pstats.wrecks, hits: pstats.hits, damageTaken: Math.round(pstats.damageTaken),
      penalty: this.penalties || 0,
      beatsSilver: t <= this.route.silverTime, beatsGold: t <= this.route.goldTime,
    };
    this.cb.onFinish?.(result);
  }
}
