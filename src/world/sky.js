import * as THREE from 'three';

const SKY_VERT = /* glsl */`
varying vec3 vDir;
void main() {
  vDir = normalize(position);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const SKY_FRAG = /* glsl */`
precision highp float;
varying vec3 vDir;
uniform vec3 uZenith, uMid, uHorizon, uSunColor, uFogColor;
uniform vec3 uCloudLight, uCloudShadow;
uniform vec3 uSunDir;
uniform float uCloudCover, uCloudSharp, uCloudSpeed, uCloudScale, uTime, uStars;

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
float fbm(vec2 p) {
  float s = 0.0, a = 0.5;
  for (int i = 0; i < 5; i++) { s += a * vnoise(p); p = p * 2.03 + vec2(17.1, 9.2); a *= 0.5; }
  return s;
}

void main() {
  vec3 dir = normalize(vDir);
  float h = clamp(dir.y, -1.0, 1.0);
  vec3 col = mix(uHorizon, uMid, smoothstep(0.0, 0.22, h));
  col = mix(col, uZenith, smoothstep(0.10, 0.78, h));
  if (h < 0.0) col = mix(uHorizon, uFogColor, clamp(-h * 5.0, 0.0, 1.0));

  // Soft horizon haze melts the sky into the fog colour above distant ridges.
  float haze = exp(-max(h, 0.0) * 11.0);
  col = mix(col, uFogColor, haze * 0.26);

  // Sun disc + atmospheric glow.
  float sd = max(dot(dir, uSunDir), 0.0);
  float sunDisc = smoothstep(0.99955, 0.99985, sd);
  col += uSunColor * (sunDisc * 14.0 + pow(sd, 180.0) * 1.6 + pow(sd, 14.0) * 0.32 + pow(sd, 3.0) * 0.10);

  // Faint crepuscular rays fanning around the sun.
  if (dir.y > -0.05) {
    float az = atan(dir.x, dir.z);
    float rayN = vnoise(vec2(az * 7.0 + 3.0, 1.3 + dir.y * 2.0)) * 0.6 + vnoise(vec2(az * 19.0 - 4.0, 7.1)) * 0.4;
    col += uSunColor * rayN * rayN * (pow(sd, 5.0) * 0.20 + pow(sd, 26.0) * 0.30);
  }

  // Clouds projected on an imaginary dome plane.
  float cloudMix = 0.0;
  if (dir.y > 0.004) {
    vec2 p = dir.xz / (dir.y + 0.16) * (0.55 * uCloudScale);
    p += vec2(uTime * uCloudSpeed, uTime * uCloudSpeed * 0.32);
    float n = fbm(p * 1.35 + 3.1);
    float detail = fbm(p * 4.1 + vec2(uTime * uCloudSpeed * 2.0, 1.7));
    float c = n + (detail - 0.5) * 0.22;
    float thr = mix(0.74, 0.16, uCloudCover);
    float soft = mix(0.2, 0.055, uCloudSharp);
    float mask = smoothstep(thr - soft, thr + soft, c);
    mask *= smoothstep(0.006, 0.15, dir.y);
    float lit = smoothstep(thr, thr + 0.28, c + detail * 0.1);
    vec3 cloudCol = mix(uCloudShadow, uCloudLight, lit);
    cloudCol += uSunColor * (pow(sd, 6.0) * 0.25 + pow(sd, 40.0) * 0.5) * (1.0 - lit * 0.5);
    cloudMix = mask * mix(0.82, 0.97, uCloudCover);
    col = mix(col, cloudCol, cloudMix);
    // High, stretched cirrus streaks add depth above the main cloud deck.
    vec2 cp = p * vec2(0.5, 1.35) + vec2(6.3, uTime * uCloudSpeed * 0.25);
    float cir = fbm(cp * 0.9 + 2.0);
    float cirrus = smoothstep(0.52, 0.86, cir) * (0.35 + 0.55 * uCloudCover) * smoothstep(0.02, 0.22, dir.y);
    col = mix(col, uCloudLight, cirrus * 0.42 * (1.0 - cloudMix));
  }

  // Stars (dusk / night biomes).
  if (uStars > 0.001) {
    vec2 sp = vec2(atan(dir.z, dir.x) * 34.0, asin(clamp(dir.y, -1.0, 1.0)) * 34.0);
    vec2 si = floor(sp), sf = fract(sp);
    float rnd = hash21(si + 0.31);
    vec2 center = vec2(0.3 + 0.4 * hash21(si + 3.7), 0.3 + 0.4 * hash21(si + 9.1));
    float d = length(sf - center);
    float twinkle = 0.6 + 0.4 * sin(uTime * 2.2 + rnd * 90.0);
    float star = smoothstep(0.085, 0.0, d) * step(0.8, rnd) * twinkle;
    vec3 starCol = mix(vec3(0.75, 0.84, 1.0), vec3(1.0, 0.88, 0.72), hash21(si + 21.0));
    col += starCol * star * uStars * 1.8 * (1.0 - cloudMix) * smoothstep(0.02, 0.22, dir.y);
  }

  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export class SkyDome {
  constructor(cfg) {
    const c = (hex) => new THREE.Color(hex);
    const norm = new THREE.Vector3(...cfg.sunDir).normalize();
    this.uniforms = {
      uZenith: { value: c(cfg.zenith) },
      uMid: { value: c(cfg.mid) },
      uHorizon: { value: c(cfg.horizon) },
      uSunColor: { value: c(cfg.sunColor) },
      uFogColor: { value: c(cfg.fogColor) },
      uSunDir: { value: norm },
      uCloudLight: { value: c(cfg.clouds.light) },
      uCloudShadow: { value: c(cfg.clouds.shadow) },
      uCloudCover: { value: cfg.clouds.cover },
      uCloudSharp: { value: cfg.clouds.sharpness },
      uCloudSpeed: { value: cfg.clouds.speed },
      uCloudScale: { value: cfg.clouds.scale },
      uStars: { value: cfg.stars || 0 },
      uTime: { value: 0 },
    };
    this.material = new THREE.ShaderMaterial({
      uniforms: this.uniforms, vertexShader: SKY_VERT, fragmentShader: SKY_FRAG,
      side: THREE.BackSide, depthWrite: false, depthTest: false, fog: false,
    });
    this.mesh = new THREE.Mesh(new THREE.SphereGeometry(3, 40, 24), this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -1000;
    this.mesh.matrixAutoUpdate = true;
    this.sunDir = norm;
  }
  update(dt, camera) {
    this.uniforms.uTime.value += dt;
    this.mesh.position.copy(camera.position);
  }
  dispose() {
    this.mesh.geometry.dispose();
    this.material.dispose();
  }
}

// Build a PMREM environment probe from the biome sky so paint, glass and water
// pick up biome-matched reflections without loading any HDRI files.
export function buildEnvironmentMap(renderer, def) {
  const skyCfg = def.sky;
  const envScene = new THREE.Scene();
  const sky = new SkyDome(skyCfg);
  sky.mesh.scale.setScalar(14);
  // Freeze clouds/stars for a stable reflection probe.
  sky.uniforms.uTime.value = 3.0;
  envScene.add(sky.mesh);
  const groundMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(skyCfg.hemiGround), side: THREE.DoubleSide });
  const ground = new THREE.Mesh(new THREE.CircleGeometry(120, 24), groundMat);
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -4;
  envScene.add(ground);
  // A soft key panel opposite the sun adds readable specular highlights on bodywork.
  const panel = new THREE.Mesh(
    new THREE.SphereGeometry(4, 12, 8),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(skyCfg.hemiSky).multiplyScalar(2.0) })
  );
  panel.position.set(-sky.sunDir.x * 30, 28, -sky.sunDir.z * 30);
  envScene.add(panel);

  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileCubemapShader();
  const rt = pmrem.fromScene(envScene, 0.04, 0.1, 200);
  pmrem.dispose();
  sky.material.dispose();
  sky.mesh.geometry.dispose();
  ground.geometry.dispose(); groundMat.dispose();
  panel.geometry.dispose(); panel.material.dispose();
  return rt.texture;
}
