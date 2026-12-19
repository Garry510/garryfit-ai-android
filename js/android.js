/**
 * GarryFit AI — Android Native Bridge & Back Gesture Manager
 *
 * Works seamlessly in TWO environments with zero extra imports:
 * 1. Installed Android APK (Capacitor): uses native App backButton,
 *    StatusBar, SplashScreen, Haptics & KeepAwake plugins if available.
 * 2. Mobile Web / PWA: uses History API back-gesture stack, Web Vibration,
 *    Screen Wake Lock & Page Visibility lifecycle.
 */

const getCap = () => (typeof window !== 'undefined' ? window.Capacitor : null);
const getPlugin = (name) => {
  const cap = getCap();
  if (!cap?.Plugins) return null;
  return cap.Plugins[name] || null;
};

export function isNativeAndroid() {
  const cap = getCap();
  return Boolean(cap && typeof cap.isNativePlatform === 'function' && cap.isNativePlatform());
}

/**
 * Configure Android status bar appearance & hide splash screen smoothly.
 */
export async function initAndroidShell() {
  try {
    const StatusBar = getPlugin('StatusBar');
    if (StatusBar) {
      await StatusBar.setOverlaysWebView?.({ overlay: false });
      await StatusBar.setBackgroundColor?.({ color: '#070c16' });
      await StatusBar.setStyle?.({ style: 'DARK' });
    }
  } catch { /* ignore */ }

  try {
    const SplashScreen = getPlugin('SplashScreen');
    if (SplashScreen) {
      setTimeout(() => {
        SplashScreen.hide?.({ fadeOutDuration: 280 }).catch(() => {});
      }, 220);
    }
  } catch { /* ignore */ }
}

/**
 * Trigger crisp native haptic feedback on Android APK (falls back to navigator.vibrate).
 */
export async function nativeHaptic(kind = 'light') {
  const Haptics = getPlugin('Haptics');
  if (Haptics) {
    try {
      if (kind === 'success') {
        await Haptics.notification?.({ type: 'SUCCESS' });
        return true;
      }
      if (kind === 'heavy') {
        await Haptics.impact?.({ style: 'HEAVY' });
        return true;
      }
      await Haptics.impact?.({ style: 'LIGHT' });
      return true;
    } catch { /* fallback below */ }
  }

  try {
    if (typeof navigator.vibrate === 'function') {
      if (kind === 'success') navigator.vibrate([70, 55, 130]);
      else if (kind === 'heavy') navigator.vibrate(80);
      else navigator.vibrate(38);
      return true;
    }
  } catch { /* ignore */ }
  return false;
}

/**
 * Keep Android screen awake during live workouts.
 */
export async function setNativeKeepAwake(enable) {
  const KeepAwake = getPlugin('KeepAwake');
  if (KeepAwake) {
    try {
      if (enable) await KeepAwake.keepAwake?.();
      else await KeepAwake.allowSleep?.();
    } catch { /* ignore */ }
  }
}

/**
 * Exit Android app cleanly (used after double-back confirmation on home tab).
 */
export function exitAndroidApp() {
  try {
    const App = getPlugin('App');
    if (App?.exitApp) App.exitApp();
  } catch { /* ignore */ }
}

/**
 * Register unified Android swipe/hardware back gesture handler.
 * `onBack()` should return:
 *   - `true` if the app handled the back press internally (closed modal, stopped camera, returned to Today)
 *   - `false` if already at the root screen (triggers double-back to exit / browser leave)
 */
export function setupBackGesture({ onBack, onExitPrompt, onAppPause, onAppResume }) {
  let lastRootBackAt = 0;

  const handleBack = () => {
    const handled = Boolean(onBack?.());
    if (handled) {
      lastRootBackAt = 0;
      return true;
    }

    const now = Date.now();
    if (now - lastRootBackAt < 2000) {
      if (isNativeAndroid()) {
        exitAndroidApp();
        return true;
      }
      return false;
    }

    lastRootBackAt = now;
    onExitPrompt?.('Press back again to exit');
    return true;
  };

  // 1. Native Capacitor Android hardware & gesture back button
  const App = getPlugin('App');
  if (App?.addListener) {
    try {
      App.addListener('backButton', () => {
        handleBack();
      });
      App.addListener('appStateChange', ({ isActive }) => {
        if (isActive) onAppResume?.();
        else onAppPause?.();
      });
    } catch { /* ignore */ }
  }

  // 2. Web / PWA Android swipe-back gesture stack using History API
  const pushGuardState = () => {
    try {
      if (!history.state || !history.state.__garryfitGuard) {
        history.pushState({ __garryfitGuard: true, ts: Date.now() }, '');
      }
    } catch { /* ignore */ }
  };

  // Seed one guard entry so the very first swipe-back fires popstate instead of instantly closing
  pushGuardState();

  window.addEventListener('popstate', () => {
    const stayedInApp = handleBack();
    if (stayedInApp) {
      // Re-arm guard so the next swipe-back stays controllable inside the app
      setTimeout(pushGuardState, 0);
    }
  });

  // Page visibility fallback for web/PWA backgrounding
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') onAppPause?.();
    else onAppResume?.();
  });

  return {
    pushLayer() {
      try {
        history.pushState({ __garryfitGuard: true, layer: true, ts: Date.now() }, '');
      } catch { /* ignore */ }
    }
  };
}

const DAILY_REMINDER_ID = 1001;

/**
 * Schedule or cancel a TRUE native daily repeating Android alarm notification.
 * Works even when the app is completely closed (requires @capacitor/local-notifications in APK).
 */
export async function syncNativeDailyReminder(enabled, hhmm = '18:30') {
  const LN = getPlugin('LocalNotifications');
  if (!LN) return { native: false, ok: false };

  try {
    await LN.cancel?.({ notifications: [{ id: DAILY_REMINDER_ID }] }).catch(() => {});
    if (!enabled) return { native: true, ok: true, scheduled: false };

    const perm = await LN.requestPermissions?.();
    if (perm?.display && perm.display !== 'granted') {
      return { native: true, ok: false, reason: 'denied' };
    }

    const [hStr, mStr] = String(hhmm).split(':');
    const hour = Math.max(0, Math.min(23, Number(hStr) || 18));
    const minute = Math.max(0, Math.min(59, Number(mStr) || 30));

    await LN.schedule({
      notifications: [
        {
          id: DAILY_REMINDER_ID,
          title: 'GarryFit AI — Workout Time! 💪',
          body: 'Keep your streak alive! Open GarryFit AI for today\'s quick session.',
          schedule: {
            on: { hour, minute },
            repeats: true,
            allowWhileIdle: true
          },
          smallIcon: 'ic_launcher',
          sound: 'default'
        }
      ]
    });
    return { native: true, ok: true, scheduled: true, hour, minute };
  } catch (err) {
    console.warn('LocalNotifications schedule failed:', err);
    return { native: true, ok: false, reason: 'error' };
  }
}

/**
 * Fires a quick test notification in 3 seconds (APK native notification or browser fallback).
 */
export async function sendTestReminderNotification() {
  const LN = getPlugin('LocalNotifications');
  if (LN) {
    try {
      const perm = await LN.requestPermissions?.();
      if (perm?.display && perm.display !== 'granted') {
        return { native: true, ok: false, reason: 'denied' };
      }
      await LN.schedule({
        notifications: [
          {
            id: 1002,
            title: 'GarryFit AI Reminder Test 🔔',
            body: 'Daily workout notifications are working on your phone!',
            schedule: { at: new Date(Date.now() + 2500), allowWhileIdle: true }
          }
        ]
      });
      return { native: true, ok: true };
    } catch { /* fallback below */ }
  }

  if ('Notification' in window) {
    try {
      if (Notification.permission === 'default') await Notification.requestPermission();
      if (Notification.permission === 'granted') {
        new Notification('GarryFit AI Reminder Test 🔔', {
          body: 'Daily workout notifications are working!',
          icon: './icons/icon.svg'
        });
        return { native: false, ok: true };
      }
    } catch { /* ignore */ }
  }
  return { native: false, ok: false };
}
