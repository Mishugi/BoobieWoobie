// Sculpts the loaded bust mesh so the breasts are genuinely round, full, and plump from every
// camera angle (front, three-quarter, side, top, and low), removes the old upper-chest strap
// indentation via volume-preserving Taubin smoothing, and cleans up back/side ribcage skin weights.
import * as THREE from "three";

const APEX_X = 0.081, APEX_Y = -0.017;
const RX_INNER = 0.070, RX_OUTER = 0.072;
const RY_UPPER = 0.076, RY_LOWER = 0.056;
const DOME_Z_PUSH = 0.021;
const TAUBIN_PASSES = 12;

function buildAdjacency(index, count) {
  const adj = Array.from({ length: count }, () => new Set());
  if (!index) return adj;
  for (let i = 0; i < index.count; i += 3) {
    const a = index.getX(i), b = index.getX(i + 1), c = index.getX(i + 2);
    adj[a].add(b); adj[a].add(c);
    adj[b].add(a); adj[b].add(c);
    adj[c].add(a); adj[c].add(b);
  }
  return adj;
}

function breastWeight(si, sw, i) {
  let w = 0;
  const idx = [si.getX(i), si.getY(i), si.getZ(i), si.getW(i)];
  const wt = [sw.getX(i), sw.getY(i), sw.getZ(i), sw.getW(i)];
  for (let k = 0; k < 4; k++) {
    if (idx[k] >= 1 && idx[k] <= 4) w += wt[k];
  }
  return w;
}

// Attenuates breast bone influence on the side/back ribcage (z < 0.068) back into the root bone
// so scaling or jiggling never warps the torso flank behind the breasts.
function cleanFlankWeights(si, sw, pos) {
  for (let i = 0; i < pos.count; i++) {
    const z = pos.getZ(i);
    if (z >= 0.068) continue;
    const keep = THREE.MathUtils.smoothstep(z, 0.030, 0.068);
    const idx = [si.getX(i), si.getY(i), si.getZ(i), si.getW(i)];
    const wt = [sw.getX(i), sw.getY(i), sw.getZ(i), sw.getW(i)];
    let moved = 0, rootSlot = -1;
    for (let k = 0; k < 4; k++) {
      if (idx[k] === 0) rootSlot = k;
      else if (idx[k] >= 1 && idx[k] <= 4 && wt[k] > 0) {
        const next = wt[k] * keep;
        moved += wt[k] - next;
        wt[k] = next;
      }
    }
    if (moved <= 1e-6) continue;
    if (rootSlot >= 0) {
      wt[rootSlot] += moved;
    } else {
      // Replace the smallest weight slot with root (joint 0).
      let minSlot = 0;
      for (let k = 1; k < 4; k++) if (wt[k] < wt[minSlot]) minSlot = k;
      idx[minSlot] = 0;
      wt[minSlot] = moved;
    }
    const sum = wt[0] + wt[1] + wt[2] + wt[3];
    if (sum > 0) for (let k = 0; k < 4; k++) wt[k] /= sum;
    si.setXYZW(i, idx[0], idx[1], idx[2], idx[3]);
    sw.setXYZW(i, wt[0], wt[1], wt[2], wt[3]);
  }
  si.needsUpdate = true;
  sw.needsUpdate = true;
}

export function sculptBreasts(model) {
  const body = model.getObjectByName("body");
  if (!body?.isSkinnedMesh) return;

  const geo = body.geometry;
  const pos = geo.attributes.position;
  const si = geo.attributes.skinIndex;
  const sw = geo.attributes.skinWeight;
  if (!pos || !si || !sw) return;

  const n = pos.count;
  const smoothMask = new Float32Array(n);

  for (let i = 0; i < n; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const wb = breastWeight(si, sw, i);
    const s = x >= 0 ? 1 : -1;
    const ax = Math.abs(x);

    const dx = ax - APEX_X;
    const dy = y - APEX_Y;
    const rx = dx < 0 ? RX_INNER : RX_OUTER;
    const ry = dy > 0 ? RY_UPPER : RY_LOWER;
    const u = Math.hypot(dx / rx, dy / ry);

    // Smooth C2 dome kernel: 1 at the breast center, tapering to 0 with zero slope at u >= 1.
    const dome = u < 1 ? (1 - u * u) * (1 - u * u) : 0;
    const zMask = THREE.MathUtils.smoothstep(z, 0.072, 0.112);
    const cleavMask = THREE.MathUtils.smoothstep(ax, 0.005, 0.025);
    const wMask = THREE.MathUtils.smoothstep(wb, 0.10, 0.50);

    const uSmooth = Math.hypot(dx / 0.068, (y - 0.002) / 0.070);
    smoothMask[i] = (uSmooth < 1 ? (1 - uSmooth * uSmooth) : 0)
      * THREE.MathUtils.smoothstep(z, 0.078, 0.110) * cleavMask;

    // Gently tuck the boxy outer flank overhang so the side/top silhouette stays round.
    const outerTuck = THREE.MathUtils.smoothstep(ax, 0.128, 0.156)
      * THREE.MathUtils.smoothstep(z, 0.050, 0.105)
      * THREE.MathUtils.smoothstep(y, -0.065, -0.030)
      * (1 - THREE.MathUtils.smoothstep(y, 0.025, 0.060));

    if (dome * zMask * cleavMask * wMask <= 1e-5) {
      if (outerTuck > 1e-4) {
        pos.setXYZ(i, x - s * 0.0045 * outerTuck, y, z + 0.0020 * outerTuck);
      }
      continue;
    }

    // 1. Round spherical forward dome projection (replaces the flat front plateau).
    const zPush = DOME_Z_PUSH * Math.pow(dome, 0.72) * zMask * cleavMask * wMask;

    // 2. Smooth upper-pole fullness (rounds the flat upper slope & fills the old strap groove).
    const upperPole = Math.exp(-(((ax - 0.080) / 0.046) ** 2))
      * Math.exp(-(((y - 0.020) / 0.030) ** 2))
      * THREE.MathUtils.smoothstep(z, 0.085, 0.118) * cleavMask;

    // 3. Soft lower-pole plumpness curving cleanly into the inframammary crease.
    const lowerPole = Math.exp(-(((ax - 0.080) / 0.044) ** 2))
      * Math.exp(-(((y + 0.044) / 0.020) ** 2))
      * THREE.MathUtils.smoothstep(z, 0.095, 0.125) * cleavMask;

    // 4. Lush inner cleavage curve while keeping the sternum anchored.
    const innerPlump = Math.exp(-(((ax - 0.036) / 0.022) ** 2))
      * Math.exp(-(((y + 0.012) / 0.036) ** 2))
      * THREE.MathUtils.smoothstep(z, 0.095, 0.125) * cleavMask;

    pos.setXYZ(
      i,
      x - s * 0.0050 * outerTuck - s * 0.0018 * innerPlump,
      y + 0.0030 * upperPole - 0.0025 * lowerPole,
      z + zPush + 0.0075 * upperPole + 0.0055 * lowerPole + 0.0035 * innerPlump,
    );
  }

  // Volume-preserving Taubin smoothing across the breast dome to erase any strap crease or waviness.
  const adj = buildAdjacency(geo.index, n);
  const work = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    work[i * 3] = pos.getX(i);
    work[i * 3 + 1] = pos.getY(i);
    work[i * 3 + 2] = pos.getZ(i);
  }
  const tmp = new Float32Array(n * 3);
  for (let pass = 0; pass < TAUBIN_PASSES; pass++) {
    const lambda = pass % 2 === 0 ? 0.35 : -0.36;
    for (let i = 0; i < n; i++) {
      const m = smoothMask[i];
      const neighbors = adj[i];
      if (m <= 1e-4 || neighbors.size === 0) {
        tmp[i * 3] = work[i * 3];
        tmp[i * 3 + 1] = work[i * 3 + 1];
        tmp[i * 3 + 2] = work[i * 3 + 2];
        continue;
      }
      let ax = 0, ay = 0, az = 0;
      for (const j of neighbors) {
        ax += work[j * 3];
        ay += work[j * 3 + 1];
        az += work[j * 3 + 2];
      }
      const inv = 1 / neighbors.size;
      const w = lambda * m;
      tmp[i * 3] = work[i * 3] + (ax * inv - work[i * 3]) * w;
      tmp[i * 3 + 1] = work[i * 3 + 1] + (ay * inv - work[i * 3 + 1]) * w;
      tmp[i * 3 + 2] = work[i * 3 + 2] + (az * inv - work[i * 3 + 2]) * w;
    }
    work.set(tmp);
  }
  for (let i = 0; i < n; i++) {
    pos.setXYZ(i, work[i * 3], work[i * 3 + 1], work[i * 3 + 2]);
  }
  pos.needsUpdate = true;

  cleanFlankWeights(si, sw, pos);

  geo.computeVertexNormals();
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
}
