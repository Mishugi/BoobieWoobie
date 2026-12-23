import * as THREE from "three";

// Five joint weights sum to one, so the four differences from the first joint describe the whole rig.
const CHANNELS = 4;

export function strainGeometry(geometry) {
  const { position, normal, skinIndex, skinWeight } = geometry.attributes;
  const count = position.count;
  const index = geometry.index.array;
  const weights = new Float32Array(count * CHANNELS);
  const areas = new Float32Array(count);
  const x = new Float32Array(weights.length), y = new Float32Array(weights.length);
  const a = new THREE.Vector3(), ab = new THREE.Vector3(), ac = new THREE.Vector3(), n = new THREE.Vector3();
  const slope = new THREE.Vector3(), sum = new Float32Array(3 * count);
  for (let i = 0; i < count; i++) {
    for (let j = 0; j < skinIndex.itemSize; j++) {
      const joint = skinIndex.getComponent(i, j);
      if (joint > 0) weights[i * CHANNELS + joint - 1] = skinWeight.getComponent(i, j);
    }
  }
  for (let k = 0; k < CHANNELS; k++) {
    sum.fill(0);
    // Area weighting keeps narrow triangles along the trim from dominating the average.
    for (let i = 0; i < index.length; i += 3) {
      const u = index[i], v = index[i + 1], w = index[i + 2];
      a.fromBufferAttribute(position, u);
      ab.fromBufferAttribute(position, v).sub(a);
      ac.fromBufferAttribute(position, w).sub(a);
      const area = n.crossVectors(ab, ac).length();
      if (area < 1e-12) continue;
      const base = weights[CHANNELS * u + k];
      slope.copy(ab).multiplyScalar(weights[CHANNELS * w + k] - base);
      slope.addScaledVector(ac, base - weights[CHANNELS * v + k]);
      slope.crossVectors(n, slope).multiplyScalar(1 / area);
      for (let j = i; j < i + 3; j++) {
        const p = index[j];
        if (k === 0) areas[p] += area;
        sum[3 * p] += slope.x;
        sum[3 * p + 1] += slope.y;
        sum[3 * p + 2] += slope.z;
      }
    }
    for (let i = 0; i < count; i++) {
      n.fromBufferAttribute(normal, i).normalize();
      if (Math.abs(n.y) > 0.9) ab.set(1, 0, 0);
      else ab.set(0, 1, 0);
      ab.cross(n).normalize();
      ac.crossVectors(n, ab);
      slope.fromArray(sum, 3 * i).multiplyScalar(1 / (areas[i] || 1));
      x[CHANNELS * i + k] = ab.dot(slope);
      y[CHANNELS * i + k] = ac.dot(slope);
    }
  }
  // Give the new attributes their own vertex array, sharing Studio's index and vertex buffers.
  const result = new THREE.BufferGeometry().setIndex(geometry.index);
  result.attributes = { ...geometry.attributes };
  result.setAttribute("slopeX", new THREE.BufferAttribute(x, CHANNELS));
  result.setAttribute("slopeY", new THREE.BufferAttribute(y, CHANNELS));
  return result;
}

// Differentiate the same skinning transform as the vertex shader along two unit tangents.
export const areaChange = `
vec3 N = normalize(normal);
vec3 T = normalize(cross(abs(N.y) > 0.9 ? vec3(1,0,0) : vec3(0,1,0), N));
vec3 B = cross(N, T);
vec4 origin = getBoneMatrix(0.0) * skinVertex;
mat4 offsets = bindMatrixInverse * mat4(
  getBoneMatrix(1.0) * skinVertex - origin, getBoneMatrix(2.0) * skinVertex - origin,
  getBoneMatrix(3.0) * skinVertex - origin, getBoneMatrix(4.0) * skinVertex - origin);
vec3 du = mat3(skinMatrix) * T + (offsets * slopeX).xyz;
vec3 dv = mat3(skinMatrix) * B + (offsets * slopeY).xyz;
vStrain = length(cross(du, dv)) - 1.0;`;
