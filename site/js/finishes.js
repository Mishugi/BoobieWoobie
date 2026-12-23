import * as THREE from "three";

const WIDTH = 1024, HEIGHT = WIDTH / 2;
const SKY = [
  [0, "#a4a5ac"], [0.12, "#f3f4f8"], [0.28, "#878b96"], [0.44, "#555a64"],
  [0.48, "#101115"], [0.58, "#121318"], [0.68, "#8b8c90"], [0.8, "#eeedec"], [1, "#10141e"],
];

// A cylindrical sweep with softboxes and flags. Mip levels set the width of the reflections.
export function studioMap() {
  const canvas = document.createElement("canvas");
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  const ctx = canvas.getContext("2d", { alpha: false });
  const sky = ctx.createLinearGradient(0, 0, 0, HEIGHT);
  for (const [stop, colour] of SKY) sky.addColorStop(stop, colour);
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, WIDTH, HEIGHT);
  function card(x, y, w, h, tilt, colors) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(tilt);
    const fill = ctx.createLinearGradient(0, 0, w, 0);
    colors.forEach((c, i) => fill.addColorStop(i / (colors.length - 1), c));
    ctx.fillStyle = fill;
    ctx.fillRect(0, 0, w, h);
    ctx.restore();
  }
  card(34, 85, 117, 298, -0.06, ["#15171d", "#06080e", "#e0edff"]);
  card(180, 92, 30, 255, 0.05, ["#fafcff", "#a6b2c2"]);
  card(224, 100, 7, 210, 0.05, ["#fefeff", "#aeb9ca"]);
  card(292, 96, 140, 141, -0.17, ["#77797d00", "#cfcfd3", "#ffffff", "#ffffff"]);
  card(460, 66, 197, 54, 0.18, ["#ffffff", "#e8edff", "#666d8100"]);
  card(540, 120, 137, 243, 0.23, ["#06080c00", "#15151a", "#afafbc"]);
  card(710, 119, 46, 220, -0.12, ["#cbd2dd", "#ffffff", "#fcfcff"]);
  card(774, 141, 8, 178, -0.12, ["#acb1b7", "#fcffff"]);
  card(821, 92, 127, 289, 0.09, ["#191a20", "#060a11", "#d2dffa"]);
  card(277, 290, 263, 68, 0.19, ["#2a2b2e00", "#080910", "#222328"]);
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  return texture;
}

export const finishes = `
vec3 room(vec3 r, float blur) {
  vec2 uv = vec2(atan(r.x, r.z), asin(clamp(r.y, -1.0, 1.0)) * 2.0) * 0.15915494 + 0.5;
  float footprint = 160.0 * max(length(dFdx(r)), length(dFdy(r)));
  return textureLod(uMap, uv, max(blur, log2(max(1.0, footprint)))).rgb;
}

float binding() {
  return uCup ? 1.0 - smoothstep(0.015, 0.065 + fwidth(vMask), abs(vMask - 0.25)) : 0.0;
}

vec3 metal(vec3 n, vec3 view, float face, float hem) {
  vec2 p = vRest.xy + vRest.z * vec2(0.17, -0.24);
  float wave = 0.013 + 0.05 * uMotion;
  vec2 flow = sin(p.yx * 98.0 + 2.1 * sin(p * 49.0 + uTime) - 3.0 * uTime);
  vec3 r = reflect(-view, normalize(n + vec3(flow * wave, 0.0)));
  float a = 0.39 + 0.14 * sin(uTime * 0.58);
  r.xy = mat2(cos(a), sin(a), -sin(a), cos(a)) * r.xy;
  r.yz = mat2(0.94, -0.341, 0.341, 0.94) * r.yz;
  vec3 silver = room(r, uCloth ? 2.35 : 2.65);
  silver = mix(silver, room(r, 5.55), uCloth ? 0.25 : 0.18);
  float strip = r.x - 0.44 * r.z + 0.24 * r.y;
  float gleam = exp(-170.0 * strip * strip) * smoothstep(-0.42, 0.46, r.z);
  silver += (1.0 - silver) * gleam * 0.86;
  if (uCloth) silver *= mix(vec3(0.76, 0.81, 0.89), vec3(1.05), hem);
  silver *= 1.0 - binding() * 0.55;
  return silver * 1.05 + vec3(0.73, 0.84, 1.0) * pow(1.0 - face, 5.0);
}

float glint(vec3 r, vec3 axis, float focus) {
  return pow(max(0.0, dot(r, normalize(axis))), focus);
}

vec3 soap(vec3 r, float face, float hem) {
  vec2 p = vRest.xy + vec2(0.34, -0.24) * vRest.z;
  float time = uTime * 0.34;
  vec2 eddy = p * 99.0;
  eddy += 1.27 * sin(eddy.yx * 0.77 + time + sin(eddy * 0.55 - time));
  eddy += 0.84 * sin(eddy.yx * 1.63 + cos(eddy.xy + time));
  vec2 flow = texture2D(uNoise, eddy * 0.007).rg - 0.5;
  float swirl = texture2D(uNoise, p * 0.081 + 0.008 * flow + eddy * 0.00094).r;
  float film = 524.0 - 1160.0 * vRest.y + 66.0 * (swirl - 0.5) + 22.0 * flow.x + (uCloth ? 119.0 : 0.0);
  float path = 2.0 * film * sqrt(1.33 * 1.33 - 1.0 + face * face);
  vec3 phase = 6.2831853 * path / vec3(650.0, 530.0, 445.0);
  vec3 colour = 0.5 - 0.5 * cos(phase);
  colour.b += 0.35 * colour.g;
  vec3 light = room(r, 4.5);
  float fresnel = pow(1.0 - face, 2.2);
  vec3 base = uCloth ? vec3(0.064, 0.045, 0.14) : vec3(0.018, 0.025, 0.06);
  vec3 filmLight = colour * (0.15 + light * 0.41 + fresnel * 1.3 + 0.16 * hem);
  filmLight += vec3(0.01, 0.035, 0.1) * (1.0 - face * 0.6);
  float white = glint(r, vec3(-0.72, 0.79, 0.21), 137.0) + 0.72 * glint(r, vec3(0.8, 0.3, -0.42), 122.0);
  return base + filmLight + white + 0.6 * fresnel + 0.24 * binding() + 0.15 * pow(light, vec3(4.0));
}

// Two refracted layers put trapped air at different depths inside the gel.
vec2 pockets(vec2 p, float scale) {
  vec2 cell = p * scale;
  vec3 seed = textureLod(uNoise, (floor(cell) + 0.5) / 256.0, 0.0).rgb;
  vec2 q = fract(cell) - 0.23 - 0.54 * seed.xy;
  float rad = 0.035 + 0.13 * seed.z * seed.z;
  float aa = max(0.004, 0.6 * length(fwidth(cell)));
  float d = length(q);
  float body = 1.0 - smoothstep(rad - aa, rad + aa, d);
  float rim = 1.0 - smoothstep(0.0, aa + 0.24 * rad, abs(d - rad));
  float glint = 1.0 - smoothstep(0.0, aa + 0.45 * rad, length(q + vec2(0.37, -0.42) * rad));
  float keep = step(0.73, fract(seed.x * 42.1 + seed.y * 7.3)) * (1.0 - smoothstep(0.07, 0.31, aa));
  return vec2(body, 0.66 * rim * smoothstep(-rad, rad, q.x - q.y) + glint) * keep;
}

vec3 jelly(vec3 n, vec3 view, vec3 r, float face, float hem) {
  vec3 ray = refract(-view, n, 0.735);
  float distance = mix(0.28, 1.0, smoothstep(0.02, 0.16, vDepth));
  float path = distance * (0.2 + 0.8 * face);
  vec3 dye = uCloth ? vec3(0.98, 5.2, 4.2) : vec3(0.69, 5.4, 5.5);
  vec3 through = exp(-dye * (path + 0.18 * hem));
  float back = smoothstep(0.02, 0.34, dot(ray.xy, vec2(-0.42, 0.93)));
  vec3 col = through * (0.55 + 1.34 * back + 0.35 * (1.0 - face));
  col += vec3(0.37, 0.009, 0.026) * (1.0 - path) + vec3(0.44, 0.055, 0.008) * back;
  vec2 p = vRest.xy + vRest.z * vec2(0.33, 0.18);
  vec2 air = pockets(p + ray.xy * 0.006, 91.0) + 0.45 * pockets(p + ray.xy * 0.022, 146.0);
  col = col * (1.0 - air.x * 0.37) + air.y * vec3(0.62, 0.27, 0.21);
  vec3 spec = room(r, 3.95);
  float fresnel = pow(1.0 - face, 3.6);
  float wet = glint(r, vec3(-0.66, 0.72, 0.48), 66.0) + 0.65 * glint(r, vec3(0.7, 0.15, -0.31), 40.0);
  col += spec * spec * (0.13 + fresnel * 0.64) + 0.26 * pow(spec, vec3(8.0)) + wet * 0.79;
  col += 0.54 * fresnel + binding() * vec3(0.28, 0.05, 0.04);
  return col;
}`;
