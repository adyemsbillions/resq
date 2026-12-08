import { PermissionsAndroid, Platform } from 'react-native';

import { ensureSendSmsPermission } from '@/services/directSmsService';
import { isFindMyPhoneSupported, setFinderConfig } from '@/services/listenerService';

/**
 * Find-my-phone over SMS. The phone listens for the owner's secret
 * "RESQ FIND <code>" text and replies with its location — even with mobile
 * data off, because SMS rides the cellular network. The receiving side is
 * native (modules/resq-listener-service: ResqSmsCommandReceiver); this service
 * is just the JS side that pushes the config and asks for the two permissions
 * it needs.
 *
 *  - RECEIVE_SMS: hear the command text.
 *  - SEND_SMS:    text the location back.
 *
 * Both are Play-restricted "dangerous" permissions, so they're requested at
 * runtime and only make sense on RESQ's direct-APK build.
 */

export { isFindMyPhoneSupported, setFinderConfig };

/** Requests RECEIVE_SMS (hearing the command). Returns whether it's granted. */
export async function ensureReceiveSmsPermission(): Promise<boolean> {
  if (Platform.OS !== 'android') return false;
  try {
    const already = await PermissionsAndroid.check(PermissionsAndroid.PERMISSIONS.RECEIVE_SMS);
    if (already) return true;
    const result = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.RECEIVE_SMS, {
      title: 'Receive find-my-phone texts',
      message:
        'RESQ listens for your secret “RESQ FIND” text so you can locate this phone by SMS if it is ever lost or stolen — even with mobile data off.',
      buttonPositive: 'Allow',
      buttonNegative: 'Not now',
    });
    return result === PermissionsAndroid.RESULTS.GRANTED;
  } catch {
    return false;
  }
}

/**
 * Requests both permissions find-my-phone needs. Called from Settings when the
 * owner turns it on; the config itself is pushed by the provider effect.
 */
export async function requestFinderPermissions(): Promise<{ receive: boolean; send: boolean }> {
  const receive = await ensureReceiveSmsPermission();
  const send = await ensureSendSmsPermission();
  return { receive, send };
}

/** Requests READ_PHONE_STATE (needed to notice a SIM swap and read the new SIM). */
export async function ensureReadPhoneStatePermission(): Promise<boolean> {
  if (Platform.OS !== 'android') return false;
  try {
    const already = await PermissionsAndroid.check(PermissionsAndroid.PERMISSIONS.READ_PHONE_STATE);
    if (already) return true;
    const result = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.READ_PHONE_STATE, {
      title: 'Detect a SIM change',
      message:
        'RESQ watches for the SIM being swapped — a common move after a phone is stolen — so it can text your contacts the new number and the phone’s location.',
      buttonPositive: 'Allow',
      buttonNegative: 'Not now',
    });
    return result === PermissionsAndroid.RESULTS.GRANTED;
  } catch {
    return false;
  }
}

/**
 * Requests what the SIM-change alert needs: READ_PHONE_STATE (to see the swap)
 * and SEND_SMS (to text the contacts). Returns whether both are granted.
 */
export async function requestSimAlertPermissions(): Promise<boolean> {
  const phone = await ensureReadPhoneStatePermission();
  const send = await ensureSendSmsPermission();
  return phone && send;
}
