import { finishes } from "./finishes.js";
import { FADE } from "./look.js";
import { SPAN } from "./imaging.js";
import { FADE_W } from "./stage.js";
import { areaChange } from "./strain.js";

const VARYINGS = `
varying vec3 vNormal, vEye, vRest, vCorner;
varying float vMask, vDepth, vStrain;
`;

export const vertexShader = `
${VARYINGS}
uniform float uLift;
uniform int uMode;
attribute vec4 color, slopeX, slopeY;
#include <skinning_pars_vertex>
void main() {
  #include <beginnormal_vertex>
  #include <skinbase_vertex>
  #include <skinnormal_vertex>
  #include <begin_vertex>
  #include <skinning_vertex>
  vStrain = 0.0;
  if (uMode == STRESS) {
    ${areaChange}
  }
  #include <project_vertex>
  vRest = position;
  vDepth = transformed.z;
  vNormal = normalMatrix * objectNormal;
  vEye = -mvPosition.xyz;
  vMask = color.r;
  int corner = gl_VertexID % 3;
  vCorner = vec3(corner == 0, corner == 1, corner == 2);
  vec4 nearer = projectionMatrix * (mvPosition + vec4(0.0, 0.0, uLift, 0.0));
  gl_Position.z = nearer.z / nearer.w * gl_Position.w;
}`;

export const fragmentShader = `
${VARYINGS}
uniform int uMode;
uniform bool uCloth, uCup;
uniform float uTime, uFlash, uHeatScale, uMotion;
uniform vec2 uSpeed;
uniform vec4 uFade;
uniform sampler2D uHeat, uMap, uNoise;
const float mapScale = ${1000 / SPAN};

float sensorNoise() {
  return texture2D(uNoise, gl_FragCoord.xy / 256.0).r - 0.5;
}

vec3 variation(vec2 p) {
  vec3 broad = texture2D(uNoise, p * 0.14).rgb;
  vec3 fine = texture2D(uNoise, p * 0.53 + broad.rg * 0.012).gbr;
  vec3 small = texture2D(uNoise, p * 1.6).brg;
  return 0.54 * broad + 0.31 * fine + 0.15 * small - 0.5;
}

vec3 infrared(float t) {
  vec3 col = mix(vec3(0.01, 0.005, 0.065), vec3(0.19, 0.015, 0.54), smoothstep(0.01, 0.22, t));
  col = mix(col, vec3(0.62, 0.01, 0.59), smoothstep(0.15, 0.40, t));
  col = mix(col, vec3(0.94, 0.12, 0.28), smoothstep(0.33, 0.56, t));
  col = mix(col, vec3(1.0, 0.54, 0.035), smoothstep(0.51, 0.72, t));
  col = mix(col, vec3(1.0, 0.94, 0.26), smoothstep(0.66, 0.88, t));
  return mix(col, vec3(1.0, 1.0, 0.99), smoothstep(0.82, 1.0, t));
}

float touch() {
  return texture2D(uHeat, vRest.xy * uHeatScale + 0.5).r;
}

vec3 thermal(float hem) {
  vec2 p = vRest.xy;
  vec3 noise = variation(p + vRest.z * vec2(0.47, 0.29));
  float warm = texture2D(uMap, 0.5 + (p + noise.gb * 0.012) * mapScale, 0.85).r;
  float outer = smoothstep(0.095, 0.16, abs(p.x));
  float depth = smoothstep(0.04, 0.15, vRest.z);
  float t = 0.7 + 0.61 * warm - 0.18 * outer - 0.29 * depth + 0.34 * noise.r;
  t += 0.25 * (1.0 - vMask);
  if (uCloth) {
    float contact = smoothstep(0.085, 0.17, vRest.z + noise.g * 0.024);
    float edge = uCup ? 1.0 - smoothstep(0.08, 0.6, vMask) : 1.0;
    t = 0.18 + 0.23 * warm + 0.32 * contact - 0.14 * outer - 0.07 * edge - 0.05 * hem + 0.23 * noise.g;
  }
  float speed = mix(uSpeed.y, uSpeed.x, smoothstep(-0.03, 0.03, vRest.x));
  float impact = uFlash * (1.0 - smoothstep(0.0, 0.095, length(p * vec2(0.88, 1.5))));
  t += (0.23 + 0.15 * noise.b) * speed * depth + 0.27 * impact;
  t += (1.0 - t) * touch() * 0.93;
  return infrared(t + sensorNoise() * 0.027);
}

vec3 wire(float face, float light, float hem) {
  vec3 dx = dFdx(vCorner), dy = dFdy(vCorner);
  vec3 altitude = inversesqrt(max(dx * dx + dy * dy, vec3(1e-8)));
  vec3 edges = 1.0 - smoothstep(vec3(0.0), vec3(0.93), vCorner * altitude);
  edges *= smoothstep(vec3(0.5), vec3(4.5), altitude);
  float line = max(edges.x, max(edges.y, edges.z));
  vec3 clay = uCloth ? vec3(1.0, 0.54, 0.21) : vec3(0.74, 0.83, 0.91);
  vec3 ink = uCloth ? vec3(0.34, 0.105, 0.035) : vec3(0.06, 0.095, 0.135);
  vec3 col = mix(clay, ink, 0.88 * line) * (0.24 + 0.81 * light) * (1.0 - 0.24 * hem);
  return col + 0.15 * pow(1.0 - face, 3.0);
}

vec3 radiograph(float hem) {
  vec2 p = (gl_FragCoord.xy - uFade.xy) * (${FADE_W} / uFade.z);
  vec3 noise = variation(p);
  vec2 uv = 0.5 + (p + noise.gb * 0.0019) * mapScale;
  vec2 fine = texture2D(uMap, uv, 0.22).rg;
  vec2 broad = texture2D(uMap, uv, 2.7).rg;
  float organs = mix(fine.r, broad.r, 0.4);
  float tissue = smoothstep(0.0, 0.16, vDepth);
  float bone = mix(fine.g, broad.g, 0.13) * (1.0 + 0.66 * noise.g + 0.18 * sensorNoise());
  float density = organs * 1.06 + bone * (0.64 - 0.63 * organs) + 0.145 * tissue;
  if (uCloth) density += 0.032 + 0.059 * hem;
  density += 0.112 * noise.r + 0.044 * sensorNoise();
  return vec3(0.91, 0.97, 1.0) * density;
}

${finishes}

vec3 stress(float face, float light, float hem) {
  float strain = abs(vStrain);
  vec3 base = uCloth ? vec3(0.48, 0.57, 0.67) : vec3(0.85, 0.9, 0.95);
  vec3 hot = mix(vec3(1.0, 0.77, 0.155), vec3(0.98, 0.075, 0.035), smoothstep(0.04, 0.22, strain));
  vec3 cold = mix(vec3(0.1, 0.8, 1.0), vec3(0.08, 0.19, 0.96), smoothstep(0.04, 0.22, strain));
  vec3 map = mix(base, vStrain < 0.0 ? cold : hot, smoothstep(0.005, 0.08, strain));
  float bands = strain * 20.0, aa = max(0.008, fwidth(bands));
  float contour = 1.0 - smoothstep(0.0, aa, abs(fract(bands + 0.5) - 0.5));
  contour *= smoothstep(0.5, 0.95, bands) * (1.0 - smoothstep(0.24, 0.68, aa));
  contour *= 1.0 - smoothstep(4.0, 6.0, bands);
  return map * (0.39 + 0.63 * light - 0.15 * contour - 0.2 * hem) + 0.14 * pow(1.0 - face, 3.0);
}

vec3 touchHeat(vec3 r, float face, float light, float hem) {
  vec2 p = vRest.xy * 145.0;
  vec2 size = vec2(1.0, 1.73205);
  vec2 a = mod(p, size) - 0.5 * size;
  vec2 b = mod(p + 0.5 * size, size) - 0.5 * size;
  vec2 q = dot(a, a) < dot(b, b) ? a : b;
  float d = max(abs(q.x), dot(abs(q), vec2(0.5, 0.866025)));
  float aa = min(0.27, 0.56 * length(fwidth(p)));
  float tile = 1.0 - smoothstep(0.45 - aa, 0.45 + aa, d);
  vec3 cool = uCloth ? vec3(0.077, 0.135, 0.18) : vec3(0.19, 0.29, 0.35);
  cool *= 0.15 + 0.9 * light;
  cool += vec3(0.41, 0.76, 0.94) * (0.31 * hem + pow(1.0 - face, 3.0));
  cool += 0.23 * glint(r, vec3(-0.6, 0.86, 0.4), 7.0);
  cool *= 0.68 + 0.32 * tile;
  float t = texture2D(uHeat, (p - q) * (uHeatScale / 145.0) + 0.5).r;
  vec2 uv = vRest.xy * uHeatScale + 0.5;
  vec2 spread = vec2(0.018, 0.0);
  float glow = 0.25 * (texture2D(uHeat, uv - spread).r + texture2D(uHeat, uv + spread).r
                     + texture2D(uHeat, uv - spread.yx).r + texture2D(uHeat, uv + spread.yx).r);
  vec3 hot = mix(vec3(0.84, 0.012, 0.065), vec3(1.0, 0.35, 0.014), smoothstep(0.09, 0.58, t));
  hot = mix(hot, vec3(1.0, 0.96, 0.58), smoothstep(0.51, 1.0, t));
  return mix(cool, hot, tile * smoothstep(0.0, 0.3, t)) + vec3(0.65, 0.085, 0.004) * sqrt(glow);
}

void main() {
  vec3 n = normalize(vNormal), view = normalize(vEye), r = reflect(-view, n);
  float face = clamp(dot(n, view), 0.0, 1.0);
  float light = 0.5 + 0.5 * dot(n, normalize(vec3(-0.65, 0.82, 0.68)));
  float hem = uCup ? 1.0 - smoothstep(0.17, 0.28, vMask) : (uCloth ? 1.0 : 0.0);
  vec3 col;
  if (uMode == THERMAL) col = thermal(hem);
  else if (uMode == MESH) col = wire(face, light, hem);
  else if (uMode == XRAY) col = radiograph(hem);
  else if (uMode == METAL) col = metal(n, view, face, hem);
  else if (uMode == BUBBLE) col = soap(r, face, hem);
  else if (uMode == JELLY) col = jelly(n, view, r, face, hem);
  else if (uMode == STRESS) col = stress(face, light, hem);
  else col = touchHeat(r, face, light, hem);
  float contact = uCloth || uMode == THERMAL || uMode == XRAY ? 1.0 : mix(0.48, 1.0, vMask);
  gl_FragColor = vec4(clamp(col * contact, 0.0, 1.0), 1.0);
  ${FADE}
}`;
