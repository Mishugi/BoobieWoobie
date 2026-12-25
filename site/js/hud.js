// The chips, the hint line and the loading bar: frame counter, zoom and full screen buttons, privacy card,
// ?debug sensor readout.
import { sensor, setOrbitMode } from "./input.js";
import { setJiggle, setSize } from "./physics.js";
import { LITE, OFF, lowerQuality, onViewChange, quality, qualityPinned, renderer, resetView, setFadeScale, zoomBy } from "./stage.js";

const ZOOM_STEP = 1.3, WHEEL_GAIN = 0.001, NO_SENSOR_AFTER_MS = 4000;
// Under SLOW_FPS for SLOW_SECONDS in a row, the quality drops a level; under CRAWL_FPS, to the lowest at once.
// Still slow at the lowest, the page starts again as ?lite. The first seconds after the model arrives do not
// count: the shaders are still being built.
const SLOW_FPS = 20, CRAWL_FPS = 8, SLOW_SECONDS = 3, SETTLE_MS = 3000, RELOAD_AFTER_MS = 1500;
const DEBUG = location.search.includes("debug");

const hint = document.getElementById("hint"), fps = document.getElementById("fps");
const card = document.getElementById("card"), loading = document.getElementById("loading");
let frames = 0, seenEvents = 0, judgeFrom = Infinity, slowFor = 0, lost = 0;

export function countFrame() {
  frames++;
}

// How much of the model has arrived, from 0 to 1. At 1 the bar fades out.
export function showLoading(fraction) {
  loading.firstElementChild.style.width = `${Math.min(fraction, 1) * 100}%`;
  loading.classList.toggle("done", fraction >= 1);
  if (fraction >= 1 && judgeFrom === Infinity) judgeFrom = performance.now() + SETTLE_MS;
}

export function loadFailed() {
  loading.classList.add("done");
  hint.style.opacity = 1;
  hint.textContent = "The model did not load. Reload the page.";
}

// Zoom is on buttons and the mouse wheel; a pinch would fight with two fingers holding the two sides.
document.getElementById("in").addEventListener("click", () => zoomBy(ZOOM_STEP));
document.getElementById("out").addEventListener("click", () => zoomBy(1 / ZOOM_STEP));
addEventListener("wheel", (e) => zoomBy(Math.exp(-e.deltaY * WHEEL_GAIN)), { passive: true });
document.getElementById("full").addEventListener("click", () => document.documentElement.requestFullscreen?.());

// Turns the page on its side, or back, whatever the phone's own rotation setting says. Only Android browsers do
// this; anywhere else the button stays hidden. Leaving full screen undoes it.
const rotate = document.getElementById("rotate");
rotate.hidden = !screen.orientation?.lock || !matchMedia("(pointer: coarse)").matches;
rotate.addEventListener("click", () => {
  const turned = screen.orientation.type.startsWith("landscape");
  screen.orientation.lock(turned ? "portrait" : "landscape").catch(() => { rotate.hidden = true; });
});
document.getElementById("privacy").addEventListener("click", () => card.showModal());
// A tap beside the card lands on the dialog itself.
card.addEventListener("click", (e) => {
  if (e.target === card) card.close();
});

const sizeSlider = document.getElementById("size");
const sizeValue = document.getElementById("size-value");
const sizeControl = document.getElementById("size-control");
if (sizeSlider && sizeValue) {
  const applySize = (value) => {
    const scale = Number(value);
    setSize(scale);
    setFadeScale(scale);
    sizeValue.textContent = `${Math.round(scale * 100)}%`;
  };
  sizeSlider.addEventListener("input", (e) => applySize(e.target.value));
  sizeControl?.addEventListener("dblclick", () => {
    sizeSlider.value = "1";
    applySize(1);
  });
}

const jiggleSlider = document.getElementById("jiggle");
const jiggleValue = document.getElementById("jiggle-value");
const jiggleControl = document.getElementById("jiggle-control");
if (jiggleSlider && jiggleValue) {
  const applyJiggle = (value) => {
    const level = Number(value);
    setJiggle(level);
    jiggleValue.textContent = `${Math.round(level * 100)}%`;
  };
  jiggleSlider.addEventListener("input", (e) => applyJiggle(e.target.value));
  jiggleControl?.addEventListener("dblclick", () => {
    jiggleSlider.value = "1";
    applyJiggle(1);
  });
}

const orbitBtn = document.getElementById("orbit");
const resetBtn = document.getElementById("reset-view");
if (orbitBtn) {
  orbitBtn.addEventListener("click", () => {
    const next = orbitBtn.getAttribute("aria-pressed") !== "true";
    orbitBtn.setAttribute("aria-pressed", String(next));
    setOrbitMode(next);
  });
}
if (resetBtn) {
  resetBtn.addEventListener("click", () => resetView());
  onViewChange((moved) => { resetBtn.hidden = !moved; });
}

addEventListener("pointerdown", (e) => {
  if (!DEBUG && !e.target.closest?.("button, a, input, label, #size-control")) hint.style.opacity = 0;
});

// Avoid auto-reloading the page on slow frames so the preview proxy is never hit with reload bursts.
function goLite() {
  return false;
}

// Safari drops a page's graphics when the scene is too much for it, and the figure is gone for good while the
// rest of the page carries on. Starting again as ?lite brings it back.
renderer.domElement.addEventListener("webglcontextlost", () => {
  lost++;
  if (goLite("The graphics stopped. Starting again with a lighter picture.")) return;
  hint.style.opacity = 1;
  hint.textContent = "The graphics stopped. Reload the page.";
});

const gl = renderer.getContext(), named = gl.getExtension("WEBGL_debug_renderer_info");
const gpu = named ? gl.getParameter(named.UNMASKED_RENDERER_WEBGL) : "unnamed gpu";
// A browser that has lost its graphics too often hands out a dead one: nothing will ever be drawn.
if (gl.isContextLost()) {
  lost++;
  loading.hidden = true;
  hint.style.opacity = 1;
  hint.textContent = "The graphics did not start. Close the browser fully, then open the page again.";
}

setInterval(() => {
  const rate = sensor.good - seenEvents, felt = sensor.felt, shown = frames;
  seenEvents = sensor.good;
  fps.textContent = `${shown} fps`;
  frames = 0;
  if (performance.now() > judgeFrom && document.visibilityState === "visible") {
    slowFor = shown < SLOW_FPS ? slowFor + 1 : 0;
    if (slowFor >= SLOW_SECONDS) {
      slowFor = 0;
      if (!lowerQuality(shown < CRAWL_FPS) && goLite("Too slow here. Starting again with a lighter picture.")) {
        judgeFrom = Infinity;
      }
    }
  }
  if (DEBUG) {
    const canvas = renderer.domElement, drawn = renderer.info.render;
    hint.style.opacity = 1;
    hint.textContent = `https ${isSecureContext} | permission ${sensor.permission} | events ${sensor.raw} raw, `
      + `${rate}/s good | x ${felt.x.toFixed(1)} y ${felt.y.toFixed(1)} z ${felt.z.toFixed(1)} | quality ${quality}`
      + `${LITE ? " lite" : qualityPinned ? " held" : ""} | ${canvas.width}x${canvas.height} | `
      + `${drawn.triangles} triangles in ${drawn.calls} calls | graphics lost ${lost} | `
      + `off ${[...OFF].join(",") || "nothing"} | ${gpu}`;
  } else if (lost > 0) {
    // the message about the lost graphics stays
  } else if (performance.now() > NO_SENSOR_AFTER_MS && sensor.good === 0 && matchMedia("(pointer: coarse)").matches) {
    hint.style.opacity = 1;
    hint.textContent = "No motion sensor data. Drag instead.";
  }
}, 1000);
