import * as THREE from 'three';

// Seamlessly tiling procedural ground detail textures (albedo modulation +
// tangent-space normal map). No image files needed; generated once per biome
// detail style and cached.

const cache = new Map();

function hash2(ix, iy, seed) {
  let h = Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(seed, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}
const sm = (t) => t * t * (3 - 2 * t);
function vnoiseTile(u, v, period, seed) {
  const x = u * period, y = v * period;
  const x0 = Math.floor(x), y0 = Math.floor(y);
  const fx = sm(x - x0), fy = sm(y - y0);
  const ix0 = ((x0 % period) + period) % period, iy0 = ((y0 % period) + period) % period;
  const ix1 = (ix0 + 1) % period, iy1 = (iy0 + 1) % period;
  const a = hash2(ix0, iy0, seed), b = hash2(ix1, iy0, seed);
  const c = hash2(ix0, iy1, seed), d = hash2(ix1, iy1, seed);
  return (a + (b - a) * fx) * (1 - fy) + (c + (d - c) * fx) * fy;
}
function fbmTile(u, v, period, oct, seed) {
  let s = 0, a = 0.5, norm = 0, p = period;
  for (let i = 0; i < oct; i++) { s += a * vnoiseTile(u, v, p, seed + i * 17); norm += a; a *= 0.5; p *= 2; }
  return s / norm;
}

const STYLES = {
  alpine: { tint: [0.97, 0.99, 0.9], base: 0.78, range: 0.28, normal: 9, period: 12 },
  sandstone: { tint: [1.0, 0.94, 0.88], base: 0.8, range: 0.24, normal: 8, period: 8 },
  dune: { tint: [1.0, 0.95, 0.86], base: 0.88, range: 0.13, normal: 15, period: 8 },
  marsh: { tint: [0.92, 0.96, 0.82], base: 0.74, range: 0.30, normal: 11, period: 8 },
  basalt: { tint: [0.95, 0.9, 0.89], base: 0.76, range: 0.27, normal: 15, period: 8 },
  granite: { tint: [0.97, 0.98, 1.0], base: 0.8, range: 0.24, normal: 12, period: 9 },
  bog: { tint: [0.94, 0.95, 0.84], base: 0.72, range: 0.3, normal: 9, period: 8 },
};

export function getDetailTextures(renderer, kind, anisotropy = 4) {
  if (cache.has(kind)) return cache.get(kind);
  const S = 512;
  const style = STYLES[kind] || STYLES.alpine;
  const height = new Float32Array(S * S);
  const colorData = new Uint8Array(S * S * 4);
  const normalData = new Uint8Array(S * S * 4);
  const TAU = Math.PI * 2;

  for (let y = 0; y < S; y++) {
    const v = y / S;
    for (let x = 0; x < S; x++) {
      const u = x / S;
      const i = y * S + x;
      let h = 0, lum = 0, dark = 1;
      if (kind === 'dune') {
        // Wind ripples running across the v axis with a gentle wiggle.
        const wig = fbmTile(u, v, 4, 3, 7);
        const r = 0.5 + 0.5 * Math.sin(TAU * (v * 10 + 0.6 * fbmTile(u, v, 6, 3, 17)) + 1.1 * Math.sin(TAU * (u * 2 + wig * 0.7)));
        const fine = vnoiseTile(u, v, 96, 33);
        h = Math.pow(r, 1.25) * 0.78 + fine * 0.22;
        lum = 0.86 + 0.12 * r + (fine - 0.5) * 0.06;
        if (hash2(x, y, 5) > 0.994) dark = 0.86;
      } else if (kind === 'basalt') {
        const crackField = fbmTile(u, v, 6, 3, 61);
        const ridge = Math.abs(crackField * 2 - 1);
        const crack = 1 - Math.min(1, ridge * 9);
        const grain = fbmTile(u, v, 24, 4, 67);
        const fine = vnoiseTile(u, v, 128, 71);
        h = 0.35 + grain * 0.5 - crack * 0.4 + fine * 0.15;
        lum = 0.82 + (grain - 0.5) * 0.3 + (fine - 0.5) * 0.12;
        dark = 1 - crack * 0.38;
      } else if (kind === 'sandstone') {
        const warp = fbmTile(u, v, 4, 3, 5);
        const strata = 0.5 + 0.5 * Math.sin(TAU * (v * 5 + warp * 0.75));
        const grain = fbmTile(u, v, 14, 4, 31);
        const fine = vnoiseTile(u, v, 100, 37);
        const crack = Math.max(0, 1 - Math.abs(fbmTile(u, v, 5, 2, 45) * 2 - 1) * 14);
        h = grain * 0.72 + strata * 0.14 + fine * 0.14 - crack * 0.16;
        lum = 0.86 + (strata - 0.5) * 0.05 + (grain - 0.5) * 0.14 + (fine - 0.5) * 0.08;
        dark = 1 - crack * 0.13;
      } else if (kind === 'marsh') {
        const big = fbmTile(u, v, 4, 4, 41);
        const med = fbmTile(u, v, 14, 3, 43);
        const fine = vnoiseTile(u, v, 110, 47);
        const fleck = hash2(x, y, 9) > 0.965 ? 1.35 : 1;
        h = big * 0.55 + med * 0.35 + fine * 0.1;
        lum = 0.76 + big * 0.24 + (med - 0.5) * 0.16 + (fine - 0.5) * 0.08;
        dark = fleck;
      } else if (kind === 'granite') {
        // Crystalline granite: speckled grain, faint strata and hairline cracks.
        const grain = fbmTile(u, v, 20, 4, 73);
        const speck = vnoiseTile(u, v, 120, 79);
        const crack = Math.max(0, 1 - Math.abs(fbmTile(u, v, 5, 2, 83) * 2 - 1) * 12);
        const strata = 0.5 + 0.5 * Math.sin(TAU * (v * 4 + fbmTile(u, v, 3, 3, 87) * 0.5));
        h = grain * 0.6 + speck * 0.22 + strata * 0.18 - crack * 0.2;
        lum = 0.84 + (grain - 0.5) * 0.18 + (speck - 0.5) * 0.16 + (strata - 0.5) * 0.05;
        dark = 1 - crack * 0.2;
      } else if (kind === 'bog') {
        // Wet black gumbo: soft churned lumps with occasional glints.
        const big = fbmTile(u, v, 4, 4, 91);
        const med = fbmTile(u, v, 12, 3, 93);
        const fine = vnoiseTile(u, v, 100, 97);
        const glint = hash2(x, y, 13) > 0.975 ? 1.3 : 1;
        h = big * 0.5 + med * 0.34 + fine * 0.16;
        lum = 0.72 + big * 0.22 + (med - 0.5) * 0.18 + (fine - 0.5) * 0.1;
        dark = glint;
      } else {
        // alpine grass / loam
        const big = fbmTile(u, v, 6, 4, 11);
        const med = fbmTile(u, v, 22, 3, 23);
        const fine = vnoiseTile(u, v, 120, 29);
        const pebble = hash2(x >> 1, y >> 1, 3) > 0.955 ? 0.72 : 1;
        h = big * 0.5 + med * 0.32 + fine * 0.18;
        lum = 0.82 + (big - 0.5) * 0.22 + (med - 0.5) * 0.26 + (fine - 0.5) * 0.2;
        dark = pebble;
      }
      height[i] = h;
      const L = Math.max(0.35, Math.min(1.08, lum * dark));
      colorData[i * 4] = Math.min(255, Math.round(L * style.tint[0] * 255));
      colorData[i * 4 + 1] = Math.min(255, Math.round(L * style.tint[1] * 255));
      colorData[i * 4 + 2] = Math.min(255, Math.round(L * style.tint[2] * 255));
      colorData[i * 4 + 3] = 255;
    }
  }
  // Height -> normal map (wrapping).
  for (let y = 0; y < S; y++) {
    const ym = (y - 1 + S) % S, yp = (y + 1) % S;
    for (let x = 0; x < S; x++) {
      const xm = (x - 1 + S) % S, xp = (x + 1) % S;
      const dx = (height[y * S + xp] - height[y * S + xm]) * style.normal;
      const dy = (height[yp * S + x] - height[ym * S + x]) * style.normal;
      const inv = 1 / Math.sqrt(dx * dx + dy * dy + 1);
      const i = (y * S + x) * 4;
      normalData[i] = Math.round((-dx * inv * 0.5 + 0.5) * 255);
      normalData[i + 1] = Math.round((-dy * inv * 0.5 + 0.5) * 255);
      normalData[i + 2] = Math.round((inv * 0.5 + 0.5) * 255);
      normalData[i + 3] = 255;
    }
  }
  const map = new THREE.DataTexture(colorData, S, S, THREE.RGBAFormat);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.magFilter = THREE.LinearFilter; map.minFilter = THREE.LinearMipmapLinearFilter;
  map.generateMipmaps = true; map.anisotropy = anisotropy;
  map.needsUpdate = true;

  const normalMap = new THREE.DataTexture(normalData, S, S, THREE.RGBAFormat);
  normalMap.wrapS = normalMap.wrapT = THREE.RepeatWrapping;
  normalMap.magFilter = THREE.LinearFilter; normalMap.minFilter = THREE.LinearMipmapLinearFilter;
  normalMap.generateMipmaps = true; normalMap.anisotropy = anisotropy;
  normalMap.needsUpdate = true;

  const out = { map, normalMap, style };
  cache.set(kind, out);
  return out;
}
