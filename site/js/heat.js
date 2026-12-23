import * as THREE from "three";
import { camera, renderer } from "./stage.js";

const SIZE = 192, SPAN = 0.36, RADIUS = 13, COOL_SECONDS = 2.8;
const SAMPLE_STEP = 14, PICK_RADIUS = 0.022;
const DIFFUSION_HZ = 30, SPREAD = 0.19, COOLING = 0.955;
const pixels = new Uint8Array(SIZE * SIZE);
const previous = new Uint8Array(pixels.length);
export const heat = new THREE.DataTexture(pixels, SIZE, SIZE, THREE.RedFormat);
heat.magFilter = heat.minFilter = THREE.LinearFilter;
export const heatScale = 1 / SPAN;

const fingers = new Map(), point = new THREE.Vector3(), hit = new THREE.Vector2();
let active = false, diffuse = false, remaining = 0, decay = 0;

export function enableHeat(enabled, thermal) {
  active = enabled;
  diffuse = thermal;
  fingers.clear();
  pixels.fill(0);
  remaining = decay = 0;
  heat.needsUpdate = true;
}

renderer.domElement.addEventListener("pointerdown", (e) => {
  if (!active) return;
  fingers.set(e.pointerId, { x: e.clientX, y: e.clientY, last: null, ended: false });
});
addEventListener("pointermove", (e) => {
  const finger = fingers.get(e.pointerId);
  if (!finger) return;
  finger.x = e.clientX;
  finger.y = e.clientY;
});
for (const type of ["pointerup", "pointercancel"]) {
  addEventListener(type, (e) => {
    const finger = fingers.get(e.pointerId);
    if (finger) finger.ended = true;
  });
}
addEventListener("blur", () => fingers.clear());

// A sparse set of posed vertices maps a finger back to the resting surface without a full mesh raycast.
function locate(finger, parts) {
  const x = 2 * finger.x / innerWidth - 1, y = 1 - 2 * finger.y / innerHeight;
  const scale = Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2);
  let best = PICK_RADIUS ** 2;
  for (const { mesh, geometry, surface } of parts) {
    if (surface.fabric && !surface.cup) continue;
    const position = geometry.attributes.position;
    for (let i = 0; i < position.count; i += SAMPLE_STEP) {
      mesh.getVertexPosition(i, point).applyMatrix4(mesh.modelViewMatrix);
      const dx = -point.z * scale * camera.aspect * x - point.x, dy = -point.z * scale * y - point.y;
      const distance = dx * dx + dy * dy;
      if (distance >= best) continue;
      best = distance;
      hit.set(position.getX(i) + dx, position.getY(i) + dy);
    }
  }
  if (best === PICK_RADIUS ** 2) return null;
  return hit.multiplyScalar(SIZE / SPAN).addScalar(SIZE / 2);
}

function stamp(x, y) {
  const cx = Math.floor(x), cy = Math.floor(y);
  for (let j = Math.max(1, cy - RADIUS); j <= Math.min(SIZE - 2, cy + RADIUS); j++) {
    for (let i = Math.max(1, cx - RADIUS); i <= Math.min(SIZE - 2, cx + RADIUS); i++) {
      const d = (1.36 * (i + 0.5 - x) ** 2 + (j + 0.5 - y) ** 2) / RADIUS ** 2;
      const k = j * SIZE + i;
      pixels[k] = Math.max(pixels[k], 255 * Math.max(0, 1 - d) ** 3);
    }
  }
}

// A fixed step keeps the four-neighbour diffusion stable across frame rates.
function spread() {
  previous.set(pixels);
  for (let y = 1; y < SIZE - 1; y++) {
    for (let i = y * SIZE + 1; i < (y + 1) * SIZE - 1; i++) {
      const adjacent = previous[i - 1] + previous[i + 1] + previous[i - SIZE] + previous[i + SIZE];
      pixels[i] = (previous[i] * (1 - 4 * SPREAD) + adjacent * SPREAD) * COOLING;
    }
  }
}

export function updateHeat(dt, parts) {
  if (!active || (!remaining && !fingers.size)) return;
  if (remaining) {
    remaining = Math.max(0, remaining - dt);
    decay += dt * (diffuse ? DIFFUSION_HZ : 255 / COOL_SECONDS);
    const steps = Math.floor(decay);
    if (!steps && remaining && !fingers.size) return;
    decay -= steps;
    if (!remaining) pixels.fill(0);
    else if (diffuse) {
      for (let i = 0; i < steps; i++) spread();
    } else if (steps) {
      for (let i = 0; i < pixels.length; i++) pixels[i] = Math.max(0, pixels[i] - steps);
    }
  }
  for (const [id, finger] of fingers) {
    const p = locate(finger, parts);
    if (p) {
      const last = finger.last ??= p.clone();
      const steps = Math.max(1, Math.ceil(last.distanceTo(p) / (RADIUS * 0.14)));
      for (let i = 1; i <= steps; i++) {
        stamp(last.x + (p.x - last.x) * i / steps, last.y + (p.y - last.y) * i / steps);
      }
      last.copy(p);
      remaining = COOL_SECONDS;
    } else finger.last = null;
    if (finger.ended) fingers.delete(id);
  }
  heat.needsUpdate = true;
}
