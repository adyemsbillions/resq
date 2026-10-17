import { API_BASE, authHeaders } from '@/services/authService';
import type { EmergencyContact, IncidentLocation } from '@/types';

/**
 * Server side of an active SOS (backend/php/api/sos/session.php).
 *
 * While an SOS is active the phone checks in here every couple of minutes. If
 * the check-ins stop — phone switched off, battery out, signal or data cut —
 * the server's sweep texts the emergency contacts with the last known
 * location. Every call is best-effort: a failed check-in is itself the signal
 * the server is watching for, so nothing here throws or blocks the SOS.
 *
 * All backend calls for the SOS session live in this one file, so moving to a
 * different backend later only means rewriting it.
 */

const SESSION_URL = `${API_BASE}/sos/session.php`;
const TIMEOUT_MS = 10000;

function locationBody(location: IncidentLocation | null) {
  return location ? { latitude: location.latitude, longitude: location.longitude } : null;
}

async function post(authToken: string | undefined, body: Record<string, unknown>): Promise<void> {
  if (!authToken) return;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    await fetch(SESSION_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...authHeaders(authToken) },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
  } catch (error) {
    console.warn(`[sos-session] ${String(body.action)} failed`, error);
  } finally {
    clearTimeout(timeout);
  }
}

export function startSosSession(
  authToken: string | undefined,
  incidentId: string,
  recipients: EmergencyContact[],
  location: IncidentLocation | null,
): Promise<void> {
  return post(authToken, {
    action: 'start',
    incidentId,
    contacts: recipients.map((c) => ({ phone: c.phone })),
    location: locationBody(location),
  });
}

export function checkInSosSession(
  authToken: string | undefined,
  incidentId: string,
  location: IncidentLocation | null,
  locationServicesOn: boolean | null,
): Promise<void> {
  return post(authToken, {
    action: 'update',
    incidentId,
    location: locationBody(location),
    locationServicesOn,
  });
}

export function resolveSosSession(authToken: string | undefined, incidentId: string): Promise<void> {
  return post(authToken, { action: 'resolve', incidentId });
}
