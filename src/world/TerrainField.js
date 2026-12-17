import { makeTerrainContext, WORLD_HALF, WORLD_SIZE } from '../game/terrains.js';
import { smoothstep, mix3 } from '../core/util.js';

// Analytic terrain sampler. Pure math — shared by physics, route generation,
// rendering (terrain mesh + water depth texture) and the Node tuning harness.
export class TerrainField {
  constructor(def, seed) {
    this.def = def;
    this.seed = seed >>> 0;
    this.half = WORLD_HALF;
    this.size = WORLD_SIZE;
    this.ctx = makeTerrainContext(this.seed);
    this.fluid = def.fluid || null;
    this._rgb = [0, 0, 0];
  }

  heightAt(x, z) {
    return this.def.height(x, z, this.ctx);
  }

  // Height + unit normal + gradient slope. eps controls normal smoothness.
  sample(x, z, eps = 0.8, out = {}) {
    const h = this.heightAt(x, z);
    const hx = (this.heightAt(x + eps, z) - this.heightAt(x - eps, z)) / (2 * eps);
    const hz = (this.heightAt(x, z + eps) - this.heightAt(x, z - eps)) / (2 * eps);
    const inv = 1 / Math.sqrt(hx * hx + 1 + hz * hz);
    out.h = h;
    out.nx = -hx * inv;
    out.ny = inv;
    out.nz = -hz * inv;
    out.slope = Math.sqrt(hx * hx + hz * hz);
    return out;
  }

  // Linear RGB vertex color with baked dirt trail blending.
  colorAt(x, z, h, slope, trailDist, out = this._rgb) {
    this.def.col(h, slope, x, z, this.ctx, out);
    if (trailDist !== undefined && trailDist < 6) {
      const n = this.ctx.n2.noise(x * 0.31, z * 0.31);
      const w = this.def.trailWidth || 2.1;
      const t = 1 - smoothstep(w * 0.55, w * 1.85 + 1.2, trailDist + n * 0.7);
      if (t > 0) {
        const k = t * 0.84;
        mix3(out, this.def.trailColor, k, out);
        // Two subtle wheel ruts centre-highlight the trail.
        const rut = Math.exp(-Math.pow((trailDist - w * 0.42) / 0.35, 2));
        const lift = 1 - 0.16 * rut * t;
        out[0] *= lift; out[1] *= lift; out[2] *= lift;
      }
    }
    return out;
  }

  // Height grid (row-major, z from -half to +half). Used for render mesh
  // and for the water depth texture.
  buildHeightGrid(res) {
    const n = res + 1;
    const grid = new Float32Array(n * n);
    const step = this.size / res;
    for (let iz = 0; iz < n; iz++) {
      const z = -this.half + iz * step;
      for (let ix = 0; ix < n; ix++) {
        grid[iz * n + ix] = this.heightAt(-this.half + ix * step, z);
      }
    }
    return { grid, res, n, step };
  }
}
