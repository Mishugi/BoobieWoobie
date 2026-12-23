import * as THREE from "three";
import { projectBones } from "./bones.js";

// Front projection, in mm from the centre of the frame. Only the surface moves over the ribs.
export const SPAN = 320;
const FILM_SIZE = 896, THERMAL_SIZE = 256, SEED = 187;

function sheet(size) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d", { alpha: false });
  ctx.translate(size / 2, size / 2);
  ctx.scale(size / SPAN, size / SPAN);
  ctx.lineJoin = ctx.lineCap = "round";
  ctx.globalCompositeOperation = "lighter";
  return ctx;
}

function stroke(ctx, path, width, density) {
  ctx.strokeStyle = typeof density === "number" ? "rgb(" + density + ",0,0)" : density;
  ctx.lineWidth = width;
  ctx.stroke(path);
}

function cloud(ctx, x, y, rx, ry, value) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(rx, ry);
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
  g.addColorStop(0, "rgb(" + value + ",0,0)");
  g.addColorStop(1, "#000");
  ctx.fillStyle = g;
  ctx.fillRect(-1, -1, 2, 2);
  ctx.restore();
}

function branches(ctx, seed, length, count, width, density) {
  const random = () => ((seed = Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296;
  function fork(x, y, angle, span, w, strength, depth) {
    const path = new Path2D();
    path.moveTo(x, y);
    for (let k = 0; k < 4; k++) {
      angle += (random() - 0.5) * 0.56;
      x += Math.cos(angle) * span / 4;
      y += Math.sin(angle) * span / 4;
      path.lineTo(x, y);
    }
    stroke(ctx, path, w * 2, strength * 0.35);
    stroke(ctx, path, w, strength);
    if (depth === 0) return;
    for (const side of [-1, 1]) {
      fork(x, y, angle + side * (0.15 + random() * 0.6), span * (0.56 + 0.37 * random()),
           w * 0.72, strength * 0.76, depth - 1);
    }
  }
  for (let i = 0; i < count; i++) {
    const angle = -1.47 + (i + random()) * 3.05 / count;
    fork(30 + random() * 8, -14 + random() * 20, angle, length * (0.62 + random() * 0.6), width, density, 5);
  }
}

function lung(ctx, side) {
  const base = side === 1 ? 76 : 69;
  const inner = side === 1 ? "C60 36 27 8 19 -21 Q31 -44 13 -48" : "C33 22 29 13 20 -15 Q12 -33 15 -49";
  const field = new Path2D(`M15 -71 C15 -99 36 -111 58 -94 C98 -75 114 -8 108 ${base + 25}
    C94 ${base - 5} 76 ${base - 3} ${side === 1 ? 45 : 24} ${base} ${inner} Z`);
  ctx.save();
  ctx.globalCompositeOperation = "source-over";
  ctx.fillStyle = "rgba(0,0,0,0.78)";
  ctx.fill(field);
  for (const w of [2, 6, 13, 22]) stroke(ctx, field, w, "rgba(0,0,0,0.16)");
  ctx.restore();
  ctx.save();
  ctx.clip(field);
  cloud(ctx, 49, -9, 63, 83, 14);
  cloud(ctx, 37, -5, 18, 33, 31);
  branches(ctx, SEED + side, 24, 17, 1.6, 14);
  ctx.restore();
}

export function film() {
  const ctx = sheet(FILM_SIZE);
  cloud(ctx, 0, 7, 192, 350, 103);
  cloud(ctx, 0, 110, 146, 85, 55);
  for (const side of [-1, 1]) {
    ctx.save();
    ctx.scale(side, 1);
    cloud(ctx, 112, -31, 42, 179, 68);
    cloud(ctx, 66, -96, 92, 74, 38);
    cloud(ctx, 69, 87, 58, 61, 67);
    lung(ctx, side);
    ctx.restore();
  }
  cloud(ctx, 0, 20, 45, 265, 20);
  const heart = new Path2D("M-24 69 C-44 21 -18 12 -22 -8 L12 -36 C17 2 52 9 56 52 Q58 83 -24 69");
  ctx.fillStyle = "#0c0000";
  ctx.fill(heart);
  for (const w of [3, 9, 17]) stroke(ctx, heart, w, 4);
  cloud(ctx, 33, 49, 45, 55, 52);
  cloud(ctx, 17, -37, 20, 26, 46);
  cloud(ctx, 0, 21, 21, 192, 18);
  cloud(ctx, -1, -53, 17, 30, 24);
  ctx.globalCompositeOperation = "source-over";
  const airway = new Path2D("M-2 -125 L-2 -27 M-32 -4 Q-21 -18 -2 -27 L31 -5");
  for (const w of [11, 8, 6]) stroke(ctx, airway, w, "rgba(0,0,0,0.067)");
  projectBones(ctx, SPAN);
  return new THREE.CanvasTexture(ctx.canvas);
}

export function warmth() {
  const ctx = sheet(THERMAL_SIZE);
  cloud(ctx, -2, -22, 34, 70, 66);
  cloud(ctx, 8, -83, 98, 64, 69);
  for (const side of [-1, 1]) {
    ctx.save();
    ctx.scale(side, 1);
    cloud(ctx, 119, -39, 24, 45, 116);
    cloud(ctx, 68, -31, 70, 51, 79);
    cloud(ctx, 63, 59, 78, 24, 120);
    branches(ctx, SEED * 2 + side, 32, 7, 3.5, 21);
    ctx.restore();
  }
  return new THREE.CanvasTexture(ctx.canvas);
}
