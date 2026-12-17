import * as THREE from 'three';

// GPU-sprite particle pool (dust, mud, splashes, smoke, sparks, confetti) and
// lightweight ambient weather (rain, embers, motes, blowing sand).

const PARTICLE_VERT = /* glsl */`
attribute vec3 aColor;
attribute float aSize;
attribute float aAlpha;
varying vec3 vColor;
varying float vAlpha;
uniform float uScale;
void main() {
  vColor = aColor;
  vAlpha = aAlpha;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = clamp(aSize * uScale / max(0.35, -mv.z), 0.0, 420.0);
  gl_Position = projectionMatrix * mv;
}`;

const PARTICLE_FRAG = /* glsl */`
precision highp float;
varying vec3 vColor;
varying float vAlpha;
void main() {
  vec2 c = gl_PointCoord - 0.5;
  float d = length(c);
  if (d > 0.5) discard;
  float a = smoothstep(0.5, 0.08, d);
  a *= a;
  gl_FragColor = vec4(vColor, a * vAlpha);
}`;

export class ParticleSystem {
  constructor(scene, maxParticles = 900) {
    this.max = maxParticles;
    this.cursor = 0;
    this.pos = new Float32Array(maxParticles * 3);
    this.col = new Float32Array(maxParticles * 3);
    this.size = new Float32Array(maxParticles);
    this.alpha = new Float32Array(maxParticles);
    // CPU-side simulation state
    this.p = {
      px: new Float32Array(maxParticles), py: new Float32Array(maxParticles), pz: new Float32Array(maxParticles),
      vx: new Float32Array(maxParticles), vy: new Float32Array(maxParticles), vz: new Float32Array(maxParticles),
      life: new Float32Array(maxParticles), maxLife: new Float32Array(maxParticles),
      s0: new Float32Array(maxParticles), s1: new Float32Array(maxParticles),
      a0: new Float32Array(maxParticles), r: new Float32Array(maxParticles),
      g: new Float32Array(maxParticles), b: new Float32Array(maxParticles),
      grav: new Float32Array(maxParticles), drag: new Float32Array(maxParticles),
      buoy: new Float32Array(maxParticles), fadeIn: new Float32Array(maxParticles),
      swirl: new Float32Array(maxParticles),
    };
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aColor', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aAlpha', new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage));
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 100000);
    this.uniforms = { uScale: { value: 800 } };
    this.material = new THREE.ShaderMaterial({
      uniforms: this.uniforms, vertexShader: PARTICLE_VERT, fragmentShader: PARTICLE_FRAG,
      transparent: true, depthWrite: false, depthTest: true, fog: false,
      blending: THREE.NormalBlending,
    });
    this.points = new THREE.Points(geo, this.material);
    this.points.frustumCulled = false;
    this.points.renderOrder = 5;
    this.points.name = 'particles';
    scene.add(this.points);
    this._c = new THREE.Color();
  }

  setViewport(heightPx, pixelRatio) {
    this.uniforms.uScale.value = heightPx * pixelRatio * 0.5;
  }

  // opts: {x,y,z, vx,vy,vz, life, size, sizeEnd, color (hex or Color), alpha, gravity, drag, buoy, swirl, fadeIn}
  emit(o) {
    const i = this.cursor;
    this.cursor = (this.cursor + 1) % this.max;
    const p = this.p;
    p.px[i] = o.x; p.py[i] = o.y; p.pz[i] = o.z;
    p.vx[i] = o.vx || 0; p.vy[i] = o.vy || 0; p.vz[i] = o.vz || 0;
    p.life[i] = 0;
    p.maxLife[i] = o.life || 1;
    p.s0[i] = o.size || 0.5; p.s1[i] = o.sizeEnd ?? (o.size || 0.5) * 1.8;
    p.a0[i] = o.alpha ?? 0.5;
    const c = typeof o.color === 'string' ? this._c.set(o.color) : (o.color || this._c.set('#ffffff'));
    p.r[i] = c.r; p.g[i] = c.g; p.b[i] = c.b;
    p.grav[i] = o.gravity ?? 0; p.drag[i] = o.drag ?? 1.2;
    p.buoy[i] = o.buoy ?? 0; p.fadeIn[i] = o.fadeIn ?? 0.08; p.swirl[i] = o.swirl ?? 0;
    return i;
  }

  burst(o, count, speedMin, speedMax, lifeMin, lifeMax, sizeMin, sizeMax) {
    for (let k = 0; k < count; k++) {
      const a = Math.random() * Math.PI * 2;
      const e = Math.random() * 0.9;
      const sp = speedMin + Math.random() * (speedMax - speedMin);
      this.emit({
        ...o,
        x: (o.x || 0) + Math.cos(a) * (o.spread || 0.3) * Math.random(),
        y: (o.y || 0) + Math.random() * (o.spreadY || 0.2),
        z: (o.z || 0) + Math.sin(a) * (o.spread || 0.3) * Math.random(),
        vx: (o.vx || 0) + Math.cos(a) * sp, vy: (o.vy || 0) + e * sp, vz: (o.vz || 0) + Math.sin(a) * sp,
        life: lifeMin + Math.random() * (lifeMax - lifeMin),
        size: sizeMin + Math.random() * (sizeMax - sizeMin),
        sizeEnd: (sizeMin + Math.random() * (sizeMax - sizeMin)) * (o.grow ?? 2.2),
      });
    }
  }

  update(dt) {
    const p = this.p;
    const n = this.max;
    for (let i = 0; i < n; i++) {
      if (p.maxLife[i] <= 0) continue;
      p.life[i] += dt;
      const t = p.life[i] / p.maxLife[i];
      if (t >= 1) {
        p.maxLife[i] = 0; this.alpha[i] = 0; this.size[i] = 0;
        continue;
      }
      const dr = Math.exp(-p.drag[i] * dt);
      p.vx[i] *= dr; p.vz[i] *= dr;
      p.vy[i] = p.vy[i] * Math.exp(-p.drag[i] * 0.6 * dt) + (p.buoy[i] - p.grav[i]) * dt;
      if (p.swirl[i] > 0) {
        p.vx[i] += Math.sin(p.life[i] * 2.3 + i) * p.swirl[i] * dt;
        p.vz[i] += Math.cos(p.life[i] * 1.9 + i * 0.7) * p.swirl[i] * dt;
      }
      p.px[i] += p.vx[i] * dt; p.py[i] += p.vy[i] * dt; p.pz[i] += p.vz[i] * dt;
      this.pos[i * 3] = p.px[i]; this.pos[i * 3 + 1] = p.py[i]; this.pos[i * 3 + 2] = p.pz[i];
      this.col[i * 3] = p.r[i]; this.col[i * 3 + 1] = p.g[i]; this.col[i * 3 + 2] = p.b[i];
      const fi = p.fadeIn[i];
      const fade = (t < fi ? t / fi : 1) * (1 - Math.pow(t, 1.5));
      this.alpha[i] = p.a0[i] * fade;
      this.size[i] = p.s0[i] + (p.s1[i] - p.s0[i]) * Math.sqrt(t);
    }
    const g = this.points.geometry;
    g.attributes.position.needsUpdate = true;
    g.attributes.aColor.needsUpdate = true;
    g.attributes.aSize.needsUpdate = true;
    g.attributes.aAlpha.needsUpdate = true;
  }

  clear() {
    this.p.maxLife.fill(0);
    this.alpha.fill(0);
    this.size.fill(0);
    const g = this.points.geometry;
    g.attributes.aAlpha.needsUpdate = true;
    g.attributes.aSize.needsUpdate = true;
  }

  dispose() {
    this.points.removeFromParent();
    this.points.geometry.dispose();
    this.material.dispose();
  }
}

// ── Ambient weather ──────────────────────────────────────────────────────────
const WEATHER_POINT_VERT = /* glsl */`
attribute float aSize; attribute float aAlpha; attribute vec3 aColor;
varying float vAlpha; varying vec3 vColor;
uniform float uScale;
void main() {
  vAlpha = aAlpha; vColor = aColor;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = clamp(aSize * uScale / max(0.4, -mv.z), 0.0, 64.0);
  gl_Position = projectionMatrix * mv;
}`;
const WEATHER_POINT_FRAG = /* glsl */`
precision highp float;
varying float vAlpha; varying vec3 vColor;
void main() {
  vec2 c = gl_PointCoord - 0.5; float d = length(c);
  if (d > 0.5) discard;
  float a = smoothstep(0.5, 0.05, d);
  gl_FragColor = vec4(vColor, a * vAlpha);
}`;

export class WeatherSystem {
  constructor(scene, type, palette) {
    this.type = type;
    this.scene = scene;
    this.group = new THREE.Group();
    this.group.name = 'weather';
    this.group.frustumCulled = false;
    scene.add(this.group);
    this.rng = Math.random;
    if (type === 'rain') this._initRain();
    else if (type === 'embers') this._initPoints('embers', 220, palette);
    else if (type === 'motes') this._initPoints('motes', 130, palette);
    else if (type === 'sand' || type === 'dust') this._initPoints('sand', 150, palette);
  }

  _initRain() {
    const N = 850;
    this.count = N;
    this.box = { w: 70, h: 32, d: 70 };
    this.drops = new Float32Array(N * 5); // x,y,z offset, speed, length
    const pos = new Float32Array(N * 6);
    const col = new Float32Array(N * 6);
    for (let i = 0; i < N; i++) {
      this.drops[i * 5] = (Math.random() - 0.5) * this.box.w;
      this.drops[i * 5 + 1] = Math.random() * this.box.h;
      this.drops[i * 5 + 2] = (Math.random() - 0.5) * this.box.d;
      this.drops[i * 5 + 3] = 24 + Math.random() * 14;
      this.drops[i * 5 + 4] = 0.7 + Math.random() * 0.9;
      for (let k = 0; k < 6; k++) { col[i * 6 + k] = k % 3 === 0 ? 0.72 : k % 3 === 1 ? 0.82 : 0.86; }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 100000);
    const mat = new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.26, depthWrite: false, fog: false });
    this.rain = new THREE.LineSegments(geo, mat);
    this.rain.frustumCulled = false;
    this.rain.renderOrder = 4;
    this.group.add(this.rain);
  }

  _initPoints(mode, N, palette) {
    this.mode = mode;
    this.count = N;
    this.box = mode === 'embers' ? { w: 46, h: 15, d: 46 } : mode === 'sand' ? { w: 60, h: 14, d: 60 } : { w: 50, h: 14, d: 50 };
    this.pts = new Float32Array(N * 5); // x,y,z offset, speed, phase
    this.pos = new Float32Array(N * 3);
    this.col = new Float32Array(N * 3);
    this.size = new Float32Array(N);
    this.alpha = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      this.pts[i * 5] = (Math.random() - 0.5) * this.box.w;
      this.pts[i * 5 + 1] = Math.random() * this.box.h;
      this.pts[i * 5 + 2] = (Math.random() - 0.5) * this.box.d;
      this.pts[i * 5 + 3] = mode === 'embers' ? 1.2 + Math.random() * 2.6 : mode === 'sand' ? 5 + Math.random() * 7 : 0.25 + Math.random() * 0.6;
      this.pts[i * 5 + 4] = Math.random() * Math.PI * 2;
      let c;
      if (mode === 'embers') c = i % 3 === 0 ? [1.0, 0.72, 0.32] : [1.0, 0.36, 0.1];
      else if (mode === 'sand') c = [0.92, 0.8, 0.6];
      else c = [0.96, 0.95, 0.82];
      this.col[i * 3] = c[0]; this.col[i * 3 + 1] = c[1]; this.col[i * 3 + 2] = c[2];
      this.size[i] = mode === 'embers' ? 0.09 + Math.random() * 0.13 : mode === 'sand' ? 0.05 + Math.random() * 0.06 : 0.06 + Math.random() * 0.07;
      this.alpha[i] = mode === 'embers' ? 0.8 : mode === 'sand' ? 0.28 : 0.35;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aColor', new THREE.BufferAttribute(this.col, 3));
    geo.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1));
    geo.setAttribute('aAlpha', new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage));
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 100000);
    this.uniforms = { uScale: { value: 800 } };
    this.material = new THREE.ShaderMaterial({
      uniforms: this.uniforms, vertexShader: WEATHER_POINT_VERT, fragmentShader: WEATHER_POINT_FRAG,
      transparent: true, depthWrite: false, fog: false,
      blending: mode === 'embers' ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
    this.points = new THREE.Points(geo, this.material);
    this.points.frustumCulled = false;
    this.points.renderOrder = 4;
    this.group.add(this.points);
    this.time = 0;
  }

  update(dt, camera) {
    const cx = camera.position.x, cy = camera.position.y, cz = camera.position.z;
    if (this.type === 'rain') {
      const { drops, count, box } = this;
      const pos = this.rain.geometry.attributes.position.array;
      for (let i = 0; i < count; i++) {
        const o = i * 5;
        drops[o + 1] -= drops[o + 3] * dt;
        drops[o] -= 2.2 * dt;
        if (drops[o + 1] < -2) { drops[o + 1] += box.h; }
        if (drops[o] < -box.w / 2) drops[o] += box.w;
        const wx = cx + drops[o], wy = cy - 6 + drops[o + 1], wz = cz + drops[o + 2];
        const k = i * 6;
        pos[k] = wx; pos[k + 1] = wy; pos[k + 2] = wz;
        pos[k + 3] = wx - 0.12; pos[k + 4] = wy + drops[o + 4]; pos[k + 5] = wz - 0.02;
      }
      this.rain.geometry.attributes.position.needsUpdate = true;
      return;
    }
    this.time += dt;
    const { pts, count, box, mode } = this;
    const pos = this.pos;
    for (let i = 0; i < count; i++) {
      const o = i * 5;
      const ph = pts[o + 4];
      if (mode === 'embers') {
        pts[o + 1] += pts[o + 3] * dt;
        pts[o] += Math.sin(this.time * 1.3 + ph) * 0.8 * dt + 0.6 * dt;
        pts[o + 2] += Math.cos(this.time * 1.1 + ph * 1.7) * 0.6 * dt;
        if (pts[o + 1] > box.h) { pts[o + 1] -= box.h; pts[o] = (Math.random() - 0.5) * box.w; pts[o + 2] = (Math.random() - 0.5) * box.d; }
        if (pts[o] > box.w / 2) pts[o] -= box.w;
        this.alpha[i] = 0.45 + 0.5 * Math.abs(Math.sin(this.time * 3.1 + ph * 5.0));
      } else if (mode === 'sand') {
        pts[o] += pts[o + 3] * dt;
        pts[o + 1] += Math.sin(this.time * 1.6 + ph) * 0.5 * dt;
        if (pts[o] > box.w / 2) { pts[o] -= box.w; pts[o + 1] = Math.random() * box.h; pts[o + 2] = (Math.random() - 0.5) * box.d; }
        this.alpha[i] = 0.12 + 0.22 * Math.max(0, Math.sin(this.time * 1.2 + ph));
      } else {
        pts[o] += Math.sin(this.time * 0.4 + ph) * 0.35 * dt + 0.2 * dt;
        pts[o + 1] += Math.sin(this.time * 0.6 + ph * 2.0) * 0.22 * dt + 0.08 * dt;
        pts[o + 2] += Math.cos(this.time * 0.35 + ph) * 0.3 * dt;
        if (pts[o + 1] > box.h) pts[o + 1] = 0;
        if (pts[o] > box.w / 2) pts[o] -= box.w;
        this.alpha[i] = 0.18 + 0.25 * Math.max(0, Math.sin(this.time * 0.9 + ph * 3.0));
      }
      pos[i * 3] = cx + pts[o]; pos[i * 3 + 1] = cy - 3 + pts[o + 1]; pos[i * 3 + 2] = cz + pts[o + 2];
    }
    const g = this.points.geometry;
    g.attributes.position.needsUpdate = true;
    if (mode !== 'sand') g.attributes.aAlpha.needsUpdate = true;
    else g.attributes.aAlpha.needsUpdate = true;
  }

  setViewport(heightPx, pixelRatio) {
    if (this.uniforms) this.uniforms.uScale.value = heightPx * pixelRatio * 0.5;
  }

  dispose() {
    this.group.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
      if (o.material) o.material.dispose();
    });
    this.group.removeFromParent();
  }
}
