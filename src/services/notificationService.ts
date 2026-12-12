import Constants from 'expo-constants';
import { Platform } from 'react-native';

/**
 * expo-notifications reports "removed from Expo Go" through its own
 * internal channel the moment it's touched there — not a plain catchable
 * JS throw, so wrapping the require() in try/catch doesn't actually stop
 * it. The only reliable fix is to never call into the module at all when
 * we're running inside Expo Go, which we can tell in advance via
 * Constants.appOwnership (this is 'expo' only for the Expo Go app itself,
 * never for a real dev client or standalone build). RESQ needs a dev
 * client anyway for speech recognition/audio/etc, but a stray Expo Go
 * launch shouldn't take the whole app down over a feature that's
 * genuinely optional (the manual SOS button still works without it) — so
 * every export below no-ops safely when this module isn't touched.
 */
type NotificationsModule = typeof import('expo-notifications');

const isExpoGo = Constants.appOwnership === 'expo';

let notificationsModule: NotificationsModule | null | undefined;

function getNotifications(): NotificationsModule | null {
  if (notificationsModule !== undefined) return notificationsModule;

  if (isExpoGo) {
    console.warn(
      '[notifications] running under Expo Go — expo-notifications is skipped entirely (it reports ' +
        'itself as unavailable through a channel that bypasses try/catch here). The "RESQ is ' +
        'listening" notification and its action buttons are disabled until you build a dev client ' +
        '(npx expo run:android).',
    );
    notificationsModule = null;
    return notificationsModule;
  }

  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    notificationsModule = require('expo-notifications') as NotificationsModule;
    notificationsModule.setNotificationHandler({
      handleNotification: async () => ({
        shouldShowBanner: false,
        shouldShowList: true,
        shouldPlaySound: false,
        shouldSetBadge: false,
      }),
    });
  } catch (error) {
    console.warn('[notifications] expo-notifications is unavailable in this runtime.', error);
    notificationsModule = null;
  }
  return notificationsModule;
}

// Two different "channel" concepts meet here, both worth naming explicitly:
// RESQ_CATEGORY is expo-notifications' cross-platform abstraction for a
// notification's action buttons (iOS calls this a "category"; Android calls
// it an "action"). RESQ_CHANNEL_ID is the Android-only concept of a
// *notification channel* — every Android 8+ notification belongs to one,
// and it's what the user sees and controls in system notification settings
// (importance, sound, whether it can show on the lock screen). Skipping it
// isn't a crash risk — Android auto-creates a default channel — but that
// default is low-importance, so RESQ defines its own at HIGH importance to
// make sure the listening notification and its action buttons reliably
// show up instead of getting silently demoted.
export const RESQ_CATEGORY = 'resq-listening';
export const RESQ_CHANNEL_ID = 'resq-listening-channel';
export const ACTION_SOS = 'resq-sos-now';
export const ACTION_RECORD = 'resq-record-now';

let listeningNotificationId: string | null = null;
let channelReady = false;

async function ensureAndroidChannel(Notifications: NotificationsModule): Promise<void> {
  if (Platform.OS !== 'android' || channelReady) return;
  await Notifications.setNotificationChannelAsync(RESQ_CHANNEL_ID, {
    name: 'RESQ listening & alerts',
    importance: Notifications.AndroidImportance.HIGH,
    lightColor: '#E11D2E',
  });
  channelReady = true;
}

export async function ensureNotificationPermission(): Promise<boolean> {
  const Notifications = getNotifications();
  if (!Notifications) return false;
  const current = await Notifications.getPermissionsAsync();
  if (current.granted) return true;
  const requested = await Notifications.requestPermissionsAsync();
  return requested.granted;
}

/**
 * Reads the current notification permission without prompting — for the
 * permission centre. 'unsupported' when the module isn't available (Expo Go).
 */
export async function getNotificationStatus(): Promise<'granted' | 'denied' | 'undetermined' | 'unsupported'> {
  const Notifications = getNotifications();
  if (!Notifications) return 'unsupported';
  try {
    const current = await Notifications.getPermissionsAsync();
    if (current.granted) return 'granted';
    return current.canAskAgain ? 'undetermined' : 'denied';
  } catch {
    return 'unsupported';
  }
}

export async function registerResqCategory(): Promise<void> {
  const Notifications = getNotifications();
  if (!Notifications) return;
  await Notifications.setNotificationCategoryAsync(RESQ_CATEGORY, [
    { identifier: ACTION_SOS, buttonTitle: 'Send SOS now', options: { isDestructive: true } },
    { identifier: ACTION_RECORD, buttonTitle: 'Start recording' },
  ]);
}

/**
 * Shows a standing "RESQ is listening" notification with action buttons, so
 * there's always a one-tap manual trigger even if voice detection misses the
 * phrase, the phone is in a pocket, or the app is backgrounded. Android
 * requires a real (non-dismissable-by-swipe-away-and-forget) ongoing
 * notification for this pattern; we re-post rather than fight platform APIs
 * for "sticky" behavior, which keeps this reliable across OS versions.
 */
export async function showListeningNotification(): Promise<void> {
  const Notifications = getNotifications();
  if (!Notifications) return;
  const granted = await ensureNotificationPermission();
  if (!granted) return;
  await ensureAndroidChannel(Notifications);
  await registerResqCategory();
  await dismissListeningNotification();
  listeningNotificationId = await Notifications.scheduleNotificationAsync({
    content: {
      title: 'RESQ is listening',
      body: 'Say your SOS phrase, or tap below to trigger it manually.',
      categoryIdentifier: RESQ_CATEGORY,
      ...(Platform.OS === 'android' ? { channelId: RESQ_CHANNEL_ID } : null),
      sticky: Platform.OS === 'android',
      autoDismiss: false,
    },
    trigger: null,
  });
}

/**
 * Fires a one-off local notification to the user's own phone. Used for tamper
 * warnings (e.g. "location was turned off while armed"). No-ops safely when
 * notifications aren't available. This never reaches emergency contacts — it
 * is only ever shown on this device.
 */
export async function presentLocalAlert(title: string, body: string): Promise<void> {
  const Notifications = getNotifications();
  if (!Notifications) return;
  const granted = await ensureNotificationPermission();
  if (!granted) return;
  await ensureAndroidChannel(Notifications);
  await Notifications.scheduleNotificationAsync({
    content: {
      title,
      body,
      ...(Platform.OS === 'android' ? { channelId: RESQ_CHANNEL_ID } : null),
    },
    trigger: null,
  });
}

export async function dismissListeningNotification(): Promise<void> {
  const Notifications = getNotifications();
  if (!Notifications || !listeningNotificationId) return;
  await Notifications.dismissNotificationAsync(listeningNotificationId).catch(() => {});
  listeningNotificationId = null;
}

/**
 * Subscribes to notification action taps (the "Send SOS now" / "Start
 * recording" buttons). Returns a no-op unsubscribe if notifications aren't
 * available, so callers never need to know the difference.
 */
export function addNotificationActionListener(
  onAction: (actionIdentifier: string) => void,
): () => void {
  const Notifications = getNotifications();
  if (!Notifications) return () => {};
  const sub = Notifications.addNotificationResponseReceivedListener((response) => {
    onAction(response.actionIdentifier);
  });
  return () => sub.remove();
}
