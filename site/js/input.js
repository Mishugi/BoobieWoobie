// What moves the springs and camera: motion sensor, breast drags, and smooth camera orbit/pan.
import * as THREE from "three";
import { drive, getSize, nudge, springs } from "./physics.js";
import { camera, metresPerPixel, orbitBy, panBy, renderer, resetView } from "./stage.js";

const SHAKE_GAIN = 1.5, TILT_GAIN = 0.35, GRAVITY_BLEND = 0.04, GRAVITY = 9.81;
const DRAG_GAIN = 6.0, GRAB_RADIUS = 0.085, ORBIT_GAIN = 0.0065;
// Android reports the reaction to gravity (+9.81 on the axis pointing up); iOS reports the opposite sign.
const IOS = /iPad|iPhone|iPod/.test(navigator.userAgent);

// Read by the debug readout.
export const sensor = { raw: 0, good: 0, permission: "not needed", felt: new THREE.Vector3() };

const felt = sensor.felt, gravity = new THREE.Vector3(), point = new THREE.Vector3();
const camRight = new THREE.Vector3(), camUp = new THREE.Vector3(), pushVec = new THREE.Vector3();
let orbitMode = false;

export function setOrbitMode(enabled) {
  orbitMode = Boolean(enabled);
  renderer.domElement.style.cursor = orbitMode ? "grab" : "";
}

// ?pull=x,y,z holds a constant acceleration, to check a pose where there is no sensor.
const pull = new URLSearchParams(location.search).get("pull");
if (pull) drive.fromArray(pull.split(",").map(Number));

addEventListener("devicemotion", (e) => {
  const g = e.accelerationIncludingGravity;
  sensor.raw++;
  if (!g || g.x === null) return;
  sensor.good++;
  const sign = IOS ? -1 : 1, a = THREE.MathUtils.degToRad(screen.orientation?.angle ?? 0);
  const c = Math.cos(a), sn = Math.sin(a), ax = g.x * sign, ay = g.y * sign;
  felt.set(ax * c - ay * sn, ax * sn + ay * c, g.z * sign);
  if (gravity.lengthSq() === 0) gravity.copy(felt);
  gravity.lerp(felt, GRAVITY_BLEND);
  drive.copy(gravity).sub(felt).multiplyScalar(SHAKE_GAIN);
  drive.x -= gravity.x * TILT_GAIN;
  drive.y -= (gravity.y - GRAVITY) * TILT_GAIN;
  drive.z -= gravity.z * TILT_GAIN;
});

// iOS only grants the motion sensor from a tap, and only on click, not on pointerdown.
addEventListener("click", (e) => {
  if (e.target.closest?.("a")) return;
  if (typeof DeviceMotionEvent !== "undefined" && DeviceMotionEvent.requestPermission) {
    DeviceMotionEvent.requestPermission().then(
      (answer) => { sensor.permission = answer; },
      (err) => { sensor.permission = "error " + err.message; });
  }
});

// Each pointer either holds a breast (to jiggle), orbits the camera (background / right-drag / Orbit mode),
// or pans the view (Shift-drag / middle-drag).
const held = new Map();

function springAt(x, y) {
  let best = null, reach = (GRAB_RADIUS * getSize()) / metresPerPixel;
  for (const s of springs) {
    s.bone.getWorldPosition(point).project(camera);
    const d = Math.hypot((point.x * 0.5 + 0.5) * innerWidth - x, (0.5 - point.y * 0.5) * innerHeight - y);
    if (d < reach) [best, reach] = [s, d];
  }
  return best;
}

renderer.domElement.addEventListener("contextmenu", (e) => e.preventDefault());
renderer.domElement.addEventListener("dblclick", (e) => {
  if (!springAt(e.clientX, e.clientY) || orbitMode) resetView();
});

addEventListener("pointerdown", (e) => {
  if (e.target.closest?.("button, a, dialog, input, label, #size-control")) return;
  let mode = "spring", spring = null;
  if (e.button === 1 || e.shiftKey) {
    mode = "pan";
  } else if (e.button === 2 || orbitMode) {
    mode = "orbit";
  } else {
    spring = springAt(e.clientX, e.clientY);
    if (!spring) mode = "orbit";
  }
  held.set(e.pointerId, { mode, spring, x: e.clientX, y: e.clientY });
  if (mode === "orbit" || mode === "pan") renderer.domElement.style.cursor = "grabbing";
});

for (const type of ["pointerup", "pointercancel"]) {
  addEventListener(type, (e) => {
    held.delete(e.pointerId);
    if (held.size === 0) renderer.domElement.style.cursor = orbitMode ? "grab" : "";
  });
}

addEventListener("pointermove", (e) => {
  const grip = held.get(e.pointerId);
  if (!grip) return;
  const dx = e.clientX - grip.x, dy = e.clientY - grip.y;
  if (grip.mode === "orbit") {
    orbitBy(-dx * ORBIT_GAIN, dy * ORBIT_GAIN);
  } else if (grip.mode === "pan") {
    panBy(-dx * metresPerPixel, dy * metresPerPixel);
  } else if (grip.spring) {
    const gain = metresPerPixel * DRAG_GAIN;
    // Project screen drag onto camera's world right & up axes so dragging works from side/angled views too.
    camRight.setFromMatrixColumn(camera.matrixWorld, 0);
    camUp.setFromMatrixColumn(camera.matrixWorld, 1);
    pushVec.copy(camRight).multiplyScalar(dx * gain).addScaledVector(camUp, -dy * gain);
    nudge(grip.spring, pushVec.x, pushVec.y, pushVec.z);
  }
  grip.x = e.clientX;
  grip.y = e.clientY;
});
