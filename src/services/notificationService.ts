import { Platform } from 'react-native';

/**
 * expo-notifications throws as soon as it's imported inside Expo Go on
 * newer SDKs ("removed from Expo Go... use a development build"). RESQ
 * needs a dev client anyway for speech recognition/audio/etc, but a stray
 * launch under Expo Go shouldn't take the whole app down over a feature
 * that's genuinely optional (the manual SOS button still works without
 * it) — so this is loaded lazily and every export below no-ops safely if
 * it isn't there.
 */
type NotificationsModule = typeof import('expo-notifications');

let notificationsModule: NotificationsModule | null | undefined;

function getNotifications(): NotificationsModule | null {
  if (notificationsModule !== undefined) return notificationsModule;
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
    console.warn(
      '[notifications] expo-notifications is unavailable in this runtime (likely Expo Go) — ' +
        'the "RESQ is listening" notification and its action buttons are disabled. Build a dev ' +
        'client (npx expo run:android) to enable them.',
      error,
    );
    notificationsModule = null;
  }
  return notificationsModule;
}

export const RESQ_CATEGORY = 'resq-listening';
export const ACTION_SOS = 'resq-sos-now';
export const ACTION_RECORD = 'resq-record-now';

let listeningNotificationId: string | null = null;

export async function ensureNotificationPermission(): Promise<boolean> {
  const Notifications = getNotifications();
  if (!Notifications) return false;
  const current = await Notifications.getPermissionsAsync();
  if (current.granted) return true;
  const requested = await Notifications.requestPermissionsAsync();
  return requested.granted;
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
  await registerResqCategory();
  await dismissListeningNotification();
  listeningNotificationId = await Notifications.scheduleNotificationAsync({
    content: {
      title: 'RESQ is listening',
      body: 'Say your SOS phrase, or tap below to trigger it manually.',
      categoryIdentifier: RESQ_CATEGORY,
      sticky: Platform.OS === 'android',
      autoDismiss: false,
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
