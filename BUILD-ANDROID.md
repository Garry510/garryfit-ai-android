# GarryFit AI — Build & Install Android APK Guide

This project is pre-configured with **Capacitor 6** + **Android native lifecycle handling** (`js/android.js`) + **60fps interactive UI animations** + **Android swipe/hardware back gesture**.

---

## Option 1 — Build APK Automatically on GitHub (No Android Studio Needed!)
When you create a new GitHub repo for this folder and push it to `main`, **GitHub Actions** automatically builds the installable `.apk` for you in ~2–3 minutes!

1. Create a new empty repository on [github.com/new](https://github.com/new) (e.g. `garryfit-ai-android`).
2. Push this folder to `main`:
   ```powershell
   git init -b main
   git add .
   git commit -m "GarryFit AI Android app with animations and back gesture"
   git remote add origin https://github.com/<YOUR-USERNAME>/garryfit-ai-android.git
   git push -u origin main
   ```
3. Open your repo on GitHub → **Actions** tab → click **Build Android APK**.
4. Once it shows a green checkmark, scroll to **Artifacts** → download **`GarryFit-AI-Android-APK`**.
5. Unzip it to get **`GarryFit-AI-debug.apk`**, copy it to your Android phone, tap to install *(allow "Install unknown apps" when prompted)*!

*(You can also trigger a manual build anytime via **Actions → Build Android APK → Run workflow**.)*

---

## Option 2 — Build Locally With Android Studio
Requires Node.js 18+, Java 17, and Android Studio installed on your computer.

```bash
npm install
npm run cap:init     # Prepares ./www and creates ./android project
npm run cap:open     # Opens the project in Android Studio
```
In Android Studio: **Build → Build Bundle(s) / APK(s) → Build APK(s)**.

---

## Android Features Built In
- **Swipe & Hardware Back Gesture:**
  - Closes open modals (**Report**, **Welcome Setup**, **New Temp Profile**)
  - Stops the live camera / Quick Demo safely instead of killing the app
  - Returns from `Track`, `Log`, or `Profile` → **`Today`** tab
  - Double-back confirmation on **`Today`** (*"Press back again to exit"*)
- **App Lifecycle Protection:** Automatically releases the camera & Wake Lock when switching to another app or locking the phone.
- **Native Capacitor Bridges (with Web/PWA fallbacks):** Status Bar theme (`#070c16`), Splash Screen fade-out, Haptics (`Haptics` / `navigator.vibrate`), Keep-Awake (`KeepAwake` / `navigator.wakeLock`).
- **Interactive UI Animations:** Directional tab slide transitions, staggered card entrances, Material-style touch ripples, animated KPI count-up digits, rising weekly chart bars, pulsing live dot & Free Count glow, bottom-sheet spring modals, and `prefers-reduced-motion` support.
- **Android Manifest Permissions (auto-injected by CI):** `CAMERA`, `INTERNET`, `WAKE_LOCK`, `VIBRATE`.
- **Live-Sync Mode (Enabled):** `capacitor.config.json` loads directly from `https://garry510.github.io/garryfit-ai-android/` (published by `.github/workflows/deploy-pages.yml`). After installing this APK once, every future `git push` to `main` automatically updates the app on users' phones (and `sw.js` caches it for offline use after the first open).
