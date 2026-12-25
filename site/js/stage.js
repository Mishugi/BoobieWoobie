// The stage: renderer, lights, and a camera that frames the bust and zooms.
import * as THREE from "three";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";

export const CHRISTMAS = false;
const TARGET = new THREE.Vector3(0, 0.012, 0.105), CAMERA_RAISE = 0.02, FIT_W = 0.35, FIT_H = 0.25, FOV = 18;
export const FADE_W = 0.315;
const FADE_H = 0.143, ZOOM_MIN = 0.45, ZOOM_MAX = 3, ZOOM_EASE = 10;
const YAW_LIMIT = THREE.MathUtils.degToRad(78), PITCH_MIN = THREE.MathUtils.degToRad(-35), PITCH_MAX = THREE.MathUtils.degToRad(42);
const PAN_LIMIT = 0.14, ORBIT_EASE = 12;
const SENSOR_WIDTH = 320;
const KEY = { color: CHRISTMAS ? 0xffead8 : 0xfff2ea, intensity: 3.0, from: [-1.3, 1.15, 0.98] };
const FILL = { color: 0xdee8ff, intensity: 0.38, from: [0.9, 0.28, 1.0] };
const RIM = { color: CHRISTMAS ? 0xffd5ae : 0xffded7, intensity: 2.05, from: [1.15, 0.5, -1.05] };
const AMBIENT = { sky: 0xfff4ec, ground: 0xb4767c, intensity: 0.46 };
const SHADOW = { size: 1024, bias: -0.0004, normalBias: 0.0017, intensity: 0.67, radius: 4 };
// How finely and how fully the scene is drawn, best first. A device that cannot keep up moves down the list.
const QUALITY = [
  { pixelRatio: 1.5, shadows: true },
  { pixelRatio: 1, shadows: true },
  { pixelRatio: 1, shadows: false },
  { pixelRatio: 0.75, shadows: false },
];
export const LOWEST_QUALITY = QUALITY.length - 1;
const params = new URLSearchParams(location.search);
// ?lite is where a device that cannot keep up ends: the lowest level, and no edge smoothing, which halved the
// frame time of a 2018 iPad and can only be chosen when the renderer is made. The page reloads itself into it
// (hud.js). ?quality=2 holds one level: for a look at it, and for screenshots on virtual time, where frames come
// slowly.
export const LITE = params.has("lite");
const asked = LITE ? LOWEST_QUALITY : params.get("quality");
export const qualityPinned = asked !== null;
export let quality = qualityPinned ? THREE.MathUtils.clamp(Math.round(Number(asked)) || 0, 0, LOWEST_QUALITY) : 0;

// ?off=aa,env,fade,shader,sheen leaves parts of the picture out, to find the one a device cannot cope with:
// edge smoothing, the reflected room, the edge fade, the detail code of skin and cloth, and their sheen layer.
export const OFF = new Set((params.get("off") ?? "").split(",").filter(Boolean));

export const renderer = new THREE.WebGLRenderer({ antialias: !LITE && !OFF.has("aa"), alpha: true });
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
document.body.prepend(renderer.domElement);

export const scene = new THREE.Scene();
if (!OFF.has("env")) {
  scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
}
scene.environmentIntensity = 0.24;
export const camera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 10);

function light({ color, intensity, from }) {
  const lamp = new THREE.DirectionalLight(color, intensity);
  lamp.position.set(...from).add(TARGET);
  lamp.target.position.copy(TARGET);
  scene.add(lamp, lamp.target);
  return lamp;
}
const key = light(KEY);
key.shadow.mapSize.set(SHADOW.size, SHADOW.size);
Object.assign(key.shadow, { bias: SHADOW.bias, normalBias: SHADOW.normalBias, intensity: SHADOW.intensity,
                            radius: SHADOW.radius });
Object.assign(key.shadow.camera, { left: -0.25, right: 0.25, top: 0.25, bottom: -0.25, near: 0.5, far: 3 });
light(FILL);
light(RIM);
scene.add(new THREE.HemisphereLight(AMBIENT.sky, AMBIENT.ground, AMBIENT.intensity));

let thermal = false;
function applyQuality() {
  const sample = thermal ? SENSOR_WIDTH / Math.min(innerWidth, innerHeight * FIT_W / FIT_H) : Infinity;
  const ratio = Math.min(devicePixelRatio, QUALITY[quality].pixelRatio, sample);
  renderer.setDrawingBufferSize(innerWidth, innerHeight, ratio);
  key.castShadow = QUALITY[quality].shadows;
}

export function thermalCamera(enabled) {
  if (thermal === enabled) return;
  thermal = enabled;
  resize();
}

// Moves one level down the list, or straight to the bottom. Reports false when there is nowhere to go.
export function lowerQuality(toLowest) {
  if (qualityPinned || quality === LOWEST_QUALITY) return false;
  quality = toLowest ? LOWEST_QUALITY : quality + 1;
  applyQuality();
  frame();
  return true;
}

export let metresPerPixel = 0.001;
// Where the figure fades out toward the edges, for the shaders in look.js: the centre and the two radii of an
// ellipse, in pixels of the canvas.
export const fade = { value: new THREE.Vector4() };
let zoom = 1, zoomGoal = 1, sizeScale = 1;
let yaw = 0, yawGoal = 0, pitch = 0, pitchGoal = 0;
const pan = new THREE.Vector3(), panGoal = new THREE.Vector3();
const lookTarget = new THREE.Vector3(), targetProj = new THREE.Vector3();
const panRight = new THREE.Vector3(), panUp = new THREE.Vector3();
let viewChanged = () => {};

export function onViewChange(fn) {
  viewChanged = fn;
}

export function isViewMoved() {
  return Math.abs(yawGoal) > 1e-3 || Math.abs(pitchGoal) > 1e-3 || panGoal.lengthSq() > 1e-8;
}

// The camera orbits smoothly around the bust and narrows the lens to zoom, so perspective stays natural.
function frame() {
  const h = innerHeight, wide = Math.tan(THREE.MathUtils.degToRad(FOV / 2)), t = wide / zoom;
  camera.aspect = innerWidth / h;
  const d = Math.max(FIT_H / 2 / wide, FIT_W / 2 / (wide * camera.aspect));
  camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan(t));
  const elev = pitch + Math.atan2(CAMERA_RAISE, d);
  const cosE = Math.cos(elev);
  lookTarget.copy(TARGET).add(pan);
  camera.position.set(
    lookTarget.x + d * cosE * Math.sin(yaw),
    lookTarget.y + d * Math.sin(elev),
    lookTarget.z + d * cosE * Math.cos(yaw),
  );
  camera.lookAt(lookTarget);
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld();
  metresPerPixel = 2 * d * t / h;
  const dpr = renderer.getPixelRatio();
  const reach = dpr / metresPerPixel;
  const dSize = Math.max(0, sizeScale - 1);
  const fadeW = FADE_W * (1 + dSize * 0.75);
  const fadeH = FADE_H * (1 + dSize * 1.15);
  const shiftY = dSize * 0.032 * reach;
  targetProj.copy(TARGET).project(camera);
  fade.value.set(
    (targetProj.x * 0.5 + 0.5) * innerWidth * dpr,
    (targetProj.y * 0.5 + 0.5) * h * dpr - shiftY,
    fadeW * reach,
    fadeH * reach,
  );
}

function resize() {
  applyQuality();
  frame();
}
addEventListener("resize", resize);
resize();

export function setFadeScale(scale) {
  sizeScale = Math.max(1, Number(scale) || 1);
  frame();
}

export function zoomBy(factor) {
  zoomGoal = THREE.MathUtils.clamp(zoomGoal * factor, ZOOM_MIN, ZOOM_MAX);
}

export function orbitBy(dYaw, dPitch) {
  yawGoal = THREE.MathUtils.clamp(yawGoal + dYaw, -YAW_LIMIT, YAW_LIMIT);
  pitchGoal = THREE.MathUtils.clamp(pitchGoal + dPitch, PITCH_MIN, PITCH_MAX);
  viewChanged(isViewMoved());
}

export function panBy(dx, dy) {
  panRight.setFromMatrixColumn(camera.matrixWorld, 0);
  panUp.setFromMatrixColumn(camera.matrixWorld, 1);
  panGoal.addScaledVector(panRight, dx).addScaledVector(panUp, dy).clampScalar(-PAN_LIMIT, PAN_LIMIT);
  viewChanged(isViewMoved());
}

export function resetView() {
  yawGoal = 0;
  pitchGoal = 0;
  panGoal.set(0, 0, 0);
  viewChanged(false);
}

export function easeZoom(dt) {
  const moving = Math.abs(zoomGoal - zoom) > 1e-4
    || Math.abs(yawGoal - yaw) > 1e-4
    || Math.abs(pitchGoal - pitch) > 1e-4
    || pan.distanceToSquared(panGoal) > 1e-9;
  if (!moving) return;
  zoom = THREE.MathUtils.damp(zoom, zoomGoal, ZOOM_EASE, dt);
  yaw = THREE.MathUtils.damp(yaw, yawGoal, ORBIT_EASE, dt);
  pitch = THREE.MathUtils.damp(pitch, pitchGoal, ORBIT_EASE, dt);
  pan.x = THREE.MathUtils.damp(pan.x, panGoal.x, ORBIT_EASE, dt);
  pan.y = THREE.MathUtils.damp(pan.y, panGoal.y, ORBIT_EASE, dt);
  pan.z = THREE.MathUtils.damp(pan.z, panGoal.z, ORBIT_EASE, dt);
  frame();
}
