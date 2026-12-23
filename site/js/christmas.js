import * as THREE from "three";
import { fur } from "./fur.js";
import { sensor } from "./input.js";
import { drive } from "./physics.js";

const GRAVITY = 9.81, STEP_HZ = 180, MAX_FORCE = 55;
const SHELL_LENGTH = 0.012, CLAPPER_LENGTH = 0.0181, RIM_DEPTH = 0.0167, RIM_RADIUS = 0.0096;
const CONTACT = Math.cos(0.14), RELEASE = Math.cos(0.10), MIN_STRIKE = 2.2, FRICTION = 0.10;
const SHELL_DRAG = 6, CLAPPER_DRAG = 2.5;
const SEGMENTS = 36, CENTER = 0.003, LIFT = 0.008, CORD_RADIUS = 0.0021;
// Radius and height of the flared brass shell in mm, including the rolled lip and hollow underside.
const PROFILE = [
  [0, -4.5], [1.8, -4.5], [2.3, -4.9], [2.4, -5.5], [3.8, -5.9], [5, -6.9],
  [5.8, -8.5], [6.1, -10.7], [6.5, -12.5], [7.25, -14.2], [7.8, -14.7],
  [7.5, -15.1], [8.4, -15.9], [9.2, -16.2], [9.6, -16.7], [9.4, -17.3],
  [8.8, -17.6], [8.3, -17.1], [7.8, -16.7], [4, -12], [0, -12],
];
export const ornaments = new THREE.Group();
const pivot = new THREE.Vector3(), point = new THREE.Vector3(), samples = [];
const cord = new THREE.Vector3(), front = new THREE.Vector3(0, 0, 1), side = new THREE.Vector3();
const force = new THREE.Vector3(), velocity = new THREE.Vector3(), previous = new THREE.Vector3();
const shell = new THREE.Vector3(), tongue = new THREE.Vector3(), spin = new THREE.Vector3(), swing = new THREE.Vector3();
const normal = new THREE.Vector3(), basis = new THREE.Matrix4();
let tie, skin, support, bell, clapper, touching = false;

function makeBell() {
  const body = new THREE.LatheGeometry(PROFILE.map(([r, y]) => new THREE.Vector2(r, y)).reverse(), SEGMENTS);
  const ring = new THREE.TorusGeometry(3, 0.84, 8, 24).translate(0, -2, 0);
  const vertices = [], normals = [], colors = [], indices = [];
  for (const geo of [body, ring]) {
    const offset = vertices.length / 3;
    const { position, normal } = geo.attributes;
    vertices.push(...position.array);
    normals.push(...normal.array);
    for (let i = 0; i < position.count; i++) {
      const shade = geo === body && i % PROFILE.length < 4 ? 0.12 : 1;
      colors.push(shade, shade, shade);
    }
    for (const index of geo.index.array) indices.push(index + offset);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(vertices, 3));
  geometry.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  geometry.scale(0.001, 0.001, 0.001);
  const metal = new THREE.MeshStandardMaterial({
    color: 0xffbc44, vertexColors: true, metalness: 0.86, roughness: 0.26, envMapIntensity: 2.8,
  });
  const mesh = new THREE.Mesh(geometry, metal);
  mesh.name = "bell";
  mesh.castShadow = true;
  return mesh;
}

export function dress(model) {
  tie = model.getObjectByName("ties");
  skin = model.getObjectByName("body");
  const positions = tie.geometry.attributes.position;
  for (let i = 0; i < positions.count; i++) {
    if (Math.abs(positions.getX(i)) < CENTER) samples.push(i);
  }
  bell = makeBell();
  const brass = bell.material.clone();
  brass.vertexColors = false;
  clapper = new THREE.Mesh(new THREE.SphereGeometry(0.00235, 20, 12), brass);
  clapper.name = "clapper";
  ornaments.add(...fur(model), bell, clapper);
  anchor();
  const vertices = skin.geometry.attributes.position;
  let nearest = Infinity;
  for (let i = 0; i < vertices.count; i++) {
    const distance = point.fromBufferAttribute(vertices, i).distanceToSquared(pivot);
    if (distance < nearest) {
      nearest = distance;
      support = i;
    }
  }
  swingBell(0);
}

function anchor() {
  // Sample the two centre rings after posing, before the renderer updates the skeleton.
  tie.skeleton.bones[0].updateWorldMatrix(true, true);
  pivot.set(0, 0, 0);
  cord.set(0, 0, 0);
  for (const i of samples) {
    tie.getVertexPosition(i, point).applyMatrix4(tie.matrixWorld);
    pivot.add(point);
    cord.addScaledVector(point, Math.sign(tie.geometry.attributes.position.getX(i)));
  }
  pivot.multiplyScalar(1 / samples.length);
  pivot.z += LIFT + CORD_RADIUS;
  cord.z = 0;
  cord.normalize();
}

function advance(axis, rate, length, drag, h) {
  rate.addScaledVector(force, h / length).multiplyScalar(1 - drag * h);
  // If gravity reverses, the loop rolls over the cord on the free side of the fabric.
  const pull = axis.x * force.x + axis.y * force.y;
  if (pull < 0 && axis.z <= 0) rate.z -= pull * (1 - axis.z) * h / length;
  rate.addScaledVector(axis, -rate.dot(axis));
  if (axis.z > 0.99999 && force.z < 0 && rate.lengthSq() < 1e-8) rate.y -= 0.1;
  axis.addScaledVector(rate, h).normalize();
  rate.addScaledVector(axis, -rate.dot(axis));
}

// Keep the bob on its sphere and cancel only the speed into the moving contact.
function constrain(axis, rate, plane, limit, motion = null) {
  const dot = axis.dot(plane);
  if (dot >= limit) return 0;
  axis.addScaledVector(plane, -dot);
  if (axis.lengthSq() < 1e-10) axis.set(0, -1, 0);
  const radius = Math.sqrt(1 - limit * limit);
  axis.setLength(radius).addScaledVector(plane, limit);
  normal.copy(plane).addScaledVector(axis, -limit).divideScalar(radius);
  rate.addScaledVector(axis, -rate.dot(axis));
  const impact = -rate.dot(normal) - (motion ? axis.dot(motion) / radius : 0);
  if (impact > 0) rate.addScaledVector(normal, impact);
  return impact;
}

export function swingBell(dt) {
  anchor();
  // The corrected sensor reading already includes both gravity and phone acceleration.
  if (sensor.good) force.copy(sensor.felt).negate();
  else {
    force.copy(drive);
    force.y -= GRAVITY;
  }
  if (dt > 0) {
    point.subVectors(pivot, previous).divideScalar(dt);
    force.addScaledVector(velocity, 1 / dt).addScaledVector(point, -1 / dt).clampLength(0, MAX_FORCE);
    velocity.copy(point);
  } else {
    velocity.set(0, 0, 0);
    spin.set(0, 0, 0);
    swing.set(0, 0, 0);
    shell.copy(force);
    if (Math.hypot(shell.x, shell.y) < 0.2 && shell.z <= 0) shell.set(0, -0.01, shell.z);
    shell.normalize();
    tongue.copy(shell);
    touching = true;
  }
  previous.copy(pivot);
  skin.getVertexPosition(support, point).applyMatrix4(skin.matrixWorld);
  const back = THREE.MathUtils.clamp((point.z + RIM_RADIUS - pivot.z) / RIM_DEPTH, -0.7, 0.5);
  const steps = Math.max(1, Math.ceil(dt * STEP_HZ)), h = dt / steps;
  let strike = 0;
  for (let i = 0; i < steps; i++) {
    advance(shell, spin, SHELL_LENGTH, SHELL_DRAG, h);
    advance(tongue, swing, CLAPPER_LENGTH, CLAPPER_DRAG, h);
    const pressure = constrain(shell, spin, front, back);
    if (pressure > 0) spin.setLength(Math.max(0, spin.length() - FRICTION * pressure));
    // The rim rides over the raised cord on either side of the hanging loop.
    side.copy(cord).multiplyScalar(shell.dot(cord) > 0 ? -2 : 2);
    side.z = 1;
    constrain(shell, spin, side.normalize(), -0.38);
    // Pressure against the rim is one contact until the clapper pulls away.
    const hit = constrain(tongue, swing, shell, CONTACT, spin);
    if (hit > 0) {
      if (!touching) strike = Math.max(strike, hit);
      touching = true;
    } else if (tongue.dot(shell) > RELEASE) touching = false;
  }
  bell.position.copy(pivot);
  clapper.position.copy(pivot).addScaledVector(tongue, CLAPPER_LENGTH);
  normal.crossVectors(shell, cord).normalize();
  point.crossVectors(normal, shell);
  bell.quaternion.setFromRotationMatrix(basis.makeBasis(point, side.copy(shell).negate(), normal));
  return dt && strike > MIN_STRIKE ? strike : 0;
}
