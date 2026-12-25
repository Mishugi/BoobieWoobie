// Entry: loads the model, dresses it, and runs the frame loop.
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { addBoink, addJiggle } from "./counter.js";
import { countFrame, loadFailed, showLoading } from "./hud.js";
import "./input.js";
import { materialFor } from "./look.js";
import { advance, attach, onBoink, onJiggle } from "./physics.js";
import { CHRISTMAS, camera, easeZoom, renderer, scene } from "./stage.js";
import { dress, ornaments, swingBell } from "./christmas.js";
import { playBoink, ringBell } from "./sound.js";
import { sculptBreasts } from "./sculpt.js";
import { applyStraplessTop } from "./top.js";

const MODEL = "booboink.glb", MAX_FRAME_S = 0.05, HAPTIC_MS = 12;
let modes;

new GLTFLoader().load(MODEL, (gltf) => {
  sculptBreasts(gltf.scene);
  applyStraplessTop(gltf.scene);
  gltf.scene.traverse((ob) => {
    if (!ob.isMesh) return;
    ob.material = materialFor(ob);
    ob.castShadow = ob.receiveShadow = true;
    ob.frustumCulled = false;
  });
  scene.add(gltf.scene);
  gltf.scene.updateMatrixWorld(true);
  attach(gltf.scene);
  if (CHRISTMAS) {
    dress(gltf.scene);
    scene.add(ornaments);
  }
  showLoading(1);
  // Studio can start even on a connection that drops while the optional shaders load.
  import("./modes.js").then((module) => {
    module.enableLooks(gltf.scene);
    modes = module;
  }).catch((error) => console.warn("Extra looks unavailable", error));
}, (progress) => showLoading(progress.total > 0 ? progress.loaded / progress.total : 0), loadFailed);

onBoink((hard, speed) => {
  modes?.flash(hard);
  addBoink();
  playBoink(speed);
  // Android only, and only after a tap: before one the browser blocks the call and warns in the console.
  if (navigator.userActivation?.hasBeenActive) navigator.vibrate?.(HAPTIC_MS);
});

onJiggle(addJiggle);

let last = performance.now();
renderer.setAnimationLoop((now) => {
  const elapsed = Math.max(0, (now - last) / 1000), dt = Math.min(elapsed, MAX_FRAME_S);
  last = now;
  advance(dt);
  if (ornaments.parent && ornaments.visible) {
    const strike = swingBell(dt);
    if (strike) ringBell(strike);
  }
  easeZoom(dt);
  modes?.updateLook(elapsed);
  renderer.render(scene, camera);
  countFrame();
});
