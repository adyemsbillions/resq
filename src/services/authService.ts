/**
 * Phone-number-only login against the RESQ backend (backend/php in this
 * repo, deployed at sos.truszedproperties.com): request a code by SMS,
 * verify it, get back a long-lived session token. No password, ever.
 */

export const API_BASE = 'https://sos.truszedproperties.com/api';

export const RESQ_RELAY_URL = `${API_BASE}/relay.php`;

/**
 * Auth headers for every authenticated call to the RESQ backend.
 *
 * Sends the token twice, on purpose. The backend is on cPanel, which runs PHP
 * as CGI/FastCGI and strips the standard `Authorization` header before PHP
 * ever sees it — verified directly against the live server, where
 * `Authorization` returned 401 and `X-Authorization` returned 200 with the
 * identical token. Relying on `Authorization` alone means every signed-in
 * request silently fails, including the SOS relay. The backend accepts
 * either, so sending both works here and on a normally-configured host.
 */
export function authHeaders(authToken?: string): Record<string, string> {
  if (!authToken) return {};
  return {
    Authorization: `Bearer ${authToken}`,
    'X-Authorization': `Bearer ${authToken}`,
  };
}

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
