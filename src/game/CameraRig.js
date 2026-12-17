import * as THREE from 'three';
import { clamp, clamp01, damp, lerp, smoothstep, TAU, wrapAngle } from '../core/util.js';

// Camera director: showcase orbit for the camp menu, plus chase / close /
// bonnet cameras for driving with terrain clearance, speed FOV and impact shake.
export class CameraRig {
  constructor(camera, settingsRef) {
    this.camera = camera;
    this.store = settingsRef; // SaveStore (reads live settings)
    this.mode = 'showcase';
    this.camPos = new THREE.Vector3(0, 20, 20);
    this.camTarget = new THREE.Vector3();
    this.smoothPos = new THREE.Vector3(0, 20, 20);
    this.smoothLook = new THREE.Vector3();
    this.fov = 46;
    this.shake = 0;
    this.time = 0;
    this.gameCamMode = 'chase';
    // Showcase orbit state
    this.orbit = { yaw: Math.PI + 0.62, pitch: 0.2, dist: 9.6, targetDist: 9.6, shift: -1.8, targetShift: -1.8, auto: true, dragging: false, idle: 0 };
    this._fwd = new THREE.Vector3();
    this._tmp = new THREE.Vector3();
    this._tmp2 = new THREE.Vector3();
    this._wantPos = new THREE.Vector3();
    this._wantLook = new THREE.Vector3();
    this._shakeSeed = 0;
  }

  setMode(mode) { this.mode = mode; }

  // Orbit yaw that frames the rig from the front-right without gate posts in the way.
  frontQuarterYaw(carYaw) {
    const fx = -Math.sin(carYaw), fz = -Math.cos(carYaw);
    const rx = Math.cos(carYaw), rz = -Math.sin(carYaw);
    const ox = fx * 0.72 + rx * 0.7, oz = fz * 0.72 + rz * 0.7;
    return Math.atan2(ox, oz);
  }

  orbitBy(dx, dy) {
    this.orbit.yaw -= dx * 0.006;
    this.orbit.pitch = clamp(this.orbit.pitch + dy * 0.004, 0.02, 0.85);
    this.orbit.idle = 0;
    this.orbit.auto = false;
  }

  orbitZoom(delta) {
    this.orbit.targetDist = clamp(this.orbit.targetDist + delta, 4.8, 12);
  }

  showcaseFor(vehicleSpec, { garage = false } = {}) {
    this.mode = 'showcase';
    const kind = vehicleSpec.visual.kind;
    const big = kind === 'truck6' ? 1.34 : kind === 'trophy' ? 1.08 : kind === 'pickup' ? 1.04 : kind === 'buggy' ? 0.98 : 0.94;
    const w = window.innerWidth;
    const menuDist = w > 1360 ? 10.3 : w > 1100 ? 11.2 : 11.9;
    this.orbit.targetDist = (garage ? 9.2 : menuDist) * big;
    this.orbit.targetShift = garage ? (w > 1120 ? 2.1 : 0) : (w > 900 ? (w > 1360 ? -1.85 : -1.45) : 0);
    this.orbit.pitch = garage ? 0.13 : 0.2;
    this.orbit.idle = 10; // resume gentle auto-orbit
  }

  addShake(v) { this.shake = Math.min(1.4, Math.max(this.shake, v)); }
  snapShowcase(carPos, field, centerY = 0.55) {
    const o = this.orbit;
    o.dist = o.targetDist;
    o.shift = o.targetShift;
    const cp = Math.cos(o.pitch), sp = Math.sin(o.pitch);
    const tx = carPos.x, ty = carPos.y + centerY, tz = carPos.z;
    const sy = Math.sin(o.yaw), cz = Math.cos(o.yaw);
    const px = tx + sy * o.dist * cp;
    const pz = tz + cz * o.dist * cp;
    let py = ty + 0.35 + sp * o.dist;
    py = Math.max(py, field.heightAt(px, pz) + 0.65);
    this.smoothPos.set(px, py, pz);
    // Slide the look target sideways so the rig sits clear of the menu panels.
    this.smoothLook.set(tx + cz * o.shift, ty, tz - sy * o.shift);
    this.fov = 42;
    this.shake = 0;
    this._applyCamera(field, 0.016, false);
  }


  snapGameplay(physics, field) {
    this.mode = 'game';
    this.gameCamMode = this.store.settings.cameraMode || 'chase';
    const cfg = this._gameCfg(this.gameCamMode);
    const m = physics.rotationMatrix();
    const fx = -m[2], fz = -m[8];
    const fl = Math.hypot(fx, fz) || 1;
    const ux = fx / fl, uz = fz / fl;
    this._wantPos.set(physics.pos.x - ux * cfg.dist, physics.pos.y + cfg.height, physics.pos.z - uz * cfg.dist);
    this._wantLook.set(physics.pos.x + ux * cfg.look, physics.pos.y + cfg.lookY, physics.pos.z + uz * cfg.look);
    this.smoothPos.copy(this._wantPos);
    this.smoothLook.copy(this._wantLook);
    this.fov = (this.store.settings.fov || 70) + 28; // will ease down to base immediately
    this.snapFov = true;
    this.shake = 0;
    this._applyCamera(field, 0.016, true);
  }

  _gameCfg(mode) {
    if (mode === 'close') return { dist: 4.9, height: 1.75, look: 2.6, lookY: 1.0, fovAdd: 6, damp: 7.5, lookDamp: 11 };
    if (mode === 'hood') return { dist: 0, height: 0, look: 0, lookY: 0, fovAdd: 8, damp: 30, lookDamp: 30 };
    return { dist: 6.5, height: 2.45, look: 3.9, lookY: 1.15, fovAdd: 7, damp: 4.6, lookDamp: 9.5 };
  }

  updateShowcase(dt, carPos, field, showcaseCenterY = 0.55) {
    this.time += dt;
    const o = this.orbit;
    o.idle += dt;
    if (o.auto && !o.dragging && o.idle > 1.2) o.yaw += dt * 0.11;
    o.dist = damp(o.dist, o.targetDist, 3.5, dt);
    o.shift = damp(o.shift, o.targetShift, 3.5, dt);
    const cp = Math.cos(o.pitch), sp = Math.sin(o.pitch);
    const tx = carPos.x, ty = carPos.y + showcaseCenterY, tz = carPos.z;
    const sy = Math.sin(o.yaw), cz = Math.cos(o.yaw);
    const px = tx + sy * o.dist * cp;
    const pz = tz + cz * o.dist * cp;
    let py = ty + 0.35 + sp * o.dist;
    const gh = field.heightAt(px, pz);
    py = Math.max(py, gh + 0.65);
    const k = 1 - Math.exp(-5.5 * dt);
    this.smoothPos.lerp(this._tmp.set(px, py, pz), k);
    this.smoothLook.lerp(this._tmp2.set(tx + cz * o.shift, ty, tz - sy * o.shift), 1 - Math.exp(-7 * dt));
    this.fov = damp(this.fov, 42, 3.0, dt);
    this._applyCamera(field, dt, false);
  }

  updateGame(dt, physics, field) {
    this.time += dt;
    const s = this.store.settings;
    if (this.mode !== 'game') { this.mode = 'game'; this.snapGameplay(physics, field); }
    this.gameCamMode = s.cameraMode || 'chase';
    const cfg = this._gameCfg(this.gameCamMode);
    const m = physics.rotationMatrix();
    const speed = Math.hypot(physics.vel.x, physics.vel.z);
    const vmax = physics.spec.engine.vmax;
    const speedRatio = clamp01(speed / vmax);
    let fovTarget = s.fov + speedRatio * cfg.fovAdd + (physics.telemetry.airborne ? 2 : 0);

    if (this.gameCamMode === 'hood') {
      // Bonnet camera: sits just ahead of the windscreen, rigid with the chassis.
      const mountY = physics.mountY || 0;
      const hc = physics.spec.visual.hoodCam || { x: 0, y: 1.0, z: -1.2, drop: 0.34 };
      this._hoodPos = this._hoodPos || new THREE.Vector3();
      this._hoodLook = this._hoodLook || new THREE.Vector3();
      const toWorld = (lx, ly, lz, out) => out.set(
        physics.pos.x + m[0] * lx + m[1] * ly + m[2] * lz,
        physics.pos.y + m[3] * lx + m[4] * ly + m[5] * lz,
        physics.pos.z + m[6] * lx + m[7] * ly + m[8] * lz
      );
      toWorld(hc.x, mountY + hc.y, hc.z, this._hoodPos);
      toWorld(hc.x, mountY + hc.y - hc.drop, hc.z - 16, this._hoodLook);
      this.smoothPos.copy(this._hoodPos);
      this.smoothLook.copy(this._hoodLook);
      this._wantPos.copy(this.smoothPos);
    } else {
      const fx = -m[2], fz = -m[8];
      const fl = Math.hypot(fx, fz) || 1;
      const ux = fx / fl, uz = fz / fl;
      const off = cfg.dist * (1.0 + speedRatio * 0.1);
      const height = cfg.height + speedRatio * 0.15;
      this._wantPos.set(physics.pos.x - ux * off, physics.pos.y + height, physics.pos.z - uz * off);
      this._wantLook.set(physics.pos.x + ux * cfg.look, physics.pos.y + cfg.lookY, physics.pos.z + uz * cfg.look);
      // Keep the camera above the terrain along the boom.
      const hAtBoom = field.heightAt(this._wantPos.x, this._wantPos.z);
      if (this._wantPos.y < hAtBoom + 0.9) this._wantPos.y = hAtBoom + 0.9;
      this.smoothPos.x = damp(this.smoothPos.x, this._wantPos.x, cfg.damp, dt);
      this.smoothPos.z = damp(this.smoothPos.z, this._wantPos.z, cfg.damp, dt);
      this.smoothPos.y = damp(this.smoothPos.y, this._wantPos.y, cfg.damp * 0.85, dt);
      this.smoothLook.x = damp(this.smoothLook.x, this._wantLook.x, cfg.lookDamp, dt);
      this.smoothLook.y = damp(this.smoothLook.y, this._wantLook.y, cfg.lookDamp, dt);
      this.smoothLook.z = damp(this.smoothLook.z, this._wantLook.z, cfg.lookDamp, dt);
    }

    if (this.snapFov) { this.fov = fovTarget; this.snapFov = false; }
    this.fov = damp(this.fov, fovTarget, 3.2, dt);
    this._applyCamera(field, dt, true);
  }

  _applyCamera(field, dt, gameplay) {
    const cam = this.camera;
    const s = this.store.settings;
    let px = this.smoothPos.x, py = this.smoothPos.y, pz = this.smoothPos.z;
    if (gameplay) {
      // Hard terrain clearance after smoothing.
      const gh = field.heightAt(px, pz);
      const minY = gh + 0.55;
      if (py < minY) py = minY;
    }
    // Decaying impact shake.
    this.shake = Math.max(0, this.shake - dt * (1.6 + this.shake * 1.5));
    const allowShake = gameplay && s.cameraShake && this.gameCamMode !== 'hood';
    let ox = 0, oy = 0, oz = 0, roll = 0;
    if (!gameplay || this.gameCamMode === 'hood') this.shake = Math.min(this.shake, 0.35);
    if (allowShake && this.shake > 0.002) {
      const t = this.time;
      const amp = this.shake * this.shake * 0.36;
      ox = Math.sin(t * 47.3) * amp + Math.sin(t * 83.1) * amp * 0.5;
      oy = Math.sin(t * 39.7 + 1.2) * amp * 0.8 + Math.sin(t * 71.3) * amp * 0.4;
      roll = Math.sin(t * 52.1) * amp * 0.035;
    } else if (allowShake && this.gameCamMode !== 'hood') {
      // Subtle high-speed rumble.
      const m = this._tmp;
      const rumble = 0.012;
      ox = Math.sin(this.time * 31.7) * rumble; oy = Math.sin(this.time * 27.3 + 0.4) * rumble * 0.6;
    }
    cam.position.set(px + ox, py + oy, pz + oz);
    cam.lookAt(this.smoothLook);
    if (roll) cam.rotateZ(roll);
    if (Math.abs(cam.fov - this.fov) > 0.01) {
      cam.fov = this.fov; cam.updateProjectionMatrix();
    }
  }
}
