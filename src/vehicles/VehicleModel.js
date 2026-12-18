import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { TAU, clamp } from '../core/util.js';

// ─────────────────────────────────────────────────────────────────────────────
// Procedural vehicle models built from extruded body profiles, merged
// primitives, tube work, helical springs and canvas-textured race decals.
// Coordinate convention: local +Y up, forward = -Z, left/right = ±X.
// The body is authored with the suspension mount plane at y = 0; root sits at
// the physics centre of mass.
// ─────────────────────────────────────────────────────────────────────────────

const _v1 = new THREE.Vector3(), _v2 = new THREE.Vector3(), _q = new THREE.Quaternion(), _e = new THREE.Euler();

class Builder {
  constructor() { this.buckets = new Map(); }
  add(geo, mat, matrix = null) {
    let g = geo.index ? geo.toNonIndexed() : geo;
    if (g !== geo) geo.dispose();
    if (matrix) g.applyMatrix4(matrix);
    if (!g.attributes.normal) g.computeVertexNormals();
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    // Drop any extra attributes so merges stay compatible.
    for (const name of Object.keys(g.attributes)) {
      if (name !== 'position' && name !== 'normal' && name !== 'uv') g.deleteAttribute(name);
    }
    let arr = this.buckets.get(mat);
    if (!arr) { arr = []; this.buckets.set(mat, arr); }
    arr.push(g);
  }
  box(w, h, d, mat, x, y, z, { rx = 0, ry = 0, rz = 0, round = 0, seg = 2 } = {}) {
    let g;
    if (round > 0) g = new RoundedBoxGeometry(w, h, d, seg, Math.min(round, Math.min(w, h, d) * 0.48));
    else g = new THREE.BoxGeometry(w, h, d);
    _e.set(rx, ry, rz, 'XYZ'); _q.setFromEuler(_e);
    this.add(g, mat, new THREE.Matrix4().compose(_v1.set(x, y, z), _q, _v2.set(1, 1, 1)));
  }
  cyl(rTop, rBot, h, seg, mat, x, y, z, { rx = 0, ry = 0, rz = 0, open = false } = {}) {
    const g = new THREE.CylinderGeometry(rTop, rBot, h, seg, 1, open);
    _e.set(rx, ry, rz, 'XYZ'); _q.setFromEuler(_e);
    this.add(g, mat, new THREE.Matrix4().compose(_v1.set(x, y, z), _q, _v2.set(1, 1, 1)));
  }
  tube(ax, ay, az, bx, by, bz, r, mat, seg = 7) {
    const dx = bx - ax, dy = by - ay, dz = bz - az;
    const len = Math.hypot(dx, dy, dz);
    if (len < 1e-4) return;
    const g = new THREE.CylinderGeometry(r, r, len, seg, 1);
    _q.setFromUnitVectors(new THREE.Vector3(0, 1, 0), _v1.set(dx / len, dy / len, dz / len));
    this.add(g, mat, new THREE.Matrix4().compose(_v2.set((ax + bx) / 2, (ay + by) / 2, (az + bz) / 2), _q, new THREE.Vector3(1, 1, 1)));
  }
  // Helical coil spring wrapped around the line a→b.
  spring(ax, ay, az, bx, by, bz, radius, turns, wireR, mat) {
    const A = new THREE.Vector3(ax, ay, az), B = new THREE.Vector3(bx, by, bz);
    const axis = new THREE.Vector3().subVectors(B, A);
    const len = axis.length();
    axis.normalize();
    const up = Math.abs(axis.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
    const u = new THREE.Vector3().crossVectors(axis, up).normalize();
    const v = new THREE.Vector3().crossVectors(axis, u).normalize();
    const pts = [];
    const N = turns * 10;
    for (let i = 0; i <= N; i++) {
      const t = i / N;
      const a = t * turns * TAU;
      const c = A.clone().addScaledVector(axis, len * t);
      c.addScaledVector(u, Math.cos(a) * radius).addScaledVector(v, Math.sin(a) * radius);
      pts.push(c);
    }
    const curve = new THREE.CatmullRomCurve3(pts, false, 'catmullrom', 0.3);
    const g = new THREE.TubeGeometry(curve, N, wireR, 5, false);
    this.add(g, mat);
  }
  // Generic geometry: assumes geometry already positioned in local space.
  geo(g, mat) { this.add(g, mat, null); }
  build(parent) {
    for (const [mat, list] of this.buckets) {
      const merged = mergeGeometries(list, false);
      for (const g of list) g.dispose();
      if (!merged) { console.warn('VehicleModel: geometry merge failed for', mat.name || mat.type); continue; }
      merged.computeBoundingSphere();
      const mesh = new THREE.Mesh(merged, mat);
      mesh.castShadow = !mat.transparent;
      mesh.receiveShadow = !mat.transparent;
      parent.add(mesh);
    }
    this.buckets.clear();
  }
}

// Side-profile extrusion. points are [s, y] with s positive toward the front.
function profileGeo(points, width, bevel = 0.045) {
  const shape = new THREE.Shape();
  shape.moveTo(points[0][0], points[0][1]);
  for (let i = 1; i < points.length; i++) shape.lineTo(points[i][0], points[i][1]);
  shape.closePath();
  const depth = Math.max(0.04, width - 2 * bevel);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 2, curveSegments: 2, steps: 1,
  });
  geo.rotateY(Math.PI / 2);
  geo.translate(-depth / 2, 0, 0);
  return geo;
}

// Rounded fabric tunnel (truck canopy): half-elliptical shell running along Z.
function tunnelGeo(halfW, height, length, segs = 10) {
  const pos = [];
  const uv = [];
  const ring = [];
  for (let i = 0; i <= segs; i++) {
    const a = (i / segs) * Math.PI;
    ring.push([Math.cos(a) * halfW, Math.sin(a) * height]);
  }
  const z0 = -length / 2, z1 = length / 2;
  for (let i = 0; i < segs; i++) {
    const [x0, y0] = ring[i], [x1, y1] = ring[i + 1];
    // outer surface
    pos.push(x0, y0, z0, x1, y1, z0, x1, y1, z1);
    pos.push(x0, y0, z0, x1, y1, z1, x0, y0, z1);
    // end caps (fan to base centre)
    pos.push(0, 0, z0, x1, y1, z0, x0, y0, z0);
    pos.push(0, 0, z1, x0, y0, z1, x1, y1, z1);
  }
  // bottom face
  pos.push(-halfW, 0, z0, halfW, 0, z1, halfW, 0, z0);
  pos.push(-halfW, 0, z0, -halfW, 0, z1, halfW, 0, z1);
  uv.push(...new Array((pos.length / 3) * 2).fill(0));
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.computeVertexNormals();
  return geo;
}

// ── Materials ────────────────────────────────────────────────────────────────
function makeMaterials(spec, livery) {
  const vis = spec.visual;
  const bodyColor = livery?.body || vis.body;
  const accentColor = livery?.accent || vis.accent;
  const paint = new THREE.MeshPhysicalMaterial({ color: bodyColor, metalness: 0.48, roughness: 0.3, clearcoat: 1.0, clearcoatRoughness: 0.08, envMapIntensity: 1.1 });
  const accent = new THREE.MeshPhysicalMaterial({ color: accentColor, metalness: 0.35, roughness: 0.35, clearcoat: 0.8, clearcoatRoughness: 0.12, envMapIntensity: 1.0 });
  const trim = new THREE.MeshStandardMaterial({ color: vis.trim, roughness: 0.78, metalness: 0.12 });
  const rubber = new THREE.MeshStandardMaterial({ color: '#121314', roughness: 0.94, metalness: 0.0 });
  const metal = new THREE.MeshStandardMaterial({ color: '#a3a8ad', roughness: 0.3, metalness: 0.92 });
  const darkMetal = new THREE.MeshStandardMaterial({ color: '#383c3f', roughness: 0.52, metalness: 0.82 });
  const glass = new THREE.MeshPhysicalMaterial({ color: '#0a141a', roughness: 0.06, metalness: 0.35, clearcoat: 1, clearcoatRoughness: 0.04, envMapIntensity: 1.7, transparent: true, opacity: 0.86 });
  const rim = new THREE.MeshStandardMaterial({ color: vis.rim, roughness: 0.34, metalness: 0.88 });
  const seat = new THREE.MeshStandardMaterial({ color: vis.seat, roughness: 0.88, metalness: 0.05 });
  const light = new THREE.MeshStandardMaterial({ color: '#fff3d6', emissive: '#ffe2a0', emissiveIntensity: 0.85, roughness: 0.25 });
  const tail = new THREE.MeshStandardMaterial({ color: '#4a0d09', emissive: '#ff2b18', emissiveIntensity: 0.55, roughness: 0.3 });
  const fabric = new THREE.MeshStandardMaterial({ color: '#cdbb92', roughness: 0.95, metalness: 0, side: THREE.DoubleSide });
  const wood = new THREE.MeshStandardMaterial({ color: '#8f6a43', roughness: 0.85 });
  const red = new THREE.MeshStandardMaterial({ color: '#c9372c', roughness: 0.5, metalness: 0.2 });
  for (const [k, m] of Object.entries({ paint, accent, trim, rubber, metal, darkMetal, glass, rim, seat, light, tail, fabric, wood, red })) m.name = k;
  return { paint, accent, trim, rubber, metal, darkMetal, glass, rim, seat, light, tail, fabric, wood, red, vis };
}

// ── Wheels ───────────────────────────────────────────────────────────────────
function buildWheelAssets(radius, width, mats) {
  const R = radius, W = width;
  // Tyre carcass + chunky tread lugs.
  const tireParts = [];
  const carcass = new THREE.CylinderGeometry(R * 0.985, R * 0.985, W, 28, 1);
  carcass.rotateZ(Math.PI / 2);
  tireParts.push(carcass);
  const lugCount = Math.max(15, Math.round(R * 34));
  const rows = [-1, 0, 1];
  for (let i = 0; i < lugCount; i++) {
    for (const row of rows) {
      const a = (i / lugCount) * TAU + (row === 0 ? 0.11 : row * 0.19);
      const g = new THREE.BoxGeometry(W * 0.3, 0.1, 0.12 + R * 0.03);
      g.translate(row * W * 0.27, R * 0.965, 0);
      g.rotateX(a);
      tireParts.push(g);
    }
    // shoulder blocks wrapping the sidewall edge
    for (const side of [-1, 1]) {
      const a = ((i + 0.5) / lugCount) * TAU;
      const g = new THREE.BoxGeometry(W * 0.17, R * 0.17, R * 0.2);
      g.translate(side * W * 0.49, R * 0.82, 0);
      g.rotateX(a);
      tireParts.push(g);
    }
  }
  const tire = mergeGeometries(tireParts.map((g) => (g.index ? g.toNonIndexed() : g)), false);

  // Rim barrel, twin spokes, deep outer lip, beadlock ring & hub.
  const rimParts = [];
  const barrel = new THREE.CylinderGeometry(R * 0.58, R * 0.58, W * 0.9, 24, 1);
  barrel.rotateZ(Math.PI / 2);
  rimParts.push(barrel);
  const spokeCount = 6;
  for (const side of [-1, 1]) {
    for (let k = 0; k < spokeCount; k++) {
      const g = new THREE.BoxGeometry(0.055, R * 0.46, 0.13);
      g.translate(side * W * 0.455, R * 0.33, 0);
      g.rotateX((k / spokeCount) * TAU + (side > 0 ? 0 : 0.18));
      rimParts.push(g);
      // split-spoke cross brace for a deeper, more motorsport wheel face
      const g2 = new THREE.BoxGeometry(0.04, R * 0.3, 0.09);
      g2.translate(side * W * 0.44, R * 0.24, 0);
      g2.rotateX((k / spokeCount) * TAU + (side > 0 ? 0.26 : -0.12));
      rimParts.push(g2);
    }
    // outer lip ring
    const lip = new THREE.TorusGeometry(R * 0.57, R * 0.045, 6, 26);
    lip.rotateY(Math.PI / 2);
    lip.translate(side * W * 0.455, 0, 0);
    rimParts.push(lip);
  }
  const rimGeo = mergeGeometries(rimParts.map((g) => (g.index ? g.toNonIndexed() : g)), false);

  const accentParts = [];
  for (const side of [-1, 1]) {
    const ring = new THREE.TorusGeometry(R * 0.585, R * 0.045, 6, 26);
    ring.rotateY(Math.PI / 2);
    ring.translate(side * W * 0.495, 0, 0);
    accentParts.push(ring);
    const hub = new THREE.CylinderGeometry(R * 0.14, R * 0.17, W * 0.16, 12);
    hub.rotateZ(Math.PI / 2);
    hub.translate(side * W * 0.48, 0, 0);
    accentParts.push(hub);
  }
  const accentGeo = mergeGeometries(accentParts.map((g) => (g.index ? g.toNonIndexed() : g)), false);

  // Brake discs, beadlock bolts and lug nuts (dark metal).
  const darkParts = [];
  for (const side of [-1, 1]) {
    const disc = new THREE.CylinderGeometry(R * 0.46, R * 0.46, 0.04, 20);
    disc.rotateZ(Math.PI / 2);
    disc.translate(side * W * 0.2, 0, 0);
    darkParts.push(disc);
    // beadlock bolts ringing the rim lip
    const bolts = 12;
    for (let k = 0; k < bolts; k++) {
      const a = (k / bolts) * TAU + (side > 0 ? 0 : 0.13);
      const bolt = new THREE.CylinderGeometry(R * 0.028, R * 0.028, W * 0.07, 5);
      bolt.rotateZ(Math.PI / 2);
      bolt.translate(side * W * 0.535, Math.cos(a) * R * 0.585, Math.sin(a) * R * 0.585);
      darkParts.push(bolt);
    }
    // lug nuts around the hub
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * TAU;
      const nut = new THREE.CylinderGeometry(R * 0.036, R * 0.036, W * 0.08, 6);
      nut.rotateZ(Math.PI / 2);
      nut.translate(side * W * 0.555, Math.cos(a) * R * 0.25, Math.sin(a) * R * 0.25);
      darkParts.push(nut);
    }
  }
  const darkGeo = mergeGeometries(darkParts.map((g) => (g.index ? g.toNonIndexed() : g)), false);

  // Brake caliper clamped over the disc (painted red).
  const calParts = [];
  for (const side of [-1, 1]) {
    const cal = new RoundedBoxGeometry(W * 0.2, R * 0.34, R * 0.2, 2, R * 0.05);
    const ang = 0.72;
    cal.translate(side * W * 0.2, Math.cos(ang) * R * 0.36, Math.sin(ang) * R * 0.36);
    cal.rotateX(0); // sits on the disc face; rotation baked by translate
    calParts.push(cal);
  }
  const calGeo = mergeGeometries(calParts.map((g) => (g.index ? g.toNonIndexed() : g)), false);
  return { tire, rim: rimGeo, accent: accentGeo, dark: darkGeo, caliper: calGeo, radius: R, width: W };
}

function addWheelMeshes(group, assets, m) {
  const tire = new THREE.Mesh(assets.tire, m.rubber); tire.castShadow = true; group.add(tire);
  const rim = new THREE.Mesh(assets.rim, m.rim); rim.castShadow = true; group.add(rim);
  const accent = new THREE.Mesh(assets.accent, m.accent); accent.castShadow = true; group.add(accent);
  const dark = new THREE.Mesh(assets.dark, m.darkMetal); group.add(dark);
  const cal = new THREE.Mesh(assets.caliper, m.red); group.add(cal);
  return group;
}

// Race-number / wordmark decal, generated with canvas text.
function makeDecalCanvas(number, label, color = '#f6f1e6', accent = '#ffb238') {
  const S = 256;
  const c = document.createElement('canvas'); c.width = c.height = S;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, S, S);
  if (label) {
    ctx.fillStyle = accent;
    ctx.fillRect(30, 18, 62, 8);
    ctx.font = '700 21px "Barlow Condensed", "Arial Narrow", Arial, sans-serif';
    ctx.fillStyle = color;
    ctx.textAlign = 'left'; ctx.textBaseline = 'top';
    ctx.fillText(label.toUpperCase(), 30, 32);
  }
  ctx.font = '800 150px "Barlow Condensed", "Arial Narrow", Impact, sans-serif';
  ctx.fillStyle = color; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(String(number), S / 2, S / 2 + 28);
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
  return tex;
}

function addDecal(parent, { number, label, x, y, z, w = 0.6, h = 0.6, ry = 0, rx = 0, color = '#f6f1e6', accent = '#ffb238', opacity = 0.94 }) {
  const tex = makeDecalCanvas(number, label, color, accent);
  const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, toneMapped: true, fog: false });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
  mesh.position.set(x, y, z); mesh.rotation.set(rx, ry, 0);
  mesh.renderOrder = 1;
  parent.add(mesh);
  return mesh;
}

function addSideDecals(parent, spec, number, label, x, y, z, size, opts = {}) {
  addDecal(parent, { number, label, x, y, z, w: size, h: size, ry: Math.PI / 2, color: opts.color, accent: opts.accent });
  addDecal(parent, { number, label, x: -x, y, z, w: size, h: size, ry: -Math.PI / 2, color: opts.color, accent: opts.accent });
}

function makePlateCanvas(text) {
  const W = 256, H = 96;
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, W, H);
  const r = 12;
  ctx.fillStyle = '#f2eee3';
  ctx.beginPath();
  ctx.moveTo(r, 0); ctx.lineTo(W - r, 0); ctx.quadraticCurveTo(W, 0, W, r);
  ctx.lineTo(W, H - r); ctx.quadraticCurveTo(W, H, W - r, H);
  ctx.lineTo(r, H); ctx.quadraticCurveTo(0, H, 0, H - r);
  ctx.lineTo(0, r); ctx.quadraticCurveTo(0, 0, r, 0);
  ctx.closePath(); ctx.fill();
  ctx.lineWidth = 8; ctx.strokeStyle = '#20242a'; ctx.stroke();
  ctx.fillStyle = '#191c20';
  ctx.font = '800 58px "Barlow Condensed", "Arial Narrow", Arial, sans-serif';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(String(text).toUpperCase(), W / 2, H / 2 + 4);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
  return tex;
}

function addPlate(parent, text, { x, y, z, ry = 0, w = 0.42, h = 0.158 }) {
  if (!text) return null;
  const mat = new THREE.MeshBasicMaterial({ map: makePlateCanvas(text), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3, toneMapped: true, fog: false });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
  mesh.position.set(x, y, z); mesh.rotation.y = ry;
  mesh.renderOrder = 2;
  parent.add(mesh);
  return mesh;
}

function restWheelY(spec, axle) {
  const travel = axle.travel ?? spec.susp.travel;
  return -(0.12 + travel * (1 - spec.susp.restFrac));
}

function addFenderArcs(b, spec, m, opts = {}) {
  const { rad = 0.09, tube = 0.085, mat = m.trim, xFactor = 0.33, scaleZ = 1.0, yOff = 0.03 } = opts;
  for (const ax of spec.axles) {
    const wy = restWheelY(spec, ax) + yOff;
    for (const side of [-1, 1]) {
      const g = new THREE.TorusGeometry(ax.radius + rad, tube, 8, 22, Math.PI);
      g.rotateY(Math.PI / 2);
      g.scale(1, 1, scaleZ);
      g.translate(side * (spec.track / 2 + ax.width * xFactor), wy, ax.z);
      b.add(g, mat);
    }
  }
}

// Forward-facing circular lamp (front is -Z).
function addLamp(b, m, x, y, z, r, housingMat = m.trim, lensMat = m.light) {
  b.cyl(r * 1.2, r * 1.2, 0.12, 16, housingMat, x, y, z + 0.05, { rx: Math.PI / 2 });
  b.cyl(r, r, 0.055, 16, lensMat, x, y, z - 0.015, { rx: Math.PI / 2 });
}

// ═════════════════════════════════════════════════════════════════════════════
// 1. TRAIL SCOUT X4 — overland pickup
// ═════════════════════════════════════════════════════════════════════════════
function buildTrailScout(b, m, spec, root, body) {
  const W = 1.9;
  // Ladder frame + underbody.
  b.box(1.42, 0.2, 4.2, m.trim, 0, -0.05, 0, { round: 0.04 });
  for (const sx of [-0.52, 0.52]) b.box(0.12, 0.16, 4.3, m.darkMetal, sx, -0.08, 0);
  // Main body slab.
  b.geo(profileGeo([
    [-2.38, -0.06], [2.28, -0.06], [2.39, 0.05], [2.39, 0.34], [2.24, 0.46], [2.05, 0.52],
    [0.98, 0.63], [-0.58, 0.64], [-0.65, 0.6], [-2.38, 0.59], [-2.41, 0.5], [-2.41, 0.02],
  ], W, 0.055), m.paint);
  // Hood centre stripe + raised power bulge.
  b.box(0.34, 0.028, 1.04, m.accent, 0, 0.598, -1.49, { rx: -0.103, round: 0.01 });
  b.box(0.56, 0.05, 0.72, m.paint, 0, 0.585, -1.42, { rx: -0.103, round: 0.02 });
  // Rocker stripes.
  for (const s of [-1, 1]) {
    b.box(0.02, 0.1, 2.2, m.accent, s * 0.962, 0.2, 0.18);
    b.box(0.04, 0.08, 2.25, m.trim, s * 0.955, 0.01, 0.15);
  }
  // Bed liner, rails and tailgate.
  b.box(1.64, 0.055, 1.62, m.trim, 0, 0.618, 1.51, { round: 0.02 });
  for (const s of [-1, 1]) b.box(0.12, 0.15, 1.76, m.paint, s * 0.885, 0.675, 1.48, { round: 0.035 });
  b.box(1.86, 0.17, 0.12, m.paint, 0, 0.675, 2.35, { round: 0.035 });
  b.box(1.78, 0.13, 0.1, m.paint, 0, 0.675, 0.66, { round: 0.03 });
  b.box(0.26, 0.03, 0.06, m.darkMetal, 0, 0.63, 2.42);
  // Cargo: crate, cooler, jerry can.
  b.box(0.68, 0.36, 0.52, m.wood, 0.36, 0.83, 1.12, { round: 0.03 });
  b.box(0.7, 0.05, 0.54, m.trim, 0.36, 1.0, 1.12);
  b.box(0.3, 0.42, 0.2, m.accent, -0.48, 0.88, 0.86, { round: 0.04 });
  b.box(0.12, 0.06, 0.08, m.trim, -0.48, 1.1, 0.86);
  // Greenhouse (glass block) + roof.
  b.geo(profileGeo([[-0.78, 0.63], [0.99, 0.63], [0.52, 1.34], [-0.5, 1.34]], 1.72, 0.035), m.glass);
  b.box(1.74, 0.1, 1.12, m.paint, 0, 1.365, -0.01, { round: 0.05 });
  b.box(1.78, 0.06, 0.12, m.paint, 0, 1.335, 0.52, { round: 0.025 });
  // Pillars.
  for (const s of [-1, 1]) {
    b.tube(s * 0.82, 0.63, -0.97, s * 0.775, 1.35, -0.5, 0.055, m.paint);
    b.tube(s * 0.85, 0.63, -0.03, s * 0.83, 1.35, -0.03, 0.05, m.paint);
    b.tube(s * 0.84, 0.63, 0.69, s * 0.81, 1.35, 0.47, 0.06, m.paint);
    b.box(0.06, 0.045, 1.75, m.trim, s * 0.875, 0.655, 0.02);
  }
  // Roof rack.
  for (const s of [-1, 1]) {
    b.tube(s * 0.74, 1.49, -0.46, s * 0.74, 1.49, 0.42, 0.032, m.darkMetal);
    for (const zz of [-0.42, 0.38]) b.tube(s * 0.74, 1.4, zz, s * 0.74, 1.49, zz, 0.03, m.darkMetal);
  }
  for (const zz of [-0.44, -0.15, 0.15, 0.42]) b.tube(-0.74, 1.49, zz, 0.74, 1.49, zz, 0.028, m.darkMetal);
  // Rack cargo: duffel bags.
  b.box(0.62, 0.22, 0.52, m.accent, 0.24, 1.6, 0.02, { round: 0.09, seg: 3 });
  b.box(0.46, 0.17, 0.4, m.trim, -0.32, 1.57, -0.12, { round: 0.07, seg: 3 });
  for (const zz of [-0.12, 0.14]) b.box(0.65, 0.235, 0.035, m.trim, 0.24, 1.6, zz);
  // Roof light bar.
  b.box(1.0, 0.07, 0.09, m.trim, 0, 1.47, -0.57, { round: 0.02 });
  for (const lx of [-0.36, -0.12, 0.12, 0.36]) addLamp(b, m, lx, 1.47, -0.63, 0.06);
  // Mirrors + handles + antenna.
  for (const s of [-1, 1]) {
    b.box(0.2, 0.035, 0.05, m.trim, s * 0.96, 0.8, -0.88);
    b.box(0.16, 0.13, 0.08, m.paint, s * 1.06, 0.83, -0.88, { round: 0.025 });
    b.box(0.07, 0.09, 0.035, m.darkMetal, s * 1.135, 0.83, -0.86);
    b.box(0.035, 0.035, 0.16, m.trim, s * 0.965, 0.52, 0.06);
    b.box(0.035, 0.035, 0.16, m.trim, s * 0.965, 0.52, 0.88);
  }
  b.tube(-0.84, 0.62, 2.1, -0.84, 1.85, 2.16, 0.016, m.trim, 5);
  // Snorkel on right A-pillar.
  b.tube(0.93, 0.42, -0.82, 0.92, 0.64, -0.9, 0.06, m.trim);
  b.tube(0.92, 0.64, -0.9, 0.865, 1.44, -0.52, 0.06, m.trim);
  b.box(0.2, 0.17, 0.32, m.trim, 0.855, 1.5, -0.52, { round: 0.055 });
  b.box(0.17, 0.08, 0.22, m.accent, 0.855, 1.6, -0.55, { round: 0.03 });
  // Side steps / rock sliders.
  for (const s of [-1, 1]) {
    b.tube(s * 0.97, -0.16, -0.5, s * 0.97, -0.16, 0.72, 0.055, m.darkMetal);
    for (const zz of [-0.35, 0.06, 0.46]) b.tube(s * 0.78, -0.14, zz, s * 0.97, -0.16, zz, 0.04, m.darkMetal);
    b.box(0.24, 0.035, 0.9, m.trim, s * 1.03, -0.115, 0.12, { round: 0.015 });
  }
  // Front end: bumper, bull bar, winch, skid plate, grille, lamps.
  b.box(1.96, 0.22, 0.32, m.darkMetal, 0, 0.08, -2.43, { round: 0.05 });
  b.box(1.2, 0.05, 0.62, m.metal, 0, -0.08, -2.18, { rx: -0.35 });
  b.cyl(0.13, 0.13, 0.52, 18, m.metal, 0, 0.26, -2.49, { rz: Math.PI / 2 });
  b.box(0.56, 0.1, 0.1, m.trim, 0, 0.26, -2.6);
  b.box(0.9, 0.25, 0.08, m.trim, 0, 0.34, -2.38);
  for (const gy of [0.27, 0.34, 0.41]) b.box(0.78, 0.025, 0.035, m.darkMetal, 0, gy, -2.425);
  for (const s of [-1, 1]) {
    addLamp(b, m, s * 0.66, 0.37, -2.39, 0.145);
    b.box(0.13, 0.06, 0.04, m.accent, s * 0.82, 0.25, -2.405, { round: 0.015 });
    // Bull-bar uprights and cross tubes.
    b.tube(s * 0.44, 0.15, -2.58, s * 0.44, 0.72, -2.56, 0.048, m.darkMetal);
    b.tube(s * 0.46, 0.42, -2.585, s * 0.9, 0.18, -2.43, 0.04, m.darkMetal);
    // Tow hooks.
    b.box(0.1, 0.08, 0.12, m.red, s * 0.62, 0.04, -2.6, { round: 0.02 });
  }
  b.tube(-0.44, 0.72, -2.56, 0.44, 0.72, -2.56, 0.048, m.darkMetal);
  b.tube(-0.44, 0.5, -2.57, 0.44, 0.5, -2.57, 0.04, m.darkMetal);
  // Rear end.
  b.box(1.92, 0.2, 0.24, m.darkMetal, 0, 0.04, 2.45, { round: 0.05 });
  for (const s of [-1, 1]) {
    b.box(0.1, 0.28, 0.06, m.tail, s * 0.87, 0.47, 2.4, { round: 0.02 });
    b.box(0.12, 0.1, 0.04, m.accent, s * 0.87, 0.29, 2.41, { round: 0.015 });
    b.box(0.36, 0.4, 0.035, m.trim, s * 0.86, -0.42, 1.98);
  }
  b.box(0.26, 0.18, 0.05, m.accent, 0, 0.44, 2.43, { round: 0.015 });
  b.tube(0.52, -0.04, 2.0, 0.52, -0.04, 2.62, 0.055, m.metal);
  b.tube(0.52, -0.04, 2.62, 0.62, -0.02, 2.72, 0.06, m.darkMetal);
  // Door seams, fuel fillers, wipers, hood pins, bed tie-downs, rock lights.
  for (const s of [-1, 1]) {
    for (const zz of [-0.64, 0.48]) b.box(0.014, 0.5, 0.022, m.darkMetal, s * 0.952, 0.32, zz);
    b.box(0.014, 0.02, 2.12, m.darkMetal, s * 0.952, 0.6, -0.08);
    b.cyl(0.075, 0.075, 0.03, 12, m.darkMetal, s * 0.955, 0.34, 0.66, { rz: Math.PI / 2 });
    b.cyl(0.058, 0.058, 0.04, 12, m.accent, s * 0.957, 0.34, 0.66, { rz: Math.PI / 2 });
    b.tube(s * 0.24, 0.655, -0.975, s * 0.44, 0.72, -0.9, 0.014, m.darkMetal, 5);
    b.box(0.03, 0.03, 0.2, m.darkMetal, s * 0.44, 0.725, -0.9, { rx: -0.3, ry: s * 0.25 });
    b.cyl(0.03, 0.036, 0.05, 8, m.metal, s * 0.72, 0.555, -2.08);
    b.box(0.06, 0.05, 0.07, m.darkMetal, s * 0.72, 0.6, 2.37);
    for (const zz of [0.8, 1.35, 1.95]) b.box(0.035, 0.05, 0.09, m.darkMetal, s * 0.955, 0.745, zz);
    b.box(0.05, 0.035, 0.14, m.light, s * 0.985, -0.2, -0.12);
    b.box(0.05, 0.035, 0.14, m.light, s * 0.985, -0.2, 0.42);
    // inner wheel-arch liners so you don't see straight through the body above the tyres
    b.box(0.34, 0.05, 0.98, m.trim, s * 0.74, 0.06, -1.45, { rz: s * 0.08 });
    b.box(0.34, 0.05, 0.98, m.trim, s * 0.74, 0.06, 1.5, { rz: s * 0.08 });
  }
  // Tailgate handle + hinges + rear plate frame.
  b.box(0.34, 0.05, 0.05, m.darkMetal, 0, 0.68, 2.43, { round: 0.015 });
  b.box(0.44, 0.18, 0.02, m.darkMetal, 0, 0.35, 2.405);
  // Grille badge.
  b.cyl(0.072, 0.072, 0.03, 12, m.accent, 0, 0.34, -2.438, { rx: Math.PI / 2 });
  b.cyl(0.042, 0.042, 0.036, 10, m.darkMetal, 0, 0.34, -2.432, { rx: Math.PI / 2 });
  // Underbody mechanicals: fuel tank, gearbox, transfer case, exhaust run.
  b.box(0.9, 0.16, 0.72, m.darkMetal, 0, -0.2, 0.55, { round: 0.03 });
  b.box(0.34, 0.2, 0.62, m.darkMetal, 0, -0.17, -0.55, { round: 0.03 });
  b.box(0.3, 0.18, 0.32, m.metal, 0, -0.18, 0.02, { round: 0.03 });
  b.tube(0.3, -0.14, -0.9, 0.42, -0.12, 0.2, 0.035, m.metal);
  b.tube(0.42, -0.12, 0.2, 0.52, -0.05, 1.95, 0.035, m.metal);
  // Fender flares + inner liners.
  addFenderArcs(b, spec, m, { rad: 0.11, tube: 0.09, xFactor: 0.34, scaleZ: 1.04 });
  // Decals.
  addSideDecals(body, spec, '04', 'Trail Scout', 0.965, 0.37, 0.12, 0.56, { color: '#f6f1e6', accent: '#f3eee2' });
  addDecal(body, { number: 'TRAILFORGE', label: '', x: 0.965, y: 0.1, z: 0.18, w: 1.25, h: 0.11, ry: Math.PI / 2, color: '#f6f1e6' });
  addDecal(body, { number: 'TRAILFORGE', label: '', x: -0.965, y: 0.1, z: 0.18, w: 1.25, h: 0.11, ry: -Math.PI / 2, color: '#f6f1e6' });
  addPlate(body, spec.visual.plate, { x: 0, y: 0.35, z: 2.42 });
  return { exhausts: [[0.56, -0.02, 2.78]], spareWheel: { x: -0.28, y: 0.87, z: 1.73, rz: Math.PI / 2, scale: 0.96 } };
}

// ═════════════════════════════════════════════════════════════════════════════
// 2. DUNE RAPTOR — rear-drive sand buggy
// ═════════════════════════════════════════════════════════════════════════════
function buildRaptor(b, m, spec, root, body) {
  // Central tub.
  b.box(0.96, 0.12, 3.45, m.trim, 0, -0.02, 0.05, { round: 0.04 });
  b.geo(profileGeo([
    [-1.9, -0.03], [1.98, -0.02], [2.06, 0.22], [1.52, 0.36], [0.62, 0.46], [0.24, 0.36],
    [-0.58, 0.5], [-1.26, 0.42], [-1.9, 0.32],
  ], 1.16, 0.05), m.paint);
  // Nose & hood details.
  b.box(0.92, 0.05, 0.85, m.metal, 0, -0.09, -1.9, { rx: 0.2 });
  b.box(0.46, 0.025, 0.9, m.accent, 0, 0.432, -1.14, { rx: -0.075, round: 0.01 });
  b.box(0.26, 0.035, 0.38, m.darkMetal, 0, 0.36, -1.72, { rx: -0.13, round: 0.01 });
  for (const s of [-1, 1]) {
    b.box(0.04, 0.2, 1.05, m.accent, s * 0.605, 0.29, 0.0, { round: 0.015 });
    b.box(0.02, 0.06, 1.7, m.trim, s * 0.588, 0.17, 0.15);
    // front mini fenders
    b.box(0.22, 0.04, 0.55, m.accent, s * 0.66, 0.3, -1.5, { rz: s * 0.18, round: 0.015 });
  }
  // Cockpit interior.
  for (const sx of [-0.25, 0.25]) {
    b.box(0.4, 0.16, 0.44, m.seat, sx, 0.52, 0.02, { round: 0.05 });
    b.box(0.4, 0.58, 0.14, m.seat, sx, 0.8, 0.24, { rx: 0.16, round: 0.05 });
    b.box(0.24, 0.2, 0.11, m.seat, sx, 1.13, 0.3, { rx: 0.16, round: 0.045 });
    b.box(0.24, 0.06, 0.1, m.accent, sx, 1.24, 0.32, { rx: 0.16, round: 0.02 });
  }
  b.box(0.74, 0.16, 0.18, m.trim, 0, 0.56, -0.38, { round: 0.04 });
  // Steering wheel + column.
  {
    const g = new THREE.TorusGeometry(0.16, 0.03, 7, 20);
    g.rotateX(-0.45); g.translate(-0.25, 0.78, -0.34);
    b.geo(g, m.trim);
    b.tube(-0.25, 0.75, -0.34, -0.25, 0.56, -0.48, 0.035, m.darkMetal);
    b.tube(0.0, 0.62, -0.1, 0.0, 0.8, -0.02, 0.022, m.metal); // shifter
    b.box(0.07, 0.08, 0.07, m.red, 0, 0.83, -0.02, { round: 0.02 });
  }
  // Roll cage.
  const R = 0.058;
  for (const s of [-1, 1]) {
    b.tube(s * 0.6, 0.4, 0.42, s * 0.5, 1.38, 0.24, R, m.trim);
    b.tube(s * 0.5, 1.38, 0.24, s * 0.58, 0.4, -0.66, R, m.trim);
    b.tube(s * 0.5, 1.38, 0.24, s * 0.54, 0.4, 1.28, R, m.trim);
    b.tube(s * 0.58, 0.4, -0.66, s * 0.66, 0.52, -1.5, 0.045, m.trim);
    b.tube(s * 0.54, 0.4, 1.28, s * 0.58, 0.42, 0.42, 0.045, m.trim);
    b.tube(s * 0.58, 0.42, 0.6, s * 0.5, 1.38, 0.24, 0.042, m.trim); // side-intrusion diagonal
  }
  b.tube(-0.5, 1.38, 0.24, 0.5, 1.38, 0.24, R, m.trim);
  b.tube(-0.56, 1.32, -0.25, 0.56, 1.32, -0.25, 0.045, m.trim);
  b.tube(-0.5, 1.38, 0.24, 0.5, 0.42, 0.42, 0.04, m.trim); // rear diagonal
  // Roof panel + scoop + light pod.
  b.box(1.06, 0.055, 0.66, m.accent, 0, 1.405, 0.0, { round: 0.03 });
  b.box(0.48, 0.13, 0.5, m.darkMetal, 0, 1.48, 0.02, { round: 0.04 });
  b.box(0.34, 0.06, 0.06, m.trim, 0, 1.5, -0.26, { round: 0.02 });
  for (const lx of [-0.34, -0.12, 0.12, 0.34]) addLamp(b, m, lx, 1.43, -0.36, 0.06);
  addDecal(body, { number: '07', label: 'Dune Raptor', x: 0, y: 1.44, z: 0.06, w: 0.62, h: 0.62, rx: -Math.PI / 2, color: '#1b1d1f', accent: '#1b1d1f' });
  // Engine + intake + exhausts + wing.
  b.box(0.82, 0.44, 0.78, m.darkMetal, 0, 0.52, 1.02, { round: 0.05 });
  b.box(0.62, 0.14, 0.62, m.metal, 0, 0.79, 1.02, { rx: 0.06, round: 0.03 });
  for (const ix of [-0.2, -0.07, 0.07, 0.2]) b.cyl(0.055, 0.065, 0.16, 10, m.metal, ix, 0.93, 0.92, { rx: 0.18 });
  b.box(0.56, 0.3, 0.3, m.trim, 0, 0.56, 1.58, { round: 0.05 });
  b.cyl(0.18, 0.18, 0.7, 16, m.metal, 0.5, 0.56, 1.64, { rz: Math.PI / 2 });
  for (const s of [-1, 1]) {
    b.tube(s * 0.3, 0.42, 1.25, s * 0.48, 0.62, 1.9, 0.07, m.metal);
    b.tube(s * 0.48, 0.62, 1.9, s * 0.5, 0.75, 2.26, 0.075, m.metal);
    b.tube(s * 0.5, 0.75, 2.26, s * 0.52, 0.8, 2.36, 0.085, m.darkMetal);
    b.tube(s * 0.42, 0.48, 1.5, s * 0.55, 1.28, 1.82, 0.035, m.trim);
  }
  b.box(1.64, 0.055, 0.44, m.accent, 0, 1.3, 1.84, { rx: 0.1, round: 0.025 });
  for (const s of [-1, 1]) b.box(0.045, 0.26, 0.5, m.paint, s * 0.82, 1.28, 1.84, { rx: 0.1, round: 0.02 });
  // Rear skid + bumper bars.
  b.box(0.9, 0.05, 0.5, m.metal, 0, 0.05, 2.05, { rx: 0.3 });
  // Slim fender arcs over rear wheels.
  for (const s of [-1, 1]) {
    const g = new THREE.TorusGeometry(0.53 + 0.1, 0.05, 7, 20, Math.PI);
    g.rotateY(Math.PI / 2); g.translate(s * 0.98, restWheelY(spec, spec.axles[1]) + 0.03, 1.55);
    b.add(g, m.trim);
  }
  // Mirrors + flag whip.
  for (const s of [-1, 1]) {
    b.tube(s * 0.6, 0.62, -0.5, s * 0.8, 0.72, -0.55, 0.022, m.trim);
    b.box(0.13, 0.085, 0.04, m.trim, s * 0.85, 0.74, -0.55, { round: 0.02 });
    // Racing harnesses over the seat backs + buckles.
    b.box(0.05, 0.52, 0.018, m.accent, s * 0.25 - 0.08, 0.83, 0.325, { rx: 0.16 });
    b.box(0.05, 0.52, 0.018, m.accent, s * 0.25 + 0.08, 0.83, 0.325, { rx: 0.16 });
    b.box(0.14, 0.06, 0.03, m.metal, s * 0.25, 0.64, 0.35, { rx: 0.16 });
    // Rear mud flaps and a front tow eye.
    b.box(0.3, 0.34, 0.03, m.trim, s * 0.92, -0.42, 2.02);
    // Cooling louvers on the rear engine deck.
    for (const lx of [-0.16, 0, 0.16]) b.box(0.1, 0.03, 0.42, m.darkMetal, lx, 0.875, 1.04, { rx: 0.06 });
    // Whip-light base + side marker lamps.
    b.box(0.06, 0.035, 0.1, m.light, s * 0.6, 0.3, -1.86);
  }
  b.box(0.16, 0.07, 0.05, m.red, 0, 0.02, -2.13, { round: 0.02 });
  // Rear number-plate hanger + tail lamps.
  for (const s of [-1, 1]) b.box(0.16, 0.07, 0.035, m.tail, s * 0.31, 0.24, 1.95, { round: 0.015 });
  b.box(0.42, 0.18, 0.025, m.darkMetal, 0, 0.2, 1.93);
  // Skid-plate bolts + front chassis cross-member.
  for (const s of [-1, 1]) b.cyl(0.03, 0.03, 0.035, 6, m.metal, s * 0.34, 0.13, -1.92);
  b.box(0.94, 0.07, 0.09, m.darkMetal, 0, 0.02, -1.78);
  b.tube(-0.52, 1.28, 1.5, -0.6, 2.35, 2.15, 0.016, m.trim, 5);
  {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 0, -0.2, 0, -0.52, -0.1, 0.05], 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 0, 1, 1, 0.5], 2));
    g.computeVertexNormals();
    g.translate(-0.6, 2.33, 2.15);
    b.geo(g, m.accent);
  }
  // Decals on side panels.
  addSideDecals(body, spec, '07', 'Dune Raptor', 0.632, 0.3, -0.02, 0.4, { color: '#1b1d1f', accent: '#1b1d1f' });
  // Front bumper tube & skid.
  b.tube(-0.55, 0.1, -2.08, 0.55, 0.1, -2.08, 0.045, m.trim);
  b.tube(-0.42, 0.1, -2.08, -0.32, 0.38, -2.1, 0.035, m.trim);
  b.tube(0.42, 0.1, -2.08, 0.32, 0.38, -2.1, 0.035, m.trim);
  b.box(0.22, 0.07, 0.06, m.light, -0.56, 0.27, -2.03);
  b.box(0.22, 0.07, 0.06, m.light, 0.56, 0.27, -2.03);
  addPlate(body, spec.visual.plate, { x: 0, y: 0.2, z: 1.946 });
  return { exhausts: [[-0.52, 0.83, 2.4], [0.52, 0.83, 2.4]], spareWheel: null };
}

// ═════════════════════════════════════════════════════════════════════════════
// 3. BOG TITAN 6×6 — expedition crawler with canvas canopy
// ═════════════════════════════════════════════════════════════════════════════
function buildBogTitan(b, m, spec, root, body) {
  // Ladder frame.
  for (const sx of [-0.55, 0.55]) b.box(0.16, 0.2, 5.3, m.darkMetal, sx, -0.03, 0);
  for (const zz of [-2.4, -1.5, -0.5, 0.5, 1.5, 2.5]) b.box(1.25, 0.14, 0.14, m.darkMetal, 0, -0.02, zz);
  // Lower hull.
  b.geo(profileGeo([
    [-2.85, -0.08], [2.6, -0.08], [2.72, 0.1], [2.72, 0.4], [2.58, 0.6], [2.3, 0.72], [1.72, 0.72],
    [1.62, 0.64], [0.2, 0.64], [-2.85, 0.58],
  ], 2.0, 0.06), m.paint);
  // Hood panel, cream inlays and side stripes.
  b.box(0.84, 0.05, 1.0, m.paint, 0, 0.735, -2.15, { rx: -0.035, round: 0.035 });
  for (const s of [-1, 1]) {
    b.box(0.18, 0.022, 0.96, m.accent, s * 0.6, 0.738, -2.19, { rx: -0.035 });
    b.box(0.022, 0.16, 1.55, m.accent, s * 1.008, 0.42, -1.0);
    b.box(0.024, 0.06, 4.9, m.trim, s * 1.0, 0.08, 0.05);
    b.box(0.024, 0.07, 2.5, m.accent, s * 1.008, 0.5, 1.55);
  }
  // Cab greenhouse + roof.
  b.geo(profileGeo([[0.28, 0.64], [1.8, 0.64], [1.52, 1.63], [0.3, 1.63]], 1.84, 0.035), m.glass);
  b.box(1.9, 0.11, 1.56, m.paint, 0, 1.67, -0.93, { round: 0.05 });
  for (const s of [-1, 1]) {
    b.tube(s * 0.87, 0.64, -1.77, s * 0.835, 1.65, -1.5, 0.062, m.paint);
    b.tube(s * 0.9, 0.64, -1.16, s * 0.87, 1.65, -1.08, 0.052, m.paint);
    b.tube(s * 0.89, 0.64, -0.36, s * 0.86, 1.65, -0.38, 0.062, m.paint);
    b.box(0.055, 0.04, 1.8, m.trim, s * 0.925, 0.66, -0.92);
  }
  // Roof rack + platform.
  for (const s of [-1, 1]) {
    b.tube(s * 0.8, 1.8, -1.58, s * 0.8, 1.8, -0.28, 0.036, m.darkMetal);
    for (const zz of [-1.5, -0.95, -0.38]) b.tube(s * 0.8, 1.72, zz, s * 0.8, 1.8, zz, 0.032, m.darkMetal);
  }
  for (const zz of [-1.56, -1.1, -0.64, -0.3]) b.tube(-0.8, 1.8, zz, 0.8, 1.8, zz, 0.03, m.darkMetal);
  // Folded roof tent + awning.
  b.box(1.44, 0.24, 0.92, m.accent, 0.03, 1.94, -0.85, { round: 0.06 });
  b.box(1.48, 0.035, 0.96, m.trim, 0.03, 1.855, -0.85);
  for (const sx of [-0.38, 0.42]) b.box(0.05, 0.25, 0.94, m.trim, sx, 1.945, -0.85);
  b.tube(-0.82, 1.9, -1.45, -0.82, 1.9, -0.33, 0.075, m.darkMetal);
  // Light bar above windscreen.
  b.box(1.2, 0.08, 0.1, m.trim, 0, 1.77, -1.64, { round: 0.02 });
  for (const lx of [-0.45, -0.15, 0.15, 0.45]) addLamp(b, m, lx, 1.77, -1.7, 0.068);
  // Canvas canopy over the bed.
  const canopy = new THREE.Mesh(tunnelGeo(0.93, 0.87, 2.56, 12), m.fabric);
  canopy.position.set(0, 0.6, 1.52); canopy.castShadow = true; canopy.receiveShadow = true;
  body.add(canopy);
  for (const zz of [0.26, 0.88, 1.5, 2.12, 2.76]) {
    const g = new THREE.TorusGeometry(0.932, 0.036, 6, 22, Math.PI);
    g.rotateY(Math.PI / 2); g.scale(1, 0.935, 1); g.translate(0, 0.6, zz);
    b.add(g, m.trim);
  }
  b.box(0.05, 0.9, 0.04, m.trim, -0.93, 1.03, 2.34);
  // Rear cargo on canopy: jerry cans + high-lift jack + shovel.
  for (const s of [-1, 1]) {
    b.box(0.3, 0.44, 0.2, s > 0 ? m.accent : m.red, s * 0.74, 0.72, 2.86, { round: 0.035 });
    b.box(0.3, 0.05, 0.21, m.trim, s * 0.74, 0.95, 2.86);
  }
  b.box(0.06, 0.07, 2.1, m.metal, 0.965, 0.62, 1.35, { round: 0.02 });
  b.box(0.055, 0.06, 1.25, m.wood, -0.965, 0.62, 1.45, { round: 0.02 });
  b.box(0.12, 0.2, 0.05, m.metal, -0.965, 0.63, 0.8, { round: 0.02 });
  // Steps between axles.
  for (const s of [-1, 1]) {
    for (const zz of [-0.92, 1.0]) {
      b.box(0.26, 0.045, 0.86, m.darkMetal, s * 1.04, -0.28, zz, { round: 0.02 });
      b.tube(s * 0.85, -0.18, zz - 0.3, s * 1.02, -0.28, zz - 0.3, 0.035, m.darkMetal);
      b.tube(s * 0.85, -0.18, zz + 0.3, s * 1.02, -0.28, zz + 0.3, 0.035, m.darkMetal);
    }
    b.tube(s * 0.99, -0.05, -2.4, s * 0.99, -0.05, 2.6, 0.055, m.darkMetal);
  }
  // Snorkel on left A-pillar + intake.
  b.tube(-0.97, 0.48, -1.72, -0.985, 0.72, -1.86, 0.075, m.trim);
  b.tube(-0.985, 0.72, -1.86, -0.93, 2.02, -1.46, 0.075, m.trim);
  b.box(0.24, 0.2, 0.38, m.trim, -0.92, 2.1, -1.46, { round: 0.06 });
  b.box(0.2, 0.09, 0.26, m.accent, -0.92, 2.22, -1.48, { round: 0.03 });
  // Mirrors.
  for (const s of [-1, 1]) {
    b.tube(s * 0.93, 1.02, -1.78, s * 1.12, 1.06, -1.82, 0.032, m.trim);
    b.box(0.2, 0.3, 0.08, m.trim, s * 1.19, 1.08, -1.82, { round: 0.04 });
    b.box(0.17, 0.24, 0.02, m.darkMetal, s * 1.19, 1.08, -1.77, { round: 0.01 });
  }
  // Exhaust stack behind cab.
  b.tube(0.86, 0.3, -0.3, 0.86, 2.15, -0.3, 0.07, m.metal);
  b.cyl(0.105, 0.105, 0.85, 12, m.darkMetal, 0.86, 1.35, -0.3);
  b.cyl(0.11, 0.105, 0.1, 12, m.trim, 0.86, 2.2, -0.3);
  // Front bumper, bull bar, winch, grille, lamps.
  b.box(2.12, 0.3, 0.36, m.darkMetal, 0, 0.08, -2.84, { round: 0.055 });
  b.box(1.5, 0.06, 0.7, m.metal, 0, -0.12, -2.48, { rx: -0.3 });
  b.cyl(0.15, 0.15, 0.6, 18, m.metal, 0, 0.3, -2.9, { rz: Math.PI / 2 });
  b.box(0.66, 0.11, 0.1, m.trim, 0, 0.3, -3.04);
  b.box(1.25, 0.32, 0.08, m.trim, 0, 0.43, -2.75);
  for (const gy of [0.34, 0.42, 0.5, 0.57]) b.box(1.1, 0.03, 0.04, m.darkMetal, 0, gy, -2.8);
  for (const s of [-1, 1]) {
    addLamp(b, m, s * 0.74, 0.5, -2.755, 0.165);
    b.box(0.15, 0.065, 0.04, m.accent, s * 0.9, 0.36, -2.78, { round: 0.015 });
    b.tube(s * 0.52, 0.16, -3.0, s * 0.52, 0.92, -2.97, 0.058, m.darkMetal);
    b.tube(s * 0.54, 0.5, -3.01, s * 0.98, 0.18, -2.84, 0.048, m.darkMetal);
    b.box(0.11, 0.09, 0.13, m.red, s * 0.7, 0.03, -3.03, { round: 0.02 });
    // Rear lamps + flaps.
    b.box(0.11, 0.3, 0.06, m.tail, s * 0.92, 0.42, 2.87, { round: 0.02 });
    b.box(0.46, 0.48, 0.04, m.trim, s * 0.93, -0.52, 2.6);
  }
  b.tube(-0.52, 0.92, -2.97, 0.52, 0.92, -2.97, 0.058, m.darkMetal);
  b.tube(-0.52, 0.66, -2.98, 0.52, 0.66, -2.98, 0.048, m.darkMetal);
  // Rear bumper.
  b.box(2.08, 0.22, 0.26, m.darkMetal, 0, 0.02, 2.97, { round: 0.055 });
  b.box(0.9, 0.07, 0.36, m.darkMetal, 0, 0.34, 2.98, { round: 0.02 });
  // Canopy side windows, cargo straps, roof-rack ladder + traction boards, front mud flaps.
  for (const s of [-1, 1]) {
    for (const zz of [0.92, 1.72]) b.box(0.03, 0.42, 0.6, m.glass, s * 0.928, 0.99, zz, { round: 0.02 });
    b.box(0.44, 0.38, 0.035, m.trim, s * 0.93, -0.44, -1.32);
    b.box(0.03, 0.05, 5.2, m.darkMetal, s * 0.965, 0.16, 0.05);
    // Lockers / side hatches on the hull.
    for (const zz of [-1.2, 0.55, 1.45]) b.box(0.02, 0.24, 0.62, m.darkMetal, s * 1.005, 0.3, zz, { round: 0.015 });
    // Side marker lamps + rock lights.
    b.box(0.035, 0.05, 0.1, m.light, s * 1.005, 0.52, -2.5);
    b.box(0.05, 0.04, 0.14, m.light, s * 1.0, -0.36, -0.9);
    b.box(0.05, 0.04, 0.14, m.light, s * 1.0, -0.36, 0.9);
  }
  for (const zz of [0.57, 1.19, 1.81, 2.44]) {
    const g = new THREE.TorusGeometry(0.94, 0.024, 5, 22, Math.PI);
    g.rotateY(Math.PI / 2); g.scale(1, 0.935, 1); g.translate(0, 0.6, zz);
    b.add(g, m.darkMetal);
  }
  // Rear ladder to the roof rack.
  for (const lx of [0.56, 0.86]) b.tube(lx, 0.42, 2.83, lx, 1.84, 2.55, 0.026, m.darkMetal, 6);
  for (let ly = 0.56; ly < 1.8; ly += 0.24) { const t = (ly - 0.42) / 1.42; b.tube(0.56, ly, 2.83 - t * 0.28, 0.86, ly, 2.83 - t * 0.28, 0.022, m.darkMetal, 6); }
  // Traction boards strapped to the rack.
  for (const s of [-1, 1]) b.box(0.26, 0.03, 1.06, m.red, s * 0.52, 2.015, -0.9, { round: 0.012 });
  // Underbody: gearbox, transfer case, fuel tank.
  b.box(0.36, 0.2, 0.72, m.darkMetal, 0, -0.17, -0.5, { round: 0.03 });
  b.box(0.3, 0.2, 0.36, m.metal, 0, -0.17, -0.02, { round: 0.03 });
  b.box(0.86, 0.18, 0.56, m.darkMetal, 0, -0.19, 0.62, { round: 0.03 });
  // Fender flares.
  addFenderArcs(b, spec, m, { rad: 0.12, tube: 0.1, xFactor: 0.34, scaleZ: 1.05 });
  // Decals.
  addSideDecals(body, spec, '12', 'Bog Titan 6×6', 1.012, 0.38, -1.0, 0.6, { color: '#f6f1e6', accent: '#ffb238' });
  addDecal(body, { number: 'TRAILFORGE', label: '', x: 0, y: 0.62, z: 2.43, w: 1.1, h: 0.11, color: '#f6f1e6' });
  addPlate(body, spec.visual.plate, { x: 0.47, y: 0.34, z: 2.862 });
  return { exhausts: [[0.86, 2.28, -0.3]], spareWheels: [{ x: -0.5, y: 0.56, z: 2.95, ry: Math.PI / 2, scale: 0.84 }] };
}

// ═════════════════════════════════════════════════════════════════════════════
// 4. ROCK KRAKEN — tube-frame rock crawler
// ═════════════════════════════════════════════════════════════════════════════
function buildKraken(b, m, spec, root, body) {
  // Minimal belly pan + compact tub.
  b.box(0.9, 0.14, 3.0, m.trim, 0, -0.02, 0.05, { round: 0.04 });
  b.geo(profileGeo([
    [-1.62, -0.02], [1.5, -0.02], [1.6, 0.22], [1.05, 0.36], [0.44, 0.44], [0.08, 0.34],
    [-0.55, 0.5], [-0.96, 0.5], [-1.62, 0.42],
  ], 1.0, 0.05), m.paint);
  // Yellow side panels + hood inlay + rock sliders.
  for (const s of [-1, 1]) {
    b.box(0.045, 0.23, 0.92, m.accent, s * 0.522, 0.27, -0.02, { round: 0.02 });
    b.box(0.025, 0.07, 1.26, m.trim, s * 0.512, 0.13, -0.1);
    b.tube(s * 0.62, -0.02, -0.9, s * 0.62, -0.02, 0.95, 0.06, m.darkMetal);
    for (const zz of [-0.7, -0.1, 0.5, 0.85]) b.tube(s * 0.48, -0.02, zz, s * 0.62, -0.02, zz, 0.045, m.darkMetal);
    b.box(0.16, 0.045, 1.3, m.accent, s * 0.66, 0.02, 0.0, { round: 0.02 });
  }
  b.box(0.38, 0.026, 0.82, m.accent, 0, 0.432, -0.94, { rx: -0.075, round: 0.01 });
  b.box(0.5, 0.06, 0.8, m.paint, 0, 0.415, -0.92, { rx: -0.075, round: 0.025 });
  // Skid plate.
  b.box(0.86, 0.05, 0.6, m.metal, 0, 0.03, -1.68, { rx: 0.55 });
  // Cockpit: seats, dash, wheel, shifter.
  for (const sx of [-0.24, 0.24]) {
    b.box(0.38, 0.15, 0.42, m.seat, sx, 0.53, 0.0, { round: 0.05 });
    b.box(0.38, 0.56, 0.13, m.seat, sx, 0.8, 0.21, { rx: 0.14, round: 0.05 });
    b.box(0.22, 0.19, 0.11, m.seat, sx, 1.11, 0.26, { rx: 0.14, round: 0.045 });
    b.box(0.23, 0.055, 0.1, m.accent, sx, 1.215, 0.28, { rx: 0.14, round: 0.02 });
  }
  b.box(0.74, 0.17, 0.18, m.trim, 0, 0.56, -0.38, { round: 0.04 });
  {
    const g = new THREE.TorusGeometry(0.155, 0.03, 7, 20); g.rotateX(-0.42); g.translate(-0.24, 0.79, -0.32); b.geo(g, m.trim);
    b.tube(-0.24, 0.76, -0.32, -0.24, 0.56, -0.46, 0.034, m.darkMetal);
    b.tube(0.0, 0.62, -0.1, 0.0, 0.82, -0.02, 0.024, m.metal);
    b.box(0.075, 0.085, 0.075, m.red, 0, 0.86, -0.02, { round: 0.02 });
    // Fire extinguisher on the cage.
    b.cyl(0.065, 0.065, 0.34, 12, m.red, 0.54, 0.76, 0.35, { rx: 0.14 });
    b.cyl(0.028, 0.035, 0.1, 8, m.darkMetal, 0.54, 0.98, 0.32, { rx: 0.14 });
  }
  // Roll cage.
  const R = 0.062;
  for (const s of [-1, 1]) {
    b.tube(s * 0.56, 0.42, 0.3, s * 0.47, 1.42, 0.16, R, m.trim);
    b.tube(s * 0.47, 1.42, 0.16, s * 0.54, 0.4, -0.48, R, m.trim);
    b.tube(s * 0.47, 1.42, 0.16, s * 0.52, 0.44, 1.2, R, m.trim);
    b.tube(s * 0.54, 0.4, -0.48, s * 0.6, 0.48, -1.25, 0.045, m.trim);
    b.tube(s * 0.52, 0.46, 1.1, s * 0.56, 0.44, 0.3, 0.045, m.trim);
    b.tube(s * 0.56, 0.46, 0.5, s * 0.47, 1.42, 0.16, 0.045, m.trim);
  }
  b.tube(-0.47, 1.42, 0.16, 0.47, 1.42, 0.16, R, m.trim);
  b.tube(-0.53, 1.36, -0.25, 0.53, 1.36, -0.25, 0.048, m.trim);
  b.tube(-0.47, 1.42, 0.16, 0.52, 0.44, 1.1, 0.04, m.trim);
  // Roof plate + light bar.
  b.box(0.98, 0.055, 0.6, m.accent, 0, 1.445, -0.04, { round: 0.03 });
  for (const lx of [-0.32, -0.1, 0.1, 0.32]) addLamp(b, m, lx, 1.47, -0.39, 0.06);
  // Engine + intake + exhausts.
  b.box(0.72, 0.42, 0.62, m.darkMetal, 0, 0.54, 0.96, { round: 0.05 });
  b.box(0.56, 0.13, 0.5, m.metal, 0, 0.8, 0.96, { round: 0.03 });
  b.cyl(0.14, 0.17, 0.2, 14, m.metal, 0, 0.95, 1.18);
  for (const s of [-1, 1]) {
    b.tube(s * 0.24, 0.5, 1.24, s * 0.3, 0.72, 1.62, 0.065, m.metal);
    b.tube(s * 0.3, 0.72, 1.62, s * 0.32, 1.1, 1.64, 0.068, m.metal);
    b.cyl(0.082, 0.068, 0.12, 10, m.trim, s * 0.32, 1.15, 1.64);
  }
  // Front stinger + winch + lamps.
  b.tube(-0.46, 0.12, -1.85, -0.3, 0.86, -2.18, 0.062, m.darkMetal);
  b.tube(0.46, 0.12, -1.85, 0.3, 0.86, -2.18, 0.062, m.darkMetal);
  b.tube(-0.34, 0.62, -2.05, 0.34, 0.62, -2.05, 0.052, m.darkMetal);
  b.tube(-0.46, 0.12, -1.85, 0.46, 0.12, -1.85, 0.062, m.darkMetal);
  b.cyl(0.1, 0.1, 0.36, 16, m.metal, 0, 0.26, -1.92, { rz: Math.PI / 2 });
  b.box(0.44, 0.08, 0.08, m.trim, 0, 0.26, -2.02);
  // Rear bumper tubes.
  b.tube(-0.45, 0.14, 1.72, 0.45, 0.14, 1.72, 0.06, m.darkMetal);
  for (const s of [-1, 1]) b.tube(s * 0.45, 0.14, 1.72, s * 0.42, 0.46, 1.66, 0.05, m.darkMetal);
  // Rock lights, hood louvres, tow hooks, harnesses, spare shaft on the cage, mud flaps.
  for (const s of [-1, 1]) {
    for (const zz of [-0.75, -0.1, 0.55]) b.box(0.05, 0.035, 0.12, m.light, s * 0.63, -0.06, zz);
    for (const lz of [-0.78, -0.94, -1.1]) b.box(0.26, 0.022, 0.07, m.darkMetal, s * 0.22, 0.445, lz, { rx: -0.075 });
    b.box(0.05, 0.5, 0.018, m.accent, s * 0.24 - 0.08, 0.82, 0.285, { rx: 0.14 });
    b.box(0.05, 0.5, 0.018, m.accent, s * 0.24 + 0.08, 0.82, 0.285, { rx: 0.14 });
    b.box(0.12, 0.07, 0.05, m.red, s * 0.28, 0.14, -1.88, { round: 0.02 });
    b.box(0.28, 0.3, 0.03, m.trim, s * 0.91, -0.4, -1.62);
    b.box(0.28, 0.3, 0.03, m.trim, s * 0.91, -0.42, 1.66);
  }
  // Spare half-shaft strapped along the left cage tube.
  b.tube(0.585, 0.96, -0.42, 0.565, 0.96, 0.88, 0.036, m.metal, 7);
  b.cyl(0.06, 0.06, 0.09, 8, m.darkMetal, 0.584, 0.96, -0.39, { rx: Math.PI / 2 });
  b.cyl(0.06, 0.06, 0.09, 8, m.darkMetal, 0.566, 0.96, 0.85, { rx: Math.PI / 2 });
  // Rear plate hanger + tail lamps + chase light bar.
  b.box(0.42, 0.18, 0.025, m.darkMetal, 0, 0.3, 1.715);
  for (const s of [-1, 1]) b.box(0.12, 0.07, 0.04, m.tail, s * 0.33, 0.31, 1.71, { round: 0.015 });
  b.box(0.5, 0.06, 0.07, m.trim, 0, 1.06, 1.36, { round: 0.02 });
  for (const lx of [-0.17, 0, 0.17]) addLamp(b, m, lx, 1.06, 1.395, 0.045, m.trim, m.tail);
  // Underbody: bellhousing, transfer case, fuel cell.
  b.box(0.3, 0.18, 0.5, m.darkMetal, 0, -0.16, 0.42, { round: 0.03 });
  b.box(0.26, 0.16, 0.3, m.metal, 0, -0.15, 0.06, { round: 0.03 });
  b.box(0.72, 0.16, 0.4, m.darkMetal, 0, -0.17, 1.0, { round: 0.03 });
  // Slim tube fenders.
  for (const ax of spec.axles) {
    const wy = restWheelY(spec, ax) + 0.03;
    for (const s of [-1, 1]) {
      const g = new THREE.TorusGeometry(ax.radius + 0.1, 0.06, 7, 22, Math.PI);
      g.rotateY(Math.PI / 2); g.translate(s * (spec.track / 2 + 0.3), wy, ax.z);
      b.add(g, m.trim);
      b.box(0.3, 0.045, 0.5, m.accent, s * (spec.track / 2 + 0.28), wy + ax.radius + 0.14, ax.z, { rz: s * -0.2, round: 0.015 });
    }
  }
  // Mirrors + whip flag.
  for (const s of [-1, 1]) {
    b.tube(s * 0.55, 0.6, -0.46, s * 0.76, 0.72, -0.5, 0.022, m.trim);
    b.box(0.13, 0.085, 0.04, m.trim, s * 0.81, 0.74, -0.5, { round: 0.02 });
  }
  b.tube(-0.5, 1.32, 1.25, -0.62, 2.5, 1.75, 0.016, m.trim, 5);
  {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 0, -0.22, 0, -0.55, -0.11, 0.05], 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 0, 1, 1, 0.5], 2));
    g.computeVertexNormals(); g.translate(-0.62, 2.48, 1.75);
    b.geo(g, m.accent);
  }
  addSideDecals(body, spec, '21', 'Rock Kraken', 0.548, 0.28, -0.02, 0.36, { color: '#12211f', accent: '#12211f' });
  addPlate(body, spec.visual.plate, { x: 0, y: 0.3, z: 1.73 });
  return { exhausts: [[-0.32, 1.2, 1.64], [0.32, 1.2, 1.64]], spareWheel: null };
}

// ═════════════════════════════════════════════════════════════════════════════
// 5. APEX PREDATOR — trophy truck
// ═════════════════════════════════════════════════════════════════════════════
function buildApex(b, m, spec, root, body) {
  // Frame + underbody.
  b.box(1.5, 0.18, 4.3, m.trim, 0, -0.04, 0.05, { round: 0.04 });
  // Wide main body.
  b.geo(profileGeo([
    [-2.45, -0.04], [2.38, -0.02], [2.47, 0.2], [2.46, 0.36], [2.28, 0.48], [1.95, 0.54],
    [0.86, 0.68], [-0.75, 0.67], [-0.92, 0.64], [-2.42, 0.62], [-2.48, 0.52], [-2.48, 0.04],
  ], 1.82, 0.06), m.paint);
  // Flared trophy-truck fenders (front & rear).
  for (const s of [-1, 1]) {
    // front fender pod
    b.box(0.4, 0.34, 1.34, m.paint, s * 0.92, 0.36, -1.62, { round: 0.1, seg: 3 });
    b.box(0.42, 0.14, 0.9, m.accent, s * 0.925, 0.5, -1.45, { rx: -0.05, round: 0.04 });
    // rear fender pod
    b.box(0.4, 0.4, 1.42, m.paint, s * 0.92, 0.42, 1.63, { round: 0.1, seg: 3 });
    b.box(0.42, 0.13, 0.96, m.accent, s * 0.925, 0.58, 1.5, { round: 0.04 });
    // stripes along doors
    b.box(0.025, 0.32, 1.38, m.accent, s * 0.933, 0.36, 0.02);
    b.box(0.026, 0.07, 1.5, m.trim, s * 0.928, 0.14, 0.0);
  }
  // Twin racing stripes over hood, roof & bed.
  for (const s of [-1, 1]) {
    b.box(0.17, 0.025, 1.16, m.accent, s * 0.24, 0.615, -1.38, { rx: -0.135 });
    b.box(0.17, 0.022, 0.05, m.accent, s * 0.24, 0.7, -0.69);
    b.box(0.17, 0.022, 0.94, m.accent, s * 0.24, 1.385, 0.09);
    b.box(0.17, 0.022, 0.86, m.accent, s * 0.24, 0.64, 1.95);
  }
  // Hood scoop + vents.
  b.box(0.62, 0.14, 0.74, m.paint, 0, 0.66, -1.4, { rx: -0.135, round: 0.045 });
  b.box(0.46, 0.09, 0.06, m.trim, 0, 0.7, -1.7, { rx: -0.135, round: 0.02 });
  for (const s of [-1, 1]) b.box(0.28, 0.025, 0.06, m.trim, s * 0.65, 0.565, -1.7, { rx: -0.12 });
  // Greenhouse + roof.
  b.geo(profileGeo([[-0.9, 0.67], [0.88, 0.68], [0.34, 1.31], [-0.52, 1.31]], 1.66, 0.035), m.glass);
  b.box(1.68, 0.09, 1.0, m.paint, 0, 1.335, 0.08, { round: 0.05 });
  b.box(0.52, 0.13, 0.52, m.darkMetal, 0, 1.43, 0.0, { round: 0.04 });
  b.box(0.42, 0.05, 0.06, m.trim, 0, 1.43, -0.27, { round: 0.02 });
  for (const s of [-1, 1]) {
    b.tube(s * 0.8, 0.67, -0.87, s * 0.775, 1.32, -0.5, 0.055, m.paint);
    b.tube(s * 0.82, 0.67, 0.05, s * 0.81, 1.32, 0.04, 0.048, m.paint);
    b.tube(s * 0.81, 0.67, 0.7, s * 0.79, 1.32, 0.48, 0.06, m.paint);
    b.box(0.055, 0.04, 1.7, m.trim, s * 0.84, 0.69, 0.02);
  }
  // Rear window louvres.
  for (const ly of [0.82, 0.92, 1.02, 1.12]) b.box(1.3, 0.04, 0.08, m.trim, 0, ly, 0.63 + (ly - 0.67) * 0.27);
  // Roof light bar (6 pods).
  b.box(1.36, 0.08, 0.1, m.trim, 0, 1.45, -0.44, { round: 0.02 });
  for (const lx of [-0.56, -0.335, -0.11, 0.11, 0.335, 0.56]) addLamp(b, m, lx, 1.45, -0.5, 0.065);
  // Bed: twin spares lying flat + tool box.
  b.box(1.5, 0.05, 1.42, m.trim, 0, 0.64, 1.7, { round: 0.02 });
  b.box(0.86, 0.32, 0.36, m.darkMetal, 0, 0.82, 2.2, { round: 0.04 });
  b.box(0.9, 0.05, 0.4, m.trim, 0, 0.995, 2.2);
  // Rear wing.
  for (const s of [-1, 1]) {
    b.tube(s * 0.56, 0.66, 2.08, s * 0.56, 1.08, 2.42, 0.04, m.darkMetal);
    b.box(0.045, 0.24, 0.5, m.paint, s * 0.95, 1.08, 2.36, { round: 0.02 });
  }
  b.box(1.92, 0.055, 0.44, m.accent, 0, 1.1, 2.36, { rx: 0.11, round: 0.025 });
  // Rear lights, bumper, exhausts, flaps.
  for (const s of [-1, 1]) {
    b.box(0.4, 0.065, 0.05, m.tail, s * 0.52, 0.52, 2.49, { round: 0.02 });
    b.box(0.06, 0.22, 0.05, m.tail, s * 0.88, 0.45, 2.48, { round: 0.02 });
    b.box(0.09, 0.09, 0.09, m.red, s * 0.84, 0.04, 2.58, { round: 0.02 });
    b.box(0.36, 0.42, 0.035, m.trim, s * 0.9, -0.46, 2.12);
    b.tube(s * 0.5, -0.03, 2.2, s * 0.5, -0.03, 2.62, 0.07, m.metal);
    b.tube(s * 0.5, -0.03, 2.62, s * 0.58, -0.01, 2.72, 0.075, m.darkMetal);
  }
  b.box(1.8, 0.15, 0.24, m.darkMetal, 0, 0.02, 2.5, { round: 0.045 });
  // Front end.
  b.box(1.94, 0.17, 0.26, m.darkMetal, 0, 0.03, -2.5, { round: 0.05 });
  b.box(1.7, 0.055, 0.72, m.metal, 0, -0.08, -2.34, { rx: -0.2 });
  b.box(1.1, 0.24, 0.07, m.trim, 0, 0.36, -2.46);
  for (const gy of [0.29, 0.36, 0.43]) b.box(0.94, 0.026, 0.035, m.darkMetal, 0, gy, -2.5);
  for (const s of [-1, 1]) {
    b.box(0.34, 0.105, 0.06, m.light, s * 0.58, 0.46, -2.455, { round: 0.025 });
    b.box(0.18, 0.08, 0.06, m.light, s * 0.84, 0.45, -2.44, { round: 0.025 });
    b.box(0.07, 0.13, 0.055, m.accent, s * 0.9, 0.3, -2.45, { round: 0.02 });
    // Mirror stalks.
    b.tube(s * 0.84, 0.76, -0.8, s * 1.0, 0.86, -0.82, 0.025, m.trim);
    b.box(0.16, 0.1, 0.07, m.trim, s * 1.05, 0.88, -0.82, { round: 0.03 });
    // Rear bed side rails.
    b.box(0.07, 0.1, 1.9, m.paint, s * 0.93, 0.68, 1.66, { round: 0.025 });
    // Extra front bumper LED pods.
    b.box(0.22, 0.07, 0.06, m.light, s * 0.45, 0.14, -2.57, { round: 0.02 });
  }
  // Fender flares.
  addFenderArcs(b, spec, m, { rad: 0.11, tube: 0.08, xFactor: 0.352, scaleZ: 1.07, mat: m.trim });
  // Antennas with small pennants.
  for (const [ax, bx, flagCol] of [[-0.68, -0.76, m.accent], [0.68, 0.76, m.accent]]) {
    b.tube(ax, 0.66, 2.0, bx, 2.05, 1.86, 0.013, m.trim, 5);
  }
  // Bonnet pins, fuel fillers, fender vents, harnesses, roll-bar padding, tailgate.
  for (const s of [-1, 1]) {
    b.cyl(0.03, 0.036, 0.05, 8, m.metal, s * 0.74, 0.61, -2.02);
    b.cyl(0.03, 0.036, 0.05, 8, m.metal, s * 0.74, 0.635, -0.86);
    b.cyl(0.08, 0.08, 0.03, 12, m.darkMetal, s * 0.94, 0.62, 1.0, { rz: Math.PI / 2 });
    b.cyl(0.06, 0.06, 0.04, 12, m.accent, s * 0.945, 0.62, 1.0, { rz: Math.PI / 2 });
    for (const vz of [-1.7, -1.56, -1.42]) b.box(0.02, 0.2, 0.08, m.darkMetal, s * 1.122, 0.36, vz, { round: 0.01 });
    for (const vz of [1.52, 1.66, 1.8]) b.box(0.02, 0.22, 0.08, m.darkMetal, s * 1.122, 0.42, vz, { round: 0.01 });
    b.box(0.05, 0.46, 0.018, m.accent, s * 0.24 - 0.07, 0.86, 0.52, { rx: 0.29 });
    b.box(0.05, 0.46, 0.018, m.accent, s * 0.24 + 0.07, 0.86, 0.52, { rx: 0.29 });
    // Roll-bar padding on the A-pillars.
    b.tube(s * 0.8, 0.67, -0.87, s * 0.775, 1.32, -0.5, 0.075, m.trim);
    // Rock lights under the sills.
    b.box(0.05, 0.035, 0.14, m.light, s * 0.93, -0.04, -0.35);
    b.box(0.05, 0.035, 0.14, m.light, s * 0.93, -0.04, 0.25);
  }
  b.box(0.44, 0.18, 0.025, m.darkMetal, 0, 0.26, 2.49);
  b.box(0.34, 0.045, 0.05, m.darkMetal, 0, 0.585, 2.47, { round: 0.015 });
  // Rear LED strip under the wing.
  b.box(1.24, 0.05, 0.06, m.tail, 0, 1.03, 2.4, { round: 0.02 });
  // Grille badge + front tow hooks.
  b.box(0.34, 0.07, 0.03, m.accent, 0, 0.36, -2.5, { round: 0.015 });
  for (const s of [-1, 1]) b.box(0.1, 0.08, 0.1, m.red, s * 0.56, -0.02, -2.6, { round: 0.02 });
  // Underbody: sump guard rails, gearbox, transfer case, fuel cell.
  b.box(0.36, 0.2, 0.66, m.darkMetal, 0, -0.15, -0.5, { round: 0.03 });
  b.box(0.3, 0.18, 0.34, m.metal, 0, -0.13, 0.05, { round: 0.03 });
  b.box(0.84, 0.18, 0.6, m.darkMetal, 0, -0.14, 1.05, { round: 0.03 });
  // Decals.
  addSideDecals(body, spec, '01', 'Apex Predator', 0.958, 0.37, 0.0, 0.56, { color: '#f6f1e6', accent: '#f6f1e6' });
  addDecal(body, { number: '01', label: '', x: 0, y: 1.386, z: 0.36, w: 0.5, h: 0.5, rx: -Math.PI / 2, color: '#f6f1e6', accent: '#f6f1e6' });
  addPlate(body, spec.visual.plate, { x: 0, y: 0.26, z: 2.496 });
  return { exhausts: [[-0.58, 0.0, 2.78], [0.58, 0.0, 2.78]], spareWheels: [
    { x: -0.33, y: 0.79, z: 1.46, rz: Math.PI / 2, scale: 0.78 },
    { x: 0.33, y: 0.79, z: 1.46, rz: Math.PI / 2, scale: 0.78 },
  ] };
}

// ── Dynamic suspension, axles & driveline ────────────────────────────────────
// Solid axles (tube + differential + pinion), independent half-shafts, links,
// leaf springs, coilovers and drive shafts. Every rod is re-posed each frame
// from the simulated wheel positions, so the mechanicals articulate with the
// suspension in real time.
const UNIT_Y = new THREE.Vector3(0, 1, 0);
const _sa = new THREE.Vector3(), _sb = new THREE.Vector3(), _sd = new THREE.Vector3(), _sq = new THREE.Quaternion();

function placeRod(mesh, a, b) {
  _sd.subVectors(b, a);
  const len = Math.max(1e-4, _sd.length());
  _sq.setFromUnitVectors(UNIT_Y, _sd.multiplyScalar(1 / len));
  mesh.position.set((a.x + b.x) * 0.5, (a.y + b.y) * 0.5, (a.z + b.z) * 0.5);
  mesh.quaternion.copy(_sq);
  mesh.scale.set(mesh.userData.r, len, mesh.userData.r);
}

function unitSpringGeo(turns = 6) {
  const pts = [];
  const N = turns * 12;
  for (let i = 0; i <= N; i++) {
    const t = i / N, a = t * turns * TAU;
    pts.push(new THREE.Vector3(Math.cos(a), t - 0.5, Math.sin(a)));
  }
  const curve = new THREE.CatmullRomCurve3(pts, false, 'catmullrom', 0.3);
  return new THREE.TubeGeometry(curve, N, 0.22, 5, false);
}

function buildSuspension(spec, mats, root) {
  const kind = spec.visual.kind;
  const mountY = spec.mountY ?? 0;
  const rig = new THREE.Group();
  rig.name = 'suspension';
  root.add(rig);
  const S = { model: null };
  const rods = [];
  const axles = [];
  const A = (x, yb, z) => new THREE.Vector3(x, mountY + yb, z);
  const hub = (out, k, side, ox = 0, oy = 0, oz = 0) => {
    const w = S.model.wheels[k * 2 + (side < 0 ? 0 : 1)].pivot.position;
    return out.set(w.x + side * ox, w.y + oy, w.z + oz);
  };
  const axleY = (k) => {
    const L = S.model.wheels[k * 2].pivot.position, Rr = S.model.wheels[k * 2 + 1].pivot.position;
    return (L.y + Rr.y) * 0.5;
  };
  const axlePt = (out, k, x, oy, oz) => out.set(x, axleY(k) + oy, spec.axles[k].z + oz);
  const Wt = (k, side, ox, oy, oz) => (out) => hub(out, k, side, ox, oy, oz);
  const AX = (k, x, oy, oz) => (out) => axlePt(out, k, x, oy, oz);

  const addRod = (geo, mat, r, a, target, cast = true) => {
    const mesh = new THREE.Mesh(geo, mat);
    mesh.userData.r = r;
    mesh.castShadow = cast;
    mesh.frustumCulled = true;
    rig.add(mesh);
    rods.push({ mesh, a, target });
    return mesh;
  };
  const tubeRod = (mat, r, a, target, cast = true) => addRod(new THREE.CylinderGeometry(1, 1, 1, 7, 1), mat, r, a, target, cast);
  const leafRod = (mat, r, a, target) => addRod(new THREE.BoxGeometry(1, 1, 0.42), mat, r, a, target, true);
  const springRod = (mat, r, a, target, turns = 6) => addRod(unitSpringGeo(turns), mat, r, a, target, false);

  // Telescoping shock: thick dark sleeve over the top half, bright shaft below.
  const addShock = (top, target, r = 0.05, springR = 0, springMat = null, turns = 6, shaftMat = null) => {
    const sleeveMid = (out) => { target(out); out.sub(top).multiplyScalar(0.56).add(top); return out; };
    tubeRod(mats.darkMetal, r, top, sleeveMid);
    tubeRod(shaftMat || mats.metal, r * 0.52, top, target);
    if (springR > 0) springRod(springMat || mats.accent, springR, top, target, turns);
  };
  const coilover = (top, target, coilR = 0.105, turns = 6, shockR = 0.044) => addShock(top, target, shockR, coilR, mats.accent, turns, mats.metal);

  const addStaticDiff = (pos, scale = 0.8) => {
    const b = new Builder();
    const pr = 0.19 * scale;
    const bulb = new THREE.SphereGeometry(pr, 12, 9);
    bulb.scale(1.25, 0.95, 1.0);
    b.geo(bulb, mats.darkMetal);
    b.cyl(pr * 0.82, pr * 0.82, 0.05, 14, mats.darkMetal, 0, 0, pr * 0.84, { rx: Math.PI / 2 });
    for (const s of [-1, 1]) b.tube(s * pr * 0.6, 0, 0, s * pr * 1.55, 0, 0.03, 0.07 * scale, mats.darkMetal, 8);
    b.tube(0, 0, -pr * 0.5, 0, 0.06, -pr * 1.5, pr * 0.32, mats.darkMetal, 8);
    b.cyl(pr * 0.28, pr * 0.28, 0.05, 10, mats.metal, 0, 0.065, -pr * 1.55, { rx: Math.PI / 2 });
    const g = new THREE.Group();
    g.position.copy(pos);
    b.build(g);
    rig.add(g);
  };

  // Solid axle: tube beam, hub flanges, link brackets, differential pumpkin with bolted cover,
  // pinion snout + a spinning cross on the pinion yoke.
  const makeSolidAxle = (k, { offX = -0.06, scale = 1, bracketInset = 0.2 } = {}) => {
    const ax = spec.axles[k];
    const innerX = spec.track * 0.5 - ax.width * 0.55;
    const g = new THREE.Group();
    rig.add(g);
    const b = new Builder();
    b.cyl(0.068 * scale, 0.068 * scale, innerX * 2 + 0.1, 12, mats.darkMetal, 0, 0, 0, { rz: Math.PI / 2 });
    for (const s of [-1, 1]) {
      b.cyl(0.135 * scale, 0.135 * scale, 0.1, 12, mats.darkMetal, s * (innerX - 0.01), 0, 0, { rz: Math.PI / 2 });
      b.cyl(0.1 * scale, 0.1 * scale, 0.07, 10, mats.metal, s * (innerX + 0.07), 0, 0, { rz: Math.PI / 2 });
      b.box(0.1, 0.11, 0.17, mats.darkMetal, s * (innerX - bracketInset), 0.055 * scale, 0, { round: 0.02 });
    }
    const pr = 0.2 * scale;
    const bulb = new THREE.SphereGeometry(pr, 14, 10);
    bulb.scale(0.95, 1.06, 1.02);
    bulb.translate(offX, 0.0, 0.03);
    b.geo(bulb, mats.darkMetal);
    b.cyl(pr * 0.84, pr * 0.84, 0.055, 16, mats.darkMetal, offX, 0, 0.03 + pr * 0.86, { rx: Math.PI / 2 });
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * TAU;
      b.cyl(0.018 * scale, 0.018 * scale, 0.04, 5, mats.metal, offX + Math.cos(a) * pr * 0.7, Math.sin(a) * pr * 0.7, 0.03 + pr * 1.02, { rx: Math.PI / 2 });
    }
    b.tube(offX, 0.02, -pr * 0.6, offX, 0.1, -pr * 1.42, pr * 0.34, mats.darkMetal, 8);
    b.cyl(pr * 0.3, pr * 0.3, 0.055, 10, mats.metal, offX, 0.1, -pr * 1.47, { rx: Math.PI / 2 });
    b.build(g);
    const pg = new THREE.Group();
    pg.position.set(offX, 0.1, -pr * 1.5);
    const pb = new Builder();
    pb.cyl(pr * 0.2, pr * 0.2, 0.05, 8, mats.metal, 0, 0, -0.02, { rx: Math.PI / 2 });
    pb.box(pr * 0.72, 0.032, 0.035, mats.darkMetal, 0, 0, 0.01);
    pb.box(0.032, pr * 0.72, 0.035, mats.darkMetal, 0, 0, 0.01);
    pb.build(pg);
    g.add(pg);
    return { group: g, pinion: pg, axleZ: ax.z, pr };
  };

  // Solid axle on leaf springs (front + rear halves per side) with a telescoping shock each side.
  const leafAxle = (k, { offX = -0.06, scale = 1, shockTopY = 0.05, shockX = 0.66, leafY = -0.115, leafHalf = 0.56, leafX = 0.54, leaf2 = false } = {}) => {
    const ax = spec.axles[k], z = ax.z, tr = spec.track;
    const solid = makeSolidAxle(k, { offX, scale, bracketInset: 0.24 });
    const perchX = tr * 0.5 - ax.width * 0.55 - 0.24;
    for (const side of [-1, 1]) {
      leafRod(mats.darkMetal, 0.075, A(side * leafX, leafY, z - leafHalf), AX(k, side * perchX, 0.075, 0));
      leafRod(mats.darkMetal, 0.075, A(side * leafX, leafY + 0.085, z + leafHalf), AX(k, side * perchX, 0.075, 0));
      if (leaf2) {
        leafRod(mats.darkMetal, 0.058, A(side * leafX, leafY - 0.04, z - leafHalf * 0.6), AX(k, side * perchX, 0.035, 0));
        leafRod(mats.darkMetal, 0.058, A(side * leafX, leafY - 0.04, z + leafHalf * 0.6), AX(k, side * perchX, 0.035, 0));
      }
      addShock(A(side * shockX, shockTopY, z + 0.06), AX(k, side * (perchX + 0.07), 0.08, 0.05), 0.048, 0, null, 0, mats.metal);
    }
    return solid;
  };

  if (kind === 'pickup') {
    // Front: independent suspension — wishbones, coilovers, half-shafts, tie rods.
    for (const side of [-1, 1]) {
      tubeRod(mats.darkMetal, 0.044, A(side * 0.42, -0.1, -1.16), Wt(0, side, -0.12, -0.17, 0));
      tubeRod(mats.darkMetal, 0.044, A(side * 0.44, -0.02, -1.74), Wt(0, side, -0.12, -0.17, 0));
      tubeRod(mats.darkMetal, 0.032, A(side * 0.34, -0.02, -1.32), Wt(0, side, -0.1, 0.16, 0));
      tubeRod(mats.rubber, 0.042, A(side * 0.24, -0.1, -1.29), Wt(0, side, -0.1, 0.0, 0));
      tubeRod(mats.metal, 0.022, A(side * 0.36, -0.07, -1.2), Wt(0, side, -0.11, 0.02, 0.15));
      coilover(A(side * 0.36, 0.34, -1.44), Wt(0, side, -0.16, 0.02, 0), 0.1, 6, 0.04);
    }
    addStaticDiff(A(0, -0.1, -1.27), 0.76);
    // Rear: solid axle on leaf springs + shocks + drive shaft.
    const solid = leafAxle(1, { offX: -0.05, scale: 0.95, shockTopY: 0.12, shockX: 0.7, leafY: -0.115, leafHalf: 0.58, leafX: 0.56, leaf2: true });
    axles.push({ k: 1, solid, ratio: 0.52 });
    tubeRod(mats.darkMetal, 0.046, A(-0.04, -0.16, 0.4), AX(1, -0.05, 0.1, -0.35));
  } else if (kind === 'buggy') {
    // Front: long-travel double wishbones, coilovers, half-shafts, tie rods.
    for (const side of [-1, 1]) {
      tubeRod(mats.darkMetal, 0.044, A(side * 0.3, 0.02, -0.72), Wt(0, side, -0.14, -0.2, 0));
      tubeRod(mats.darkMetal, 0.044, A(side * 0.3, 0.02, -1.14), Wt(0, side, -0.14, -0.2, 0));
      tubeRod(mats.darkMetal, 0.036, A(side * 0.32, 0.34, -0.78), Wt(0, side, -0.12, 0.17, 0));
      tubeRod(mats.darkMetal, 0.036, A(side * 0.32, 0.34, -1.2), Wt(0, side, -0.12, 0.17, 0));
      tubeRod(mats.metal, 0.024, A(side * 0.36, 0.06, -0.92), Wt(0, side, -0.12, -0.02, 0.15));
      tubeRod(mats.rubber, 0.044, A(side * 0.22, 0.06, -1.34), Wt(0, side, -0.12, 0.02, 0));
      coilover(A(side * 0.36, 0.62, -0.8), Wt(0, side, -0.18, 0.06, 0), 0.105, 6, 0.042);
    }
    addStaticDiff(A(0, 0.04, -1.2), 0.74);
    // Rear: solid axle on trailing arms + upper links + coilovers + drive shaft.
    const solid = makeSolidAxle(1, { offX: 0.05, scale: 1.0, bracketInset: 0.1 });
    axles.push({ k: 1, solid, ratio: 0.56 });
    for (const side of [-1, 1]) {
      tubeRod(mats.darkMetal, 0.05, A(side * 0.32, 0.02, 0.72), AX(1, side * 0.6, -0.02, 0));
      tubeRod(mats.darkMetal, 0.036, A(side * 0.34, 0.34, 0.8), AX(1, side * 0.56, 0.2, 0));
      coilover(A(side * 0.4, 0.72, 0.76), AX(1, side * 0.6, 0.1, 0.02), 0.115, 7, 0.046);
    }
    tubeRod(mats.darkMetal, 0.046, A(0.03, 0.06, 0.3), AX(1, 0.05, 0.1, -0.36));
  } else if (kind === 'truck6') {
    // Three solid axles on heavy leaf packs + shocks, linked by through-drive shafts.
    const leafHalf = [0.64, 0.56, 0.64];
    for (let k = 0; k < 3; k++) {
      const solid = leafAxle(k, { offX: k === 1 ? 0.06 : -0.06, scale: 1.12, shockTopY: 0.06, shockX: 0.72, leafY: -0.11, leafHalf: leafHalf[k], leafX: 0.58, leaf2: true });
      axles.push({ k, solid, ratio: 0.5 });
    }
    tubeRod(mats.darkMetal, 0.05, A(-0.06, -0.14, -0.55), AX(0, -0.06, 0.1, -0.38));
    tubeRod(mats.darkMetal, 0.05, A(-0.06, -0.14, -0.3), AX(1, 0.06, 0.1, -0.38));
    tubeRod(mats.darkMetal, 0.046, AX(1, 0.06, 0.08, 0.3), AX(2, -0.06, 0.1, -0.38));
  } else if (kind === 'crawler') {
    // Twin solid axles on 4-links + coilovers, with centred diffs and drive shafts.
    for (let k = 0; k < 2; k++) {
      const z = spec.axles[k].z;
      const solid = makeSolidAxle(k, { offX: k === 0 ? -0.07 : 0.07, scale: 1.3, bracketInset: 0.08 });
      axles.push({ k, solid, ratio: 0.62 });
      const dir = k === 0 ? 1 : -1; // links run toward the centre of the wheelbase
      for (const side of [-1, 1]) {
        tubeRod(mats.darkMetal, 0.05, A(side * 0.3, 0.0, z + dir * 1.0), AX(k, side * 0.56, -0.09, 0));
        tubeRod(mats.darkMetal, 0.05, A(side * 0.3, 0.02, z + dir * 0.86), AX(k, side * 0.56, -0.09, 0));
        tubeRod(mats.darkMetal, 0.04, A(side * 0.24, 0.36, z + dir * 0.62), AX(k, side * 0.5, 0.2, 0));
        coilover(A(side * 0.42, k === 0 ? 0.86 : 0.9, k === 0 ? -0.52 : 0.54), AX(k, side * 0.6, 0.1, 0.02), 0.12, 7, 0.048);
      }
      tubeRod(mats.darkMetal, 0.05, A(0.0, 0.06, k === 0 ? -0.08 : 0.12), AX(k, k === 0 ? -0.07 : 0.07, 0.12, -0.44));
    }
  } else {
    // trophy truck — front double wishbones + coilovers, rear solid axle on trailing arms.
    for (const side of [-1, 1]) {
      tubeRod(mats.darkMetal, 0.046, A(side * 0.36, 0.0, -1.16), Wt(0, side, -0.15, -0.2, 0));
      tubeRod(mats.darkMetal, 0.046, A(side * 0.36, 0.0, -1.96), Wt(0, side, -0.15, -0.2, 0));
      tubeRod(mats.darkMetal, 0.038, A(side * 0.34, 0.36, -1.34), Wt(0, side, -0.13, 0.18, 0));
      tubeRod(mats.darkMetal, 0.038, A(side * 0.34, 0.36, -1.88), Wt(0, side, -0.13, 0.18, 0));
      tubeRod(mats.metal, 0.024, A(side * 0.4, 0.06, -1.38), Wt(0, side, -0.13, 0.0, 0.16));
      tubeRod(mats.rubber, 0.046, A(side * 0.22, 0.06, -1.42), Wt(0, side, -0.13, 0.02, 0));
      coilover(A(side * 0.42, 0.54, -1.56), Wt(0, side, -0.18, 0.08, 0), 0.11, 7, 0.046);
    }
    addStaticDiff(A(0, 0.04, -1.3), 0.82);
    const solid = makeSolidAxle(1, { offX: 0.06, scale: 1.12, bracketInset: 0.1 });
    axles.push({ k: 1, solid, ratio: 0.54 });
    for (const side of [-1, 1]) {
      tubeRod(mats.darkMetal, 0.056, A(side * 0.36, 0.0, 0.58), AX(1, side * 0.6, -0.02, 0));
      tubeRod(mats.darkMetal, 0.04, A(side * 0.34, 0.36, 0.9), AX(1, side * 0.56, 0.2, 0));
      coilover(A(side * 0.42, 0.64, 1.1), AX(1, side * 0.6, 0.1, 0.02), 0.115, 7, 0.048);
    }
    tubeRod(mats.darkMetal, 0.05, A(0.05, 0.02, 0.42), AX(1, 0.06, 0.12, -0.44));
  }

  const update = (model) => {
    S.model = model;
    for (const ax of axles) {
      if (!ax.solid) continue;
      const L = model.wheels[ax.k * 2].pivot.position, Rr = model.wheels[ax.k * 2 + 1].pivot.position;
      ax.solid.group.position.set((L.x + Rr.x) * 0.5, (L.y + Rr.y) * 0.5, ax.solid.axleZ);
      ax.solid.group.rotation.z = Math.atan2(Rr.y - L.y, Rr.x - L.x);
      const spin = (model.wheels[ax.k * 2].spin + model.wheels[ax.k * 2 + 1].spin) * 0.5;
      ax.solid.pinion.rotation.z = -spin * ax.ratio;
    }
    for (const rod of rods) {
      const a = typeof rod.a === 'function' ? rod.a(_sa) : rod.a;
      rod.target(_sb);
      placeRod(rod.mesh, a, _sb);
    }
  };

  return { update, group: rig };
}

// ── Assembly ─────────────────────────────────────────────────────────────────
const BUILDERS = { pickup: buildTrailScout, buggy: buildRaptor, truck6: buildBogTitan, crawler: buildKraken, trophy: buildApex };

export function buildVehicleModel(spec, livery = null) {
  const mats = makeMaterials(spec, livery);
  const root = new THREE.Group();
  root.name = 'vehicle-' + spec.id;
  const mountY = spec.mountY ?? 0;
  const body = new THREE.Group();
  body.name = 'body';
  body.position.y = mountY;
  root.add(body);

  const b = new Builder();
  const builder = BUILDERS[spec.visual.kind] || buildTrailScout;
  const extras = builder(b, mats, spec, root, body) || {};

  // Wheels: same order as the physics wheel array (axle pairs, left then right).
  const wheels = [];
  const assetCache = new Map();
  const getAssets = (radius, width) => {
    const key = radius.toFixed(3) + 'x' + width.toFixed(3);
    if (!assetCache.has(key)) assetCache.set(key, buildWheelAssets(radius, width, mats));
    return assetCache.get(key);
  };
  let wi = 0;
  for (const ax of spec.axles) {
    for (const side of [-1, 1]) {
      const pivot = new THREE.Group();
      const spin = new THREE.Group();
      pivot.add(spin);
      root.add(pivot);
      const assets = getAssets(ax.radius, ax.width);
      addWheelMeshes(spin, assets, mats);
      const restLen = 0.12 + (ax.travel ?? spec.susp.travel) * (1 - spec.susp.restFrac);
      pivot.position.set(side * spec.track * 0.5, mountY - restLen, ax.z);
      wheels.push({ pivot, spin, radius: ax.radius, width: ax.width, steer: !!ax.steer, side, index: wi++ });
    }
  }
  // Spare wheels mounted as props.
  const spareSpecs = extras.spareWheels || (extras.spareWheel ? [extras.spareWheel] : []);
  for (const sp of spareSpecs) {
    const ax = spec.axles[1] || spec.axles[0];
    const assets = getAssets(ax.radius, ax.width);
    const g = addWheelMeshes(new THREE.Group(), assets, mats);
    g.position.set(sp.x, sp.y, sp.z);
    g.rotation.set(sp.rx || 0, sp.ry || 0, sp.rz || 0);
    g.scale.setScalar(sp.scale || 1);
    body.add(g);
  }
  b.build(body);
  const suspension = buildSuspension(spec, mats, root);
  root.traverse((o) => { if (o.isMesh) { o.frustumCulled = true; } });
  const model = {
    spec, root, body, wheels, materials: mats,
    suspension,
    updateSuspension() { suspension.update(model); },
    exhausts: (extras.exhausts || []).map(([x, y, z]) => new THREE.Vector3(x, y + mountY, z)),
    brakeGlow: 0.55,
    setBraking(on) {
      const target = on ? 3.2 : 0.55;
      if (Math.abs(mats.tail.emissiveIntensity - target) > 0.01) mats.tail.emissiveIntensity += (target - mats.tail.emissiveIntensity) * 0.5;
    },
    dispose() {
      root.traverse((o) => {
        if (o.isMesh) {
          if (o.geometry && !assetCacheHasGeometry(assetCache, o.geometry)) o.geometry.dispose();
          if (o.material && o.material.map && o.material.map.isCanvasTexture) o.material.map.dispose();
        }
      });
      // Shared material set is owned by this model instance.
      const seen = new Set();
      for (const m of Object.values(mats)) { if (m && m.isMaterial && !seen.has(m)) { seen.add(m); m.dispose(); } }
      for (const a of assetCache.values()) { if (a.disposed) continue; a.disposed = true; a.tire.dispose(); a.rim.dispose(); a.accent.dispose(); a.dark.dispose(); a.caliper.dispose(); }
      root.removeFromParent();
    },
  };
  model.updateSuspension();
  return model;
}

function assetCacheHasGeometry(assetCache, geometry) {
  for (const a of assetCache.values()) {
    if (a.tire === geometry || a.rim === geometry || a.accent === geometry || a.dark === geometry || a.caliper === geometry) return true;
  }
  return false;
}

// Sync visual wheels + brake lamps to the rigid-body simulation state.
export function syncVehicleModel(model, physics, dt = 1 / 60) {
  // Root follows the rigid body's centre of mass + orientation.
  const rp = model.root.position, rq = model.root.quaternion, p = physics.pos, q = physics.quat;
  rp.set(p.x, p.y, p.z);
  rq.set(q.x, q.y, q.z, q.w);
  const wheels = model.wheels;
  for (let i = 0; i < wheels.length; i++) {
    const vw = wheels[i], pw = physics.wheels[i];
    if (!pw) continue;
    vw.pivot.position.set(pw.x, physics.mountY - pw.len, pw.z);
    vw.pivot.rotation.y = pw.steer ? -physics.steerAngle : 0;
    vw.spin.rotation.x = pw.spin;
  }
  model.updateSuspension();
  model.setBraking(physics.telemetry.brake > 0.05 || physics.telemetry.handbrake > 0.1);
}
