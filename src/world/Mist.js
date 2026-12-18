import * as THREE from 'three';
import { mulberry32, randRange } from '../core/util.js';

// Drifting low-lying mist / haze: a single instanced draw call of soft,
// camera-facing billboards that gather over pools, hollows and slope feet.
// Purely visual — no colliders, no physics, no effect on the simulation.

const MIST_VERT = /* glsl */`
attribute vec3 aCenter;
attribute vec2 aSize;
attribute float aPhase;
attribute float aSpeed;
uniform float uTime;
uniform vec3 uCamPos;
varying vec2 vUv;
varying float vPhase;
varying float vFade;
varying float vDist;

void main() {
  vUv = uv;
  vPhase = aPhase;
  vec3 c = aCenter;
  // Bounded, layered drift so cards wander slowly without ever wrapping visibly.
  c.x += sin(uTime * 0.055 * aSpeed + aPhase * 6.2831) * 9.0 + sin(uTime * 0.021 * aSpeed + aPhase * 17.0) * 5.0;
  c.z += cos(uTime * 0.047 * aSpeed + aPhase * 9.4248) * 7.0;
  c.y += sin(uTime * 0.09 * aSpeed + aPhase * 3.1416) * 0.5;
  vec3 toCam = uCamPos - c;
  float horiz = length(toCam.xz);
  vec3 fwd = horiz > 0.001 ? vec3(toCam.x, 0.0, toCam.z) / horiz : vec3(0.0, 0.0, 1.0);
  vec3 right = normalize(cross(vec3(0.0, 1.0, 0.0), fwd));
  vec3 wp = c + right * position.x * aSize.x + vec3(0.0, 1.0, 0.0) * (position.y + 0.5) * aSize.y;
  vec4 mv = viewMatrix * vec4(wp, 1.0);
  vDist = length(mv.xyz);
  // Never fog up the lens up close; melt away at long range.
  vFade = smoothstep(8.0, 27.0, vDist) * (1.0 - smoothstep(125.0, 230.0, vDist));
  gl_Position = projectionMatrix * mv;
}`;

const MIST_FRAG = /* glsl */`
precision highp float;
uniform float uTime, uOpacity, uFogDensity;
uniform vec3 uColor, uFogColor;
varying vec2 vUv;
varying float vPhase;
varying float vFade;
varying float vDist;

float h21(vec2 p) {
  p = fract(p * vec2(127.1, 311.7));
  p += dot(p, p + 34.7);
  return fract(p.x * p.y);
}
float vn(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h21(i), h21(i + vec2(1.0, 0.0)), f.x), mix(h21(i + vec2(0.0, 1.0)), h21(i + vec2(1.0, 1.0)), f.x), f.y);
}

void main() {
  vec2 p = vUv - vec2(0.5);
  float d = length(p * vec2(1.0, 1.35));
  float body = 1.0 - smoothstep(0.06, 0.5, d);
  float n = vn(vec2(vUv.x * 3.2, vUv.y * 1.7) + vec2(uTime * 0.035 + vPhase * 9.0, vPhase * 5.0));
  float n2 = vn(vUv * vec2(7.0, 3.4) - vec2(uTime * 0.05, vPhase * 3.0));
  float wisp = 0.45 + 0.55 * n + 0.25 * (n2 - 0.5);
  float a = body * wisp * vFade * uOpacity;
  if (a < 0.004) discard;
  float fogF = 1.0 - exp(-uFogDensity * uFogDensity * vDist * vDist);
  vec3 col = mix(uColor, uFogColor, clamp(fogF * 1.1, 0.0, 1.0));
  gl_FragColor = vec4(col, clamp(a, 0.0, 1.0));
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export class MistLayer {
  constructor(field, def, seed) {
    const cfg = def.mist;
    this.uniforms = {
      uTime: { value: 0 },
      uCamPos: { value: new THREE.Vector3() },
      uColor: { value: new THREE.Color(cfg.color) },
      uOpacity: { value: cfg.opacity },
      uFogColor: { value: new THREE.Color(def.sky.fogColor) },
      uFogDensity: { value: def.sky.fogDensity },
    };
    const rng = mulberry32((seed ^ 0x51f7a3) >>> 0);
    const N = cfg.count;
    const centers = new Float32Array(N * 3);
    const sizes = new Float32Array(N * 2);
    const phases = new Float32Array(N);
    const speeds = new Float32Array(N);
    const s = {};
    const fluid = def.fluid;
    let placed = 0;
    for (let attempt = 0; attempt < N * 28 && placed < N; attempt++) {
      const a = rng() * Math.PI * 2;
      const rad = Math.sqrt(rng()) * 112;
      const x = Math.cos(a) * rad, z = Math.sin(a) * rad;
      field.sample(x, z, 0.8, s);
      // Mist gathers low: over pools, hollows and gentle ground, with a little everywhere.
      const low = fluid ? s.h < fluid.level + 2.6 : s.slope < 0.34;
      if (!low && rng() > 0.2) continue;
      const base = Math.max(s.h, fluid ? fluid.level : -1e9);
      const scale = randRange(rng, cfg.size[0], cfg.size[1]);
      centers[placed * 3] = x;
      centers[placed * 3 + 1] = base + randRange(rng, cfg.lift[0], cfg.lift[1]);
      centers[placed * 3 + 2] = z;
      sizes[placed * 2] = scale;
      sizes[placed * 2 + 1] = scale * randRange(rng, 0.26, 0.42);
      phases[placed] = rng();
      speeds[placed] = 0.55 + rng() * 0.9;
      placed++;
    }
    const base = new THREE.PlaneGeometry(1, 1);
    const geo = new THREE.InstancedBufferGeometry();
    geo.index = base.index;
    geo.setAttribute('position', base.attributes.position);
    geo.setAttribute('uv', base.attributes.uv);
    geo.setAttribute('aCenter', new THREE.InstancedBufferAttribute(centers.subarray(0, placed * 3), 3));
    geo.setAttribute('aSize', new THREE.InstancedBufferAttribute(sizes.subarray(0, placed * 2), 2));
    geo.setAttribute('aPhase', new THREE.InstancedBufferAttribute(phases.subarray(0, placed), 1));
    geo.setAttribute('aSpeed', new THREE.InstancedBufferAttribute(speeds.subarray(0, placed), 1));
    geo.instanceCount = placed;
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e5);
    this.count = placed;
    this.material = new THREE.ShaderMaterial({
      uniforms: this.uniforms, vertexShader: MIST_VERT, fragmentShader: MIST_FRAG,
      transparent: true, depthWrite: false, depthTest: true, fog: false,
    });
    this.mesh = new THREE.Mesh(geo, this.material);
    this.mesh.name = 'mist';
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 3;
  }

  update(dt, camera) {
    this.uniforms.uTime.value += dt;
    this.uniforms.uCamPos.value.copy(camera.position);
  }

  dispose() {
    this.mesh.geometry.dispose();
    this.material.dispose();
    this.mesh.removeFromParent();
  }
}
