import * as THREE from 'three';

// 3D course furniture: checkpoint/finish arches with banners, light beams,
// floating beacons, ground rings and collectible supply caches.

const BEAM_VERT = /* glsl */`
varying float vY;
void main() {
  vY = clamp(position.y / 38.0 + 0.5, 0.0, 1.0);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;
const BEAM_FRAG = /* glsl */`
precision highp float;
uniform vec3 uColor;
uniform float uOpacity;
varying float vY;
void main() {
  float a = pow(1.0 - vY, 1.9) * uOpacity;
  gl_FragColor = vec4(uColor * 1.35, a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

function beamMaterial(colorHex, opacity) {
  return new THREE.ShaderMaterial({
    uniforms: { uColor: { value: new THREE.Color(colorHex) }, uOpacity: { value: opacity } },
    vertexShader: BEAM_VERT, fragmentShader: BEAM_FRAG,
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, fog: false,
  });
}

function makeBannerTexture(text, accent, opts = {}) {
  const W = 1024, H = 112;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const ctx = c.getContext('2d');
  const grad = ctx.createLinearGradient(0, 0, 0, H);
  grad.addColorStop(0, '#1a2220'); grad.addColorStop(1, '#0c1110');
  ctx.fillStyle = grad; ctx.fillRect(0, 0, W, H);
  if (opts.finish) {
    for (let side = 0; side < 2; side++) {
      const x0 = side === 0 ? 0 : W - 190;
      for (let yy = 0; yy < 4; yy++) for (let xx = 0; xx < 7; xx++) {
        ctx.fillStyle = (xx + yy) % 2 === 0 ? '#f2eee3' : '#141817';
        ctx.fillRect(x0 + xx * 27.2, yy * 28, 27.2, 28);
      }
    }
  }
  ctx.strokeStyle = accent; ctx.lineWidth = 5;
  ctx.strokeRect(2.5, 2.5, W - 5, H - 5);
  ctx.fillStyle = accent;
  ctx.fillRect(0, 0, 14, H); ctx.fillRect(W - 14, 0, 14, H);
  ctx.font = '800 64px "Barlow Condensed", "Arial Narrow", Impact, sans-serif';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillStyle = '#f6f2e8';
  ctx.fillText(text, W / 2, H / 2 + 4);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

function makeNumberTexture(number, accent, finish) {
  const S = 160;
  const c = document.createElement('canvas'); c.width = c.height = S;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, S, S);
  ctx.beginPath(); ctx.arc(S / 2, S / 2, 66, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(10,15,14,0.92)'; ctx.fill();
  ctx.lineWidth = 9; ctx.strokeStyle = accent; ctx.stroke();
  ctx.fillStyle = '#f6f2e8'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  if (finish) {
    ctx.font = '800 34px "Barlow Condensed", Arial, sans-serif';
    ctx.fillText('FINISH', S / 2, S / 2 + 2);
  } else {
    ctx.font = '800 88px "Barlow Condensed", Arial, sans-serif';
    ctx.fillText(String(number).padStart(2, '0'), S / 2, S / 2 + 6);
  }
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
  return tex;
}

function makeGroundStripe(accent, finish) {
  const c = document.createElement('canvas'); c.width = 256; c.height = 48;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, 256, 48);
  if (finish) {
    for (let y = 0; y < 3; y++) for (let x = 0; x < 16; x++) {
      ctx.fillStyle = (x + y) % 2 === 0 ? '#f2eee3' : '#141817';
      ctx.fillRect(x * 16, y * 16, 16, 16);
    }
  } else {
    ctx.fillStyle = 'rgba(0,0,0,0.0)'; ctx.fillRect(0, 0, 256, 48);
    for (let x = 0; x < 8; x++) { ctx.fillStyle = accent; ctx.fillRect(x * 32 + 2, 6, 28, 36); }
  }
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

const COL = {
  next: '#ffb238', upcoming: '#63e0c0', done: '#5c9a82',
  cache: '#ffc64a',
};

export class RouteVisuals {
  constructor(scene, route, def) {
    this.scene = scene;
    this.route = route;
    this.group = new THREE.Group();
    this.group.name = 'routeVisuals';
    scene.add(this.group);
    this.gates = [];
    this.caches = [];
    this._buildGates();
    this._buildCaches();
    this.group.updateMatrixWorld(true);
  }

  _buildGates() {
    const poleMat = new THREE.MeshStandardMaterial({ color: '#20282a', metalness: 0.65, roughness: 0.42 });
    const ringGeo = new THREE.TorusGeometry(3.3, 0.075, 6, 48).rotateX(-Math.PI / 2);
    const beamGeo = new THREE.CylinderGeometry(0.22, 0.82, 38, 14, 1, true).scale(1, 1, 1).translate(0, 19, 0);
    const diamondGeo = new THREE.OctahedronGeometry(0.62, 0);
    const stripeGeo = new THREE.PlaneGeometry(6.6, 0.62).rotateX(-Math.PI / 2);

    this.route.gates.forEach((gate, idx) => {
      const finish = gate.kind === 'finish';
      const halfW = finish ? 4.4 : 3.6;
      const poleH = finish ? 4.9 : 3.8;
      const root = new THREE.Group();
      // Local +Z faces back along the route (towards approaching drivers).
      const dx = Math.sin(gate.yaw), dz = Math.cos(gate.yaw);
      root.position.set(gate.x, gate.h, gate.z);
      root.rotation.y = Math.atan2(-dx, -dz);
      this.group.add(root);

      // Poles + accent bands.
      const accentMat = new THREE.MeshStandardMaterial({ color: COL.upcoming, emissive: COL.upcoming, emissiveIntensity: 0.2, roughness: 0.4, metalness: 0.2 });
      for (const side of [-1, 1]) {
        const pole = new THREE.Mesh(new THREE.CylinderGeometry(finish ? 0.11 : 0.085, finish ? 0.13 : 0.1, poleH, 10), poleMat);
        pole.position.set(side * halfW, poleH / 2, 0); pole.castShadow = true; root.add(pole);
        for (const by of [0.55, poleH - 0.55]) {
          const band = new THREE.Mesh(new THREE.CylinderGeometry(side ? 0.115 : 0.1, side ? 0.115 : 0.1, 0.22, 10), accentMat);
          band.scale.setScalar(finish ? 1.15 : 1);
          band.position.set(side * halfW, by, 0); root.add(band);
        }
        const foot = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.42, 0.24, 10), poleMat);
        foot.position.set(side * halfW, 0.1, 0); foot.castShadow = true; root.add(foot);
        if (finish) {
          // Pennant flags on top.
          const flagGeo = new THREE.BufferGeometry();
          flagGeo.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 0, -0.55, 0, side * 1.35, -0.28, 0], 3));
          flagGeo.computeVertexNormals();
          const flag = new THREE.Mesh(flagGeo, new THREE.MeshStandardMaterial({ color: COL.next, side: THREE.DoubleSide, roughness: 0.8 }));
          flag.position.set(side * halfW, poleH + 0.5, 0); root.add(flag);
        }
      }
      // Top beam.
      const topBeam = new THREE.Mesh(new THREE.BoxGeometry(halfW * 2 + 0.28, 0.16, 0.16), poleMat);
      topBeam.position.set(0, poleH, 0); topBeam.castShadow = true; root.add(topBeam);

      // Banners: front + back so text reads correctly from either side.
      const label = finish ? 'START  /  FINISH' : `CHECKPOINT  ${String(gate.number).padStart(2, '0')}`;
      const bannerTex = makeBannerTexture(label, COL.upcoming, { finish });
      const bannerMat = new THREE.MeshBasicMaterial({ map: bannerTex, transparent: true, side: THREE.FrontSide, toneMapped: true, fog: false });
      const bw = halfW * 2 - 0.22, bh = finish ? 0.86 : 0.7;
      const banner = new THREE.Mesh(new THREE.PlaneGeometry(bw, bh), bannerMat);
      banner.position.set(0, poleH - 0.5, 0.035); root.add(banner);
      const bannerBack = new THREE.Mesh(banner.geometry, bannerMat);
      bannerBack.position.set(0, poleH - 0.5, -0.035); bannerBack.rotation.y = Math.PI; root.add(bannerBack);

      // Ground stripe.
      const stripeMat = new THREE.MeshBasicMaterial({ map: makeGroundStripe(COL.upcoming, finish), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4, fog: false, opacity: 0.9 });
      const stripe = new THREE.Mesh(stripeGeo, stripeMat);
      stripe.position.set(0, 0.09, 0); stripe.scale.x = finish ? 1.35 : 1; root.add(stripe);

      // Ground ring.
      const ring = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: COL.upcoming, transparent: true, opacity: 0.75, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, toneMapped: false }));
      ring.position.set(0, 0.14, 0); root.add(ring);

      // Light beam.
      const beam = new THREE.Mesh(beamGeo, beamMaterial(COL.upcoming, 0.22));
      beam.position.set(0, 0.1, 0); beam.renderOrder = 3; root.add(beam);

      // Floating diamond + number badge.
      const diamondMat = new THREE.MeshStandardMaterial({ color: COL.upcoming, emissive: COL.upcoming, emissiveIntensity: 1.4, metalness: 0.3, roughness: 0.25 });
      const diamond = new THREE.Mesh(diamondGeo, diamondMat);
      diamond.position.set(0, poleH + 2.9, 0); root.add(diamond);

      const numTex = makeNumberTexture(gate.number, COL.upcoming, finish);
      const numMat = new THREE.SpriteMaterial({ map: numTex, transparent: true, depthWrite: false, fog: false });
      const badge = new THREE.Sprite(numMat);
      badge.scale.set(1.85, 1.85, 1); badge.position.set(0, poleH + 1.25, 0); root.add(badge);

      this.gates.push({
        root, beam, beamMat: beam.material, ring, ringMat: ring.material, diamond, diamondMat,
        badge, numMat, accentMat, bannerMat, stripeMat, accentTex: bannerTex, numTex, finish,
        halfW, poleH, done: false, fade: 1, idx,
      });
    });
  }

  _buildCaches() {
    const gold = COL.cache;
    const ringGeo = new THREE.TorusGeometry(1.35, 0.055, 6, 32).rotateX(-Math.PI / 2);
    const beamGeo = new THREE.CylinderGeometry(0.14, 0.58, 32, 12, 1, true).translate(0, 16, 0);
    const crateMat = new THREE.MeshStandardMaterial({ color: '#c88a24', metalness: 0.55, roughness: 0.34, emissive: '#ff9a1f', emissiveIntensity: 0.28 });
    const bandMat = new THREE.MeshStandardMaterial({ color: '#24211b', metalness: 0.75, roughness: 0.35 });
    const coreMat = new THREE.MeshStandardMaterial({ color: '#ffe08a', emissive: '#ffc64a', emissiveIntensity: 2.4, roughness: 0.3 });
    for (const c of this.route.caches) {
      const root = new THREE.Group();
      root.position.set(c.x, c.h, c.z);
      this.group.add(root);
      const crate = new THREE.Group();
      crate.position.y = 0.95;
      const body = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.68, 0.74), crateMat);
      body.castShadow = true; crate.add(body);
      for (const bx of [-0.3, 0.3]) {
        const band = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.72, 0.78), bandMat);
        band.position.x = bx; crate.add(band);
      }
      const band2 = new THREE.Mesh(new THREE.BoxGeometry(1.04, 0.1, 0.78), bandMat);
      crate.add(band2);
      const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.18, 0), coreMat);
      core.position.y = 0.62; crate.add(core);
      root.add(crate);
      const ringMat = new THREE.MeshBasicMaterial({ color: gold, transparent: true, opacity: 0.8, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, toneMapped: false });
      const ring = new THREE.Mesh(ringGeo, ringMat); ring.position.y = 0.12; root.add(ring);
      const beam = new THREE.Mesh(beamGeo, beamMaterial(gold, 0.3)); beam.renderOrder = 3; root.add(beam);
      this.caches.push({ root, crate, core, ring, ringMat, beam, beamMat: beam.material, x: c.x, z: c.z, h: c.h, collected: false, pop: 0 });
    }
  }

  // state: { nextGate, gatesDone, cachesDone }
  update(dt, time, state) {
    const pulse = 0.5 + 0.5 * Math.sin(time * 3.4);
    for (let i = 0; i < this.gates.length; i++) {
      const g = this.gates[i];
      const done = !!state.gatesDone[i];
      const isNext = state.mode === 'expedition' && state.nextGate === i;
      const color = done ? COL.done : isNext ? COL.next : COL.upcoming;
      g.done = done;
      const targetFade = done ? 0.0 : isNext ? 1.0 : 0.55;
      g.fade += (targetFade - g.fade) * (1 - Math.exp(-4 * dt));
      g.beamMat.uniforms.uOpacity.value = g.fade * (isNext ? 0.24 + 0.08 * pulse : 0.07);
      g.beamMat.uniforms.uColor.value.set(color);
      g.ringMat.color.set(color);
      g.ringMat.opacity = g.fade * (isNext ? 0.6 + 0.35 * pulse : 0.35);
      g.ring.scale.setScalar(isNext ? 1 + 0.04 * pulse : 1);
      g.diamondMat.color.set(color); g.diamondMat.emissive.set(color);
      g.diamondMat.emissiveIntensity = isNext ? 1.4 + 1.1 * pulse : 0.7;
      g.accentMat.color.set(color); g.accentMat.emissive.set(color); g.accentMat.emissiveIntensity = isNext ? 0.7 + 0.6 * pulse : 0.15;
      g.diamond.rotation.y = time * (isNext ? 1.6 : 0.6) + i;
      g.diamond.position.y = g.poleH + 2.9 + Math.sin(time * 1.7 + i) * 0.18;
      g.badge.position.y = g.poleH + 1.25 + Math.sin(time * 1.7 + i + 0.7) * 0.08;
      g.badge.material.opacity = done ? 0.35 : 1;
      g.bannerMat.opacity = done ? 0.35 : 1;
      g.root.visible = !(done && g.fade < 0.02);
      // Gentle highlight: next gate pulses its number badge.
      if (isNext) g.badge.scale.setScalar(1.85 + 0.1 * pulse);
    }
    for (let i = 0; i < this.caches.length; i++) {
      const c = this.caches[i];
      const collected = !!state.cachesDone[i];
      if (collected && !c._wasCollected) { c._wasCollected = true; }
      if (!collected) c._wasCollected = false;
      c.root.visible = !collected;
      if (collected) continue;
      c.crate.rotation.y = time * 0.8 + i * 2.1;
      c.crate.position.y = 0.95 + Math.sin(time * 2.0 + i) * 0.14;
      c.core.rotation.y = -time * 2.2;
      c.ring.rotation.y = time * 0.35;
      const s = 1 + 0.06 * Math.sin(time * 3.1 + i);
      c.ring.scale.set(s, s, s);
      c.beamMat.uniforms.uOpacity.value = 0.18 + 0.08 * pulse;
    }
  }

  targetPosition(gateIdx, out = new THREE.Vector3()) {
    const g = this.gates[Math.min(gateIdx, this.gates.length - 1)];
    return out.set(g.root.position.x, g.root.position.y + g.poleH + 1.4, g.root.position.z);
  }

  dispose() {
    this.group.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
      if (o.material) {
        if (o.material.map && o.material.map.isCanvasTexture) o.material.map.dispose();
        o.material.dispose();
      }
    });
    this.group.removeFromParent();
  }
}
