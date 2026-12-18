import { clamp, clamp01, lerp } from './util.js';

// Fully procedural Web Audio soundscape: engine, gravel/tyre noise, wind,
// biome ambience, ambient music pad and UI/gameplay SFX. No audio files.

const MUSIC_CHORDS = [
  [73.42, 110.0, 146.83, 185.0, 329.63],   // D add9
  [61.74, 92.5, 123.47, 185.0, 293.66],    // Bm
  [98.0, 146.83, 196.0, 246.94, 392.0],    // G
  [55.0, 82.41, 110.0, 164.81, 277.18],    // A sus2
];

// Per-rig engine voicing. `base + rpm * span + throttle * lift` is the firing
// frequency (Hz); the four oscillators are multiples of it. Each rig gets its
// own timbre, drive, filter, lumpiness (LFO tremolo), optional turbo/gear
// whine, rumble bed and overrun pop chance so you can hear what is coming.
//   trailscout – smooth, well-mannered petrol inline-six
//   raptor     – shrill, raspy high-revving buggy with intake whine & pops
//   bogtitan   – slow, chugging turbo-diesel six with deep sub & rumble
//   kraken     – loping, thumping crawler motor with gear whine
//   apex       – deep, burbling V8 with heavy overrun crackle
export const ENGINE_PROFILES = {
  trailscout: {
    base: 34, span: 154, lift: 10, pitchTau: 0.04,
    osc: [
      { type: 'sawtooth', mul: 1, gain: 0.46 },
      { type: 'square', mul: 0.5, gain: 0.16 },
      { type: 'triangle', mul: 2, gain: 0.42 },
      { type: 'sine', mul: 0.5, gain: 0.34 },
    ],
    drive: 2.0, mix: 0.5,
    filt: { base: 340, span: 1500, lift: 620, q: 1.0 },
    vol: 1.0, tire: 1.0,
    lope: { mul: 0.5, depth: 0.05, max: 34 },
    whine: null,
    rumble: { gain: 0.0, cutoff: 80 },
    pop: 0.0,
  },
  raptor: {
    base: 46, span: 232, lift: 16, pitchTau: 0.024,
    osc: [
      { type: 'sawtooth', mul: 1, gain: 0.4 },
      { type: 'square', mul: 0.5, gain: 0.16 },
      { type: 'sawtooth', mul: 2.01, gain: 0.22 },
      { type: 'triangle', mul: 3.0, gain: 0.15 },
    ],
    drive: 3.2, mix: 0.42,
    filt: { base: 560, span: 2700, lift: 950, q: 1.5 },
    vol: 0.84, tire: 1.12,
    lope: { mul: 0.5, depth: 0.04, max: 46 },
    whine: { type: 'sine', base: 880, span: 2700, gain: 0.017, thGain: 0.028 },
    rumble: { gain: 0.0, cutoff: 80 },
    pop: 0.55,
  },
  bogtitan: {
    base: 19, span: 86, lift: 6, pitchTau: 0.085,
    osc: [
      { type: 'sawtooth', mul: 1, gain: 0.4 },
      { type: 'square', mul: 0.5, gain: 0.24 },
      { type: 'triangle', mul: 2, gain: 0.16 },
      { type: 'sine', mul: 0.5, gain: 0.66 },
    ],
    drive: 2.8, mix: 0.5,
    filt: { base: 170, span: 720, lift: 330, q: 1.2 },
    vol: 1.16, tire: 0.92,
    lope: { mul: 0.25, depth: 0.34, max: 24 },
    whine: { type: 'sine', base: 560, span: 1750, gain: 0.011, thGain: 0.02 },
    rumble: { gain: 0.13, cutoff: 85 },
    pop: 0.0,
  },
  kraken: {
    base: 24, span: 118, lift: 8, pitchTau: 0.07,
    osc: [
      { type: 'sawtooth', mul: 1, gain: 0.34 },
      { type: 'square', mul: 0.5, gain: 0.34 },
      { type: 'triangle', mul: 1.5, gain: 0.22 },
      { type: 'sine', mul: 0.5, gain: 0.42 },
    ],
    drive: 2.6, mix: 0.5,
    filt: { base: 200, span: 880, lift: 380, q: 1.5 },
    vol: 1.04, tire: 1.05,
    lope: { mul: 0.5, depth: 0.42, max: 22 },
    whine: { type: 'triangle', base: 520, span: 1450, gain: 0.016, thGain: 0.02 },
    rumble: { gain: 0.07, cutoff: 70 },
    pop: 0.12,
  },
  apex: {
    base: 30, span: 170, lift: 14, pitchTau: 0.045,
    osc: [
      { type: 'sawtooth', mul: 1, gain: 0.46 },
      { type: 'square', mul: 0.5, gain: 0.34 },
      { type: 'sawtooth', mul: 0.5, gain: 0.18 },
      { type: 'triangle', mul: 2, gain: 0.18 },
    ],
    drive: 3.0, mix: 0.44,
    filt: { base: 260, span: 1650, lift: 700, q: 1.25 },
    vol: 1.1, tire: 1.0,
    lope: { mul: 0.25, depth: 0.15, max: 32 },
    whine: null,
    rumble: { gain: 0.05, cutoff: 80 },
    pop: 0.6,
  },
};

const DRIVE_CURVES = {};
function driveCurve(drive) {
  const key = drive.toFixed(2);
  if (DRIVE_CURVES[key]) return DRIVE_CURVES[key];
  const curve = new Float32Array(1024);
  for (let i = 0; i < 1024; i++) { const x = (i / 1023) * 2 - 1; curve[i] = Math.tanh(x * drive) * 0.85; }
  return (DRIVE_CURVES[key] = curve);
}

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
    this.vehicle = 'trailscout';
    this.profile = ENGINE_PROFILES.trailscout;
    this._prevTh = 0;
    this._popCooldown = 0;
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
      this._applyVehicleProfile();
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
    // Tone stack: 4 voice oscillators + rumble → mix → soft clipper → lowpass
    // → tremolo (lumpiness LFO) → volume. Optional whine joins after the filter.
    this.engOscs = []; this.engOscGains = [];
    this.engMix = ctx.createGain(); this.engMix.gain.value = 0.5;
    for (let i = 0; i < 4; i++) {
      const o = ctx.createOscillator(); o.type = 'sawtooth';
      const g = ctx.createGain(); g.gain.value = i === 0 ? 0.5 : 0.25;
      o.connect(g).connect(this.engMix);
      this.engOscs.push(o); this.engOscGains.push(g);
    }
    this.engShaper = ctx.createWaveShaper();
    this.engShaper.curve = driveCurve(2.0); this.engShaper.oversample = '2x';
    this.engFilter = ctx.createBiquadFilter(); this.engFilter.type = 'lowpass'; this.engFilter.frequency.value = 520; this.engFilter.Q.value = 1.1;
    this.engTrem = ctx.createGain(); this.engTrem.gain.value = 1;
    this.engGain = ctx.createGain(); this.engGain.gain.value = 0.0;
    this.engMix.connect(this.engShaper).connect(this.engFilter).connect(this.engTrem).connect(this.engGain).connect(this.engineBus);

    // Lumpiness LFO (diesel chug / crawler lope / V8 burble).
    this.engLfo = ctx.createOscillator(); this.engLfo.type = 'sine'; this.engLfo.frequency.value = 8;
    this.engLfoGain = ctx.createGain(); this.engLfoGain.gain.value = 0;
    this.engLfo.connect(this.engLfoGain).connect(this.engTrem.gain);
    this.engLfo.start();

    // Low rumble bed (diesel and big-bore engines).
    const rumbleSrc = this._loopNoise(this.brown);
    this.engRumbleFilter = ctx.createBiquadFilter(); this.engRumbleFilter.type = 'lowpass'; this.engRumbleFilter.frequency.value = 85; this.engRumbleFilter.Q.value = 0.5;
    this.engRumbleGain = ctx.createGain(); this.engRumbleGain.gain.value = 0;
    rumbleSrc.connect(this.engRumbleFilter).connect(this.engRumbleGain).connect(this.engTrem);
    rumbleSrc.start();

    // Turbo / gear whine (post-filter so it stays bright).
    this.engWhine = ctx.createOscillator(); this.engWhine.type = 'sine'; this.engWhine.frequency.value = 900;
    this.engWhineGain = ctx.createGain(); this.engWhineGain.gain.value = 0;
    this.engWhine.connect(this.engWhineGain).connect(this.engineBus);
    this.engWhine.start();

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

    for (const o of this.engOscs) o.start();
    this.engOscs.forEach((o, i) => { o.frequency.value = 55 / (i === 1 ? 2 : 1); });
  }

  // Select the engine voicing for a rig id ('trailscout', 'raptor', …).
  setVehicle(id) {
    this.vehicle = id;
    this.profile = ENGINE_PROFILES[id] || ENGINE_PROFILES.trailscout;
    this._applyVehicleProfile();
  }

  _applyVehicleProfile() {
    if (!this.ctx || !this.profile) return;
    const p = this.profile, now = this.ctx.currentTime;
    for (let i = 0; i < 4; i++) {
      this.engOscs[i].type = p.osc[i].type;
      this.engOscGains[i].gain.setTargetAtTime(p.osc[i].gain, now, 0.02);
    }
    this.engMix.gain.setTargetAtTime(p.mix, now, 0.02);
    this.engShaper.curve = driveCurve(p.drive);
    this.engFilter.Q.setTargetAtTime(p.filt.q, now, 0.05);
    this.engFilter.frequency.setTargetAtTime(p.filt.base + 120, now, 0.15);
    this.engRumbleFilter.frequency.setTargetAtTime(p.rumble.cutoff, now, 0.1);
    this.engRumbleGain.gain.setTargetAtTime(0, now, 0.08);
    this.engWhine.type = p.whine ? p.whine.type : 'sine';
    this.engWhineGain.gain.setTargetAtTime(0, now, 0.08);
    // Tremolo rest level: gain swings between (1 - 2d) and 1.
    this.engTrem.gain.setTargetAtTime(1 - p.lope.depth, now, 0.05);
    this.engLfoGain.gain.setTargetAtTime(p.lope.depth, now, 0.05);
    this.engLfo.frequency.setTargetAtTime(Math.max(2, (p.base + p.span * 0.2) * p.lope.mul), now, 0.05);
    this._prevTh = 0;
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
      summit: { wind: 0.14, rain: 0.0, rumble: 0.03, cutoff: 680 },
      slough: { wind: 0.045, rain: 0.045, rumble: 0.04, cutoff: 340 },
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
    const p = this.profile || ENGINE_PROFILES.trailscout;
    // Engine tone: firing frequency jumps smoothly with simulated revs; the
    // voicing (oscillators, drive, filter, LFO, whine, rumble) comes from the rig profile.
    const base = p.base + r * p.span + th * p.lift;
    const tau = p.pitchTau ?? 0.035;
    for (let i = 0; i < 4; i++) this.engOscs[i].frequency.setTargetAtTime(base * p.osc[i].mul, now, tau);
    this.engFilter.frequency.setTargetAtTime(p.filt.base + r * p.filt.span + th * p.filt.lift, now, 0.05);
    this.engLfo.frequency.setTargetAtTime(Math.max(2, Math.min(p.lope.max, base * p.lope.mul)), now, 0.05);
    const engVol = this.driving ? (0.11 + th * 0.2 + r * 0.1 + Math.min(0.1, speed / 420)) * p.vol : 0;
    this.engGain.gain.setTargetAtTime(airborne ? engVol * (0.7 + th * 0.5) : engVol, now, 0.05);
    const rumble = this.driving && p.rumble.gain > 0 ? p.rumble.gain * (0.35 + th * 0.65) * (0.55 + r * 0.45) : 0;
    this.engRumbleGain.gain.setTargetAtTime(airborne ? rumble * 0.6 : rumble, now, 0.07);
    const whine = this.driving && p.whine ? (p.whine.gain + th * p.whine.thGain) * (0.35 + r * 0.65) : 0;
    if (p.whine) this.engWhine.frequency.setTargetAtTime(p.whine.base + r * p.whine.span + th * 140, now, 0.06);
    this.engWhineGain.gain.setTargetAtTime(whine, now, 0.08);
    // Overrun pops / crackle on throttle lift at high revs (buggy & V8).
    this._popCooldown -= dt;
    if (this.driving && p.pop > 0 && this._popCooldown <= 0 && !airborne) {
      const liftPop = this._prevTh > 0.45 && th < 0.25 && r > 0.45;
      const burble = r > 0.68 && th < 0.16;
      if ((liftPop && Math.random() < p.pop) || (burble && Math.random() < p.pop * dt * 5.5)) {
        this._exhaustPop(r);
        this._popCooldown = 0.09 + Math.random() * 0.16;
      }
    }
    this._prevTh = th;
    // Tyre noise rises with speed + slip; goes quiet in flight.
    const tire = this.driving ? clamp01(speed / 34) * (0.11 + slip * 0.5 + th * 0.06) * (airborne ? 0.15 : 1) * (p.tire ?? 1) : 0;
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

  // Short exhaust "pop" / crackle on overrun, routed through the engine bus.
  _exhaustPop(rpm = 0.6) {
    const ctx = this.ctx, t = ctx.currentTime;
    const src = ctx.createBufferSource(); src.buffer = this.brown;
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 190 + rpm * 260 + Math.random() * 120; f.Q.value = 1.1;
    const g = ctx.createGain();
    const dur = 0.055 + Math.random() * 0.05;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.32 + rpm * 0.22, t + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(this.engineBus);
    src.start(t, Math.random() * 1.5); src.stop(t + dur + 0.03);
    // Low thump under the crackle.
    const o = ctx.createOscillator(); o.type = 'sine';
    const og = ctx.createGain();
    o.frequency.setValueAtTime(120 + rpm * 60, t); o.frequency.exponentialRampToValueAtTime(52, t + 0.07);
    og.gain.setValueAtTime(0.0001, t); og.gain.exponentialRampToValueAtTime(0.16, t + 0.008); og.gain.exponentialRampToValueAtTime(0.0001, t + 0.09);
    o.connect(og).connect(this.engineBus); o.start(t); o.stop(t + 0.11);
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
    if (b === 'summit') {
      // Thin mountain air: sparse distant bird calls, mostly wind.
      if (rnd < 0.35) this._bird(0.1, 0.045, 2500 + Math.random() * 900);
      return 3.2 + Math.random() * 5.0;
    }
    if (b === 'slough') {
      // Mud pit: frogs, drips and thick glooping bubbles.
      if (rnd < 0.55) this._frog(1 + Math.floor(Math.random() * 2));
      if (rnd > 0.45 && rnd < 0.8) this._drip();
      if (rnd > 0.72) this._bubble();
      return 1.3 + Math.random() * 2.6;
    }
    return 4;
  }

  _bubble() {
    const ctx = this.ctx, t = ctx.currentTime + 0.02;
    const count = 1 + Math.floor(Math.random() * 2);
    for (let i = 0; i < count; i++) {
      const o = ctx.createOscillator(); o.type = 'sine'; const g = ctx.createGain();
      const f = 150 + Math.random() * 130;
      const t0 = t + i * 0.16;
      o.frequency.setValueAtTime(f, t0); o.frequency.exponentialRampToValueAtTime(f * 2.1, t0 + 0.11);
      g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(0.075, t0 + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.16);
      o.connect(g).connect(this.ambienceBus); o.start(t0); o.stop(t0 + 0.18);
    }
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
