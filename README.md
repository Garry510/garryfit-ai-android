# GarryFit AI — Android Live Workout Counter

<p align="center">
  <img src="./icons/logo-full.svg" alt="GarryFit AI Logo" width="280" />
</p>

<p align="center">
  <strong>Version:</strong> <code>v2.0.1</code> &nbsp;·&nbsp;
  <strong>Platform:</strong> Android (Capacitor) &nbsp;·&nbsp;
  <strong>Live-Sync Mirror:</strong> <a href="https://garry510.github.io/garryfit-ai-android/">garry510.github.io/garryfit-ai-android</a>
</p>

A lightweight, fast, offline-first **Android workout tracker** powered by on-device **MediaPipe Pose Landmarker**. Count reps in real time using your phone camera (100% private — no video leaves your device), follow animated demos, track daily progress, and stay consistent with personalized daily reminders.

---

## Key Features

### 12 AI-Tracked Exercises
- **Upper Body:** Push-Ups, Bicep Curls, Shoulder Press
- **Lower Body:** Squats, Lunges, Calf Raises, Wall Sit
- **Core:** Plank, Sit-Ups
- **Cardio:** Jumping Jacks, High Knees, Mountain Climbers

### 5-Tab Mobile UI
- **Today:** Daily goal ring, calories burned, active time, streak counter, **Water Intake mini tracker** (8-glass goal), and **Guided Workout Routines**.
- **Exercises:** Search bar, category filter pills (`All`, `Upper Body`, `Lower Body`, `Core`, `Cardio`, `Holds`), and compact collapsible cards with **Demo** and **Start Live** buttons.
- **Log:** 7-day interactive chart, 35-day activity heatmap, per-day session breakdown, **Share Post Image** (lightweight PNG summary card), and a **Reset** button.
- **Profile:** Minimal single-profile setup (weight, height, age, daily calorie goal), **Demo Hero Suit selector** (*Crimson*, *Stealth*, *Volt*), **3× Customizable Daily Notification Times** with a **Test** button, Light/Dark theme + accent colors, JSON Backup/Restore, sound tests, and offline AI caching.
- **About:** App overview, privacy & safety note, and creator links.

### Live Camera, Sound & Android Experience
- **Live Framing Guide:** Subtle body silhouette guide when starting a workout or stepping out of frame.
- **Auto-Pause & Resume:** Automatically pauses and speaks *"Paused — step back into view"* if no body is detected for ~3.5 seconds, and resumes when you return.
- **Native Android Text-to-Speech:** Speaks live rep counts (`1, 2, 3…`), *"Halfway there!"*, *"Last one!"*, and *"Target reached!"* using `@capacitor-community/text-to-speech`.
- **Indian Classical & Tabla Sounds:** Pure WebAudio melodies inspired by *Raag Bhupali & Yaman* with warm synthesized tabla taps (zero external audio files).
- **Animated Masked Hero Demos:** Crisp Canvas2D character demos with exercise props (gym mat, brick wall, dumbbells, alternating legs, toe-tilt).
- **Rest Timer Breathing Circle:** Smooth `Inhale… / Exhale…` animation between routine sets.
- **3× Daily Personalized Notifications:** Default **7:30 AM**, **1:30 PM**, and **7:00 PM** reminders with the GarryFit AI status-bar logo (`ic_stat_garryfit`) and your profile name — customizable in **Profile**.
- **Android Native Handling:** Hardware/swipe back gesture support, Screen Wake Lock during workouts, native haptic vibration, and fast **Stale-While-Revalidate** caching.

---

## Download & Install the Android APK

1. Open the repository on GitHub: **[github.com/Garry510/garryfit-ai-android](https://github.com/Garry510/garryfit-ai-android)**
2. Go to the **Actions** tab and click the latest green **Build Android APK** workflow run.
3. Scroll to **Artifacts** and download **`GarryFit-AI-Android-APK`**.
4. Unzip the file on your phone and tap **`GarryFit-AI-debug.apk`** to install *(allow "Install from unknown sources" if prompted)*.

### Recommended Phone Settings (for reliable reminders)
- **Notifications:** Allow notifications for **GarryFit AI** in Android Settings.
- **Alarms & reminders:** Set to **Allowed** (Android 12+).
- **Battery:** Set to **Unrestricted** so scheduled daily reminders arrive on time.

---

## How Live-Sync Updates Work

The Android app uses **Capacitor Live-Sync**, pointing to GitHub Pages:
`https://garry510.github.io/garryfit-ai-android/`

- **UI, CSS, JS, sounds, demos, exercises:** Push to `main` — once **Deploy GitHub Pages (Live-Sync)** completes, reopen the app online and changes load automatically (**no APK reinstall needed**).
- **Native Android changes** *(app icon, splash screen, permissions, or Capacitor plugins)*: Download and install the newly built APK from **Actions → Build Android APK**.

---

## Run & Test Locally

### Prerequisites
- [Node.js](https://nodejs.org/) v18 or newer

### Steps
```bash
git clone https://github.com/Garry510/garryfit-ai-android.git
cd garryfit-ai-android
node server.js
```
Open **`http://localhost:8080`** in Chrome or Edge *(use `F12` → `Ctrl+Shift+M` for Mobile View)*.

### Build the Web Bundle (`./www`)
```bash
npm install
npm run build:www
```

### Build Android APK with GitHub Actions
Push changes to `main` (or trigger **workflow_dispatch** in GitHub **Actions**). `.github/workflows/build-android-apk.yml` automatically:
1. Prepares and minifies `./www`
2. Runs `npx cap add android` and `npx cap sync android`
3. Generates launcher icons, splash images, and the monochrome notification bar icon (`ic_stat_garryfit.png`)
4. Adds required Android permissions (`CAMERA`, `INTERNET`, `WAKE_LOCK`, `VIBRATE`, `POST_NOTIFICATIONS`, `SCHEDULE_EXACT_ALARM`)
5. Compiles `GarryFit-AI-debug.apk` and uploads it as an artifact

---

## Project Structure

```text
garryfit-ai-android/
├── index.html                  # 5-tab mobile UI shell
├── styles.css                  # Responsive dark/light theme & animations
├── manifest.webmanifest        # PWA metadata
├── sw.js                       # Offline & stale-while-revalidate caching
├── version.json                # Live-Sync version metadata (v2.0.1)
├── capacitor.config.json       # Capacitor Live-Sync & plugin config
├── package.json                # Capacitor & native plugin dependencies
├── .github/workflows/
│   ├── build-android-apk.yml   # Automated Android APK build
│   └── deploy-pages.yml        # Automated GitHub Pages Live-Sync deploy
├── icons/
│   ├── icon.svg                # App launcher logo
│   ├── icon-maskable.svg       # Adaptive Android icon
│   ├── ic_stat_garryfit.svg    # Monochrome notification status-bar icon
│   └── logo-full.svg           # Full GarryFit AI wordmark
├── js/
│   ├── app.js                  # Main controller, navigation & workout flow
│   ├── android.js              # Capacitor bridge (TTS, notifications, back gesture, haptics)
│   ├── exercises.js            # 12 exercises & MET calorie formulas
│   ├── pose.js                 # MediaPipe Pose, framing silhouette & animated hero demos
│   ├── counter.js              # Rep counter state machine & posture scorer
│   ├── sound.js                # Indian Raag & tabla WebAudio synthesizer
│   ├── features.js             # Routines, badges, heatmap, PNG share card & Live-Sync checker
│   ├── storage.js              # Local profile, targets & workout log persistence
│   └── report.js               # Post-workout report & SVG tempo chart
└── scripts/
    └── prepare-www.mjs         # Lightweight ./www bundler
```

---

## Privacy & Safety
- **100% On-Device AI:** Camera frames are processed locally on your device and are never uploaded.
- **Local Data:** All profiles, logs, water tracking, and settings stay on your phone (export anytime via **Profile → Backup**).
- **Fitness Note:** Focus on proper form and rest when needed.

---

## Creator
Made with ❤️ by **Gaurav Tayade (Garry)**

- **LinkedIn:** [linkedin.com/in/gaurav-tayade-0869861b5](https://www.linkedin.com/in/gaurav-tayade-0869861b5?utm_source=share_via&utm_content=profile&utm_medium=member_android)
- **GitHub:** [github.com/Garry510](https://github.com/Garry510)
