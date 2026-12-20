/**
 * GarryFit AI — Main Application Controller
 */

import { EXERCISES, getExerciseById, estimateCalories } from './exercises.js';
import {
  loadPoseLandmarker,
  drawPoseOverlay,
  drawHumanDemoFigure,
  drawFramingSilhouette,
  getVideoDrawRect,
  generateDemoPose,
  isPoseModelCached,
  preloadPoseModelForOffline
} from './pose.js';
import { RepCounter } from './counter.js';
import {
  toDateKey,
  formatDateLabel,
  needsFirstRunSetup,
  markFirstRunSetupDone,
  listProfiles,
  setActiveProfile,
  createTempProfile,
  deleteProfile,
  loadProfile,
  saveProfile,
  loadTargets,
  saveTargets,
  loadSessions,
  addSession,
  deleteSession,
  clearTodaySessions,
  clearAllSessions,
  getDaySummary,
  getRecentDays,
  getCurrentStreak,
  exportAllDataJSON,
  importAllDataJSON
} from './storage.js';
import {
  APP_VERSION,
  loadRoutines,
  saveCustomRoutine,
  deleteCustomRoutine,
  computeBadges,
  renderHeatmapHTML,
  shareWorkoutStoryCard,
  shareDaySummaryCard,
  loadTheme,
  saveAndApplyTheme,
  applyTheme,
  checkForGitHubUpdate
} from './features.js';
import { buildSessionReport, renderReportHTML, formatDuration } from './report.js';
import {
  initAndroidShell,
  nativeHaptic,
  nativeSpeak,
  DEFAULT_REMINDER_TIMES,
  scheduleDefaultDailyReminders,
  sendTestNotification,
  setNativeKeepAwake,
  setupBackGesture
} from './android.js';
import {
  setSoundEnabled,
  unlockAudio,
  playTap,
  playSaveSuccess,
  playCountdownTick,
  playGoHorn,
  playDepthTick,
  playFormWarning,
  playRepPing,
  playHoldTick,
  playHalfwayCue,
  playFinalStretch,
  playMilestone,
  playVictoryFanfare,
  playBadgeUnlock,
  playRestTick,
  playRestOver,
  playStopChime,
  playTestSound,
  playTestCheer
} from './sound.js';

const VIEW_ORDER = ['today', 'exercises', 'history', 'settings', 'about'];

// App state
const state = {
  view: 'today',
  lastTabView: 'today',
  exerciseCategory: 'all',
  exerciseSearch: '',
  expandedExercises: new Set(),
  cameraTrackStartMs: 0,
  outOfFrameSinceMs: 0,
  autoPausedByFrame: false,
  profile: loadProfile(),
  targets: loadTargets(),
  sessions: loadSessions(),
  activeExerciseId: EXERCISES[0].id,
  selectedHistoryDate: toDateKey(),
  chartMetric: 'calories',

  // Live tracker runtime
  mode: 'idle', // 'idle' | 'camera' | 'manual'
  freeMode: false, // true = unlimited open count until Stop & Report is pressed
  activeRoutine: null, // { id, name, restSec, steps, index }
  lastReport: null,
  restTimerId: null,
  restRemainingSec: 0,
  restTotalSec: 45,
  restOnDone: null,
  facingMode: 'user', // 'user' (front) | 'environment' (back)
  cameraFit: 'contain', // 'contain' (uncropped widest FOV) | 'cover' (filled)
  wakeLock: null,
  deferredInstallPrompt: null,
  running: false,
  countdownActive: false,
  counter: new RepCounter(EXERCISES[0]),
  stream: null,
  landmarker: null,
  rafId: null,
  timerInterval: null,
  sessionStartMs: 0,
  elapsedSec: 0,
  lastVideoTime: -1,
  lastDetectMs: 0,
  lastObservedPhase: '',
  introDemoRafId: null,
  introDemoCancel: null,
  cameraRunId: 0,
  audioCtx: null
};

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => Array.from(document.querySelectorAll(sel));

/* ---------------- Audio & Voice Coach ---------------- */
function ensureAudio() {
  setSoundEnabled(state.profile?.soundEnabled !== false);
  unlockAudio();
}

function playTone(freq = 660, duration = 0.09, type = 'sine', gainVal = 0.14) {
  void freq; void duration; void type; void gainVal;
  playRepPing(1, 10);
}

function playCompleteChord() {
  playVictoryFanfare();
}

function speak(text, force = false) {
  if (!state.profile.voiceEnabled && !force) return;
  if (nativeSpeak(text)) return;
  if (!('speechSynthesis' in window)) return;
  try {
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    utter.rate = 1.08;
    utter.pitch = 1.0;
    utter.volume = 0.95;
    window.speechSynthesis.speak(utter);
  } catch { /* ignore */ }
}

function showToast(msg) {
  const el = $('#toastMsg');
  el.textContent = msg;
  el.classList.remove('is-hidden');
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => el.classList.add('is-hidden'), 2600);
}

/* ---------------- Navigation & Smooth View Transitions ---------------- */
let backNav = null;

function switchView(viewName, { fromBack = false } = {}) {
  const prevView = state.view;
  if (prevView === 'live' && viewName !== 'live' && state.running) {
    stopLiveEngine(true);
  }
  const prevIdx = VIEW_ORDER.indexOf(prevView);
  const nextIdx = VIEW_ORDER.indexOf(viewName);
  const movingLeft = prevIdx !== -1 && nextIdx !== -1 && nextIdx < prevIdx;

  state.view = viewName;
  if (viewName !== 'live') {
    state.lastTabView = viewName;
  }
  $$('.nav-tab').forEach((btn) => {
    const active = btn.dataset.view === viewName;
    btn.classList.toggle('is-active', active);
    btn.setAttribute('aria-selected', String(active));
  });
  $$('.view-section').forEach((sec) => {
    const isTarget = sec.id === `view-${viewName}`;
    sec.classList.remove('slide-from-left');
    sec.classList.toggle('is-active', isTarget);
    if (isTarget && movingLeft) sec.classList.add('slide-from-left');
  });

  if (!fromBack && prevView !== viewName && viewName !== 'today') {
    backNav?.pushLayer();
  }

  if (viewName === 'today') renderTodayView();
  if (viewName === 'exercises') renderTodayView();
  if (viewName === 'live') syncLiveSelectors();
  if (viewName === 'history') renderHistoryView();
  if (viewName === 'settings') renderSettingsForm();
}

/**
 * Smooth animated count-up for KPI digits (calories, reps, daily goal %).
 */
function animateNumber(el, target, { decimals = 0, suffix = '', duration = 420 } = {}) {
  if (!el) return;
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const endVal = Number(target) || 0;
  if (reduce || endVal === 0) {
    el.textContent = `${endVal.toFixed(decimals)}${suffix}`;
    return;
  }
  const startVal = Number(el.dataset.lastNum || 0);
  el.dataset.lastNum = String(endVal);
  if (Math.abs(endVal - startVal) < 0.05) {
    el.textContent = `${endVal.toFixed(decimals)}${suffix}`;
    return;
  }
  const startMs = performance.now();
  const tick = (now) => {
    const p = Math.min(1, (now - startMs) / duration);
    const eased = 1 - Math.pow(1 - p, 3);
    const cur = startVal + (endVal - startVal) * eased;
    el.textContent = `${cur.toFixed(decimals)}${suffix}`;
    if (p < 1) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

/**
 * Material-style touch ripple feedback for mobile buttons, tabs & chips.
 */
function setupTouchRipples() {
  document.addEventListener('pointerdown', (e) => {
    unlockAudio();
    const host = e.target.closest('.btn, .nav-tab, .preset-btn, .toggle-chip, .day-bar-btn, .profile-chip, .btn-free-toggle');
    if (!host || host.disabled) return;
    if (!host.matches('#btnManualRep, #btnFinishReport, #btnResetSession, #btnTestSound')) {
      playTap();
    }
    const rect = host.getBoundingClientRect();
    const size = Math.max(rect.width, rect.height) * 0.72;
    const ripple = document.createElement('span');
    ripple.className = 'touch-ripple';
    ripple.style.width = `${size}px`;
    ripple.style.height = `${size}px`;
    ripple.style.left = `${e.clientX - rect.left - size / 2}px`;
    ripple.style.top = `${e.clientY - rect.top - size / 2}px`;
    host.appendChild(ripple);
    setTimeout(() => ripple.remove(), 560);
  }, { passive: true });
}

/* ---------------- Header & Ring Helpers ---------------- */
function setRingProgress(circleEl, pct, circumference) {
  const clamped = Math.max(0, Math.min(100, pct));
  const offset = circumference - (clamped / 100) * circumference;
  circleEl.style.strokeDashoffset = String(offset);
}

function vibrate(pattern) {
  if (!state.profile.vibrateEnabled) return;
  const kind = Array.isArray(pattern) ? 'success' : Number(pattern) >= 70 ? 'heavy' : 'light';
  nativeHaptic(kind);
}

async function requestWakeLock() {
  setNativeKeepAwake(true);
  try {
    if ('wakeLock' in navigator && !state.wakeLock) {
      state.wakeLock = await navigator.wakeLock.request('screen');
      state.wakeLock.addEventListener('release', () => {
        state.wakeLock = null;
      });
    }
  } catch { /* ignore unsupported or blocked wake lock */ }
}

function releaseWakeLock() {
  setNativeKeepAwake(false);
  try {
    if (state.wakeLock) {
      state.wakeLock.release().catch(() => {});
      state.wakeLock = null;
    }
  } catch { /* ignore */ }
}

function isMobileDevice() {
  return window.matchMedia('(max-width: 768px)').matches ||
    /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
}

function shouldMirrorVideo() {
  return state.facingMode === 'user' && Boolean(state.profile.mirrorCamera);
}

function updateStreakBadge() {
  const streak = getCurrentStreak(state.sessions);
  const el = $('#streakValue');
  if (el) el.textContent = isMobileDevice() ? `${streak}d` : `${streak} day${streak === 1 ? '' : 's'}`;
  updateHeaderProfileChip();
}

function updateHeaderProfileChip() {
  const name = state.profile?.name || 'Guest';
  const nameEl = $('#headerProfileName');
  const dotEl = $('#headerAvatarDot');
  if (nameEl) nameEl.textContent = name;
  if (dotEl) dotEl.textContent = (name.trim()[0] || 'G').toUpperCase();
}

function reloadActiveProfileData() {
  if (state.running) stopLiveEngine(true);
  state.profile = loadProfile();
  setSoundEnabled(state.profile.soundEnabled !== false);
  state.targets = loadTargets();
  state.sessions = loadSessions();
  state.selectedHistoryDate = toDateKey();
  updateHeaderProfileChip();
  renderTodayView();
  syncLiveSelectors();
  if (state.view === 'history') renderHistoryView();
  if (state.view === 'settings') renderSettingsForm();
}

function updateOnlineBanner() {
  const banner = $('#offlineBanner');
  if (!banner) return;
  banner.classList.toggle('is-hidden', navigator.onLine);
}

async function refreshOfflineAiBadge() {
  const badge = $('#offlineAiBadge');
  const btn = $('#btnCacheOfflineModel');
  if (!badge) return;
  const cached = await isPoseModelCached();
  if (cached) {
    badge.textContent = 'Ready Offline';
    badge.classList.add('is-ready');
    if (btn) btn.textContent = 'Cached ✓';
  } else {
    badge.textContent = navigator.onLine ? 'Not cached yet' : 'Offline (Manual OK)';
    badge.classList.remove('is-ready');
    if (btn) btn.textContent = 'Save AI for Offline';
  }
}

function renderRoutinesStrip() {
  const strip = $('#routinesStrip');
  if (!strip) return;
  const routines = loadRoutines();
  strip.innerHTML = routines
    .map((r, idx) => {
      const summary = r.steps
        .map((st) => {
          const ex = getExerciseById(st.exerciseId);
          return `${ex.shortName} ${st.target}${ex.isHold ? 's' : ''}`;
        })
        .join(' → ');
      return `
        <div class="routine-card" style="--stagger-i:${idx}">
          <div class="routine-card-top">
            <div class="routine-title"><span>${r.emoji || '⭐'}</span><span>${r.name}</span></div>
            <span class="pill-badge pill-muted">${r.restSec}s rest</span>
          </div>
          <div class="routine-steps-text">${summary}</div>
          <div class="routine-card-actions">
            <button type="button" class="btn btn-primary btn-sm" data-start-routine="${r.id}">Start Routine</button>
            ${r.isCustom ? `<button type="button" class="btn btn-ghost btn-sm" data-del-routine="${r.id}" title="Delete routine">✕</button>` : ''}
          </div>
        </div>
      `;
    })
    .join('');
}

function startRoutine(routineId) {
  const r = loadRoutines().find((x) => x.id === routineId);
  if (!r || !r.steps?.length) return;
  state.activeRoutine = { ...r, index: 0 };
  const first = r.steps[0];
  state.freeMode = false;
  state.activeExerciseId = first.exerciseId;
  setExerciseTarget(first.exerciseId, first.target);
  switchView('live');
  showToast(`Routine: ${r.name} (1/${r.steps.length})`);
}

function openRestTimer(seconds = 45, onDone = null) {
  const modal = $('#restTimerModal');
  if (!modal) {
    onDone?.();
    return;
  }
  clearInterval(state.restTimerId);
  state.restTotalSec = Math.max(5, Number(seconds) || 45);
  state.restRemainingSec = state.restTotalSec;
  state.restOnDone = onDone;

  const updateUI = () => {
    $('#restSecondsLeft').textContent = String(state.restRemainingSec);
    setRingProgress($('#restRingCircle'), (state.restRemainingSec / state.restTotalSec) * 100, 477.52);
    const breathEl = $('#restBreathLabel');
    if (breathEl) {
      const elapsed = state.restTotalSec - state.restRemainingSec;
      breathEl.textContent = (elapsed % 8) < 4 ? 'Inhale…' : 'Exhale…';
    }
  };
  updateUI();
  modal.classList.remove('is-hidden');
  backNav?.pushLayer();

  state.restTimerId = setInterval(() => {
    state.restRemainingSec -= 1;
    if (state.restRemainingSec > 0 && state.restRemainingSec <= 3) {
      playRestTick();
      vibrate(35);
    }
    if (state.restRemainingSec <= 0) {
      closeRestTimer(true);
      return;
    }
    updateUI();
  }, 1000);
}

function closeRestTimer(completed = false) {
  clearInterval(state.restTimerId);
  state.restTimerId = null;
  $('#restTimerModal')?.classList.add('is-hidden');
  if (completed) {
    playRestOver();
    vibrate([60, 40, 100]);
    speak('Rest over! Go!');
  }
  const cb = state.restOnDone;
  state.restOnDone = null;
  if (completed && cb) cb();
}

function openRoutineBuilder() {
  const list = $('#routinePickerList');
  if (!list) return;
  list.innerHTML = EXERCISES.map(
    (ex, idx) => `
      <div class="routine-pick-row">
        <label>
          <input type="checkbox" data-rpick="${ex.id}" ${idx < 3 ? 'checked' : ''} />
          <span>${ex.name}</span>
        </label>
        <input type="number" min="5" max="180" value="${ex.defaultTarget}" data-rtarget="${ex.id}" aria-label="${ex.name} target" />
      </div>
    `
  ).join('');
  $('#routineModal').classList.remove('is-hidden');
  backNav?.pushLayer();
}

/* ---------------- Water Intake Mini Tracker ---------------- */
const WATER_GOAL = 8;
function waterStorageKey(dateKey = toDateKey()) {
  const pid = state.profile?.id || 'default';
  return `garryfit_water_${pid}_${dateKey}`;
}
function loadWaterCount(dateKey = toDateKey()) {
  return Math.max(0, Number(localStorage.getItem(waterStorageKey(dateKey)) || 0));
}
function saveWaterCount(count, dateKey = toDateKey()) {
  localStorage.setItem(waterStorageKey(dateKey), String(Math.max(0, Math.min(20, count))));
}
function renderWaterCard() {
  const count = loadWaterCount();
  const txt = $('#waterCountText');
  const bar = $('#waterBarFill');
  if (txt) txt.textContent = `${count} / ${WATER_GOAL} glasses`;
  if (bar) bar.style.width = `${Math.min(100, (count / WATER_GOAL) * 100)}%`;
}

/* ---------------- View 1: Today Plan ---------------- */
function renderTodayView() {
  renderRoutinesStrip();
  renderWaterCard();
  state.sessions = loadSessions();
  const todayKey = toDateKey();
  const summary = getDaySummary(todayKey, state.sessions);
  updateStreakBadge();

  $('#todayDateLabel').textContent = `Today's Workout Plan · ${new Date().toLocaleDateString(undefined, {
    weekday: 'long',
    month: 'short',
    day: 'numeric'
  })}`;

  // Exercise completion calculation
  let totalTarget = 0;
  let totalDoneCapped = 0;
  for (const ex of EXERCISES) {
    const target = Number(state.targets[ex.id] || ex.defaultTarget);
    const done = summary.byExercise[ex.id] || 0;
    totalTarget += target;
    totalDoneCapped += Math.min(target, done);
  }
  const overallPct = totalTarget > 0 ? Math.round((totalDoneCapped / totalTarget) * 100) : 0;

  animateNumber($('#dailyRingPct'), overallPct, { suffix: '%' });
  setRingProgress($('#dailyRingCircle'), overallPct, 364.42);

  animateNumber($('#todayCalories'), summary.totalCalories, { decimals: 1 });
  $('#todayCalGoalText').textContent = `Goal: ${state.profile.dailyCalorieGoal} kcal`;
  const calPct = Math.min(100, (summary.totalCalories / Math.max(1, state.profile.dailyCalorieGoal)) * 100);
  $('#todayCalBar').style.width = `${calPct}%`;

  animateNumber($('#todayReps'), summary.totalReps);
  $('#todaySetsText').textContent = `${summary.sessionCount} set${summary.sessionCount === 1 ? '' : 's'} done`;
  $('#todayTime').textContent = formatDuration(summary.totalDurationSec);
  $('#todayFormText').textContent = summary.avgFormScore ? `Avg form: ${summary.avgFormScore}%` : 'Avg form: —';

  const grid = $('#exerciseGrid');
  const q = (state.exerciseSearch || '').trim().toLowerCase();
  const cat = state.exerciseCategory || 'all';
  const filtered = EXERCISES.filter((ex) => {
    const isHoldEx = Boolean(ex.isHold || ex.trackingMode === 'plank' || ex.trackingMode === 'wall_sit');
    const matchCat = cat === 'all' || (cat === 'Holds' ? isHoldEx : ex.category === cat);
    const matchQuery = !q ||
      ex.name.toLowerCase().includes(q) ||
      ex.category.toLowerCase().includes(q) ||
      ex.muscles.some((m) => m.toLowerCase().includes(q));
    return matchCat && matchQuery;
  });

  if (filtered.length === 0) {
    grid.innerHTML = `<div class="ex-empty-msg">No exercises match "${q || cat}". Try clearing your search.</div>`;
    return;
  }

  grid.innerHTML = filtered.map((ex, idx) => {
    const target = Number(state.targets[ex.id] || ex.defaultTarget);
    const done = summary.byExercise[ex.id] || 0;
    const isDone = done >= target;
    const isHoldEx = Boolean(ex.isHold || ex.trackingMode === 'plank' || ex.trackingMode === 'wall_sit');
    const pct = Math.min(100, Math.round((done / Math.max(1, target)) * 100));
    const estCal = estimateCalories(ex, target, target * 2.4, state.profile.weightKg);
    const isExpanded = state.expandedExercises.has(ex.id);

    return `
      <article class="card ex-card ${isDone ? 'is-done' : ''} ${isExpanded ? 'is-expanded' : ''}" style="--accent:${ex.accent};--stagger-i:${idx}">
        <div class="ex-card-header-tap" data-toggle-ex="${ex.id}" role="button" tabindex="0" aria-expanded="${isExpanded}">
          <div class="ex-title-group">
            <div class="ex-icon" style="color:${ex.accent};border-color:${ex.accent}44;background:${ex.accent}18">
              ${ex.icon}
            </div>
            <div>
              <h3>${ex.name}</h3>
              <div class="ex-meta">${ex.category} · ${ex.difficulty} · ~${estCal.toFixed(1)} kcal</div>
            </div>
          </div>
          <div class="ex-header-right">
            <span class="ex-status-tag ${isDone ? 'done' : ''}">${isDone ? 'Done' : `${done}/${target}`}</span>
            <span class="ex-expand-btn" aria-hidden="true">⌄</span>
          </div>
        </div>

        <div class="ex-details">
          <div class="ex-target-row">
            <div>
              <span class="stat-label">${isHoldEx ? 'Target Secs' : 'Target Reps'}</span>
              <div class="ex-est-cal">MET ${ex.met} · ~${estCal.toFixed(1)} kcal</div>
            </div>
            <div class="stepper">
              <button type="button" data-step="-5" data-ex="${ex.id}" title="Decrease target">−</button>
              <input type="number" min="1" max="200" value="${target}" data-target-input="${ex.id}" aria-label="${ex.name} target reps" />
              <button type="button" data-step="5" data-ex="${ex.id}" title="Increase target">+</button>
            </div>
          </div>

          <div class="ex-prog-wrap">
            <div class="ex-prog-labels">
              <span>Today's Progress</span>
              <strong>${pct}%</strong>
            </div>
            <div class="ex-prog-track">
              <div class="ex-prog-fill" style="width:${pct}%;background:${ex.accent}"></div>
            </div>
          </div>

          <div class="ex-muscles">
            ${ex.muscles.map((m) => `<span class="muscle-chip">${m}</span>`).join('')}
          </div>

          <p class="ex-tip">${ex.cameraTip}</p>
        </div>

        <div class="ex-actions">
          <button type="button" class="btn btn-secondary btn-sm" data-view-demo="${ex.id}" title="Watch animated form demo">Demo</button>
          <button type="button" class="btn btn-primary btn-sm" data-start-ex="${ex.id}">Start Live</button>
        </div>
      </article>
    `;
  }).join('');
}

function setExerciseTarget(exId, value) {
  const clean = Math.max(1, Math.min(200, Math.round(Number(value) || 10)));
  state.targets[exId] = clean;
  saveTargets(state.targets);
  if (state.activeExerciseId === exId) {
    $('#liveTargetInput').value = String(clean);
    $('#liveRepTarget').textContent = String(clean);
    updateLiveHUD();
  }
}

/* ---------------- View 2: Live Tracker ---------------- */
function populateExerciseDropdown() {
  const select = $('#liveExerciseSelect');
  select.innerHTML = EXERCISES.map(
    (ex) => `<option value="${ex.id}">${ex.name} (${ex.category})</option>`
  ).join('');
}

function syncLiveSelectors() {
  const ex = getExerciseById(state.activeExerciseId);
  const target = Number(state.targets[ex.id] || ex.defaultTarget);
  $('#liveExerciseSelect').value = ex.id;
  $('#liveTargetInput').value = String(target);
  $('#liveRepTarget').textContent = String(target);

  $('#idleExerciseIcon').innerHTML = ex.icon;
  $('#idleExerciseIcon').style.color = ex.accent;
  $('#idleExerciseIcon').style.borderColor = `${ex.accent}55`;
  $('#idleExerciseIcon').style.background = `${ex.accent}1f`;
  $('#idleExerciseTitle').textContent = state.freeMode
    ? `${ex.name} — Free Count (No Limit)`
    : `${ex.name} — Target ${target} reps`;
  $('#idleCameraTip').textContent = ex.cameraTip;
  $('#liveCameraTip').textContent = ex.cameraTip;

  const targetInput = $('#liveTargetInput');
  const freeBtn = $('#btnFreeMode');
  targetInput.disabled = state.freeMode;
  if (freeBtn) {
    freeBtn.classList.toggle('is-active', state.freeMode);
    freeBtn.textContent = state.freeMode ? '∞ Free ON' : '∞ Free';
  }

  $('#liveFormTips').innerHTML = ex.formTips.map((tip) => `<li>${tip}</li>`).join('');
  $('#livePresetRow').innerHTML =
    `<button type="button" class="preset-btn ${state.freeMode ? 'is-active' : ''}" data-preset="free">∞ Free</button>` +
    ex.targetPresets
      .map(
        (n) => `<button type="button" class="preset-btn ${!state.freeMode && n === target ? 'is-active' : ''}" data-preset="${n}">${n}</button>`
      )
      .join('');

  $('#btnToggleVoice').textContent = `Voice: ${state.profile.voiceEnabled ? 'On' : 'Off'}`;
  $('#btnToggleWide').textContent = state.cameraFit === 'contain' ? 'Wide: On' : 'Fill';
  $('#btnFlipCamera').textContent = state.facingMode === 'user' ? 'Front Cam' : 'Back Cam';
  $('#webcamVideo').classList.toggle('is-mirrored', shouldMirrorVideo());
  $('#webcamVideo').classList.toggle('is-fill', state.cameraFit === 'cover');
  $('#liveRingCircle').style.stroke = ex.accent;

  if (!state.running) {
    state.counter.setExercise(ex);
    state.elapsedSec = 0;
  }
  updateLiveHUD();
}

function setAiStatus(text, style = '') {
  const pill = $('#aiStatusPill');
  pill.className = `status-pill ${style}`;
  $('#aiStatusText').textContent = text;
}

function resizeCanvasToStage() {
  const wrap = $('#stageWrap');
  const canvas = $('#poseCanvas');
  const rect = wrap.getBoundingClientRect();
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = Math.max(320, Math.floor(rect.width * dpr));
  const h = Math.max(200, Math.floor(rect.height * dpr));
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }
  return { width: w, height: h, ctx: canvas.getContext('2d') };
}

function updateLiveHUD(metricText = '', phase = '', cue = '', goodForm = true) {
  const ex = getExerciseById(state.activeExerciseId);
  const target = Math.max(1, Number($('#liveTargetInput').value) || ex.defaultTarget);
  const count = state.counter.count;
  const isFree = state.freeMode;
  const pct = isFree ? (count > 0 ? 100 : 0) : Math.min(100, (count / target) * 100);

  $('#liveRepCount').textContent = String(count);
  const repSub = $('#liveRepTarget')?.parentElement;
  if (repSub) {
    repSub.innerHTML = isFree
      ? `Free Count (<span id="liveRepTarget">∞</span>)`
      : `of <span id="liveRepTarget">${target}</span> reps`;
  }
  const hudBig = $('#hudRepBig');
  const hudTgt = $('#hudRepTarget');
  const hudSep = hudBig?.nextElementSibling;
  if (hudBig) hudBig.textContent = String(count);
  if (hudSep) hudSep.textContent = isFree ? '·' : '/';
  if (hudTgt) hudTgt.textContent = isFree ? '∞' : String(target);
  setRingProgress($('#liveRingCircle'), pct, 477.52);

  const cals = estimateCalories(ex, count, state.elapsedSec, state.profile.weightKg);
  $('#liveCaloriesVal').textContent = `${cals.toFixed(1)} kcal`;
  const remLabel = $('#liveRemainingLabel');
  if (remLabel) remLabel.textContent = isFree ? 'Mode' : 'Left';
  $('#liveRemainingVal').textContent = isFree ? '∞ Free' : String(Math.max(0, target - count));
  const pace = count > 0 && state.elapsedSec > 0 ? `${(state.elapsedSec / count).toFixed(1)}s` : '—';
  $('#livePaceVal').textContent = pace;

  const mins = String(Math.floor(state.elapsedSec / 60)).padStart(2, '0');
  const secs = String(Math.floor(state.elapsedSec % 60)).padStart(2, '0');
  $('#hudTimerVal').textContent = `${mins}:${secs}`;

  if (phase) $('#hudPhaseVal').textContent = phase;
  if (metricText) $('#hudMetricVal').textContent = metricText;
  if (cue) {
    const banner = $('#coachBanner');
    banner.textContent = cue;
    banner.classList.toggle('is-warn', !goodForm);
  }

  $('#btnFinishReport').disabled = count === 0 && !state.running;
}

function triggerRepFlash(count) {
  const flash = $('#repFlash');
  flash.textContent = `${count}`;
  flash.classList.remove('is-hidden');
  flash.style.animation = 'none';
  void flash.offsetWidth;
  flash.style.animation = '';
  clearTimeout(triggerRepFlash._t);
  triggerRepFlash._t = setTimeout(() => flash.classList.add('is-hidden'), 520);

  // Subtle bounce on live rep badge & progress ring
  for (const el of [$('#stageRepBadge'), $('.counter-ring-box')]) {
    if (!el) continue;
    el.classList.remove('is-rep-bounce');
    void el.offsetWidth;
    el.classList.add('is-rep-bounce');
  }
}

let confettiRafId = null;
function launchConfetti() {
  const canvas = $('#confettiCanvas');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  const w = (canvas.width = window.innerWidth);
  const h = (canvas.height = window.innerHeight);
  canvas.classList.remove('is-hidden');
  cancelAnimationFrame(confettiRafId);

  const colors = ['#22c55e', '#4ade80', '#38bdf8', '#f59e0b', '#f8fafc', '#a78bfa'];
  const particles = Array.from({ length: 56 }, () => ({
    x: w * (0.25 + Math.random() * 0.5),
    y: h * 0.32,
    vx: (Math.random() - 0.5) * 10,
    vy: -6 - Math.random() * 9,
    size: 5 + Math.random() * 6,
    rot: Math.random() * Math.PI * 2,
    vrot: (Math.random() - 0.5) * 0.25,
    color: colors[Math.floor(Math.random() * colors.length)],
    life: 1
  }));

  const step = () => {
    ctx.clearRect(0, 0, w, h);
    let alive = false;
    for (const p of particles) {
      p.vy += 0.28;
      p.x += p.vx;
      p.y += p.vy;
      p.rot += p.vrot;
      p.life -= 0.014;
      if (p.life > 0 && p.y < h + 20) {
        alive = true;
        ctx.save();
        ctx.globalAlpha = Math.max(0, p.life);
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.fillStyle = p.color;
        ctx.fillRect(-p.size / 2, -p.size / 2, p.size, p.size * 0.65);
        ctx.restore();
      }
    }
    if (alive) {
      confettiRafId = requestAnimationFrame(step);
    } else {
      ctx.clearRect(0, 0, w, h);
      canvas.classList.add('is-hidden');
    }
  };
  confettiRafId = requestAnimationFrame(step);
}

function onRepCounted(count) {
  const ex = getExerciseById(state.activeExerciseId);
  const target = Math.max(1, Number($('#liveTargetInput').value) || 10);
  const isHold = Boolean(ex.isHold);
  triggerRepFlash(count);
  updateLiveHUD();

  if (!state.freeMode && count >= target) {
    // Full stadium cheer + applause plays in finishAndShowReport (so epic PR cheer stacks cleanly)
    vibrate([80, 60, 140]);
    speak(`Target reached! ${count} ${isHold ? 'seconds' : 'completed'}. Great job!`);
    setTimeout(() => finishAndShowReport(), 400);
  } else if (!state.freeMode) {
    const left = target - count;
    const halfway = Math.floor(target / 2);
    vibrate(45);
    if (target >= 6 && count === halfway) {
      playHalfwayCue();
      speak(isHold ? 'Halfway! Keep holding!' : `${count}! Halfway there!`);
    } else if (left === 1 && target >= 4) {
      playFinalStretch(true);
      speak(isHold ? 'One second!' : 'Last one!');
    } else if (left === 3 && target >= 8) {
      playFinalStretch(false);
      speak(isHold ? 'Three seconds left!' : `${count}! Three left!`);
    } else if (isHold) {
      playHoldTick(count, target);
      if (count % 5 === 0 || left <= 5) speak(String(count));
    } else {
      playRepPing(count, target);
      speak(String(count));
    }
  } else if (count > 0 && count % 10 === 0) {
    playMilestone();
    vibrate([60, 40, 80]);
    speak(`${count} ${isHold ? 'seconds' : 'reps'}! Keep going!`);
  } else if (isHold) {
    playHoldTick(count, 0);
  } else {
    playRepPing(count, 0);
    vibrate(45);
    speak(String(count));
  }
}

function startSessionTimer() {
  clearInterval(state.timerInterval);
  state.sessionStartMs = performance.now();
  state.elapsedSec = 0;
  state.timerInterval = setInterval(() => {
    if (!state.running || state.countdownActive) return;
    state.elapsedSec = Math.floor((performance.now() - state.sessionStartMs) / 1000);
    updateLiveHUD();
  }, 250);
}

function runCountdown(onDone) {
  state.countdownActive = true;
  const overlay = $('#countdownOverlay');
  const numEl = $('#countdownNumber');
  let n = 3;
  overlay.classList.remove('is-hidden');
  numEl.textContent = String(n);
  playCountdownTick(n);

  const iv = setInterval(() => {
    n -= 1;
    if (n > 0) {
      numEl.textContent = String(n);
      playCountdownTick(n);
    } else {
      clearInterval(iv);
      numEl.textContent = 'GO!';
      playGoHorn();
      speak('Go!');
      setTimeout(() => {
        overlay.classList.add('is-hidden');
        state.countdownActive = false;
        state.sessionStartMs = performance.now();
        onDone?.();
      }, 420);
    }
  }, 750);
}

function getDemoPhaseLabel(ex, phaseT) {
  const isPeak = phaseT > 0.35 && phaseT < 0.65;
  if (ex.id === 'plank' || ex.id === 'wall_sit') return 'HOLD STEADY';
  if (ex.id === 'jumping_jacks') return isPeak ? 'OPEN WIDE' : 'CLOSE IN';
  if (ex.id === 'high_knees') return isPeak ? 'KNEE HIGH' : 'SWITCH LEG';
  if (ex.id === 'mountain_climbers') return isPeak ? 'DRIVE KNEE' : 'SWITCH LEG';
  if (ex.id === 'calf_raises') return isPeak ? 'RISE HIGH' : 'LOWER DOWN';
  if (ex.id === 'sit_ups') return isPeak ? 'CURL UP' : 'LOWER BACK';
  if (ex.id === 'shoulder_press') return isPeak ? 'PRESS UP' : 'LOWER DOWN';
  if (ex.id === 'bicep_curls') return isPeak ? 'CURL UP' : 'EXTEND';
  return isPeak ? 'HOLD LOW' : 'DRIVE UP';
}

/* ---------------- Standalone Exercise Form Demo Modal ---------------- */
let exDemoRafId = null;
let exDemoId = EXERCISES[0].id;
let exDemoPaused = false;
let exDemoSpeed = 1;
let exDemoElapsed = 0;
let exDemoLastNow = 0;

function stopExerciseDemoModal() {
  if (exDemoRafId) {
    cancelAnimationFrame(exDemoRafId);
    exDemoRafId = null;
  }
  $('#exerciseDemoModal')?.classList.add('is-hidden');
}

function renderExerciseDemoContent(exId) {
  const ex = getExerciseById(exId);
  exDemoId = ex.id;
  exDemoElapsed = 0;
  exDemoPaused = false;
  exDemoLastNow = performance.now();

  $('#exDemoCatBadge').textContent = ex.category;
  $('#exDemoDiffBadge').textContent = ex.isHold ? `${ex.difficulty} · Hold` : ex.difficulty;
  $('#exDemoTitle').textContent = ex.name;
  $('#exDemoMuscles').innerHTML = ex.muscles.map((m) => `<span class="muscle-chip">${m}</span>`).join('');
  $('#exDemoTips').innerHTML = ex.formTips.map((t) => `<li>${t}</li>`).join('');
  $('#exDemoCamTip').textContent = ex.cameraTip;
  $('#exDemoPauseBadge')?.classList.add('is-hidden');
  const pBtn = $('#btnExDemoPause');
  if (pBtn) pBtn.textContent = 'Pause';
  const sBtn = $('#btnExDemoSpeed');
  if (sBtn) sBtn.textContent = exDemoSpeed === 1 ? '1x' : '0.6x';
}

function openExerciseDemoModal(exId) {
  const modal = $('#exerciseDemoModal');
  const canvas = $('#exDemoCanvas');
  if (!modal || !canvas) return;
  stopExerciseDemoModal();
  renderExerciseDemoContent(exId);
  modal.classList.remove('is-hidden');
  backNav?.pushLayer();

  const ctx = canvas.getContext('2d');
  const tick = () => {
    if (modal.classList.contains('is-hidden')) return;
    const ex = getExerciseById(exDemoId);
    const now = performance.now();
    const dt = Math.min(80, Math.max(0, now - exDemoLastNow));
    exDemoLastNow = now;
    if (!exDemoPaused) exDemoElapsed += dt * exDemoSpeed;

    const repPeriod = ex.id === 'high_knees' || ex.id === 'jumping_jacks' || ex.id === 'mountain_climbers' ? 1200 : 1900;
    const phaseT = (exDemoElapsed % repPeriod) / repPeriod;
    const repNum = ex.isHold ? Math.floor(exDemoElapsed / 1000) : Math.floor(exDemoElapsed / repPeriod);
    const lm = generateDemoPose(ex.id, phaseT);

    drawHumanDemoFigure(ctx, canvas.width, canvas.height, lm, {
      accentColor: ex.accent,
      exerciseId: ex.id,
      phaseT,
      demoReps: repNum,
      heroSkin: state.profile.heroSkin || 'crimson'
    });
    const pill = $('#exDemoPhasePill');
    if (pill) pill.textContent = getDemoPhaseLabel(ex, phaseT);
    exDemoRafId = requestAnimationFrame(tick);
  };
  exDemoRafId = requestAnimationFrame(tick);
}

function stepExerciseDemo(delta) {
  const idx = EXERCISES.findIndex((x) => x.id === exDemoId);
  const next = EXERCISES[(idx + delta + EXERCISES.length) % EXERCISES.length];
  renderExerciseDemoContent(next.id);
}

function stopIntroDemoOverlay() {
  if (state.introDemoRafId) {
    cancelAnimationFrame(state.introDemoRafId);
    state.introDemoRafId = null;
  }
  if (typeof state.introDemoCancel === 'function') {
    const fn = state.introDemoCancel;
    state.introDemoCancel = null;
    fn();
  }
  $('#introDemoOverlay')?.classList.add('is-hidden');
}

/**
 * Plays a short animated exercise demo OVER the open camera before live tracking starts.
 * Resolves after durationMs OR immediately when the user taps "Skip & Start Now".
 */
function playIntroDemoOverlay(ex, durationMs = 5200) {
  stopIntroDemoOverlay();
  const overlay = $('#introDemoOverlay');
  const canvas = $('#introDemoCanvas');
  const tapArea = $('#introDemoTapArea');
  const titleEl = $('#introDemoTitle');
  const tipEl = $('#introDemoTip');
  const repBadge = $('#introDemoRepBadge');
  const timerEl = $('#introDemoTimerText');
  const barEl = $('#introDemoProgressBar');
  const phaseEl = $('#introDemoPhase');
  const pauseBadge = $('#introPauseBadge');
  const pauseBtn = $('#btnPauseIntroDemo');
  const speedBtn = $('#btnSpeedIntroDemo');
  const skipBtn = $('#btnSkipIntroDemo');

  if (!overlay || !canvas) return Promise.resolve();

  titleEl.textContent = ex.name;
  tipEl.textContent = ex.cameraTip;
  barEl.style.width = '0%';
  repBadge.textContent = 'Quick Demo · 0';
  timerEl.textContent = `Starting in ${Math.ceil(durationMs / 1000)}s`;
  pauseBadge?.classList.add('is-hidden');
  if (pauseBtn) pauseBtn.textContent = 'Pause';
  if (speedBtn) speedBtn.textContent = '1x';
  overlay.classList.remove('is-hidden');

  const ctx = canvas.getContext('2d');
  const repPeriodMs = ex.id === 'high_knees' || ex.id === 'jumping_jacks' ? 1200 : 1900;

  return new Promise((resolve) => {
    let settled = false;
    let paused = false;
    let speed = 1;
    let elapsedAnim = 0;
    let elapsedCountdown = 0;
    let lastNow = performance.now();
    let lastRepIdx = 0;

    const togglePause = () => {
      paused = !paused;
      pauseBadge?.classList.toggle('is-hidden', !paused);
      if (pauseBtn) pauseBtn.textContent = paused ? 'Play' : 'Pause';
      if (!paused) lastNow = performance.now();
    };

    const toggleSpeed = () => {
      speed = speed === 1 ? 0.6 : 1;
      if (speedBtn) speedBtn.textContent = speed === 1 ? '1x' : '0.6x';
    };

    const finish = () => {
      if (settled) return;
      settled = true;
      if (state.introDemoRafId) {
        cancelAnimationFrame(state.introDemoRafId);
        state.introDemoRafId = null;
      }
      skipBtn?.removeEventListener('click', finish);
      pauseBtn?.removeEventListener('click', togglePause);
      speedBtn?.removeEventListener('click', toggleSpeed);
      tapArea?.removeEventListener('click', togglePause);
      state.introDemoCancel = null;
      overlay.classList.add('is-hidden');
      resolve();
    };

    state.introDemoCancel = finish;
    skipBtn?.addEventListener('click', finish);
    pauseBtn?.addEventListener('click', togglePause);
    speedBtn?.addEventListener('click', toggleSpeed);
    tapArea?.addEventListener('click', togglePause);

    const frame = () => {
      if (settled) return;
      const now = performance.now();
      const dt = Math.min(80, Math.max(0, now - lastNow));
      lastNow = now;

      if (!paused) {
        elapsedAnim += dt * speed;
        elapsedCountdown += dt;
      }

      const pct = Math.min(100, (elapsedCountdown / durationMs) * 100);
      const remainSec = Math.max(0, Math.ceil((durationMs - elapsedCountdown) / 1000));
      barEl.style.width = `${pct.toFixed(1)}%`;
      timerEl.textContent = paused ? 'Paused — tap Play' : remainSec > 0 ? `Starting in ${remainSec}s` : 'Starting...';

      const repIdx = Math.floor(elapsedAnim / repPeriodMs);
      if (repIdx > lastRepIdx) {
        lastRepIdx = repIdx;
        repBadge.textContent = `Quick Demo · ${repIdx}`;
      }

      const phaseT = (elapsedAnim % repPeriodMs) / repPeriodMs;
      const lm = generateDemoPose(ex.id, phaseT);
      drawHumanDemoFigure(ctx, canvas.width, canvas.height, lm, {
        accentColor: ex.accent,
        exerciseId: ex.id,
        phaseT,
        demoReps: repIdx,
        heroSkin: state.profile.heroSkin || 'crimson'
      });

      if (phaseEl) {
        phaseEl.textContent = getDemoPhaseLabel(ex, phaseT);
      }

      if (!paused && elapsedCountdown >= durationMs) {
        finish();
        return;
      }
      state.introDemoRafId = requestAnimationFrame(frame);
    };

    state.introDemoRafId = requestAnimationFrame(frame);
  });
}

function stopLiveEngine(clearCanvas = false) {
  state.cameraRunId += 1;
  state.running = false;
  state.countdownActive = false;
  stopIntroDemoOverlay();
  cancelAnimationFrame(state.rafId);
  clearInterval(state.timerInterval);
  state.rafId = null;

  if (state.stream) {
    state.stream.getTracks().forEach((t) => t.stop());
    state.stream = null;
  }
  releaseWakeLock();
  const video = $('#webcamVideo');
  video.srcObject = null;

  $('#countdownOverlay').classList.add('is-hidden');
  $('#stageHudTop').classList.add('is-hidden');
  $('#stageHudBottom').classList.add('is-hidden');
  $('#stageRepBadge').classList.add('is-hidden');
  $('#stageIdleOverlay').classList.remove('is-hidden');

  if (clearCanvas) {
    const canvas = $('#poseCanvas');
    const ctx = canvas.getContext('2d');
    ctx?.clearRect(0, 0, canvas.width, canvas.height);
  }
  state.mode = 'idle';
  setAiStatus('Ready');
}

async function findWideRearCameraId() {
  if (!navigator.mediaDevices?.enumerateDevices) return null;
  try {
    const devices = await navigator.mediaDevices.enumerateDevices();
    const videoInputs = devices.filter((d) => d.kind === 'videoinput');
    const ultraWide = videoInputs.find((d) =>
      /ultra|0\.5x|0\.6x|wide/i.test(d.label || '') && !/front|user/i.test(d.label || '')
    );
    return ultraWide ? ultraWide.deviceId : null;
  } catch {
    return null;
  }
}

async function applyWidestZoom(stream) {
  const track = stream?.getVideoTracks?.()[0];
  if (!track || typeof track.getCapabilities !== 'function') return;
  try {
    const caps = track.getCapabilities();
    const advanced = {};
    if (caps.zoom && typeof caps.zoom.min === 'number') {
      advanced.zoom = caps.zoom.min;
    }
    if (Object.keys(advanced).length > 0 && typeof track.applyConstraints === 'function') {
      await track.applyConstraints({ advanced: [advanced] });
    }
  } catch { /* ignore unsupported zoom constraints */ }
}

async function startCameraTracking() {
  ensureAudio();
  stopLiveEngine(true);

  const ex = getExerciseById(state.activeExerciseId);
  const runId = ++state.cameraRunId;
  state.counter.setExercise(ex);
  state.mode = 'camera';
  setAiStatus('Starting camera...', 'is-warn');

  if (!navigator.mediaDevices?.getUserMedia) {
    setAiStatus('Camera unavailable', 'is-warn');
    showToast('Camera API unavailable. Use +1 Rep manual counting.');
    return;
  }

  try {
    // Request native uncropped 4:3 sensor resolution (wider head-to-toe than cropped 16:9)
    // and prefer ultra-wide rear lens if exposed by the phone
    const videoConstraints = {
      width: { ideal: 640 },
      height: { ideal: 480 },
      resizeMode: 'none'
    };
    const wideRearId = state.facingMode === 'environment' ? await findWideRearCameraId() : null;
    if (wideRearId) {
      videoConstraints.deviceId = { exact: wideRearId };
    } else {
      videoConstraints.facingMode = { ideal: state.facingMode };
    }

    state.stream = await navigator.mediaDevices.getUserMedia({
      video: videoConstraints,
      audio: false
    });
    if (runId !== state.cameraRunId) {
      state.stream.getTracks().forEach((t) => t.stop());
      state.stream = null;
      return;
    }
    await applyWidestZoom(state.stream);
    const video = $('#webcamVideo');
    video.srcObject = state.stream;
    video.classList.toggle('is-mirrored', shouldMirrorVideo());
    video.classList.toggle('is-fill', state.cameraFit === 'cover');
    await video.play();
    requestWakeLock();
  } catch (err) {
    // Fallback to simple constraint if resizeMode / deviceId was rejected by browser
    try {
      state.stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: state.facingMode }, width: { ideal: 640 }, height: { ideal: 480 } },
        audio: false
      });
      await applyWidestZoom(state.stream);
      const video = $('#webcamVideo');
      video.srcObject = state.stream;
      video.classList.toggle('is-mirrored', shouldMirrorVideo());
      video.classList.toggle('is-fill', state.cameraFit === 'cover');
      await video.play();
      requestWakeLock();
    } catch (err2) {
      setAiStatus('Camera denied', 'is-warn');
      showToast('Camera blocked. On mobile, use HTTPS or +1 Rep manual counting.');
      console.warn(err2 || err);
      return;
    }
  }

  $('#stageIdleOverlay').classList.add('is-hidden');
  setAiStatus('Quick Demo...', 'is-demo');

  // Run the quick exercise demo OVER the open camera while AI model loads in parallel
  const modelPromise = loadPoseLandmarker((msg) => {
    setAiStatus(msg, 'is-warn');
  }).then(
    (landmarker) => ({ ok: true, landmarker }),
    (err) => ({ ok: false, err })
  );

  await playIntroDemoOverlay(ex, 4600);
  if (runId !== state.cameraRunId) return;

  $('#stageHudTop').classList.remove('is-hidden');
  $('#stageHudBottom').classList.remove('is-hidden');
  $('#stageRepBadge').classList.remove('is-hidden');
  updateLiveHUD('--', ex.startPhase || 'READY', 'Preparing live AI...', true);

  const modelResult = await modelPromise;
  if (runId !== state.cameraRunId) return;

  if (!modelResult.ok) {
    setAiStatus('Model failed — Manual OK', 'is-warn');
    showToast('Could not load AI model (check internet). You can use +1 Rep manual count.');
    console.warn(modelResult.err);
    state.running = true;
    state.mode = 'manual';
    startSessionTimer();
    return;
  }

  state.landmarker = modelResult.landmarker;

  setAiStatus('AI Tracking Live', 'is-live');
  state.running = true;
  state.lastVideoTime = -1;
  state.cameraTrackStartMs = performance.now();
  state.outOfFrameSinceMs = 0;
  state.autoPausedByFrame = false;
  startSessionTimer();

  const video = $('#webcamVideo');
  const minIntervalMs = 33; // ~30 FPS
  const loop = () => {
    if (!state.running || state.mode !== 'camera') return;
    const nowMs = performance.now();

    if (video.readyState >= 2 && video.currentTime !== state.lastVideoTime && (nowMs - state.lastDetectMs >= minIntervalMs)) {
      const { width, height, ctx } = resizeCanvasToStage();
      state.lastVideoTime = video.currentTime;
      state.lastDetectMs = nowMs;
      const result = state.landmarker.detectForVideo(video, nowMs);
      const landmarks = result?.landmarks?.[0] || null;

      const videoRect = getVideoDrawRect(width, height, video.videoWidth, video.videoHeight, state.cameraFit);
      const videoAspect = video.videoHeight > 0 ? video.videoWidth / video.videoHeight : 1;

      if (!state.countdownActive) {
        const isFloorEx = ['pushups', 'plank', 'sit_ups', 'mountain_climbers'].includes(ex.id);
        const showInitialSilhouette = (nowMs - state.cameraTrackStartMs) < 3200;

        // Auto-pause / resume voice cue when user steps out of camera frame
        if (!landmarks) {
          if (!state.outOfFrameSinceMs) state.outOfFrameSinceMs = nowMs;
          if (!state.autoPausedByFrame && (nowMs - state.outOfFrameSinceMs) > 3500) {
            state.autoPausedByFrame = true;
            setAiStatus('Paused — step in frame', 'is-warn');
            speak('Paused — step back into view');
          }
        } else {
          state.outOfFrameSinceMs = 0;
          if (state.autoPausedByFrame) {
            state.autoPausedByFrame = false;
            setAiStatus('AI Tracking Live', 'is-live');
            speak('Resuming');
          }
        }

        const out = state.counter.update(landmarks, nowMs, videoAspect);
        drawPoseOverlay(ctx, width, height, landmarks, {
          accentColor: ex.accent,
          goodForm: out.goodForm,
          angleText: out.metricText,
          anglePoint: out.anglePoint,
          mirror: shouldMirrorVideo(),
          darkBg: false,
          videoRect
        });
        if (showInitialSilhouette || state.autoPausedByFrame || !landmarks) {
          drawFramingSilhouette(
            ctx,
            width,
            height,
            ex.accent,
            isFloorEx,
            state.autoPausedByFrame ? 'Paused — step back into view' : 'Align your full body inside guide'
          );
        }
        updateLiveHUD(out.metricText, out.phase, out.cue, out.goodForm);
        // Eyes-free audio feedback: depth-reached soft tick & rate-limited posture warning
        if (out.phase !== state.lastObservedPhase) {
          if (['DOWN', 'OPEN', 'HIGH', 'IN'].includes(out.phase) && !ex.isHold && !out.counted) {
            playDepthTick();
          }
          state.lastObservedPhase = out.phase;
        }
        if (!out.goodForm && out.phase !== 'READY' && landmarks) {
          playFormWarning();
        }
        if (out.counted) onRepCounted(out.count);
      } else {
        drawPoseOverlay(ctx, width, height, landmarks, {
          accentColor: ex.accent,
          goodForm: true,
          mirror: shouldMirrorVideo(),
          darkBg: false,
          videoRect
        });
      }
    }

    state.rafId = requestAnimationFrame(loop);
  };

  runCountdown(() => {
    updateLiveHUD('', ex.startPhase || 'READY', ex.cues.down, true);
  });
  state.rafId = requestAnimationFrame(loop);
}

function handleManualRep() {
  ensureAudio();
  if (!state.running) {
    state.mode = 'manual';
    state.running = true;
    $('#stageIdleOverlay').classList.add('is-hidden');
    $('#stageHudTop').classList.remove('is-hidden');
    $('#stageHudBottom').classList.remove('is-hidden');
    $('#stageRepBadge').classList.remove('is-hidden');
    setAiStatus('Manual Count Mode', 'is-demo');
    requestWakeLock();
    startSessionTimer();
  }
  const { count } = state.counter.addManualRep(performance.now());
  updateLiveHUD('TAP', 'COUNT', `Rep ${count} logged!`, true);
  onRepCounted(count);
}

function resetLiveSession() {
  playStopChime();
  const ex = getExerciseById(state.activeExerciseId);
  state.counter.setExercise(ex);
  state.elapsedSec = 0;
  state.sessionStartMs = performance.now();
  updateLiveHUD('--', ex.startPhase || 'READY', 'Counter reset — ready!', true);
  showToast('Session reset');
}

function finishAndShowReport() {
  const ex = getExerciseById(state.activeExerciseId);
  const targetReps = state.freeMode
    ? 0
    : Math.max(1, Number($('#liveTargetInput').value) || ex.defaultTarget);
  const completedReps = state.counter.count;
  const durationSec = Math.max(1, state.elapsedSec || Math.round(completedReps * 2));
  const sessionMode = state.mode === 'manual' ? 'manual' : 'camera';

  stopLiveEngine(false);

  const prevBest = state.sessions
    .filter((s) => s.exerciseId === ex.id)
    .reduce((max, s) => Math.max(max, s.completedReps || 0), 0);
  const isNewBest = completedReps > 0 && completedReps > prevBest;

  const report = buildSessionReport({
    exercise: ex,
    targetReps,
    completedReps,
    durationSec,
    repDurations: state.counter.repDurations,
    repScores: state.counter.repScores,
    profile: state.profile,
    mode: sessionMode,
    isNewBest
  });

  const prevSessions = state.sessions;
  const prevUnlocked = computeBadges(prevSessions, getCurrentStreak(prevSessions)).filter((b) => b.unlocked).length;

  if (completedReps > 0) {
    addSession({
      exerciseId: report.exerciseId,
      exerciseName: report.exerciseName,
      targetReps: report.targetReps,
      completedReps: report.completedReps,
      durationSec: report.durationSec,
      calories: report.calories,
      avgPaceSec: report.avgPaceSec,
      fastestRepSec: report.fastestRepSec,
      slowestRepSec: report.slowestRepSec,
      formScore: report.formScore,
      mode: report.mode,
      repDurations: report.repDurations
    });
    state.sessions = loadSessions();
    updateStreakBadge();
  }

  const newUnlocked = computeBadges(state.sessions, getCurrentStreak(state.sessions)).filter((b) => b.unlocked).length;
  const routineFinished = Boolean(state.activeRoutine && state.activeRoutine.index + 1 >= state.activeRoutine.steps?.length);

  // Cheering, applause & badge unlock sounds!
  if (completedReps > 0 && (isNewBest || routineFinished || targetReps === 0 || completedReps >= targetReps)) {
    playVictoryFanfare(isNewBest || routineFinished);
  }
  if (newUnlocked > prevUnlocked) {
    setTimeout(() => {
      playBadgeUnlock();
      showToast('New badge unlocked! Check Log tab 🏆');
    }, 650);
  }

  // Find next exercise (respect active Routine sequence if running)
  let nextEx = null;
  let routineCtx = null;
  if (state.activeRoutine && state.activeRoutine.steps?.length) {
    const nextIdx = state.activeRoutine.index + 1;
    if (nextIdx < state.activeRoutine.steps.length) {
      const nextStep = state.activeRoutine.steps[nextIdx];
      nextEx = getExerciseById(nextStep.exerciseId);
      routineCtx = { index: nextIdx, total: state.activeRoutine.steps.length, restSec: state.activeRoutine.restSec || 45 };
    } else {
      showToast(`Routine "${state.activeRoutine.name}" complete! 🎉`);
      state.activeRoutine = null;
    }
  } else {
    const curIdx = EXERCISES.findIndex((item) => item.id === ex.id);
    nextEx = EXERCISES[(curIdx + 1) % EXERCISES.length];
  }

  state.lastReport = report;
  $('#reportModalContent').innerHTML = renderReportHTML(report, nextEx, routineCtx);
  $('#reportModal').classList.remove('is-hidden');
  backNav?.pushLayer();
  if (completedReps > 0 && (isNewBest || targetReps === 0 || completedReps >= targetReps)) {
    launchConfetti();
  }

  // Reset counter for next run
  state.counter.setExercise(ex);
  state.elapsedSec = 0;
  updateLiveHUD();
}

/* ---------------- View 3: Day-Wise History ---------------- */
function renderHistoryView() {
  state.sessions = loadSessions();
  updateStreakBadge();

  const totalSessions = state.sessions.length;
  const totalReps = state.sessions.reduce((s, x) => s + (x.completedReps || 0), 0);
  const totalCals = state.sessions.reduce((s, x) => s + (x.calories || 0), 0);
  const streak = getCurrentStreak(state.sessions);

  $('#allTimeSessions').textContent = String(totalSessions);
  $('#allTimeReps').textContent = String(totalReps);
  $('#allTimeCalories').textContent = `${totalCals.toFixed(0)} kcal`;
  $('#allTimeStreak').textContent = `${streak} day${streak === 1 ? '' : 's'}`;
  $('#historyDatePicker').value = state.selectedHistoryDate;

  // 35-Day Heatmap Calendar
  const hm = $('#heatmapGrid');
  if (hm) hm.innerHTML = renderHeatmapHTML(state.sessions, state.selectedHistoryDate);

  // Badges & Milestones
  const badges = computeBadges(state.sessions, streak);
  const unlockedCount = badges.filter((b) => b.unlocked).length;
  const bLine = $('#badgesCountLine');
  if (bLine) bLine.textContent = `${unlockedCount} of ${badges.length} unlocked`;
  const bGrid = $('#badgesGrid');
  if (bGrid) {
    bGrid.innerHTML = badges
      .map(
        (b) => `
          <div class="badge-tile ${b.unlocked ? 'is-unlocked' : ''}">
            <span class="badge-emoji">${b.icon}</span>
            <strong>${b.title}</strong>
            <span>${b.desc}</span>
          </div>
        `
      )
      .join('');
  }

  // Weekly chart
  const recent = getRecentDays(7, state.sessions);
  const metricKey = state.chartMetric === 'reps' ? 'totalReps' : 'totalCalories';
  const maxVal = Math.max(...recent.map((d) => d[metricKey]), 10);

  $('#weeklyChartContainer').innerHTML = recent
    .map((d, idx) => {
      const val = d[metricKey];
      const hPct = val > 0 ? Math.max(8, Math.round((val / maxVal) * 100)) : 0;
      const valLabel = state.chartMetric === 'reps' ? `${val}` : `${val.toFixed(0)}`;
      const selected = d.dateKey === state.selectedHistoryDate;
      return `
        <button type="button" class="day-bar-btn ${selected ? 'is-selected' : ''}" data-day="${d.dateKey}">
          <span class="bar-val">${valLabel}</span>
          <div class="bar-track">
            <div class="bar-fill" style="height:${hPct}%;--stagger-i:${idx}"></div>
          </div>
          <span class="bar-day">${d.weekday}</span>
          <span class="bar-date">${d.dayNum}</span>
        </button>
      `;
    })
    .join('');

  // Selected day list
  const day = getDaySummary(state.selectedHistoryDate, state.sessions);
  $('#selectedDayTitle').textContent = `${formatDateLabel(state.selectedHistoryDate)} (${day.dateKey})`;
  $('#selectedDaySummaryLine').textContent = `${day.sessionCount} set${day.sessionCount === 1 ? '' : 's'} · ${day.totalReps} reps · ${day.totalCalories.toFixed(1)} kcal · ${formatDuration(day.totalDurationSec)}`;

  const list = $('#selectedDayLogList');
  if (day.sessions.length === 0) {
    list.innerHTML = `
      <div class="log-empty">
        <p>No workouts logged for this day yet.</p>
        <p class="small-text" style="margin-top:6px">Finish an exercise in Live Tracker, or click <strong>Load Sample Week</strong> to preview.</p>
      </div>
    `;
    return;
  }

  list.innerHTML = day.sessions
    .map((s, idx) => {
      const ex = getExerciseById(s.exerciseId);
      const timeStr = new Date(s.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      return `
        <div class="log-item" style="--stagger-i:${idx}">
          <div class="log-icon" style="color:${ex.accent};border-color:${ex.accent}44;background:${ex.accent}18">
            ${ex.icon}
          </div>
          <div class="log-main">
            <strong>${ex.name} · ${s.targetReps > 0 ? `${s.completedReps}/${s.targetReps} reps` : `${s.completedReps} reps (Free Count)`}</strong>
            <div class="log-sub">${timeStr} · ${formatDuration(s.durationSec)} · Pace ${s.avgPaceSec}s/rep · Form ${s.formScore}% · ${s.mode || 'camera'}</div>
          </div>
          <div class="log-metrics">
            <span class="cal-pill">${Number(s.calories).toFixed(1)} kcal</span>
            <button type="button" class="btn btn-ghost btn-sm" data-del-session="${s.id}" title="Delete entry">✕</button>
          </div>
        </div>
      `;
    })
    .join('');
}

/* ---------------- View 4: Profile & Settings ---------------- */
function renderProfileList() {
  const container = $('#profileList');
  if (!container) return;
  const profiles = listProfiles();
  const activeId = state.profile?.id;

  container.innerHTML = profiles
    .map((p) => {
      const isActive = p.id === activeId;
      const initial = (p.name?.trim()[0] || 'G').toUpperCase();
      return `
        <button type="button" class="profile-item ${isActive ? 'is-active' : ''}" data-switch-profile="${p.id}">
          <div class="profile-item-left">
            <span class="avatar-dot">${initial}</span>
            <div class="profile-item-info">
              <strong>${p.name}</strong>
              <span>From ${p.startDate || toDateKey()} · ${p.weightKg}kg</span>
            </div>
          </div>
          <span class="temp-tag ${isActive ? 'active-tag' : ''}">${isActive ? 'Active' : p.isTemp ? 'Temp' : 'Saved'}</span>
        </button>
      `;
    })
    .join('');
}

function renderSettingsForm() {
  renderProfileList();
  const p = state.profile;
  const editLabel = $('#editingProfileLabel');
  if (editLabel) editLabel.textContent = p.name || 'Guest';

  const delBtn = $('#btnDeleteActiveProfile');
  if (delBtn) delBtn.textContent = listProfiles().length <= 1 ? 'Reset Guest' : 'Delete Profile';

  $('#profName').value = p.name || '';
  $('#profWeight').value = String(p.weightKg || 70);
  $('#profHeight').value = String(p.heightCm || 172);
  $('#profAge').value = String(p.age || 26);
  $('#profCalGoal').value = String(p.dailyCalorieGoal || 120);
  $('#profVoice').checked = Boolean(p.voiceEnabled);
  $('#profSound').checked = Boolean(p.soundEnabled);
  $('#profVibrate').checked = Boolean(p.vibrateEnabled);
  $('#profMirror').checked = Boolean(p.mirrorCamera);
  syncThemeControls();
  const rt = getReminderTimes();
  const mEl = $('#remTimeMorning');
  const aEl = $('#remTimeAfternoon');
  const eEl = $('#remTimeEvening');
  if (mEl) mEl.value = rt.morning;
  if (aEl) aEl.value = rt.afternoon;
  if (eEl) eEl.value = rt.evening;
  const verEl = $('#appVersionText');
  if (verEl) verEl.textContent = `v${APP_VERSION}`;
  refreshOfflineAiBadge();
}

function getReminderTimes() {
  return { ...DEFAULT_REMINDER_TIMES, ...(state.profile?.reminderTimes || {}) };
}

function syncThemeControls() {
  const theme = loadTheme();
  const modeBtn = $('#btnToggleThemeMode');
  if (modeBtn) modeBtn.textContent = theme.mode === 'light' ? 'Dark Mode' : 'Light Mode';
  $$('#accentSwatches .swatch').forEach((sw) => {
    sw.classList.toggle('is-active', sw.dataset.accent === theme.accent);
  });
  const activeSkin = state.profile.heroSkin || 'crimson';
  $$('#heroSkinSwatches .skin-chip').forEach((chip) => {
    chip.classList.toggle('is-active', chip.dataset.skin === activeSkin);
  });
}

async function runUpdateCheck(silent = false) {
  const statusEl = $('#updateStatusText');
  const linkEl = $('#linkDownloadUpdate');
  if (statusEl && !silent) statusEl.textContent = 'Checking GitHub...';
  const res = await checkForGitHubUpdate();
  if (res.status === 'update') {
    if (statusEl) statusEl.textContent = `New version v${res.latest} available! ${res.notes}`;
    if (linkEl) {
      linkEl.href = res.apkUrl;
      linkEl.classList.remove('is-hidden');
    }
    showToast(`Update v${res.latest} available on GitHub!`);
  } else if (res.status === 'latest') {
    if (statusEl && !silent) statusEl.textContent = `You're up to date (v${res.current}).`;
    if (linkEl) linkEl.classList.add('is-hidden');
  } else if (res.status === 'offline' && !silent) {
    if (statusEl) statusEl.textContent = 'Offline — connect to Wi-Fi to check updates.';
  } else if (!silent) {
    if (statusEl) statusEl.textContent = `Version v${res.current} (could not reach GitHub).`;
  }
}

/* ---------------- Event Binding ---------------- */
function bindEvents() {
  // First-visit Welcome Profile Setup Modal
  $('#welcomeSetupForm')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const name = $('#welcomeName').value.trim() || 'Guest';
    state.profile = saveProfile({
      name,
      isTemp: false,
      startDate: toDateKey(),
      weightKg: Math.max(30, Math.min(220, Number($('#welcomeWeight').value) || 70)),
      dailyCalorieGoal: Math.max(20, Math.min(3000, Number($('#welcomeGoal').value) || 120))
    });
    markFirstRunSetupDone();
    $('#welcomeModal').classList.add('is-hidden');
    reloadActiveProfileData();
    scheduleDefaultDailyReminders(state.profile.name || 'Athlete', getReminderTimes());
    showToast(`Welcome, ${name}! Tracking starts today.`);
  });

  $('#btnWelcomeGuest')?.addEventListener('click', () => {
    markFirstRunSetupDone();
    $('#welcomeModal').classList.add('is-hidden');
    showToast('Tracking fresh from today as Guest');
  });

  // Header quick profile switcher button
  $('#btnOpenProfileSwitch').addEventListener('click', () => switchView('settings'));

  $('#btnResetTodayProgress')?.addEventListener('click', () => {
    if (confirm(`Reset today's logged reps for ${state.profile.name}?`)) {
      clearTodaySessions();
      state.sessions = loadSessions();
      renderTodayView();
      if (state.view === 'history') renderHistoryView();
      showToast(`Today's progress reset for ${state.profile.name}`);
    }
  });

  $('#btnDeleteActiveProfile').addEventListener('click', () => {
    const isOnly = listProfiles().length <= 1;
    const msg = isOnly
      ? 'Reset this Guest profile and clear its saved history?'
      : `Delete profile "${state.profile.name}" and all its local logs?`;
    if (confirm(msg)) {
      deleteProfile(state.profile.id);
      reloadActiveProfileData();
      showToast(isOnly ? 'Guest profile reset' : 'Profile deleted');
    }
  });

  // Offline AI model caching button
  $('#btnCacheOfflineModel').addEventListener('click', async () => {
    if (!navigator.onLine) {
      showToast('Connect to Wi-Fi once to download AI for offline use.');
      return;
    }
    const btn = $('#btnCacheOfflineModel');
    const badge = $('#offlineAiBadge');
    btn.disabled = true;
    try {
      await preloadPoseModelForOffline((status) => {
        badge.textContent = status;
      });
      await refreshOfflineAiBadge();
      showToast('AI Pose Model cached! Works offline now.');
    } catch (err) {
      badge.textContent = 'Download failed';
      showToast('Could not cache model. Try again on Wi-Fi.');
      console.warn(err);
    } finally {
      btn.disabled = false;
    }
  });

  window.addEventListener('online', () => {
    updateOnlineBanner();
    refreshOfflineAiBadge();
    showToast('Back online!');
  });
  window.addEventListener('offline', () => {
    updateOnlineBanner();
    refreshOfflineAiBadge();
    showToast('Offline mode active — data saves locally.');
  });

  // Nav tabs
  $$('.nav-tab').forEach((btn) => {
    btn.addEventListener('click', () => switchView(btn.dataset.view));
  });

  // Back button inside Live Tracker (returns to previous tab)
  $('#btnBackFromLive')?.addEventListener('click', () => {
    if (state.running || state.mode === 'camera' || state.introDemoCancel) {
      stopLiveEngine(true);
    }
    switchView(state.lastTabView || 'today', { fromBack: true });
  });

  // Hero quick buttons
  $('#btnStartNext').addEventListener('click', () => {
    const summary = getDaySummary(toDateKey(), state.sessions);
    const nextPending = EXERCISES.find((ex) => (summary.byExercise[ex.id] || 0) < (state.targets[ex.id] || ex.defaultTarget));
    state.activeExerciseId = (nextPending || EXERCISES[0]).id;
    switchView('live');
  });

  $('#btnHeroFreeCount')?.addEventListener('click', () => {
    state.freeMode = true;
    switchView('live');
    showToast('Free Count ON — do as many reps as you can, tap Stop when done!');
  });

  $('#btnStartFreeCount')?.addEventListener('click', () => {
    state.freeMode = true;
    switchView('live');
    showToast('Free Count ON — do as many reps as you can, tap Stop when done!');
  });

  $('#btnResetTargets').addEventListener('click', () => {
    for (const ex of EXERCISES) state.targets[ex.id] = ex.defaultTarget;
    saveTargets(state.targets);
    renderTodayView();
    showToast('Targets reset to defaults');
  });

  // Routines & Builder
  $('#btnNewRoutine')?.addEventListener('click', openRoutineBuilder);
  $('#btnCloseRoutineModal')?.addEventListener('click', () => $('#routineModal').classList.add('is-hidden'));
  $('#routinesStrip')?.addEventListener('click', (e) => {
    const startBtn = e.target.closest('[data-start-routine]');
    if (startBtn) {
      startRoutine(startBtn.dataset.startRoutine);
      return;
    }
    const delBtn = e.target.closest('[data-del-routine]');
    if (delBtn) {
      deleteCustomRoutine(delBtn.dataset.delRoutine);
      renderRoutinesStrip();
      showToast('Routine removed');
    }
  });
  $('#routineForm')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const checked = $$('#routinePickerList [data-rpick]:checked');
    if (checked.length === 0) {
      showToast('Select at least 1 exercise');
      return;
    }
    const steps = checked.map((cb) => {
      const id = cb.dataset.rpick;
      const tEl = $(`#routinePickerList [data-rtarget="${id}"]`);
      return { exerciseId: id, target: Math.max(5, Math.min(180, Number(tEl?.value) || 10)) };
    });
    const created = saveCustomRoutine({
      name: $('#routineNameInput').value,
      restSec: $('#routineRestInput').value,
      steps
    });
    $('#routineModal').classList.add('is-hidden');
    $('#routineForm').reset();
    renderRoutinesStrip();
    playSaveSuccess();
    showToast(`Saved routine: ${created.name}`);
  });

  // Rest Timer Controls
  $('#btnSkipRest')?.addEventListener('click', () => closeRestTimer(true));
  $('#btnRestAdd15')?.addEventListener('click', () => {
    state.restRemainingSec += 15;
    state.restTotalSec = Math.max(state.restTotalSec, state.restRemainingSec);
    $('#restSecondsLeft').textContent = String(state.restRemainingSec);
  });
  $$('[data-rest-preset]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const sec = Number(btn.dataset.restPreset) || 45;
      state.restTotalSec = sec;
      state.restRemainingSec = sec;
      $$('[data-rest-preset]').forEach((b) => b.classList.toggle('is-active', b === btn));
      $('#restSecondsLeft').textContent = String(sec);
    });
  });

  // Heatmap click -> jump to that date
  $('#heatmapGrid')?.addEventListener('click', (e) => {
    const cell = e.target.closest('[data-hm-date]');
    if (!cell) return;
    state.selectedHistoryDate = cell.dataset.hmDate;
    renderHistoryView();
  });

  // Custom 3x Daily Notification Times
  $('#btnSaveReminderTimes')?.addEventListener('click', () => {
    const times = {
      morning: $('#remTimeMorning')?.value || DEFAULT_REMINDER_TIMES.morning,
      afternoon: $('#remTimeAfternoon')?.value || DEFAULT_REMINDER_TIMES.afternoon,
      evening: $('#remTimeEvening')?.value || DEFAULT_REMINDER_TIMES.evening
    };
    state.profile = saveProfile({ ...state.profile, reminderTimes: times });
    scheduleDefaultDailyReminders(state.profile.name || 'Athlete', times);
    playSaveSuccess();
    showToast(`Reminders updated: ${times.morning}, ${times.afternoon}, ${times.evening}`);
  });
  $('#btnResetReminderTimes')?.addEventListener('click', () => {
    const times = { ...DEFAULT_REMINDER_TIMES };
    state.profile = saveProfile({ ...state.profile, reminderTimes: times });
    if ($('#remTimeMorning')) $('#remTimeMorning').value = times.morning;
    if ($('#remTimeAfternoon')) $('#remTimeAfternoon').value = times.afternoon;
    if ($('#remTimeEvening')) $('#remTimeEvening').value = times.evening;
    scheduleDefaultDailyReminders(state.profile.name || 'Athlete', times);
    showToast('Notification times reset to default');
  });
  $('#btnTestNotification')?.addEventListener('click', async () => {
    const res = await sendTestNotification(state.profile.name || 'Athlete');
    if (res.native && res.ok) {
      playSaveSuccess();
      showToast('Test notification coming in 3 seconds!');
    } else if (res.reason === 'denied') {
      showToast('Please enable Notifications in Android App Settings');
    } else {
      showToast('Test notification requires the Android APK');
    }
  });

  // Theme & Accent Color Picker
  $('#btnToggleThemeMode')?.addEventListener('click', () => {
    const cur = loadTheme();
    saveAndApplyTheme({ ...cur, mode: cur.mode === 'light' ? 'dark' : 'light' });
    syncThemeControls();
    showToast(`Switched to ${loadTheme().mode} mode`);
  });
  $('#accentSwatches')?.addEventListener('click', (e) => {
    const sw = e.target.closest('[data-accent]');
    if (!sw) return;
    const cur = loadTheme();
    saveAndApplyTheme({ ...cur, accent: sw.dataset.accent });
    syncThemeControls();
    showToast(`Accent: ${sw.dataset.accent}`);
  });

  // Demo Hero Suit Skin picker
  $('#heroSkinSwatches')?.addEventListener('click', (e) => {
    const chip = e.target.closest('[data-skin]');
    if (!chip) return;
    const skin = chip.dataset.skin;
    state.profile = saveProfile({ ...state.profile, heroSkin: skin });
    syncThemeControls();
    const names = { crimson: 'Crimson Hero', stealth: 'Stealth Ninja', volt: 'Volt Striker' };
    showToast(`Demo suit: ${names[skin] || skin}`);
  });

  // Water Intake Mini Tracker
  $('#btnWaterPlus')?.addEventListener('click', () => {
    const next = Math.min(20, loadWaterCount() + 1);
    saveWaterCount(next);
    renderWaterCard();
    playTap();
    if (next === WATER_GOAL) {
      playMilestone();
      showToast('Daily water goal reached! 💧');
    }
  });
  $('#btnWaterMinus')?.addEventListener('click', () => {
    const next = Math.max(0, loadWaterCount() - 1);
    saveWaterCount(next);
    renderWaterCard();
    playTap();
  });

  // Exercise Search & Category Filters
  $('#exerciseCatPills')?.addEventListener('click', (e) => {
    const pill = e.target.closest('[data-cat]');
    if (!pill) return;
    state.exerciseCategory = pill.dataset.cat;
    $$('#exerciseCatPills .cat-pill').forEach((p) => p.classList.toggle('is-active', p === pill));
    renderTodayView();
  });
  $('#exerciseSearchInput')?.addEventListener('input', (e) => {
    state.exerciseSearch = e.target.value || '';
    renderTodayView();
  });

  // Full JSON Backup & Restore
  $('#btnExportJson')?.addEventListener('click', () => {
    exportAllDataJSON();
    showToast('Full JSON backup downloaded!');
  });
  $('#btnImportJson')?.addEventListener('click', () => $('#importJsonFile')?.click());
  $('#importJsonFile')?.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      importAllDataJSON(text);
      reloadActiveProfileData();
      applyTheme(loadTheme());
      renderRoutinesStrip();
      showToast('Backup restored successfully!');
    } catch (err) {
      showToast('Invalid backup JSON file');
      console.warn(err);
    } finally {
      e.target.value = '';
    }
  });

  // GitHub Live-Sync Update Checker
  $('#btnCheckUpdate')?.addEventListener('click', () => runUpdateCheck(false));

  // Exercise Grid delegation
  $('#exerciseGrid').addEventListener('click', (e) => {
    const stepBtn = e.target.closest('[data-step]');
    if (stepBtn) {
      const id = stepBtn.dataset.ex;
      const delta = Number(stepBtn.dataset.step);
      const cur = Number(state.targets[id] || getExerciseById(id).defaultTarget);
      setExerciseTarget(id, cur + delta);
      renderTodayView();
      return;
    }

    const toggleBtn = e.target.closest('[data-toggle-ex]');
    if (toggleBtn) {
      const id = toggleBtn.dataset.toggleEx;
      if (state.expandedExercises.has(id)) state.expandedExercises.delete(id);
      else state.expandedExercises.add(id);
      renderTodayView();
      return;
    }

    const demoBtn = e.target.closest('[data-view-demo]');
    if (demoBtn) {
      openExerciseDemoModal(demoBtn.dataset.viewDemo);
      return;
    }

    const startBtn = e.target.closest('[data-start-ex]');
    if (startBtn) {
      state.activeExerciseId = startBtn.dataset.startEx;
      switchView('live');
      return;
    }
  });

  $('#exerciseGrid').addEventListener('change', (e) => {
    const inp = e.target.closest('[data-target-input]');
    if (!inp) return;
    setExerciseTarget(inp.dataset.targetInput, inp.value);
    renderTodayView();
  });

  // Exercise Form Demo Modal Controls
  const toggleExDemoPause = () => {
    exDemoPaused = !exDemoPaused;
    $('#exDemoPauseBadge')?.classList.toggle('is-hidden', !exDemoPaused);
    $('#btnExDemoPause').textContent = exDemoPaused ? 'Play' : 'Pause';
    if (!exDemoPaused) exDemoLastNow = performance.now();
  };
  $('#btnCloseExDemoModal')?.addEventListener('click', stopExerciseDemoModal);
  $('#exerciseDemoModal')?.addEventListener('click', (e) => {
    if (e.target === $('#exerciseDemoModal')) stopExerciseDemoModal();
  });
  $('#exDemoTapArea')?.addEventListener('click', toggleExDemoPause);
  $('#btnExDemoPause')?.addEventListener('click', toggleExDemoPause);
  $('#btnExDemoSpeed')?.addEventListener('click', () => {
    exDemoSpeed = exDemoSpeed === 1 ? 0.6 : 1;
    $('#btnExDemoSpeed').textContent = exDemoSpeed === 1 ? '1x' : '0.6x';
  });
  $('#btnExDemoPrev')?.addEventListener('click', () => stepExerciseDemo(-1));
  $('#btnExDemoNext')?.addEventListener('click', () => stepExerciseDemo(1));
  $('#btnExDemoStart')?.addEventListener('click', () => {
    const chosenId = exDemoId;
    stopExerciseDemoModal();
    state.freeMode = false;
    state.activeExerciseId = chosenId;
    switchView('live');
  });

  // Live Tracker Controls
  $('#liveExerciseSelect').addEventListener('change', (e) => {
    stopLiveEngine(true);
    state.activeExerciseId = e.target.value;
    syncLiveSelectors();
  });

  $('#btnFreeMode')?.addEventListener('click', () => {
    state.freeMode = !state.freeMode;
    syncLiveSelectors();
    showToast(state.freeMode ? 'Free Count ON — no limit, tap Stop when done' : 'Target Goal mode enabled');
  });

  $('#liveTargetInput').addEventListener('change', (e) => {
    state.freeMode = false;
    setExerciseTarget(state.activeExerciseId, e.target.value);
    syncLiveSelectors();
  });

  $('#livePresetRow').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-preset]');
    if (!btn) return;
    if (btn.dataset.preset === 'free') {
      state.freeMode = true;
      syncLiveSelectors();
      showToast('Free Count ON — tap Stop & Report when done');
      return;
    }
    state.freeMode = false;
    setExerciseTarget(state.activeExerciseId, btn.dataset.preset);
    syncLiveSelectors();
  });

  $('#btnStartCamera').addEventListener('click', startCameraTracking);
  $('#btnManualRep').addEventListener('click', handleManualRep);
  $('#btnResetSession').addEventListener('click', resetLiveSession);
  $('#btnFinishReport').addEventListener('click', finishAndShowReport);

  $('#btnToggleVoice').addEventListener('click', () => {
    state.profile.voiceEnabled = !state.profile.voiceEnabled;
    saveProfile(state.profile);
    $('#btnToggleVoice').textContent = `Voice: ${state.profile.voiceEnabled ? 'On' : 'Off'}`;
    showToast(`Voice coach ${state.profile.voiceEnabled ? 'enabled' : 'muted'}`);
  });

  $('#btnToggleWide').addEventListener('click', () => {
    state.cameraFit = state.cameraFit === 'contain' ? 'cover' : 'contain';
    $('#btnToggleWide').textContent = state.cameraFit === 'contain' ? 'Wide: On' : 'Fill';
    $('#webcamVideo').classList.toggle('is-fill', state.cameraFit === 'cover');
    showToast(state.cameraFit === 'contain' ? 'Wide View: Full uncropped camera' : 'Fill View: Zoomed to screen');
  });

  $('#btnFlipCamera').addEventListener('click', () => {
    state.facingMode = state.facingMode === 'user' ? 'environment' : 'user';
    $('#btnFlipCamera').textContent = state.facingMode === 'user' ? 'Front Cam' : 'Back Cam';
    if (state.running && state.mode === 'camera') {
      startCameraTracking();
    } else {
      $('#webcamVideo').classList.toggle('is-mirrored', shouldMirrorVideo());
      showToast(`Switched to ${state.facingMode === 'user' ? 'front' : 'back'} camera`);
    }
  });

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && state.running) {
      requestWakeLock();
    }
  });

  // Spacebar shortcut to tap-count when in Live Tracker view
  window.addEventListener('keydown', (e) => {
    if (
      state.view === 'live' &&
      e.code === 'Space' &&
      !['INPUT', 'TEXTAREA', 'SELECT', 'BUTTON'].includes(document.activeElement?.tagName) &&
      $('#reportModal').classList.contains('is-hidden')
    ) {
      e.preventDefault();
      handleManualRep();
    }
  });

  // Report Modal actions
  $('#btnCloseReportModal').addEventListener('click', () => {
    $('#reportModal').classList.add('is-hidden');
    renderTodayView();
  });

  $('#reportModal').addEventListener('click', (e) => {
    if (e.target === $('#reportModal')) {
      $('#reportModal').classList.add('is-hidden');
      renderTodayView();
      return;
    }
    const actBtn = e.target.closest('[data-action]');
    if (!actBtn) return;
    const action = actBtn.dataset.action;
    $('#reportModal').classList.add('is-hidden');

    if (action === 'report-share') {
      if (state.lastReport) {
        $('#reportModal').classList.remove('is-hidden');
        shareWorkoutStoryCard(state.lastReport, state.profile.name).then((res) => {
          showToast(res === 'shared' ? 'Story card shared!' : 'Story card PNG saved!');
        });
      }
      return;
    } else if (action === 'report-rest') {
      const secs = Number(actBtn.dataset.restSec) || 45;
      openRestTimer(secs, () => {
        if (state.activeRoutine && state.activeRoutine.index + 1 < state.activeRoutine.steps.length) {
          state.activeRoutine.index += 1;
          const nextStep = state.activeRoutine.steps[state.activeRoutine.index];
          state.activeExerciseId = nextStep.exerciseId;
          setExerciseTarget(nextStep.exerciseId, nextStep.target);
          syncLiveSelectors();
          showToast(`Routine ${state.activeRoutine.index + 1}/${state.activeRoutine.steps.length}: ${getExerciseById(nextStep.exerciseId).name}`);
        }
      });
      return;
    } else if (action === 'report-retry') {
      syncLiveSelectors();
      showToast('Ready for another set!');
    } else if (action === 'report-history') {
      state.selectedHistoryDate = toDateKey();
      switchView('history');
    } else if (action === 'report-next') {
      const nextId = actBtn.dataset.nextId;
      if (state.activeRoutine && state.activeRoutine.index + 1 < state.activeRoutine.steps.length) {
        state.activeRoutine.index += 1;
        const nextStep = state.activeRoutine.steps[state.activeRoutine.index];
        state.activeExerciseId = nextStep.exerciseId;
        setExerciseTarget(nextStep.exerciseId, nextStep.target);
        syncLiveSelectors();
        openRestTimer(state.activeRoutine.restSec || 45);
      } else {
        state.activeExerciseId = nextId;
        syncLiveSelectors();
        showToast(`Switched to ${getExerciseById(state.activeExerciseId).name}`);
      }
    } else {
      renderTodayView();
    }
  });

  // History View
  $$('.chart-toggle .toggle-chip').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.chartMetric = btn.dataset.metric;
      $$('.chart-toggle .toggle-chip').forEach((b) => b.classList.toggle('is-active', b === btn));
      renderHistoryView();
    });
  });

  $('#weeklyChartContainer').addEventListener('click', (e) => {
    const dayBtn = e.target.closest('[data-day]');
    if (!dayBtn) return;
    state.selectedHistoryDate = dayBtn.dataset.day;
    renderHistoryView();
  });

  $('#historyDatePicker').addEventListener('change', (e) => {
    if (e.target.value) {
      state.selectedHistoryDate = e.target.value;
      renderHistoryView();
    }
  });

  $('#selectedDayLogList').addEventListener('click', (e) => {
    const delBtn = e.target.closest('[data-del-session]');
    if (!delBtn) return;
    deleteSession(delBtn.dataset.delSession);
    renderHistoryView();
    renderTodayView();
    showToast('Entry deleted');
  });

  $('#btnShareDayCard')?.addEventListener('click', async () => {
    const summary = getDaySummary(state.selectedHistoryDate, state.sessions);
    if (summary.sessionCount === 0) {
      showToast('No workouts logged for this day yet');
      return;
    }
    const res = await shareDaySummaryCard(state.selectedHistoryDate, summary, state.profile.name || 'Athlete');
    if (res === 'shared') showToast('Daily summary image shared!');
    else if (res === 'downloaded') showToast('Summary image saved! Ready to post.');
    else showToast('Could not create summary image');
  });

  $('#btnResetHistory')?.addEventListener('click', () => {
    if (state.sessions.length === 0) {
      showToast('Log is already empty');
      return;
    }
    if (confirm('Reset all saved workout history? This cannot be undone.')) {
      clearAllSessions();
      state.sessions = [];
      state.selectedHistoryDate = toDateKey();
      renderHistoryView();
      renderTodayView();
      showToast('Workout log reset');
    }
  });

  $('#btnTestSound')?.addEventListener('click', () => {
    setSoundEnabled(true);
    playTestSound();
    showToast('Playing counting + halfway chime!');
  });

  $('#btnTestCheer')?.addEventListener('click', () => {
    setSoundEnabled(true);
    playTestCheer();
    launchConfetti();
    showToast('Victory cheer & applause!');
  });

  $('#profSound')?.addEventListener('change', (e) => {
    setSoundEnabled(e.target.checked);
    if (e.target.checked) playTestSound();
  });

  // Profile Form
  $('#profileForm').addEventListener('submit', (e) => {
    e.preventDefault();
    state.profile = saveProfile({
      name: $('#profName').value.trim() || 'Guest',
      weightKg: Math.max(30, Math.min(220, Number($('#profWeight').value) || 70)),
      heightCm: Math.max(100, Math.min(240, Number($('#profHeight').value) || 172)),
      age: Math.max(10, Math.min(100, Number($('#profAge').value) || 26)),
      dailyCalorieGoal: Math.max(20, Math.min(3000, Number($('#profCalGoal').value) || 120)),
      voiceEnabled: $('#profVoice').checked,
      soundEnabled: $('#profSound').checked,
      vibrateEnabled: $('#profVibrate').checked,
      mirrorCamera: $('#profMirror').checked
    });
    $('#profileSaveMsg').textContent = 'Saved!';
    setTimeout(() => ($('#profileSaveMsg').textContent = ''), 2000);
    renderProfileList();
    updateHeaderProfileChip();
    const editLabel = $('#editingProfileLabel');
    if (editLabel) editLabel.textContent = state.profile.name || 'Guest';
    renderTodayView();
    scheduleDefaultDailyReminders(state.profile.name || 'Athlete', getReminderTimes());
    playSaveSuccess();
    showToast('Profile saved');
  });
}

/* ---------------- PWA Service Worker & Init ---------------- */
function setupPWA() {
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }
}

function maybeShowWelcomeModal() {
  if (needsFirstRunSetup()) {
    $('#welcomeModal')?.classList.remove('is-hidden');
    backNav?.pushLayer();
    setTimeout(() => $('#welcomeName')?.focus(), 120);
  }
}

function initAndroidNavigation() {
  backNav = setupBackGesture({
    onBack: () => {
      // 1. Close Exercise Demo, Rest Timer, or Routine Builder modal
      if (!$('#exerciseDemoModal')?.classList.contains('is-hidden')) {
        stopExerciseDemoModal();
        return true;
      }
      if (!$('#restTimerModal')?.classList.contains('is-hidden')) {
        closeRestTimer(false);
        return true;
      }
      if (!$('#routineModal')?.classList.contains('is-hidden')) {
        $('#routineModal').classList.add('is-hidden');
        return true;
      }
      // 2. Close Report Modal first
      const reportModal = $('#reportModal');
      if (reportModal && !reportModal.classList.contains('is-hidden')) {
        reportModal.classList.add('is-hidden');
        renderTodayView();
        return true;
      }
      // 2. Close Welcome Setup Modal
      const welcomeModal = $('#welcomeModal');
      if (welcomeModal && !welcomeModal.classList.contains('is-hidden')) {
        markFirstRunSetupDone();
        welcomeModal.classList.add('is-hidden');
        return true;
      }
      // 3. Stop active camera / quick intro demo cleanly
      if (state.running || state.mode === 'camera' || state.introDemoCancel) {
        stopLiveEngine(true);
        showToast('Camera stopped');
        return true;
      }
      // 4. Return from Live Tracker to previous tab, or from secondary tab to Today
      if (state.view === 'live') {
        switchView(state.lastTabView || 'today', { fromBack: true });
        return true;
      }
      if (state.view !== 'today') {
        switchView('today', { fromBack: true });
        return true;
      }
      // Root Today screen — triggers double-back to exit toast
      return false;
    },
    onExitPrompt: (msg) => showToast(msg),
    onAppPause: () => {
      // Release camera & Wake Lock cleanly when user switches to WhatsApp or locks phone
      if (state.mode === 'camera' && state.running) {
        stopLiveEngine(false);
        showToast('Paused while in background');
      } else {
        releaseWakeLock();
      }
    },
    onAppResume: () => {
      if (state.running) requestWakeLock();
      updateOnlineBanner();
    }
  });
}

function init() {
  applyTheme(loadTheme());
  setSoundEnabled(state.profile.soundEnabled !== false);
  initAndroidShell();
  setupTouchRipples();
  populateExerciseDropdown();
  bindEvents();
  initAndroidNavigation();
  updateOnlineBanner();
  updateHeaderProfileChip();
  renderTodayView();
  syncLiveSelectors();
  setupPWA();
  refreshOfflineAiBadge();
  maybeShowWelcomeModal();
  scheduleDefaultDailyReminders(state.profile?.name || 'Athlete', getReminderTimes());
  setTimeout(() => runUpdateCheck(true), 4000);
}

init();
