import { clamp, clamp01, lerp } from './util.js';

// Fully procedural Web Audio soundscape: engine, gravel/tyre noise, wind,
// biome ambience, ambient music pad and UI/gameplay SFX. No audio files.

const MUSIC_CHORDS = [
  [73.42, 110.0, 146.83, 185.0, 329.63],   // D add9
  [61.74, 92.5, 123.47, 185.0, 293.66],    // Bm
  [98.0, 146.83, 196.0, 246.94, 392.0],    // G
  [55.0, 82.41, 110.0, 164.81, 277.18],    // A sus2
];

export class AudioEngine {
  constructor(store) {
    this.store = store;
    this.ctx = null;
    this.started = false;
    this.driving = false;
    this.muted = false;
    this.biome = 'alpine';
    this._ambTimer = 2.5;
    this._musicTimer = 0;
    this._chord = 0;
    this._rpm = 0.2;
    this._speed = 0;
    this._throttle = 0;
    this._slip = 0;
    this._air = false;
    this._gearShift = 0;
  }

  ensure() {
    if (this.ctx) return true;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return false;
      const ctx = new AC();
      this.ctx = ctx;
      this._buildGraph();
      this._buildEngine();
      this._buildAmbience();
      this._buildMusic();
      this.setBiome(this.biome);
      this.started = true;
      return true;
    } catch (e) {
      console.warn('Audio unavailable:', e);
      this.ctx = null;
      return false;
    }
  }

  resume() {
    if (!this.ensure()) return;
    if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
  }

  _noiseBuffer(seconds = 2, brown = false) {
    const ctx = this.ctx;
    const len = Math.floor(ctx.sampleRate * seconds);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      if (brown) { last = (last + 0.02 * w) / 1.02; d[i] = last * 3.5; }
      else d[i] = w;
    }
    return buf;
  }

  _loopNoise(buffer) {
    const src = this.ctx.createBufferSource();
    src.buffer = buffer; src.loop = true;
    return src;
  }

  _buildGraph() {
    const ctx = this.ctx;
    this.master = ctx.createGain(); this.master.gain.value = 0.8;
    this.master.connect(ctx.destination);
    const mkBus = () => { const g = ctx.createGain(); g.gain.value = 0.7; g.connect(this.master); return g; };
    this.engineBus = mkBus();
    this.ambienceBus = mkBus();
    this.musicBus = mkBus();
    this.uiBus = mkBus();
    this.sfxBus = mkBus();
    this.white = this._noiseBuffer(2.0, false);
    this.brown = this._noiseBuffer(3.0, true);
    this._applyVolumes();
  }

  _buildEngine() {
    const ctx = this.ctx;
    // Tone stack: 3 oscillators → mix → soft clipper → throttle-controlled lowpass.
    this.engOsc1 = ctx.createOscillator(); this.engOsc1.type = 'sawtooth';
    this.engOsc2 = ctx.createOscillator(); this.engOsc2.type = 'square';
    this.engOsc3 = ctx.createOscillator(); this.engOsc3.type = 'triangle';
    const g1 = ctx.createGain(); g1.gain.value = 0.5;
    const g2 = ctx.createGain(); g2.gain.value = 0.3;
    const g3 = ctx.createGain(); g3.gain.value = 0.55;
    this.engMix = ctx.createGain(); this.engMix.gain.value = 0.5;
    this.engOsc1.connect(g1).connect(this.engMix);
    this.engOsc2.connect(g2).connect(this.engMix);
    this.engOsc3.connect(g3).connect(this.engMix);
    const shaper = ctx.createWaveShaper();
    const curve = new Float32Array(1024);
    for (let i = 0; i < 1024; i++) { const x = (i / 1023) * 2 - 1; curve[i] = Math.tanh(x * 2.4) * 0.85; }
    shaper.curve = curve; shaper.oversample = '2x';
    this.engFilter = ctx.createBiquadFilter(); this.engFilter.type = 'lowpass'; this.engFilter.frequency.value = 520; this.engFilter.Q.value = 1.1;
    this.engGain = ctx.createGain(); this.engGain.gain.value = 0.0;
    this.engMix.connect(shaper).connect(this.engFilter).connect(this.engGain).connect(this.engineBus);

    // Tyre / gravel / wind noise layers.
    const tireSrc = this._loopNoise(this.white);
    this.tireFilter = ctx.createBiquadFilter(); this.tireFilter.type = 'bandpass'; this.tireFilter.frequency.value = 750; this.tireFilter.Q.value = 0.65;
    this.tireGain = ctx.createGain(); this.tireGain.gain.value = 0;
    tireSrc.connect(this.tireFilter).connect(this.tireGain).connect(this.engineBus);
    tireSrc.start();

    const windSrc = this._loopNoise(this.brown);
    this.windFilter = ctx.createBiquadFilter(); this.windFilter.type = 'lowpass'; this.windFilter.frequency.value = 420; this.windFilter.Q.value = 0.4;
    this.windGain = ctx.createGain(); this.windGain.gain.value = 0;
    windSrc.connect(this.windFilter).connect(this.windGain).connect(this.engineBus);
    windSrc.start();

    this.engOsc1.start(); this.engOsc2.start(); this.engOsc3.start();
    this.engOsc1.frequency.value = 55; this.engOsc2.frequency.value = 27.5; this.engOsc3.frequency.value = 110;
  }

  _buildAmbience() {
    const ctx = this.ctx;
    // Continuous beds (gains shaped per biome).
    this.ambWindSrc = this._loopNoise(this.brown);
    this.ambWindFilter = ctx.createBiquadFilter(); this.ambWindFilter.type = 'lowpass'; this.ambWindFilter.frequency.value = 520; this.ambWindFilter.Q.value = 0.3;
    this.ambWindGain = ctx.createGain(); this.ambWindGain.gain.value = 0.08;
    this.ambWindSrc.connect(this.ambWindFilter).connect(this.ambWindGain).connect(this.ambienceBus); this.ambWindSrc.start();

    this.ambRainSrc = this._loopNoise(this.white);
    this.ambRainFilter = ctx.createBiquadFilter(); this.ambRainFilter.type = 'highpass'; this.ambRainFilter.frequency.value = 1500;
    this.ambRainGain = ctx.createGain(); this.ambRainGain.gain.value = 0;
    this.ambRainSrc.connect(this.ambRainFilter).connect(this.ambRainGain).connect(this.ambienceBus); this.ambRainSrc.start();

    this.ambRumbleSrc = this._loopNoise(this.brown, true);
    this.ambRumbleFilter = ctx.createBiquadFilter(); this.ambRumbleFilter.type = 'lowpass'; this.ambRumbleFilter.frequency.value = 90;
    this.ambRumbleGain = ctx.createGain(); this.ambRumbleGain.gain.value = 0;
    this.ambRumbleSrc.connect(this.ambRumbleFilter).connect(this.ambRumbleGain).connect(this.ambienceBus); this.ambRumbleSrc.start();
  }

  _buildMusic() {
    const ctx = this.ctx;
    this.musicGain = ctx.createGain(); this.musicGain.gain.value = 0.2;
    this.musicFilter = ctx.createBiquadFilter(); this.musicFilter.type = 'lowpass'; this.musicFilter.frequency.value = 760; this.musicFilter.Q.value = 0.4;
    this.musicFilter.connect(this.musicGain).connect(this.musicBus);
    // Slow filter sweep LFO.
    const lfo = ctx.createOscillator(); lfo.frequency.value = 0.045;
    const lfoGain = ctx.createGain(); lfoGain.gain.value = 260;
    lfo.connect(lfoGain).connect(this.musicFilter.frequency); lfo.start();
    this.musicVoices = [];
    const types = ['sine', 'sine', 'triangle', 'triangle', 'sine'];
    const gains = [0.3, 0.22, 0.2, 0.1, 0.085];
    for (let i = 0; i < 5; i++) {
      const o = ctx.createOscillator(); o.type = types[i];
      o.frequency.value = MUSIC_CHORDS[0][i];
      o.detune.value = i % 2 === 0 ? -4 : 5;
      const g = ctx.createGain(); g.gain.value = gains[i];
      // Gentle per-voice swell.
      const vl = ctx.createOscillator(); vl.frequency.value = 0.035 + i * 0.011;
      const vg = ctx.createGain(); vg.gain.value = gains[i] * 0.45;
      vl.connect(vg).connect(g.gain); vl.start();
      o.connect(g).connect(this.musicFilter); o.start();
      this.musicVoices.push({ osc: o, gain: g, base: gains[i] });
    }
  }

  setBiome(soundscape) {
    this.biome = soundscape || 'alpine';
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const cfg = {
      alpine: { wind: 0.085, rain: 0.0, rumble: 0.0, cutoff: 560 },
      desert: { wind: 0.06, rain: 0.0, rumble: 0.0, cutoff: 430 },
      dunes: { wind: 0.13, rain: 0.0, rumble: 0.0, cutoff: 700 },
      swamp: { wind: 0.05, rain: 0.055, rumble: 0.0, cutoff: 380 },
      volcano: { wind: 0.045, rain: 0.0, rumble: 0.24, cutoff: 240 },
    }[this.biome] || { wind: 0.08, rain: 0, rumble: 0, cutoff: 500 };
    this.ambWindGain.gain.setTargetAtTime(cfg.wind, t, 0.8);
    this.ambWindFilter.frequency.setTargetAtTime(cfg.cutoff, t, 0.8);
    this.ambRainGain.gain.setTargetAtTime(cfg.rain, t, 0.8);
    this.ambRumbleGain.gain.setTargetAtTime(cfg.rumble, t, 0.8);
  }

  _applyVolumes() {
    const s = this.store.settings;
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const m = this.muted ? 0 : 1;
    this.master.gain.setTargetAtTime(s.masterVolume * m, t, 0.05);
    this.engineBus.gain.setTargetAtTime(s.engineVolume, t, 0.05);
    this.ambienceBus.gain.setTargetAtTime(s.ambienceVolume, t, 0.05);
    this.musicBus.gain.setTargetAtTime(s.musicVolume, t, 0.05);
    this.uiBus.gain.setTargetAtTime(s.uiVolume, t, 0.05);
    this.sfxBus.gain.setTargetAtTime(s.uiVolume, t, 0.05);
  }

  setMuted(m) { this.muted = !!m; this._applyVolumes(); }
  setDriving(on) { this.driving = !!on; }

  // Called every frame with the physics telemetry (or null when not driving).
  update(dt, tel) {
    if (!this.ctx) return;
    this._applyVolumes();
    const ctx = this.ctx, now = ctx.currentTime;
    let rpm = 0.18, throttle = 0, speed = 0, slip = 0, low = false, airborne = false;
    if (tel) {
      rpm = clamp(tel.rpm, 0.1, 1.1); throttle = tel.throttle; speed = tel.kmh / 3.6; slip = tel.slip; low = tel.lowRange; airborne = tel.airborne;
    }
    this._rpm += (rpm - this._rpm) * (1 - Math.exp(-8 * dt));
    this._throttle += ((this.driving ? throttle : 0) - this._throttle) * (1 - Math.exp(-7 * dt));
    this._speed += ((this.driving ? speed : 0) - this._speed) * (1 - Math.exp(-6 * dt));
    const r = this._rpm, th = this._throttle;
    // Engine tone: firing frequency jumps smoothly with simulated revs.
    const base = 34 + r * 155 + th * 12;
    this.engOsc1.frequency.setTargetAtTime(base, now, 0.035);
    this.engOsc2.frequency.setTargetAtTime(base * 0.5, now, 0.035);
    this.engOsc3.frequency.setTargetAtTime(base * 2.005, now, 0.035);
    this.engFilter.frequency.setTargetAtTime(300 + r * 1500 + th * 650, now, 0.05);
    const engVol = this.driving ? (0.11 + th * 0.2 + r * 0.1 + Math.min(0.1, speed / 420)) : 0;
    this.engGain.gain.setTargetAtTime(airborne ? engVol * (0.7 + th * 0.5) : engVol, now, 0.05);
    // Tyre noise rises with speed + slip; goes quiet in flight.
    const tire = this.driving ? clamp01(speed / 34) * (0.11 + slip * 0.5 + th * 0.06) * (airborne ? 0.15 : 1) : 0;
    this.tireGain.gain.setTargetAtTime(tire, now, 0.06);
    this.tireFilter.frequency.setTargetAtTime(420 + speed * 18 + slip * 500, now, 0.08);
    const wind = this.driving ? Math.pow(clamp01(speed / 48), 1.6) * 0.22 : 0;
    this.windGain.gain.setTargetAtTime(wind, now, 0.1);

    // Ambient one-shots + music chord movement.
    this._ambTimer -= dt;
    if (this._ambTimer <= 0) { this._ambTimer = this._scheduleAmbience(); }
    this._musicTimer += dt;
    if (this._musicTimer > 19) {
      this._musicTimer = 0; this._chord = (this._chord + 1) % MUSIC_CHORDS.length;
      const chord = MUSIC_CHORDS[this._chord];
      this.musicVoices.forEach((v, i) => v.osc.frequency.setTargetAtTime(chord[i], now, 2.4));
    }
    const musicTarget = this.driving ? 0.16 : 0.22;
    this.musicGain.gain.setTargetAtTime(musicTarget, now, 1.0);
  }

  _scheduleAmbience() {
    const b = this.biome;
    const rnd = Math.random();
    if (b === 'alpine' || b === 'desert') {
      if (rnd < 0.75) { const n = 1 + Math.floor(Math.random() * 3); for (let i = 0; i < n; i++) this._bird(i * 0.16); }
      return 2.2 + Math.random() * 4.5;
    }
    if (b === 'dunes') { if (rnd < 0.4) this._bird(0, 0.05, 2400); return 3.5 + Math.random() * 4; }
    if (b === 'swamp') {
      if (rnd < 0.7) this._frog(1 + Math.floor(Math.random() * 3));
      if (rnd > 0.55) this._drip();
      return 1.4 + Math.random() * 2.8;
    }
    if (b === 'volcano') {
      if (rnd < 0.55) this._rumbleBurst();
      else if (rnd < 0.85) this._crackle();
      return 1.6 + Math.random() * 3.2;
    }
    return 4;
  }

  _bird(delay = 0, vol = 0.08, baseFreq = 1900 + Math.random() * 1300) {
    const ctx = this.ctx, t = ctx.currentTime + delay;
    const notes = 2 + Math.floor(Math.random() * 3);
    for (let i = 0; i < notes; i++) {
      const o = ctx.createOscillator(); o.type = 'sine';
      const g = ctx.createGain();
      const t0 = t + i * (0.09 + Math.random() * 0.05);
      const f = baseFreq * (0.9 + Math.random() * 0.3);
      o.frequency.setValueAtTime(f, t0);
      o.frequency.exponentialRampToValueAtTime(f * (1.15 + Math.random() * 0.3), t0 + 0.06);
      o.frequency.exponentialRampToValueAtTime(f * 0.94, t0 + 0.13);
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(vol, t0 + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.15);
      o.connect(g).connect(this.ambienceBus); o.start(t0); o.stop(t0 + 0.17);
    }
  }

  _frog(count = 2) {
    const ctx = this.ctx, t = ctx.currentTime + 0.02;
    const base = 90 + Math.random() * 70;
    for (let i = 0; i < count; i++) {
      const o = ctx.createOscillator(); o.type = 'sawtooth';
      const g = ctx.createGain(); const f = ctx.createBiquadFilter();
      f.type = 'lowpass'; f.frequency.value = 420;
      const t0 = t + i * 0.22;
      o.frequency.setValueAtTime(base, t0); o.frequency.linearRampToValueAtTime(base * 1.28, t0 + 0.09); o.frequency.linearRampToValueAtTime(base * 0.92, t0 + 0.18);
      g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(0.05, t0 + 0.03); g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.2);
      o.connect(f).connect(g).connect(this.ambienceBus); o.start(t0); o.stop(t0 + 0.22);
    }
  }

  _drip() {
    const ctx = this.ctx, t = ctx.currentTime + 0.02;
    const o = ctx.createOscillator(); o.type = 'sine'; const g = ctx.createGain();
    o.frequency.setValueAtTime(900 + Math.random() * 500, t); o.frequency.exponentialRampToValueAtTime(380, t + 0.12);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.06, t + 0.008); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.16);
    o.connect(g).connect(this.ambienceBus); o.start(t); o.stop(t + 0.18);
  }

  _rumbleBurst() {
    const ctx = this.ctx, t = ctx.currentTime;
    const src = this._loopNoise(this.brown, true);
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 130; f.Q.value = 0.8;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.25, t + 0.5); g.gain.exponentialRampToValueAtTime(0.0001, t + 2.6);
    src.connect(f).connect(g).connect(this.ambienceBus); src.start(t); src.stop(t + 2.8);
  }

  _crackle() {
    const ctx = this.ctx, t = ctx.currentTime;
    const src = ctx.createBufferSource(); src.buffer = this.white;
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 1400; f.Q.value = 0.8;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.07, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.09);
    src.connect(f).connect(g).connect(this.ambienceBus); src.start(t, Math.random()); src.stop(t + 0.1);
  }

  // ── SFX ─────────────────────────────────────────────────────────────────────
  _tone({ freq = 440, endFreq = null, type = 'sine', dur = 0.15, gain = 0.15, delay = 0, bus = null, attack = 0.008 }) {
    if (!this.ctx) return;
    const ctx = this.ctx, t = ctx.currentTime + delay;
    const o = ctx.createOscillator(); o.type = type;
    const g = ctx.createGain();
    o.frequency.setValueAtTime(freq, t);
    if (endFreq) o.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(bus || this.uiBus);
    o.start(t); o.stop(t + dur + 0.03);
  }

  _noise({ dur = 0.2, gain = 0.2, type = 'lowpass', freq = 600, endFreq = null, q = 0.8, delay = 0, bus = null, brown = false }) {
    if (!this.ctx) return;
    const ctx = this.ctx, t = ctx.currentTime + delay;
    const src = ctx.createBufferSource(); src.buffer = brown ? this.brown : this.white;
    const f = ctx.createBiquadFilter(); f.type = type; f.frequency.setValueAtTime(freq, t); f.Q.value = q;
    if (endFreq) f.frequency.exponentialRampToValueAtTime(endFreq, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(gain, t + Math.min(0.02, dur * 0.25)); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(bus || this.sfxBus);
    src.start(t, Math.random() * 1.2); src.stop(t + dur + 0.05);
  }

  sfx(name, param = 0) {
    if (!this.ctx) return;
    const bus = this.uiBus;
    switch (name) {
      case 'hover': this._tone({ freq: 950, type: 'sine', dur: 0.035, gain: 0.025, bus }); break;
      case 'click': this._tone({ freq: 620, endFreq: 840, type: 'triangle', dur: 0.07, gain: 0.09, bus }); break;
      case 'back': this._tone({ freq: 520, endFreq: 360, type: 'triangle', dur: 0.09, gain: 0.08, bus }); break;
      case 'checkpoint': {
        [659.25, 880, 1318.5].forEach((f, i) => {
          this._tone({ freq: f, type: 'triangle', dur: 0.5, gain: 0.16, delay: i * 0.075, bus: this.sfxBus });
          this._tone({ freq: f * 2, type: 'sine', dur: 0.3, gain: 0.045, delay: i * 0.075, bus: this.sfxBus });
        });
        break;
      }
      case 'cache': {
        [880, 1174.66, 1479.98, 1975.5].forEach((f, i) => this._tone({ freq: f, type: 'sine', dur: 0.28, gain: 0.12, delay: i * 0.055, bus: this.sfxBus }));
        break;
      }
      case 'finish': {
        const chord = [523.25, 659.25, 783.99, 1046.5, 1318.5];
        chord.forEach((f, i) => {
          this._tone({ freq: f, type: 'triangle', dur: 1.5, gain: 0.15, delay: i * 0.095, bus: this.sfxBus });
          this._tone({ freq: f / 2, type: 'sine', dur: 1.8, gain: 0.08, delay: i * 0.095, bus: this.sfxBus });
        });
        break;
      }
      case 'star': {
        const f = 700 + param * 190;
        this._tone({ freq: f, endFreq: f * 1.25, type: 'triangle', dur: 0.32, gain: 0.14, bus: this.sfxBus });
        break;
      }
      case 'crash': this._crash(clamp01(param)); break;
      case 'land': {
        const k = clamp01(param);
        this._tone({ freq: 85, endFreq: 42, type: 'sine', dur: 0.24, gain: 0.22 * k + 0.06, bus: this.sfxBus });
        this._noise({ dur: 0.22, gain: 0.15 * k + 0.03, type: 'lowpass', freq: 480, brown: true, bus: this.sfxBus });
        break;
      }
      case 'splash': this._noise({ dur: 0.42, gain: 0.16 + 0.1 * param, type: 'bandpass', freq: 1100, endFreq: 500, q: 0.7, bus: this.sfxBus }); break;
      case 'reset': this._tone({ freq: 280, endFreq: 900, type: 'sine', dur: 0.26, gain: 0.09, bus: this.sfxBus }); this._noise({ dur: 0.28, gain: 0.06, type: 'bandpass', freq: 500, endFreq: 1800, bus: this.sfxBus }); break;
      case 'sizzle': this._noise({ dur: 0.6, gain: 0.2, type: 'highpass', freq: 2400, bus: this.sfxBus }); this._tone({ freq: 140, endFreq: 60, type: 'sawtooth', dur: 0.4, gain: 0.12, bus: this.sfxBus }); break;
      case 'horn': {
        if (!this.ctx) break;
        [392, 494].forEach((f) => { this._tone({ freq: f, type: 'square', dur: 0.42, gain: 0.075, bus: this.sfxBus, attack: 0.02 }); });
        break;
      }
      case 'toast': this._tone({ freq: 760, endFreq: 980, type: 'sine', dur: 0.12, gain: 0.07, bus }); break;
      case 'unlock': {
        [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => this._tone({ freq: f, type: 'triangle', dur: 0.45, gain: 0.12, delay: i * 0.08, bus: this.sfxBus }));
        break;
      }
      default: break;
    }
  }

  _crash(k = 0.5) {
    const g = 0.12 + 0.28 * k;
    this._tone({ freq: 110, endFreq: 45, type: 'sine', dur: 0.2, gain: g * 0.8, bus: this.sfxBus });
    this._noise({ dur: 0.16 + 0.14 * k, gain: g, type: 'lowpass', freq: 520 + 600 * k, brown: true, bus: this.sfxBus });
    this._noise({ dur: 0.1, gain: g * 0.5, type: 'bandpass', freq: 2200, q: 1.2, bus: this.sfxBus });
  }
}
