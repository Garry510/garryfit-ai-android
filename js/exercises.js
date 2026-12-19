/**
 * GarryFit AI — Exercise Catalog
 * Each exercise defines its biomechanical tracking mode, thresholds,
 * calorie parameters (MET + per-rep bonus), target presets, and coaching cues.
 */

export const EXERCISES = [
  {
    id: 'pushups',
    name: 'Push-Ups',
    shortName: 'Push-Ups',
    category: 'Upper Body',
    difficulty: 'Intermediate',
    met: 8.0,
    calPerRepBase: 0.42, // adjusted by user weight / 70kg
    defaultTarget: 10,
    targetPresets: [5, 10, 15, 20, 30],
    muscles: ['Chest', 'Triceps', 'Shoulders', 'Core'],
    cameraTip: 'Place camera to your side at floor height so shoulders, elbows, hips, and ankles are visible.',
    trackingMode: 'angle',
    primaryMetric: 'Elbow Angle',
    icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 18h20"/><path d="M5 18l3-5 6 2 5-3"/><circle cx="19" cy="10" r="1.5" fill="currentColor" stroke="none"/><path d="M8 13l-1 5"/></svg>`,
    accent: '#22c55e',
    downAngle: 98,
    upAngle: 152,
    startPhase: 'UP',
    cues: {
      down: 'Lower your chest smoothly',
      up: 'Push all the way up!',
      goodDepth: 'Great depth — drive up!',
      keepStraight: 'Keep your back straight'
    },
    formTips: [
      'Keep your body in a straight line from head to heels.',
      'Lower until your elbows reach ~90° for full chest activation.',
      'Exhale as you press back to the top.'
    ]
  },
  {
    id: 'squats',
    name: 'Squats',
    shortName: 'Squats',
    category: 'Lower Body',
    difficulty: 'Beginner',
    met: 5.5,
    calPerRepBase: 0.36,
    defaultTarget: 15,
    targetPresets: [10, 15, 20, 25, 30],
    muscles: ['Quads', 'Glutes', 'Hamstrings', 'Core'],
    cameraTip: 'Stand facing slightly angled (45°) or sideways, 6–8 ft back so your full body is in frame.',
    trackingMode: 'angle',
    primaryMetric: 'Knee Angle',
    icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="4.5" r="2"/><path d="M12 7v4l-4 3 1 6"/><path d="M12 11l4 3-1 6"/><path d="M8 9h8"/></svg>`,
    accent: '#38bdf8',
    downAngle: 108,
    upAngle: 156,
    startPhase: 'UP',
    cues: {
      down: 'Sit back into your squat',
      up: 'Stand tall and squeeze glutes',
      goodDepth: 'Solid depth — stand up!',
      keepStraight: 'Keep chest lifted'
    },
    formTips: [
      'Keep your heels flat on the floor and chest upright.',
      'Track knees gently over your toes without caving inward.',
      'Aim for thighs parallel to the ground before standing.'
    ]
  },
  {
    id: 'jumping_jacks',
    name: 'Jumping Jacks',
    shortName: 'J. Jacks',
    category: 'Cardio',
    difficulty: 'Beginner',
    met: 8.5,
    calPerRepBase: 0.25,
    defaultTarget: 20,
    targetPresets: [10, 15, 20, 30, 50],
    muscles: ['Full Body', 'Calves', 'Shoulders', 'Heart'],
    cameraTip: 'Stand facing the camera, 6–8 ft back with space above your head for arms raised.',
    trackingMode: 'jumping_jack',
    primaryMetric: 'Arm & Leg Spread',
    icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="4.5" r="2"/><path d="M12 7v6"/><path d="M12 9L6 4"/><path d="M12 9l6-5"/><path d="M12 13l-4 7"/><path d="M12 13l4 7"/></svg>`,
    accent: '#f59e0b',
    cues: {
      down: 'Jump arms up & feet wide',
      up: 'Bring arms down & feet together',
      goodDepth: 'Full reach! Bring back in',
      keepStraight: 'Stay light on your toes'
    },
    formTips: [
      'Land softly on the balls of your feet to protect your joints.',
      'Raise your hands cleanly above shoulder height each rep.',
      'Keep a steady breathing rhythm.'
    ]
  },
  {
    id: 'lunges',
    name: 'Lunges',
    shortName: 'Lunges',
    category: 'Lower Body',
    difficulty: 'Intermediate',
    met: 6.0,
    calPerRepBase: 0.40,
    defaultTarget: 12,
    targetPresets: [8, 10, 12, 16, 20],
    muscles: ['Quads', 'Glutes', 'Hamstrings', 'Balance'],
    cameraTip: 'Stand sideways or at a 45° angle so both legs and knees are clearly visible.',
    trackingMode: 'angle',
    primaryMetric: 'Lead Knee Angle',
    icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="4.5" r="2"/><path d="M12 7v5l-5 2 1 6"/><path d="M12 12l5 4 3 1"/><path d="M9 9h6"/></svg>`,
    accent: '#a78bfa',
    downAngle: 108,
    upAngle: 155,
    startPhase: 'UP',
    cues: {
      down: 'Drop back knee smoothly',
      up: 'Drive through front heel',
      goodDepth: 'Nice lunge — return tall!',
      keepStraight: 'Keep torso upright'
    },
    formTips: [
      'Take a controlled step so both knees bend close to 90°.',
      'Avoid slamming your back knee into the floor.',
      'Alternate legs evenly to build balanced strength.'
    ]
  },
  {
    id: 'bicep_curls',
    name: 'Bicep Curls',
    shortName: 'Curls',
    category: 'Upper Body',
    difficulty: 'Beginner',
    met: 4.0,
    calPerRepBase: 0.22,
    defaultTarget: 12,
    targetPresets: [8, 10, 12, 15, 20],
    muscles: ['Biceps', 'Forearms'],
    cameraTip: 'Stand facing the camera or slightly angled from waist up, holding weights or water bottles.',
    trackingMode: 'angle',
    primaryMetric: 'Elbow Angle',
    icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 18h8a4 4 0 0 0 4-4v-1a3 3 0 0 0-3-3h-2l1-4"/><circle cx="15" cy="5.5" r="1.5" fill="currentColor" stroke="none"/><path d="M6 14v4"/></svg>`,
    accent: '#f43f5e',
    downAngle: 55,
    upAngle: 145,
    startPhase: 'UP',
    cues: {
      down: 'Curl weight up toward shoulder',
      up: 'Lower slowly with control',
      goodDepth: 'Squeeze! Lower back down',
      keepStraight: 'Pin elbows to your sides'
    },
    formTips: [
      'Avoid swinging your torso for momentum.',
      'Pause briefly at the top of each curl.',
      'Lower slowly for a full extension.'
    ]
  },
  {
    id: 'high_knees',
    name: 'High Knees',
    shortName: 'High Knees',
    category: 'Cardio',
    difficulty: 'Intermediate',
    met: 9.0,
    calPerRepBase: 0.20,
    defaultTarget: 20,
    targetPresets: [10, 15, 20, 30, 40],
    muscles: ['Core', 'Hip Flexors', 'Calves', 'Heart'],
    cameraTip: 'Stand facing the camera, 6–8 ft back so both hips and knees are clearly visible.',
    trackingMode: 'high_knee',
    primaryMetric: 'Knee Lift Height',
    icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="4.5" r="2"/><path d="M11 7v6l-3 7"/><path d="M11 13l5-2 1 5"/><path d="M8 9l6 1"/></svg>`,
    accent: '#14b8a6',
    cues: {
      down: 'Drive knee up past hip level',
      up: 'Switch legs fast!',
      goodDepth: 'High drive — switch!',
      keepStraight: 'Pump your arms & engage core'
    },
    formTips: [
      'Pull your knee up to hip height on every lift.',
      'Stay tall through your spine — avoid leaning back.',
      'Count one rep each time either knee drives high.'
    ]
  },
  {
    id: 'shoulder_press',
    name: 'Shoulder Press',
    shortName: 'Press',
    category: 'Upper Body',
    difficulty: 'Intermediate',
    met: 5.0,
    calPerRepBase: 0.30,
    defaultTarget: 10,
    targetPresets: [8, 10, 12, 15, 20],
    muscles: ['Shoulders', 'Triceps', 'Upper Back'],
    cameraTip: 'Stand facing the camera, waist up, leaving room above your head for extended arms.',
    trackingMode: 'shoulder_press',
    primaryMetric: 'Overhead Angle',
    icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8" r="2"/><path d="M12 10v8"/><path d="M12 12H7V5"/><path d="M12 12h5V5"/><path d="M5 5h4"/><path d="M15 5h4"/></svg>`,
    accent: '#fb923c',
    downAngle: 95,
    upAngle: 155,
    startPhase: 'DOWN',
    cues: {
      down: 'Lower hands to ear level',
      up: 'Press straight overhead!',
      goodDepth: 'Full lockout overhead!',
      keepStraight: 'Brace core — avoid arching back'
    },
    formTips: [
      'Start with elbows bent near 90° at shoulder height.',
      'Press straight upward without locking out aggressively.',
      'Keep your ribs down and core braced.'
    ]
  },
  {
    id: 'plank',
    name: 'Plank Hold',
    shortName: 'Plank',
    category: 'Core',
    difficulty: 'Beginner',
    met: 4.5,
    calPerRepBase: 0.08, // per second held
    defaultTarget: 30,
    targetPresets: [15, 20, 30, 45, 60],
    isHold: true,
    unitLabel: 'sec',
    muscles: ['Core', 'Shoulders', 'Glutes', 'Lower Back'],
    cameraTip: 'Place phone to your side on the floor so head, shoulders, hips, and ankles form one line.',
    trackingMode: 'plank',
    primaryMetric: 'Body Line Angle',
    icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 18h20"/><path d="M4 18l1-4 12-3 2 2v5"/><circle cx="19.5" cy="10.5" r="1.5" fill="currentColor" stroke="none"/></svg>`,
    accent: '#06b6d4',
    cues: {
      down: 'Hold your body straight & tight',
      up: 'Stay level — breathe steadily',
      goodDepth: 'Rock-solid plank! Keep holding!',
      keepStraight: 'Keep hips in line with shoulders'
    },
    formTips: [
      'Keep head, shoulders, hips, and heels in one straight line.',
      'Avoid sagging your lower back or piking hips high.',
      'Breathe slowly and brace your abs the entire hold.'
    ]
  },
  {
    id: 'wall_sit',
    name: 'Wall Sit',
    shortName: 'Wall Sit',
    category: 'Lower Body',
    difficulty: 'Intermediate',
    met: 5.0,
    calPerRepBase: 0.09, // per second held
    defaultTarget: 30,
    targetPresets: [15, 20, 30, 45, 60],
    isHold: true,
    unitLabel: 'sec',
    muscles: ['Quads', 'Glutes', 'Core', 'Calves'],
    cameraTip: 'Place camera to your side so hips, knees, and ankles are clearly visible.',
    trackingMode: 'wall_sit',
    primaryMetric: 'Knee Hold Angle',
    icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 3v18"/><circle cx="9.5" cy="5.5" r="1.8"/><path d="M9 8v6h5v6"/><path d="M9 11h5"/></svg>`,
    accent: '#8b5cf6',
    cues: {
      down: 'Bend knees near 90° and hold',
      up: 'Keep back flat & steady',
      goodDepth: 'Great wall sit — hold strong!',
      keepStraight: 'Keep heels firmly planted'
    },
    formTips: [
      'Slide down until thighs are roughly parallel to the floor.',
      'Press your heels flat into the ground.',
      'Keep your core tight and breathe evenly.'
    ]
  },
  {
    id: 'sit_ups',
    name: 'Sit-Ups',
    shortName: 'Sit-Ups',
    category: 'Core',
    difficulty: 'Beginner',
    met: 6.0,
    calPerRepBase: 0.28,
    defaultTarget: 15,
    targetPresets: [10, 15, 20, 25, 30],
    muscles: ['Abs', 'Core', 'Hip Flexors'],
    cameraTip: 'Place phone to your side at floor level so shoulders, hips, and knees are visible.',
    trackingMode: 'sit_up',
    primaryMetric: 'Hip Curl Angle',
    icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 18h20"/><path d="M5 17l5-5 4 3 4-5 2 8"/><circle cx="6" cy="12" r="1.6" fill="currentColor" stroke="none"/></svg>`,
    accent: '#ec4899',
    downAngle: 88,
    upAngle: 128,
    startPhase: 'DOWN',
    cues: {
      down: 'Lower shoulders back smoothly',
      up: 'Curl chest up toward knees!',
      goodDepth: 'Full crunch — lower with control!',
      keepStraight: 'Avoid pulling on your neck'
    },
    formTips: [
      'Keep feet planted firmly on the floor.',
      'Exhale as you curl your torso up toward your knees.',
      'Lower slowly without slamming your back down.'
    ]
  },
  {
    id: 'mountain_climbers',
    name: 'Mountain Climbers',
    shortName: 'Climbers',
    category: 'Cardio',
    difficulty: 'Intermediate',
    met: 8.8,
    calPerRepBase: 0.22,
    defaultTarget: 20,
    targetPresets: [10, 15, 20, 30, 40],
    muscles: ['Core', 'Shoulders', 'Quads', 'Heart'],
    cameraTip: 'Place phone to your side at floor height showing your full plank and knees.',
    trackingMode: 'mountain_climber',
    primaryMetric: 'Knee Drive',
    icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 18h20"/><path d="M5 18l5-4 4 1 4-5"/><circle cx="19" cy="8.5" r="1.5" fill="currentColor" stroke="none"/><path d="M10 14l2 4"/></svg>`,
    accent: '#10b981',
    cues: {
      down: 'Drive knee toward chest fast',
      up: 'Switch legs smoothly!',
      goodDepth: 'Strong drive — switch!',
      keepStraight: 'Keep hips low & flat'
    },
    formTips: [
      'Hold your shoulders stacked directly over your wrists.',
      'Drive one knee forward toward your chest, then switch briskly.',
      'Avoid bouncing your hips up into the air.'
    ]
  },
  {
    id: 'calf_raises',
    name: 'Calf Raises',
    shortName: 'Calves',
    category: 'Lower Body',
    difficulty: 'Beginner',
    met: 3.8,
    calPerRepBase: 0.14,
    defaultTarget: 20,
    targetPresets: [12, 15, 20, 30, 40],
    muscles: ['Calves', 'Ankles', 'Balance'],
    cameraTip: 'Stand facing the camera or sideways, 6–7 ft away so your entire body is visible.',
    trackingMode: 'calf_raise',
    primaryMetric: 'Heel Lift',
    icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="4" r="2"/><path d="M12 6v7l-2 6"/><path d="M12 13l2 6"/><path d="M7 21h10"/></svg>`,
    accent: '#eab308',
    cues: {
      down: 'Lower heels softly to the floor',
      up: 'Rise high onto your toes!',
      goodDepth: 'Full squeeze at the top!',
      keepStraight: 'Keep legs straight & posture tall'
    },
    formTips: [
      'Rise smoothly onto the balls of your feet and pause for 1 second.',
      'Lower slowly until heels touch the floor.',
      'Keep your torso tall without swaying.'
    ]
  }
];

export function getExerciseById(id) {
  return EXERCISES.find((ex) => ex.id === id) || EXERCISES[0];
}

/**
 * Estimate calories burned for an exercise session.
 * Blends standard MET formula (for active time) with mechanical per-rep cost,
 * scaled by body weight (kg).
 */
export function estimateCalories(exercise, reps, durationSec, weightKg = 70) {
  const safeWeight = Math.max(30, Math.min(220, Number(weightKg) || 70));
  const weightFactor = safeWeight / 70;
  const minutes = Math.max(0, durationSec / 60);
  // MET-based energy: kcal/min = MET * 3.5 * weightKg / 200
  const metCalories = (exercise.met * 3.5 * safeWeight / 200) * minutes;
  // Rep/Hold-based energy floor/blend so fast or paused reps still feel accurate
  const repCalories = reps * exercise.calPerRepBase * weightFactor;
  if (exercise.isHold) {
    return Math.max(0, Number(((metCalories * 0.65 + repCalories * 0.35)).toFixed(1)));
  }
  if (reps === 0 && durationSec < 3) return 0;
  const blended = durationSec > 4 ? Math.max(repCalories * 0.85, (metCalories * 0.45 + repCalories * 0.55)) : repCalories;
  return Math.max(0, Number(blended.toFixed(1)));
}

/**
 * Rough estimated Heart-Rate zone label based on MET intensity and user age.
 */
export function estimateHeartRateZone(exercise, avgSecPerRep, age = 26) {
  const maxHr = Math.max(150, 220 - (Number(age) || 26));
  let intensity = 0.55;
  if (exercise.met >= 8.5) intensity = 0.78;
  else if (exercise.met >= 7.5) intensity = 0.72;
  else if (exercise.met >= 5.5) intensity = 0.64;
  else intensity = 0.56;

  if (avgSecPerRep > 0 && avgSecPerRep < 1.6) intensity += 0.06;
  if (avgSecPerRep > 4.2) intensity -= 0.05;
  intensity = Math.max(0.5, Math.min(0.89, intensity));

  const bpm = Math.round(maxHr * intensity);
  let zone = 'Light Aerobic';
  if (intensity >= 0.78) zone = 'Vigorous Cardio';
  else if (intensity >= 0.68) zone = 'Cardio Endurance';
  else if (intensity >= 0.58) zone = 'Fat Burn Zone';

  return { bpm, zone };
}
