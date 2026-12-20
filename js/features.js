/**
 * GarryFit AI — Routines, Badges, Heatmap, Story Card, Themes, Reminders & GitHub Live-Sync
 */

import { getExerciseById } from './exercises.js';
import { toDateKey } from './storage.js';

export const APP_VERSION = '2.0.0';
export const GITHUB_UPDATE_URL = 'https://raw.githubusercontent.com/Garry510/garryfit-ai-android/main/version.json';

const ROUTINES_KEY = 'garryfit_routines_v1';
const THEME_KEY = 'garryfit_theme_v1';

/* ---------------- 1. Workout Routines (Multi-Set Playlists) ---------------- */
export const DEFAULT_ROUTINES = [
  {
    id: 'routine_warmup',
    name: 'Morning Warmup',
    emoji: '🌅',
    restSec: 30,
    steps: [
      { exerciseId: 'jumping_jacks', target: 20 },
      { exerciseId: 'high_knees', target: 20 },
      { exerciseId: 'squats', target: 10 },
      { exerciseId: 'calf_raises', target: 15 }
    ]
  },
  {
    id: 'routine_upper',
    name: 'Upper Body Burn',
    emoji: '💪',
    restSec: 45,
    steps: [
      { exerciseId: 'pushups', target: 10 },
      { exerciseId: 'shoulder_press', target: 10 },
      { exerciseId: 'bicep_curls', target: 12 },
      { exerciseId: 'plank', target: 30 }
    ]
  },
  {
    id: 'routine_core_legs',
    name: 'Core & Legs',
    emoji: '🔥',
    restSec: 45,
    steps: [
      { exerciseId: 'squats', target: 15 },
      { exerciseId: 'lunges', target: 12 },
      { exerciseId: 'sit_ups', target: 15 },
      { exerciseId: 'wall_sit', target: 30 }
    ]
  }
];

export function loadRoutines() {
  try {
    const raw = localStorage.getItem(ROUTINES_KEY);
    if (raw) {
      const custom = JSON.parse(raw);
      if (Array.isArray(custom)) return [...DEFAULT_ROUTINES, ...custom];
    }
  } catch { /* ignore */ }
  return [...DEFAULT_ROUTINES];
}

export function saveCustomRoutine({ name, restSec = 45, steps }) {
  const custom = loadCustomRoutinesOnly();
  const item = {
    id: `cust_${Date.now()}`,
    name: (name || 'My Routine').trim().slice(0, 32),
    emoji: '⭐',
    isCustom: true,
    restSec: Math.max(10, Math.min(180, Number(restSec) || 45)),
    steps
  };
  custom.push(item);
  localStorage.setItem(ROUTINES_KEY, JSON.stringify(custom));
  return item;
}

export function deleteCustomRoutine(id) {
  const next = loadCustomRoutinesOnly().filter((r) => r.id !== id);
  localStorage.setItem(ROUTINES_KEY, JSON.stringify(next));
}

function loadCustomRoutinesOnly() {
  try {
    const raw = localStorage.getItem(ROUTINES_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch { /* ignore */ }
  return [];
}

/* ---------------- 2. Badges & Milestones ---------------- */
export function computeBadges(sessions = [], streak = 0) {
  const totalReps = sessions.reduce((s, x) => s + (x.completedReps || 0), 0);
  const totalCals = sessions.reduce((s, x) => s + (x.calories || 0), 0);
  const maxPushups = sessions
    .filter((s) => s.exerciseId === 'pushups')
    .reduce((m, s) => Math.max(m, s.completedReps || 0), 0);
  const avgForm = sessions.length
    ? sessions.reduce((s, x) => s + (x.formScore || 0), 0) / sessions.length
    : 0;
  const maxPlank = sessions
    .filter((s) => s.exerciseId === 'plank')
    .reduce((m, s) => Math.max(m, s.completedReps || 0), 0);

  return [
    { id: 'first_rep', icon: '🎯', title: 'First Set', desc: 'Complete 1 workout', unlocked: sessions.length >= 1 },
    { id: 'reps_100', icon: '💯', title: '100 Club', desc: '100 total reps/sec', unlocked: totalReps >= 100 },
    { id: 'reps_500', icon: '🚀', title: '500 Warrior', desc: '500 total reps/sec', unlocked: totalReps >= 500 },
    { id: 'streak_3', icon: '🔥', title: '3-Day Streak', desc: 'Active 3 days straight', unlocked: streak >= 3 },
    { id: 'streak_7', icon: '👑', title: '7-Day Beast', desc: 'Full week streak', unlocked: streak >= 7 },
    { id: 'cal_100', icon: '⚡', title: '100 kcal', desc: 'Burn 100+ kcal total', unlocked: totalCals >= 100 },
    { id: 'pushup_20', icon: '💪', title: 'Push-Up Pro', desc: '20+ in one set', unlocked: maxPushups >= 20 },
    { id: 'plank_45', icon: '🛡️', title: 'Iron Core', desc: '45s+ Plank hold', unlocked: maxPlank >= 45 },
    { id: 'form_92', icon: '✨', title: 'Form Master', desc: '92%+ avg form (3+ sets)', unlocked: sessions.length >= 3 && avgForm >= 92 }
  ];
}

/* ---------------- 3. 35-Day Monthly Activity Heatmap ---------------- */
export function renderHeatmapHTML(sessions = [], selectedDateKey = '') {
  const byDay = {};
  for (const s of sessions) {
    byDay[s.dateKey] = (byDay[s.dateKey] || 0) + (s.calories || 0);
  }
  const vals = Object.values(byDay);
  const maxCal = Math.max(...vals, 20);

  const cells = [];
  const today = new Date();
  today.setHours(12, 0, 0, 0);
  for (let i = 34; i >= 0; i--) {
    const dt = new Date(today.getTime() - i * 86400000);
    const key = toDateKey(dt);
    const cal = byDay[key] || 0;
    let level = 0;
    if (cal > 0) {
      const ratio = cal / maxCal;
      level = ratio >= 0.75 ? 4 : ratio >= 0.45 ? 3 : ratio >= 0.2 ? 2 : 1;
    }
    const sel = key === selectedDateKey ? 'is-selected' : '';
    const title = `${key}: ${cal.toFixed(1)} kcal`;
    cells.push(`<button type="button" class="hm-cell hm-l${level} ${sel}" data-hm-date="${key}" title="${title}" aria-label="${title}"></button>`);
  }
  return cells.join('');
}

/* ---------------- 4. Shareable 9:16 Workout Story Card (PNG) ---------------- */
export async function shareWorkoutStoryCard(report, profileName = 'Athlete') {
  const ex = getExerciseById(report.exerciseId);
  const canvas = document.createElement('canvas');
  canvas.width = 720;
  canvas.height = 1280;
  const ctx = canvas.getContext('2d');

  const rr = (x, y, w, h, r) => {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  };

  // Dramatic dark gradient background
  const bg = ctx.createLinearGradient(0, 0, 720, 1280);
  bg.addColorStop(0, '#070e1c');
  bg.addColorStop(0.55, '#0b182d');
  bg.addColorStop(1, '#040912');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 720, 1280);

  const glow = ctx.createRadialGradient(360, 420, 30, 360, 420, 420);
  glow.addColorStop(0, `${ex.accent}38`);
  glow.addColorStop(1, 'transparent');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, 720, 1280);

  // Header brand lockup
  ctx.textAlign = 'center';
  ctx.font = '800 44px system-ui, -apple-system, sans-serif';
  ctx.fillStyle = '#f8fafc';
  ctx.fillText('Garry', 302, 132);
  ctx.fillStyle = '#4ade80';
  ctx.fillText('Fit', 402, 132);
  ctx.fillStyle = 'rgba(34,197,94,0.2)';
  ctx.strokeStyle = 'rgba(34,197,94,0.5)';
  ctx.lineWidth = 2;
  rr(438, 96, 62, 42, 12);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#86efac';
  ctx.font = '800 22px system-ui, sans-serif';
  ctx.fillText('AI', 469, 125);

  ctx.fillStyle = '#94a3b8';
  ctx.font = '600 22px system-ui, sans-serif';
  ctx.fillText(`${profileName}  ·  ${new Date().toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}`, 360, 184);

  // Hero card
  ctx.fillStyle = 'rgba(15,23,42,0.88)';
  ctx.strokeStyle = `${ex.accent}66`;
  ctx.lineWidth = 3;
  rr(60, 260, 600, 620, 36);
  ctx.fill();
  ctx.stroke();

  if (report.isNewBest) {
    ctx.fillStyle = 'rgba(245,158,11,0.22)';
    ctx.strokeStyle = 'rgba(245,158,11,0.55)';
    rr(210, 304, 300, 48, 24);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#fde68a';
    ctx.font = '800 20px system-ui, sans-serif';
    ctx.fillText('🏆 NEW PERSONAL BEST', 360, 335);
  }

  ctx.fillStyle = '#f8fafc';
  ctx.font = '800 44px system-ui, sans-serif';
  ctx.fillText(ex.name.toUpperCase(), 360, 422);

  const unit = ex.isHold ? 'SECONDS HELD' : 'REPS COMPLETED';
  ctx.fillStyle = ex.accent;
  ctx.font = '800 156px system-ui, sans-serif';
  ctx.fillText(String(report.completedReps), 360, 594);

  ctx.fillStyle = '#94a3b8';
  ctx.font = '700 22px system-ui, sans-serif';
  ctx.fillText(unit, 360, 642);

  // 3 compact stat tiles
  const stats = [
    ['CALORIES', `${report.calories.toFixed(1)} kcal`],
    ['FORM', `${report.formScore}%`],
    ['TIME', `${Math.round(report.durationSec)}s`]
  ];
  stats.forEach(([lbl, val], i) => {
    const sx = 96 + i * 184;
    ctx.fillStyle = 'rgba(7,12,22,0.72)';
    ctx.strokeStyle = 'rgba(148,163,184,0.2)';
    ctx.lineWidth = 1.5;
    rr(sx, 706, 160, 122, 22);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#94a3b8';
    ctx.font = '700 15px system-ui, sans-serif';
    ctx.fillText(lbl, sx + 80, 748);
    ctx.fillStyle = '#f8fafc';
    ctx.font = '800 28px system-ui, sans-serif';
    ctx.fillText(val, sx + 80, 798);
  });

  // Footer CTA
  ctx.fillStyle = '#cbd5e1';
  ctx.font = '600 24px system-ui, sans-serif';
  ctx.fillText('Tracked live with AI camera · Zero login', 360, 990);

  ctx.fillStyle = '#22c55e';
  rr(160, 1030, 400, 66, 33);
  ctx.fill();
  ctx.fillStyle = '#04130a';
  ctx.font = '800 24px system-ui, sans-serif';
  ctx.fillText('GarryFit AI', 360, 1072);

  const blob = await new Promise((res) => canvas.toBlob(res, 'image/png'));
  if (!blob) return false;
  const filename = `garryfit-${ex.id}-${toDateKey()}.png`;
  const file = new File([blob], filename, { type: 'image/png' });

  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try {
      await navigator.share({
        title: `GarryFit AI — ${ex.name}`,
        text: `Just crushed ${report.completedReps} ${ex.isHold ? 'sec' : 'reps'} of ${ex.name} (${report.calories.toFixed(1)} kcal, ${report.formScore}% form)!`,
        files: [file]
      });
      return 'shared';
    } catch { /* fallback to download */ }
  }

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
  return 'downloaded';
}

/* ---------------- 4B. Shareable Daily Summary Image Card (PNG) ---------------- */
export async function shareDaySummaryCard(dateKey, summary, profileName = 'Athlete') {
  const canvas = document.createElement('canvas');
  canvas.width = 720;
  canvas.height = 900;
  const ctx = canvas.getContext('2d');

  const rr = (x, y, w, h, r) => {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  };

  // Dark sporty backdrop
  const bg = ctx.createLinearGradient(0, 0, 720, 900);
  bg.addColorStop(0, '#070e1c');
  bg.addColorStop(0.55, '#0b182d');
  bg.addColorStop(1, '#040912');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 720, 900);

  const glow = ctx.createRadialGradient(360, 260, 24, 360, 260, 380);
  glow.addColorStop(0, 'rgba(34, 197, 94, 0.24)');
  glow.addColorStop(1, 'transparent');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, 720, 900);

  // Brand lockup
  ctx.textAlign = 'center';
  ctx.font = '800 38px system-ui, -apple-system, sans-serif';
  ctx.fillStyle = '#f8fafc';
  ctx.fillText('Garry', 308, 92);
  ctx.fillStyle = '#4ade80';
  ctx.fillText('Fit', 394, 92);
  ctx.fillStyle = 'rgba(34,197,94,0.2)';
  ctx.strokeStyle = 'rgba(34,197,94,0.5)';
  ctx.lineWidth = 2;
  rr(428, 60, 56, 38, 10);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#86efac';
  ctx.font = '800 19px system-ui, sans-serif';
  ctx.fillText('AI', 456, 86);

  const prettyDate = new Date(`${dateKey}T12:00:00`).toLocaleDateString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric'
  });
  ctx.fillStyle = '#94a3b8';
  ctx.font = '600 20px system-ui, sans-serif';
  ctx.fillText(`${profileName}  ·  ${prettyDate}`, 360, 134);

  // Main summary card
  ctx.fillStyle = 'rgba(15,23,42,0.88)';
  ctx.strokeStyle = 'rgba(34,197,94,0.45)';
  ctx.lineWidth = 2.5;
  rr(52, 174, 616, 560, 32);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#94a3b8';
  ctx.font = '700 18px system-ui, sans-serif';
  ctx.fillText('DAILY WORKOUT SUMMARY', 360, 224);

  ctx.fillStyle = '#4ade80';
  ctx.font = '800 108px system-ui, sans-serif';
  ctx.fillText(`${summary.totalCalories.toFixed(1)}`, 360, 336);
  ctx.fillStyle = '#cbd5e1';
  ctx.font = '700 20px system-ui, sans-serif';
  ctx.fillText('KCAL BURNED', 360, 372);

  // 3 stat boxes
  const stats = [
    ['TOTAL REPS', String(summary.totalReps)],
    ['SETS', String(summary.sessionCount)],
    ['AVG FORM', summary.avgFormScore ? `${summary.avgFormScore}%` : '—']
  ];
  stats.forEach(([lbl, val], i) => {
    const sx = 86 + i * 190;
    ctx.fillStyle = 'rgba(7,12,22,0.72)';
    ctx.strokeStyle = 'rgba(148,163,184,0.22)';
    ctx.lineWidth = 1.5;
    rr(sx, 408, 168, 108, 20);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#94a3b8';
    ctx.font = '700 14px system-ui, sans-serif';
    ctx.fillText(lbl, sx + 84, 446);
    ctx.fillStyle = '#f8fafc';
    ctx.font = '800 30px system-ui, sans-serif';
    ctx.fillText(val, sx + 84, 492);
  });

  // Top exercises list (up to 4)
  const entries = Object.entries(summary.byExercise || {})
    .sort((a, b) => b[1] - a[1])
    .slice(0, 4);

  if (entries.length > 0) {
    ctx.textAlign = 'left';
    ctx.fillStyle = '#94a3b8';
    ctx.font = '700 14px system-ui, sans-serif';
    ctx.fillText('EXERCISES COMPLETED', 92, 558);

    entries.forEach(([exId, count], i) => {
      const ex = getExerciseById(exId);
      const y = 592 + i * 34;
      ctx.fillStyle = ex.accent || '#4ade80';
      ctx.beginPath();
      ctx.arc(100, y - 6, 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#f8fafc';
      ctx.font = '600 19px system-ui, sans-serif';
      ctx.fillText(ex.name, 118, y);
      ctx.textAlign = 'right';
      ctx.fillStyle = '#cbd5e1';
      ctx.font = '700 19px system-ui, sans-serif';
      ctx.fillText(`${count} ${ex.trackingMode === 'hold' ? 'sec' : 'reps'}`, 628, y);
      ctx.textAlign = 'left';
    });
  }

  // Footer
  ctx.textAlign = 'center';
  ctx.fillStyle = '#64748b';
  ctx.font = '600 17px system-ui, sans-serif';
  ctx.fillText('Tracked with GarryFit AI · Made by Garry', 360, 816);

  const blob = await new Promise((res) => canvas.toBlob(res, 'image/png'));
  if (!blob) return false;
  const filename = `garryfit-log-${dateKey}.png`;
  const file = new File([blob], filename, { type: 'image/png' });

  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try {
      await navigator.share({
        title: `GarryFit AI — ${prettyDate}`,
        text: `Workout done! ${summary.totalCalories.toFixed(1)} kcal burned, ${summary.totalReps} reps across ${summary.sessionCount} sets 💪`,
        files: [file]
      });
      return 'shared';
    } catch { /* fallback to download */ }
  }

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
  return 'downloaded';
}

/* ---------------- 5. Theme & Accent Color Picker ---------------- */
export const ACCENT_THEMES = {
  emerald: { primary: '#22c55e', hover: '#16a34a', label: 'Emerald' },
  blue: { primary: '#38bdf8', hover: '#0284c7', label: 'Blue' },
  orange: { primary: '#f97316', hover: '#ea580c', label: 'Orange' },
  purple: { primary: '#a855f7', hover: '#9333ea', label: 'Purple' }
};

export function loadTheme() {
  try {
    const raw = localStorage.getItem(THEME_KEY);
    if (raw) return { mode: 'dark', accent: 'emerald', ...JSON.parse(raw) };
  } catch { /* ignore */ }
  return { mode: 'dark', accent: 'emerald' };
}

export function saveAndApplyTheme(theme) {
  const clean = {
    mode: theme.mode === 'light' ? 'light' : 'dark',
    accent: ACCENT_THEMES[theme.accent] ? theme.accent : 'emerald'
  };
  localStorage.setItem(THEME_KEY, JSON.stringify(clean));
  applyTheme(clean);
  return clean;
}

export function applyTheme(theme = loadTheme()) {
  const root = document.documentElement;
  const palette = ACCENT_THEMES[theme.accent] || ACCENT_THEMES.emerald;
  root.style.setProperty('--primary', palette.primary);
  root.style.setProperty('--primary-hover', palette.hover);
  root.dataset.theme = theme.mode === 'light' ? 'light' : 'dark';
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', theme.mode === 'light' ? '#f1f5f9' : '#070c16');
}

/* ---------------- 7. GitHub Live-Sync Update Checker ---------------- */
function compareVersions(a, b) {
  const pa = String(a).split('.').map(Number);
  const pb = String(b).split('.').map(Number);
  for (let i = 0; i < 3; i++) {
    const diff = (pa[i] || 0) - (pb[i] || 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

export async function checkForGitHubUpdate() {
  if (!navigator.onLine) return { status: 'offline', current: APP_VERSION };
  try {
    const res = await fetch(`${GITHUB_UPDATE_URL}?t=${Date.now()}`, { cache: 'no-store' });
    if (!res.ok) return { status: 'error', current: APP_VERSION };
    const remote = await res.json();
    const hasUpdate = compareVersions(remote.version || '0.0.0', APP_VERSION) > 0;
    return {
      status: hasUpdate ? 'update' : 'latest',
      current: APP_VERSION,
      latest: remote.version || APP_VERSION,
      notes: remote.notes || '',
      apkUrl: remote.apkUrl || 'https://github.com/Garry510/garryfit-ai-android/actions',
      liveUrl: remote.liveUrl || 'https://garry510.github.io/garryfit-ai-android/'
    };
  } catch {
    return { status: 'error', current: APP_VERSION };
  }
}
