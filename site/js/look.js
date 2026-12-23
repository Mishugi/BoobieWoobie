// Skin and fabric materials: standard three.js materials with detail code added to their shaders.
import * as THREE from "three";
import { CHRISTMAS, OFF, fade } from "./stage.js";

const LOOK = {
  skin: { color: 0xa56a55, roughness: 0.5, sheen: 0.22, sheenColor: 0xffc6a7, sheenRoughness: 0.62 },
  fabric: { name: "fabric", color: 0xa00821, roughness: 0.61, sheen: 0.68, sheenColor: 0xff7686, sheenRoughness: 0.56 },
  velvet: { name: "fabric", color: 0x8c0019, roughness: 0.76, sheen: 1, sheenColor: 0xff7986, sheenRoughness: 0.47 },
};
// The side bands run behind the mass, so they get almost no lift, or they would show through it.
const CUP_LIFT = 0.0025, CORD_LIFT = 0.008, BAND_LIFT = 0.0015;
// Same as TRIM_RANGE in model/booboink/bikini.py, as GLSL floats.
const TRIM_RANGE = ["0.02", "0.04"];

// Skin detail from 3D noise on the rest position, so it needs no image files and sticks to the skin as it moves.
// The noise is a small repeating texture, where computing it per pixel made phones lag. It is a flat texture
// read as a stack of layers, not a 3D one: an iPad showed a 3D texture with mipmaps as static and then lost its
// graphics altogether.
const NOISE_SIZE = 256, NOISE_SHIFT = "37.0, 17.0";
function noiseTexture() {
  const data = new Uint8Array(NOISE_SIZE ** 2 * 4);
  for (let i = 0, seed = 12345; i < data.length; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    data[i] = seed >>> 24;
  }
  const texture = new THREE.DataTexture(data, NOISE_SIZE, NOISE_SIZE);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}
let noise = null;

export function noiseMap() {
  return noise ??= noiseTexture();
}

// Shared by every material: the noise lookup, and a bump from a height in metres that does not depend on resolution.
const DETAIL = `
varying vec3 vRest;
varying vec2 vCloth;
varying vec3 vTrim;
uniform sampler2D uNoise;
// Each layer in depth is the same picture moved sideways by NOISE_SHIFT, and two layers are blended. textureGrad,
// because the jump from one layer to the next would otherwise pick the smallest mipmap along the seam.
vec4 lattice(vec3 p) {
  float layer = floor(p.z);
  vec2 here = (p.xy + layer * vec2(${NOISE_SHIFT})) / ${NOISE_SIZE}.0, next = vec2(${NOISE_SHIFT}) / ${NOISE_SIZE}.0;
  vec2 dx = dFdx(p.xy) / ${NOISE_SIZE}.0, dy = dFdy(p.xy) / ${NOISE_SIZE}.0;
  return mix(textureGrad(uNoise, here, dx, dy), textureGrad(uNoise, here + next, dx, dy), p.z - layer);
}
float hash13(vec3 p) { p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
float spots(vec3 p, float keep, float radius) {
  vec3 i = floor(p), c = 0.25 + 0.5 * vec3(hash13(i + 1.7), hash13(i + 5.3), hash13(i + 9.1));
  float size = radius * (0.5 + 0.5 * hash13(i + 2.1));
  return step(keep, hash13(i + 3.3)) * (1.0 - smoothstep(0.15 * size, size, length(fract(p) - c)));
}
vec3 bumped(vec3 n, float height, float strength) {
  vec3 px = dFdx(-vViewPosition), py = dFdy(-vViewPosition);
  vec3 sx = normalize(px), sy = normalize(py), r1 = cross(sy, n), r2 = cross(n, sx);
  float det = dot(sx, r1);
  vec3 slope = dFdx(height) / length(px) * r1 + dFdy(height) / length(py) * r2;
  return normalize(abs(det) * n - sign(det) * strength * slope);
}`;
// Blend the stitches and ribs into the base cloth before the spacing falls below a pixel.
const CUP_COLOR = `
float edge = vTrim.r * ${TRIM_RANGE[0]}, low = vTrim.g * ${TRIM_RANGE[1]};
vec2 uv = vec2(vCloth.x, 1.0 - vCloth.y);
float aa = clamp(fwidth(edge), 0.0001, 0.0018);
float hem = 1.0 - smoothstep(0.0046, 0.0056, edge);
float seam = 1.0 - smoothstep(0.00015, 0.0007 + 0.4 * aa, abs(edge - 0.0053));
float along = low < edge + 0.0003 ? uv.x : uv.y * 1.1;
float dash = smoothstep(-0.8, -0.1, cos(along * 2250.0));
float thread = (1.0 - smoothstep(0.00010, 0.00036 + 0.4 * aa, abs(edge - 0.0038)))
             * mix(dash, 0.60, smoothstep(0.00065, 0.0016, fwidth(along)));
vec2 fibre = texture2D(uNoise, uv * vec2(8.0, 3.5)).rg - 0.5;
float wale = dot(uv, vec2(6400.0, 420.0));
float rib = cos(wale + fibre.g) * (1.0 - smoothstep(1.3, 2.9, fwidth(wale)));
diffuseColor.rgb *= 1.0 - 0.11 * hem - 0.22 * seam + 0.025 * rib + 0.22 * fibre.r;
diffuseColor.rgb += vec3(0.16, 0.018, 0.024) * thread;
float groove = 1.0 - smoothstep(0.00015, 0.00085, abs(edge - 0.0053));
float clothHeight = 0.000028 * fibre.g - 0.000105 * groove;
float strength = 1.0 - smoothstep(0.0006, 0.0018, aa);`;
const VELVET = `
vec2 pile = texture2D(uNoise, uv * vec2(2.8, 1.3)).rg - 0.5;
float nap = lattice(vRest * 115.0 + pile.g * 0.18).b - 0.5;
float grain = texture2D(uNoise, uv * vec2(15.0, 8.0)).b - 0.5;
float grazing = max(0.0, 1.0 - abs(dot(normalize(vNormal), normalize(vViewPosition))));
float stroke = smoothstep(-0.4, 0.9, normalize(vNormal).y + 0.27 * nap);
float binding = 1.0 - smoothstep(0.005, 0.013, edge);
float shade = 1.0 - 0.48 * binding * smoothstep(edge, edge + 0.006, low);
diffuseColor.rgb *= (0.59 + 0.65 * stroke + 0.17 * nap + 0.17 * grain) * shade;
diffuseColor.rgb += vec3(0.33, 0.007, 0.025) * pow(grazing, 1.85) * (1.0 + 0.27 * nap + 0.29 * grain);
clothHeight += 0.000018 * grain;
`;
const CORD_COLOR = `
float braid = dot(vRest, vec3(3200.0, 3600.0, 1900.0)) + vCloth.y * 12.566;
float strength = 1.0 - smoothstep(1.6, 3.2, fwidth(braid));
float twist = sin(braid);
diffuseColor.rgb *= 0.89 + 0.055 * twist * strength;
float clothHeight = 0.000032 * twist;`;
const SKIN_COLOR = `
float tone = 0.58 * lattice(vRest * 34.0).r + 0.42 * lattice(vRest.yzx * 96.0 + 5.0).g;
float grain = 0.55 * lattice(vRest.yzx * 280.0 + 11.0).r + 0.45 * lattice(vRest.zxy * 640.0 + 23.0).g;
float freckles = 0.34 * spots(vRest * 135.0, 0.68, 0.21) + 0.63 * spots(vRest * 54.0, 0.84, 0.12);
diffuseColor.rgb *= mix(vec3(1.05, 0.88, 0.85), vec3(0.96, 1.08, 1.09), tone) * (0.93 + 0.14 * grain);
diffuseColor.rgb *= 1.0 - vec3(0.58, 0.75, 0.82) * freckles;
#ifdef USE_COLOR
  diffuseColor.rgb *= pow(vec3(vColor.r), vec3(0.82, 1.13, 1.25)) / max(vColor.r, 0.001);
#endif`;
const SKIN_ROUGHNESS = "roughnessFactor += 0.15 * (grain - 0.5) + 0.06 * (tone - 0.5);";
const SKIN_PORES = `
vec3 pores = lattice(vRest * 1850.0).rgb - 0.5;
normal = normalize(normal + 0.085 * pores);`;
// Approximate light scattering in skin by softening the transition into shade more for red than blue.
const SKIN_LIGHT = THREE.ShaderChunk.lights_physical_pars_fragment.replace(
  "reflectedLight.directDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );",
  `vec3 width = vec3(0.54, 0.32, 0.26);
   vec3 falloff = max(width - abs(dot(geometryNormal, directLight.direction)), 0.0);
   vec3 soft = dotNL + 0.25 * falloff * falloff / width;
   reflectedLight.directDiffuse += directLight.color * soft * BRDF_Lambert(material.diffuseColor);`);
const CLOTH_BUMP = "normal = bumped(normal, clothHeight, strength);";

// The figure fades out toward the edges of the picture: the last line of every shader multiplies the colour, and
// with it how much of the backdrop shows through, by 1 inside an ellipse falling to 0 at its rim (uFade, set by
// the stage). A rest-space torso border feather keeps the open ribcage edges soft even when uFade widens for
// larger bust sizes, while keeping the protruding breasts and cups 100% opaque.
export const FADE = OFF.has("fade") ? "" : `{
  float _edge = 1.0 - smoothstep(0.70, 1.0, length((gl_FragCoord.xy - uFade.xy) / uFade.zw));
  float _bustKeep = smoothstep(0.042, 0.070, vRest.z);
  float _rimY = (1.0 - smoothstep(-0.088, -0.134, vRest.y)) * (1.0 - smoothstep(0.118, 0.164, vRest.y));
  float _rimX = 1.0 - smoothstep(0.140, 0.160, abs(vRest.x));
  gl_FragColor *= _edge * mix(_rimY * _rimX, 1.0, _bustKeep);
}`;

// Finishes a standard material: the edge fade, and the detail code when there is any. trim: the mesh carries cup
// trim distances in its colour attribute. lift: metres the surface is drawn closer in depth only, so skin that
// bulges up around cloth cannot cover it.
function finished(material, detail) {
  const { color = "", roughness = "", normal = "", trim = false, lift = 0 } = detail ?? {};
  // three.js shares one compiled program between materials whose onBeforeCompile source is the same text.
  material.customProgramCacheKey = () => (detail ? color + lift : "plain");
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uFade = fade;
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nuniform vec4 uFade;" + (detail ? "\n" + DETAIL : "\nvarying vec3 vRest;"))
      .replace("#include <dithering_fragment>", "#include <dithering_fragment>\n" + FADE);
    if (!detail) {
      shader.vertexShader = shader.vertexShader
        .replace("#include <common>", "#include <common>\nvarying vec3 vRest;")
        .replace("#include <begin_vertex>", "#include <begin_vertex>\nvRest = position;");
      return;
    }
    if (color === SKIN_COLOR) {
      shader.fragmentShader = shader.fragmentShader.replace("#include <lights_physical_pars_fragment>", SKIN_LIGHT);
    }
    shader.uniforms.uNoise = { value: noiseMap() };
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vRest;\nvarying vec2 vCloth;\nvarying vec3 vTrim;"
        + (trim ? "\nattribute vec4 color;" : ""))
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvRest = position;\nvCloth = uv;\nvTrim = "
        + (trim ? "color.rgb;" : "vec3(0.0);"))
      .replace("#include <project_vertex>", "#include <project_vertex>\n"
        + `vec4 nearer = projectionMatrix * (mvPosition + vec4(0.0, 0.0, ${lift.toFixed(4)}, 0.0));\n`
        + "gl_Position.z = nearer.z / nearer.w * gl_Position.w;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <color_fragment>", "#include <color_fragment>\n" + color)
      .replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\n" + roughness)
      .replace("#include <normal_fragment_maps>", "#include <normal_fragment_maps>\n" + normal);
  };
  return material;
}

// The material before it is finished: without its sheen layer under ?off=sheen.
function base(look, more) {
  if (!OFF.has("sheen")) return new THREE.MeshPhysicalMaterial({ ...look, ...more });
  const { sheen, sheenColor, sheenRoughness, ...rest } = look;
  return new THREE.MeshStandardMaterial({ ...rest, ...more });
}

// Keep the exported fabric name in Studio so the other looks can use the same depth offsets.
export function surface(mesh) {
  if (mesh.material.name !== "fabric") return { fabric: false, cup: false, lift: 0 };
  const cup = Boolean(mesh.geometry.attributes.color);
  return { fabric: true, cup, lift: cup ? CUP_LIFT : mesh.name === "bands" ? BAND_LIFT : CORD_LIFT };
}

// Under ?off=shader every mesh gets its material with no detail code and no noise texture.
export function materialFor(mesh) {
  const { fabric, cup, lift } = surface(mesh);
  const attributes = mesh.geometry.attributes, plain = OFF.has("shader");
  if (!fabric) {
    const skin = base(LOOK.skin, { vertexColors: Boolean(attributes.color) && !plain });
    return finished(skin, plain ? null : { color: SKIN_COLOR, roughness: SKIN_ROUGHNESS, normal: SKIN_PORES });
  }
  const cloth = CHRISTMAS ? CUP_COLOR + VELVET : CUP_COLOR;
  const detail = { color: cup ? cloth : CORD_COLOR, normal: CLOTH_BUMP, trim: cup, lift };
  // A cup is one face with a rim, not a closed shape: it has to cast its shadow from both sides.
  const outfit = CHRISTMAS ? LOOK.velvet : LOOK.fabric;
  return finished(base(outfit, cup ? { shadowSide: THREE.DoubleSide } : {}), plain ? null : detail);
}
