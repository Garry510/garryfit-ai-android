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
 * Speak text using Android's native TextToSpeech plugin (Capacitor)
 * so counting ("1", "2"), "Halfway there!", "Paused", and "Target reached!"
 * work reliably inside the installed Android APK.
 * Returns true if handled natively, false to fall back to Web Speech API.
 */
export function nativeSpeak(text, { lang = 'en-IN', rate = 1.05, pitch = 1.0, volume = 1.0 } = {}) {
  const TTS = getPlugin('TextToSpeech');
  if (!TTS || !text) return false;
  try {
    TTS.stop?.().catch(() => {});
    TTS.speak?.({
      text: String(text),
      lang,
      rate,
      pitch,
      volume,
      category: 'ambient'
    }).catch(() => {});
    return true;
  } catch {
    return false;
  }
}

const DEFAULT_REMINDER_IDS = [2001, 2002, 2003];

export const DEFAULT_REMINDER_TIMES = {
  morning: '07:30',
  afternoon: '13:30',
  evening: '19:00'
};

function parseHHMM(val, fallback) {
  const raw = String(val || fallback || '07:30');
  const [hStr, mStr] = raw.split(':');
  const hour = Math.max(0, Math.min(23, Number(hStr)));
  const minute = Math.max(0, Math.min(59, Number(mStr)));
  if (Number.isNaN(hour) || Number.isNaN(minute)) {
    const [fh, fm] = fallback.split(':').map(Number);
    return { hour: fh, minute: fm };
  }
  return { hour, minute };
}

const REMINDER_CHANNEL_ID = 'garryfit_reminders_v2';

async function ensureReminderChannel(LN) {
  try {
    await LN.createChannel?.({
      id: REMINDER_CHANNEL_ID,
      name: 'Workout Reminders',
      description: 'Daily morning, afternoon, and evening GarryFit AI reminders',
      importance: 4, // HIGH — shows in status bar & heads-up notification panel
      visibility: 1, // PUBLIC
      vibration: true,
      lights: true,
      lightColor: '#22c55e'
    });
  } catch { /* ignore on web / older Android */ }
}

/**
 * Schedule 3 daily personalized workout reminders on Android
 * with the GarryFit AI notification-bar logo (`ic_stat_garryfit`).
 * Defaults: 07:30, 13:30, 19:00 (customizable in Profile).
 */
export async function scheduleDefaultDailyReminders(userName = 'Athlete', customTimes = null) {
  const LN = getPlugin('LocalNotifications');
  if (!LN) return { native: false, ok: false };

  const name = String(userName || 'Athlete').trim() || 'Athlete';
  const t = { ...DEFAULT_REMINDER_TIMES, ...(customTimes || {}) };
  const m = parseHHMM(t.morning, DEFAULT_REMINDER_TIMES.morning);
  const a = parseHHMM(t.afternoon, DEFAULT_REMINDER_TIMES.afternoon);
  const e = parseHHMM(t.evening, DEFAULT_REMINDER_TIMES.evening);

  try {
    const perm = await LN.requestPermissions?.();
    if (perm?.display && perm.display !== 'granted') {
      return { native: true, ok: false, reason: 'denied' };
    }

    await ensureReminderChannel(LN);

    await LN.cancel?.({
      notifications: DEFAULT_REMINDER_IDS.map((id) => ({ id }))
    }).catch(() => {});

    await LN.schedule({
      notifications: [
        {
          id: 2001,
          channelId: REMINDER_CHANNEL_ID,
          title: 'GarryFit AI · Morning Boost 💪',
          body: `Good morning, ${name}! Ready to start today's workout?`,
          schedule: { on: { hour: m.hour, minute: m.minute }, repeats: true, allowWhileIdle: true },
          smallIcon: 'ic_stat_garryfit',
          iconColor: '#22c55e'
        },
        {
          id: 2002,
          channelId: REMINDER_CHANNEL_ID,
          title: 'GarryFit AI · Daily Check-In 🔥',
          body: `${name}, have you completed your daily goal yet?`,
          schedule: { on: { hour: a.hour, minute: a.minute }, repeats: true, allowWhileIdle: true },
          smallIcon: 'ic_stat_garryfit',
          iconColor: '#22c55e'
        },
        {
          id: 2003,
          channelId: REMINDER_CHANNEL_ID,
          title: 'GarryFit AI · Streak Saver ⚡',
          body: `${name}, don't break your streak! Even 5 minutes counts today.`,
          schedule: { on: { hour: e.hour, minute: e.minute }, repeats: true, allowWhileIdle: true },
          smallIcon: 'ic_stat_garryfit',
          iconColor: '#22c55e'
        }
      ]
    });
    return { native: true, ok: true };
  } catch (err) {
    console.warn('Default daily reminders failed:', err);
    return { native: true, ok: false, reason: String(err?.message || 'error') };
  }
}

/**
 * Send an immediate test notification (arrives in ~3 seconds) so users can verify
 * Android notification permissions, channel, and status-bar icon immediately.
 */
export async function sendTestNotification(userName = 'Athlete') {
  const LN = getPlugin('LocalNotifications');
  const name = String(userName || 'Athlete').trim() || 'Athlete';
  if (!LN) return { native: false, ok: false };

  try {
    const perm = await LN.requestPermissions?.();
    if (perm?.display && perm.display !== 'granted') {
      return { native: true, ok: false, reason: 'denied' };
    }
    await ensureReminderChannel(LN);
    await LN.schedule({
      notifications: [
        {
          id: 2099,
          channelId: REMINDER_CHANNEL_ID,
          title: 'GarryFit AI · Reminder Test 🔔',
          body: `${name}, have you completed your daily goal yet?`,
          schedule: { at: new Date(Date.now() + 3000), allowWhileIdle: true },
          smallIcon: 'ic_stat_garryfit',
          iconColor: '#22c55e'
        }
      ]
    });
    return { native: true, ok: true };
  } catch (err) {
    console.warn('Test notification failed:', err);
    return { native: true, ok: false, reason: String(err?.message || 'error') };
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
