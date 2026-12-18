import * as THREE from 'three';
import { WORLD_HALF, WORLD_SIZE } from '../game/terrains.js';

// Animated water / mud / lava surface. Uses a GPU heightfield texture of the
// terrain to clip the plane to real basins, fade transparency by depth and
// draw shoreline foam where fluid meets land.

const FLUID_VERT = /* glsl */`
varying vec3 vWorld;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorld = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;

const FLUID_FRAG = /* glsl */`
precision highp float;
varying vec3 vWorld;
uniform float uTime, uHalf, uLevel, uOpacity, uWaveScale, uFlowSpeed, uReflectivity, uRoughness, uEmissive, uFogDensity, uRain;
uniform vec3 uCamPos, uShallow, uDeep, uFoam, uSunDir, uSunColor, uZenith, uMid, uHorizon, uFogColor;
uniform sampler2D uHeightTex;

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash21(i), b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0)), d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}
float fbm3(vec2 p) {
  float s = 0.0, a = 0.5;
  for (int i = 0; i < 3; i++) { s += a * vnoise(p); p = p * 2.07 + vec2(11.3, 7.1); a *= 0.5; }
  return s / 0.875;
}
float rainRing(vec2 p, float t) {
  vec2 cell = floor(p);
  vec2 f = fract(p) - 0.5;
  float rnd = hash21(cell);
  float tt = fract(t * (0.33 + 0.33 * rnd) + rnd * 7.0);
  vec2 c = (vec2(hash21(cell + 3.1), hash21(cell + 7.7)) - 0.5) * 0.5;
  float d = length(f - c);
  float r = tt * 0.46;
  return smoothstep(0.05, 0.0, abs(d - r)) * (1.0 - tt) * (1.0 - tt);
}
float waveH(vec2 p, float t) {
  float h = 0.0;
  h += sin(p.x * 1.15 + p.y * 0.62 + t * 1.05);
  h += 0.55 * sin(p.x * -0.83 + p.y * 1.47 - t * 0.9 + 1.7);
  h += 0.26 * sin(p.x * 2.6 - p.y * 2.15 + t * 1.9 + 0.3);
  h += 0.12 * sin(p.x * 5.1 + p.y * 4.3 - t * 2.6);
  h += 0.55 * (vnoise(p * 1.1 + vec2(t * 0.22, -t * 0.17)) - 0.5);
  return h;
}

void main() {
  vec2 uv = (vWorld.xz + vec2(uHalf)) / (2.0 * uHalf);
  float ground = texture2D(uHeightTex, uv).r;
  float depth = uLevel - ground;
  if (depth <= 0.003) discard;
  if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) discard;

  bool lava = uEmissive > 0.01;
  vec3 V = normalize(uCamPos - vWorld);
  vec3 col;
  float alpha;

  if (lava) {
    // Crust plates drifting on bright molten rock.
    float n1 = fbm3(vWorld.xz * 0.55 + vec2(uTime * 0.055, -uTime * 0.032));
    float n2 = fbm3(vWorld.xz * 1.65 - vec2(uTime * 0.085, uTime * 0.04) + 5.0);
    float crust = smoothstep(0.50, 0.68, n1 + (n2 - 0.5) * 0.4);
    float shore = 1.0 - smoothstep(0.0, 0.55, depth);
    crust = clamp(crust + shore * 0.3, 0.0, 1.0);
    float heat = 1.0 - crust;
    vec3 hot = mix(uDeep, uShallow, clamp(heat * (0.55 + 0.45 * smoothstep(0.0, 1.1, depth)) + 0.1, 0.0, 1.0));
    hot = mix(hot, vec3(1.0, 0.82, 0.38), pow(heat, 3.5) * 0.35);
    float pulse = 0.9 + 0.1 * sin(uTime * 1.3 + n1 * 12.0);
    vec3 crustCol = mix(uFoam, vec3(0.075, 0.05, 0.055), 0.35 + 0.4 * n2);
    crustCol *= 0.6 + 0.4 * n2;
    col = mix(hot * uEmissive * pulse, crustCol + hot * uEmissive * 0.16, crust);
    alpha = 1.0;
  } else {
    // Ripple normal from finite differences of the wave field.
    vec2 p = vWorld.xz * (0.52 * uWaveScale) + vec2(0.0, uTime * uFlowSpeed * 0.8);
    float t = uTime * (0.65 + uFlowSpeed * 2.2);
    float e = 0.14;
    float h0 = waveH(p, t);
    float hx = waveH(p + vec2(e, 0.0), t);
    float hz = waveH(p + vec2(0.0, e), t);
    float amp = (uOpacity > 0.9 ? 0.055 : 0.085) * (uWaveScale + 0.25);
    vec3 N = normalize(vec3(-(hx - h0) / e * amp, 1.0, -(hz - h0) / e * amp));

    float depthT = 1.0 - exp(-depth * 1.15);
    vec3 base = mix(uShallow, uDeep, depthT);
    // Silt / duckweed blotches in shallow water.
    float scum = smoothstep(0.58, 0.8, fbm3(vWorld.xz * 1.4 + vec2(uTime * 0.03, 0.0)));
    base = mix(base, uFoam, scum * 0.16 * (uOpacity > 0.9 ? 1.2 : 0.5));

    float ndv = max(dot(N, V), 0.0);
    float fres = pow(1.0 - ndv, 5.0);
    float F = mix(0.025, 1.0, fres) * uReflectivity;
    vec3 R = reflect(-V, N);
    vec3 skyRef = mix(uHorizon, uMid, smoothstep(0.0, 0.22, R.y));
    skyRef = mix(skyRef, uZenith, smoothstep(0.16, 0.8, R.y));
    float sunSpec = pow(max(dot(R, uSunDir), 0.0), mix(500.0, 18.0, uRoughness));
    vec3 colr = mix(base, skyRef, clamp(F, 0.0, 0.92));
    colr += uSunColor * sunSpec * (0.55 + 2.2 * (1.0 - uRoughness));

    // Shoreline foam / mud scum line, animated with noise.
    float fn = vnoise(vWorld.xz * 2.4 + vec2(uTime * 0.30, uTime * 0.19)) * 0.6
             + vnoise(vWorld.xz * 6.2 - vec2(uTime * 0.36, 0.0)) * 0.4;
    float band = 1.0 - smoothstep(0.0, 0.24 + 0.08 * fn, depth);
    float foam = smoothstep(0.42, 0.7, fn + band * 0.38) * band;
    colr = mix(colr, uFoam, foam * (uOpacity > 0.9 ? 0.4 : 0.82));

    // Tiny sparkle glints.
    float glint = pow(vnoise(vWorld.xz * 17.0 + uTime * 0.7), 8.0);
    colr += uSunColor * glint * 0.3 * uReflectivity * (1.0 - depthT * 0.5);

    // Raindrop ripple rings spreading across wet water and mud.
    if (uRain > 0.01) {
      float rip = rainRing(vWorld.xz * 1.35, uTime) + 0.65 * rainRing(vWorld.xz * 2.7 + 11.3, uTime * 1.27);
      rip = clamp(rip, 0.0, 1.0) * uRain * (1.0 - smoothstep(38.0, 74.0, length(uCamPos - vWorld)));
      colr += (uSunColor * 0.22 + vec3(0.32, 0.34, 0.36)) * rip * 0.46;
      alpha = max(alpha, rip * 0.42);
    }

    col = colr;
    alpha = mix(0.66, uOpacity, smoothstep(0.0, 0.42, depth));
    alpha = max(alpha, foam * 0.85);
  }

  // Distance fog (exp²) to melt into the horizon.
  float d = length(uCamPos - vWorld);
  float fogF = 1.0 - exp(-uFogDensity * uFogDensity * d * d);
  col = mix(col, uFogColor, clamp(fogF, 0.0, 1.0));

  gl_FragColor = vec4(col, alpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export function createHeightTexture(field, res = 256) {
  const { grid, n } = field.buildHeightGrid(res);
  const data = new Uint16Array(n * n);
  for (let i = 0; i < data.length; i++) data[i] = THREE.DataUtils.toHalfFloat(grid[i]);
  const tex = new THREE.DataTexture(data, n, n, THREE.RedFormat, THREE.HalfFloatType);
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}

export class FluidPlane {
  constructor(field, def, skyUniforms, heightTex) {
    const f = def.fluid;
    const sky = def.sky;
    this.type = f.type;
    const uniforms = {
      uTime: { value: 0 },
      uHalf: { value: WORLD_HALF },
      uLevel: { value: f.level },
      uOpacity: { value: f.opacity },
      uWaveScale: { value: f.waveScale },
      uFlowSpeed: { value: f.flowSpeed },
      uReflectivity: { value: f.reflectivity },
      uRoughness: { value: f.roughness },
      uEmissive: { value: f.emissive || 0 },
      uRain: { value: def.weather === 'rain' ? 1.0 : 0.0 },
      uFogDensity: { value: sky.fogDensity },
      uCamPos: { value: new THREE.Vector3() },
      uShallow: { value: new THREE.Color(f.shallow) },
      uDeep: { value: new THREE.Color(f.deep) },
      uFoam: { value: new THREE.Color(f.foam) },
      uSunDir: { value: new THREE.Vector3(...sky.sunDir).normalize() },
      uSunColor: { value: new THREE.Color(sky.sunColor) },
      uZenith: { value: new THREE.Color(sky.zenith) },
      uMid: { value: new THREE.Color(sky.mid) },
      uHorizon: { value: new THREE.Color(sky.horizon) },
      uFogColor: { value: new THREE.Color(sky.fogColor) },
      uHeightTex: { value: heightTex },
    };
    this.uniforms = uniforms;
    this.material = new THREE.ShaderMaterial({
      uniforms, vertexShader: FLUID_VERT, fragmentShader: FLUID_FRAG,
      transparent: f.type !== 'lava', depthWrite: f.type === 'lava', fog: false,
      polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
    });
    const geo = new THREE.PlaneGeometry(WORLD_SIZE, WORLD_SIZE, 1, 1);
    geo.rotateX(-Math.PI / 2);
    this.mesh = new THREE.Mesh(geo, this.material);
    this.mesh.position.y = f.level;
    this.mesh.renderOrder = f.type === 'lava' ? 1 : 2;
    this.mesh.receiveShadow = false;
    this.mesh.frustumCulled = false;
  }
  update(dt, camera) {
    this.uniforms.uTime.value += dt;
    this.uniforms.uCamPos.value.copy(camera.position);
  }
  dispose() {
    this.mesh.geometry.dispose();
    this.material.dispose();
  }
}
