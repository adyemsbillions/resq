/**
 * Phone-number-only login against the RESQ backend (backend/php in this
 * repo, deployed at sos.truszedproperties.com): request a code by SMS,
 * verify it, get back a long-lived session token. No password, ever.
 */

const API_BASE = 'https://sos.truszedproperties.com/api';

export const RESQ_RELAY_URL = `${API_BASE}/relay.php`;

export interface OtpRequestResult {
  ok: boolean;
  error?: string;
}

export interface OtpVerifyResult {
  ok: boolean;
  token?: string;
  phone?: string;
  error?: string;
}

async function postJson(path: string, body: unknown): Promise<Record<string, unknown>> {
  const response = await fetch(`${API_BASE}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  return data;
}

export async function requestOtp(phone: string): Promise<OtpRequestResult> {
  try {
    const data = await postJson('/auth/request-otp.php', { phone });
    if (!data.ok) {
      return { ok: false, error: (data.error as string) ?? 'Could not send the code. Please try again.' };
    }
    return { ok: true };
  } catch (error) {
    console.warn('[auth] request-otp failed', error);
    return { ok: false, error: 'Could not reach the server. Check your connection and try again.' };
  }
}

export async function verifyOtp(phone: string, code: string): Promise<OtpVerifyResult> {
  try {
    const data = await postJson('/auth/verify-otp.php', { phone, code });
    if (!data.ok || typeof data.token !== 'string') {
      return { ok: false, error: (data.error as string) ?? 'Incorrect code.' };
    }
    return { ok: true, token: data.token, phone: (data.phone as string) ?? phone };
  } catch (error) {
    console.warn('[auth] verify-otp failed', error);
    return { ok: false, error: 'Could not reach the server. Check your connection and try again.' };
  }
}
