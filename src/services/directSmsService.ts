import { requireOptionalNativeModule } from 'expo';
import { PermissionsAndroid, Platform } from 'react-native';

/**
 * Device-side SMS: sends the SOS text from the USER's own SIM (their airtime,
 * works with no internet), so a nationwide user base doesn't drain the RESQ
 * server's SMS credit. Backed by the local native module in
 * modules/resq-direct-sms (Android `SmsManager`). Android-only — on iOS and in
 * Expo Go the native module is absent and this reports unsupported, so the
 * caller falls back to the server relay.
 */

export interface DirectSmsResult {
  /** 'ok' = all handed to the SIM, 'partial' = some, 'failed'/'permission-denied'/'no-telephony'/'error:*'. */
  status: string;
  sent: string[];
  failed: string[];
}

interface DirectSmsNativeModule {
  isAvailable(): Promise<boolean>;
  hasPermission(): Promise<boolean>;
  sendDirect(addresses: string[], message: string): Promise<DirectSmsResult>;
}

const native =
  Platform.OS === 'android'
    ? requireOptionalNativeModule<DirectSmsNativeModule>('ResqDirectSms')
    : null;

/** True only where silent device SMS is actually possible (Android + module linked). */
export const isDirectSmsSupported = native != null;

/**
 * Ensures the SEND_SMS runtime permission. SEND_SMS is a "dangerous" permission,
 * so it must be granted by the user at runtime, not just declared in the
 * manifest. Returns false if denied — the caller then uses the server relay.
 */
export async function ensureSendSmsPermission(): Promise<boolean> {
  if (Platform.OS !== 'android' || !native) return false;
  try {
    const already = await native.hasPermission();
    if (already) return true;
    const result = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.SEND_SMS, {
      title: 'Send emergency SMS',
      message:
        'RESQ sends your SOS alert from your own phone so it reaches your contacts even without internet, and without using RESQ’s own SMS credit.',
      buttonPositive: 'Allow',
      buttonNegative: 'Not now',
    });
    return result === PermissionsAndroid.RESULTS.GRANTED;
  } catch {
    return false;
  }
}

export async function hasSendSmsPermission(): Promise<boolean> {
  if (!native) return false;
  try {
    return await native.hasPermission();
  } catch {
    return false;
  }
}

export async function sendDirectSms(addresses: string[], message: string): Promise<DirectSmsResult> {
  if (!native) return { status: 'unsupported', sent: [], failed: addresses };
  try {
    return await native.sendDirect(addresses, message);
  } catch (error) {
    console.warn('[direct-sms] native send failed', error);
    return { status: 'error', sent: [], failed: addresses };
  }
}
