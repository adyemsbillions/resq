import * as SMS from 'expo-sms';

import { EmergencyContact, AlertChannel, IncidentLocation } from '@/types';
import { locationMapsUrl } from '@/services/locationService';

export interface AlertOutcome {
  channel: AlertChannel;
  status: 'sent' | 'partial' | 'failed';
  error?: string;
}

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

/**
 * Sends the alert through a backend webhook, silently, with no UI shown to
 * the user. This is the ONLY way to make an SOS truly silent on both iOS and
 * Android: neither OS lets a third-party app send SMS without the user
 * tapping "send" in a composer, so a real deployment needs a backend that
 * receives this POST and relays it via an SMS/API provider (Twilio, Termii,
 * etc — see /backend in this repo for a starting point).
 */
async function sendViaWebhook(
  webhookUrl: string,
  payload: Record<string, unknown>,
): Promise<boolean> {
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 10000);
    const response = await fetch(webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    clearTimeout(timeout);
    return response.ok;
  } catch (error) {
    console.warn('[alert] webhook send failed', error);
    return false;
  }
}

/**
 * Fallback path when no webhook is configured or it failed: opens the native
 * SMS composer prefilled to every recipient. NOT silent — the person needs
 * to tap send once — but it works with zero backend and no extra native
 * code, so the app is still useful the moment it's installed.
 */
async function sendViaComposer(recipients: EmergencyContact[], message: string): Promise<boolean> {
  const available = await SMS.isAvailableAsync();
  if (!available) return false;
  const numbers = recipients.map((c) => c.phone).filter(Boolean);
  if (numbers.length === 0) return false;
  const { result } = await SMS.sendSMSAsync(numbers, message);
  return result === 'sent' || result === 'unknown';
}

export async function sendSilentAlert(params: {
  webhookUrl: string;
  recipients: EmergencyContact[];
  message: string;
  location: IncidentLocation | null;
  incidentId: string;
}): Promise<AlertOutcome> {
  const { webhookUrl, recipients, message, location, incidentId } = params;

  if (webhookUrl) {
    const ok = await sendViaWebhook(webhookUrl, {
      incidentId,
      message,
      location,
      contacts: recipients.map((c) => ({ name: c.name, phone: c.phone, email: c.email })),
      sentAt: Date.now(),
    });
    if (ok) return { channel: 'webhook', status: 'sent' };
  }

  const composerOk = await sendViaComposer(recipients, message);
  if (composerOk) {
    return {
      channel: 'sms-composer',
      status: 'partial',
      error: webhookUrl
        ? 'Webhook delivery failed; opened the SMS composer as a fallback (requires a tap to send).'
        : 'No webhook configured; opened the SMS composer (requires a tap to send).',
    };
  }

  return {
    channel: 'local-only',
    status: 'failed',
    error: 'Could not reach the webhook and SMS is unavailable on this device. The incident was logged locally only.',
  };
}
