import * as THREE from 'three';
import { TerrainField } from './TerrainField.js';
import { generateRoute } from '../game/route.js';
import { seedFor, BOUNDARY_RADIUS } from '../game/terrains.js';
import { clamp } from '../core/util.js';
import { buildTerrainMesh } from './terrainMesh.js';
import { SkyDome, buildEnvironmentMap } from './sky.js';
import { FluidPlane, createHeightTexture } from './Fluid.js';
import { createDecor, createLandmarks, createBackdrop, createBoundary } from './decor.js';
import { RouteVisuals } from './RouteVisuals.js';
import { ParticleSystem, WeatherSystem } from './Particles.js';
import { TireTracks } from './TireTracks.js';
import { MistLayer } from './Mist.js';

const envCache = new Map();
const TERRAIN_SEGMENTS = { low: 128, medium: 176, high: 224, ultra: 288 };
const SHADOW_CFG = {
  low: { size: 1024, bound: 34 },
  high: { size: 2048, bound: 50 },
  ultra: { size: 4096, bound: 64 },
};
const PARTICLE_COUNTS = { low: 320, medium: 600, high: 950, ultra: 1300 };

function getEnvMap(renderer, def) {
  if (!envCache.has(def.id)) envCache.set(def.id, buildEnvironmentMap(renderer, def));
  return envCache.get(def.id);
}

export class World {
  constructor({ scene, renderer, def, variant = 0, settings }) {
    this.scene = scene;
    this.renderer = renderer;
    this.def = def;
    this.variant = variant;
    this.seed = seedFor(def, variant);
    this.settings = { ...settings };
    this.group = new THREE.Group();
    this.group.name = 'world-' + def.id;
    scene.add(this.group);

    // ── Physics / route data ────────────────────────────────────────────────
    this.field = new TerrainField(def, this.seed);
    this.route = generateRoute(def, this.field, variant);
    // Static collision world: trees, rocks, landmarks and the boulder boundary.
    this.colliders = [];
    this.boundaryRadius = BOUNDARY_RADIUS + 1.9;
    this.env = {
      surface: def.surface,
      fluid: def.fluid,
      colliders: this.colliders,
      boundaryRadius: this.boundaryRadius,
      normalAt: (x, z) => this.field.sample(x, z, 0.8, this._n || (this._n = {})),
    };

    // ── Sky, fog, environment, lights ──────────────────────────────────────
    const sky = def.sky;
    scene.fog = new THREE.FogExp2(sky.fogColor, sky.fogDensity);
    scene.environment = getEnvMap(renderer, def);
    scene.environmentIntensity = sky.envIntensity;
    scene.background = null;

    this.sky = new SkyDome(sky);
    this.group.add(this.sky.mesh);

    this.hemi = new THREE.HemisphereLight(sky.hemiSky, sky.hemiGround, sky.hemiIntensity);
    this.group.add(this.hemi);

    this.sunDir = new THREE.Vector3(...sky.sunDir).normalize();
    this.sun = new THREE.DirectionalLight(sky.sunColor, sky.sunIntensity);
    this.sun.target.position.set(0, 0, 0);
    this.group.add(this.sun);
    this.group.add(this.sun.target);
    this._configureSun();

    // Warm glow from the lava lake for the volcanic biome.
    if (def.id === 'cinder') {
      this.lavaLight = new THREE.PointLight('#ff5a1f', 260, 95, 2);
      this.lavaLight.position.set(-32, def.fluid.level + 3.5, 24);
      this.group.add(this.lavaLight);
      this.lavaLight2 = new THREE.PointLight('#ff7b32', 70, 50, 2);
      this.lavaLight2.position.set(-18, def.fluid.level + 2.2, 32);
      this.group.add(this.lavaLight2);
    }

    // ── Terrain, fluid, decorations ────────────────────────────────────────
    this.heightTex = def.fluid ? createHeightTexture(this.field, 256) : null;
    this._buildTerrainMesh();

    this.fluid = null;
    if (def.fluid) {
      this.fluid = new FluidPlane(this.field, def, this.sky.uniforms, this.heightTex);
      this.group.add(this.fluid.mesh);
    }

    const decor = createDecor(this.field, this.route, def, settings.vegetation ?? 1, this.seed, this.colliders);
    this.decor = decor;
    this.group.add(decor.group);

    this.landmarks = createLandmarks(this.field, def, this.route, this.seed, this.colliders);
    this.group.add(this.landmarks);

    this.boundary = createBoundary(this.field, def, this.seed, this.colliders);
    this.group.add(this.boundary);

    this.backdrop = createBackdrop(def, this.seed);
    this.group.add(this.backdrop);

    // ── Route markers, particles, tracks, weather ──────────────────────────
    this.routeVisuals = new RouteVisuals(scene, this.route, def);
    this.particles = new ParticleSystem(scene, PARTICLE_COUNTS[settings.particles] || 950);
    this.tracks = new TireTracks(scene, def.dust.tracks, 1300);
    this.weather = def.weather ? new WeatherSystem(scene, def.weather) : null;
    this.mist = def.mist ? new MistLayer(this.field, def, this.seed) : null;
    if (this.mist) this.group.add(this.mist.mesh);
    this.elapsed = 0;
    this._tmpV = new THREE.Vector3();
    this._tmpFocus = new THREE.Vector3();

    // Initial shadow placement.
    const st = this.route.start;
    this.updateSun(this._tmpFocus.set(st.x, st.h, st.z));
  }

  _buildTerrainMesh() {
    if (this.terrain) {
      this.group.remove(this.terrain);
      this.terrain.geometry.dispose();
      this.terrain.material.dispose();
    }
    const segments = TERRAIN_SEGMENTS[this.settings.terrainDetail] || 224;
    const mesh = buildTerrainMesh(this.field, this.route, this.def, segments, this.renderer);
    const shadowsOn = this.settings.shadows && this.settings.shadows !== 'off';
    mesh.castShadow = !!shadowsOn && (this.settings.shadows === 'ultra' || this.settings.shadows === 'high');
    this.terrain = mesh;
    this.group.add(mesh);
  }

  _configureSun() {
    const cfg = SHADOW_CFG[this.settings.shadows] || SHADOW_CFG.high;
    const on = this.settings.shadows && this.settings.shadows !== 'off';
    const sun = this.sun;
    sun.castShadow = on;
    sun.shadow.mapSize.set(cfg.size, cfg.size);
    if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; }
    const cam = sun.shadow.camera;
    cam.left = -cfg.bound; cam.right = cfg.bound; cam.top = cfg.bound; cam.bottom = -cfg.bound;
    cam.near = 15; cam.far = 260;
    cam.updateProjectionMatrix();
    sun.shadow.bias = -0.00032;
    sun.shadow.normalBias = 0.045;
    sun.shadow.radius = 1.2;
    this._shadowBound = cfg.bound;
  }

  // Call after changing shadow-related settings (live update, no rebuild).
  refreshShadowSettings() {
    this._configureSun();
  }

  updateSun(focus) {
    const sun = this.sun;
    const r = this.route;
    const h = focus.y !== undefined ? focus.y : this.field.heightAt(focus.x, focus.z);
    const b = this._shadowBound;
    const snap = sun.shadow.mapSize.x ? (2 * b) / sun.shadow.mapSize.x : 0.05;
    const fx = Math.round(focus.x / snap) * snap;
    const fz = Math.round(focus.z / snap) * snap;
    const fy = Math.round(h / snap) * snap;
    sun.target.position.set(fx, fy, fz);
    sun.position.set(fx + this.sunDir.x * 115, fy + this.sunDir.y * 115, fz + this.sunDir.z * 115);
    sun.target.updateMatrixWorld();
    sun.updateMatrixWorld();
  }

  applyViewDistance(pct = 100) {
    const base = this.def.sky.fogDensity;
    if (this.scene.fog) this.scene.fog.density = base * (100 / clamp(pct, 60, 140));
  }

  setRouteState(state) {
    this.routeVisuals.update(0, this.elapsed, state);
  }

  update(dt, camera) {
    this.elapsed += dt;
    this.sky.update(dt, camera);
    if (this.fluid) this.fluid.update(dt, camera);
    if (this.decor) this.decor.windUniform.value = this.elapsed;
    if (this.weather) this.weather.update(dt, camera);
    if (this.mist) this.mist.update(dt, camera);
    // Lava glow flicker.
    if (this.lavaLight) {
      this.lavaLight.intensity = 260 + 40 * Math.sin(this.elapsed * 2.1) + 20 * Math.sin(this.elapsed * 5.7);
      this.lavaLight2.intensity = 70 + 14 * Math.sin(this.elapsed * 3.3 + 1.2);
    }
  }

  setViewport(w, h, pixelRatio) {
    this.particles.setViewport(h, pixelRatio);
    if (this.weather) this.weather.setViewport(h, pixelRatio);
  }

  dispose() {
    const scene = this.scene;
    if (this.routeVisuals) this.routeVisuals.dispose();
    if (this.particles) this.particles.dispose();
    if (this.tracks) this.tracks.dispose();
    if (this.weather) this.weather.dispose();
    if (this.mist) this.mist.dispose();
    this.group.traverse((o) => {
      if (o.isMesh || o.isPoints || o.isLine || o.isLineSegments) {
        // Geometry may be shared across instanced meshes; disposing per mesh is safe (double dispose ignored).
        if (o.geometry) o.geometry.dispose();
        if (o.material) {
          const mats = Array.isArray(o.material) ? o.material : [o.material];
          for (const m of mats) { if (m && m.dispose && !m.userData?.keep) m.dispose(); }
        }
      }
    });
    scene.remove(this.group);
    if (this.heightTex) this.heightTex.dispose();
    if (this.sun?.shadow?.map) { this.sun.shadow.map.dispose(); this.sun.shadow.map = null; }
    this.sky.dispose();
    if (scene.fog) scene.fog = null;
    scene.environment = null;
    // Shared cached detail textures/materials are intentionally retained for quick terrain switching.
  }
}
