const TAU = 2 * Math.PI, BOINK_GAP = 0.10, BELL_GAP = 0.36;
const BOINK_HZ = 259, BELL_HZ = 1850, FULL_HIT = 1.1, FULL_SWING = 15;
const button = document.getElementById("sound");
let context, spring, bell, nextBoink, nextBell;

function sample(seconds, wave) {
  const rate = context.sampleRate;
  const buffer = context.createBuffer(1, Math.ceil(rate * seconds), rate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i++) {
    const t = i / rate;
    data[i] = wave(t) * Math.min(1, t / 0.002, (seconds - t) / 0.012);
  }
  return buffer;
}

function rubber() {
  const step = TAU / context.sampleRate;
  let body = 0, twang = 0;
  return sample(0.54, (t) => {
    const bounce = Math.cos(TAU * (7 * t + 4 * t * t) + 1.25) * Math.exp(-6.1 * t);
    const rise = 1 - Math.exp(-17 * t);
    const hz = BOINK_HZ - 84 * (1 - rise) + 118 * bounce;
    body += step * hz;
    twang += step * (2.28 * hz + 309 * bounce);
    // Bring in the brighter tone on the rebound to keep the contact soft.
    const note = 0.85 * Math.sin(body + 0.35 * Math.sin(body)) + 0.41 * rise * Math.sin(twang);
    return note * (1 - Math.exp(-163 * t)) * Math.exp(-5.2 * t);
  });
}

function brass(t) {
  const phase = TAU * BELL_HZ * t;
  // Two close pitches let the rim beat softly as the higher partials fade.
  const rim = Math.sin(phase) + 0.38 * Math.sin(phase * 1.006);
  const ping = 0.47 * Math.sin(phase * 2.65) + 0.33 * Math.sin(phase * 4.46);
  return rim * Math.exp(-8 * t) + ping * Math.exp(-20 * t) + 0.46 * Math.sin(phase * 1.52) * Math.exp(-13 * t);
}

function play(buffer, gain, variation) {
  const voice = context.createBufferSource(), level = context.createGain();
  voice.buffer = buffer;
  voice.playbackRate.value = 1 + (Math.random() - 0.5) * variation;
  level.gain.value = gain;
  voice.connect(level).connect(context.destination);
  voice.start();
}

export function playBoink(speed) {
  if (context?.state !== "running" || document.hidden || context.currentTime < nextBoink) return;
  nextBoink = context.currentTime + BOINK_GAP;
  play(spring, 0.08 + 0.20 * Math.min(1, speed / FULL_HIT), 0.12);
}

export function ringBell(spin) {
  if (context?.state !== "running" || document.hidden || context.currentTime < nextBell) return;
  nextBell = context.currentTime + BELL_GAP;
  play(bell, 0.025 + 0.037 * Math.min(1, spin / FULL_SWING), 0.014);
}

function mute() {
  context?.close().catch(() => {});
  context = null;
  button.setAttribute("aria-pressed", "false");
  button.title = "Turn sound on";
}

button.hidden = !window.AudioContext;
button.addEventListener("click", () => {
  if (context) return mute();
  try {
    const audio = new AudioContext();
    context = audio;
    audio.resume().catch(() => { if (context === audio) mute(); });
    spring ??= rubber();
    bell ??= sample(0.61, brass);
    nextBoink = nextBell = 0;
    button.setAttribute("aria-pressed", "true");
    button.title = "Mute sound";
  } catch {
    mute();
    button.hidden = true;
  }
});
