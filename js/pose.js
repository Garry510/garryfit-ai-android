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
  model: 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_full/float16/1/pose_landmarker_full.task'
};

/**
 * Check if the MediaPipe pose model is already saved in browser Cache Storage.
 */
export async function isPoseModelCached() {
  if (!('caches' in window)) return false;
  try {
    const cache = await caches.open(MEDIAPIPE_MODEL_CACHE);
    const hit = await cache.match(MEDIAPIPE_ASSETS.model);
    return Boolean(hit);
  } catch {
    return false;
  }
}

/**
 * Preload & cache MediaPipe vision runtime + pose model so live AI tracking
 * works even without internet (e.g., Airplane Mode / offline PWA).
 */
export async function preloadPoseModelForOffline(onStatus) {
  if (!('caches' in window)) {
    throw new Error('Offline caching is not supported in this browser.');
  }
  const cache = await caches.open(MEDIAPIPE_MODEL_CACHE);
  const urls = [
    MEDIAPIPE_ASSETS.bundle,
    `${MEDIAPIPE_ASSETS.wasmBase}/vision_wasm_internal.js`,
    `${MEDIAPIPE_ASSETS.wasmBase}/vision_wasm_internal.wasm`,
    MEDIAPIPE_ASSETS.model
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

/**
 * Dynamically load MediaPipe PoseLandmarker from CDN (or Service Worker cache when offline).
 */
export async function loadPoseLandmarker(onStatus) {
  if (poseLandmarker) return poseLandmarker;
  if (loadingPromise) return loadingPromise;

  loadingPromise = (async () => {
    try {
      onStatus?.('Loading AI vision library...');
      const vision = await import(MEDIAPIPE_ASSETS.bundle);
      const { FilesetResolver, PoseLandmarker } = vision;

      onStatus?.('Initializing WebAssembly runtime...');
      const fileset = await FilesetResolver.forVisionTasks(MEDIAPIPE_ASSETS.wasmBase);

      onStatus?.('Loading high-accuracy pose model...');
      const createOpts = (delegate) => ({
        baseOptions: { modelAssetPath: MEDIAPIPE_ASSETS.model, delegate },
        runningMode: 'VIDEO',
        numPoses: 1,
        minPoseDetectionConfidence: 0.55,
        minPosePresenceConfidence: 0.55,
        minTrackingConfidence: 0.6
      });
      try {
        poseLandmarker = await PoseLandmarker.createFromOptions(fileset, createOpts('GPU'));
      } catch {
        poseLandmarker = await PoseLandmarker.createFromOptions(fileset, createOpts('CPU'));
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
 * Draw a friendly, crisp, flat-vector animated athlete for the Demo views.
 * Includes proper neck/head rotation, sneaker tilt, exercise props (wall/mat/dumbbells),
 * subtle active-muscle glow, and NO technical joint dots or skeleton points!
 */
export function drawHumanDemoFigure(ctx, width, height, landmarks, options = {}) {
  const {
    accentColor = '#22c55e',
    exerciseId = 'pushups',
    phaseT = 0,
    demoReps = 0,
    heroSkin = 'crimson'
  } = options;

  const wave = 0.5 - 0.5 * Math.cos(phaseT * Math.PI * 2);
  const atPeak = wave > 0.68;
  const isHold = exerciseId === 'plank' || exerciseId === 'wall_sit';
  const isFloor = ['pushups', 'plank', 'sit_ups', 'mountain_climbers'].includes(exerciseId);
  const isSideView = ['pushups', 'squats', 'lunges', 'plank', 'wall_sit', 'sit_ups', 'mountain_climbers'].includes(exerciseId);
  const hasDumbbells = exerciseId === 'bicep_curls' || exerciseId === 'shoulder_press';

  ctx.clearRect(0, 0, width, height);

  // Studio backdrop gradient with subtle accent aura
  const bg = ctx.createRadialGradient(width * 0.5, height * 0.4, 10, width * 0.5, height * 0.5, width * 0.72);
  bg.addColorStop(0, atPeak ? '#1c3556' : '#15253e');
  bg.addColorStop(1, '#070d18');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, width, height);

  const floorY = height * 0.87;
  const unit = Math.min(width, height);

  // Soft studio spotlight ring behind character
  ctx.save();
  ctx.globalAlpha = atPeak ? 0.14 : 0.07;
  ctx.fillStyle = accentColor;
  ctx.beginPath();
  ctx.ellipse(width * 0.5, floorY - unit * 0.34, unit * 0.42, unit * 0.36, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Floor line
  ctx.save();
  ctx.fillStyle = 'rgba(148, 163, 184, 0.18)';
  ctx.fillRect(width * 0.05, floorY, width * 0.9, 2);

  // Exercise-specific props: Gym mat for floor exercises
  if (isFloor) {
    ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
    roundRect(ctx, width * 0.1, floorY - 6, width * 0.8, 8, 4);
    ctx.fill();
    ctx.fillStyle = accentColor;
    ctx.globalAlpha = atPeak ? 0.55 : 0.35;
    roundRect(ctx, width * 0.1, floorY - 6, width * 0.8, 3, 2);
    ctx.fill();
  }

  // Exercise-specific prop: Wall for wall_sit
  if (exerciseId === 'wall_sit') {
    const wallX = width * 0.27;
    const wallGrad = ctx.createLinearGradient(0, 0, wallX, 0);
    wallGrad.addColorStop(0, '#0b1424');
    wallGrad.addColorStop(1, '#1e2f4a');
    ctx.fillStyle = wallGrad;
    ctx.fillRect(0, height * 0.08, wallX, floorY - height * 0.08);
    ctx.fillStyle = accentColor;
    ctx.globalAlpha = 0.45;
    ctx.fillRect(wallX - 2, height * 0.08, 3, floorY - height * 0.08);
    // Subtle brick lines on wall
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.12)';
    ctx.globalAlpha = 1;
    ctx.lineWidth = 1;
    for (let y = height * 0.2; y < floorY; y += 22) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(wallX - 2, y);
      ctx.stroke();
    }
  }
  ctx.restore();

  if (!landmarks || landmarks.length < 29) return;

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

  const HERO_SKINS = {
    crimson: { primary: '#dc2626', primaryDark: '#991b1b', black: '#111827', blackBack: '#0b101d', metal: '#94a3b8', eye: '#f8fafc' },
    stealth: { primary: '#0891b2', primaryDark: '#155e75', black: '#0f172a', blackBack: '#070c16', metal: '#38bdf8', eye: '#e0f2fe' },
    volt:    { primary: '#eab308', primaryDark: '#a16207', black: '#111827', blackBack: '#0b101d', metal: '#facc15', eye: '#fefce8' }
  };
  const skin = HERO_SKINS[heroSkin] || HERO_SKINS.crimson;
  const suitRed = skin.primary;
  const suitRedDark = skin.primaryDark;
  const suitBlack = skin.black;
  const suitBlackBack = skin.blackBack;
  const beltMetal = skin.metal;
  const eyeWhite = skin.eye;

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

  const drawSneaker = (ankle, isRight, tiltRad = 0) => {
    ctx.save();
    ctx.translate(ankle.x, ankle.y);
    ctx.rotate(tiltRad);
    const sw = unit * 0.118;
    const sh = unit * 0.048;
    const ox = isSideView ? sw * 0.24 : isRight ? sw * 0.12 : -sw * 0.12;
    // Black tactical boot body
    ctx.fillStyle = suitBlack;
    ctx.beginPath();
    ctx.ellipse(ox, 0, sw * 0.56, sh * 0.54, 0, 0, Math.PI * 2);
    ctx.fill();
    // Crimson sole & ankle strap
    ctx.fillStyle = suitRed;
    roundRect(ctx, ox - sw * 0.54, sh * 0.14, sw * 1.08, sh * 0.34, 3);
    ctx.fill();
    ctx.strokeStyle = suitRed;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(ox - sw * 0.22, -sh * 0.36);
    ctx.lineTo(ox + sw * 0.22, -sh * 0.26);
    ctx.stroke();
    ctx.restore();
  };

  const drawDumbbell = (wrist) => {
    ctx.save();
    ctx.translate(wrist.x, wrist.y);
    const barW = unit * 0.105;
    const plateH = unit * 0.068;
    const plateW = unit * 0.026;
    // Metal handle
    ctx.fillStyle = '#cbd5e1';
    roundRect(ctx, -barW * 0.5, -3.5, barW, 7, 3.5);
    ctx.fill();
    // Left & right weight plates
    ctx.fillStyle = '#0f172a';
    ctx.strokeStyle = accentColor;
    ctx.lineWidth = 1.6;
    roundRect(ctx, -barW * 0.5 - plateW * 0.45, -plateH * 0.5, plateW, plateH, 4);
    ctx.fill();
    ctx.stroke();
    roundRect(ctx, barW * 0.5 - plateW * 0.55, -plateH * 0.5, plateW, plateH, 4);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  };

  const drawHand = (wrist, color) => {
    if (hasDumbbells) drawDumbbell(wrist);
    ctx.save();
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(wrist.x, wrist.y, unit * 0.031, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  };

  // Sneaker tilt per exercise
  const ankleTilt = (isLeft) => {
    if (exerciseId === 'pushups' || exerciseId === 'plank') return 1.2;
    if (exerciseId === 'mountain_climbers') return isLeft ? 0.5 : 1.2;
    if (exerciseId === 'calf_raises') return wave * 0.48 * (isLeft ? -1 : 1);
    if (exerciseId === 'sit_ups') return 0.18;
    return 0;
  };

  // Ground shadow
  const shadowX = isFloor ? (ls.x + la.x) * 0.5 : (la.x + ra.x) * 0.5;
  const shadowW = isFloor ? width * 0.58 : width * 0.30;
  ctx.save();
  ctx.fillStyle = 'rgba(0, 0, 0, 0.38)';
  ctx.beginPath();
  ctx.ellipse(shadowX, floorY + 1, shadowW * 0.5, unit * 0.024, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Optional peak ripple under feet/mat
  if (atPeak && !isHold) {
    ctx.save();
    ctx.strokeStyle = accentColor;
    ctx.globalAlpha = 0.25 * (wave - 0.65) / 0.35;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(shadowX, floorY, shadowW * (0.45 + (wave - 0.65) * 0.4), 8, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  const legThick = unit * 0.072;
  const armThick = unit * 0.052;
  const midS = { x: (ls.x + rs.x) * 0.5, y: (ls.y + rs.y) * 0.5 };
  const midH = { x: (lh.x + rh.x) * 0.5, y: (lh.y + rh.y) * 0.5 };

  // 1) Back leg & arm for clean 3D depth on side views (red-and-black tactical suit)
  if (isSideView) {
    drawLimb(rh, rk, legThick * 0.94, suitRedDark);
    drawLimb(rk, ra, legThick * 0.84, suitBlackBack);
    drawSneaker(ra, true, ankleTilt(false));
    drawLimb(rs, re, armThick * 0.9, suitRedDark);
    drawLimb(re, rw, armThick * 0.82, suitBlackBack);
    drawHand(rw, suitBlackBack);
  } else {
    drawLimb(lh, lk, legThick, suitRed);
    drawLimb(lk, la, legThick * 0.86, suitBlack);
    // Knee pads
    ctx.save();
    ctx.fillStyle = suitBlack;
    ctx.beginPath();
    ctx.arc(lk.x, lk.y, legThick * 0.48, 0, Math.PI * 2);
    ctx.arc(rk.x, rk.y, legThick * 0.48, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    drawSneaker(la, false, ankleTilt(true));
    drawLimb(rh, rk, legThick, suitRed);
    drawLimb(rk, ra, legThick * 0.86, suitBlack);
    drawSneaker(ra, true, ankleTilt(false));
  }

  // Subtle active-muscle glow ring during peak effort
  if (atPeak) {
    ctx.save();
    ctx.fillStyle = accentColor;
    ctx.globalAlpha = 0.18;
    const focusPt = ['bicep_curls', 'shoulder_press', 'pushups'].includes(exerciseId)
      ? { x: (le.x + re.x) * 0.5, y: (le.y + re.y) * 0.5 }
      : ['plank', 'sit_ups'].includes(exerciseId)
        ? midH
        : { x: (lk.x + rk.x) * 0.5, y: (lk.y + rk.y) * 0.5 };
    ctx.beginPath();
    ctx.arc(focusPt.x, focusPt.y, unit * 0.14, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // 2) Masked neck connecting torso to head
  drawLimb(midS, nose, unit * 0.05, suitBlack);

  // 3) Torso / red-and-black tactical suit with harness & utility belt
  ctx.save();
  if (isSideView) {
    ctx.strokeStyle = suitRed;
    ctx.lineWidth = unit * 0.128;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(midH.x, midH.y);
    ctx.lineTo(midS.x, midS.y);
    ctx.stroke();

    // Black tactical side armor stripe along torso
    ctx.strokeStyle = suitBlack;
    ctx.lineWidth = unit * 0.04;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(midH.x + (midS.x - midH.x) * 0.15, midH.y + (midS.y - midH.y) * 0.15);
    ctx.lineTo(midH.x + (midS.x - midH.x) * 0.85, midH.y + (midS.y - midH.y) * 0.85);
    ctx.stroke();

    // Utility belt hip cap
    ctx.fillStyle = suitBlack;
    ctx.beginPath();
    ctx.arc(midH.x, midH.y, unit * 0.068, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = beltMetal;
    ctx.beginPath();
    ctx.arc(midH.x, midH.y, unit * 0.022, 0, Math.PI * 2);
    ctx.fill();
  } else {
    const halfS = Math.max(unit * 0.102, Math.abs(rs.x - ls.x) * 0.6);
    const halfH = Math.max(unit * 0.074, Math.abs(rh.x - lh.x) * 0.6);
    ctx.fillStyle = suitRed;
    ctx.beginPath();
    ctx.moveTo(midS.x - halfS, midS.y - unit * 0.015);
    ctx.lineTo(midS.x + halfS, midS.y - unit * 0.015);
    ctx.lineTo(midH.x + halfH, midH.y + unit * 0.02);
    ctx.lineTo(midH.x - halfH, midH.y + unit * 0.02);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = suitRed;
    ctx.lineWidth = unit * 0.036;
    ctx.lineJoin = 'round';
    ctx.stroke();

    // Black tactical chest harness (crossed straps + side panels)
    ctx.strokeStyle = suitBlack;
    ctx.lineWidth = Math.max(3, unit * 0.028);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(midS.x - halfS * 0.72, midS.y + unit * 0.01);
    ctx.lineTo(midH.x + halfH * 0.62, midH.y - unit * 0.02);
    ctx.moveTo(midS.x + halfS * 0.72, midS.y + unit * 0.01);
    ctx.lineTo(midH.x - halfH * 0.62, midH.y - unit * 0.02);
    ctx.stroke();

    // Tactical utility belt + silver buckle + side pouches
    ctx.fillStyle = suitBlack;
    roundRect(ctx, midH.x - halfH - 3, midH.y - unit * 0.022, (halfH + 3) * 2, unit * 0.088, unit * 0.024);
    ctx.fill();
    // Belt buckle (clean geometric octagon/circle, no copyrighted logo)
    ctx.fillStyle = suitRed;
    ctx.strokeStyle = beltMetal;
    ctx.lineWidth = 1.6;
    roundRect(ctx, midH.x - unit * 0.026, midH.y - unit * 0.008, unit * 0.052, unit * 0.052, 4);
    ctx.fill();
    ctx.stroke();
    // Side pouches
    ctx.fillStyle = '#374151';
    roundRect(ctx, midH.x - halfH + 1, midH.y - unit * 0.005, unit * 0.028, unit * 0.042, 2);
    ctx.fill();
    roundRect(ctx, midH.x + halfH - unit * 0.028 - 1, midH.y - unit * 0.005, unit * 0.028, unit * 0.042, 2);
    ctx.fill();
  }
  ctx.restore();

  // 4) Iconic red-and-black masked head with animated white eyes
  const headR = Math.max(12, Math.min(24, unit * 0.082));
  let headAngle = 0;
  if (isSideView) {
    if (exerciseId === 'pushups' || exerciseId === 'plank' || exerciseId === 'mountain_climbers') {
      headAngle = 0.55;
    } else if (exerciseId === 'sit_ups') {
      headAngle = -0.95 + wave * 0.8;
    } else if (exerciseId === 'squats') {
      headAngle = wave * 0.14;
    }
  }

  ctx.save();
  ctx.translate(nose.x, nose.y);
  ctx.rotate(headAngle);
  // Crimson mask base
  ctx.fillStyle = suitRed;
  ctx.beginPath();
  ctx.arc(0, 0, headR, 0, Math.PI * 2);
  ctx.fill();
  // Subtle dark crimson seam line down crown
  ctx.strokeStyle = 'rgba(15, 23, 42, 0.35)';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.arc(0, 0, headR * 0.96, Math.PI * 1.15, Math.PI * 1.85);
  ctx.stroke();

  // Expressive black eye patches + crisp white hero eyes
  if (isSideView) {
    // Side-view swept black patch
    ctx.fillStyle = suitBlack;
    ctx.beginPath();
    ctx.moveTo(headR * 0.06, -headR * 0.34);
    ctx.quadraticCurveTo(headR * 0.72, -headR * 0.42, headR * 0.84, -headR * 0.04);
    ctx.quadraticCurveTo(headR * 0.66, headR * 0.32, headR * 0.08, headR * 0.22);
    ctx.closePath();
    ctx.fill();
    // Animated white eye (narrows into focused squint at peak)
    ctx.fillStyle = eyeWhite;
    ctx.beginPath();
    if (atPeak) {
      ctx.moveTo(headR * 0.24, -headR * 0.06);
      ctx.lineTo(headR * 0.7, -headR * 0.16);
      ctx.lineTo(headR * 0.56, headR * 0.09);
      ctx.closePath();
    } else {
      ctx.ellipse(headR * 0.48, -headR * 0.04, headR * 0.21, headR * 0.11, -0.18, 0, Math.PI * 2);
    }
    ctx.fill();
  } else {
    // Left black eye patch
    ctx.fillStyle = suitBlack;
    ctx.beginPath();
    ctx.moveTo(-headR * 0.12, -headR * 0.14);
    ctx.quadraticCurveTo(-headR * 0.42, -headR * 0.56, -headR * 0.78, -headR * 0.22);
    ctx.quadraticCurveTo(-headR * 0.72, headR * 0.32, -headR * 0.14, headR * 0.24);
    ctx.closePath();
    ctx.fill();
    // Right black eye patch
    ctx.beginPath();
    ctx.moveTo(headR * 0.12, -headR * 0.14);
    ctx.quadraticCurveTo(headR * 0.42, -headR * 0.56, headR * 0.78, -headR * 0.22);
    ctx.quadraticCurveTo(headR * 0.72, headR * 0.32, headR * 0.14, headR * 0.24);
    ctx.closePath();
    ctx.fill();

    // Animated white eyes (sharp focused squint at peak effort, lively eyes otherwise)
    ctx.fillStyle = eyeWhite;
    if (atPeak) {
      ctx.beginPath();
      ctx.moveTo(-headR * 0.22, -headR * 0.02);
      ctx.lineTo(-headR * 0.62, -headR * 0.18);
      ctx.lineTo(-headR * 0.46, headR * 0.1);
      ctx.closePath();
      ctx.moveTo(headR * 0.22, -headR * 0.02);
      ctx.lineTo(headR * 0.62, -headR * 0.18);
      ctx.lineTo(headR * 0.46, headR * 0.1);
      ctx.closePath();
      ctx.fill();
    } else {
      ctx.beginPath();
      ctx.ellipse(-headR * 0.42, -headR * 0.04, headR * 0.19, headR * 0.1, 0.24, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.ellipse(headR * 0.42, -headR * 0.04, headR * 0.19, headR * 0.1, -0.24, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Sweat droplet during peak effort
  if (atPeak) {
    ctx.fillStyle = '#38bdf8';
    const dx = isSideView ? -headR * 0.56 : headR * 0.94;
    const dy = -headR * 0.18 + (wave - 0.68) * 12;
    ctx.beginPath();
    ctx.moveTo(dx, dy - 5);
    ctx.quadraticCurveTo(dx + 4, dy + 1, dx, dy + 4);
    ctx.quadraticCurveTo(dx - 4, dy + 1, dx, dy - 5);
    ctx.fill();
  }
  ctx.restore();

  // 5) Front leg & arms (red upper suit + black knee pad, bracer & gloves)
  if (isSideView) {
    drawLimb(lh, lk, legThick, suitRed);
    ctx.save();
    ctx.fillStyle = suitBlack;
    ctx.beginPath();
    ctx.arc(lk.x, lk.y, legThick * 0.46, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    drawLimb(lk, la, legThick * 0.86, suitBlack);
    drawSneaker(la, false, ankleTilt(true));
    const lMid = { x: (ls.x + le.x) * 0.5, y: (ls.y + le.y) * 0.5 };
    drawLimb(ls, lMid, armThick * 1.12, suitBlack);
    drawLimb(lMid, le, armThick * 0.92, suitRed);
    drawLimb(le, lw, armThick * 0.86, suitBlack);
    drawHand(lw, suitBlack);
  } else {
    const lMid = { x: (ls.x + le.x) * 0.5, y: (ls.y + le.y) * 0.5 };
    drawLimb(ls, lMid, armThick * 1.12, suitBlack);
    drawLimb(lMid, le, armThick * 0.92, suitRed);
    drawLimb(le, lw, armThick * 0.86, suitBlack);
    drawHand(lw, suitBlack);
    const rMid = { x: (rs.x + re.x) * 0.5, y: (rs.y + re.y) * 0.5 };
    drawLimb(rs, rMid, armThick * 1.12, suitBlack);
    drawLimb(rMid, re, armThick * 0.92, suitRed);
    drawLimb(re, rw, armThick * 0.86, suitBlack);
    drawHand(rw, suitBlack);
  }

  // Plank flat-back alignment guide line
  if (exerciseId === 'plank') {
    ctx.save();
    ctx.strokeStyle = accentColor;
    ctx.globalAlpha = 0.55;
    ctx.setLineDash([5, 5]);
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(la.x, la.y - unit * 0.08);
    ctx.lineTo(ls.x, ls.y - unit * 0.08);
    ctx.stroke();
    ctx.restore();
  }

  // Rep badge inside demo canvas
  if (demoReps > 0) {
    ctx.save();
    ctx.font = 'bold 12px system-ui, -apple-system, sans-serif';
    const label = `REP ${demoReps}`;
    const tw = ctx.measureText(label).width;
    ctx.fillStyle = 'rgba(7, 12, 22, 0.82)';
    ctx.strokeStyle = accentColor;
    ctx.lineWidth = 1.5;
    roundRect(ctx, width - tw - 24, 10, tw + 16, 22, 11);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#f8fafc';
    ctx.fillText(label, width - tw - 16, 25);
    ctx.restore();
  }

  // Left indicator: breathing HOLD pill for isometric holds, chevron for dynamic reps
  ctx.save();
  if (isHold) {
    ctx.fillStyle = 'rgba(7, 12, 22, 0.78)';
    ctx.strokeStyle = accentColor;
    ctx.lineWidth = 1.5;
    roundRect(ctx, 10, 10, 56, 22, 11);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = accentColor;
    ctx.font = 'bold 11px system-ui, -apple-system, sans-serif';
    ctx.fillText('HOLD', 22, 25);
  } else {
    const goingDown = phaseT < 0.5;
    const arrowX = width * 0.09;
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
  }
  ctx.restore();
}

/**
 * Subtle dashed body framing silhouette drawn on the live camera canvas
 * so users know how far back to stand (first few seconds or when out of frame).
 */
export function drawFramingSilhouette(ctx, width, height, accentColor = '#22c55e', isFloor = false, message = 'Step back until your full body fits') {
  ctx.save();
  ctx.strokeStyle = accentColor;
  ctx.fillStyle = 'rgba(7, 12, 22, 0.22)';
  ctx.globalAlpha = 0.62;
  ctx.setLineDash([8, 7]);
  ctx.lineWidth = 2.5;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  const cx = width * 0.5;
  const cy = height * 0.5;
  const u = Math.min(width, height);

  if (isFloor) {
    // Horizontal side-view guide box for floor exercises
    const bw = Math.min(width * 0.78, u * 0.92);
    const bh = u * 0.36;
    roundRect(ctx, cx - bw * 0.5, cy + bh * 0.1, bw, bh, 22);
    ctx.fill();
    ctx.stroke();
  } else {
    // Standing human outline
    const headR = u * 0.085;
    const headY = height * 0.16;
    ctx.beginPath();
    ctx.arc(cx, headY, headR, 0, Math.PI * 2);
    ctx.stroke();

    // Torso
    const sY = headY + headR + u * 0.03;
    const hY = height * 0.54;
    ctx.beginPath();
    ctx.moveTo(cx - u * 0.15, sY);
    ctx.lineTo(cx + u * 0.15, sY);
    ctx.lineTo(cx + u * 0.11, hY);
    ctx.lineTo(cx - u * 0.11, hY);
    ctx.closePath();
    ctx.stroke();

    // Legs
    ctx.beginPath();
    ctx.moveTo(cx - u * 0.09, hY);
    ctx.lineTo(cx - u * 0.12, height * 0.88);
    ctx.moveTo(cx + u * 0.09, hY);
    ctx.lineTo(cx + u * 0.12, height * 0.88);
    ctx.stroke();
  }

  // Helper pill at top
  if (message) {
    ctx.setLineDash([]);
    ctx.globalAlpha = 0.92;
    ctx.font = '600 13px system-ui, -apple-system, sans-serif';
    const tw = ctx.measureText(message).width;
    const px = (width - tw - 24) * 0.5;
    const py = Math.max(12, height * 0.04);
    ctx.fillStyle = 'rgba(7, 12, 22, 0.78)';
    ctx.strokeStyle = accentColor;
    ctx.lineWidth = 1.5;
    roundRect(ctx, px, py, tw + 24, 28, 14);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#f8fafc';
    ctx.fillText(message, px + 12, py + 19);
  }
  ctx.restore();
}

/**
 * Generates biomechanically accurate, constant-limb-length landmarks for Demo Mode.
 */
export function generateDemoPose(exerciseId, phaseT) {
  const wave = 0.5 - 0.5 * Math.cos(phaseT * Math.PI * 2);
  const alt = Math.sin(phaseT * Math.PI * 2); // -1..1 alternating left/right
  const leftDrive = Math.max(0, alt);
  const rightDrive = Math.max(0, -alt);
  const lm = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, z: 0, visibility: 0.99 }));

  const set = (idx, x, y) => {
    lm[idx] = { x, y, z: 0, visibility: 0.99 };
  };

  if (exerciseId === 'pushups') {
    // True rigid-body pivot around toes (straight plank line from ankle to shoulder)
    const ax = 0.22;
    const ay = 0.83;
    const angle = 0.44 - wave * 0.26; // radians above floor (lower at bottom)
    const bodyLen = 0.48;
    const hipLen = 0.27;
    const hx = ax + Math.cos(angle) * hipLen;
    const hy = ay - Math.sin(angle) * hipLen;
    const sx = ax + Math.cos(angle) * bodyLen;
    const sy = ay - Math.sin(angle) * bodyLen;
    const kx = ax + Math.cos(angle) * 0.14;
    const ky = ay - Math.sin(angle) * 0.14;
    const wx = ax + Math.cos(0.44) * bodyLen + 0.01;
    const wy = 0.83;
    const ex = (sx + wx) * 0.5 - wave * 0.11;
    const ey = (sy + wy) * 0.5 + wave * 0.03;
    set(LM.LEFT_ANKLE, ax, ay);
    set(LM.RIGHT_ANKLE, ax, ay);
    set(LM.LEFT_KNEE, kx, ky);
    set(LM.RIGHT_KNEE, kx, ky);
    set(LM.LEFT_HIP, hx, hy);
    set(LM.RIGHT_HIP, hx, hy);
    set(LM.LEFT_SHOULDER, sx, sy);
    set(LM.RIGHT_SHOULDER, sx, sy);
    set(LM.NOSE, sx + Math.cos(angle) * 0.085, sy - Math.sin(angle) * 0.085 - 0.02);
    set(LM.LEFT_WRIST, wx, wy);
    set(LM.RIGHT_WRIST, wx, wy);
    set(LM.LEFT_ELBOW, ex, ey);
    set(LM.RIGHT_ELBOW, ex, ey);
  } else if (exerciseId === 'squats') {
    const drop = wave * 0.19;
    const hipY = 0.49 + drop;
    const kneeX = 0.50 + wave * 0.095;
    const kneeY = 0.67 + drop * 0.16;
    const sX = 0.50 + wave * 0.01;
    const sY = 0.26 + drop * 0.88;
    set(LM.LEFT_ANKLE, 0.49, 0.84);
    set(LM.RIGHT_ANKLE, 0.51, 0.84);
    set(LM.LEFT_KNEE, kneeX, kneeY);
    set(LM.RIGHT_KNEE, kneeX - 0.015, kneeY);
    set(LM.LEFT_HIP, 0.49 - wave * 0.12, hipY);
    set(LM.RIGHT_HIP, 0.505 - wave * 0.12, hipY);
    set(LM.LEFT_SHOULDER, sX, sY);
    set(LM.RIGHT_SHOULDER, sX + 0.01, sY);
    set(LM.NOSE, sX + 0.025, sY - 0.085);
    set(LM.LEFT_ELBOW, sX + 0.08 + wave * 0.04, sY + 0.08);
    set(LM.RIGHT_ELBOW, sX + 0.09 + wave * 0.04, sY + 0.08);
    set(LM.LEFT_WRIST, sX + 0.14 + wave * 0.08, sY + 0.10 - wave * 0.03);
    set(LM.RIGHT_WRIST, sX + 0.15 + wave * 0.08, sY + 0.10 - wave * 0.03);
  } else if (exerciseId === 'jumping_jacks') {
    const jump = wave * 0.045;
    const spread = wave * 0.14;
    const armY = 0.55 - wave * 0.44;
    const elbowSpread = wave * 0.10;
    const wristX = 0.14 - wave * 0.045;
    set(LM.NOSE, 0.5, 0.19 - jump);
    set(LM.LEFT_SHOULDER, 0.43, 0.28 - jump);
    set(LM.RIGHT_SHOULDER, 0.57, 0.28 - jump);
    set(LM.LEFT_ELBOW, 0.36 - elbowSpread, 0.41 - wave * 0.21 - jump);
    set(LM.RIGHT_ELBOW, 0.64 + elbowSpread, 0.41 - wave * 0.21 - jump);
    set(LM.LEFT_WRIST, 0.5 - wristX - (1 - wave) * 0.01, armY - jump);
    set(LM.RIGHT_WRIST, 0.5 + wristX + (1 - wave) * 0.01, armY - jump);
    set(LM.LEFT_HIP, 0.45, 0.51 - jump);
    set(LM.RIGHT_HIP, 0.55, 0.51 - jump);
    set(LM.LEFT_KNEE, 0.45 - spread * 0.6, 0.68 - jump);
    set(LM.RIGHT_KNEE, 0.55 + spread * 0.6, 0.68 - jump);
    set(LM.LEFT_ANKLE, 0.46 - spread, 0.84 - jump);
    set(LM.RIGHT_ANKLE, 0.54 + spread, 0.84 - jump);
  } else if (exerciseId === 'lunges') {
    // Clean upright lunge: front knee stacked over ankle, back knee drops toward floor
    const drop = wave * 0.18;
    set(LM.NOSE, 0.50, 0.19 + drop);
    set(LM.LEFT_SHOULDER, 0.49, 0.28 + drop);
    set(LM.RIGHT_SHOULDER, 0.51, 0.28 + drop);
    set(LM.LEFT_HIP, 0.49, 0.50 + drop);
    set(LM.RIGHT_HIP, 0.51, 0.50 + drop);
    set(LM.LEFT_KNEE, 0.59 + wave * 0.04, 0.67 + drop * 0.12);
    set(LM.LEFT_ANKLE, 0.63, 0.84);
    set(LM.RIGHT_KNEE, 0.41 - wave * 0.02, 0.67 + drop * 0.82);
    set(LM.RIGHT_ANKLE, 0.30, 0.83);
    set(LM.LEFT_ELBOW, 0.46, 0.41 + drop);
    set(LM.RIGHT_ELBOW, 0.54, 0.41 + drop);
    set(LM.LEFT_WRIST, 0.50, 0.50 + drop);
    set(LM.RIGHT_WRIST, 0.53, 0.50 + drop);
  } else if (exerciseId === 'bicep_curls') {
    // Elbows tucked neatly by ribs; forearms curl straight UP toward shoulders
    set(LM.NOSE, 0.5, 0.20);
    set(LM.LEFT_SHOULDER, 0.41, 0.31);
    set(LM.RIGHT_SHOULDER, 0.59, 0.31);
    set(LM.LEFT_HIP, 0.43, 0.56);
    set(LM.RIGHT_HIP, 0.57, 0.56);
    set(LM.LEFT_KNEE, 0.43, 0.72);
    set(LM.RIGHT_KNEE, 0.57, 0.72);
    set(LM.LEFT_ANKLE, 0.43, 0.84);
    set(LM.RIGHT_ANKLE, 0.57, 0.84);
    set(LM.LEFT_ELBOW, 0.38, 0.47);
    set(LM.RIGHT_ELBOW, 0.62, 0.47);
    const curlLift = wave * 0.26;
    const curlIn = Math.sin(wave * Math.PI) * 0.025;
    set(LM.LEFT_WRIST, 0.38 - curlIn, 0.62 - curlLift);
    set(LM.RIGHT_WRIST, 0.62 + curlIn, 0.62 - curlLift);
  } else if (exerciseId === 'high_knees') {
    // Alternating left & right knees with opposite arm pump!
    set(LM.NOSE, 0.5, 0.19);
    set(LM.LEFT_SHOULDER, 0.43, 0.28);
    set(LM.RIGHT_SHOULDER, 0.57, 0.28);
    set(LM.LEFT_HIP, 0.45, 0.50);
    set(LM.RIGHT_HIP, 0.55, 0.50);
    set(LM.LEFT_KNEE, 0.44, 0.68 - leftDrive * 0.22);
    set(LM.LEFT_ANKLE, 0.44, 0.84 - leftDrive * 0.20);
    set(LM.RIGHT_KNEE, 0.56, 0.68 - rightDrive * 0.22);
    set(LM.RIGHT_ANKLE, 0.56, 0.84 - rightDrive * 0.20);
    set(LM.LEFT_ELBOW, 0.38, 0.41);
    set(LM.RIGHT_ELBOW, 0.62, 0.41);
    set(LM.LEFT_WRIST, 0.39, 0.50 - rightDrive * 0.14);
    set(LM.RIGHT_WRIST, 0.61, 0.50 - leftDrive * 0.14);
  } else if (exerciseId === 'plank') {
    const breath = wave * 0.008;
    set(LM.LEFT_ANKLE, 0.22, 0.79);
    set(LM.RIGHT_ANKLE, 0.22, 0.79);
    set(LM.LEFT_KNEE, 0.35, 0.71 + breath);
    set(LM.RIGHT_KNEE, 0.35, 0.71 + breath);
    set(LM.LEFT_HIP, 0.49, 0.63 + breath);
    set(LM.RIGHT_HIP, 0.49, 0.63 + breath);
    set(LM.LEFT_SHOULDER, 0.66, 0.55 + breath);
    set(LM.RIGHT_SHOULDER, 0.66, 0.55 + breath);
    set(LM.NOSE, 0.74, 0.50 + breath);
    set(LM.LEFT_ELBOW, 0.66, 0.79);
    set(LM.RIGHT_ELBOW, 0.66, 0.79);
    set(LM.LEFT_WRIST, 0.76, 0.79);
    set(LM.RIGHT_WRIST, 0.76, 0.79);
  } else if (exerciseId === 'wall_sit') {
    const shift = wave * 0.008;
    set(LM.NOSE, 0.32, 0.32 + shift);
    set(LM.LEFT_SHOULDER, 0.31, 0.41 + shift);
    set(LM.RIGHT_SHOULDER, 0.31, 0.41 + shift);
    set(LM.LEFT_HIP, 0.31, 0.63 + shift);
    set(LM.RIGHT_HIP, 0.31, 0.63 + shift);
    set(LM.LEFT_KNEE, 0.52, 0.63 + shift);
    set(LM.RIGHT_KNEE, 0.52, 0.63 + shift);
    set(LM.LEFT_ANKLE, 0.52, 0.84);
    set(LM.RIGHT_ANKLE, 0.52, 0.84);
    set(LM.LEFT_ELBOW, 0.39, 0.52 + shift);
    set(LM.RIGHT_ELBOW, 0.39, 0.52 + shift);
    set(LM.LEFT_WRIST, 0.47, 0.57 + shift);
    set(LM.RIGHT_WRIST, 0.47, 0.57 + shift);
  } else if (exerciseId === 'sit_ups') {
    // True constant-length torso arc around hip on the mat
    const hx = 0.46;
    const hy = 0.77;
    const torsoLen = 0.25;
    const angle = Math.PI - 0.14 - wave * 1.12; // lying almost flat -> sitting upright
    const sx = hx + Math.cos(angle) * torsoLen;
    const sy = hy - Math.sin(angle) * torsoLen;
    const nx = hx + Math.cos(angle) * (torsoLen + 0.09);
    const ny = hy - Math.sin(angle) * (torsoLen + 0.09);
    set(LM.LEFT_HIP, hx, hy);
    set(LM.RIGHT_HIP, hx, hy);
    set(LM.LEFT_SHOULDER, sx, sy);
    set(LM.RIGHT_SHOULDER, sx, sy);
    set(LM.NOSE, nx, ny);
    set(LM.LEFT_ELBOW, sx + 0.06, sy - 0.05);
    set(LM.RIGHT_ELBOW, sx + 0.06, sy - 0.05);
    set(LM.LEFT_WRIST, nx + 0.02, ny - 0.01);
    set(LM.RIGHT_WRIST, nx + 0.02, ny - 0.01);
    set(LM.LEFT_KNEE, 0.61, 0.57);
    set(LM.RIGHT_KNEE, 0.61, 0.57);
    set(LM.LEFT_ANKLE, 0.74, 0.81);
    set(LM.RIGHT_ANKLE, 0.74, 0.81);
  } else if (exerciseId === 'mountain_climbers') {
    // Alternating left & right knee drives toward chest!
    set(LM.LEFT_ANKLE, 0.22 + leftDrive * 0.28, 0.81 - leftDrive * 0.12);
    set(LM.LEFT_KNEE, 0.36 + leftDrive * 0.21, 0.70 - leftDrive * 0.09);
    set(LM.RIGHT_ANKLE, 0.22 + rightDrive * 0.28, 0.81 - rightDrive * 0.12);
    set(LM.RIGHT_KNEE, 0.36 + rightDrive * 0.21, 0.70 - rightDrive * 0.09);
    set(LM.LEFT_HIP, 0.49, 0.61);
    set(LM.RIGHT_HIP, 0.49, 0.61);
    set(LM.LEFT_SHOULDER, 0.66, 0.49);
    set(LM.RIGHT_SHOULDER, 0.66, 0.49);
    set(LM.NOSE, 0.74, 0.42);
    set(LM.LEFT_ELBOW, 0.67, 0.66);
    set(LM.RIGHT_ELBOW, 0.67, 0.66);
    set(LM.LEFT_WRIST, 0.67, 0.82);
    set(LM.RIGHT_WRIST, 0.67, 0.82);
  } else if (exerciseId === 'calf_raises') {
    const lift = wave * 0.065;
    set(LM.NOSE, 0.5, 0.19 - lift);
    set(LM.LEFT_SHOULDER, 0.42, 0.28 - lift);
    set(LM.RIGHT_SHOULDER, 0.58, 0.28 - lift);
    set(LM.LEFT_HIP, 0.44, 0.52 - lift);
    set(LM.RIGHT_HIP, 0.56, 0.52 - lift);
    set(LM.LEFT_KNEE, 0.44, 0.68 - lift * 0.9);
    set(LM.RIGHT_KNEE, 0.56, 0.68 - lift * 0.9);
    set(LM.LEFT_ANKLE, 0.44, 0.83 - lift * 0.85);
    set(LM.RIGHT_ANKLE, 0.56, 0.83 - lift * 0.85);
    set(LM.LEFT_ELBOW, 0.37, 0.42 - lift);
    set(LM.RIGHT_ELBOW, 0.63, 0.42 - lift);
    set(LM.LEFT_WRIST, 0.37, 0.54 - lift);
    set(LM.RIGHT_WRIST, 0.63, 0.54 - lift);
  } else {
    // shoulder_press
    const press = wave;
    set(LM.NOSE, 0.5, 0.21);
    set(LM.LEFT_SHOULDER, 0.41, 0.32);
    set(LM.RIGHT_SHOULDER, 0.59, 0.32);
    set(LM.LEFT_HIP, 0.43, 0.57);
    set(LM.RIGHT_HIP, 0.57, 0.57);
    set(LM.LEFT_KNEE, 0.43, 0.73);
    set(LM.RIGHT_KNEE, 0.57, 0.73);
    set(LM.LEFT_ANKLE, 0.43, 0.84);
    set(LM.RIGHT_ANKLE, 0.57, 0.84);
    set(LM.LEFT_ELBOW, 0.30 + press * 0.08, 0.35 - press * 0.14);
    set(LM.RIGHT_ELBOW, 0.70 - press * 0.08, 0.35 - press * 0.14);
    set(LM.LEFT_WRIST, 0.30 + press * 0.09, 0.20 - press * 0.14);
    set(LM.RIGHT_WRIST, 0.70 - press * 0.09, 0.20 - press * 0.14);
  }

  return lm;
}
