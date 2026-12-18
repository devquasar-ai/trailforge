import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { SMAAPass } from 'three/addons/postprocessing/SMAAPass.js';
import { BokehPass } from 'three/addons/postprocessing/BokehPass.js';

import { SaveStore } from '../core/SaveStore.js';
import { Input } from '../core/Input.js';
import { AudioEngine } from '../core/AudioEngine.js';
import { clamp, clamp01, lerp, damp } from '../core/util.js';
import { TERRAINS, TERRAIN_BY_ID, seedFor } from './terrains.js';
import { World } from '../world/World.js';
import { Session } from './Session.js';
import { CameraRig } from './CameraRig.js';
import { VEHICLES, VEHICLE_BY_ID, LIVERIES } from '../vehicles/vehicleData.js';
import { VehiclePhysics } from '../vehicles/VehiclePhysics.js';
import { buildVehicleModel, syncVehicleModel } from '../vehicles/VehicleModel.js';

const FIXED_DT = 1 / 120;
const VARIANT_COUNT = 4;

const GradeShader = {
  uniforms: {
    tDiffuse: { value: null },
    uTime: { value: 0 },
    uVignette: { value: 0.42 },
    uGrain: { value: 0.028 },
    uSaturation: { value: 1.06 },
    uContrast: { value: 1.035 },
    uTint: { value: new THREE.Vector3(1, 1, 1) },
    uLift: { value: new THREE.Vector3(0, 0, 0) },
  },
  vertexShader: /* glsl */`
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
  `,
  fragmentShader: /* glsl */`
    precision highp float;
    uniform sampler2D tDiffuse;
    uniform float uTime, uVignette, uGrain, uSaturation, uContrast;
    uniform vec3 uTint, uLift;
    varying vec2 vUv;
    float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
    void main() {
      vec4 c = texture2D(tDiffuse, vUv);
      float l = dot(c.rgb, vec3(0.299, 0.587, 0.114));
      c.rgb = mix(vec3(l), c.rgb, uSaturation);
      c.rgb = (c.rgb - 0.5) * uContrast + 0.5;
      c.rgb *= uTint;
      // Subtle warm highlights / cool shadows, plus the per-biome lift.
      c.rgb += vec3(0.012, 0.006, -0.006) * smoothstep(0.35, 1.0, l);
      c.rgb += vec3(-0.006, 0.0, 0.01) * (1.0 - smoothstep(0.0, 0.45, l));
      c.rgb += uLift;
      float d = distance(vUv, vec2(0.5));
      float vig = 1.0 - smoothstep(0.35, 0.92, d) * uVignette;
      c.rgb *= vig;
      float n = hash(vUv * vec2(1920.0, 1080.0) + fract(uTime) * 37.0) - 0.5;
      c.rgb += n * uGrain;
      gl_FragColor = vec4(c.rgb, 1.0);
    }
  `,
};

export class Game {
  constructor(store = new SaveStore()) {
    this.store = store;
    this.ui = null;
    this.canvas = document.getElementById('gl');
    this.state = 'boot';
    this.mode = 'expedition';
    this.session = null;
    this.world = null;
    this.physics = null;
    this.model = null;
    this.headlights = [];
    this.ready = false;
    this.acc = 0;
    this.flipTimer = 0;
    this.wreckTimer = 0;
    this._damageSmoke = 0;
    this.elapsed = 0;
    this.fpsAvg = 60;
    this.dustAcc = 0;
    this.smokeAcc = 0;
    this.smokeTimer = 0;
    this._needsWorldRebuild = false;
    this._rebuildPending = false;
    this._rebuildTimer = null;
    this._tmp = new THREE.Vector3();
    this._tmp2 = new THREE.Vector3();
    this._settingsSnap = { ...store.settings };

    this._initRenderer();
    this._initScene();
    this._initPost();
    this.input = new Input(store);
    this.input.onAction = (a) => this._onAction(a);
    this.audio = new AudioEngine(store);
    this.rig = new CameraRig(this.camera, store);

    // Web Audio needs a user gesture: unlock ambience/music on the first click or key press.
    const unlockAudio = () => { this.audio.resume(); };
    window.addEventListener('pointerdown', unlockAudio, { once: true, capture: true });
    window.addEventListener('keydown', unlockAudio, { once: true, capture: true });
    window.addEventListener('resize', () => this._resize());
    window.addEventListener('keydown', (e) => this._globalKeys(e));
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && this.state === 'playing') this.togglePause();
    });
    if (this.canvas) {
      this.canvas.addEventListener('webglcontextlost', (e) => {
        e.preventDefault();
        this.ui?.showFatal('Graphics context lost. Please reload the page.');
      });
    }
  }

  attachUI(ui) { this.ui = ui; }

  // ── Initialisation ─────────────────────────────────────────────────────────
  _initRenderer() {
    if (!this.canvas) throw new Error('Canvas #gl not found');
    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true, powerPreference: 'high-performance', stencil: false, alpha: false });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.maxAnisotropy = this.renderer.capabilities.getMaxAnisotropy();
    this.w = window.innerWidth; this.h = window.innerHeight; this.pixelRatio = 1;
  }

  _initScene() {
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(46, this.w / this.h, 0.12, 1600);
    this.camera.position.set(0, 10, 20);
    this.scene.add(this.camera);
    this._initContactShadow();
  }

  // Soft procedural ambient-occlusion blob that sits under the rig. It grounds
  // the vehicle in overcast light (and in showcase shots) where the sun shadow is faint.
  _initContactShadow() {
    const S = 64;
    const data = new Uint8Array(S * S * 4);
    for (let y = 0; y < S; y++) {
      for (let x = 0; x < S; x++) {
        const dx = ((x + 0.5) / S) * 2 - 1, dy = ((y + 0.5) / S) * 2 - 1;
        const d = Math.sqrt(dx * dx + dy * dy * 1.1);
        const a = Math.pow(clamp01(1 - d), 1.55);
        const i = (y * S + x) * 4;
        data[i] = 0; data[i + 1] = 0; data[i + 2] = 0; data[i + 3] = Math.round(a * 255);
      }
    }
    const tex = new THREE.DataTexture(data, S, S, THREE.RGBAFormat);
    tex.minFilter = THREE.LinearFilter; tex.magFilter = THREE.LinearFilter;
    tex.needsUpdate = true;
    const geo = new THREE.PlaneGeometry(1, 1);
    geo.rotateX(-Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({
      map: tex, transparent: true, opacity: 0.5, depthWrite: false, fog: false,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    });
    this._contactShadow = new THREE.Mesh(geo, mat);
    this._contactShadow.name = 'contact-shadow';
    this._contactShadow.frustumCulled = false;
    this._contactShadow.renderOrder = 1;
    this._contactShadow.visible = false;
    this.scene.add(this._contactShadow);
    this._cs = { sample: {}, n: new THREE.Vector3(), qn: new THREE.Quaternion(), qy: new THREE.Quaternion(), up: new THREE.Vector3(0, 1, 0) };
  }

  _updateContactShadow() {
    const cs = this._contactShadow, ph = this.physics, world = this.world;
    if (!cs || !ph || !world) return;
    const spec = ph.spec, field = world.field, fluid = world.def.fluid;
    const c = this._cs;
    field.sample(ph.pos.x, ph.pos.z, 0.8, c.sample);
    const g = c.sample;
    const inBasin = fluid && g.h < fluid.level - 0.04;
    const yBase = inBasin ? fluid.level : g.h;
    const rest = (spec.mountY ?? 0.3) + 0.42;
    const air = Math.max(0, ph.pos.y - yBase - rest);
    const airK = clamp01(1 - air / 3.2);
    if (inBasin) c.n.set(0, 1, 0); else c.n.set(g.nx, g.ny, g.nz);
    const yaw = Math.atan2(2 * (ph.quat.w * ph.quat.y + ph.quat.x * ph.quat.z), 1 - 2 * (ph.quat.y * ph.quat.y + ph.quat.x * ph.quat.x));
    c.qn.setFromUnitVectors(c.up, c.n);
    c.qy.setFromAxisAngle(c.up, yaw);
    cs.quaternion.copy(c.qn).multiply(c.qy);
    cs.position.set(ph.pos.x + c.n.x * 0.06, yBase + 0.06 * (inBasin ? 1 : c.n.y), ph.pos.z + c.n.z * 0.06);
    const w = (spec.inertia?.width ?? 2) * 1.34, l = (spec.inertia?.length ?? 3.6) * 1.2 + 0.2;
    const grow = 1 + air * 0.07;
    cs.scale.set(w * grow, 1, l * grow);
    cs.material.opacity = 0.52 * airK * (this.world.def.sky.headlights > 0.9 ? 0.72 : 1);
    cs.visible = airK > 0.02;
  }

  _initPost() {
    const w = Math.max(2, window.innerWidth), h = Math.max(2, window.innerHeight);
    this.composer = new EffectComposer(this.renderer);
    this.renderPass = new RenderPass(this.scene, this.camera);
    this.bloomPass = new UnrealBloomPass(new THREE.Vector2(w, h), 0.2, 0.5, 0.92);
    this.outputPass = new OutputPass();
    this.gradePass = new ShaderPass(GradeShader);
    this.smaaPass = new SMAAPass();
    // Shallow depth of field, used only for the camp / garage hero shots.
    this.bokehPass = new BokehPass(this.scene, this.camera, { focus: 10, aperture: 0.0007, maxblur: 0.01 });
    this.bokehPass.enabled = false;
    this.composer.addPass(this.renderPass);
    this.composer.addPass(this.bokehPass);
    this.composer.addPass(this.bloomPass);
    this.composer.addPass(this.outputPass);
    this.composer.addPass(this.gradePass);
    this.composer.addPass(this.smaaPass);
  }

  async boot() {
    this.ui?.showLoading('TRAILFORGE', 'Saddling up…');
    await this._nextFrame();
    await this.setTerrain(this.store.progress.lastTerrain || 'pine', { initial: true, silent: true });
    this.state = 'menu';
    this.rig.setMode('showcase');
    this._settingsSnap = { ...this.store.settings };
    this._last = performance.now();
    this._frame = this._frame.bind(this);
    this._raf = requestAnimationFrame(this._frame);
    this.ready = true;
    this.ui?.hideLoading();
    this.ui?.showMenu();
    this.ui?.syncMenu();
    this._exposeDebug();
  }

  _nextFrame() {
    return new Promise((res) => requestAnimationFrame(() => requestAnimationFrame(() => res())));
  }

  _resize() {
    this.w = Math.max(2, window.innerWidth);
    this.h = Math.max(2, window.innerHeight);
    this._applyRenderConfig();
  }

  _applyRenderConfig() {
    const s = this.store.settings;
    const pr = Math.min(2.3, Math.min(window.devicePixelRatio || 1, 2) * clamp(s.resolutionScale, 0.5, 1.5));
    this.pixelRatio = pr;
    this.renderer.setPixelRatio(pr);
    this.renderer.setSize(this.w, this.h, false);
    this.composer.setPixelRatio(pr);
    this.composer.setSize(this.w, this.h);
    this.renderer.shadowMap.enabled = s.shadows !== 'off';
    this.bloomPass.enabled = !!s.bloom;
    this.bloomPass.strength = this.world?.def.id === 'cinder' ? 0.38 : 0.19;
    this.smaaPass.enabled = !!s.antialias;
    this.camera.aspect = this.w / this.h;
    this.camera.updateProjectionMatrix();
    if (this.world) {
      this.world.settings = { ...s };
      this.world.refreshShadowSettings();
      this.world.applyViewDistance(s.viewDistance);
      if (this.world.terrain) this.world.terrain.castShadow = s.shadows === 'high' || s.shadows === 'ultra';
      this.world.setViewport(this.w, this.h, pr);
    }
  }

  // ── World & vehicle lifecycle ───────────────────────────────────────────────
  async setTerrain(id, opts = {}) {
    const def = TERRAIN_BY_ID[id] || TERRAINS[0];
    id = def.id;
    if (!opts.initial && !opts.silent) {
      this.ui?.showLoading(def.name, opts.routeChanged ? 'Carving a new route…' : 'Generating terrain…');
      await this._nextFrame();
    }
    this.state = 'menu';
    this.input.enabled = false; this.input.reset();
    this.session = null;
    this.store.setLastTerrain(id);
    this._disposeVehicle();
    if (this.world) { this.world.dispose(); this.world = null; }
    const variant = this.store.variantFor(id);
    const t0 = performance.now();
    this.world = new World({ scene: this.scene, renderer: this.renderer, def, variant, settings: this.store.settings });
    this.world.applyViewDistance(this.store.settings.viewDistance);
    this._applyGrade(def);
    this.audio.setBiome(def.soundscape);
    this.audio.setDriving(false);
    this.rig.orbit.yaw = this.rig.frontQuarterYaw(this.world.route.start.yaw);
    this.rig.orbit.pitch = 0.18;
    this.rig.orbit.idle = 10;
    this._createVehicle();
    this.world.routeVisuals.group.visible = false;
    this.rig.showcaseFor(this.model.spec, { garage: false });
    this.rig.snapShowcase(this.physics.pos, this.world.field, 0.62);
    this._applyRenderConfig();
    this.renderer.toneMappingExposure = def.sky.exposure;
    this.worldBuildMs = Math.round(performance.now() - t0);
    this.ui?.syncMenu();
    if (!opts.initial) this.ui?.hideLoading();
  }

  async cycleVariant() {
    if (this.state !== 'menu') return;
    const id = this.world.def.id;
    const next = (this.store.variantFor(id) + 1) % VARIANT_COUNT;
    this.store.setVariant(id, next);
    await this.setTerrain(id, { routeChanged: true });
  }

  _pickVehicleSpec() {
    const id = this.store.progress.lastVehicle;
    const stars = this.store.totalStars();
    const spec = VEHICLE_BY_ID[id];
    if (spec && stars >= spec.unlockStars) return spec;
    const fallback = VEHICLES.find((v) => stars >= v.unlockStars) || VEHICLES[0];
    this.store.progress.lastVehicle = fallback.id;
    return fallback;
  }

  _liveryDef(vehicleId) {
    const lid = this.store.liveryFor(vehicleId);
    const lic = LIVERIES.find((l) => l.id === lid);
    return lic && this.store.totalStars() >= lic.unlockStars ? lic : LIVERIES[0];
  }

  _createVehicle(pose = null) {
    const spec = this._pickVehicleSpec();
    const livery = this._liveryDef(spec.id);
    const model = buildVehicleModel(spec, livery.id === 'factory' ? null : livery);
    this.model = model;
    this.scene.add(model.root);
    this.audio.setVehicle(spec.id);
    this.physics = new VehiclePhysics(spec);
    const start = pose || this.world.route.start;
    this.physics.resetPose(start.x, start.z, start.yaw, this.world.field);
    this._physEnv = { surface: this.world.def.surface, fluid: this.world.def.fluid, colliders: this.world.colliders, boundaryRadius: this.world.boundaryRadius, assists: { stability: this.store.settings.stabilityAssist } };
    for (let i = 0; i < 55; i++) this.physics.step(FIXED_DT, { throttle: 0, brake: 0.3, steer: 0, handbrake: 1, lowRange: false }, this.world.field, this._physEnv);
    syncVehicleModel(model, this.physics, FIXED_DT);
    this._attachHeadlights();
  }

  _attachHeadlights() {
    this.headlights = [];
    const hl = this.world.def.sky.headlights;
    if (!hl || !this.model) return;
    const my = this.model.spec.mountY ?? 0;
    for (const mt of this.model.spec.visual.lights || []) {
      const light = new THREE.SpotLight('#ffefc9', 75 * hl, 58, 0.58, 0.6, 1.5);
      light.position.set(mt.x, my + mt.y + 0.02, mt.z - 0.06);
      const target = new THREE.Object3D();
      target.position.set(mt.x * 0.55, my + 0.05, mt.z - 20);
      this.model.root.add(light);
      this.model.root.add(target);
      light.target = target;
      this.headlights.push(light);
    }
  }

  _disposeVehicle() {
    for (const l of this.headlights) l.removeFromParent();
    this.headlights = [];
    if (this.model) { this.model.dispose(); this.model = null; }
    this.physics = null;
  }

  async setVehicle(id) {
    if (!this.store.isVehicleUnlocked(id)) {
      const v = VEHICLE_BY_ID[id];
      this.ui?.toast(`LOCKED — ${v ? v.name.toUpperCase() + ' UNLOCKS AT ' + v.unlockStars + ' STARS' : 'NOT AVAILABLE'}`, 'warn');
      this.audio.sfx('back');
      return false;
    }
    if (this.state !== 'menu') return false;
    this.store.setLastVehicle(id);
    this.store.progress.lastVehicle = id; this.store.save();
    this._disposeVehicle();
    this._createVehicle();
    const garage = this.ui?.isGarageOpen?.() || false;
    this.rig.showcaseFor(this.model.spec, { garage });
    if (garage) this.rig.orbit.yaw = this.rig.frontQuarterYaw(this.world.route.start.yaw) + 0.32;
    this.rig.snapShowcase(this.physics.pos, this.world.field, 0.62);
    this.ui?.syncMenu();
    return true;
  }

  setLivery(liveryId) {
    const vehicleId = this.physics?.spec.id || this.store.progress.lastVehicle;
    const lic = LIVERIES.find((l) => l.id === liveryId);
    if (!lic) return;
    if (this.store.totalStars() < lic.unlockStars) {
      this.ui?.toast(`LIVERY LOCKED — NEEDS ${lic.unlockStars} STARS`, 'warn');
      this.audio.sfx('back');
      return;
    }
    this.store.setLivery(vehicleId, liveryId);
    if (this.state !== 'menu') return;
    this._disposeVehicle();
    this._createVehicle();
    this.rig.snapShowcase(this.physics.pos, this.world.field, 0.62);
    this.ui?.syncMenu();
  }

  setGarageView(open) {
    if (!this.model) return;
    // The garage is a clean studio shot: hide course furniture while the drawer is open
    // (and it stays hidden in camp mode).
    if (this.world?.routeVisuals) this.world.routeVisuals.group.visible = !open && this.state !== 'menu';
    this.rig.showcaseFor(this.model.spec, { garage: open });
    if (open) {
      this.rig.orbit.yaw = this.rig.frontQuarterYaw(this.world.route.start.yaw) + 0.32;
      this.rig.orbit.pitch = 0.13;
    } else {
      this.rig.orbit.yaw = this.rig.frontQuarterYaw(this.world.route.start.yaw);
      this.rig.orbit.pitch = 0.18;
    }
    this.rig.snapShowcase(this.physics.pos, this.world.field, 0.62);
  }

  // ── Run lifecycle ───────────────────────────────────────────────────────────
  async startRun(mode = 'expedition') {
    if (this._needsWorldRebuild) {
      await this.setTerrain(this.world.def.id, { silent: false });
    }
    this.mode = mode === 'freeroam' ? 'freeroam' : 'expedition';
    this.audio.resume();
    this.audio.setVehicle(this.model.spec.id);
    this.audio.setBiome(this.world.def.soundscape);
    this.audio.setDriving(true);
    this.ui?.closeModal?.();
    this.ui?.hideResults?.();
    this.ui?.hidePause?.();
    const route = this.world.route;
    this.physics.resetPose(route.start.x, route.start.z, route.start.yaw, this.world.field);
    this.physics.resetDamage();
    this.wreckTimer = 0; this._damageSmoke = 0;
    this._physEnv = { surface: this.world.def.surface, fluid: this.world.def.fluid, colliders: this.world.colliders, boundaryRadius: this.world.boundaryRadius, assists: { stability: this.store.settings.stabilityAssist } };
    for (let i = 0; i < 20; i++) this.physics.step(FIXED_DT, { throttle: 0, brake: 0.3, steer: 0, handbrake: 1, lowRange: false }, this.world.field, this._physEnv);
    syncVehicleModel(this.model, this.physics, FIXED_DT);
    this.session = new Session({
      mode: this.mode, route, def: this.world.def,
      callbacks: {
        onStart: () => this._onStart(),
        onCheckpoint: (i, gate, num, total) => this._onCheckpoint(i, gate, num, total),
        onCache: (i, c, all) => this._onCache(i, c, all),
        onStyle: (label, pts, kind) => this._onStyle(label, pts, kind),
        onLand: (air, vy, contacts) => this._onLand(air, vy, contacts),
        onFinish: (result) => this._onFinish(result),
      },
    });
    this.world.particles.clear();
    this.world.tracks.reset();
    this.world.routeVisuals.group.visible = true;
    this.acc = 0; this.flipTimer = 0; this.dustAcc = 0; this.smokeTimer = 0;
    this.rig.setMode('game');
    this.rig.snapGameplay(this.physics, this.world.field);
    this.state = 'playing';
    this.input.reset();
    this.input.enabled = true;
    this.ui?.hideMenu();
    this.ui?.showHud();
    this.audio.sfx('click');
    this.ui?.toast(this.mode === 'expedition' ? 'EXPEDITION — FOLLOW THE AMBER BEACONS' : 'FREE ROAM — EXPLORE & COLLECT CACHES', 'info', '', 3.4);
  }

  restartRun() {
    this.ui?.hideResults?.();
    return this.startRun(this.mode);
  }

  async nextExpedition() {
    const nextId = this._nextTerrainId;
    if (!nextId) return this.quitToCamp();
    this.ui?.hideResults?.();
    await this.setTerrain(nextId, { silent: false });
    await this.startRun('expedition');
  }

  quitToCamp() {
    this.input.enabled = false; this.input.reset();
    this.audio.setDriving(false);
    this.ui?.hideResults?.(); this.ui?.hidePause?.(); this.ui?.hideHud(); this.ui?.closeModal?.();
    this.session = null;
    this.flipTimer = 0; this.acc = 0;
    this.state = 'menu';
    if (this._needsWorldRebuild) {
      this._needsWorldRebuild = false;
      this.setTerrain(this.world.def.id, { silent: true }).then(() => { this.ui?.showMenu(); this.audio.setBiome(this.world.def.soundscape); });
      return;
    }
    // Reset the showcase car to the trailhead without rebuilding the world.
    const route = this.world.route;
    this.physics.resetPose(route.start.x, route.start.z, route.start.yaw, this.world.field);
    for (let i = 0; i < 45; i++) this.physics.step(FIXED_DT, { throttle: 0, brake: 0.3, steer: 0, handbrake: 1 }, this.world.field, this._physEnv);
    syncVehicleModel(this.model, this.physics, FIXED_DT);
    this.physics.resetDamage();
    if (this.world) { this.world.tracks.reset(); this.world.particles.clear(); this.world.routeVisuals.group.visible = false; }
    this.rig.setMode('showcase');
    this.rig.showcaseFor(this.model.spec, { garage: false });
    this.rig.orbit.yaw = Math.PI + 0.6 + ((this.world.def.route.startAngle * 0.7) % 0.5);
    this.rig.orbit.pitch = 0.19;
    this.rig.snapShowcase(this.physics.pos, this.world.field, 0.62);
    this.audio.setBiome(this.world.def.soundscape);
    this.ui?.showMenu();
    this.ui?.syncMenu();
  }

  togglePause() {
    if (this.state === 'playing') {
      this.state = 'paused';
      this.input.enabled = false; this.input.reset();
      this.audio.setDriving(false);
      this.ui?.showPause();
    } else if (this.state === 'paused') {
      this.resume();
    }
  }

  resume() {
    if (this.state !== 'paused') return;
    this.ui?.closeModal?.();
    this.ui?.hidePause();
    this.state = 'playing';
    this.input.reset(); this.input.enabled = true;
    this.audio.resume();
    this.audio.setDriving(true);
    this.rig.snapFov = false;
  }

  _onAction(action) {
    if (action === 'pause') this.togglePause();
    else if (action === 'camera' && this.state === 'playing') this.cycleCamera();
    else if (action === 'reset' && this.state === 'playing') this.resetVehicle('manual', 'VEHICLE RECOVERED');
    else if (action === 'horn' && this.state === 'playing') { this.audio.resume(); this.audio.sfx('horn'); }
  }

  _globalKeys(e) {
    if (e.code !== 'Escape' || e.defaultPrevented) return;
    if (this.ui?.hasModal?.()) { this.ui.closeModal(); e.preventDefault(); return; }
    if (this.state === 'paused') { this.resume(); e.preventDefault(); }
    else if (this.state === 'results') { this.quitToCamp(); e.preventDefault(); }
  }

  cycleCamera() {
    const modes = ['chase', 'close', 'hood'];
    const cur = this.store.settings.cameraMode || 'chase';
    const next = modes[(modes.indexOf(cur) + 1) % modes.length];
    this.store.updateSettings({ cameraMode: next });
    this.ui?.toast('CAMERA · ' + next.toUpperCase(), 'info', '', 1.2);
    this.audio.sfx('click');
  }

  resetVehicle(reason = 'manual', message = null) {
    if (!this.physics || !this.world) return;
    // A wrecked rig is recovered by the wreck timer, never by a free reset.
    if (this.physics.wrecked && reason !== 'wreck') return;
    const pose = this.session ? this.session.resetPose(this.physics) : this.world.route.start;
    this.physics.resetPose(pose.x, pose.z, pose.yaw, this.world.field);
    this.world.tracks.reset();
    this.rig.snapGameplay(this.physics, this.world.field);
    this.flipTimer = 0;
    if (this.session) this.session.registerReset();
    if (reason !== 'start') {
      const msg = message || (reason === 'lava' ? 'LAVA — RECOVERED TO LAST CHECKPOINT' : reason === 'swamp' ? 'SWAMPED — RECOVERED TO LAST CHECKPOINT' : 'VEHICLE RECOVERED');
      this.ui?.toast(msg, 'warn', '', reason === 'wreck' ? 3.0 : 2.4);
      this.audio.sfx(reason === 'lava' ? 'sizzle' : 'reset');
      this.rig.addShake(0.25);
    }
    syncVehicleModel(this.model, this.physics, FIXED_DT);
  }

  // ── Session callbacks ───────────────────────────────────────────────────────
  _onStart() { this.audio.sfx('toast'); }

  _burstAt(x, y, z, colors, count, speedMin = 2, speedMax = 5, opts = {}) {
    const p = this.world?.particles;
    if (!p) return;
    for (let k = 0; k < count; k++) {
      const a = Math.random() * Math.PI * 2;
      const sp = speedMin + Math.random() * (speedMax - speedMin);
      p.emit({
        x: x + Math.cos(a) * 0.5 * Math.random(), y: y + Math.random() * 0.6, z: z + Math.sin(a) * 0.5 * Math.random(),
        vx: Math.cos(a) * sp, vy: speedMin * 0.6 + Math.random() * sp, vz: Math.sin(a) * sp,
        life: (opts.life ?? 1.2) * (0.6 + Math.random() * 0.7),
        size: (opts.size ?? 0.16) * (0.7 + Math.random() * 0.7), sizeEnd: (opts.size ?? 0.16) * 0.4,
        color: colors[k % colors.length], alpha: opts.alpha ?? 0.95,
        gravity: opts.gravity ?? 3.2, drag: opts.drag ?? 0.9, fadeIn: 0.02,
      });
    }
  }

  _onCheckpoint(idx, gate, num, total) {
    this.audio.sfx('checkpoint');
    this.rig.addShake(0.1);
    this._burstAt(gate.x, gate.h + 1.8, gate.z, ['#ffb238', '#6fe3c1', '#f6f1e6'], 22, 2.3, 5.2, { life: 1.3 });
    this.ui?.toast(`CHECKPOINT ${String(num).padStart(2, '0')} / ${String(total).padStart(2, '0')}`, 'checkpoint');
    this.world.setRouteState(this._routeState());
  }

  _onCache(i, cache, all) {
    this.audio.sfx('cache');
    this._burstAt(cache.x, cache.h + 0.9, cache.z, ['#ffd45c', '#ffb238', '#fff2c2'], 30, 2.6, 6.2, { life: 1.5, size: 0.14, gravity: 4.2 });
    const healed = this.physics ? this.physics.repair(18) : 0;
    this.ui?.toast(`SUPPLY CACHE ${this.session.cachesFound} / ${this.session.route.caches.length}`, 'cache', healed > 0.5 ? `+${Math.round(healed)} INTEGRITY` : '');
    if (all) setTimeout(() => { if (this.session && this.state === 'playing') this.ui?.toast('ALL CACHES FOUND — GOLD TIME UNLOCKED', 'cache'); }, 900);
    this.world.setRouteState(this._routeState());
  }

  _onStyle(label, pts, kind) {
    this.session.style += 0; // style already added in Session
    this.ui?.toast(label, kind === 'air' ? 'style-air' : 'style-drift', `+${pts}`);
  }

  _onLand(air, vy, contacts) {
    if (air < 0.16) return;
    const k = clamp01(air * 0.55 + Math.abs(vy) * 0.035);
    this.audio.sfx('land', k);
    this.rig.addShake(0.22 + k * 0.65);
    const def = this.world.def;
    const col = this.world.def.dust.color;
    // Hard landings hurt: long-travel rigs absorb more than stiff, short-travel ones.
    if (air > 0.32 && vy < -8.5) {
      const spec = this.physics.spec;
      let travel = spec.susp.travel;
      for (const ax of spec.axles) travel = Math.max(travel, ax.travel ?? spec.susp.travel);
      const dmg = clamp((Math.abs(vy) - 8.5) * 1.3 * (0.52 / travel), 0, 16);
      if (dmg > 0.4) this.physics.applyDamage(dmg, 'landing', this.physics.pos.x, this.physics.pos.z, Math.abs(vy), true);
    }
    for (const wh of this.physics.wheels) {
      if (!wh.contact) continue;
      const c = wh.contactPoint;
      const wet = wh.fluidDepth > 0.05;
      for (let j = 0; j < 3; j++) {
        const a = Math.random() * Math.PI * 2;
        this.world.particles.emit({
          x: c.x, y: c.y + 0.15, z: c.z,
          vx: Math.cos(a) * (1.2 + Math.random() * 2.2), vy: 0.5 + Math.random() * 1.2,
          vz: Math.sin(a) * (1.2 + Math.random() * 2.2),
          life: 0.8 + Math.random() * 0.7, size: 0.35, sizeEnd: 1.7 + Math.random() * 1.2,
          color: wet ? '#d9efe6' : col, alpha: def.dust.alpha * (0.85 + k * 0.5), gravity: -0.12, drag: 1.5, buoy: 0.2,
        });
      }
    }
  }

  _onFinish(result) {
    if (this.state !== 'playing') return;
    const rec = this.store.recordRun(result.terrainId, result);
    this.finishRecord = rec;
    const order = TERRAINS.map((t) => t.id);
    const idx = order.indexOf(result.terrainId);
    this._nextTerrainId = order[(idx + 1) % order.length];
    this.audio.setDriving(false);
    this.audio.sfx('finish');
    this.input.enabled = false; this.input.reset();
    this.state = 'results';
    this.flipTimer = 0;
    const gate = this.world.route.gates[this.world.route.gates.length - 1];
    this._burstAt(gate.x, gate.h + 2.0, gate.z, ['#ffb238', '#6fe3c1', '#f6f1e6', '#ffd45c'], 80, 3.2, 8.2, { life: 2.1, size: 0.17, gravity: 3.6 });
    this.rig.addShake(0.15);
    this.world.setRouteState(this._routeState());
    this.ui?.showResults(result, rec, {
      nextTerrainId: this._nextTerrainId, nextTerrainName: TERRAIN_BY_ID[this._nextTerrainId]?.name || '',
      vehicleName: this.model.spec.name, terrainName: this.world.def.name, mode: this.mode,
    });
  }

  // ── Settings ────────────────────────────────────────────────────────────────
  updateSettings(patch) {
    const prev = { ...this.store.settings };
    this.store.updateSettings(patch);
    this.applySettings(prev);
  }

  setQuality(presetId) {
    const prev = { ...this.store.settings };
    this.store.setQuality(presetId);
    this.applySettings(prev);
  }

  resetSettings() {
    const prev = { ...this.store.settings };
    this.store.resetSettings();
    this.applySettings(prev);
  }

  applySettings(prev) {
    const cur = { ...this.store.settings };
    this._settingsSnap = cur;
    this._physEnv && (this._physEnv.assists.stability = cur.stabilityAssist);
    this._applyRenderConfig();
    if (this.world) this.world.settings = { ...cur };
    const worldChanged = prev.terrainDetail !== cur.terrainDetail || prev.vegetation !== cur.vegetation || prev.particles !== cur.particles;
    if (worldChanged) {
      clearTimeout(this._rebuildTimer);
      this._rebuildPending = true;
      this._rebuildTimer = setTimeout(async () => {
        try { await this._rebuildWorldForSettings(); } catch (e) { console.error(e); }
        this._rebuildPending = false;
      }, 220);
    }
  }

  async _rebuildWorldForSettings() {
    if (!this.world) return;
    if (this.state !== 'menu' && this.state !== 'paused') { this._needsWorldRebuild = true; return; }
    const wasMenu = this.state === 'menu';
    const def = this.world.def;
    const variant = this.world.variant;
    if (this.ui) { this.ui.showLoading(def.name, 'Rebuilding world detail…'); await this._nextFrame(); }
    if (wasMenu) {
      await this.setTerrain(def.id, { silent: true });
      this.rig.snapShowcase(this.physics.pos, this.world.field, 0.62);
      this.ui?.hideLoading();
      return;
    }
    // Paused mid-run: swap world visuals while keeping vehicle physics + session.
    const old = this.world;
    const route = old.route;
    old.dispose();
    this.world = new World({ scene: this.scene, renderer: this.renderer, def, variant, settings: this.store.settings });
    this.world.applyViewDistance(this.store.settings.viewDistance);
    if (this._physEnv) {
      this._physEnv.surface = def.surface; this._physEnv.fluid = def.fluid;
      this._physEnv.colliders = this.world.colliders; this._physEnv.boundaryRadius = this.world.boundaryRadius;
    }
    this._repositionBoundaryEdge();
    if (this.session) this.session.route = this.world.route;
    // Route geometry is deterministic for the same seed, so gate/cache indices stay aligned.
    this.world.setRouteState(this._routeState());
    this.renderer.toneMappingExposure = def.sky.exposure;
    this._applyRenderConfig();
    this._needsWorldRebuild = false;
    this.ui?.hideLoading();
  }

  // If a rebuild leaves the car beyond the boundary (settings rebuild while parked at the rim), nudge it inside.
  _repositionBoundaryEdge() {
    if (!this.physics || !this.world) return;
    const R = this.world.boundaryRadius - 4;
    const p = this.physics.pos;
    const r = Math.hypot(p.x, p.z);
    if (r > R) { p.x *= R / r; p.z *= R / r; p.y = this.world.field.heightAt(p.x, p.z) + 1.2; this.physics.vel.x = this.physics.vel.y = this.physics.vel.z = 0; }
  }

  _routeState() {
    if (!this.session) return { mode: 'showcase', nextGate: -1, gatesDone: this.world.route.gates.map(() => false), cachesDone: this.world.route.caches.map(() => false) };
    return { mode: this.session.mode, nextGate: this.session.nextGate, gatesDone: this.session.gatesDone, cachesDone: this.session.cachesDone };
  }

  // ── Effects ─────────────────────────────────────────────────────────────────
  _localToWorld(lx, ly, lz, out) {
    const p = this.physics.pos, q = this.physics.quat;
    const { x, y, z, w } = q;
    const ix = w * lx + y * lz - z * ly;
    const iy = w * ly + z * lx - x * lz;
    const iz = w * lz + x * ly - y * lx;
    const iw = -x * lx - y * ly - z * lz;
    out.x = p.x + ix * w + iw * -x + iy * -z - iz * -y;
    out.y = p.y + iy * w + iw * -y + iz * -x - ix * -z;
    out.z = p.z + iz * w + iw * -z + ix * -y - iy * -x;
    return out;
  }

  _emitDrivingEffects(dt) {
    if (!this.world || !this.physics) return;
    const w = this.world, ph = this.physics, def = w.def, dust = def.dust, fluid = def.fluid, p = w.particles;
    const speed = ph.telemetry.kmh / 3.6;
    const throttle = ph.telemetry.throttle;
    // Wheel dust / mud / spray / snow.
    for (let i = 0; i < ph.wheels.length; i++) {
      const wh = ph.wheels[i];
      if (!wh.contact) continue;
      const c = wh.contactPoint;
      const wet = fluid && wh.fluidDepth > 0.045 && (fluid.type === 'water' || fluid.type === 'mud');
      const slip = wh.slip || 0;
      const rearBoost = i >= ph.wheels.length / 2 ? 1 : 0.42;
      if (wet) {
        const rate = (speed * 0.55 + slip * speed * 1.6 + 2.5 * throttle) * 0.55 * rearBoost;
        let count = rate * dt;
        while (count > 0) {
          if (Math.random() < Math.min(1, count)) {
            const a = Math.random() * Math.PI * 2;
            const sp = 1.0 + Math.random() * 2.6 + speed * 0.12;
            p.emit({
              x: c.x + (Math.random() - 0.5) * 0.3, y: c.y + 0.12, z: c.z + (Math.random() - 0.5) * 0.3,
              vx: Math.cos(a) * sp - ph.vel.x * 0.1, vy: 1.4 + Math.random() * 2.2 + speed * 0.08, vz: Math.sin(a) * sp - ph.vel.z * 0.1,
              life: 0.55 + Math.random() * 0.5, size: 0.2 + Math.random() * 0.22, sizeEnd: 0.9 + Math.random() * 0.9,
              color: fluid.type === 'mud' ? (Math.random() < 0.6 ? '#5b4b33' : '#c6b78d') : '#dff2f0',
              alpha: 0.45 + slip * 0.3, gravity: 5.5, drag: 0.9, fadeIn: 0.03,
            });
          }
          count -= 1;
        }
      } else if (speed > 2.5 || (throttle > 0.4 && slip > 0.25)) {
        const rate = (speed * 0.55 + slip * 26 + (slip > 0.3 && throttle > 0.4 ? 5 : 0)) * rearBoost;
        let count = rate * dt * 0.55;
        while (count > 0) {
          if (Math.random() < Math.min(1, count)) {
            const a = Math.random() * Math.PI * 2;
            const col = (def.id === 'cinder' && Math.random() < 0.25) ? '#ff9a5e' : dust.color;
            p.emit({
              x: c.x + (Math.random() - 0.5) * 0.28, y: c.y + 0.1, z: c.z + (Math.random() - 0.5) * 0.28,
              vx: -ph.vel.x * 0.12 + Math.cos(a) * (0.5 + Math.random() * 1.1) + (Math.random() - 0.5) * 0.5,
              vy: 0.5 + Math.random() * 0.9 + speed * 0.025,
              vz: -ph.vel.z * 0.12 + Math.sin(a) * (0.5 + Math.random() * 1.1) + (Math.random() - 0.5) * 0.5,
              life: 0.75 + Math.random() * 0.8, size: 0.32 + Math.random() * 0.3, sizeEnd: 1.5 + Math.random() * 1.6,
              color: col, alpha: dust.alpha * (0.55 + slip * 0.65), gravity: -0.1, drag: 1.45, buoy: 0.22, swirl: 0.5, fadeIn: 0.12,
            });
          }
          count -= 1;
        }
      }
    }
    // Exhaust puffs.
    this.smokeTimer -= dt;
    if (this.smokeTimer <= 0 && this.model.exhausts.length) {
      this.smokeTimer = throttle > 0.15 ? 0.075 : 0.19;
      const ex = this.model.exhausts[Math.floor(Math.random() * this.model.exhausts.length)];
      this._localToWorld(ex.x, ex.y, ex.z, this._tmp);
      const q = this.physics.quat;
      // backward = +Z local
      const bx = 2 * (q.x * q.z + q.w * q.y), bz = 1 - 2 * (q.x * q.x + q.y * q.y);
      p.emit({
        x: this._tmp.x, y: this._tmp.y, z: this._tmp.z,
        vx: bx * (0.9 + throttle) + (Math.random() - 0.5) * 0.35, vy: 0.55 + Math.random() * 0.45,
        vz: bz * (0.9 + throttle) + (Math.random() - 0.5) * 0.35,
        life: 0.7 + Math.random() * 0.5, size: 0.15 + throttle * 0.07, sizeEnd: 0.85 + throttle * 0.45,
        color: def.id === 'cinder' ? '#6d6464' : '#8a8c88', alpha: 0.1 + throttle * 0.12 + (ph.telemetry.lowRange ? 0.03 : 0),
        gravity: -0.35, drag: 1.1, buoy: 0.25, fadeIn: 0.15,
      });
    }
    // A wounded rig starts smoking from under the bonnet.
    const health = ph.health;
    if (health < 55) {
      this._damageSmoke += dt * (55 - health) / 55;
      if (this._damageSmoke > 0.11) {
        this._damageSmoke = 0;
        this._localToWorld((Math.random() - 0.5) * 0.5, 0.85, -1.0 - Math.random() * 0.45, this._tmp);
        p.emit({
          x: this._tmp.x, y: this._tmp.y, z: this._tmp.z,
          vx: (Math.random() - 0.5) * 0.7 + ph.vel.x * 0.08, vy: 0.9 + Math.random() * 0.6, vz: (Math.random() - 0.5) * 0.7 + ph.vel.z * 0.08,
          life: 0.8 + Math.random() * 0.5, size: 0.22 + (55 - health) * 0.004, sizeEnd: 1.3 + Math.random() * 0.7,
          color: health < 28 ? '#262423' : '#4a4846', alpha: 0.2 + (55 - health) * 0.003, gravity: -0.45, drag: 0.9, buoy: 0.3, fadeIn: 0.18,
        });
      }
    }

    // Sparks / debris when the chassis grinds on the ground.    // Sparks / debris when the chassis grinds on the ground.
    if (ph.scrape > 0.32 && speed > 2.5) {
      const m = ph.rotationMatrix();
      const lx = (Math.random() < 0.5 ? -1 : 1) * 0.7, lz = (Math.random() - 0.5) * 2.6;
      this._localToWorld(lx, -0.15, lz, this._tmp);
      const n = 1 + (Math.random() < 0.5 ? 1 : 0);
      for (let k = 0; k < n; k++) {
        p.emit({
          x: this._tmp.x, y: this._tmp.y, z: this._tmp.z,
          vx: (Math.random() - 0.5) * 4 - ph.vel.x * 0.25, vy: 1 + Math.random() * 3, vz: (Math.random() - 0.5) * 4 - ph.vel.z * 0.25,
          life: 0.25 + Math.random() * 0.3, size: 0.1, sizeEnd: 0.03,
          color: Math.random() < 0.5 ? '#ffb347' : '#ffe08a', alpha: 0.95, gravity: 8.5, drag: 0.5, fadeIn: 0.01,
        });
      }
    }
  }

  // Turn physics obstacle-impact events into audio, shake, debris and HUD feedback.
  _consumeImpact() {
    const ph = this.physics;
    if (!ph || !ph.impact) return;
    const ev = ph.impact;
    ph.impact = null;
    const k = clamp01(ev.intensity);
    this.audio.sfx('crash', k);
    this.rig.addShake(0.18 + k * 0.85);
    const y = ph.pos.y + 0.25;
    if (ev.type === 'tree') {
      const tc = this.world.def.decor.trees.colors;
      this._burstAt(ev.x, y, ev.z, ['#7a5a38', '#a37a4a', tc[0] || '#3f6642', tc[1] || '#34583a'], 16, 2.0, 5.4, { life: 0.95, size: 0.12, gravity: 6.5 });
    } else {
      const rc = this.world.def.decor.rocks.colors;
      this._burstAt(ev.x, y, ev.z, [rc[0] || '#777777', '#b3aca1', '#ffb347', '#ffd98a'], 18, 2.2, 5.8, { life: 0.75, size: 0.14, gravity: 6.0 });
    }
  }

  // Wrecked rigs are patched up at the last checkpoint: +5 s on the clock and 55% integrity.
  _checkWreck(dt) {
    if (this.state !== 'playing' || !this.physics) { this.wreckTimer = 0; return; }
    if (!this.physics.wrecked) { this.wreckTimer = 0; return; }
    this.wreckTimer += dt;
    if (this.wreckTimer > 0.85) {
      this.wreckTimer = 0;
      if (this.session) this.session.addTimePenalty(5);
      this.physics.repair(55);
      this.resetVehicle('wreck', 'WRECKED — PATCHED TO 55% · +5s');
    }
  }

  _checkHazards(dt) {
    if (this.state !== 'playing' || !this.session || this.session.finished || this.physics.wrecked) return;
    const tel = this.physics.telemetry;
    if (tel.hazard === 'lava') { this.resetVehicle('lava', 'LAVA — RECOVERED TO LAST CHECKPOINT'); return; }
    if (tel.hazard === 'swamp') { this.resetVehicle('swamp', 'SWAMPED — RECOVERED TO LAST CHECKPOINT'); return; }
    if (this.physics.oob || this.physics.pos.y < -25) { this.resetVehicle('oob', 'RETURNED TO THE ROUTE'); return; }
    const upY = this.physics.rotationMatrix()[4];
    const sp = Math.hypot(this.physics.vel.x, this.physics.vel.y, this.physics.vel.z);
    if (upY < 0.3 && sp < 4.5) this.flipTimer += dt; else this.flipTimer = Math.max(0, this.flipTimer - dt * 2.5);
    if (this.store.settings.autoReset && this.flipTimer > 1.55) {
      this.resetVehicle('flip', 'ROLLOVER — VEHICLE RECOVERED');
    }
  }

  // ── Frame loop ──────────────────────────────────────────────────────────────
  _frame(now) {
    this._raf = requestAnimationFrame(this._frame);
    let dt = (now - this._last) / 1000;
    this._last = now;
    if (!(dt > 0)) dt = 1 / 60;
    dt = Math.min(dt, 0.05);
    this.elapsed += dt;
    this.fpsAvg = damp(this.fpsAvg, 1 / Math.max(0.0005, dt), 1.5, dt);

    this.input.update(dt);

    if (this.state === 'playing' || this.state === 'results') {
      const controls = this.state === 'playing'
        ? this.input.controls
        : { throttle: 0, brake: 0.72, steer: 0, handbrake: 0, lowRange: false };
      this.acc += dt;
      let steps = 0;
      while (this.acc >= FIXED_DT && steps < 6) {
        this.physics.step(FIXED_DT, controls, this.world.field, this._physEnv);
        if (this.state === 'playing' && this.session && !this.session.finished) {
          this.session.update(FIXED_DT, this.physics);
        }
        this.acc -= FIXED_DT; steps++;
        if (this.state !== 'playing') break;
      }
      if (steps >= 6) this.acc = 0;
      if (this.state === 'playing') { this._checkHazards(dt); this._checkWreck(dt); }
      this._consumeImpact();
      syncVehicleModel(this.model, this.physics, dt);
      this.rig.updateGame(dt, this.physics, this.world.field);
      this.world.update(dt, this.camera);
      this.world.routeVisuals.update(dt, this.world.elapsed, this._routeState());
      this.world.updateSun(this.physics.pos);
      if (this.state === 'playing') {
        this.world.tracks.update(this.physics.wheels, this.physics.pos, this.physics.quat, this.world.env);
        this._emitDrivingEffects(dt);
      }
      this.world.particles.update(dt);
      this.audio.update(dt, this.state === 'playing' ? this.physics.telemetry : null);
    } else if (this.state === 'menu') {
      syncVehicleModel(this.model, this.physics, dt);
      this.rig.updateShowcase(dt, this.physics.pos, this.world.field, 0.62);
      this.world.update(dt, this.camera);
      this.world.routeVisuals.update(dt, this.world.elapsed, this._routeState());
      this.world.updateSun(this.physics.pos);
      this.world.particles.update(dt);
      this.audio.update(dt, null);
    } else if (this.state === 'paused') {
      this.world.update(dt, this.camera);
      this.world.routeVisuals.update(dt, this.world.elapsed, this._routeState());
      this.audio.update(dt, null);
    }
    this._updateContactShadow();
    this._render();
    if ((this.state === 'playing' || this.state === 'results' || this.state === 'paused') && this.ui) {
      this.ui.updateHud(this, dt);
    }
  }

  _applyGrade(def) {
    const g = def?.sky?.grade || {};
    const u = this.gradePass.uniforms;
    u.uSaturation.value = g.sat ?? 1.06;
    u.uContrast.value = g.contrast ?? 1.035;
    if (g.tint) u.uTint.value.set(g.tint[0], g.tint[1], g.tint[2]); else u.uTint.value.set(1, 1, 1);
    if (g.lift) u.uLift.value.set(g.lift[0], g.lift[1], g.lift[2]); else u.uLift.value.set(0, 0, 0);
  }

  _render() {
    if (!this.world) return;
    this.gradePass.uniforms.uTime.value = this.elapsed;
    // Depth of field for the camp & garage showcase (never while driving).
    const dof = this.store.settings.postprocess && this.state === 'menu' && this.model;
    this.bokehPass.enabled = !!dof;
    if (dof) {
      const garage = this.ui?.modal === 'garage';
      const b = this.bokehPass.uniforms;
      b.focus.value = Math.max(3.5, this.camera.position.distanceTo(this.rig.smoothLook));
      b.aperture.value = garage ? 0.0008 : 0.0005;
      b.maxblur.value = garage ? 0.0115 : 0.0078;
    }
    if (this.store.settings.postprocess) {
      this.composer.render();
    } else {
      this.renderer.render(this.scene, this.camera);
    }
  }

  // ── Debug / test API ────────────────────────────────────────────────────────
  _exposeDebug() {
    const game = this;
    const api = {
      game, store: this.store,
      get state() { return game.state; },
      get terrainId() { return game.world?.def.id; },
      get vehicleId() { return game.physics?.spec.id; },
      teleport(x, z, yaw = 0) {
        game.physics.resetPose(x, z, yaw, game.world.field);
        game.world.tracks.reset();
        game.rig.snapGameplay(game.physics, game.world.field);
      },
      gotoGate(i) {
        const g = game.world.route.gates[i];
        const prev = i === 0 ? game.world.route.start : game.world.route.gates[i - 1];
        const nxt = game.world.route.gates[Math.min(i + 1, game.world.route.gates.length - 1)];
        const dx = (i === game.world.route.gates.length - 1 ? g.x - prev.x : nxt.x - g.x);
        const dz = (i === game.world.route.gates.length - 1 ? g.z - prev.z : nxt.z - g.z);
        const l = Math.hypot(dx, dz) || 1;
        api.teleport(g.x, g.z, Math.atan2(-dx / l, -dz / l));
      },
      gotoCache(i) {
        const c = game.world.route.caches[i];
        api.teleport(c.x, c.z, 0);
      },
      setTimer(t) {
        if (game.session) { game.session.started = true; game.session.timer = t; }
      },
      snapshot() {
        return {
          state: game.state, terrain: game.world?.def.id, variant: game.world?.variant, vehicle: game.physics?.spec.id,
          mode: game.mode, kmh: game.physics?.telemetry.kmh, pos: game.physics ? { ...game.physics.pos } : null,
          nextGate: game.session?.nextGate, gatesPassed: game.session?.gatesPassed, cachesFound: game.session?.cachesFound,
          timer: game.session?.timer, started: game.session?.started, finished: game.session?.finished, stars: game.session?.stars,
          best: game.store.bestFor(game.world?.def.id), totalStars: game.store.totalStars(),
          health: game.physics?.health, wrecked: game.physics?.wrecked, wrecks: game.physics?.stats?.wrecks,
          hits: game.physics?.stats?.hits, colliders: game.world?.colliders?.length,
          worldMs: game.worldBuildMs, fps: game.fpsAvg,
          sound: game.audio.vehicle, audioOn: !!game.audio.ctx,
        };
      },
      audioInfo() {
        const p = game.audio.profile;
        return {
          vehicle: game.audio.vehicle, active: !!game.audio.ctx, ctxState: game.audio.ctx?.state || 'none',
          base: p.base, span: p.span, drive: p.drive, osc: p.osc.map((o) => o.type),
          lope: p.lope.depth, whine: !!p.whine, rumble: p.rumble.gain, pop: p.pop,
        };
      },
    };
    window.__trailforge = api;
  }

  dispose() {
    cancelAnimationFrame(this._raf);
    if (this._contactShadow) { this._contactShadow.removeFromParent(); this._contactShadow.geometry.dispose(); this._contactShadow.material.map?.dispose(); this._contactShadow.material.dispose(); }
    this._disposeVehicle();
    if (this.world) { this.world.dispose(); this.world = null; }
    this.composer?.dispose?.();
    this.renderer?.dispose?.();
  }
}
