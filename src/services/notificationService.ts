import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

export const RESQ_CATEGORY = 'resq-listening';
export const ACTION_SOS = 'resq-sos-now';
export const ACTION_RECORD = 'resq-record-now';

let listeningNotificationId: string | null = null;

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: false,
    shouldShowList: true,
    shouldPlaySound: false,
    shouldSetBadge: false,
  }),
});

export async function ensureNotificationPermission(): Promise<boolean> {
  const current = await Notifications.getPermissionsAsync();
  if (current.granted) return true;
  const requested = await Notifications.requestPermissionsAsync();
  return requested.granted;
}

export async function registerResqCategory(): Promise<void> {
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
  if (listeningNotificationId) {
    await Notifications.dismissNotificationAsync(listeningNotificationId).catch(() => {});
    listeningNotificationId = null;
  }
}
