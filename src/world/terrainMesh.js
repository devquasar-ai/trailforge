import * as THREE from 'three';
import { getDetailTextures } from './detailTextures.js';

// Builds the visible terrain mesh from the analytic field: smooth normals,
// vertex colours (biome palette + baked dirt trail), seamless detail maps.

const BIOME_TUNING = {
  pine: { tile: 6.5, normal: 0.7, roughness: 0.94 },
  canyon: { tile: 7.5, normal: 0.8, roughness: 0.93 },
  dune: { tile: 5.2, normal: 1.25, roughness: 0.9 },
  mire: { tile: 6.5, normal: 0.8, roughness: 0.88 },
  cinder: { tile: 6.0, normal: 1.15, roughness: 0.86 },
  stair: { tile: 6.2, normal: 1.05, roughness: 0.9 },
  slough: { tile: 6.6, normal: 0.85, roughness: 0.84 },
};

function nearestTrailDist(trail, x, z, maxD = 7) {
  let best = maxD * maxD;
  for (let i = 0; i < trail.length; i++) {
    const p = trail[i];
    const dx = p.x - x, dz = p.z - z;
    const d = dx * dx + dz * dz;
    if (d < best) best = d;
  }
  return Math.sqrt(best);
}

export function buildTerrainMesh(field, route, def, segments, renderer) {
  const half = field.half, size = field.size;
  const { grid, n, step } = field.buildHeightGrid(segments);
  const count = n * n;
  const positions = new Float32Array(count * 3);
  const normals = new Float32Array(count * 3);
  const uvs = new Float32Array(count * 2);
  const colors = new Float32Array(count * 3);
  const tuning = BIOME_TUNING[def.id] || BIOME_TUNING.pine;
  const trail = route.trail;
  const rgb = [0, 0, 0];
  const inv2 = 1 / (2 * step);

  for (let iz = 0; iz < n; iz++) {
    const z = -half + iz * step;
    const izm = Math.max(0, iz - 1), izp = Math.min(n - 1, iz + 1);
    for (let ix = 0; ix < n; ix++) {
      const x = -half + ix * step;
      const ixm = Math.max(0, ix - 1), ixp = Math.min(n - 1, ix + 1);
      const i = iz * n + ix;
      const h = grid[i];
      positions[i * 3] = x; positions[i * 3 + 1] = h; positions[i * 3 + 2] = z;

      const dhdx = (grid[iz * n + ixp] - grid[iz * n + ixm]) * inv2;
      const dhdz = (grid[izp * n + ix] - grid[izm * n + ix]) * inv2;
      let nx = -dhdx, ny = 1, nz = -dhdz;
      const nl = 1 / Math.sqrt(nx * nx + ny * ny + nz * nz);
      nx *= nl; ny *= nl; nz *= nl;
      normals[i * 3] = nx; normals[i * 3 + 1] = ny; normals[i * 3 + 2] = nz;

      uvs[i * 2] = x / tuning.tile; uvs[i * 2 + 1] = z / tuning.tile;

      const slope = Math.sqrt(dhdx * dhdx + dhdz * dhdz);
      const td = nearestTrailDist(trail, x, z, 7.5);
      field.colorAt(x, z, h, slope, td, rgb);
      colors[i * 3] = rgb[0]; colors[i * 3 + 1] = rgb[1]; colors[i * 3 + 2] = rgb[2];
    }
  }

  const indices = new Uint32Array(segments * segments * 6);
  let k = 0;
  for (let iz = 0; iz < segments; iz++) {
    for (let ix = 0; ix < segments; ix++) {
      const a = iz * n + ix, b = a + 1, c = a + n, d = c + 1;
      indices[k++] = a; indices[k++] = c; indices[k++] = b;
      indices[k++] = b; indices[k++] = c; indices[k++] = d;
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.setIndex(new THREE.BufferAttribute(indices, 1));
  geo.computeBoundingSphere();
  geo.computeBoundingBox();

  const aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const detail = getDetailTextures(renderer, def.terrain.detail, aniso);
  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    map: detail.map,
    normalMap: detail.normalMap,
    normalScale: new THREE.Vector2(tuning.normal, tuning.normal),
    roughness: tuning.roughness,
    metalness: 0.0,
    envMapIntensity: 0.35,
    dithering: true,
  });

  // Macro colour variation breaks up visible detail-map tiling and gently drifts
  // the hue between warmer/drier and cooler/lusher patches across the biome.
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vTerrXZ;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvTerrXZ = position.xz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec2 vTerrXZ;
        float tHash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
        float tNoise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(tHash(i), tHash(i + vec2(1.0, 0.0)), f.x), mix(tHash(i + vec2(0.0, 1.0)), tHash(i + vec2(1.0, 1.0)), f.x), f.y); }
        float tFbm(vec2 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 4; i++) { s += a * tNoise(p); p = p * 2.03 + vec2(13.1, 7.7); a *= 0.5; } return s; }`)
      .replace('#include <map_fragment>', `#include <map_fragment>
        float tMacro = tFbm(vTerrXZ * 0.032);
        float tHue = tFbm(vTerrXZ * 0.09 + 31.0);
        diffuseColor.rgb *= 0.84 + 0.30 * tMacro + 0.08 * (tHue - 0.5);
        diffuseColor.rgb *= mix(vec3(1.045, 1.0, 0.94), vec3(0.955, 1.0, 1.05), smoothstep(0.34, 0.70, tHue));
      `);
  };
  mat.customProgramCacheKey = () => 'tf-terrain-macro-1';

  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  mesh.castShadow = false;
  mesh.name = 'terrain';
  return mesh;
}
