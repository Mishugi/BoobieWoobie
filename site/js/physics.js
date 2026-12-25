// The jiggle: one damped spring per breast with a softer tip on it, a soft contact between the two, and the bone
// pose that shows it.
import * as THREE from "three";

const FREQ_HZ = 2.0, DAMPING = 0.12, MAX_TRAVEL = 0.035, OVERTRAVEL = 1.3, DEPTH_GAIN = 0.5, PRESS_IN = 0.008;
// The second mass is a little faster and more damped, so the two fall out of step.
const FREQ_SPREAD = 0.06, DAMPING_SPREAD = 0.1;
const CONTACT_GAP = 0.015, CONTACT_STIFFNESS = 150, CONTACT_SOFT = 0.012, CONTACT_DRAG = 30, CONTACT_MAX = 0.022;
// BREAST_RADIUS is BREAST_RX in model/booboink/body.py.
const BREAST_RADIUS = 0.078, SQUASH = 0.8;
const SWING = 2.5, SLIDE = 0.85, SUBSTEP_HZ = 240;
// A boink is the two masses hitting each other: it counts when their overlap passes BOINK_PRESS, and not again
// until they have parted. It is a hard one when they close faster than BOINK_HARD, in metres per second.
const BOINK_PRESS = 0.003, BOINK_HARD = 0.7;
// A jiggle is one bounce of the pair that the user caused: a mass moving faster than JIGGLE_SPEED has turned, so
// that it now goes against the way it went at its last turn. A hand shakes a phone in loops, so a mass swings
// round without ever stopping: the turn is what counts, not a stop. A slow tilt never gets that fast. A mass
// that stays under JIGGLE_REST for JIGGLE_STILL seconds has come to rest and starts afresh; the instant it
// spends there while turning back is shorter. For JIGGLE_GAP seconds after a jiggle nothing counts, so the second
// mass belongs to the same one. The next also needs a new push, a drag or the phone's pull changing by more than
// JIGGLE_PUSH, so the bounces that die out on a phone held still count nothing.
const JIGGLE_SPEED = 0.2, JIGGLE_REST = 0.06, JIGGLE_STILL = 0.2, JIGGLE_GAP = 0.3, JIGGLE_PUSH = 2.5;
// Each mass has a softer tip: a lighter mass on a faster spring that rides on the main one. It sags further under
// a steady pull, goes further than the main mass at the end of a swing and rings on after it has stopped. It feels
// TIP_GAIN of what moves the main mass and never pushes back, so boinks and jiggles count as they did without it.
// TIP_SWING leans the tip the way it has moved, in radians per metre.
const TIP_FREQ_HZ = 3.3, TIP_DAMPING = 0.2, TIP_GAIN = 0.6, TIP_TRAVEL = 0.012, TIP_SWING = 4;
const TIP_W = 2 * Math.PI * TIP_FREQ_HZ;
// Same as BONES in model/booboink/rig.py.
const BONES = ["breast_L", "breast_R"], TIPS = ["tip_L", "tip_R"];

const MIN_SIZE = 1.0, MAX_SIZE = 1.6, SIZE_DAMP = 12;
const SIZE_SHIFT_X = 0.015, SIZE_SHIFT_Z = 0.015, SIZE_IMPULSE = 0.14;
const SAG_DROP = 0.028, SAG_PITCH = 0.055, SAG_SPLAY = 0.014, SAG_TIP_DROP = 0.014, SAG_STRETCH = 0.09;
const MIN_JIGGLE = 1.0, MAX_JIGGLE = 2.0, JIGGLE_DAMP = 10, JIGGLE_IMPULSE = 0.09, MAX_NUDGE_SPEED = 1.65;

// Input writes drive, the acceleration on both masses, and calls nudge for a drag.
export const drive = new THREE.Vector3();
export const springs = [];

const force = new THREE.Vector3(), apart = new THREE.Vector3(), offset = new THREE.Vector3();
const lag = new THREE.Vector3(), sizeShift = new THREE.Vector3();
const poseTravel = new THREE.Vector3(), tipTravel = new THREE.Vector3();
const swing = new THREE.Quaternion(), back = new THREE.Quaternion(), euler = new THREE.Euler();
let restGap = 0, press = 0, parted = true, heard = () => {};
let sinceJiggle = JIGGLE_GAP, pushed = false, felt = () => {};
let targetSize = 1, currentSize = 1;
let targetJiggle = 1, currentJiggle = 1;
const driveAtJiggle = new THREE.Vector3(), shift = new THREE.Vector3();

export function setSize(scale) {
  targetSize = THREE.MathUtils.clamp(Number(scale) || 1, MIN_SIZE, MAX_SIZE);
}

export function getSize() {
  return currentSize;
}

export function setJiggle(level) {
  targetJiggle = THREE.MathUtils.clamp(Number(level) || 1, MIN_JIGGLE, MAX_JIGGLE);
}

export function getJiggle() {
  return currentJiggle;
}

// fn(hard, speed) receives the closing speed in metres per second.
export function onBoink(fn) {
  heard = fn;
}

export function attach(model) {
  BONES.forEach((name, i) => {
    const bone = model.getObjectByName(name);
    // which of the bone's own axes point sideways (for squash) and vertically (for gravity sag elongation)
    const world = bone.getWorldQuaternion(new THREE.Quaternion());
    const along = (axis) => new THREE.Vector3().setComponent(axis, 1).applyQuaternion(world);
    const side = [0, 1, 2].sort((p, q) => Math.abs(along(q).x) - Math.abs(along(p).x))[0];
    const up = [0, 1, 2].filter((a) => a !== side).sort((p, q) => Math.abs(along(q).y) - Math.abs(along(p).y))[0];
    const tip = model.getObjectByName(TIPS[i]);
    const centre = bone.getWorldPosition(new THREE.Vector3());
    springs.push({ bone, restP: bone.position.clone(), restQ: bone.quaternion.clone(), side, up,
                   sign: Math.sign(centre.x) || (i === 0 ? 1 : -1),
                   tip, tipP: tip.position.clone(), tipQ: tip.quaternion.clone(), tipToLocal: world.clone().invert(),
                   y: new THREE.Vector3(), u: new THREE.Vector3(),
                   toLocal: bone.parent.getWorldQuaternion(new THREE.Quaternion()).invert(),
                   centre,
                   x: new THREE.Vector3(), v: new THREE.Vector3(), heading: new THREE.Vector3(), slow: 0,
                   w: 2 * Math.PI * FREQ_HZ * (1 + FREQ_SPREAD * i), zeta: DAMPING * (1 + DAMPING_SPREAD * i) });
  });
  restGap = springs[0].centre.distanceTo(springs[1].centre);
}

// fn() is called once for each jiggle.
export function onJiggle(fn) {
  felt = fn;
}

// A finger moving one mass: adds to its velocity, in metres per second.
export function nudge(spring, vx, vy, vz = 0) {
  const j = currentJiggle - 1;
  const gain = 1 + 0.35 * j;
  spring.v.x += vx * gain;
  spring.v.y += vy * gain;
  spring.v.z += vz * gain;
  spring.v.clampLength(0, MAX_NUDGE_SPEED * (1 + 0.25 * j));
  pushed = true;
}

export function advance(dt) {
  const prevSize = currentSize;
  const prevJiggle = currentJiggle;
  currentSize = THREE.MathUtils.damp(currentSize, targetSize, SIZE_DAMP, dt);
  currentJiggle = THREE.MathUtils.damp(currentJiggle, targetJiggle, JIGGLE_DAMP, dt);
  const deltaSize = currentSize - prevSize;
  const deltaJiggle = currentJiggle - prevJiggle;
  if (Math.abs(deltaSize) > 1e-5) {
    for (const s of springs) {
      s.v.y -= deltaSize * SIZE_IMPULSE / Math.max(dt, 1e-3);
      s.v.z += deltaSize * SIZE_IMPULSE * 0.5 / Math.max(dt, 1e-3);
    }
  }
  if (Math.abs(deltaJiggle) > 1e-5) {
    for (const s of springs) {
      s.v.y -= deltaJiggle * JIGGLE_IMPULSE / Math.max(dt, 1e-3);
      s.u.y -= deltaJiggle * JIGGLE_IMPULSE * 0.8 / Math.max(dt, 1e-3);
    }
  }
  const n = Math.max(1, Math.round(dt * SUBSTEP_HZ));
  for (let i = 0; i < n; i++) step(dt / n);
  pose();
}

function step(dt) {
  // j in [0, 1]: higher j makes the mass heavier, looser, slower-oscillating, and richer in secondary flesh wave.
  const j = currentJiggle - 1;
  const freqScale = Math.pow(currentSize, -0.35) * (1 - 0.30 * j);
  const dampScale = 1 - 0.44 * j;
  const travelScale = Math.pow(currentSize, 0.45) * (1 + 0.50 * j);
  const maxTravel = MAX_TRAVEL * travelScale;
  const depthGain = DEPTH_GAIN * (1 + 0.45 * j);
  const pressIn = PRESS_IN * (1 + 0.55 * j);
  const tipFreqScale = Math.pow(currentSize, -0.35) * (1 - 0.34 * j);
  const tipDamp = TIP_DAMPING * (1 - 0.48 * j);
  const tipGain = TIP_GAIN * (1 + 0.72 * j);
  const tipMaxTravel = TIP_TRAVEL * Math.pow(currentSize, 0.45) * (1 + 0.82 * j);

  const push = contact();
  if (press === 0) parted = true;
  else if (parted && press > BOINK_PRESS) {
    parted = false;
    const speed = Math.max(0, -closing());
    heard(speed > BOINK_HARD, speed);
  }
  springs.forEach((s, i) => {
    const w = s.w * freqScale;
    const zeta = s.zeta * dampScale;
    force.copy(drive);
    force.z *= depthGain;
    const stretch = 1 + (s.x.length() / maxTravel) ** 2;
    force.addScaledVector(s.x, -w * w * stretch).addScaledVector(s.v, -2 * zeta * w);
    force.addScaledVector(apart, i === 0 ? push : -push);
    // the tip, seen from the main mass: it lags behind whatever moves that mass apart from the drive
    const tipW = TIP_W * tipFreqScale;
    lag.copy(drive);
    lag.z *= depthGain;
    lag.sub(force).multiplyScalar(tipGain);
    const tipStretch = 1 + 0.5 * (s.y.length() / tipMaxTravel) ** 2;
    lag.addScaledVector(s.y, -tipW * tipW * tipStretch).addScaledVector(s.u, -2 * tipDamp * tipW);
    s.u.addScaledVector(lag, dt);
    s.y.addScaledVector(s.u, dt).clampLength(0, tipMaxTravel);
    s.v.addScaledVector(force, dt);
    s.x.addScaledVector(s.v, dt);
    s.x.clampLength(0, OVERTRAVEL * maxTravel);
    // the ribcage is behind it: the mass can swing out freely but only press in a little
    if (s.x.z < -pressIn) {
      s.x.z = -pressIn;
      s.v.z = Math.max(s.v.z, 0);
    }
  });
  settle();
  jiggle(dt);
}

function jiggle(dt) {
  let turned = false;
  for (const s of springs) {
    const speed = s.v.length();
    s.slow = speed < JIGGLE_REST ? s.slow + dt : 0;
    if (s.slow > JIGGLE_STILL) s.heading.set(0, 0, 0);
    else if (speed > JIGGLE_SPEED) {
      if (s.heading.lengthSq() === 0) s.heading.copy(s.v);
      else if (s.heading.dot(s.v) < 0) {
        s.heading.copy(s.v);
        turned = true;
      }
    }
  }
  sinceJiggle += dt;
  if (shift.copy(drive).sub(driveAtJiggle).lengthSq() > JIGGLE_PUSH * JIGGLE_PUSH) pushed = true;
  if (!turned || !pushed || sinceJiggle < JIGGLE_GAP) return;
  sinceJiggle = 0;
  pushed = false;
  driveAtJiggle.copy(drive);
  felt();
}

// Points apart from the second mass to the first and returns the distance between them.
function separate() {
  const [a, b] = springs;
  const gap = apart.copy(a.centre).add(a.x).sub(b.centre).sub(b.x).length();
  apart.divideScalar(gap);
  return gap;
}

// How fast the gap between the two grows, along apart: negative while they close.
function closing() {
  return springs[0].v.dot(apart) - springs[1].v.dot(apart);
}

function contactGap() {
  return THREE.MathUtils.clamp(CONTACT_GAP - (currentSize - 1) * 0.022, 0.004, 0.032);
}

function contactMax() {
  return CONTACT_MAX * (1 + 0.35 * (currentJiggle - 1));
}

// Soft contact between the two masses. They touch once they have closed CONTACT_GAP from rest; past that, press is
// how far they overlap, and they push apart with a force that grows with it. Drag acts both ways while they touch,
// because flesh absorbs the hit: without it they bounce off each other like rubber balls.
// The overlap is not a wall: pose() shows it as each mass squashed sideways.
function contact() {
  press = 0;
  if (springs.length < 2) return 0;
  press = Math.max(0, restGap - contactGap() - separate());
  if (press === 0) return 0;
  const j = currentJiggle - 1;
  const stiffness = CONTACT_STIFFNESS * (1 - 0.28 * j);
  const soft = CONTACT_SOFT * (1 + 0.35 * j);
  const drag = CONTACT_DRAG * (1 - 0.15 * j);
  return (stiffness * press * (1 + (press / soft) ** 2) - drag * closing()) / 2;
}

// Behind the soft contact: flesh only gives so much, so the overlap stops at contactMax() and they move together.
function settle() {
  if (springs.length < 2) return;
  const [a, b] = springs;
  const limit = restGap - contactGap() - contactMax(), gap = separate();
  if (gap >= limit) return;
  a.x.addScaledVector(apart, (limit - gap) / 2);
  b.x.addScaledVector(apart, (gap - limit) / 2);
  const speed = closing();
  if (speed < 0) {
    a.v.addScaledVector(apart, -speed / 2);
    b.v.addScaledVector(apart, speed / 2);
  }
}

function pose() {
  // each mass narrows by its share of the overlap, a little exaggerated so it reads, and keeps its volume by
  // growing forward and up; larger sizes and softer/fattier jiggle also add natural gravity sag, teardrop tip droop,
  // and dynamic volume-preserving squash & stretch during motion.
  const j = currentJiggle - 1;
  const radius = BREAST_RADIUS * currentSize;
  const squashGain = SQUASH * (1 + 0.52 * j);
  const narrow = Math.max(0.72, 1 - squashGain * Math.min(press, contactMax()) / radius);
  const grow = 1 / Math.sqrt(narrow);
  const dSize = Math.max(0, currentSize - 1);
  // Softer fatty tissue rests slightly heavier even at 100% size, scaling smoothly with size.
  const sag = dSize * (1 + 0.65 * dSize) + 0.16 * j * (1 + 0.45 * dSize);
  const sagStretch = 1 + sag * SAG_STRETCH;
  const swingGain = SWING * (1 + 0.28 * j);
  const slideGain = SLIDE * (1 + 0.18 * j);
  const tipSwingGain = TIP_SWING * (1 + 0.58 * j);
  const flexGain = 1.6 + 2.6 * j;

  for (const s of springs) {
    sizeShift.set(
      s.sign * dSize * SIZE_SHIFT_X,
      -sag * SAG_DROP,
      dSize * SIZE_SHIFT_Z,
    );
    offset.copy(s.x).multiplyScalar(slideGain).add(sizeShift).applyQuaternion(s.toLocal);
    s.bone.position.copy(s.restP).add(offset);
    poseTravel.copy(s.x);
    poseTravel.x += s.sign * sag * SAG_SPLAY;
    poseTravel.y -= sag * SAG_PITCH;
    lean(s.bone, poseTravel, swingGain, s.toLocal, s.restQ);

    // Dynamic volume-preserving soft-flesh squash & stretch from vertical bounce and inertia:
    // dropping stretches slightly along vertical axis; rebounding compresses vertically and plumps wider/fuller.
    const dynY = THREE.MathUtils.clamp(-(s.x.y + 0.04 * s.v.y) * flexGain, -0.10, 0.11);
    const stretchUp = 1 + dynY;
    const plumpSide = 1 / Math.sqrt(stretchUp);

    s.bone.scale
      .setScalar(grow * currentSize * plumpSide)
      .setComponent(s.up, grow * currentSize * sagStretch * stretchUp)
      .setComponent(s.side, narrow * currentSize * plumpSide);
    tipTravel.copy(s.y);
    tipTravel.y -= sag * SAG_TIP_DROP;
    s.tip.position.copy(s.tipP).add(offset.copy(tipTravel).applyQuaternion(s.tipToLocal));
    lean(s.tip, tipTravel, tipSwingGain, s.tipToLocal, s.tipQ);
  }
}

// Turns a bone the way it has moved: by gain radians per metre of travel, about the axes of the picture.
function lean(bone, travel, gain, toLocal, restQ) {
  swing.setFromEuler(euler.set(-travel.y * gain, travel.x * gain, 0));
  bone.quaternion.copy(toLocal).multiply(swing).multiply(back.copy(toLocal).invert()).multiply(restQ);
}
