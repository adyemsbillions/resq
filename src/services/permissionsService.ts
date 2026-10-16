import { getRecordingPermissionsAsync, requestRecordingPermissionsAsync } from 'expo-audio';
import * as Location from 'expo-location';
import { Linking } from 'react-native';

import { ensureNotificationPermission, getNotificationStatus } from '@/services/notificationService';
import { ensureSendSmsPermission, hasSendSmsPermission, isDirectSmsSupported } from '@/services/directSmsService';
import { getBatteryOptimizationState, openBatteryOptimizationSettings } from '@/services/listenerService';

/**
 * One place that knows how to read and request every permission RESQ depends
 * on, so the Safety setup screen can show honest per-item status and a single
 * "enable" action. 'unsupported' means the capability doesn't exist on this
 * build/device (e.g. silent SMS on iOS, notifications under Expo Go) — the UI
 * shows that plainly rather than offering a button that can't work.
 */

export type PermState = 'granted' | 'denied' | 'undetermined' | 'unsupported';
export type PermKey = 'location' | 'notifications' | 'microphone' | 'sms' | 'battery';

export type PermStates = Record<PermKey, PermState>;

export async function getPermissionStates(): Promise<PermStates> {
  const [location, notifications, microphone, sms, battery] = await Promise.all([
    readLocation(),
    getNotificationStatus(),
    readMicrophone(),
    readSms(),
    getBatteryOptimizationState(),
  ]);
  return { location, notifications, microphone, sms, battery };
}

async function readLocation(): Promise<PermState> {
  try {
    const p = await Location.getForegroundPermissionsAsync();
    if (p.granted) return 'granted';
    return p.canAskAgain ? 'undetermined' : 'denied';
  } catch {
    return 'unsupported';
  }
}

async function readMicrophone(): Promise<PermState> {
  try {
    const p = await getRecordingPermissionsAsync();
    if (p.granted) return 'granted';
    return p.canAskAgain ? 'undetermined' : 'denied';
  } catch {
    return 'unsupported';
  }
}

async function readSms(): Promise<PermState> {
  if (!isDirectSmsSupported) return 'unsupported';
  return (await hasSendSmsPermission()) ? 'granted' : 'undetermined';
}

/**
 * Requests one permission. Returns the resulting state so the caller can
 * refresh. When the OS won't prompt again (state was 'denied'), the caller
 * should send the user to system settings via openAppSettings() instead.
 */
export async function requestPermission(key: PermKey): Promise<PermState> {
  switch (key) {
    case 'location': {
      await Location.requestForegroundPermissionsAsync();
      return readLocation();
    }
    case 'microphone': {
      await requestRecordingPermissionsAsync();
      return readMicrophone();
    }
    case 'notifications': {
      await ensureNotificationPermission();
      return getNotificationStatus();
    }
    case 'battery': {
      // No in-app prompt for this one: open the system list. The permission
      // centre re-reads the state when the person comes back.
      await openBatteryOptimizationSettings();
      return getBatteryOptimizationState();
    }
    case 'sms': {
      await ensureSendSmsPermission();
      return readSms();
    }
  }
}

export function openAppSettings(): void {
  Linking.openSettings().catch(() => {});
}
