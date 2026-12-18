import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { mulberry32, randRange, pick, clamp, lerp } from '../core/util.js';
import { seedFor, WORLD_HALF, PLAY_RADIUS, BOUNDARY_RADIUS } from '../game/terrains.js';
import { Noise2D } from '../core/noise.js';

// ─────────────────────────────────────────────────────────────────────────────
// Procedural world dressing: instanced trees, cacti, rocks, grass, landmarks
// and a distant mountain backdrop. Everything is generated from geometry —
// there are no model or texture downloads.
// ─────────────────────────────────────────────────────────────────────────────

let _geoCache = null;

function xform(geo, { pos = [0, 0, 0], rot = [0, 0, 0], scale = [1, 1, 1] } = {}) {
  geo.scale(scale[0], scale[1], scale[2]);
  if (rot[0]) geo.rotateX(rot[0]);
  if (rot[1]) geo.rotateY(rot[1]);
  if (rot[2]) geo.rotateZ(rot[2]);
  geo.translate(pos[0], pos[1], pos[2]);
  return geo;
}

function hash3(x, y, z, seed = 0) {
  const s = Math.sin(x * 12.9898 + y * 78.233 + z * 37.719 + seed * 4.17) * 43758.5453;
  return s - Math.floor(s);
}

function mergeParts(list) {
  const flat = list.map((g) => (g.index ? g.toNonIndexed() : g));
  return mergeGeometries(flat, false);
}

function addVertexGradient(geo, low = 0.7, high = 1.05) {
  const pos = geo.attributes.position;
  let minY = Infinity, maxY = -Infinity;
  for (let i = 0; i < pos.count; i++) { const y = pos.getY(i); if (y < minY) minY = y; if (y > maxY) maxY = y; }
  const col = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const t = (pos.getY(i) - minY) / Math.max(0.001, maxY - minY);
    const v = lerp(low, high, t);
    col[i * 3] = v; col[i * 3 + 1] = v; col[i * 3 + 2] = v;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return geo;
}

function jitterVerts(geo, amt, seed = 1) {
  const p = geo.attributes.position;
  for (let k = 0; k < p.count; k++) {
    const x = p.getX(k), y = p.getY(k), z = p.getZ(k);
    const h1 = hash3(Math.round(x * 53), Math.round(y * 53), Math.round(z * 53), seed);
    const h2 = hash3(Math.round(x * 53) + 7, Math.round(y * 53) - 3, Math.round(z * 53) + 11, seed + 2);
    p.setXYZ(k, x + (h1 - 0.5) * amt, y + (h2 - 0.5) * amt * 0.7, z + (h1 + h2 - 1) * amt * 0.5);
  }
  return geo;
}

function tintGeo(geo, r, gcol, b) {
  const n = geo.attributes.position.count;
  const c = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { c[i * 3] = r; c[i * 3 + 1] = gcol; c[i * 3 + 2] = b; }
  geo.setAttribute('color', new THREE.BufferAttribute(c, 3));
  return geo;
}

// ── Geometry kit (built once, reused by every terrain) ───────────────────────
function buildGeos() {
  if (_geoCache) return _geoCache;
  const g = {};

  // --- Pine tree: staggered, wind-bitten bough tiers on a tapered trunk ---
  {
    const trunk = new THREE.CylinderGeometry(0.1, 0.24, 3.4, 7);
    trunk.translate(0, 1.55, 0);
    const tiers = [
      [1.58, 1.42, 2.28, 0.1, 1.0], [1.44, 1.62, 3.02, 0.55, 0.94],
      [1.26, 1.64, 3.86, 1.2, 1.05], [1.06, 1.6, 4.72, 0.3, 0.92],
      [0.86, 1.55, 5.58, 1.7, 1.04], [0.64, 1.48, 6.42, 0.8, 1.0],
      [0.42, 1.4, 7.2, 1.4, 1.0], [0.24, 1.2, 7.95, 0.5, 1.0],
    ];
    const cones = tiers.map(([r, h, y, yaw, sq], i) => {
      const c = new THREE.ConeGeometry(r, h, 9, 1);
      // Jam each skirt vertex in/out so the boughs read as ragged branches, not clean cones.
      const p = c.attributes.position;
      for (let k = 0; k < p.count; k++) {
        const x = p.getX(k), yy = p.getY(k), z = p.getZ(k);
        if (Math.hypot(x, z) > 0.01) {
          const hsh = hash3(Math.round(x * 37), Math.round(yy * 37), Math.round(z * 37) + i * 7, 3);
          const f = 0.82 + 0.36 * hsh;
          p.setXYZ(k, x * f, yy + (hsh - 0.5) * h * 0.14, z * f);
        }
      }
      c.computeVertexNormals();
      return xform(c, { pos: [0, y, 0], rot: [0, yaw, 0], scale: [sq, 1, 1] });
    });
    const foliage = mergeParts(cones, false);
    addVertexGradient(foliage, 0.58, 1.08);
    g.pine = { trunk, foliage };
  }

  // --- Cypress (swamp) ---
  {
    const trunkParts = [
      xform(new THREE.CylinderGeometry(0.30, 0.55, 1.6, 8, 1), { pos: [0, 0.8, 0] }),
      xform(new THREE.CylinderGeometry(0.20, 0.32, 2.8, 7), { pos: [0.05, 2.9, 0] }),
      // buttress roots
      xform(new THREE.ConeGeometry(0.32, 1.2, 5), { pos: [0.45, 0.35, 0.1], rot: [0, 0, -1.05], scale: [1, 1, 0.6] }),
      xform(new THREE.ConeGeometry(0.32, 1.2, 5), { pos: [-0.4, 0.35, 0.2], rot: [0.5, 0, 1.05], scale: [1, 1, 0.6] }),
    ];
    const trunk = mergeParts(trunkParts, false);
    const blobs = [
      xform(new THREE.IcosahedronGeometry(1.62, 1), { pos: [0.1, 4.45, 0], scale: [1.3, 0.8, 1.18] }),
      xform(new THREE.IcosahedronGeometry(1.22, 1), { pos: [1.06, 4.95, 0.3], scale: [1.1, 0.78, 1.02] }),
      xform(new THREE.IcosahedronGeometry(1.12, 1), { pos: [-0.96, 4.8, -0.25], scale: [1.06, 0.8, 1.12] }),
      xform(new THREE.IcosahedronGeometry(1.0, 1), { pos: [0.2, 5.55, -0.2], scale: [1.02, 0.78, 1.0] }),
      xform(new THREE.IcosahedronGeometry(0.95, 1), { pos: [-0.35, 5.15, 0.85], scale: [1.2, 0.62, 0.95] }),
      xform(new THREE.IcosahedronGeometry(0.85, 1), { pos: [0.55, 4.25, -0.9], scale: [1.05, 0.66, 1.0] }),
    ].map((geo, i) => jitterVerts(geo, 0.26, 11 + i * 3));
    // Hanging Spanish moss strands.
    const moss = [
      [1.45, 4.0, 0.5, 1.5], [-1.3, 3.95, 0.4, 1.25], [0.65, 3.85, -1.0, 1.35], [-0.5, 4.0, 1.1, 1.1], [1.15, 4.2, -0.7, 1.0],
    ].map(([x, y, z, len]) => xform(new THREE.ConeGeometry(0.15, len, 5), { pos: [x, y - len * 0.5, z], rot: [Math.PI, 0, 0] }));
    const foliage = mergeParts([...blobs, ...moss], false);
    addVertexGradient(foliage, 0.74, 1.06);
    g.cypress = { trunk, foliage };
  }

  // --- Saguaro cactus ---
  {
    const parts = [
      xform(new THREE.CylinderGeometry(0.23, 0.29, 3.4, 9), { pos: [0, 1.7, 0] }),
      xform(new THREE.SphereGeometry(0.23, 9, 6), { pos: [0, 3.4, 0], scale: [1, 0.7, 1] }),
      // right arm
      xform(new THREE.CylinderGeometry(0.15, 0.17, 0.75, 8), { pos: [0.48, 1.9, 0], rot: [0, 0, Math.PI / 2] }),
      xform(new THREE.CylinderGeometry(0.15, 0.17, 1.25, 8), { pos: [0.8, 2.5, 0] }),
      xform(new THREE.SphereGeometry(0.15, 8, 6), { pos: [0.8, 3.1, 0], scale: [1, 0.75, 1] }),
      // left arm
      xform(new THREE.CylinderGeometry(0.14, 0.16, 0.62, 8), { pos: [-0.42, 1.45, 0], rot: [0, 0, Math.PI / 2] }),
      xform(new THREE.CylinderGeometry(0.14, 0.16, 1.1, 8), { pos: [-0.68, 1.98, 0] }),
      xform(new THREE.SphereGeometry(0.14, 8, 6), { pos: [-0.68, 2.52, 0], scale: [1, 0.75, 1] }),
    ];
    const geo = mergeParts(parts, false);
    addVertexGradient(geo, 0.72, 1.06);
    g.cactus = { geo };
  }

  // --- Dry desert bush / willow (also used for ground shrubs at smaller scale) ---
  {
    const wood = mergeParts([
      xform(new THREE.CylinderGeometry(0.06, 0.14, 1.25, 6), { pos: [0, 0.6, 0] }),
      xform(new THREE.CylinderGeometry(0.035, 0.07, 1.15, 5), { pos: [0.36, 1.35, 0.08], rot: [0, 0, -0.75] }),
      xform(new THREE.CylinderGeometry(0.035, 0.07, 1.05, 5), { pos: [-0.33, 1.25, -0.1], rot: [0.1, 0, 0.78] }),
      xform(new THREE.CylinderGeometry(0.03, 0.06, 0.95, 5), { pos: [0.02, 1.35, 0.34], rot: [0.72, 0, 0.05] }),
    ], false);
    const leaves = mergeParts([
      xform(new THREE.IcosahedronGeometry(0.62, 1), { pos: [0.55, 1.85, 0.1], scale: [1.15, 0.75, 1.0] }),
      xform(new THREE.IcosahedronGeometry(0.55, 1), { pos: [-0.5, 1.75, -0.12], scale: [1.1, 0.72, 1.05] }),
      xform(new THREE.IcosahedronGeometry(0.5, 1), { pos: [0.0, 1.9, 0.42], scale: [1.05, 0.8, 0.9] }),
    ], false);
    addVertexGradient(leaves, 0.78, 1.06);
    g.drybush = { wood, leaves };
  }

  // --- Charred dead tree ---
  {
    const parts = [
      xform(new THREE.CylinderGeometry(0.12, 0.34, 3.6, 7), { pos: [0, 1.7, 0] }),
      xform(new THREE.CylinderGeometry(0.055, 0.13, 2.2, 6), { pos: [0.62, 3.25, 0.08], rot: [0.05, 0, -0.62] }),
      xform(new THREE.CylinderGeometry(0.045, 0.11, 1.9, 6), { pos: [-0.58, 2.9, -0.1], rot: [-0.08, 0, 0.66] }),
      xform(new THREE.CylinderGeometry(0.035, 0.085, 1.5, 5), { pos: [0.15, 3.55, 0.55], rot: [0.68, 0, -0.1] }),
      xform(new THREE.CylinderGeometry(0.03, 0.065, 1.1, 5), { pos: [1.15, 3.9, 0.1], rot: [0, 0, -0.95] }),
      xform(new THREE.CylinderGeometry(0.03, 0.06, 1.0, 5), { pos: [-1.0, 3.5, -0.15], rot: [0.1, 0, 0.9] }),
    ];
    const geo = mergeParts(parts, false);
    addVertexGradient(geo, 0.8, 1.05);
    g.charred = { geo };
  }

  // --- Rocks ---
  function lumpyRock(detail = 1, seed = 1, sx = 1, sy = 1, sz = 1) {
    const geo = new THREE.IcosahedronGeometry(1, detail);
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      const k = 0.78 + 0.42 * hash3(Math.round(x * 1000), Math.round(y * 1000), Math.round(z * 1000), seed);
      pos.setXYZ(i, x * sx * k, y * sy * k, z * sz * k);
    }
    geo.computeVertexNormals();
    return geo;
  }
  g.rock = lumpyRock(1, 3, 1.0, 0.78, 0.92);
  g.mossrock = lumpyRock(1, 9, 1.0, 0.7, 0.95);
  g.sandstone = mergeParts([
    lumpyRock(1, 5, 1.0, 0.52, 0.86).translate(0, 0.25, 0),
    lumpyRock(1, 7, 0.74, 0.4, 0.68).translate(0.22, 0.68, 0.06),
    lumpyRock(1, 11, 0.5, 0.34, 0.48).translate(-0.28, 0.95, -0.08),
  ], false);
  {
    const cols = [
      [0.0, 2.35, 0.0, 0.44], [0.52, 1.55, 0.14, 0.35], [-0.48, 1.3, 0.12, 0.33],
      [0.14, 1.05, 0.54, 0.3], [-0.12, 1.5, -0.48, 0.32], [0.55, 0.78, -0.32, 0.27], [-0.58, 0.7, -0.3, 0.26],
    ].map(([x, h, z, r], i) => {
      const geo = new THREE.CylinderGeometry(r * 0.9, r, h, 6, 1);
      geo.rotateY(i * 0.7);
      return geo.translate(x, h * 0.5 - 0.1, z);
    });
    cols.unshift(lumpyRock(1, 21, 0.92, 0.34, 0.86).translate(0, 0.05, 0));
    g.basalt = mergeParts(cols, false);
  }

  // --- Grass / reed / dry bush blade clusters ---
  function bladesGeometry(count, height, spread, width, lean, seed) {
    const pos = [];
    const col = [];
    const nor = [];
    const rng = mulberry32(seed);
    for (let b = 0; b < count; b++) {
      const a = (b / count) * Math.PI * 2 + rng() * 0.8;
      const r0 = rng() * spread * 0.45;
      const bx = Math.cos(a) * r0, bz = Math.sin(a) * r0;
      const dx = Math.cos(a), dz = Math.sin(a);
      const px = -dz, pz = dx;
      const w = width * (0.7 + rng() * 0.6);
      const h = height * (0.55 + rng() * 0.65);
      const bend = spread * lean * (0.6 + rng() * 0.7);
      const bx1 = bx + px * w, bz1 = bz + pz * w;
      const bx2 = bx - px * w, bz2 = bz - pz * w;
      const tx = bx + dx * bend, ty = h, tz = bz + dz * bend;
      pos.push(bx1, 0, bz1, bx2, 0, bz2, tx, ty, tz);
      const low = 0.55 + rng() * 0.12, high = 1.08;
      col.push(low, low, low, low, low, low, high, high, high);
      nor.push(0, 1, 0, 0, 1, 0, 0, 1, 0);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    return geo;
  }
  // --- Wildflowers: thin stems topped with tiny bright blossoms (instance-tinted) ---
  {
    const parts = [];
    const rngF = mulberry32(771);
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2 + rngF() * 0.9;
      const r = 0.05 + rngF() * 0.24;
      const bx = Math.cos(a) * r, bz = Math.sin(a) * r;
      const h = 0.26 + rngF() * 0.24;
      const stem = new THREE.CylinderGeometry(0.012, 0.017, h, 4);
      stem.translate(bx, h * 0.5, bz);
      parts.push(tintGeo(stem, 0.4, 0.55, 0.28));
      const head = new THREE.OctahedronGeometry(0.055 + rngF() * 0.035, 0);
      head.scale(1, 0.62, 1);
      head.translate(bx, h + 0.02, bz);
      parts.push(tintGeo(head, 1.0, 0.98, 0.94));
    }
    g.flower = mergeParts(parts, false);
  }
  g.pebble = lumpyRock(0, 5, 1.0, 0.55, 0.86);
  g.tuft = bladesGeometry(7, 0.62, 0.34, 0.045, 0.7, 101);
  g.reed = bladesGeometry(7, 1.45, 0.3, 0.032, 0.45, 202);
  g.drybush = g.drybush; // (tree-level handled above)
  g.charredtuft = bladesGeometry(5, 0.72, 0.4, 0.035, 0.9, 303);
  g.drybushGround = bladesGeometry(8, 0.65, 0.42, 0.028, 1.0, 404);

  _geoCache = g;
  return g;
}

// ── Materials & wind ─────────────────────────────────────────────────────────
function makeWindMaterial(windUniform, amp, opts = {}) {
  const mat = new THREE.MeshStandardMaterial({
    color: 0xffffff, roughness: 0.95, metalness: 0, vertexColors: true, side: THREE.DoubleSide, ...opts,
  });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uWindTime = windUniform;
    shader.vertexShader = 'uniform float uWindTime;\n' + shader.vertexShader.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
      #ifdef USE_INSTANCING
        vec4 wPos = instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
        float wSway = sin(uWindTime * 1.55 + wPos.x * 0.23 + wPos.z * 0.31) + 0.45 * sin(uWindTime * 3.2 + wPos.z * 0.63 + wPos.x * 0.17);
        float wBend = pow(max(transformed.y, 0.0), 1.3);
        transformed.x += wBend * wSway * ${amp.toFixed(3)};
        transformed.z += wBend * wSway * 0.45 * ${amp.toFixed(3)};
      #endif`
    );
  };
  mat.customProgramCacheKey = () => 'tf-wind-' + amp;
  return mat;
}

function stoneMaterial(roughness = 0.95) {
  return new THREE.MeshStandardMaterial({ color: 0xffffff, roughness, metalness: 0.0, flatShading: true });
}

function makeInstanced(geo, mat, items, castShadow, receiveShadow = true) {
  const mesh = new THREE.InstancedMesh(geo, mat, items.length);
  const dummy = new THREE.Object3D();
  const color = new THREE.Color();
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    dummy.position.set(it.x, it.y, it.z);
    dummy.rotation.set(it.rx || 0, it.yaw || 0, it.rz || 0);
    dummy.scale.set(it.sx, it.sy, it.sz);
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
    if (it.color) {
      color.set(it.color);
      if (it.bright !== undefined) color.multiplyScalar(it.bright);
      mesh.setColorAt(i, color);
    }
  }
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  mesh.castShadow = castShadow;
  mesh.receiveShadow = receiveShadow;
  mesh.frustumCulled = false;
  return mesh;
}

// ── Placement helpers ────────────────────────────────────────────────────────
function trailDist(trail, x, z, maxD = 14) {
  let best = maxD * maxD;
  for (let i = 0; i < trail.length; i++) {
    const p = trail[i];
    const dx = p.x - x, dz = p.z - z;
    const d = dx * dx + dz * dz;
    if (d < best) best = d;
  }
  return Math.sqrt(best);
}

function nearRoutePoint(route, x, z, radius) {
  const r2 = radius * radius;
  if ((route.start.x - x) ** 2 + (route.start.z - z) ** 2 < r2) return true;
  for (const c of route.caches) if ((c.x - x) ** 2 + (c.z - z) ** 2 < r2) return true;
  return false;
}

export function createDecor(field, route, def, density = 1, seedOverride = null, colliders = []) {
  const geos = buildGeos();
  const seed = seedOverride ?? seedFor(def, 0);
  const rng = mulberry32((seed ^ 0xd3c0a7) >>> 0);
  const group = new THREE.Group();
  group.name = 'decor';
  const windUniform = { value: 0 };
  const s = {};
  const fluid = def.fluid;
  const trail = route.trail;
  const dec = def.decor;
  const stats = { trees: 0, rocks: 0, ground: 0 };

  // ── Trees ────────────────────────────────────────────────────────────────
  const tcfg = dec.trees;
  const trunkByKind = { pine: 0.28, cypress: 0.5, cactus: 0.34, drybush: 0.58, charred: 0.38 };
  const heightByKind = { pine: 8.6, cypress: 6.8, cactus: 3.6, drybush: 2.9, charred: 4.2 };
  const trunkR = trunkByKind[tcfg.kind] ?? 0.3, trunkH = heightByKind[tcfg.kind] ?? 5;
  const treeColliderMax = trunkR * tcfg.scale[1] * 1.12;
  // +1.8 m compensates for the trail being sampled every second route point,
  // so colliders still keep a real gap from the driving line between samples.
  const treeTrailClear = Math.max(4.4, treeColliderMax + 2.5) + 1.8;
  const treeItems = [];
  const treeTarget = Math.round(tcfg.count * density);
  for (let attempt = 0; attempt < treeTarget * 14 && treeItems.length < treeTarget; attempt++) {
    const x = randRange(rng, -162, 162), z = randRange(rng, -162, 162);
    field.sample(x, z, 0.8, s);
    if (s.slope > tcfg.maxSlope || s.h < tcfg.minH || s.h > tcfg.maxH) continue;
    if (fluid && s.h < fluid.level + (fluid.type === 'lava' ? 1.6 : 0.12) && tcfg.kind !== 'cypress') continue;
    if (tcfg.kind === 'cypress' && fluid && s.h < fluid.level - 0.1) continue;
    if (trailDist(trail, x, z, 14) < treeTrailClear) continue;
    if (nearRoutePoint(route, x, z, Math.max(7, treeColliderMax + 3.8))) continue;
    // Avoid clumping: soft cap per coarse cell.
    const col = pick(rng, tcfg.colors);
    const scale = randRange(rng, tcfg.scale[0], tcfg.scale[1]);
    treeItems.push({
      x, y: s.h - 0.12, z, yaw: rng() * Math.PI * 2,
      sx: scale * randRange(rng, 0.88, 1.1), sy: scale * randRange(rng, 0.9, 1.15), sz: scale * randRange(rng, 0.88, 1.1),
      color: col, bright: randRange(rng, 0.86, 1.12),
    });
  }
  stats.trees = treeItems.length;
  // Solid trunks for physics: radius & height follow each tree kind's geometry.
  for (const it of treeItems) {
    colliders.push({
      x: it.x, z: it.z, r: Math.max(0.24, trunkR * (it.sx + it.sz) * 0.5),
      top: it.y + trunkH * it.sy, type: 'tree', kind: tcfg.kind,
    });
  }
  const foliageMat = (vcol = true) => new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.92, metalness: 0, flatShading: true, vertexColors: vcol });
  if (treeItems.length) {
    let made = [];
    if (tcfg.kind === 'pine') {
      made.push(makeInstanced(geos.pine.trunk, stoneMaterial(1.0), treeItems.map((it) => ({ ...it, color: '#5b4634', bright: it.bright })), true));
      made.push(makeInstanced(geos.pine.foliage, foliageMat(true), treeItems, true));
    } else if (tcfg.kind === 'cypress') {
      made.push(makeInstanced(geos.cypress.trunk, stoneMaterial(1.0), treeItems.map((it) => ({ ...it, color: '#514334', bright: it.bright })), true));
      made.push(makeInstanced(geos.cypress.foliage, foliageMat(true), treeItems, true));
    } else if (tcfg.kind === 'cactus') {
      made.push(makeInstanced(geos.cactus.geo, foliageMat(true), treeItems, true));
    } else if (tcfg.kind === 'drybush') {
      made.push(makeInstanced(geos.drybush.wood, stoneMaterial(1.0), treeItems.map((it) => ({ ...it, color: '#6b5941', bright: it.bright })), true));
      made.push(makeInstanced(geos.drybush.leaves, foliageMat(true), treeItems, true));
    } else if (tcfg.kind === 'charred') {
      made.push(makeInstanced(geos.charred.geo, stoneMaterial(0.95), treeItems.map((it) => ({ ...it, color: '#201b1d', bright: 1 })), true));
    }
    for (const m of made) { m.name = 'trees-' + tcfg.kind; group.add(m); }
  }

  // ── Rocks ────────────────────────────────────────────────────────────────
  const rcfg = dec.rocks;
  const rockFactor = rcfg.kind === 'basalt' ? 0.95 : rcfg.kind === 'sandstone' ? 0.82 : 0.8;
  const rockHeight = rcfg.kind === 'basalt' ? 2.6 : rcfg.kind === 'sandstone' ? 1.55 : 1.6;
  const rockColliderMax = rockFactor * rcfg.scale[1] * 1.2;
  const rockTrailClear = Math.max(3.4, rockColliderMax + 2.5) + 1.8;
  const rockItems = [];
  const rockTarget = Math.round(rcfg.count * Math.min(1.35, 0.55 + density * 0.45));
  for (let attempt = 0; attempt < rockTarget * 18 && rockItems.length < rockTarget; attempt++) {
    const x = randRange(rng, -163, 163), z = randRange(rng, -163, 163);
    field.sample(x, z, 0.8, s);
    if (s.slope < rcfg.minSlope || s.slope > rcfg.maxSlope) continue;
    if (Math.hypot(x, z) < 22 && rcfg.kind !== 'basalt') continue;
    if (fluid && s.h < fluid.level - 0.15) continue;
    if (trailDist(trail, x, z, 18) < rockTrailClear) continue;
    if (nearRoutePoint(route, x, z, Math.max(6.5, rockColliderMax + 4.4))) continue;
    const scale = randRange(rng, rcfg.scale[0], rcfg.scale[1]);
    rockItems.push({
      x, y: s.h + scale * 0.05, z, yaw: rng() * Math.PI * 2,
      rx: randRange(rng, -0.12, 0.12), rz: randRange(rng, -0.12, 0.12),
      sx: scale * randRange(rng, 0.85, 1.2), sy: scale * randRange(rng, 0.8, 1.25), sz: scale * randRange(rng, 0.85, 1.2),
      color: pick(rng, rcfg.colors), bright: randRange(rng, 0.85, 1.08),
    });
  }
  stats.rocks = rockItems.length;
  // Sizeable boulders block the rig; small pebbles stay decorative.
  for (const it of rockItems) {
    const r = rockFactor * Math.max(it.sx, it.sz);
    if (r < 0.58) continue;
    colliders.push({ x: it.x, z: it.z, r, top: it.y + rockHeight * it.sy + 0.4, type: 'rock', kind: rcfg.kind });
  }
  if (rockItems.length) {
    const rockGeo = rcfg.kind === 'basalt' ? geos.basalt : rcfg.kind === 'sandstone' ? geos.sandstone : rcfg.kind === 'mossrock' ? geos.mossrock : geos.rock;
    const m = makeInstanced(rockGeo, stoneMaterial(0.94), rockItems, true);
    m.name = 'rocks-' + rcfg.kind; group.add(m);
  }

  // ── Ground cover ─────────────────────────────────────────────────────────
  const scatterGround = (gcfg) => {
    const items = [];
    const target = Math.round(gcfg.count * density);
    const kind = gcfg.kind || 'tuft';
    const maxRad = Math.min(158, kind === 'reed' ? 122 : (gcfg.radius ?? 148));
    for (let attempt = 0; attempt < target * 9 && items.length < target; attempt++) {
      // Disc sampling concentrated inside the playable bowl.
      const a = rng() * Math.PI * 2;
      const rad = Math.sqrt(rng()) * maxRad;
      const x = Math.cos(a) * rad, z = Math.sin(a) * rad;
      field.sample(x, z, 0.8, s);
      if (s.slope > gcfg.maxSlope) continue;
      if (s.h < (gcfg.minH ?? -1e9) || s.h > (gcfg.maxH ?? 1e9)) continue;
      if (fluid) {
        if (fluid.type === 'lava' && s.h < fluid.level + 0.5) continue;
        if (kind === 'reed') { if (s.h < fluid.level - 0.32 || s.h > fluid.level + 1.2) continue; }
        else if (s.h < fluid.level + (kind === 'flower' ? 0.5 : 0.08)) continue;
      }
      if (trailDist(trail, x, z, 8) < (kind === 'flower' || kind === 'pebble' ? 2.3 : 2.0)) continue;
      if (nearRoutePoint(route, x, z, 3.2)) continue;
      const scale = randRange(rng, gcfg.scale[0], gcfg.scale[1]);
      items.push({
        x, y: s.h - 0.03, z, yaw: rng() * Math.PI * 2,
        sx: scale, sy: scale * randRange(rng, 0.85, 1.2), sz: scale,
        color: pick(rng, gcfg.colors), bright: randRange(rng, 0.82, 1.1),
      });
    }
    return items;
  };
  const buildGround = (gcfg, items) => {
    if (!items.length) return;
    let m;
    if (gcfg.kind === 'flower') {
      m = makeInstanced(geos.flower, makeWindMaterial(windUniform, 0.24, { flatShading: false }), items, false, false);
      m.receiveShadow = true;
    } else if (gcfg.kind === 'pebble') {
      m = makeInstanced(geos.pebble, stoneMaterial(0.96), items, false, true);
    } else {
      const kindGeo = gcfg.kind === 'reed' ? geos.reed : gcfg.kind === 'charredtuft' ? geos.charredtuft : gcfg.kind === 'drybush' ? geos.drybushGround : geos.tuft;
      const windAmp = gcfg.kind === 'reed' ? 0.42 : gcfg.kind === 'drybush' ? 0.12 : 0.2;
      m = makeInstanced(kindGeo, makeWindMaterial(windUniform, windAmp, { flatShading: false }), items, false, false);
    }
    m.name = 'ground-' + gcfg.kind; group.add(m);
  };
  const groundItems = scatterGround(dec.ground);
  stats.ground = groundItems.length;
  buildGround(dec.ground, groundItems);
  if (dec.ground2) {
    const g2 = scatterGround(dec.ground2);
    stats.ground2 = g2.length;
    buildGround(dec.ground2, g2);
  }

  return { group, windUniform, stats };
}

// ── Landmarks ────────────────────────────────────────────────────────────────
function findLandmarkSpot(field, x, z, maxR = 26, maxSlope = 0.24, needH = null) {
  const s = {};
  const candidates = [];
  for (let r = 0; r <= maxR; r += 4) {
    for (let a = 0; a < Math.PI * 2; a += Math.PI / 6) {
      const px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r;
      field.sample(px, pz, 0.8, s);
      if (s.slope > maxSlope) continue;
      if (needH && !needH(s.h, px, pz)) continue;
      candidates.push({ x: px, z: pz, h: s.h, slope: s.slope, r });
      if (r === 0) break;
    }
    if (candidates.length) break;
  }
  if (!candidates.length) { const h = field.heightAt(x, z); return { x, z, h }; }
  candidates.sort((a, b) => a.slope - b.slope);
  return candidates[0];
}

export function createLandmarks(field, def, route, seed, colliders = []) {
  const geos = buildGeos();
  const group = new THREE.Group();
  group.name = 'landmarks';
  const kind = def.decor.landmarks[0];
  const fluid = def.fluid;

  if (kind === 'arch') {
    // Sandstone arch near the centre of the loop.
    const spot = findLandmarkSpot(field, -2, 2, 28, 0.3);
    const geo = new THREE.TorusGeometry(11, 2.6, 10, 32, Math.PI);
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      const k = 0.9 + 0.24 * hash3(Math.round(x * 40), Math.round(y * 40), Math.round(z * 40), 3);
      pos.setXYZ(i, x * k, y * k, z * k * 1.15);
    }
    geo.computeVertexNormals();
    const mat = new THREE.MeshStandardMaterial({ color: def.id === 'dune' ? '#c18a5b' : '#b25f3c', roughness: 0.95, metalness: 0, flatShading: true });
    const arch = new THREE.Mesh(geo, mat);
    const yaw = def.id === 'dune' ? 0.7 : -0.45;
    arch.rotation.y = yaw;
    arch.scale.set(1.35, 1.0, 1.0);
    arch.position.set(spot.x, spot.h - 2.4, spot.z);
    arch.castShadow = true; arch.receiveShadow = true;
    group.add(arch);
    // Support boulders at the feet to blend into the terrain.
    const rockMat = new THREE.MeshStandardMaterial({ color: def.id === 'dune' ? '#b77d50' : '#9d4b2e', roughness: 0.96, flatShading: true });
    for (const side of [-1, 1]) {
      const m = new THREE.Mesh(geos.sandstone, rockMat);
      const lx = side * 14.2;
      const wx = spot.x + lx * Math.cos(yaw), wz = spot.z - lx * Math.sin(yaw);
      m.position.set(wx, field.heightAt(wx, wz) - 0.5, wz);
      m.scale.set(4.2, 4.8, 4.2); m.rotation.y = side * 0.8;
      m.castShadow = true; m.receiveShadow = true;
      group.add(m);
      colliders.push({ x: wx, z: wz, r: 2.9, top: field.heightAt(wx, wz) + 6.4, type: 'rock', kind: 'arch' });
    }
  } else if (kind === 'cairn') {
    const spot = findLandmarkSpot(field, 8, 4, 22, 0.25);
    const mat = new THREE.MeshStandardMaterial({ color: 0x8a8f91, roughness: 0.95, flatShading: true });
    const sizes = [[3.4, 1.25, 2.9, 0], [2.6, 1.0, 2.2, 1.05], [2.0, 0.85, 1.8, 2.0], [1.45, 0.7, 1.3, 2.8], [0.95, 0.55, 0.9, 3.45]];
    const colors = ['#8c9192', '#777e82', '#999a95', '#6d7478', '#84898a'];
    sizes.forEach(([sx, sy, sz, oy], i) => {
      const m = new THREE.Mesh(geos.rock, mat.clone());
      m.material.color.set(colors[i]);
      m.position.set(spot.x + (i % 2 ? 0.3 : -0.2), spot.h + oy + sy * 0.45, spot.z + (i % 2 ? -0.2 : 0.25));
      m.scale.set(sx, sy, sz); m.rotation.y = i * 1.3; m.rotation.z = (i % 2 ? 1 : -1) * 0.06;
      m.castShadow = true; m.receiveShadow = true;
      group.add(m);
    });
    colliders.push({ x: spot.x, z: spot.z, r: 2.9, top: spot.h + 4.8, type: 'rock', kind: 'cairn' });
  } else if (kind === 'stumps') {
    // Elder cypress grove rising out of a shallow pool near the centre.
    const mat = new THREE.MeshStandardMaterial({ color: '#4b3f31', roughness: 1.0, flatShading: true });
    const folMat = new THREE.MeshStandardMaterial({ color: '#34492f', roughness: 0.95, flatShading: true, vertexColors: true });
    const spots = [[-5, 4, 1.9, 0.3], [6, -5, 1.55, 2.2], [-1, -11, 1.35, 4.0]];
    for (const [sx, sz, sc, yaw] of spots) {
      const h = field.heightAt(sx, sz);
      const t = new THREE.Mesh(geos.cypress.trunk, mat);
      t.position.set(sx, h - 0.3, sz); t.scale.setScalar(sc * 1.15); t.rotation.y = yaw; t.castShadow = true; t.receiveShadow = true; group.add(t);
      const f = new THREE.Mesh(geos.cypress.foliage, folMat);
      f.position.copy(t.position); f.scale.setScalar(sc * 1.15); f.rotation.y = yaw; f.castShadow = true; group.add(f);
      colliders.push({ x: sx, z: sz, r: 0.62 * sc * 1.15, top: h + 6.4 * sc * 1.15, type: 'tree', kind: 'cypress' });
    }
  } else if (kind === 'columns') {
    // Broken basalt crown along the lava shore.
    const lx0 = -32, lz0 = 24, rot = 0.38;
    const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.92, flatShading: true });
    const cols = [];
    for (let i = 0; i < 16; i++) {
      const a = 0.35 + (i / 15) * 2.3;
      const ex = Math.cos(a) * 37.5, ez = Math.sin(a) * 26.5 * 1.3;
      const x = lx0 + ex * Math.cos(rot) - ez * Math.sin(rot);
      const z = lz0 + ex * Math.sin(rot) + ez * Math.cos(rot);
      const h = field.heightAt(x, z);
      if (fluid && (h < fluid.level + 0.15 || Math.hypot(x, z) > 110)) continue;
      // Keep the landmark crown off the trail and away from supply caches.
      if (trailDist(route.trail, x, z, 12) < 4.6 || route.caches.some((c) => Math.hypot(c.x - x, c.z - z) < 6.2)) continue;
      const tall = 2.6 + 3.8 * Math.abs(Math.sin(i * 1.7 + 0.4)) + (i % 3 === 0 ? 1.5 : 0);
      const geo = new THREE.CylinderGeometry(0.72, 0.86, tall, 6, 1);
      const m = new THREE.Mesh(geo, mat.clone());
      m.material.color.set(['#302c2f', '#3a3336', '#28262a', '#443937'][i % 4]);
      m.position.set(x, h + tall * 0.5 - 0.6, z);
      m.rotation.set((hash3(i, 1, 2) - 0.5) * 0.14, i * 0.8, (hash3(i, 3, 2) - 0.5) * 0.14);
      m.castShadow = true; m.receiveShadow = true;
      group.add(m);
      colliders.push({ x, z, r: 0.92, top: h + tall, type: 'rock', kind: 'column' });
    }
  }
  return group;
}

// Natural arena boundary: a ring of large biome-coloured boulders at the foot
// of the mountain rim. It reads as a rockfall line from inside the bowl and is
// backed by a physics backstop so the rig can never leave the playable map.
export function createBoundary(field, def, seed, colliders = []) {
  const geos = buildGeos();
  const rng = mulberry32((seed ^ 0xb0a7da2) >>> 0);
  const cfgByBiome = {
    pine: { geo: geos.rock, factor: 0.82, top: 1.5 },
    canyon: { geo: geos.sandstone, factor: 0.84, top: 1.45 },
    dune: { geo: geos.sandstone, factor: 0.84, top: 1.45 },
    mire: { geo: geos.mossrock, factor: 0.82, top: 1.4 },
    cinder: { geo: geos.basalt, factor: 0.95, top: 2.4 },
    stair: { geo: geos.rock, factor: 0.86, top: 1.6 },
    slough: { geo: geos.mossrock, factor: 0.82, top: 1.35 },
  };
  const cfg = cfgByBiome[def.id] || cfgByBiome.pine;
  const colors = def.decor.rocks.colors;
  const items = [];
  const TAU2 = Math.PI * 2;
  const addBoulder = (a, rad, sc, topFactor, yFactor = 1) => {
    const x = Math.cos(a) * rad, z = Math.sin(a) * rad;
    const h = field.heightAt(x, z);
    const sx = sc * randRange(rng, 0.95, 1.16), sy = sc * randRange(rng, 0.95, 1.3) * yFactor, sz = sc * randRange(rng, 0.92, 1.12);
    items.push({
      x, y: h + sc * 0.12, z, yaw: rng() * TAU2, rx: randRange(rng, -0.1, 0.1), rz: randRange(rng, -0.1, 0.1),
      sx, sy, sz, color: pick(rng, colors), bright: randRange(rng, 0.88, 1.08),
    });
    colliders.push({ x, z, r: cfg.factor * Math.max(sx, sz), top: h + cfg.top * sy * 0.72 + 0.6, type: 'rock', kind: 'boundary' });
  };
  // Main continuous boulder wall.
  const N = 172;
  for (let i = 0; i < N; i++) {
    const a = ((i + randRange(rng, -0.2, 0.2)) / N) * TAU2;
    addBoulder(a, BOUNDARY_RADIUS + randRange(rng, -0.9, 0.95), randRange(rng, 1.38, 2.12), cfg.top);
  }
  // A few tumbled boulders just inside the line for a natural, broken silhouette.
  const M = 64;
  for (let i = 0; i < M; i++) {
    const a = ((i + 0.5 + randRange(rng, -0.3, 0.3)) / M) * TAU2;
    addBoulder(a, BOUNDARY_RADIUS - randRange(rng, 1.9, 3.0), randRange(rng, 0.72, 1.08), cfg.top * 0.9);
  }
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95, metalness: 0.0, flatShading: true });
  const mesh = makeInstanced(cfg.geo, mat, items, true, true);
  mesh.name = 'boundary';
  return mesh;
}

// ── Distant backdrop ring (non-playable horizon scenery) ─────────────────────
const BACKDROP_STYLE = {
  pine: { amp: 85, peak: 95, base: '#4e665b', ridge: '#6f8588', peakCol: '#d7e2e6', freq: 1.1 },
  canyon: { amp: 48, peak: 46, base: '#9a5b45', ridge: '#bd7655', peakCol: '#e3a47a', freq: 1.4, mesa: true },
  dune: { amp: 38, peak: 58, base: '#b9845b', ridge: '#d39f6d', peakCol: '#efc78f', freq: 0.9, mesa: true },
  mire: { amp: 34, peak: 26, base: '#5f6c62', ridge: '#788577', peakCol: '#94a193', freq: 1.6 },
  cinder: { amp: 74, peak: 95, base: '#2a2231', ridge: '#3d2d3b', peakCol: '#5a3b42', freq: 1.2, volcano: true },
  stair: { amp: 66, peak: 112, base: '#5d6878', ridge: '#8b969f', peakCol: '#eef3f7', freq: 1.3 },
  slough: { amp: 22, peak: 18, base: '#4c5145', ridge: '#6c6d5d', peakCol: '#8b8a76', freq: 1.2 },
};

export function createBackdrop(def, seed) {
  const style = BACKDROP_STYLE[def.id] || BACKDROP_STYLE.pine;
  const noise = new Noise2D((seed ^ 0x00bada55) >>> 0);
  const noise2 = new Noise2D((seed ^ 0x0badf00d) >>> 0);
  const AN = 180;
  const radii = [168, 230, 300, 390, 500, 640, 820];
  const RN = radii.length;
  const positions = new Float32Array((AN + 1) * RN * 3);
  const colors = new Float32Array((AN + 1) * RN * 3);
  const cBase = new THREE.Color(style.base), cRidge = new THREE.Color(style.ridge), cPeak = new THREE.Color(style.peakCol);
  const tmp = new THREE.Color();

  function angularProfile(a) {
    const cx = Math.cos(a), sz = Math.sin(a);
    const f = style.freq;
    const big = noise.fbm(cx * f * 1.5 + 5.2, sz * f * 1.5 - 2.7, 4) * 0.5 + 0.5;
    const rid = noise2.ridged(cx * f * 1.9 + 2.0, sz * f * 1.9 + 8.0, 4);
    let hgt = style.amp * (0.38 + 0.5 * big) + style.peak * Math.pow(rid, 2.0) * (0.35 + 0.65 * big);
    if (style.mesa) {
      // Flatten tops into mesa silhouettes.
      const q = hgt / 16;
      const fq = q - Math.floor(q);
      hgt = (Math.floor(q) + smooth01(fq)) * 16 * 0.92 + 6;
    }
    if (style.volcano) {
      // A distant volcano cone with a glowing throat behind the caldera.
      const va = Math.atan2(-0.65, -0.35);
      let da = Math.atan2(Math.sin(a - va), Math.cos(a - va));
      const cone = Math.exp(-Math.pow(da / 0.16, 2));
      hgt = Math.max(hgt * (1 - cone * 0.75), cone * 150);
    }
    return hgt;
  }
  // Precompute per-angle peak heights.
  const peaks = new Float32Array(AN + 1);
  for (let ia = 0; ia <= AN; ia++) peaks[ia] = angularProfile((ia / AN) * Math.PI * 2);
  // Smooth once to avoid harsh spikes.
  const peaks2 = new Float32Array(AN + 1);
  for (let ia = 0; ia <= AN; ia++) {
    const a = peaks[(ia - 1 + AN) % AN], b = peaks[ia], c = peaks[(ia + 1) % AN];
    peaks2[ia] = a * 0.25 + b * 0.5 + c * 0.25;
  }

  const H_ = (ia, ir) => {
    const t = ir / (RN - 1);
    if (ir === 0) return -6;
    if (ir === 1) return lerp(-2, peaks2[ia] * 0.35, 0.75);
    const env = Math.sin(Math.PI * Math.min(1, (t - 0.05) / 0.95));
    const peakT = Math.pow(Math.max(0, env), 0.65);
    let h = peaks2[ia] * (0.28 + 0.72 * peakT) - 4;
    // Add rocky modulation along the ridge for non-mesa styles.
    if (!style.mesa) h += 9 * (noise.noise(Math.cos(ia / AN * Math.PI * 2) * 8 + ir, Math.sin(ia / AN * Math.PI * 2) * 8) * 0.5);
    if (ir === RN - 1) h = -12;
    return h;
  };

  for (let ia = 0; ia <= AN; ia++) {
    const a = (ia / AN) * Math.PI * 2;
    const cx = Math.cos(a), sz = Math.sin(a);
    const peakH = Math.max(1, peaks2[ia]);
    for (let ir = 0; ir < RN; ir++) {
      const idx = (ia * RN + ir) * 3;
      positions[idx] = cx * radii[ir]; positions[idx + 1] = H_(ia, ir); positions[idx + 2] = sz * radii[ir];
      const y = positions[idx + 1];
      const tH = clamp(y / (peakH * 1.05), 0, 1);
      tmp.copy(cBase).lerp(cRidge, smoothstep01(0.08, 0.55, tH));
      const snow = smoothstep01(0.62, 0.95, tH + (noise2.noise(cx * 6, sz * 6)) * 0.12);
      tmp.lerp(cPeak, snow);
      // Darken the low foreground foot so it reads behind the terrain rim.
      const shade = 0.86 + 0.14 * smoothstep01(0.0, 0.35, tH);
      tmp.multiplyScalar(shade);
      colors[idx] = tmp.r; colors[idx + 1] = tmp.g; colors[idx + 2] = tmp.b;
    }
  }
  // AN+1 rows × (RN-1) quads × 2 tris. Columns are angle, rows are radius.
  const indices = [];
  for (let ia = 0; ia < AN; ia++) {
    for (let ir = 0; ir < RN - 1; ir++) {
      const a = ia * RN + ir, b = a + 1, c = (ia + 1) * RN + ir, d = c + 1;
      indices.push(a, b, c, b, d, c);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true, fog: true, side: THREE.DoubleSide });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'backdrop';
  mesh.frustumCulled = false;
  mesh.matrixAutoUpdate = false;
  return mesh;
}

function smooth01(x) { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); }
function smoothstep01(a, b, x) { return smooth01((x - a) / (b - a)); }
