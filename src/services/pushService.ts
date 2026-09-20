import Constants from 'expo-constants';
import { Platform } from 'react-native';

import { API_BASE, authHeaders } from '@/services/authService';

/**
 * Registers this phone for admin push notifications.
 *
 * Deliberately best-effort in every direction: push is a nice-to-have on top
 * of RESQ's actual job, so a missing permission, an Expo Go launch, or a dead
 * network must never surface an error or block sign-in. Everything here
 * either succeeds quietly or logs and returns false.
 */

type NotificationsModule = typeof import('expo-notifications');

const isExpoGo = Constants.appOwnership === 'expo';

let cached: NotificationsModule | null | undefined;

function getNotifications(): NotificationsModule | null {
  if (cached !== undefined) return cached;
  if (isExpoGo) {
    // Same reasoning as notificationService.ts: touching expo-notifications
    // inside Expo Go reports unavailability through a channel try/catch can't
    // intercept, so the only safe move is not to touch it at all.
    cached = null;
    return cached;
  }
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    cached = require('expo-notifications') as NotificationsModule;
  } catch (error) {
    console.warn('[push] expo-notifications unavailable in this runtime', error);
    cached = null;
  }
  return cached;
}

/**
 * EAS injects the project id into the manifest at build time; getExpoPushTokenAsync
 * needs it explicitly in bare/standalone builds or it can't resolve which project
 * the token belongs to.
 */
function projectId(): string | undefined {
  const fromConfig = Constants.expoConfig?.extra?.eas?.projectId;
  if (typeof fromConfig === 'string') return fromConfig;

  const fromEas = Constants.easConfig?.projectId;
  return typeof fromEas === 'string' ? fromEas : undefined;
}

export async function getExpoPushToken(): Promise<string | null> {
  const Notifications = getNotifications();
  if (!Notifications) return null;

  try {
    const existing = await Notifications.getPermissionsAsync();
    let granted = existing.granted;
    if (!granted) {
      const requested = await Notifications.requestPermissionsAsync();
      granted = requested.granted;
    }
    if (!granted) return null;

    const id = projectId();
    const result = await Notifications.getExpoPushTokenAsync(id ? { projectId: id } : undefined);
    return result?.data ?? null;
  } catch (error) {
    console.warn('[push] could not get an Expo push token', error);
    return null;
  }
}

/**
 * Sends the token to the RESQ backend. Requires the app's auth token, since
 * the endpoint attaches the device to whoever is signed in.
 */
export async function registerPushToken(authToken: string): Promise<boolean> {
  if (!authToken) return false;

  const token = await getExpoPushToken();
  if (!token) return false;

  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 10000);
    const response = await fetch(`${API_BASE}/push/register.php`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...authHeaders(authToken),
      },
      body: JSON.stringify({ token, platform: Platform.OS }),
      signal: controller.signal,
    });
    clearTimeout(timeout);
    return response.ok;
  } catch (error) {
    console.warn('[push] could not register the push token with the backend', error);
    return false;
  }
}
