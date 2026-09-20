import * as MailComposer from 'expo-mail-composer';

import { EmergencyContact, Incident } from '@/types';
import { authHeaders } from '@/services/authService';
import { locationMapsUrl } from '@/services/locationService';

export function buildReportBody(incident: Incident, note: string): string {
  const lines = [
    `RESQ incident report`,
    `Incident ID: ${incident.id}`,
    `Type: ${incident.kind.toUpperCase()}`,
    `Time: ${new Date(incident.createdAt).toLocaleString()}`,
    incident.location
      ? `Location: ${locationMapsUrl(incident.location)}`
      : 'Location: not available',
    '',
    note || incident.note || '(no additional details provided)',
  ];
  if (incident.recordingUri) {
    lines.push('', 'A voice recording was captured alongside this incident and is attached where supported.');
  }
  return lines.join('\n');
}

interface ReportParams {
  incident: Incident;
  note: string;
  webhookUrl: string;
  policeEmail: string;
  policeContacts: EmergencyContact[];
  authToken?: string;
}

export interface ReportOutcome {
  channel: 'webhook' | 'email' | 'none';
  status: 'sent' | 'failed';
  error?: string;
}

export async function sendPoliceReport(params: ReportParams): Promise<ReportOutcome> {
  const { incident, note, webhookUrl, policeEmail, policeContacts, authToken } = params;
  const body = buildReportBody(incident, note);

  if (webhookUrl) {
    try {
      const response = await fetch(webhookUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...authHeaders(authToken),
        },
        body: JSON.stringify({ type: 'police-report', incident, note, sentAt: Date.now() }),
      });
      if (response.ok) return { channel: 'webhook', status: 'sent' };
    } catch (error) {
      console.warn('[report] webhook failed, falling back to email', error);
    }
  }

  const recipients = [policeEmail, ...policeContacts.map((c) => c.email)].filter(
    (email): email is string => !!email,
  );

  if (recipients.length === 0) {
    return {
      channel: 'none',
      status: 'failed',
      error: 'No webhook and no police contact email is configured. Add one in Settings.',
    };
  }

  const available = await MailComposer.isAvailableAsync();
  if (!available) {
    return { channel: 'none', status: 'failed', error: 'No mail app is configured on this device.' };
  }

  const result = await MailComposer.composeAsync({
    recipients,
    subject: `RESQ incident report — ${new Date(incident.createdAt).toLocaleString()}`,
    body,
    attachments: incident.recordingUri ? [incident.recordingUri] : undefined,
  });

  if (result.status === 'sent' || result.status === 'saved') {
    return { channel: 'email', status: 'sent' };
  }
  return { channel: 'email', status: 'failed', error: 'The report draft was not sent.' };
}
