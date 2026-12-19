/**
 * GarryFit AI — Loud, Crisp Athletic Sound Engine (Android APK + Mobile Web)
 *
 * Uses multi-harmonic Web Audio API synthesis (unlocked on first user gesture)
 * with an automatic in-memory PCM WAV `<audio>` fallback so sounds play reliably
 * even inside Android WebView and across phone speakers from 6+ feet away.
 */

let audioCtx = null;
let unlocked = false;
let enabled = true;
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

/**
 * Unlocks Web Audio on Android Chrome / WebView / iOS Safari during a user tap.
 */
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

/**
 * Builds a tiny PCM WAV data URI for fallback playback via HTMLAudioElement.
 */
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
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, dataSize, true);

  for (let i = 0; i < numSamples; i++) {
    const t = i / sampleRate;
    const env = Math.exp(-t * 14) * Math.min(1, t / 0.008);
    const sample = (Math.sin(2 * Math.PI * freq * t) * 0.72 + Math.sin(2 * Math.PI * freq * 2 * t) * 0.28) * gain * env;
    const s = Math.max(-1, Math.min(1, sample));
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

/**
 * Core loud, crisp multi-harmonic note using Web Audio (or WAV fallback).
 */
function playNote({ freq = 660, duration = 0.14, type = 'triangle', volume = 0.42, harmonic = true, delay = 0 } = {}) {
  if (!enabled) return;
  const ctx = getCtx();
  if (!ctx) {
    setTimeout(() => playWavFallback(freq, duration, Math.min(1, volume * 2)), delay * 1000);
    return;
  }

  const trigger = () => {
    try {
      const startAt = ctx.currentTime + delay;

      // Primary oscillator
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

      // Subtle bright upper octave harmonic so it cuts through phone speakers
      if (harmonic) {
        const osc2 = ctx.createOscillator();
        const gain2 = ctx.createGain();
        osc2.type = 'sine';
        osc2.frequency.setValueAtTime(freq * 2, startAt);
        gain2.gain.setValueAtTime(0.001, startAt);
        gain2.gain.linearRampToValueAtTime(volume * 0.28, startAt + 0.01);
        gain2.gain.exponentialRampToValueAtTime(0.0008, startAt + duration * 0.75);
        osc2.connect(gain2);
        gain2.connect(ctx.destination);
        osc2.start(startAt);
        osc2.stop(startAt + duration + 0.02);
      }
    } catch {
      playWavFallback(freq, duration, 0.9);
    }
  };

  if (ctx.state === 'suspended') {
    ctx.resume().then(trigger).catch(() => playWavFallback(freq, duration, 0.9));
  } else {
    trigger();
  }
}

/* ---------------- Public Sound Effects ---------------- */

/** Subtle crisp tap sound for UI buttons, tabs, steppers & presets. */
export function playTap() {
  playNote({ freq: 520, duration: 0.045, type: 'sine', volume: 0.14, harmonic: false });
}

/** Punchy gym-timer countdown beep (3, 2, 1). */
export function playCountdownTick() {
  playNote({ freq: 523.25, duration: 0.14, type: 'triangle', volume: 0.42 });
}

/** Energetic double-chime "GO!" horn when live workout begins. */
export function playGoHorn() {
  playNote({ freq: 783.99, duration: 0.15, type: 'triangle', volume: 0.46, delay: 0 });
  playNote({ freq: 1046.5, duration: 0.28, type: 'triangle', volume: 0.5, delay: 0.11 });
}

/** Bright, loud rep-counted chime (pitch rises gently as progress nears goal). */
export function playRepPing(count = 1, target = 10) {
  const ratio = target > 0 ? Math.min(1, count / target) : ((count % 10) / 10);
  const baseFreq = 620 + ratio * 260;
  playNote({ freq: baseFreq, duration: 0.15, type: 'triangle', volume: 0.46 });
}

/** Uplifting 2-note flourish for halfway or every 10 reps in Free Count. */
export function playMilestone() {
  playNote({ freq: 659.25, duration: 0.16, type: 'triangle', volume: 0.48, delay: 0 });
  playNote({ freq: 987.77, duration: 0.28, type: 'triangle', volume: 0.5, delay: 0.1 });
}

/** Celebratory ascending 4-note major chord fanfare on completing target / PR! */
export function playVictoryFanfare() {
  playNote({ freq: 523.25, duration: 0.16, type: 'triangle', volume: 0.48, delay: 0 });
  playNote({ freq: 659.25, duration: 0.16, type: 'triangle', volume: 0.48, delay: 0.1 });
  playNote({ freq: 783.99, duration: 0.18, type: 'triangle', volume: 0.5, delay: 0.2 });
  playNote({ freq: 1046.5, duration: 0.42, type: 'triangle', volume: 0.54, delay: 0.31 });
}

/** Soft descending chime on Reset / Stop. */
export function playStopChime() {
  playNote({ freq: 480, duration: 0.11, type: 'sine', volume: 0.26, harmonic: false, delay: 0 });
  playNote({ freq: 360, duration: 0.16, type: 'sine', volume: 0.24, harmonic: false, delay: 0.08 });
}

/** Test chime button so user can verify phone speaker volume immediately. */
export function playTestSound() {
  unlockAudio();
  playRepPing(5, 10);
  setTimeout(() => playMilestone(), 240);
}
