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

function scheduleNote(ctx, {
  freq = 660,
  glideFrom = null,
  glideSec = 0.045,
  duration = 0.16,
  type = 'sine',
  volume = 0.4,
  harmonic = true,
  delay = 0
} = {}) {
  const startAt = ctx.currentTime + delay;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  if (glideFrom && glideFrom > 0) {
    osc.frequency.setValueAtTime(glideFrom, startAt);
    osc.frequency.exponentialRampToValueAtTime(freq, startAt + Math.min(glideSec, duration * 0.6));
  } else {
    osc.frequency.setValueAtTime(freq, startAt);
  }
  gain.gain.setValueAtTime(0.001, startAt);
  gain.gain.linearRampToValueAtTime(volume, startAt + 0.015);
  gain.gain.exponentialRampToValueAtTime(0.0008, startAt + duration);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(startAt);
  osc.stop(startAt + duration + 0.03);

  // Subtle sitar / bansuri overtone shimmer (octave + soft fifth color)
  if (harmonic) {
    const osc2 = ctx.createOscillator();
    const gain2 = ctx.createGain();
    osc2.type = 'sine';
    osc2.frequency.setValueAtTime(freq * 2, startAt);
    gain2.gain.setValueAtTime(0.001, startAt);
    gain2.gain.linearRampToValueAtTime(volume * 0.24, startAt + 0.012);
    gain2.gain.exponentialRampToValueAtTime(0.0008, startAt + duration * 0.72);
    osc2.connect(gain2);
    gain2.connect(ctx.destination);
    osc2.start(startAt);
    osc2.stop(startAt + duration + 0.03);
  }
}

/** Warm, clean synthesized tabla membrane tap (zero harsh noise). */
function scheduleTabla(ctx, { freq = 190, dropTo = 95, duration = 0.14, volume = 0.36, delay = 0 } = {}) {
  const startAt = ctx.currentTime + delay;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(freq, startAt);
  osc.frequency.exponentialRampToValueAtTime(dropTo, startAt + duration * 0.75);
  gain.gain.setValueAtTime(0.001, startAt);
  gain.gain.linearRampToValueAtTime(volume, startAt + 0.008);
  gain.gain.exponentialRampToValueAtTime(0.0008, startAt + duration);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(startAt);
  osc.stop(startAt + duration + 0.02);
}

function playNote(opts = {}) {
  runWithCtx((ctx) => scheduleNote(ctx, opts), opts.freq || 660);
}

// Raag Bhupali (joyful, auspicious Indian pentatonic): Sa, Re, Ga, Pa, Dha, Sa', Re'
const SA = 523.25;
const RE = 587.33;
const GA = 659.25;
const MA_TIVRA = 739.99; // Raag Yaman sparkle accent
const PA = 783.99;
const DHA = 880.0;
const NI = 987.77;
const SA_HIGH = 1046.5;
const RE_HIGH = 1174.66;
const GA_HIGH = 1318.5;
const PA_HIGH = 1567.98;

/* ---------------- Public Indian-Tone Sound Effects ---------------- */

/** Delicate ghungroo / jal-tarang tap for UI buttons, tabs & steppers. */
export function playTap() {
  playNote({ freq: PA, glideFrom: PA * 0.96, duration: 0.06, type: 'sine', volume: 0.14, harmonic: false });
}

/** Sweet Sa → Ga → Pa confirmation chime for saving Profile, Routine, or Backup. */
export function playSaveSuccess() {
  runWithCtx((ctx) => {
    scheduleNote(ctx, { freq: SA, duration: 0.14, type: 'sine', volume: 0.28, delay: 0 });
    scheduleNote(ctx, { freq: GA, glideFrom: RE, duration: 0.15, type: 'sine', volume: 0.3, delay: 0.08 });
    scheduleNote(ctx, { freq: PA, duration: 0.26, type: 'sine', volume: 0.32, delay: 0.16 });
  }, PA);
}

/** Warm tabla countdown tap (3 -> 2 -> 1) rising Sa -> Re -> Ga. */
export function playCountdownTick(step = 3) {
  const note = step === 1 ? GA : step === 2 ? RE : SA;
  runWithCtx((ctx) => {
    scheduleTabla(ctx, { freq: 210 + (3 - step) * 28, dropTo: 110, duration: 0.14, volume: 0.38 });
    scheduleNote(ctx, { freq: note, glideFrom: note * 0.95, duration: 0.16, type: 'triangle', volume: 0.34, delay: 0.01 });
  }, note);
}

/** Auspicious GO! cue — warm tabla 'Dha' + rising Sa → Ga → Pa → Sa' bansuri flourish. */
export function playGoHorn() {
  runWithCtx((ctx) => {
    scheduleTabla(ctx, { freq: 185, dropTo: 78, duration: 0.24, volume: 0.44, delay: 0 });
    scheduleNote(ctx, { freq: SA, duration: 0.12, type: 'sine', volume: 0.34, delay: 0 });
    scheduleNote(ctx, { freq: GA, glideFrom: RE, duration: 0.13, type: 'sine', volume: 0.36, delay: 0.07 });
    scheduleNote(ctx, { freq: PA, glideFrom: GA, duration: 0.16, type: 'sine', volume: 0.38, delay: 0.14 });
    scheduleNote(ctx, { freq: SA_HIGH, glideFrom: PA, duration: 0.36, type: 'sine', volume: 0.44, delay: 0.22 });
  }, SA_HIGH);
}

/** Soft low tabla 'Ge' bass thump when bottom depth registers. */
export function playDepthTick() {
  runWithCtx((ctx) => {
    scheduleTabla(ctx, { freq: 155, dropTo: 72, duration: 0.11, volume: 0.28 });
  }, 155);
}

/** Gentle two-note descending meend (Ga → Re) when posture warning appears. */
export function playFormWarning() {
  const now = Date.now();
  if (now - lastWarnMs < 2600) return;
  lastWarnMs = now;
  runWithCtx((ctx) => {
    scheduleNote(ctx, { freq: GA * 0.5, duration: 0.12, type: 'sine', volume: 0.22, harmonic: false, delay: 0 });
    scheduleNote(ctx, { freq: RE * 0.5, glideFrom: GA * 0.5, duration: 0.16, type: 'sine', volume: 0.2, harmonic: false, delay: 0.1 });
  }, 294);
}

/** Graceful ascending Raag Bhupali rep chime with subtle flute glide (meend)! */
export function playRepPing(count = 1, target = 10) {
  const scale = [SA, RE, GA, PA, DHA, SA_HIGH, RE_HIGH];
  const ratio = target > 0 ? Math.min(1, count / target) : ((count - 1) % scale.length) / (scale.length - 1);
  const idx = Math.min(scale.length - 1, Math.floor(ratio * (scale.length - 1)));
  const freq = scale[idx];
  const prev = idx > 0 ? scale[idx - 1] : freq * 0.94;
  playNote({ freq, glideFrom: prev * 0.985, glideSec: 0.04, duration: 0.19, type: 'sine', volume: 0.42 });
}

/** Soft manjira/jal-tarang second tick for hold exercises (Plank / Wall Sit). */
export function playHoldTick(sec = 1, target = 30) {
  const urgent = target > 0 && target - sec <= 5 && target - sec > 0;
  playNote({
    freq: urgent ? SA_HIGH : sec % 5 === 0 ? PA : SA,
    duration: urgent ? 0.11 : 0.07,
    type: 'sine',
    volume: urgent ? 0.34 : sec % 5 === 0 ? 0.26 : 0.16,
    harmonic: sec % 5 === 0 || urgent
  });
}

/** Uplifting Indian Raag Bhupali HALF-COMPLETION flute phrase (Sa → Ga → Pa → Dha → Sa'). */
export function playHalfwayCue() {
  runWithCtx((ctx) => {
    scheduleTabla(ctx, { freq: 185, dropTo: 82, duration: 0.18, volume: 0.3, delay: 0 });
    scheduleNote(ctx, { freq: SA, duration: 0.14, type: 'sine', volume: 0.34, delay: 0 });
    scheduleNote(ctx, { freq: GA, glideFrom: RE, duration: 0.14, type: 'sine', volume: 0.36, delay: 0.08 });
    scheduleNote(ctx, { freq: PA, glideFrom: GA, duration: 0.16, type: 'sine', volume: 0.38, delay: 0.16 });
    scheduleNote(ctx, { freq: DHA, glideFrom: PA, duration: 0.16, type: 'sine', volume: 0.38, delay: 0.24 });
    scheduleNote(ctx, { freq: SA_HIGH, glideFrom: DHA, duration: 0.38, type: 'sine', volume: 0.42, delay: 0.32 });
  }, SA_HIGH);
}

/** Joyful double-note Indian taan for "3 left" or "Last one!". */
export function playFinalStretch(isLast = false) {
  runWithCtx((ctx) => {
    if (isLast) {
      scheduleNote(ctx, { freq: DHA, glideFrom: PA, duration: 0.13, type: 'sine', volume: 0.4, delay: 0 });
      scheduleNote(ctx, { freq: SA_HIGH, glideFrom: DHA, duration: 0.24, type: 'sine', volume: 0.44, delay: 0.09 });
    } else {
      scheduleNote(ctx, { freq: PA, glideFrom: GA, duration: 0.13, type: 'sine', volume: 0.38, delay: 0 });
      scheduleNote(ctx, { freq: DHA, glideFrom: PA, duration: 0.22, type: 'sine', volume: 0.42, delay: 0.09 });
    }
  }, SA_HIGH);
}

/** Sparkling Raag Yaman flourish every 10 reps in Free Count mode. */
export function playMilestone() {
  runWithCtx((ctx) => {
    scheduleTabla(ctx, { freq: 190, dropTo: 80, duration: 0.2, volume: 0.32, delay: 0 });
    scheduleNote(ctx, { freq: GA, duration: 0.13, type: 'sine', volume: 0.34, delay: 0 });
    scheduleNote(ctx, { freq: MA_TIVRA, glideFrom: GA, duration: 0.13, type: 'sine', volume: 0.36, delay: 0.08 });
    scheduleNote(ctx, { freq: DHA, glideFrom: MA_TIVRA, duration: 0.15, type: 'sine', volume: 0.38, delay: 0.16 });
    scheduleNote(ctx, { freq: NI, glideFrom: DHA, duration: 0.15, type: 'sine', volume: 0.38, delay: 0.24 });
    scheduleNote(ctx, { freq: SA_HIGH, glideFrom: NI, duration: 0.4, type: 'sine', volume: 0.44, delay: 0.32 });
  }, SA_HIGH);
}

/** Auspicious Indian Raag Bhupali celebration chord + gentle tanpura drone resolve! */
export function playVictoryFanfare(isEpic = false) {
  runWithCtx((ctx) => {
    // Soft celebratory tabla 'Dha' pulse
    scheduleTabla(ctx, { freq: 180, dropTo: 72, duration: 0.26, volume: 0.4, delay: 0 });
    if (isEpic) {
      scheduleTabla(ctx, { freq: 205, dropTo: 85, duration: 0.22, volume: 0.32, delay: 0.32 });
    }
    // Ascending Bhupali flute/sitar phrase
    scheduleNote(ctx, { freq: SA, duration: 0.18, type: 'sine', volume: 0.34, delay: 0 });
    scheduleNote(ctx, { freq: RE, glideFrom: SA, duration: 0.16, type: 'sine', volume: 0.35, delay: 0.09 });
    scheduleNote(ctx, { freq: GA, glideFrom: RE, duration: 0.18, type: 'sine', volume: 0.37, delay: 0.18 });
    scheduleNote(ctx, { freq: PA, glideFrom: GA, duration: 0.22, type: 'sine', volume: 0.4, delay: 0.27 });
    scheduleNote(ctx, { freq: DHA, glideFrom: PA, duration: 0.22, type: 'sine', volume: 0.4, delay: 0.36 });
    scheduleNote(ctx, { freq: SA_HIGH, glideFrom: DHA, duration: 0.62, type: 'sine', volume: 0.44, delay: 0.45 });
    // Warm tanpura-style Sa + Pa drone chord underneath
    scheduleNote(ctx, { freq: SA * 0.5, duration: 0.95, type: 'sine', volume: 0.22, harmonic: false, delay: 0.36 });
    scheduleNote(ctx, { freq: PA * 0.5, duration: 0.9, type: 'sine', volume: 0.18, harmonic: false, delay: 0.42 });
    if (isEpic) {
      scheduleNote(ctx, { freq: GA_HIGH, glideFrom: RE_HIGH, duration: 0.46, type: 'sine', volume: 0.28, harmonic: false, delay: 0.58 });
      scheduleNote(ctx, { freq: PA_HIGH, glideFrom: GA_HIGH, duration: 0.62, type: 'sine', volume: 0.26, harmonic: false, delay: 0.7 });
    }
  }, SA_HIGH);
}

/** Sparkling ghungroo / jal-tarang cascade for badge unlocks. */
export function playBadgeUnlock() {
  runWithCtx((ctx) => {
    [GA, PA, DHA, SA_HIGH, RE_HIGH].forEach((f, i) => {
      scheduleNote(ctx, { freq: f, glideFrom: i > 0 ? f * 0.95 : null, duration: 0.24, type: 'sine', volume: 0.34, harmonic: true, delay: i * 0.068 });
    });
  }, SA_HIGH);
}

/** Soft warm tabla rest-timer countdown tick. */
export function playRestTick() {
  runWithCtx((ctx) => {
    scheduleTabla(ctx, { freq: 210, dropTo: 105, duration: 0.12, volume: 0.32 });
    scheduleNote(ctx, { freq: PA, duration: 0.09, type: 'sine', volume: 0.24, harmonic: false });
  }, PA);
}

/** Auspicious double temple-bell chime when rest timer finishes. */
export function playRestOver() {
  runWithCtx((ctx) => {
    scheduleNote(ctx, { freq: PA, duration: 0.32, type: 'sine', volume: 0.4, harmonic: true, delay: 0 });
    scheduleNote(ctx, { freq: SA_HIGH, glideFrom: PA, duration: 0.48, type: 'sine', volume: 0.44, harmonic: true, delay: 0.18 });
  }, SA_HIGH);
}

/** Gentle descending Pa → Ga → Sa resolve on Reset / Stop. */
export function playStopChime() {
  runWithCtx((ctx) => {
    scheduleNote(ctx, { freq: PA, duration: 0.14, type: 'sine', volume: 0.24, harmonic: false, delay: 0 });
    scheduleNote(ctx, { freq: GA, glideFrom: PA, duration: 0.15, type: 'sine', volume: 0.22, harmonic: false, delay: 0.09 });
    scheduleNote(ctx, { freq: SA, glideFrom: GA, duration: 0.22, type: 'sine', volume: 0.2, harmonic: false, delay: 0.18 });
  }, SA);
}

/** Quick test sequence: Rep chime + Raag Bhupali halfway phrase. */
export function playTestSound() {
  unlockAudio();
  playRepPing(5, 10);
  setTimeout(() => playHalfwayCue(), 280);
}

/** Test full Indian Raag Bhupali victory fanfare & tanpura resolve. */
export function playTestCheer() {
  unlockAudio();
  playVictoryFanfare(true);
}
