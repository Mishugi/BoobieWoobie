import * as THREE from "three";
import { ornaments, swingBell } from "./christmas.js";
import { studioMap } from "./finishes.js";
import { enableHeat, heat, heatScale, updateHeat } from "./heat.js";
import { film, warmth } from "./imaging.js";
import { noiseMap, surface } from "./look.js";
import { springs } from "./physics.js";
import { fragmentShader, vertexShader } from "./shaders.js";
import { fade, thermalCamera } from "./stage.js";
import { strainGeometry } from "./strain.js";

const LOOKS = [
  ["STUDIO", "Studio", ""],
  ["THERMAL", "Thermal", "#210f46"],
  ["MESH", "Mesh", "#37404b"],
  ["XRAY", "X-ray", "#020608"],
  ["METAL", "Liquid metal", "#454955"],
  ["BUBBLE", "Soap bubble", "#09091a"],
  ["JELLY", "Jelly", "#6b1225"],
  ["STRESS", "Stress map", "#273344"],
  ["TOUCH", "Touch heat", "#172631"],
];
const MODE = Object.fromEntries(LOOKS.map(([name], i) => [name, i]));
const HOT_SPEED = 0.45, WARM_RATE = 6, COOL_RATE = 1.2, FLASH_RATE = 5;
const button = document.getElementById("look"), parts = [];
let radiograph, temperature, studioLights;
const uniforms = {
  uFade: fade, uMode: { value: MODE.STUDIO }, uTime: { value: 0 },
  uSpeed: { value: new THREE.Vector2() }, uFlash: { value: 0 }, uMotion: { value: 0 },
  uHeat: { value: heat }, uHeatScale: { value: heatScale },
  uMap: { value: null }, uNoise: { value: null },
};

function filter({ fabric, cup, lift }) {
  return new THREE.ShaderMaterial({
    vertexShader, fragmentShader, defines: MODE, toneMapped: false,
    uniforms: { ...uniforms, uCloth: { value: fabric }, uCup: { value: cup }, uLift: { value: lift } },
  });
}

export function enableLooks(model) {
  model.traverse((mesh) => {
    if (!mesh.isMesh) return;
    parts.push({ mesh, surface: surface(mesh), geometry: mesh.geometry, studio: mesh.material });
  });
  show(MODE.STUDIO);
  button.disabled = false;
}

function show(mode) {
  const [, name, glow] = LOOKS[mode];
  const studio = mode === MODE.STUDIO;
  ornaments.visible = studio;
  if (studio && ornaments.parent) swingBell(0);
  uniforms.uMode.value = mode;
  uniforms.uFlash.value = 0;
  uniforms.uMotion.value = 0;
  uniforms.uSpeed.value.set(0, 0);
  const thermal = mode === MODE.THERMAL;
  thermalCamera(thermal);
  enableHeat(thermal || mode === MODE.TOUCH, thermal);
  if (!studio) uniforms.uNoise.value = noiseMap();
  if (thermal || mode === MODE.XRAY) {
    uniforms.uMap.value = thermal ? (temperature ??= warmth()) : (radiograph ??= film());
  } else if (mode === MODE.METAL || mode === MODE.BUBBLE || mode === MODE.JELLY) {
    uniforms.uMap.value = studioLights ??= studioMap();
  }
  for (const part of parts) {
    const { mesh, geometry } = part;
    // Separate triangle corners only when the mesh viewer needs barycentric coordinates.
    if (mode === MODE.MESH) mesh.geometry = part.triangles ??= geometry.toNonIndexed();
    else if (mode === MODE.STRESS) mesh.geometry = part.strain ??= strainGeometry(geometry);
    else mesh.geometry = geometry;
    mesh.material = studio ? part.studio : (part.filter ??= filter(part.surface));
    mesh.castShadow = mesh.receiveShadow = studio;
  }
  document.body.style.setProperty("--glow", glow);
  document.body.classList.toggle("filtered", !studio);
  button.querySelector("span").textContent = name;
  button.title = "Switch to " + LOOKS[(mode + 1) % LOOKS.length][1];
  button.setAttribute("aria-label", name + ". " + button.title);
}

button.addEventListener("click", () => show((uniforms.uMode.value + 1) % LOOKS.length));

export function flash(hard) {
  if (uniforms.uMode.value === MODE.THERMAL) uniforms.uFlash.value = hard ? 1 : 0.76;
}

export function updateLook(dt) {
  const mode = uniforms.uMode.value;
  if (mode === MODE.STUDIO) return;
  uniforms.uTime.value += dt;
  if (mode === MODE.METAL) {
    const moving = Math.min(1, (springs[0].v.length() + springs[1].v.length()) / HOT_SPEED);
    uniforms.uMotion.value = THREE.MathUtils.damp(uniforms.uMotion.value, moving, WARM_RATE, dt);
  }
  if (mode === MODE.THERMAL) {
    uniforms.uFlash.value *= Math.exp(-FLASH_RATE * dt);
    const speed = uniforms.uSpeed.value;
    for (let i = 0; i < springs.length; i++) {
      const current = speed.getComponent(i), target = Math.min(1, springs[i].v.length() / HOT_SPEED);
      speed.setComponent(i, THREE.MathUtils.damp(current, target, target > current ? WARM_RATE : COOL_RATE, dt));
    }
  }
  updateHeat(dt, parts);
}
