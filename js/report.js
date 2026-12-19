/**
 * GarryFit AI — Post-Exercise Report Builder & Renderer
 */

import { estimateCalories, estimateHeartRateZone, getExerciseById } from './exercises.js';

export function buildSessionReport({
  exercise,
  targetReps,
  completedReps,
  durationSec,
  repDurations = [],
  repScores = [],
  profile,
  mode = 'camera',
  isNewBest = false
}) {
  const safeDuration = Math.max(1, Math.round(durationSec));
  const calories = estimateCalories(exercise, completedReps, safeDuration, profile?.weightKg || 70);
  const completionPct = targetReps > 0 ? Math.min(100, Math.round((completedReps / targetReps) * 100)) : 100;
  const avgPaceSec = completedReps > 0
    ? Number((safeDuration / completedReps).toFixed(2))
    : 0;

  const validDurs = repDurations.filter((d) => d > 0);
  const fastestRepSec = validDurs.length ? Number(Math.min(...validDurs).toFixed(2)) : avgPaceSec;
  const slowestRepSec = validDurs.length ? Number(Math.max(...validDurs).toFixed(2)) : avgPaceSec;

  const formScore = repScores.length
    ? Math.round(repScores.reduce((a, b) => a + b, 0) / repScores.length)
    : completedReps > 0
      ? 88
      : 0;

  const hr = estimateHeartRateZone(exercise, avgPaceSec, profile?.age || 26);

  return {
    exerciseId: exercise.id,
    exerciseName: exercise.name,
    targetReps,
    completedReps,
    completionPct,
    durationSec: safeDuration,
    calories,
    avgPaceSec,
    fastestRepSec,
    slowestRepSec,
    formScore,
    met: exercise.met,
    estimatedBpm: hr.bpm,
    heartRateZone: hr.zone,
    muscles: exercise.muscles,
    repDurations: validDurs,
    mode,
    isNewBest
  };
}

export function formatDuration(seconds) {
  const s = Math.max(0, Math.round(seconds));
  const mins = Math.floor(s / 60);
  const rem = s % 60;
  return mins > 0 ? `${mins}m ${String(rem).padStart(2, '0')}s` : `${rem}s`;
}

function getCoachingInsight(report) {
  if (report.completedReps === 0) {
    return 'No reps were counted yet. Try stepping back so your joints stay visible or use +1 Rep manual count.';
  }
  if (report.targetReps === 0) {
    return `Awesome Free Count set — ${report.completedReps} reps completed with ${report.formScore}% form quality! Tap Do Again anytime to beat your personal best.`;
  }
  if (report.completionPct >= 100 && report.formScore >= 90) {
    return `Target crushed with ${report.formScore}% form quality! Consider bumping your next set up by 2–3 reps.`;
  }
  if (report.completionPct >= 100) {
    return 'Goal complete! On your next set, slow the lowering phase by 1 second for even stronger muscle tension.';
  }
  return `Solid effort completing ${report.completionPct}% of your target. Rest 45–60 seconds and finish the remaining reps when ready.`;
}

function buildTempoChartSVG(repDurations, accentColor) {
  if (!repDurations || repDurations.length === 0) {
    return `<div class="report-empty-chart">No per-rep tempo recorded</div>`;
  }
  const bars = repDurations.slice(0, 30);
  const width = 460;
  const height = 104;
  const padX = 10;
  const padY = 14;
  const maxVal = Math.max(...bars, 1);
  const gap = 4;
  const barW = Math.max(5, (width - padX * 2 - gap * (bars.length - 1)) / bars.length);

  const rects = bars
    .map((val, i) => {
      const h = Math.max(8, (val / maxVal) * (height - padY * 2 - 12));
      const x = padX + i * (barW + gap);
      const y = height - padY - h;
      return `
        <g>
          <rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${barW.toFixed(1)}" height="${h.toFixed(1)}" rx="3" fill="${accentColor}" opacity="0.88">
            <title>Rep ${i + 1}: ${val}s</title>
          </rect>
          ${bars.length <= 16 ? `<text x="${(x + barW / 2).toFixed(1)}" y="${height - 2}" font-size="9" text-anchor="middle" fill="#94a3b8">${i + 1}</text>` : ''}
        </g>
      `;
    })
    .join('');

  return `
    <svg viewBox="0 0 ${width} ${height}" class="tempo-svg" role="img" aria-label="Rep by rep duration chart">
      <line x1="${padX}" y1="${height - padY}" x2="${width - padX}" y2="${height - padY}" stroke="rgba(148,163,184,0.22)" stroke-width="1"/>
      ${rects}
    </svg>
  `;
}

export function renderReportHTML(report, nextExercise = null, routineCtx = null) {
  const ex = getExerciseById(report.exerciseId);
  const unit = ex.isHold ? 'sec' : 'reps';
  const isFree = !report.targetReps || report.targetReps <= 0;
  const goalHit = isFree ? report.completedReps > 0 : report.completedReps >= report.targetReps;
  const insight = getCoachingInsight(report);
  const calPerMin = report.durationSec > 0 ? ((report.calories / report.durationSec) * 60).toFixed(1) : '0.0';
  const walkMinutes = Math.max(0.1, report.calories / 4.2).toFixed(1);
  const subtitle = isFree
    ? `${report.completedReps} ${unit} · Free Count (stopped by you)`
    : `${report.completedReps} of ${report.targetReps} target ${unit} (${report.completionPct}%)`;

  return `
    <div class="report-hero ${goalHit ? 'is-complete' : ''}" style="--accent:${ex.accent}">
      <div class="report-badge-row">
        <span class="pill-badge ${goalHit ? 'pill-success' : 'pill-warn'}">
          ${isFree ? 'Free Count Saved' : goalHit ? 'Target Completed' : 'Session Saved'}
        </span>
        ${report.isNewBest ? `<span class="pill-badge pill-gold">🏆 New Personal Best!</span>` : ''}
        <span class="pill-badge pill-muted">
          ${report.mode === 'demo' ? 'Demo Simulation' : report.mode === 'manual' ? 'Manual Count' : 'Live AI Camera'}
        </span>
      </div>
      <div class="report-title-row">
        <div class="report-icon" style="color:${ex.accent};border-color:${ex.accent}44;background:${ex.accent}18">
          ${ex.icon}
        </div>
        <div>
          <h2>${ex.name} Report</h2>
          <p class="muted">${subtitle}</p>
        </div>
      </div>

      <div class="report-progress-track">
        <div class="report-progress-fill" style="width:${report.completionPct}%;background:${ex.accent}"></div>
      </div>
    </div>

    <div class="report-stats-grid">
      <div class="report-stat highlight-cal">
        <span class="stat-label">Calories Burned</span>
        <strong class="stat-val">${report.calories.toFixed(1)} <small>kcal</small></strong>
        <span class="stat-sub">~${calPerMin} kcal/min</span>
      </div>
      <div class="report-stat">
        <span class="stat-label">Active Time</span>
        <strong class="stat-val">${formatDuration(report.durationSec)}</strong>
        <span class="stat-sub">MET Score ${report.met}</span>
      </div>
      <div class="report-stat">
        <span class="stat-label">Avg Pace</span>
        <strong class="stat-val">${report.avgPaceSec}<small>s/rep</small></strong>
        <span class="stat-sub">Best ${report.fastestRepSec}s · Slow ${report.slowestRepSec}s</span>
      </div>
      <div class="report-stat">
        <span class="stat-label">Form Quality</span>
        <strong class="stat-val">${report.formScore}<small>%</small></strong>
        <span class="stat-sub">Range & control</span>
      </div>
    </div>

    <div class="report-extra-row">
      <div class="report-mini-card">
        <span class="stat-label">Est. Heart Rate Zone</span>
        <div class="mini-card-val">${report.estimatedBpm} bpm <span>· ${report.heartRateZone}</span></div>
      </div>
      <div class="report-mini-card">
        <span class="stat-label">Brisk Walk Equivalent</span>
        <div class="mini-card-val">${walkMinutes} min <span>of walking energy</span></div>
      </div>
    </div>

    <div class="report-section">
      <div class="section-inline-head">
        <span>Rep-by-Rep Tempo (seconds per rep)</span>
        <span class="muted">${report.repDurations.length} reps</span>
      </div>
      ${buildTempoChartSVG(report.repDurations, ex.accent)}
    </div>

    <div class="report-section">
      <span class="stat-label">Muscles Worked</span>
      <div class="chip-row">
        ${report.muscles.map((m) => `<span class="muscle-chip">${m}</span>`).join('')}
      </div>
    </div>

    <div class="report-insight">
      <strong>Coach Tip:</strong> ${insight}
    </div>

    <div class="report-actions">
      <button class="btn btn-secondary" data-action="report-share">📤 Share Card</button>
      <button class="btn btn-secondary" data-action="report-rest" data-rest-sec="${routineCtx?.restSec || 45}">⏱ Rest ${routineCtx?.restSec || 45}s</button>
      <button class="btn btn-secondary" data-action="report-retry">Do Again</button>
      <button class="btn btn-secondary" data-action="report-history">Log</button>
      ${
        nextExercise
          ? `<button class="btn btn-primary" data-action="report-next" data-next-id="${nextExercise.id}">${routineCtx ? `Next (${routineCtx.index + 1}/${routineCtx.total}): ` : 'Next: '}${nextExercise.name} →</button>`
          : `<button class="btn btn-primary" data-action="report-close">Done</button>`
      }
    </div>
  `;
}
