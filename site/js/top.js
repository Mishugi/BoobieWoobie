// Builds a compact, strapless mini bikini top directly conformed to the breast surface of body,
// removes the old strapped bikini meshes, and clears upper-chest strap AO shadows.
import * as THREE from "three";

const TRIM_EDGE = 0.02, TRIM_LOW = 0.04;
const OFFSET_BASE = 0.0014, OFFSET_RISE = 0.0009, BEVEL_WIDTH = 0.0055;
const OLD_BIKINI = ["cup_left", "cup_right", "bands", "ties"];

// Smooth signed distance (in metres, < 0 inside) for compact circular strapless bikini cups,
// no neck straps, no side bands, and no center chest strap.
const CUP_CX = 0.082, CUP_CY = -0.018, CUP_RADIUS = 0.036;
function topSdf(x, y) {
  return Math.hypot(Math.abs(x) - CUP_CX, y - CUP_CY) - CUP_RADIUS;
}

function readVertex(attr, i) {
  return {
    x: attr.position.getX(i), y: attr.position.getY(i), z: attr.position.getZ(i),
    nx: attr.normal.getX(i), ny: attr.normal.getY(i), nz: attr.normal.getZ(i),
    si: [attr.skinIndex.getX(i), attr.skinIndex.getY(i), attr.skinIndex.getZ(i), attr.skinIndex.getW(i)],
    sw: [attr.skinWeight.getX(i), attr.skinWeight.getY(i), attr.skinWeight.getZ(i), attr.skinWeight.getW(i)],
  };
}

function lerpVertex(a, b, t) {
  const s = 1 - t;
  const nx = a.nx * s + b.nx * t, ny = a.ny * s + b.ny * t, nz = a.nz * s + b.nz * t;
  const nl = Math.hypot(nx, ny, nz) || 1;
  // Blend bone weights across the cut edge and keep the top 4 joints normalized.
  const weights = new Map();
  for (let k = 0; k < 4; k++) {
    if (a.sw[k] > 0) weights.set(a.si[k], (weights.get(a.si[k]) ?? 0) + a.sw[k] * s);
    if (b.sw[k] > 0) weights.set(b.si[k], (weights.get(b.si[k]) ?? 0) + b.sw[k] * t);
  }
  const top = [...weights.entries()].sort((p, q) => q[1] - p[1]).slice(0, 4);
  let sum = 0;
  for (const [, w] of top) sum += w;
  const si = [0, 0, 0, 0], sw = [0, 0, 0, 0];
  for (let k = 0; k < top.length; k++) {
    si[k] = top[k][0];
    sw[k] = sum > 0 ? top[k][1] / sum : (k === 0 ? 1 : 0);
  }
  return {
    x: a.x * s + b.x * t, y: a.y * s + b.y * t, z: a.z * s + b.z * t,
    nx: nx / nl, ny: ny / nl, nz: nz / nl,
    si, sw,
  };
}

function clipTriangle(v0, v1, v2) {
  const verts = [v0, v1, v2];
  const dists = verts.map((v) => topSdf(v.x, v.y));
  if (dists[0] > 0 && dists[1] > 0 && dists[2] > 0) return [];
  if (dists[0] <= 0 && dists[1] <= 0 && dists[2] <= 0) return [verts];

  const poly = [];
  for (let i = 0; i < 3; i++) {
    const j = (i + 1) % 3;
    const a = verts[i], b = verts[j], da = dists[i], db = dists[j];
    if (da <= 0) poly.push(a);
    if ((da <= 0) !== (db <= 0)) {
      const t = da / (da - db);
      poly.push(lerpVertex(a, b, t));
    }
  }
  if (poly.length === 3) return [poly];
  if (poly.length === 4) return [[poly[0], poly[1], poly[2]], [poly[0], poly[2], poly[3]]];
  return [];
}

function rebuildBodyAo(body) {
  const pos = body.geometry.attributes.position;
  const norm = body.geometry.attributes.normal;
  const col = body.geometry.attributes.color;
  if (!col) return;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const ny = norm ? norm.getY(i) : 0;
    // Completely erase all baked old triangle cup & strap outlines, keeping only subtle natural
    // cleavage/underbust depth and a faint contact shadow along the new strapless cups.
    let ao = 1.0;
    // Soft natural cleavage valley shading
    const cleav = Math.exp(-((x / 0.022) ** 2)) * Math.exp(-(((y + 0.015) / 0.042) ** 2))
      * (1 - THREE.MathUtils.smoothstep(z, 0.075, 0.115));
    ao -= 0.16 * cleav;
    // Soft natural underbust fold shadow
    const under = (1 - THREE.MathUtils.smoothstep(y, -0.072, -0.045)) * THREE.MathUtils.smoothstep(y, -0.105, -0.072)
      * THREE.MathUtils.smoothstep(z, 0.02, 0.075) * THREE.MathUtils.clamp(-ny * 0.7 + 0.3, 0, 1);
    ao -= 0.14 * under;
    // Faint contact occlusion right under the new strapless mini cups
    if (z > 0.07) {
      const d = topSdf(x, y);
      const cupContact = 1 - THREE.MathUtils.smoothstep(Math.max(0, d), 0.0, 0.005);
      ao -= 0.10 * cupContact;
    }
    ao = THREE.MathUtils.clamp(ao, 0.65, 1.0);
    col.setXYZ(i, ao, ao, ao);
  }
  col.needsUpdate = true;
}

export function applyStraplessTop(model) {
  const body = model.getObjectByName("body");
  if (!body?.isSkinnedMesh) return;

  // Remove old strapped cups, neck ties, and side bands.
  let templateMaterial = null;
  for (const name of OLD_BIKINI) {
    const mesh = model.getObjectByName(name);
    if (!mesh) continue;
    if (name === "cup_left") templateMaterial = mesh.material;
    mesh.parent?.remove(mesh);
  }

  rebuildBodyAo(body);

  const attr = body.geometry.attributes;
  const index = body.geometry.index;
  const triCount = index ? index.count : attr.position.count;

  const positions = [], normals = [], uvs = [], colors = [], skinIndices = [], skinWeights = [], indices = [];
  const vertMap = new Map();

  function addVert(v) {
    const key = `${Math.round(v.x * 20000)},${Math.round(v.y * 20000)},${Math.round(v.z * 20000)}`;
    const existing = vertMap.get(key);
    if (existing !== undefined) return existing;

    const d = topSdf(v.x, v.y);
    const edge = Math.max(0, -d);
    const bevel = THREE.MathUtils.smoothstep(edge, 0, BEVEL_WIDTH);
    const lift = OFFSET_BASE + OFFSET_RISE * bevel;

    const id = positions.length / 3;
    positions.push(v.x + v.nx * lift, v.y + v.ny * lift, v.z + v.nz * lift);
    normals.push(v.nx, v.ny, v.nz);
    // Smooth swimsuit UV space matching CUP_COLOR weave & stitch scale.
    uvs.push(v.x * 1.0, 1.0 - (v.y + 0.05) * 1.0);
    // color.r = distance to hem (0..TRIM_EDGE), color.g = distance to lower hem (0..TRIM_LOW)
    const low = Math.max(0, v.y - (CUP_CY - CUP_RADIUS));
    colors.push(
      THREE.MathUtils.clamp(edge / TRIM_EDGE, 0, 1),
      THREE.MathUtils.clamp(low / TRIM_LOW, 0, 1),
      0,
      1,
    );
    skinIndices.push(v.si[0], v.si[1], v.si[2], v.si[3]);
    skinWeights.push(v.sw[0], v.sw[1], v.sw[2], v.sw[3]);
    vertMap.set(key, id);
    return id;
  }

  for (let i = 0; i < triCount; i += 3) {
    const i0 = index ? index.getX(i) : i;
    const i1 = index ? index.getX(i + 1) : i + 1;
    const i2 = index ? index.getX(i + 2) : i + 2;
    if (attr.position.getZ(i0) < 0.06 && attr.position.getZ(i1) < 0.06 && attr.position.getZ(i2) < 0.06) continue;
    const tris = clipTriangle(readVertex(attr, i0), readVertex(attr, i1), readVertex(attr, i2));
    for (const [a, b, c] of tris) {
      const ia = addVert(a), ib = addVert(b), ic = addVert(c);
      if (ia !== ib && ib !== ic && ic !== ia) indices.push(ia, ib, ic);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute("color", new THREE.Float32BufferAttribute(colors, 4));
  geo.setAttribute("skinIndex", new THREE.Uint16BufferAttribute(skinIndices, 4));
  geo.setAttribute("skinWeight", new THREE.Float32BufferAttribute(skinWeights, 4));
  geo.setIndex(indices);

  const mat = templateMaterial ? templateMaterial.clone() : new THREE.MeshStandardMaterial({ name: "fabric" });
  mat.name = "fabric";

  const top = new THREE.SkinnedMesh(geo, mat);
  top.name = "strapless_top";
  top.bind(body.skeleton, body.bindMatrix);
  body.parent.add(top);
}
