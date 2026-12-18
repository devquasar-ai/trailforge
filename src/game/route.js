import { TAU, mulberry32, clamp01, lerp, catmullRom, randRange } from '../core/util.js';
import { PLAY_RADIUS, seedFor } from './terrains.js';

export function yawFromDir(dx, dz) {
  return Math.atan2(-dx, -dz);
}

// Generate a closed, drivable expedition route around the terrain centre.
// Pure function of (def, field, variant) so physics tests and the browser agree.
//
// Strategy: place 8 control points in strictly increasing polar angle order,
// validating every connecting chord, then build a Catmull-Rom polyline and
// score it. Several deterministic attempts are tried and the cleanest wins.
export function generateRoute(def, field, variant = 0) {
  const cfg = def.route;
  const fluid = field.fluid;
  const hazard = !!(fluid && (fluid.type === 'lava' || fluid.type === 'water'));
  // Dry ground requirement for checkpoints / start / caches. Non-hazard fluids
  // (bog, mud) may be forded along the trail itself, down to `wade` below the
  // surface — that is how the mud-pit routes cross their pools.
  const pointMinH = fluid ? fluid.level + (hazard ? cfg.minClear : Math.min(cfg.minClear, 0.35)) : 5.0;
  const wade = fluid && !hazard ? (cfg.wade ?? 0) : 0;
  const minH = wade > 0 ? fluid.level - wade : pointMinH;
  const s = {};
  const hardSlope = cfg.hardSlope ?? (def.id === 'dune' || def.id === 'canyon' ? 0.82 : 0.72);
  const softSlope = cfg.softSlope ?? hardSlope * 0.84;
  const cpMaxSlope = cfg.cpMaxSlope ?? hardSlope * 0.92;
  const wades = !!(fluid && !hazard && wade > 0);
  const wantsSteep = cfg.preferSteep > 0;
  const N = 8; // start + 7 checkpoints
  const step = TAU / N;
  const SUB = 24;

  function validPoint(x, z, maxSlope, hazardMargin = cfg.minClear, minHeight = pointMinH) {
    const r = Math.hypot(x, z);
    if (r > PLAY_RADIUS - 4 || r < 36) return false;
    field.sample(x, z, 0.8, s);
    if (s.h < minHeight) return false;
    if (hazard && s.h < fluid.level + hazardMargin) return false;
    if (s.slope > maxSlope) return false;
    return true;
  }

  function segmentStats(a, b, count = 12) {
    let maxSlope = 0, bad = 0;
    for (let i = 1; i < count; i++) {
      const t = i / count;
      const x = lerp(a.x, b.x, t), z = lerp(a.z, b.z, t);
      field.sample(x, z, 0.8, s);
      const r = Math.hypot(x, z);
      maxSlope = Math.max(maxSlope, s.slope);
      if (s.h < minH || r > PLAY_RADIUS - 4 || r < 36 || s.slope > hardSlope) bad++;
      if (hazard && s.h < fluid.level + cfg.minClear) bad += 3;
    }
    return { maxSlope, bad };
  }

  function attempt(seed, widen) {
    const rng = mulberry32(seed >>> 0);

    // ── Start / finish point near the configured angle ───────────────────
    let bestStart = null;
    for (let i = 0; i < 48; i++) {
      const spread = (i === 0 ? 0 : 0.4) * widen;
      const a = cfg.startAngle + (i % 2 ? 1 : -1) * Math.ceil(i / 2) * 0.028 * spread + randRange(rng, -0.03, 0.03);
      const rad = cfg.baseRadius + randRange(rng, -7, 7);
      const x = Math.cos(a) * rad, z = Math.sin(a) * rad;
      field.sample(x, z, 0.8, s);
      const ok = validPoint(x, z, 0.3, cfg.minClear + 0.25);
      const score = s.slope + (ok ? 0 : 2) + (s.h < minH + 0.5 ? 1 : 0) + Math.abs(a - cfg.startAngle) * 0.25;
      if (!bestStart || score < bestStart.score) bestStart = { ang: a, x, z, score, ok };
      if (ok && i === 0) break;
    }
    const startAngle = bestStart.ang;
    const controls = [{ x: bestStart.x, z: bestStart.z }];
    const shapePhase = randRange(rng, 0, TAU);

    // ── Control points 1..7 in increasing angle order ─────────────────────
    for (let k = 1; k < N; k++) {
      let chosen = null;
      // Pass 1: fast strict search. Pass 2: pick the lowest-penalty candidate.
      for (let pass = 0; pass < 2 && !chosen; pass++) {
        const tries = pass === 0 ? 60 : 140;
        let bestCand = null;
        for (let t = 0; t < tries; t++) {
          const jitterA = pass === 0 ? (t === 0 ? 0 : randRange(rng, -0.08, 0.08) * widen) : randRange(rng, -0.22, 0.22) * widen;
          const ang = startAngle + k * step + jitterA;
          const shape = 0.55 * Math.sin(3 * ang + shapePhase) + 0.45 * Math.sin(2 * ang - shapePhase * 0.7);
          const rad = cfg.baseRadius + cfg.wobble * shape + randRange(rng, -5, 5) * widen;
          const x = Math.cos(ang) * rad, z = Math.sin(ang) * rad;
          // Checkpoints may stand in ankle-deep mud on wading terrain; start and caches stay dry.
          if (!validPoint(x, z, cpMaxSlope, cfg.minClear, wades ? fluid.level - 0.3 : pointMinH)) continue;
          const st = segmentStats(controls[k - 1], { x, z });
          let extraBad = 0;
          if (k === N - 1) extraBad += segmentStats({ x, z }, controls[0], 14).bad;
          if (k < N - 1 && Math.hypot(x - controls[0].x, z - controls[0].z) < 34) extraBad += 2;
          const score = st.bad * 10 + extraBad * 10 + Math.max(0, st.maxSlope - softSlope) * 30 + Math.abs(jitterA) * 0.6;
          if (!bestCand || score < bestCand.score) bestCand = { x, z, score };
          if (pass === 0 && score === 0) { chosen = { x, z }; break; }
        }
        if (!chosen && bestCand && pass === 1) chosen = bestCand;
      }
      if (!chosen) return null;
      controls.push({ x: chosen.x, z: chosen.z });
    }

    // ── Closed Catmull-Rom spline through the 8 control points ────────────
    const samples = [];
    for (let k = 0; k < N; k++) {
      const p0 = controls[(k - 1 + N) % N], p1 = controls[k], p2 = controls[(k + 1) % N], p3 = controls[(k + 2) % N];
      for (let j = 0; j < SUB; j++) {
        const t = j / SUB;
        samples.push({ x: catmullRom(p0.x, p1.x, p2.x, p3.x, t), z: catmullRom(p0.z, p1.z, p2.z, p3.z, t), cp: k, dist: 0 });
      }
    }
    for (let i = 0; i < samples.length; i++) {
      const a = samples[(i - 1 + samples.length) % samples.length];
      const b = samples[i];
      b.dist = (i === 0 ? 0 : samples[i - 1].dist) + (i === 0 ? 0 : Math.hypot(b.x - a.x, b.z - a.z));
      b.h = field.heightAt(b.x, b.z);
    }
    const last = samples[samples.length - 1];
    const length = last.dist + Math.hypot(samples[0].x - last.x, samples[0].z - last.z);

    // Score the actual spline (not just the chords).
    let bad = 0, maxSlope = 0, minHeight = Infinity, penalty = 0;
    let steepCount = 0, wadeCount = 0;
    for (const p of samples) {
      const r = Math.hypot(p.x, p.z);
      field.sample(p.x, p.z, 0.8, s);
      p.slope = s.slope;
      maxSlope = Math.max(maxSlope, s.slope);
      minHeight = Math.min(minHeight, p.h);
      if (s.slope > hardSlope) { bad++; penalty += (s.slope - hardSlope) * 40; }
      if (r > PLAY_RADIUS - 3 || r < 30) { bad++; penalty += 20; }
      if (p.h < minH) { bad += 3; penalty += 30; }
      if (hazard && p.h < fluid.level + cfg.minClear) { bad += 3; penalty += 30; }
      if (wantsSteep && s.slope >= cfg.preferSteep) steepCount++;
      if (wades && p.h < fluid.level - Math.min(0.45, wade * 0.5)) wadeCount++;
    }
    return { controls, samples, length, bad, penalty, maxSlope, steepFrac: steepCount / samples.length, wadeFrac: wadeCount / samples.length };
  }

  let best = null;
  const baseSeed = (seedFor(def, variant) ^ 0x51ed270b) >>> 0;
  for (let i = 0; i < 14; i++) {
    const seed = (baseSeed + Math.imul(i, 0x9e3779b1)) >>> 0;
    const res = attempt(seed, i < 6 ? 1 : 1.5);
    if (!res) continue;
    let score = res.bad * 100 + res.penalty + res.maxSlope * 4;
    if (wantsSteep) score -= res.steepFrac * (cfg.steepBonus ?? 55);
    if (wades) score -= res.wadeFrac * (cfg.wadeBonus ?? 45);
    if (!best || score < best.score) {
      best = { ...res, score };
      if (res.bad === 0 && res.maxSlope < softSlope && !wantsSteep && !wades) break;
    }
  }
  if (!best) throw new Error(`Route generation failed for terrain ${def.id}`);
  const { controls, samples, length } = best;

  // Every sample knows its nearest route control index k (k = 0 is start/finish).
  for (const p of samples) p.h = field.heightAt(p.x, p.z);

  // Coarse polyline for fast trail-distance queries during vertex colouring.
  const trail = [];
  for (let i = 0; i < samples.length; i += 2) trail.push(samples[i]);
  trail.push(samples[0]);

  // ── Gates: CP 1..7 followed by the finish line ────────────────────────────
  const gates = [];
  for (let k = 1; k < N; k++) {
    const p = samples[k * SUB];
    const nxt = samples[(k * SUB + 6) % samples.length];
    gates.push({ kind: 'checkpoint', number: k, x: p.x, z: p.z, h: p.h, cpIndex: k });
    gates[gates.length - 1].yaw = Math.atan2(nxt.x - p.x, nxt.z - p.z);
  }
  {
    const p = samples[0], nxt = samples[4];
    gates.push({ kind: 'finish', number: N, x: p.x, z: p.z, h: p.h, cpIndex: 0, yaw: Math.atan2(nxt.x - p.x, nxt.z - p.z) });
  }

  // Start pose: a short rollout ahead of the Start/Finish arch so the chase
  // camera never begins inside the banner and the hero shot has room to breathe.
  let START_OFFSET = 6; // route samples (~16 m along the trail)
  if (fluid && !hazard) {
    // Never spawn the rig in a pool: slide along the opening straight to dry ground.
    for (const off of [6, 4, 2, 0, 8, 10, 12, 14]) { if (samples[off].h >= fluid.level + 0.12) { START_OFFSET = off; break; } }
  }
  const p0 = samples[START_OFFSET], pa = samples[START_OFFSET + 6];
  const dirX = pa.x - p0.x, dirZ = pa.z - p0.z;
  const dl = Math.hypot(dirX, dirZ) || 1;
  const start = {
    x: p0.x, z: p0.z, h: p0.h, dx: dirX / dl, dz: dirZ / dl,
    yaw: yawFromDir(dirX / dl, dirZ / dl),
  };

  // ── Supply caches: small detours beside checkpoints 3, 5 and 7 ───────────
  const rngC = mulberry32((baseSeed ^ 0xa5a5a5a5) >>> 0);
  const caches = [];
  const cacheGateIdx = [2, 4, 6];
  // Supply caches always sit on solid, dry ground (never in a bog or pool).
  const cacheMinH = fluid ? fluid.level + (hazard ? cfg.minClear + 0.35 : Math.max(0.5, pointMinH - fluid.level)) : pointMinH;
  for (let ci = 0; ci < cacheGateIdx.length; ci++) {
    const gi = cacheGateIdx[ci];
    const g = gates[gi];
    const bi = (g.cpIndex * SUB - 4 + samples.length) % samples.length;
    const ai = (g.cpIndex * SUB + 4) % samples.length;
    let tx = samples[ai].x - samples[bi].x, tz = samples[ai].z - samples[bi].z;
    const tl = Math.hypot(tx, tz) || 1; tx /= tl; tz /= tl;
    const pref = ci % 2 === 0 ? 1 : -1;
    let placed = null, bestScore = Infinity;
    for (let t = 0; t < 70; t++) {
      const side = (t < 40 ? (t % 2 === 0 ? pref : -pref) : (t % 2 === 0 ? -pref : pref));
      const dist = 15 + (t % 7) * 1.8 + randRange(rngC, -1, 1);
      const along = randRange(rngC, -6, 6);
      const x = g.x - tz * side * dist + tx * along;
      const z = g.z + tx * side * dist + tz * along;
      if (!validPoint(x, z, 0.42, cfg.minClear + (hazard ? 0.35 : 0.1), cacheMinH)) continue;
      const d = Math.hypot(x - g.x, z - g.z);
      if (d < 9) continue;
      const score = s.slope * 5 + Math.abs(d - 17) * 0.2;
      if (score < bestScore) { bestScore = score; placed = { x, z }; }
      if (t > 20 && placed) break;
    }
    if (!placed) {
      // Fallback: spiral outward from the gate until a dry, gentle spot turns up.
      let bestD = Infinity;
      for (let ring = 9; ring <= 57 && !placed; ring += 3) {
        for (let a = 0; a < 24; a++) {
          const ang = (a / 24) * Math.PI * 2 + ci * 0.7;
          const x = g.x + Math.cos(ang) * ring, z = g.z + Math.sin(ang) * ring;
          if (!validPoint(x, z, 0.42, cfg.minClear + (hazard ? 0.35 : 0.1), cacheMinH)) continue;
          const d = Math.hypot(x - g.x, z - g.z);
          if (d < bestD) { bestD = d; placed = { x, z }; }
        }
      }
    }
    if (!placed) placed = { x: g.x, z: g.z };
    caches.push({ id: ci, gateIndex: gi, number: ci + 1, x: placed.x, z: placed.z, h: field.heightAt(placed.x, placed.z) });
  }

  const route = {
    controls, samples, trail, length, gates, caches, start,
    silverTime: Math.ceil(length / cfg.avgSilver + cfg.extraTime),
    goldTime: Math.ceil(length / cfg.avgGold + cfg.extraTime),
    checkpointCount: gates.length - 1,
    variant,
    direction: { x: start.dx, z: start.dz },
    generationScore: best.score,
    maxRouteSlope: best.maxSlope,
    steepFrac: best.steepFrac ?? 0,
    wadeFrac: best.wadeFrac ?? 0,
  };

  // Position + heading at a given arc distance (used for resets and test bot).
  route.poseAtDistance = function poseAtDistance(dist) {
    dist = ((dist % length) + length) % length;
    let lo = 0, hi = samples.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (samples[mid].dist <= dist) lo = mid; else hi = mid - 1;
    }
    const a = samples[lo], b = samples[(lo + 1) % samples.length];
    const segLen = (b.dist > a.dist ? b.dist - a.dist : length - a.dist) || 1;
    const t = clamp01((dist - a.dist) / segLen);
    const x = lerp(a.x, b.x, t), z = lerp(a.z, b.z, t);
    const dx = b.x - a.x, dz = b.z - a.z;
    const l = Math.hypot(dx, dz) || 1;
    return { x, z, dx: dx / l, dz: dz / l, dist };
  };

  return route;
}

export function distanceToPolyline(pts, x, z, maxDist = 16) {
  let best = maxDist * maxDist;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    const dx = p.x - x, dz = p.z - z;
    const d2 = dx * dx + dz * dz;
    if (d2 < best) best = d2;
  }
  return Math.sqrt(best);
}
