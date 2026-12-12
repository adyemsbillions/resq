import * as SMS from 'expo-sms';

import { EmergencyContact, AlertChannel, IncidentLocation } from '@/types';
import { authHeaders } from '@/services/authService';
import { locationMapsUrl } from '@/services/locationService';
import { ensureSendSmsPermission, isDirectSmsSupported, sendDirectSms } from '@/services/directSmsService';

export interface AlertOutcome {
  channel: AlertChannel;
  status: 'sent' | 'partial' | 'failed';
  error?: string;
}

/** Attempts before giving up on the relay — an SOS is worth retrying. */
const SEND_ATTEMPTS = 3;
const ATTEMPT_TIMEOUT_MS = 10000;
const RETRY_DELAY_MS = 1200;

export function buildAlertMessage(location: IncidentLocation | null, note?: string): string {
  const lines = ['RESQ SOS — this is an automated emergency alert.'];
  if (note) lines.push(note);
  if (location) {
    // captureLocation() may fall back to an earlier fix — say how old it is.
    const ageMin = Math.round((Date.now() - location.capturedAt) / 60000);
    const when =
      ageMin < 2
        ? 'now'
        : `${new Date(location.capturedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}, ${ageMin} min ago`;
    lines.push(`Location (${when}): ${locationMapsUrl(location)}`);
  } else {
    lines.push('Location was not available yet — an update will follow as soon as it is.');
  }
  lines.push('If you cannot reach this person, please call them or notify the authorities.');
  return lines.join('\n');
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

interface RelayResult {
  ok: boolean;
  error?: string;
}

/**
 * Sends the alert through the RESQ backend, silently, with no UI shown to
 * the user. This is the ONLY automatic delivery path, on purpose: the entire
 * point of RESQ is that a person in trouble says a phrase and help is
 * notified without them touching the phone again. Neither iOS nor Android
 * lets an app send SMS directly without a composer tap, so the backend
 * (backend/php in this repo) holds the SMS credentials and does the sending.
 */
async function sendViaRelay(
  webhookUrl: string,
  payload: Record<string, unknown>,
  authToken?: string,
): Promise<RelayResult> {
  let lastError = 'The alert could not be delivered.';

  for (let attempt = 1; attempt <= SEND_ATTEMPTS; attempt += 1) {
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), ATTEMPT_TIMEOUT_MS);
      const response = await fetch(webhookUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...authHeaders(authToken),
        },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });
      clearTimeout(timeout);

      if (response.ok) return { ok: true };

      // 401 means the saved session is no longer valid — retrying can't fix
      // that, so fail fast with something the person can actually act on.
      if (response.status === 401) {
        return { ok: false, error: 'Your RESQ session expired. Open Settings and sign in again.' };
      }

      let detail = `Server responded ${response.status}.`;
      try {
        const body = await response.json();
        if (body && typeof body.error === 'string') detail = body.error;
      } catch {
        // response wasn't JSON — keep the status-code message
      }
      lastError = detail;
    } catch (error) {
      console.warn(`[alert] relay attempt ${attempt} failed`, error);
      lastError = 'Could not reach the RESQ server — check the phone’s internet connection.';
    }

    if (attempt < SEND_ATTEMPTS) await sleep(RETRY_DELAY_MS * attempt);
  }

  return { ok: false, error: lastError };
}

/**
 * Opens the native SMS composer prefilled to every recipient.
 *
 * This is NOT part of the automatic path and never runs on its own. Alerts
 * are sent by the RESQ server through eBulkSMS without the person touching
 * anything. This exists only as a deliberate, user-initiated last resort for
 * an alert that already failed to deliver — reachable from History, nowhere
 * else. It used to fire automatically whenever the relay failed, which meant
 * a "silent" SOS would pop a compose screen and wait for a tap that someone
 * in danger may never be able to give.
 */
export async function sendViaComposer(
  recipients: EmergencyContact[],
  message: string,
): Promise<AlertOutcome> {
  const available = await SMS.isAvailableAsync();
  if (!available) {
    return { channel: 'local-only', status: 'failed', error: 'SMS is not available on this device.' };
  }
  const numbers = recipients.map((c) => c.phone).filter(Boolean);
  if (numbers.length === 0) {
    return { channel: 'local-only', status: 'failed', error: 'No contacts with a phone number.' };
  }
  const { result } = await SMS.sendSMSAsync(numbers, message);
  if (result === 'sent' || result === 'unknown') {
    return { channel: 'sms-composer', status: 'sent' };
  }
  return { channel: 'sms-composer', status: 'failed', error: 'The message was not sent.' };
}

export async function sendSilentAlert(params: {
  webhookUrl: string;
  recipients: EmergencyContact[];
  message: string;
  location: IncidentLocation | null;
  incidentId: string;
  authToken?: string;
}): Promise<AlertOutcome> {
  const { webhookUrl, recipients, message, location, incidentId, authToken } = params;

  if (recipients.length === 0) {
    return {
      channel: 'local-only',
      status: 'failed',
      error: 'No emergency contacts yet — add one in the Contacts tab.',
    };
  }

  const phones = recipients.map((c) => c.phone).filter(Boolean);

  // 1) DEVICE-FIRST: send from the user's own SIM. This is free to RESQ (the
  //    user's airtime pays for it, so it scales to a whole country without
  //    draining one server balance), it works with no internet because SMS
  //    rides the cellular network, and it arrives from a number the contact
  //    recognises. Android-only; iOS/Expo Go skip straight to the relay.
  let devicePartial = false;
  // Contacts the phone couldn't reach (e.g. it ran out of airtime partway) —
  // the only ones the server needs to text.
  let serverRecipients = recipients;
  if (isDirectSmsSupported && phones.length > 0) {
    const granted = await ensureSendSmsPermission();
    if (granted) {
      const res = await sendDirectSms(phones, message);
      if (res.status === 'ok') {
        return { channel: 'device-sms', status: 'sent' };
      }
      devicePartial = res.status === 'partial';
      if (devicePartial) {
        const failed = new Set(res.failed);
        serverRecipients = recipients.filter((c) => failed.has(c.phone));
      }
    }
  }

  // 2) SERVER RELAY FALLBACK (spends RESQ's own SMS credit, so it only runs when
  //    the phone couldn't do it: iOS, no SIM, SMS permission declined, or a
  //    device send that failed/partially failed).
  if (webhookUrl) {
    const result = await sendViaRelay(
      webhookUrl,
      {
        type: 'sos-alert',
        incidentId,
        message,
        location,
        contacts: serverRecipients.map((c) => ({ name: c.name, phone: c.phone, email: c.email })),
        sentAt: Date.now(),
      },
      authToken,
    );

    if (result.ok) return { channel: 'webhook', status: 'sent' };

    if (devicePartial) {
      return {
        channel: 'device-sms',
        status: 'partial',
        error: 'Some alerts were sent from your phone; the server backup failed for the rest.',
      };
    }
    return { channel: 'local-only', status: 'failed', error: result.error };
  }

  // 3) No server configured and the phone couldn't send either.
  if (devicePartial) {
    return {
      channel: 'device-sms',
      status: 'partial',
      error: 'Only some alerts could be sent from your phone.',
    };
  }
  return {
    channel: 'local-only',
    status: 'failed',
    error: isDirectSmsSupported
      ? 'Could not send from your phone, and no backup server is set. Allow SMS permission, or add a delivery server in Settings.'
      : 'No delivery server configured. Sign in again, or set the webhook URL in Settings.',
  };
}
