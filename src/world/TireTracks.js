import * as THREE from 'three';

// Ring-buffer ribbon mesh that lays dark tyre tracks on the terrain behind
// each wheel while driving. Follows terrain height closely via the physics
// contact points (no decal textures, zero overdraw beyond active quads).

const TRACK_VERT = /* glsl */`
attribute float aAlpha;
varying float vAlpha;
void main() {
  vAlpha = aAlpha;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;
const TRACK_FRAG = /* glsl */`
precision highp float;
uniform vec3 uColor;
uniform float uOpacity;
varying float vAlpha;
void main() {
  gl_FragColor = vec4(uColor, vAlpha * uOpacity);
}`;

export class TireTracks {
  constructor(scene, colorHex, maxQuads = 1400) {
    this.maxQuads = maxQuads;
    this.cursor = 0;
    this.positions = new Float32Array(maxQuads * 4 * 3);
    this.alphas = new Float32Array(maxQuads * 4);
    const indices = new Uint32Array(maxQuads * 6);
    for (let q = 0; q < maxQuads; q++) {
      const v = q * 4, i = q * 6;
      indices[i] = v; indices[i + 1] = v + 2; indices[i + 2] = v + 1;
      indices[i + 3] = v + 1; indices[i + 4] = v + 2; indices[i + 5] = v + 3;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.positions, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aAlpha', new THREE.BufferAttribute(this.alphas, 1).setUsage(THREE.DynamicDrawUsage));
    geo.setIndex(new THREE.BufferAttribute(indices, 1));
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 100000);
    this.uniforms = { uColor: { value: new THREE.Color(colorHex) }, uOpacity: { value: 0.58 } };
    this.material = new THREE.ShaderMaterial({
      uniforms: this.uniforms, vertexShader: TRACK_VERT, fragmentShader: TRACK_FRAG,
      transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3, fog: false,
    });
    this.mesh = new THREE.Mesh(geo, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
    this.mesh.name = 'tireTracks';
    scene.add(this.mesh);
    this.prev = [];
    this.lastPos = [];
  }

  reset() {
    for (const p of this.prev) p.active = false;
    this.alphas.fill(0);
    this.mesh.geometry.attributes.aAlpha.needsUpdate = true;
  }

  update(wheels, pos, quat, env) {
    // Side vector from the chassis quaternion: R * (1, 0, 0).
    const { x, y, z, w } = quat;
    const rx = 1 - 2 * (y * y + z * z), ry = 2 * (x * y + w * z), rz = 2 * (x * z - w * y);
    for (let i = 0; i < wheels.length; i++) {
      const wh = wheels[i];
      if (!this.prev[i]) { this.prev[i] = { active: false, lx: 0, ly: 0, lz: 0, rx: 0, ry: 0, rz: 0, dist: 0, mx: 0, mz: 0 }; }
      const st = this.prev[i];
      const should = wh.contact && (wh.fluidDepth || 0) < 0.06;
      if (!should) { st.active = false; continue; }
      const c = wh.contactPoint;
      // Ground tangent right vector (project body right onto terrain plane).
      const g = env.normalAt ? env.normalAt(c.x, c.z) : { nx: 0, ny: 1, nz: 0 };
      const rd = rx * g.nx + ry * g.ny + rz * g.nz;
      let tx = rx - g.nx * rd, ty = ry - g.ny * rd, tz = rz - g.nz * rd;
      const tl = Math.hypot(tx, ty, tz) || 1; tx /= tl; ty /= tl; tz /= tl;
      const half = wh.width * 0.42;
      const yy = 0.085;
      const lx = c.x - tx * half, ly = c.y + yy, lz = c.z - tz * half;
      const rxp = c.x + tx * half, ryp = c.y + yy, rzp = c.z + tz * half;
      if (!st.active) {
        st.active = true; st.lx = lx; st.ly = ly; st.lz = lz; st.rx = rxp; st.ry = ryp; st.rz = rzp;
        st.mx = c.x; st.mz = c.z; st.dist = 0;
        continue;
      }
      const moved = Math.hypot(c.x - st.mx, c.z - st.mz);
      if (moved < 0.3) continue;
      // Emit one quad (prev pair + current pair).
      const q = this.cursor;
      this.cursor = (this.cursor + 1) % this.maxQuads;
      const o = q * 12;
      const P = this.positions;
      P[o] = st.lx; P[o + 1] = st.ly; P[o + 2] = st.lz;
      P[o + 3] = st.rx; P[o + 4] = st.ry; P[o + 5] = st.rz;
      P[o + 6] = lx; P[o + 7] = ly; P[o + 8] = lz;
      P[o + 9] = rxp; P[o + 10] = ryp; P[o + 11] = rzp;
      const strength = 0.55 + 0.45 * Math.min(1, (wh.slip || 0) + Math.abs(wh.vLong || 0) / 25);
      const a = q * 4;
      this.alphas[a] = strength; this.alphas[a + 1] = strength; this.alphas[a + 2] = strength; this.alphas[a + 3] = strength;
      st.lx = lx; st.ly = ly; st.lz = lz; st.rx = rxp; st.ry = ryp; st.rz = rzp;
      st.mx = c.x; st.mz = c.z; st.dist += moved;
      this.mesh.geometry.attributes.position.needsUpdate = true;
      this.mesh.geometry.attributes.aAlpha.needsUpdate = true;
      this._dirty = true;
    }
  }

  dispose() {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.material.dispose();
  }
}
