import { clamp, damp, moveToward } from './util.js';

// Unified keyboard + gamepad + touch input, with analogue smoothing for steering.
export class Input {
  constructor(store) {
    this.store = store;
    this.enabled = false;
    this.keys = new Set();
    this.steer = 0;
    this.touch = { left: false, right: false, throttle: false, brake: false, handbrake: false, lowRange: false };
    this.onAction = null;
    this.controls = { throttle: 0, brake: 0, steer: 0, handbrake: 0, lowRange: false };
    this._prevPad = [];
    this._padActive = false;
    this._bind();
  }

  _bind() {
    window.addEventListener('keydown', (e) => {
      const tag = e.target && e.target.tagName;
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
      if (e.repeat) {
        if (this.enabled && ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
        return;
      }
      this.keys.add(e.code);
      if (this.enabled) {
        if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
        if (e.code === 'KeyR') this.onAction?.('reset');
        else if (e.code === 'KeyC') this.onAction?.('camera');
        else if (e.code === 'KeyH') this.onAction?.('horn');
        else if (e.code === 'Escape' || e.code === 'KeyP') { e.preventDefault(); this.onAction?.('pause'); }
      }
    });
    window.addEventListener('keyup', (e) => { this.keys.delete(e.code); });
    window.addEventListener('blur', () => { this.keys.clear(); this._clearTouch(); });
    document.addEventListener('visibilitychange', () => { if (document.hidden) { this.keys.clear(); this._clearTouch(); } });
  }

  _clearTouch() {
    for (const k of Object.keys(this.touch)) this.touch[k] = false;
  }

  setTouch(name, value) {
    if (name in this.touch) this.touch[name] = !!value;
  }

  reset() {
    this.keys.clear();
    this._clearTouch();
    this.steer = 0;
    this.controls = { throttle: 0, brake: 0, steer: 0, handbrake: 0, lowRange: false };
  }

  _readPad() {
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    for (const pad of pads) {
      if (!pad || !pad.connected) continue;
      const b = pad.buttons;
      const btn = (i) => (b[i] ? b[i].value || (b[i].pressed ? 1 : 0) : 0);
      const ax = pad.axes[0] || 0;
      const axY = pad.axes[1] || 0;
      const steer = Math.abs(ax) > 0.12 ? Math.sign(ax) * Math.pow((Math.abs(ax) - 0.12) / 0.88, 1.5) : 0;
      const throttle = clamp(Math.max(btn(7), axY < -0.2 ? -axY : 0), 0, 1);
      const brake = clamp(Math.max(btn(6), axY > 0.2 ? axY : 0), 0, 1);
      const handbrake = btn(0) > 0.3 ? 1 : 0; // A / cross
      const lowRange = btn(4) > 0.3 || btn(3) > 0.3 ? true : false; // LB / Y
      const active = Math.abs(steer) > 0.01 || throttle > 0.02 || brake > 0.02 || this._padWasActive;
      if (active) this._padWasActive = throttle > 0.02 || brake > 0.02 || Math.abs(steer) > 0.01 || btn(0) > 0.3 || btn(4) > 0.3;
      // Edge-triggered buttons
      const edges = { 2: 'reset', 1: 'pause', 9: 'pause', 5: 'camera', 8: 'camera' };
      for (const [idx, act] of Object.entries(edges)) {
        const down = b[idx] && b[idx].pressed;
        if (down && !this._prevPad[idx] && this.enabled) this.onAction?.(act);
        this._prevPad[idx] = down;
      }
      return { steer, throttle, brake, handbrake, lowRange, active };
    }
    return null;
  }

  update(dt) {
    const k = this.keys;
    const sens = this.store?.settings?.steeringSensitivity ?? 1;
    let steerTarget = 0;
    if (this.enabled) {
      if (k.has('KeyA') || k.has('ArrowLeft') || this.touch.left) steerTarget -= 1;
      if (k.has('KeyD') || k.has('ArrowRight') || this.touch.right) steerTarget += 1;
    }
    let throttle = (this.enabled && (k.has('KeyW') || k.has('ArrowUp') || this.touch.throttle)) ? 1 : 0;
    let brake = (this.enabled && (k.has('KeyS') || k.has('ArrowDown') || this.touch.brake)) ? 1 : 0;
    let handbrake = (this.enabled && (k.has('Space') || this.touch.handbrake)) ? 1 : 0;
    let lowRange = !!(this.enabled && (k.has('ShiftLeft') || k.has('ShiftRight') || this.touch.lowRange));

    const pad = this.enabled ? this._readPad() : null;
    if (pad && pad.active) {
      if (Math.abs(pad.steer) > Math.abs(steerTarget)) steerTarget = pad.steer;
      if (pad.throttle > throttle) throttle = pad.throttle;
      if (pad.brake > brake) brake = pad.brake;
      if (pad.handbrake > handbrake) handbrake = pad.handbrake;
      if (pad.lowRange) lowRange = true;
    }
    steerTarget = clamp(steerTarget * sens, -1, 1);
    // Smooth digital steering; pad steering responds faster (it's already analogue).
    const rate = this.enabled ? (Math.abs(steerTarget) > 0.01 ? 5.2 : 8.0) : 8.0;
    this.steer = moveToward(this.steer, steerTarget, rate * dt);
    const sp = Math.abs(steerTarget);
    if (sp > 0.01 && Math.abs(this.steer) < sp) this.steer = clamp(this.steer, -sp, sp);

    const c = this.controls;
    c.throttle = throttle; c.brake = brake; c.steer = this.steer; c.handbrake = handbrake; c.lowRange = lowRange;
    return c;
  }
}
