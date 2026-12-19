/**
 * GarryFit AI — Pose Detection & Skeleton Overlay
 * Uses MediaPipe Pose Landmarker (via jsDelivr CDN) for real-time,
 * 100% browser-local body landmark detection. No video leaves your device.
 */

export const LM = {
  NOSE: 0,
  LEFT_SHOULDER: 11,
  RIGHT_SHOULDER: 12,
  LEFT_ELBOW: 13,
  RIGHT_ELBOW: 14,
  LEFT_WRIST: 15,
  RIGHT_WRIST: 16,
  LEFT_HIP: 23,
  RIGHT_HIP: 24,
  LEFT_KNEE: 25,
  RIGHT_KNEE: 26,
  LEFT_ANKLE: 27,
  RIGHT_ANKLE: 28
};

export const POSE_CONNECTIONS = [
  [LM.LEFT_SHOULDER, LM.RIGHT_SHOULDER],
  [LM.LEFT_SHOULDER, LM.LEFT_ELBOW],
  [LM.LEFT_ELBOW, LM.LEFT_WRIST],
  [LM.RIGHT_SHOULDER, LM.RIGHT_ELBOW],
  [LM.RIGHT_ELBOW, LM.RIGHT_WRIST],
  [LM.LEFT_SHOULDER, LM.LEFT_HIP],
  [LM.RIGHT_SHOULDER, LM.RIGHT_HIP],
  [LM.LEFT_HIP, LM.RIGHT_HIP],
  [LM.LEFT_HIP, LM.LEFT_KNEE],
  [LM.LEFT_KNEE, LM.LEFT_ANKLE],
  [LM.RIGHT_HIP, LM.RIGHT_KNEE],
  [LM.RIGHT_KNEE, LM.RIGHT_ANKLE]
];

let poseLandmarker = null;
let loadingPromise = null;

export const MEDIAPIPE_MODEL_CACHE = 'garryfit-ai-model-v2';
export const MEDIAPIPE_ASSETS = {
  bundle: 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.18/vision_bundle.mjs',
  wasmBase: 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.18/wasm',
  model: 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_full/float16/1/pose_landmarker_full.task',
  modelLite: 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task'
};

/**
 * Check if the MediaPipe pose model is already saved in browser Cache Storage.
 */
export async function isPoseModelCached() {
  if (!('caches' in window)) return false;
  try {
    const cache = await caches.open(MEDIAPIPE_MODEL_CACHE);
    const hit = (await cache.match(MEDIAPIPE_ASSETS.model)) || (await cache.match(MEDIAPIPE_ASSETS.modelLite));
    return Boolean(hit);
  } catch {
    return false;
  }
}

/**
 * Preload & cache MediaPipe vision runtime + pose model so live AI tracking
 * works even without internet (e.g., Airplane Mode / offline PWA).
 */
export async function preloadPoseModelForOffline(onStatus, preferLite = false) {
  if (!('caches' in window)) {
    throw new Error('Offline caching is not supported in this browser.');
  }
  const cache = await caches.open(MEDIAPIPE_MODEL_CACHE);
  const modelUrl = preferLite ? MEDIAPIPE_ASSETS.modelLite : MEDIAPIPE_ASSETS.model;
  const urls = [
    MEDIAPIPE_ASSETS.bundle,
    `${MEDIAPIPE_ASSETS.wasmBase}/vision_wasm_internal.js`,
    `${MEDIAPIPE_ASSETS.wasmBase}/vision_wasm_internal.wasm`,
    modelUrl
  ];

  for (let i = 0; i < urls.length; i++) {
    onStatus?.(`Caching offline AI (${i + 1}/${urls.length})...`);
    const existing = await cache.match(urls[i]);
    if (existing) continue;
    const res = await fetch(urls[i], { mode: 'cors' });
    if (!res.ok) throw new Error(`Failed to download asset ${i + 1}`);
    await cache.put(urls[i], res.clone());
  }
  onStatus?.('Offline AI Ready!');
  return true;
}

let loadedModelType = null;

/**
 * Dynamically load MediaPipe PoseLandmarker from CDN (or Service Worker cache when offline).
 * Pass `{ preferLite: true }` on budget phones to save ~3.6 MB RAM & faster startup.
 */
export async function loadPoseLandmarker(onStatus, { preferLite = false } = {}) {
  const desired = preferLite ? 'lite' : 'full';
  if (poseLandmarker && loadedModelType === desired) return poseLandmarker;
  if (loadingPromise && loadedModelType === desired) return loadingPromise;
  if (poseLandmarker && loadedModelType !== desired) {
    try { poseLandmarker.close?.(); } catch { /* ignore */ }
    poseLandmarker = null;
  }
  loadedModelType = desired;

  loadingPromise = (async () => {
    try {
      onStatus?.('Loading AI vision library...');
      const vision = await import(MEDIAPIPE_ASSETS.bundle);
      const { FilesetResolver, PoseLandmarker } = vision;

      onStatus?.('Initializing WebAssembly runtime...');
      const fileset = await FilesetResolver.forVisionTasks(MEDIAPIPE_ASSETS.wasmBase);

      onStatus?.(preferLite ? 'Loading fast Lite AI model...' : 'Loading high-accuracy pose model...');
      const createOpts = (modelPath, delegate) => ({
        baseOptions: { modelAssetPath: modelPath, delegate },
        runningMode: 'VIDEO',
        numPoses: 1,
        minPoseDetectionConfidence: 0.55,
        minPosePresenceConfidence: 0.55,
        minTrackingConfidence: 0.6
      });
      const primaryModel = preferLite ? MEDIAPIPE_ASSETS.modelLite : MEDIAPIPE_ASSETS.model;
      try {
        poseLandmarker = await PoseLandmarker.createFromOptions(fileset, createOpts(primaryModel, 'GPU'));
      } catch {
        try {
          poseLandmarker = await PoseLandmarker.createFromOptions(fileset, createOpts(primaryModel, 'CPU'));
        } catch {
          poseLandmarker = await PoseLandmarker.createFromOptions(fileset, createOpts(MEDIAPIPE_ASSETS.modelLite, 'CPU'));
          loadedModelType = 'lite';
        }
      }

      onStatus?.('AI Pose Model Ready');
      return poseLandmarker;
    } catch (err) {
      loadingPromise = null;
      throw err;
    }
  })();

  return loadingPromise;
}

/**
 * Calculate 2D joint angle (degrees) at vertex b formed by points a-b-c.
 * Multiplies normalized x coordinates by `aspect` (videoWidth / videoHeight)
 * so angles stay true on 4:3 and 16:9 cameras (no horizontal stretch error).
 */
export function calculateAngle(a, b, c, aspect = 1) {
  if (!a || !b || !c) return null;
  const ax = (a.x - b.x) * aspect;
  const ay = a.y - b.y;
  const cx = (c.x - b.x) * aspect;
  const cy = c.y - b.y;
  const rad = Math.atan2(cy, cx) - Math.atan2(ay, ax);
  let deg = Math.abs((rad * 180) / Math.PI);
  if (deg > 180) deg = 360 - deg;
  return deg;
}

export function pointVisible(p, minVis = 0.5) {
  return Boolean(p && (p.visibility === undefined || p.visibility >= minVis));
}

export function distance2D(a, b, aspect = 1) {
  if (!a || !b) return 0;
  return Math.hypot((a.x - b.x) * aspect, a.y - b.y);
}

/**
 * Spike-rejecting smoother: 3-frame median filter + Exponential Moving Average.
 * Kills single-frame MediaPipe teleportation spikes while keeping real reps snappy.
 */
export class AngleSmoother {
  constructor(alpha = 0.42) {
    this.alpha = alpha;
    this.value = null;
    this.window = [];
  }
  reset() {
    this.value = null;
    this.window = [];
  }
  update(next) {
    if (next === null || Number.isNaN(next)) return this.value;
    this.window.push(next);
    if (this.window.length > 3) this.window.shift();
    let sample = next;
    if (this.window.length === 3) {
      const sorted = [...this.window].sort((a, b) => a - b);
      sample = sorted[1]; // median rejects one-frame outliers
    }
    if (this.value === null) this.value = sample;
    else this.value = this.alpha * sample + (1 - this.alpha) * this.value;
    return this.value;
  }
}

/**
 * Compute exact rendered rectangle of a video inside a canvas for
 * object-fit: 'contain' (full uncropped wide view) or 'cover' (filled view).
 */
export function getVideoDrawRect(canvasW, canvasH, videoW, videoH, fit = 'contain') {
  if (!videoW || !videoH || !canvasW || !canvasH) {
    return { x: 0, y: 0, w: canvasW, h: canvasH };
  }
  const scale =
    fit === 'cover'
      ? Math.max(canvasW / videoW, canvasH / videoH)
      : Math.min(canvasW / videoW, canvasH / videoH);
  const w = videoW * scale;
  const h = videoH * scale;
  return {
    x: (canvasW - w) / 2,
    y: (canvasH - h) / 2,
    w,
    h
  };
}

/**
 * Draw pose skeleton and optional highlighted joint angle badge on canvas.
 */
export function drawPoseOverlay(ctx, width, height, landmarks, options = {}) {
  const {
    accentColor = '#22c55e',
    goodForm = true,
    angleText = '',
    anglePoint = null,
    mirror = true,
    darkBg = false,
    videoRect = null
  } = options;

  ctx.clearRect(0, 0, width, height);

  if (darkBg) {
    const grad = ctx.createRadialGradient(width * 0.5, height * 0.4, 20, width * 0.5, height * 0.5, width * 0.7);
    grad.addColorStop(0, '#132238');
    grad.addColorStop(1, '#070d19');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, height);

    // Subtle floor grid line
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.12)';
    ctx.lineWidth = 1;
    for (let x = 0; x < width; x += 48) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, height);
      ctx.stroke();
    }
    for (let y = 0; y < height; y += 48) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
      ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.25)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(width * 0.1, height * 0.86);
    ctx.lineTo(width * 0.9, height * 0.86);
    ctx.stroke();
  }

  if (!landmarks || landmarks.length < 29) return;

  const rect = videoRect || { x: 0, y: 0, w: width, h: height };
  const px = (pt) => ({
    x: rect.x + (mirror ? 1 - pt.x : pt.x) * rect.w,
    y: rect.y + pt.y * rect.h
  });

  const lineColor = goodForm ? accentColor : '#f59e0b';

  // Connections
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineWidth = darkBg ? 6 : 4;
  ctx.strokeStyle = lineColor;
  ctx.shadowColor = lineColor;
  ctx.shadowBlur = darkBg ? 14 : 8;

  for (const [i, j] of POSE_CONNECTIONS) {
    const a = landmarks[i];
    const b = landmarks[j];
    if (!pointVisible(a, 0.35) || !pointVisible(b, 0.35)) continue;
    const pa = px(a);
    const pb = px(b);
    ctx.beginPath();
    ctx.moveTo(pa.x, pa.y);
    ctx.lineTo(pb.x, pb.y);
    ctx.stroke();
  }
  ctx.restore();

  // Head circle
  const nose = landmarks[LM.NOSE];
  if (pointVisible(nose, 0.35)) {
    const p = px(nose);
    const r = Math.max(12, Math.min(28, width * 0.032));
    ctx.save();
    ctx.fillStyle = darkBg ? 'rgba(248, 250, 252, 0.12)' : 'rgba(15, 23, 42, 0.35)';
    ctx.strokeStyle = lineColor;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  // Key joints
  const keyJoints = [
    LM.LEFT_SHOULDER, LM.RIGHT_SHOULDER,
    LM.LEFT_ELBOW, LM.RIGHT_ELBOW,
    LM.LEFT_WRIST, LM.RIGHT_WRIST,
    LM.LEFT_HIP, LM.RIGHT_HIP,
    LM.LEFT_KNEE, LM.RIGHT_KNEE,
    LM.LEFT_ANKLE, LM.RIGHT_ANKLE
  ];

  for (const idx of keyJoints) {
    const pt = landmarks[idx];
    if (!pointVisible(pt, 0.35)) continue;
    const p = px(pt);
    ctx.beginPath();
    ctx.arc(p.x, p.y, darkBg ? 7 : 5, 0, Math.PI * 2);
    ctx.fillStyle = '#0f172a';
    ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = '#f8fafc';
    ctx.stroke();
  }

  // Angle badge near active joint
  if (angleText && anglePoint) {
    const p = px(anglePoint);
    ctx.save();
    ctx.font = 'bold 14px Inter, system-ui, sans-serif';
    const textW = ctx.measureText(angleText).width;
    const bx = Math.max(8, Math.min(width - textW - 22, p.x + 12));
    const by = Math.max(24, Math.min(height - 14, p.y - 12));
    ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
    ctx.strokeStyle = lineColor;
    ctx.lineWidth = 1.5;
    roundRect(ctx, bx, by - 20, textW + 16, 26, 8);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#f8fafc';
    ctx.fillText(angleText, bx + 8, by - 2);
    ctx.restore();
  }
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/**
 * Draw a friendly, smooth, emoji-style animated human body figure for the
 * Quick Start Demo overlay — NO technical joint dots or skeleton points!
 */
export function drawHumanDemoFigure(ctx, width, height, landmarks, options = {}) {
  const {
    accentColor = '#22c55e',
    exerciseId = 'pushups',
    phaseT = 0,
    demoReps = 0
  } = options;

  const wave = 0.5 - 0.5 * Math.cos(phaseT * Math.PI * 2);
  const atPeak = wave > 0.72;

  ctx.clearRect(0, 0, width, height);

  // Soft studio backdrop gradient
  const bg = ctx.createRadialGradient(width * 0.5, height * 0.36, 12, width * 0.5, height * 0.5, width * 0.68);
  bg.addColorStop(0, atPeak ? '#1a324f' : '#162742');
  bg.addColorStop(1, '#080f1c');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, width, height);

  // Clean gym mat / floor line + subtle ripple at peak effort
  const floorY = height * 0.87;
  ctx.save();
  ctx.fillStyle = atPeak ? 'rgba(34, 197, 94, 0.28)' : 'rgba(34, 197, 94, 0.14)';
  roundRect(ctx, width * 0.08, floorY - 3, width * 0.84, 6, 3);
  ctx.fill();
  if (atPeak) {
    ctx.strokeStyle = accentColor;
    ctx.globalAlpha = 0.28 * (wave - 0.7) / 0.3;
    ctx.lineWidth = 2;
    const rw = width * (0.28 + (wave - 0.7) * 0.6);
    ctx.beginPath();
    ctx.ellipse(width * 0.5, floorY, rw, 9, 0, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.restore();

  if (!landmarks || landmarks.length < 29) return;

  const isSideView = ['pushups', 'squats', 'lunges', 'plank', 'wall_sit', 'sit_ups', 'mountain_climbers'].includes(exerciseId);
  const hasDumbbells = exerciseId === 'bicep_curls' || exerciseId === 'shoulder_press';

  const px = (idx) => ({
    x: landmarks[idx].x * width,
    y: landmarks[idx].y * height
  });

  const ls = px(LM.LEFT_SHOULDER);
  const rs = px(LM.RIGHT_SHOULDER);
  const le = px(LM.LEFT_ELBOW);
  const re = px(LM.RIGHT_ELBOW);
  const lw = px(LM.LEFT_WRIST);
  const rw = px(LM.RIGHT_WRIST);
  const lh = px(LM.LEFT_HIP);
  const rh = px(LM.RIGHT_HIP);
  const lk = px(LM.LEFT_KNEE);
  const rk = px(LM.RIGHT_KNEE);
  const la = px(LM.LEFT_ANKLE);
  const ra = px(LM.RIGHT_ANKLE);
  const nose = px(LM.NOSE);

  const skinFront = '#f7cba4';
  const skinBack = '#dfa980';
  const pantsFront = '#334155';
  const pantsBack = '#1e293b';
  const shoeWhite = '#f1f5f9';
  const unit = Math.min(width, height);

  const drawLimb = (a, b, thickness, color) => {
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = thickness;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
    ctx.restore();
  };

  const drawSneaker = (ankle, isRight) => {
    ctx.save();
    const sw = unit * 0.095;
    const sh = unit * 0.044;
    const ox = isSideView ? sw * 0.25 : isRight ? sw * 0.14 : -sw * 0.14;
    ctx.fillStyle = shoeWhite;
    ctx.beginPath();
    ctx.ellipse(ankle.x + ox, ankle.y + sh * 0.1, sw * 0.56, sh * 0.56, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = accentColor;
    ctx.beginPath();
    ctx.ellipse(ankle.x + ox, ankle.y + sh * 0.38, sw * 0.54, sh * 0.24, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  };

  const drawHand = (wrist, color) => {
    ctx.save();
    if (hasDumbbells) {
      const barW = unit * 0.075;
      const plateH = unit * 0.056;
      const plateW = unit * 0.024;
      ctx.fillStyle = '#94a3b8';
      roundRect(ctx, wrist.x - barW * 0.5, wrist.y - 3, barW, 6, 3);
      ctx.fill();
      ctx.fillStyle = '#0f172a';
      ctx.strokeStyle = '#cbd5e1';
      ctx.lineWidth = 1.5;
      roundRect(ctx, wrist.x - barW * 0.5 - plateW * 0.4, wrist.y - plateH * 0.5, plateW, plateH, 4);
      ctx.fill();
      ctx.stroke();
      roundRect(ctx, wrist.x + barW * 0.5 - plateW * 0.6, wrist.y - plateH * 0.5, plateW, plateH, 4);
      ctx.fill();
      ctx.stroke();
    }
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(wrist.x, wrist.y, unit * 0.032, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  };

  // Ground shadow under hips/feet
  const midAnkleX = (la.x + ra.x) / 2;
  const shadowX = ['pushups', 'plank', 'sit_ups', 'mountain_climbers'].includes(exerciseId) ? (ls.x + la.x) / 2 : midAnkleX;
  const shadowW = ['pushups', 'plank', 'sit_ups', 'mountain_climbers'].includes(exerciseId) ? width * 0.56 : width * 0.28;
  ctx.save();
  ctx.fillStyle = 'rgba(0, 0, 0, 0.34)';
  ctx.beginPath();
  ctx.ellipse(shadowX, floorY + 1, shadowW * 0.5, unit * 0.028, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  const legThick = unit * 0.072;
  const armThick = unit * 0.054;

  // 1) Back leg & arm for clean 3D depth on side views
  if (isSideView) {
    drawLimb(rh, rk, legThick * 0.96, pantsBack);
    drawLimb(rk, ra, legThick * 0.84, pantsBack);
    drawSneaker(ra, true);
    drawLimb(rs, re, armThick * 0.92, '#1f2937');
    drawLimb(re, rw, armThick * 0.84, skinBack);
    drawHand(rw, skinBack);
  } else {
    drawLimb(lh, lk, legThick, pantsFront);
    drawLimb(lk, la, legThick * 0.86, pantsFront);
    drawSneaker(la, false);
    drawLimb(rh, rk, legThick, pantsFront);
    drawLimb(rk, ra, legThick * 0.86, pantsFront);
    drawSneaker(ra, true);
  }

  // 2) Torso / sporty t-shirt
  const midS = { x: (ls.x + rs.x) / 2, y: (ls.y + rs.y) / 2 };
  const midH = { x: (lh.x + rh.x) / 2, y: (lh.y + rh.y) / 2 };
  const torsoLen = Math.max(20, Math.hypot(midS.x - midH.x, midS.y - midH.y));
  ctx.save();
  if (isSideView) {
    // Chunky rounded capsule torso along spine
    ctx.strokeStyle = accentColor;
    ctx.lineWidth = unit * 0.145;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(midH.x, midH.y);
    ctx.lineTo(midS.x, midS.y);
    ctx.stroke();
    // Shorts cap at hip
    ctx.fillStyle = pantsFront;
    ctx.beginPath();
    ctx.arc(midH.x, midH.y, unit * 0.068, 0, Math.PI * 2);
    ctx.fill();
  } else {
    // Broad athletic shirt polygon for front view
    const halfS = Math.max(unit * 0.095, Math.abs(rs.x - ls.x) * 0.56);
    const halfH = Math.max(unit * 0.072, Math.abs(rh.x - lh.x) * 0.58);
    ctx.fillStyle = accentColor;
    ctx.beginPath();
    ctx.moveTo(midS.x - halfS, midS.y - unit * 0.015);
    ctx.lineTo(midS.x + halfS, midS.y - unit * 0.015);
    ctx.lineTo(midH.x + halfH, midH.y + unit * 0.018);
    ctx.lineTo(midH.x - halfH, midH.y + unit * 0.018);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = accentColor;
    ctx.lineWidth = unit * 0.04;
    ctx.lineJoin = 'round';
    ctx.stroke();
    // Shorts band
    ctx.fillStyle = pantsFront;
    roundRect(ctx, midH.x - halfH - 2, midH.y - unit * 0.01, (halfH + 2) * 2, unit * 0.088, unit * 0.032);
    ctx.fill();
  }
  ctx.restore();

  // Subtle white athletic stripe on shirt
  ctx.save();
  ctx.strokeStyle = 'rgba(248, 250, 252, 0.25)';
  ctx.lineWidth = 2.5;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(midS.x + (midH.x - midS.x) * 0.35, midS.y + (midH.y - midS.y) * 0.35);
  ctx.lineTo(midS.x + (midH.x - midS.x) * 0.62, midS.y + (midH.y - midS.y) * 0.62);
  ctx.stroke();
  ctx.restore();

  // 3) Emoji-style friendly head with headband
  const headR = Math.max(12, Math.min(26, unit * 0.086));
  const headCenter = isSideView
    ? { x: nose.x - headR * 0.1, y: nose.y }
    : { x: nose.x, y: nose.y };

  ctx.save();
  // Head circle
  ctx.fillStyle = skinFront;
  ctx.beginPath();
  ctx.arc(headCenter.x, headCenter.y, headR, 0, Math.PI * 2);
  ctx.fill();
  // Hair cap
  ctx.fillStyle = '#0f172a';
  ctx.beginPath();
  ctx.arc(headCenter.x, headCenter.y - headR * 0.12, headR * 0.96, Math.PI * 1.05, Math.PI * 1.95);
  ctx.fill();
  // Sporty headband matching exercise accent
  ctx.strokeStyle = accentColor;
  ctx.lineWidth = Math.max(3, headR * 0.24);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(headCenter.x - headR * 0.86, headCenter.y - headR * 0.36);
  ctx.quadraticCurveTo(headCenter.x, headCenter.y - headR * 0.5, headCenter.x + headR * 0.86, headCenter.y - headR * 0.36);
  ctx.stroke();
    // Cute eyes & dynamic expression (determined effort at peak, smile otherwise)
    ctx.fillStyle = '#0f172a';
    if (isSideView) {
      ctx.beginPath();
      ctx.arc(headCenter.x + headR * 0.36, headCenter.y - headR * 0.02, Math.max(1.8, headR * 0.11), 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#7c3f2c';
      ctx.lineWidth = 1.8;
      if (atPeak) {
        // Focused "O" / grit effort mouth
        ctx.beginPath();
        ctx.ellipse(headCenter.x + headR * 0.36, headCenter.y + headR * 0.25, headR * 0.12, headR * 0.09, 0, 0, Math.PI * 2);
        ctx.stroke();
      } else {
        ctx.beginPath();
        ctx.arc(headCenter.x + headR * 0.3, headCenter.y + headR * 0.2, headR * 0.26, 0.15, Math.PI * 0.55);
        ctx.stroke();
      }
    } else {
      const eyeY = headCenter.y - headR * 0.02;
      const eyeDx = headR * 0.32;
      const eyeR = Math.max(1.8, headR * 0.11);
      ctx.beginPath();
      ctx.arc(headCenter.x - eyeDx, eyeY, eyeR, 0, Math.PI * 2);
      ctx.arc(headCenter.x + eyeDx, eyeY, eyeR, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#7c3f2c';
      ctx.lineWidth = 1.8;
      if (atPeak) {
        // Energized open grin at peak rep
        ctx.fillStyle = '#7c3f2c';
        ctx.beginPath();
        ctx.arc(headCenter.x, headCenter.y + headR * 0.2, headR * 0.24, 0, Math.PI);
        ctx.fill();
      } else {
        ctx.beginPath();
        ctx.arc(headCenter.x, headCenter.y + headR * 0.15, headR * 0.32, 0.2, Math.PI - 0.2);
        ctx.stroke();
      }
    }
    // Cute animated sweat droplet during peak effort
    if (atPeak) {
      ctx.fillStyle = '#38bdf8';
      const dx = isSideView ? headCenter.x - headR * 0.52 : headCenter.x + headR * 0.92;
      const dy = headCenter.y - headR * 0.2 + (wave - 0.72) * 14;
      ctx.beginPath();
      ctx.moveTo(dx, dy - 5);
      ctx.quadraticCurveTo(dx + 4, dy + 1, dx, dy + 4);
      ctx.quadraticCurveTo(dx - 4, dy + 1, dx, dy - 5);
      ctx.fill();
    }
    ctx.restore();

  // 4) Front leg & arms (rendered on top of torso for natural overlap)
  if (isSideView) {
    drawLimb(lh, lk, legThick, pantsFront);
    drawLimb(lk, la, legThick * 0.88, pantsFront);
    drawSneaker(la, false);
    const lMid = { x: (ls.x + le.x) * 0.5, y: (ls.y + le.y) * 0.5 };
    drawLimb(ls, lMid, armThick * 1.15, accentColor);
    drawLimb(lMid, le, armThick * 0.9, skinFront);
    drawLimb(le, lw, armThick * 0.86, skinFront);
    drawHand(lw, skinFront);
  } else {
    // Left arm
    const lMid = { x: (ls.x + le.x) * 0.5, y: (ls.y + le.y) * 0.5 };
    drawLimb(ls, lMid, armThick * 1.15, accentColor);
    drawLimb(lMid, le, armThick * 0.9, skinFront);
    drawLimb(le, lw, armThick * 0.86, skinFront);
    drawHand(lw, skinFront);
    // Right arm
    const rMid = { x: (rs.x + re.x) * 0.5, y: (rs.y + re.y) * 0.5 };
    drawLimb(rs, rMid, armThick * 1.15, accentColor);
    drawLimb(rMid, re, armThick * 0.9, skinFront);
    drawLimb(re, rw, armThick * 0.86, skinFront);
    drawHand(rw, skinFront);
  }

  // Subtle live effort corner counter inside demo canvas
  if (demoReps > 0) {
    ctx.save();
    ctx.font = 'bold 12px system-ui, -apple-system, sans-serif';
    const label = `REP ${demoReps}`;
    const tw = ctx.measureText(label).width;
    ctx.fillStyle = 'rgba(7, 12, 22, 0.78)';
    ctx.strokeStyle = accentColor;
    ctx.lineWidth = 1.5;
    roundRect(ctx, width - tw - 24, 10, tw + 16, 22, 11);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#f8fafc';
    ctx.fillText(label, width - tw - 16, 25);
    ctx.restore();
  }

  // Animated directional motion chevron (no joint dots!)
  ctx.save();
  const goingDown = phaseT < 0.5;
  const arrowX = width * 0.11;
  const arrowY = height * (goingDown ? 0.38 + wave * 0.24 : 0.62 - (1 - wave) * 0.24);
  ctx.strokeStyle = accentColor;
  ctx.globalAlpha = 0.75;
  ctx.lineWidth = 3;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  if (goingDown) {
    ctx.moveTo(arrowX - 6, arrowY - 4);
    ctx.lineTo(arrowX, arrowY + 3);
    ctx.lineTo(arrowX + 6, arrowY - 4);
  } else {
    ctx.moveTo(arrowX - 6, arrowY + 4);
    ctx.lineTo(arrowX, arrowY - 3);
    ctx.lineTo(arrowX + 6, arrowY + 4);
  }
  ctx.stroke();
  ctx.restore();

  // Remove unused vars
  void torsoLen;
  void midAnkleX;
}

/**
 * Generates realistic animated MediaPipe-format landmarks for Demo Mode
 * so users can experience live angle tracking & rep counting without a webcam.
 */
export function generateDemoPose(exerciseId, phaseT) {
  // phaseT goes 0..1 repeatedly; wave goes 0 (start) -> 1 (peak) -> 0 (start)
  const wave = 0.5 - 0.5 * Math.cos(phaseT * Math.PI * 2);
  const lm = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, z: 0, visibility: 0.99 }));

  const set = (idx, x, y) => {
    lm[idx] = { x, y, z: 0, visibility: 0.99 };
  };

  if (exerciseId === 'pushups') {
    // Side view push-up facing right (straight ~178° at top, ~78° at bottom)
    const drop = wave * 0.17;
    const ankleY = 0.83;
    const hipY = 0.61 + drop * 0.66;
    const shoulderY = 0.48 + drop;
    set(LM.LEFT_ANKLE, 0.24, ankleY);
    set(LM.RIGHT_ANKLE, 0.24, ankleY);
    set(LM.LEFT_KNEE, 0.37, 0.72 + drop * 0.33);
    set(LM.RIGHT_KNEE, 0.37, 0.72 + drop * 0.33);
    set(LM.LEFT_HIP, 0.50, hipY);
    set(LM.RIGHT_HIP, 0.50, hipY);
    set(LM.LEFT_SHOULDER, 0.67, shoulderY);
    set(LM.RIGHT_SHOULDER, 0.67, shoulderY);
    set(LM.NOSE, 0.74, shoulderY - 0.06);
    set(LM.LEFT_WRIST, 0.68, 0.83);
    set(LM.RIGHT_WRIST, 0.68, 0.83);
    set(LM.LEFT_ELBOW, 0.675 - wave * 0.13, 0.655 + drop * 0.38);
    set(LM.RIGHT_ELBOW, 0.675 - wave * 0.13, 0.655 + drop * 0.38);
  } else if (exerciseId === 'squats') {
    // Side-angled squat (~174° standing tall, ~80° at bottom)
    const drop = wave * 0.19;
    const hipY = 0.49 + drop;
    const kneeX = 0.50 + wave * 0.09;
    const kneeY = 0.67 + drop * 0.18;
    set(LM.LEFT_ANKLE, 0.49, 0.85);
    set(LM.RIGHT_ANKLE, 0.51, 0.85);
    set(LM.LEFT_KNEE, kneeX, kneeY);
    set(LM.RIGHT_KNEE, kneeX - 0.015, kneeY);
    set(LM.LEFT_HIP, 0.49 - wave * 0.11, hipY);
    set(LM.RIGHT_HIP, 0.505 - wave * 0.11, hipY);
    set(LM.LEFT_SHOULDER, 0.495 - wave * 0.03, 0.27 + drop * 0.90);
    set(LM.RIGHT_SHOULDER, 0.51 - wave * 0.03, 0.27 + drop * 0.90);
    set(LM.NOSE, 0.515, 0.20 + drop * 0.90);
    set(LM.LEFT_ELBOW, 0.55 + wave * 0.06, 0.37 + drop * 0.85);
    set(LM.RIGHT_ELBOW, 0.57 + wave * 0.06, 0.37 + drop * 0.85);
    set(LM.LEFT_WRIST, 0.60 + wave * 0.11, 0.42 + drop * 0.72);
    set(LM.RIGHT_WRIST, 0.62 + wave * 0.11, 0.42 + drop * 0.72);
  } else if (exerciseId === 'jumping_jacks') {
    const jump = wave * 0.04;
    const spread = wave * 0.13;
    const armY = 0.54 - wave * 0.40;
    const wristX = 0.14 - wave * 0.04;
    set(LM.NOSE, 0.5, 0.20 - jump);
    set(LM.LEFT_SHOULDER, 0.43, 0.28 - jump);
    set(LM.RIGHT_SHOULDER, 0.57, 0.28 - jump);
    set(LM.LEFT_ELBOW, 0.36 - wave * 0.09, 0.41 - wave * 0.20 - jump);
    set(LM.RIGHT_ELBOW, 0.64 + wave * 0.09, 0.41 - wave * 0.20 - jump);
    set(LM.LEFT_WRIST, 0.5 - wristX - (1 - wave) * 0.02, armY - jump);
    set(LM.RIGHT_WRIST, 0.5 + wristX + (1 - wave) * 0.02, armY - jump);
    set(LM.LEFT_HIP, 0.45, 0.51 - jump);
    set(LM.RIGHT_HIP, 0.55, 0.51 - jump);
    set(LM.LEFT_KNEE, 0.45 - spread * 0.65, 0.68 - jump);
    set(LM.RIGHT_KNEE, 0.55 + spread * 0.65, 0.68 - jump);
    set(LM.LEFT_ANKLE, 0.46 - spread, 0.85 - jump);
    set(LM.RIGHT_ANKLE, 0.54 + spread, 0.85 - jump);
  } else if (exerciseId === 'lunges') {
    const drop = wave * 0.19;
    set(LM.NOSE, 0.51, 0.20 + drop);
    set(LM.LEFT_SHOULDER, 0.49, 0.28 + drop);
    set(LM.RIGHT_SHOULDER, 0.53, 0.28 + drop);
    set(LM.LEFT_HIP, 0.49, 0.50 + drop);
    set(LM.RIGHT_HIP, 0.53, 0.50 + drop);
    set(LM.LEFT_KNEE, 0.57 + wave * 0.07, 0.68 + drop * 0.12);
    set(LM.LEFT_ANKLE, 0.62, 0.85);
    set(LM.RIGHT_KNEE, 0.42 - wave * 0.03, 0.68 + drop * 0.75);
    set(LM.RIGHT_ANKLE, 0.32, 0.84);
    set(LM.LEFT_ELBOW, 0.46, 0.41 + drop);
    set(LM.RIGHT_ELBOW, 0.56, 0.41 + drop);
    set(LM.LEFT_WRIST, 0.50, 0.50 + drop);
    set(LM.RIGHT_WRIST, 0.54, 0.50 + drop);
  } else if (exerciseId === 'bicep_curls') {
    set(LM.NOSE, 0.5, 0.22);
    set(LM.LEFT_SHOULDER, 0.41, 0.32);
    set(LM.RIGHT_SHOULDER, 0.59, 0.32);
    set(LM.LEFT_HIP, 0.43, 0.58);
    set(LM.RIGHT_HIP, 0.57, 0.58);
    set(LM.LEFT_KNEE, 0.43, 0.76);
    set(LM.RIGHT_KNEE, 0.57, 0.76);
    set(LM.LEFT_ANKLE, 0.43, 0.86);
    set(LM.RIGHT_ANKLE, 0.57, 0.86);
    set(LM.LEFT_ELBOW, 0.38, 0.49);
    set(LM.RIGHT_ELBOW, 0.62, 0.49);
    // Curl forearm smoothly upward
    const curlAngle = (1 - wave) * (Math.PI * 0.55) - wave * (Math.PI * 0.38);
    set(LM.LEFT_WRIST, 0.38 - Math.cos(curlAngle) * 0.06, 0.49 + Math.sin(curlAngle) * 0.16);
    set(LM.RIGHT_WRIST, 0.62 + Math.cos(curlAngle) * 0.06, 0.49 + Math.sin(curlAngle) * 0.16);
  } else if (exerciseId === 'high_knees') {
    const leftUp = wave;
    set(LM.NOSE, 0.5, 0.20);
    set(LM.LEFT_SHOULDER, 0.43, 0.28);
    set(LM.RIGHT_SHOULDER, 0.57, 0.28);
    set(LM.LEFT_HIP, 0.45, 0.50);
    set(LM.RIGHT_HIP, 0.55, 0.50);
    set(LM.LEFT_KNEE, 0.44, 0.68 - leftUp * 0.25);
    set(LM.LEFT_ANKLE, 0.44, 0.85 - leftUp * 0.23);
    set(LM.RIGHT_KNEE, 0.56, 0.68);
    set(LM.RIGHT_ANKLE, 0.56, 0.85);
    set(LM.LEFT_ELBOW, 0.39, 0.40);
    set(LM.RIGHT_ELBOW, 0.61, 0.40);
    set(LM.LEFT_WRIST, 0.40, 0.48 - (1 - leftUp) * 0.12);
    set(LM.RIGHT_WRIST, 0.60, 0.48 - leftUp * 0.12);
  } else if (exerciseId === 'plank') {
    const breath = wave * 0.01;
    set(LM.LEFT_ANKLE, 0.23, 0.80);
    set(LM.RIGHT_ANKLE, 0.23, 0.80);
    set(LM.LEFT_KNEE, 0.36, 0.72 + breath);
    set(LM.RIGHT_KNEE, 0.36, 0.72 + breath);
    set(LM.LEFT_HIP, 0.50, 0.64 + breath);
    set(LM.RIGHT_HIP, 0.50, 0.64 + breath);
    set(LM.LEFT_SHOULDER, 0.67, 0.56 + breath);
    set(LM.RIGHT_SHOULDER, 0.67, 0.56 + breath);
    set(LM.NOSE, 0.74, 0.51 + breath);
    set(LM.LEFT_ELBOW, 0.67, 0.79);
    set(LM.RIGHT_ELBOW, 0.67, 0.79);
    set(LM.LEFT_WRIST, 0.76, 0.79);
    set(LM.RIGHT_WRIST, 0.76, 0.79);
  } else if (exerciseId === 'wall_sit') {
    const shift = wave * 0.01;
    set(LM.NOSE, 0.34, 0.33 + shift);
    set(LM.LEFT_SHOULDER, 0.32, 0.42 + shift);
    set(LM.RIGHT_SHOULDER, 0.32, 0.42 + shift);
    set(LM.LEFT_HIP, 0.32, 0.63 + shift);
    set(LM.RIGHT_HIP, 0.32, 0.63 + shift);
    set(LM.LEFT_KNEE, 0.52, 0.63 + shift);
    set(LM.RIGHT_KNEE, 0.52, 0.63 + shift);
    set(LM.LEFT_ANKLE, 0.52, 0.85);
    set(LM.RIGHT_ANKLE, 0.52, 0.85);
    set(LM.LEFT_ELBOW, 0.39, 0.53 + shift);
    set(LM.RIGHT_ELBOW, 0.39, 0.53 + shift);
    set(LM.LEFT_WRIST, 0.47, 0.58 + shift);
    set(LM.RIGHT_WRIST, 0.47, 0.58 + shift);
  } else if (exerciseId === 'sit_ups') {
    const curl = wave;
    const sX = 0.28 + curl * 0.23;
    const sY = 0.77 - curl * 0.28;
    set(LM.LEFT_HIP, 0.46, 0.78);
    set(LM.RIGHT_HIP, 0.46, 0.78);
    set(LM.LEFT_SHOULDER, sX, sY);
    set(LM.RIGHT_SHOULDER, sX, sY);
    set(LM.NOSE, sX + 0.02 - (1 - curl) * 0.06, sY - 0.07);
    set(LM.LEFT_ELBOW, sX + 0.09, sY - 0.03);
    set(LM.RIGHT_ELBOW, sX + 0.09, sY - 0.03);
    set(LM.LEFT_WRIST, sX + 0.14, sY + 0.01);
    set(LM.RIGHT_WRIST, sX + 0.14, sY + 0.01);
    set(LM.LEFT_KNEE, 0.61, 0.59);
    set(LM.RIGHT_KNEE, 0.61, 0.59);
    set(LM.LEFT_ANKLE, 0.72, 0.82);
    set(LM.RIGHT_ANKLE, 0.72, 0.82);
  } else if (exerciseId === 'mountain_climbers') {
    const drive = wave;
    set(LM.LEFT_ANKLE, 0.24 + drive * 0.29, 0.81 - drive * 0.12);
    set(LM.LEFT_KNEE, 0.37 + drive * 0.21, 0.71 - drive * 0.07);
    set(LM.RIGHT_ANKLE, 0.24, 0.82);
    set(LM.RIGHT_KNEE, 0.37, 0.72);
    set(LM.LEFT_HIP, 0.49, 0.61);
    set(LM.RIGHT_HIP, 0.49, 0.61);
    set(LM.LEFT_SHOULDER, 0.67, 0.49);
    set(LM.RIGHT_SHOULDER, 0.67, 0.49);
    set(LM.NOSE, 0.74, 0.43);
    set(LM.LEFT_ELBOW, 0.68, 0.66);
    set(LM.RIGHT_ELBOW, 0.68, 0.66);
    set(LM.LEFT_WRIST, 0.68, 0.82);
    set(LM.RIGHT_WRIST, 0.68, 0.82);
  } else if (exerciseId === 'calf_raises') {
    const lift = wave * 0.055;
    set(LM.NOSE, 0.5, 0.20 - lift);
    set(LM.LEFT_SHOULDER, 0.42, 0.29 - lift);
    set(LM.RIGHT_SHOULDER, 0.58, 0.29 - lift);
    set(LM.LEFT_HIP, 0.44, 0.53 - lift);
    set(LM.RIGHT_HIP, 0.56, 0.53 - lift);
    set(LM.LEFT_KNEE, 0.44, 0.70 - lift * 0.85);
    set(LM.RIGHT_KNEE, 0.56, 0.70 - lift * 0.85);
    set(LM.LEFT_ANKLE, 0.44, 0.85 - lift * 0.7);
    set(LM.RIGHT_ANKLE, 0.56, 0.85 - lift * 0.7);
    set(LM.LEFT_ELBOW, 0.38, 0.43 - lift);
    set(LM.RIGHT_ELBOW, 0.62, 0.43 - lift);
    set(LM.LEFT_WRIST, 0.38, 0.55 - lift);
    set(LM.RIGHT_WRIST, 0.62, 0.55 - lift);
  } else {
    // shoulder_press
    const press = wave;
    set(LM.NOSE, 0.5, 0.23);
    set(LM.LEFT_SHOULDER, 0.41, 0.33);
    set(LM.RIGHT_SHOULDER, 0.59, 0.33);
    set(LM.LEFT_HIP, 0.43, 0.59);
    set(LM.RIGHT_HIP, 0.57, 0.59);
    set(LM.LEFT_KNEE, 0.43, 0.77);
    set(LM.RIGHT_KNEE, 0.57, 0.77);
    set(LM.LEFT_ANKLE, 0.43, 0.86);
    set(LM.RIGHT_ANKLE, 0.57, 0.86);
    set(LM.LEFT_ELBOW, 0.31 + press * 0.08, 0.36 - press * 0.14);
    set(LM.RIGHT_ELBOW, 0.69 - press * 0.08, 0.36 - press * 0.14);
    set(LM.LEFT_WRIST, 0.31 + press * 0.09, 0.21 - press * 0.14);
    set(LM.RIGHT_WRIST, 0.69 - press * 0.09, 0.21 - press * 0.14);
  }

  return lm;
}
