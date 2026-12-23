import * as THREE from "three";

const WIDTH = 0.020, RISE = 0.0048, INSET = 0.002, REPEAT = 0.102, SEGMENTS = 8;
const TOP = 0.018, END = 0.38, LIFT = 0.0075;
const SIZE = 1024, HEIGHT = 192, TUFTS = 790, HAIRS = 21;

// Neighbouring fibres share a curl. Wrap entire tufts so the nap crosses the texture seam.
function fleece() {
  let seed = 813;
  const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  const canvas = document.createElement("canvas");
  canvas.width = SIZE;
  canvas.height = HEIGHT;
  const ctx = canvas.getContext("2d");
  ctx.translate(0, HEIGHT / 2);
  ctx.fillStyle = "#c1aba1";
  ctx.fillRect(0, -32, SIZE, 64);
  ctx.lineCap = "round";
  for (let i = 0; i < TUFTS; i++) {
    const x = random() * SIZE, dir = random() < 0.5 ? -1 : 1;
    const y = (random() - 0.5) * 70, bend = (random() - 0.5) * 34;
    const flow = 23 + (random() - 0.5) * 28;
    const length = (12 + random() * 19) * dir;
    const shade = 158 + random() * 61;
    for (let j = 0; j < HAIRS; j++) {
      const a = x + (random() - 0.5) * 20, b = y + (random() - 0.5) * 18;
      const dx = flow + (random() - 0.5) * 22, dy = length * (0.6 + random() * 0.78);
      const v = Math.min(255, Math.round(shade + 50 * j / HAIRS + (random() - 0.5) * 74));
      ctx.strokeStyle = `rgb(${v},${v - 4},${v - 7})`;
      ctx.lineWidth = 0.5 + random() * 1.2;
      ctx.beginPath();
      const offset = a < 70 ? SIZE : a > SIZE - 70 ? -SIZE : 0;
      for (const shift of offset ? [0, offset] : [0]) {
        ctx.moveTo(a + shift, b);
        ctx.quadraticCurveTo(a + shift + dx * 0.35 + bend, b + dy * 0.72, a + shift + dx, b + dy);
      }
      ctx.stroke();
    }
  }
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  return map;
}

// The fabric chart gives both sides of each hem the same UV. Keep the face nearest the camera.
function edgeRows({ color, position, uv }, side) {
  const rows = new Map();
  for (let i = 0; i < position.count; i++) {
    if (color.getX(i) > 0 || color.getY(i) === 0 || side * uv.getX(i) <= 0) continue;
    const y = uv.getY(i), prev = rows.get(y);
    if (!prev || side * uv.getX(i) > side * uv.getX(prev[0])) rows.set(y, [i]);
    else if (uv.getX(i) === uv.getX(prev[0])) prev.push(i);
  }
  return [...rows.values()].sort((a, b) => uv.getY(a[0]) - uv.getY(b[0])).map(pair => {
    const [i, j] = pair.sort((a, b) => position.getZ(b) - position.getZ(a));
    const p = new THREE.Vector3().fromBufferAttribute(position, i);
    const n = p.clone().sub(new THREE.Vector3().fromBufferAttribute(position, j)).normalize();
    return { id: i, p, n };
  });
}

function trim(cup, material) {
  const attr = cup.geometry.attributes;
  const vertices = [], normals = [], uvs = [], indices = [], joints = [], weights = [];
  const hand = Math.sign(attr.position.getX(0));
  for (const side of [-1, 1]) {
    const path = edgeRows(attr, side);
    let length = 0;
    for (let i = 0; i < path.length; i++) {
      const { id, p, n } = path[i], a = path[Math.max(0, i - 1)].p, b = path[Math.min(path.length - 1, i + 1)].p;
      length += p.distanceTo(a);
      const across = new THREE.Vector2(b.y - a.y, a.x - b.x).normalize();
      const slope = THREE.MathUtils.clamp(-across.dot(n) / Math.max(0.1, n.z), -2, 2);
      const top = 1 - THREE.MathUtils.smoothstep(length, 0, TOP);
      const end = 1 - THREE.MathUtils.smoothstep(attr.color.getY(id), 0, END);
      const taper = 1 - 0.55 * end;
      for (let j = 0; j <= SEGMENTS; j++) {
        const t = j / SEGMENTS, s = 2 * t - 1;
        const shift = taper * (INSET * (1 + 0.6 * top) * side * hand + WIDTH * s / 2);
        const rise = taper * RISE * (1 - s * s) + Math.max(0, slope * shift) + 0.004 * end;
        const y = p.y + across.y * shift * (1 - 0.9 * top) + top * (0.0025 - 0.008 * s * s);
        const k = vertices.length / 3;
        vertices.push(p.x + across.x * shift, y, p.z + rise);
        normals.push(s * 1.7 * across.x + 0.34 * n.x, s * 1.7 * across.y + 0.34 * n.y, 1);
        uvs.push(length / REPEAT + 0.19 * side + 0.41 * hand, t);
        for (let m = 0; m < 4; m++) {
          joints.push(attr.skinIndex.getComponent(id, m));
          weights.push(attr.skinWeight.getComponent(id, m));
        }
        if (i && j) {
          const h = k - SEGMENTS - 1;
          indices.push(h - 1, h, k, h - 1, k, k - 1);
        }
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(vertices, 3));
  geo.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute("skinIndex", new THREE.Uint16BufferAttribute(joints, 4));
  geo.setAttribute("skinWeight", new THREE.Float32BufferAttribute(weights, 4));
  geo.setIndex(indices);
  const mesh = new THREE.SkinnedMesh(geo, material);
  mesh.name = "fur_" + cup.name;
  mesh.bind(cup.skeleton, cup.bindMatrix);
  mesh.castShadow = mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  return mesh;
}

export function fur(model) {
  const material = new THREE.MeshStandardMaterial({
    map: fleece(), color: 0xfffcfc, emissive: 0x483d41, roughness: 0.96,
    alphaTest: 0.04, transparent: true, side: THREE.DoubleSide, forceSinglePass: true,
  });
  material.onBeforeCompile = shader => {
    shader.vertexShader = shader.vertexShader.replace("#include <project_vertex>", `#include <project_vertex>
      vec4 nearer = projectionMatrix * (mvPosition + vec4(0.0, 0.0, ${LIFT}, 0.0));
      gl_Position.z = nearer.z / nearer.w * gl_Position.w;`);
  };
  return ["cup_left", "cup_right"].map(name => trim(model.getObjectByName(name), material));
}
