import * as SMS from 'expo-sms';

import { EmergencyContact, AlertChannel, IncidentLocation } from '@/types';
import { authHeaders } from '@/services/authService';
import { locationMapsUrl } from '@/services/locationService';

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
  lines.push(
    location
      ? `Last known location: ${locationMapsUrl(location)}`
      : 'Location was not available at the time of the alert.',
  );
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

  if (!webhookUrl) {
    return {
      channel: 'local-only',
      status: 'failed',
      error: 'No delivery server configured. Sign in again, or set the webhook URL in Settings.',
    };
  }

  const result = await sendViaRelay(
    webhookUrl,
    {
      type: 'sos-alert',
      incidentId,
      message,
      location,
      contacts: recipients.map((c) => ({ name: c.name, phone: c.phone, email: c.email })),
      sentAt: Date.now(),
    },
    authToken,
  );

  if (result.ok) return { channel: 'webhook', status: 'sent' };

  // Deliberately NOT falling back to the SMS composer here. A failed SOS is
  // logged and surfaced in History, where the person can choose to send it
  // themselves; silently swapping in a screen that needs a tap would be worse
  // than useless in the situation this app exists for.
  return { channel: 'local-only', status: 'failed', error: result.error };
}
