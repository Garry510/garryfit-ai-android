/**
 * GarryFit AI — Complete Interactive Workout Sound Pack (Zero External Audio Files)
 *
 * Pure multi-harmonic Web Audio API synthesis + PCM WAV fallback so EVERY sound
 * works reliably inside Android WebView, mobile Chrome/Safari, and offline!
 *
 * Includes:
 * - Counting chimes (musical rising scale per rep)
 * - Depth-reached soft cue (lets you know AI saw the bottom of your rep eyes-free!)
 * - Half-completion uplifting power cue + mini cheer
 * - Final-stretch ("3 left / last one") hype cue
 * - Hold-timer metronome tick (Plank / Wall Sit)
 * - Realistic synthesized crowd cheer & applause on Target Complete / PR / Routine Done
 * - Gentle posture warning double-boop (rate-limited)
 * - Rest timer ticks & boxing-bell "Rest Over!"
 * - Sparkly badge unlock chime & save confirmation tone
 * - Escalating 3-2-1 countdown & GO! horn
 */

let audioCtx = null;
let unlocked = false;
let enabled = true;
let lastWarnMs = 0;
const wavCache = new Map();

export function setSoundEnabled(flag) {
  enabled = Boolean(flag);
}

export function isSoundEnabled() {
  return enabled;
}

function getCtx() {
  if (typeof window === 'undefined') return null;
  if (!audioCtx) {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (AudioCtx) {
      try {
        audioCtx = new AudioCtx();
      } catch {
        return null;
      }
    }
  }
  return audioCtx;
}

export function unlockAudio() {
  const ctx = getCtx();
  if (!ctx) return;
  try {
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    if (!unlocked) {
      const silentBuf = ctx.createBuffer(1, 1, 22050);
      const src = ctx.createBufferSource();
      src.buffer = silentBuf;
      src.connect(ctx.destination);
      src.start(0);
      unlocked = true;
    }
  } catch { /* ignore */ }
}

function makeWavDataUri(freq, durationSec = 0.14, gain = 0.65) {
  const key = `${freq}_${durationSec}_${gain}`;
  if (wavCache.has(key)) return wavCache.get(key);
  const sampleRate = 16000;
  const numSamples = Math.max(1, Math.floor(sampleRate * durationSec));
  const dataSize = numSamples * 2;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);
  const writeStr = (off, str) => {
    for (let i = 0; i < str.length; i++) view.setUint8(off + i, str.charCodeAt(i));
  };
  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, dataSize, true);
  for (let i = 0; i < numSamples; i++) {
    const t = i / sampleRate;
    const env = Math.exp(-t * 14) * Math.min(1, t / 0.008);
    const s = Math.max(-1, Math.min(1, (Math.sin(2 * Math.PI * freq * t) * 0.72 + Math.sin(4 * Math.PI * freq * t) * 0.28) * gain * env));
    view.setInt16(44 + i * 2, s * 32767, true);
  }
  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  const uri = `data:audio/wav;base64,${btoa(binary)}`;
  wavCache.set(key, uri);
  return uri;
}

function playWavFallback(freq, durationSec = 0.14, volume = 0.9) {
  try {
    const audio = new Audio(makeWavDataUri(freq, durationSec, 0.75));
    audio.volume = volume;
    audio.play().catch(() => {});
  } catch { /* ignore */ }
}

function runWithCtx(fn, fallbackFreq = 660) {
  if (!enabled) return;
  const ctx = getCtx();
  if (!ctx) {
    playWavFallback(fallbackFreq, 0.14, 0.85);
    return;
  }
  if (ctx.state === 'suspended') {
    ctx.resume().then(() => fn(ctx)).catch(() => playWavFallback(fallbackFreq, 0.14, 0.85));
  } else {
    try {
      fn(ctx);
    } catch {
      playWavFallback(fallbackFreq, 0.14, 0.85);
    }
  }
}

function scheduleNote(ctx, { freq = 660, duration = 0.15, type = 'triangle', volume = 0.42, harmonic = true, delay = 0 } = {}) {
  const startAt = ctx.currentTime + delay;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, startAt);
  gain.gain.setValueAtTime(0.001, startAt);
  gain.gain.linearRampToValueAtTime(volume, startAt + 0.012);
  gain.gain.exponentialRampToValueAtTime(0.0008, startAt + duration);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(startAt);
  osc.stop(startAt + duration + 0.02);

  if (harmonic) {
    const osc2 = ctx.createOscillator();
    const gain2 = ctx.createGain();
    osc2.type = 'sine';
    osc2.frequency.setValueAtTime(freq * 2, startAt);
    gain2.gain.setValueAtTime(0.001, startAt);
    gain2.gain.linearRampToValueAtTime(volume * 0.28, startAt + 0.01);
    gain2.gain.exponentialRampToValueAtTime(0.0008, startAt + duration * 0.78);
    osc2.connect(gain2);
    gain2.connect(ctx.destination);
    osc2.start(startAt);
    osc2.stop(startAt + duration + 0.02);
  }
}

function playNote(opts = {}) {
  runWithCtx((ctx) => scheduleNote(ctx, opts), opts.freq || 660);
}

/**
 * Create a reusable filtered noise burst buffer (used for applause & crowd cheer).
 */
function createNoiseBuffer(ctx, durationSec) {
  const len = Math.max(1, Math.floor(ctx.sampleRate * durationSec));
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buf.getChannelData(0);
  // Warm pink-ish noise
  let b0 = 0, b1 = 0, b2 = 0;
  for (let i = 0; i < len; i++) {
    const white = Math.random() * 2 - 1;
    b0 = 0.997 * b0 + white * 0.029;
    b1 = 0.985 * b1 + white * 0.032;
    b2 = 0.950 * b2 + white * 0.048;
    data[i] = (b0 + b1 + b2 + white * 0.18) * 1.4;
  }
  return buf;
}

/* ---------------- Public Sound Effects ---------------- */

/** Subtle crisp tap sound for UI buttons, tabs, steppers & presets. */
export function playTap() {
  playNote({ freq: 540, duration: 0.045, type: 'sine', volume: 0.13, harmonic: false });
}

/** Soft confirmation chime for saving Profile, Routine, or Backup. */
export function playSaveSuccess() {
  runWithCtx((ctx) => {
    scheduleNote(ctx, { freq: 587.33, duration: 0.11, type: 'sine', volume: 0.28, harmonic: false, delay: 0 });
    scheduleNote(ctx, { freq: 880, duration: 0.18, type: 'sine', volume: 0.3, harmonic: false, delay: 0.08 });
  }, 880);
}

/** Escalating gym-timer countdown beep (3 -> 2 -> 1). */
export function playCountdownTick(step = 3) {
  const freq = step === 1 ? 659.25 : step === 2 ? 587.33 : 493.88;
  playNote({ freq, duration: 0.15, type: 'triangle', volume: 0.44 });
}

/** Energetic boxing-bell / double-horn GO! sound. */
export function playGoHorn() {
  runWithCtx((ctx) => {
    scheduleNote(ctx, { freq: 783.99, duration: 0.16, type: 'triangle', volume: 0.48, delay: 0 });
    scheduleNote(ctx, { freq: 1046.5, duration: 0.32, type: 'triangle', volume: 0.54, delay: 0.11 });
    scheduleNote(ctx, { freq: 1318.5, duration: 0.24, type: 'sine', volume: 0.24, harmonic: false, delay: 0.11 });
  }, 1046);
}

/** Soft low depth-reached tick so users hear eyes-free that bottom depth registered. */
export function playDepthTick() {
  playNote({ freq: 392, duration: 0.06, type: 'sine', volume: 0.18, harmonic: false });
}

/** Gentle rate-limited double-boop when posture warning appears. */
export function playFormWarning() {
  const now = Date.now();
  if (now - lastWarnMs < 2600) return;
  lastWarnMs = now;
  runWithCtx((ctx) => {
    scheduleNote(ctx, { freq: 290, duration: 0.09, type: 'triangle', volume: 0.22, harmonic: false, delay: 0 });
    scheduleNote(ctx, { freq: 245, duration: 0.12, type: 'triangle', volume: 0.22, harmonic: false, delay: 0.11 });
  }, 260);
}

/** Crisp rising pentatonic rep-counted bell chime! */
export function playRepPing(count = 1, target = 10) {
  const scale = [523.25, 587.33, 659.25, 783.99, 880, 1046.5, 1174.66];
  const ratio = target > 0 ? Math.min(1, count / target) : ((count - 1) % scale.length) / (scale.length - 1);
  const idx = Math.min(scale.length - 1, Math.floor(ratio * (scale.length - 1)));
  playNote({ freq: scale[idx], duration: 0.16, type: 'triangle', volume: 0.48 });
}

/** Soft second-by-second metronome tick for hold exercises (Plank / Wall Sit). */
export function playHoldTick(sec = 1, target = 30) {
  const urgent = target > 0 && target - sec <= 5 && target - sec > 0;
  playNote({
    freq: urgent ? 880 : sec % 5 === 0 ? 698.46 : 480,
    duration: urgent ? 0.09 : 0.055,
    type: urgent ? 'triangle' : 'sine',
    volume: urgent ? 0.36 : sec % 5 === 0 ? 0.28 : 0.18,
    harmonic: sec % 5 === 0 || urgent
  });
}

/** Distinct uplifting HALF-COMPLETION sound (3-note rising power chord + mini cheer!). */
export function playHalfwayCue() {
  runWithCtx((ctx) => {
    scheduleNote(ctx, { freq: 523.25, duration: 0.14, type: 'triangle', volume: 0.46, delay: 0 });
    scheduleNote(ctx, { freq: 659.25, duration: 0.14, type: 'triangle', volume: 0.48, delay: 0.09 });
    scheduleNote(ctx, { freq: 987.77, duration: 0.34, type: 'triangle', volume: 0.52, delay: 0.18 });
    // Mini celebratory crowd burst underneath
    playNoiseCheer(ctx, { duration: 0.72, delay: 0.15, intensity: 0.24, claps: 8 });
  }, 988);
}

/** Energetic double-hit hype sound for "3 left" or "Last one!". */
export function playFinalStretch(isLast = false) {
  runWithCtx((ctx) => {
    if (isLast) {
      scheduleNote(ctx, { freq: 783.99, duration: 0.11, type: 'triangle', volume: 0.46, delay: 0 });
      scheduleNote(ctx, { freq: 1046.5, duration: 0.18, type: 'triangle', volume: 0.5, delay: 0.09 });
    } else {
      scheduleNote(ctx, { freq: 698.46, duration: 0.11, type: 'triangle', volume: 0.42, delay: 0 });
      scheduleNote(ctx, { freq: 880, duration: 0.18, type: 'triangle', volume: 0.46, delay: 0.09 });
    }
  }, 880);
}

/** Uplifting flourish every 10 reps in Free Count mode + short hype cheer. */
export function playMilestone() {
  runWithCtx((ctx) => {
    scheduleNote(ctx, { freq: 659.25, duration: 0.14, type: 'triangle', volume: 0.48, delay: 0 });
    scheduleNote(ctx, { freq: 880, duration: 0.16, type: 'triangle', volume: 0.5, delay: 0.09 });
    scheduleNote(ctx, { freq: 1174.66, duration: 0.28, type: 'triangle', volume: 0.52, delay: 0.18 });
    playNoiseCheer(ctx, { duration: 0.85, delay: 0.12, intensity: 0.26, claps: 10 });
  }, 1175);
}

/** Internal synthesized stadium crowd roar + multi-hand applause claps! */
function playNoiseCheer(ctx, { duration = 1.9, delay = 0, intensity = 0.34, claps = 22 } = {}) {
  const startAt = ctx.currentTime + delay;
  const buf = createNoiseBuffer(ctx, duration);

  // 1) Warm crowd roar swell (bandpass filtered noise)
  const crowd = ctx.createBufferSource();
  crowd.buffer = buf;
  const bp = ctx.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.setValueAtTime(1050, startAt);
  bp.frequency.linearRampToValueAtTime(1450, startAt + duration * 0.4);
  bp.frequency.linearRampToValueAtTime(900, startAt + duration);
  bp.Q.value = 0.85;

  const cGain = ctx.createGain();
  cGain.gain.setValueAtTime(0.001, startAt);
  cGain.gain.linearRampToValueAtTime(intensity, startAt + 0.18);
  cGain.gain.setValueAtTime(intensity * 0.92, startAt + duration * 0.55);
  cGain.gain.exponentialRampToValueAtTime(0.001, startAt + duration);

  crowd.connect(bp);
  bp.connect(cGain);
  cGain.connect(ctx.destination);
  crowd.start(startAt);
  crowd.stop(startAt + duration + 0.05);

  // 2) Scattered hand-clap transients for realistic applause texture
  const clapBuf = createNoiseBuffer(ctx, 0.06);
  for (let i = 0; i < claps; i++) {
    const offset = 0.05 + Math.random() * (duration - 0.22);
    const t = startAt + offset;
    const src = ctx.createBufferSource();
    src.buffer = clapBuf;
    const hp = ctx.createBiquadFilter();
    hp.type = 'bandpass';
    hp.frequency.value = 1500 + Math.random() * 1600;
    hp.Q.value = 1.6;
    const g = ctx.createGain();
    const peak = intensity * (0.28 + Math.random() * 0.32);
    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(peak, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.048);
    src.connect(hp);
    hp.connect(g);
    g.connect(ctx.destination);
    src.start(t);
    src.stop(t + 0.055);
  }
}

/** Epic stadium cheer + applause + major chord victory fanfare! */
export function playVictoryFanfare(isEpic = false) {
  runWithCtx((ctx) => {
    // Ascending celebratory fanfare
    scheduleNote(ctx, { freq: 523.25, duration: 0.16, type: 'triangle', volume: 0.5, delay: 0 });
    scheduleNote(ctx, { freq: 659.25, duration: 0.16, type: 'triangle', volume: 0.5, delay: 0.1 });
    scheduleNote(ctx, { freq: 783.99, duration: 0.18, type: 'triangle', volume: 0.52, delay: 0.2 });
    scheduleNote(ctx, { freq: 1046.5, duration: 0.46, type: 'triangle', volume: 0.58, delay: 0.31 });
    if (isEpic) {
      scheduleNote(ctx, { freq: 1318.5, duration: 0.55, type: 'triangle', volume: 0.42, delay: 0.39 });
      scheduleNote(ctx, { freq: 1567.98, duration: 0.62, type: 'sine', volume: 0.32, harmonic: false, delay: 0.48 });
    }
    // Warm crowd cheer & applause
    playNoiseCheer(ctx, {
      duration: isEpic ? 2.6 : 1.9,
      delay: 0.16,
      intensity: isEpic ? 0.38 : 0.32,
      claps: isEpic ? 30 : 20
    });
  }, 1046);
}

/** Sparkly ascending arpeggio for badge unlocks. */
export function playBadgeUnlock() {
  runWithCtx((ctx) => {
    [783.99, 987.77, 1174.66, 1567.98].forEach((f, i) => {
      scheduleNote(ctx, { freq: f, duration: 0.22, type: 'sine', volume: 0.34, harmonic: true, delay: i * 0.065 });
    });
  }, 1175);
}

/** Rest-timer countdown beep. */
export function playRestTick() {
  playNote({ freq: 620, duration: 0.09, type: 'triangle', volume: 0.36, harmonic: false });
}

/** Crisp double boxing-bell chime when rest timer finishes. */
export function playRestOver() {
  runWithCtx((ctx) => {
    scheduleNote(ctx, { freq: 1174.66, duration: 0.28, type: 'sine', volume: 0.45, harmonic: true, delay: 0 });
    scheduleNote(ctx, { freq: 1174.66, duration: 0.38, type: 'sine', volume: 0.48, harmonic: true, delay: 0.18 });
  }, 1175);
}

/** Soft descending chime on Reset / Stop. */
export function playStopChime() {
  runWithCtx((ctx) => {
    scheduleNote(ctx, { freq: 480, duration: 0.11, type: 'sine', volume: 0.26, harmonic: false, delay: 0 });
    scheduleNote(ctx, { freq: 360, duration: 0.16, type: 'sine', volume: 0.24, harmonic: false, delay: 0.08 });
  }, 360);
}

/** Quick test sequence: Rep chime + Halfway cue. */
export function playTestSound() {
  unlockAudio();
  playRepPing(5, 10);
  setTimeout(() => playHalfwayCue(), 260);
}

/** Test full victory crowd cheer & applause. */
export function playTestCheer() {
  unlockAudio();
  playVictoryFanfare(true);
}
