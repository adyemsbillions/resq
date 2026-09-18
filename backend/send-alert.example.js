/**
 * RESQ alert relay — minimal example backend.
 *
 * Why this exists: neither iOS nor Android lets a third-party app send SMS
 * with zero user interaction. The only way to make an SOS truly silent is to
 * have the phone silently POST the alert over the network (which IS allowed)
 * to a server you control, and have that server send the SMS on the app's
 * behalf via a proper SMS API. This file is that server, in its simplest
 * possible form, using Termii (popular for Nigerian numbers). Swap the
 * `sendSms` function for Twilio, Africa's Talking, or any other provider —
 * the rest of the file doesn't change.
 *
 * Deploy this anywhere that can run Node (Render, Railway, Fly.io, a VPS),
 * put its HTTPS URL into RESQ's Settings > "Silent delivery webhook", and
 * put the matching values below into your host's environment variables —
 * never commit real API keys.
 *
 * Run locally:
 *   npm install express
 *   TERMII_API_KEY=xxx TERMII_SENDER_ID=RESQ node send-alert.example.js
 */

const express = require('express');
const app = express();
app.use(express.json());

const TERMII_API_KEY = process.env.TERMII_API_KEY;
const TERMII_SENDER_ID = process.env.TERMII_SENDER_ID || 'RESQ';
const PORT = process.env.PORT || 3000;

async function sendSms(to, message) {
  if (!TERMII_API_KEY) {
    console.warn('[resq-backend] TERMII_API_KEY not set — logging instead of sending:', to, message);
    return { ok: true, simulated: true };
  }
  const response = await fetch('https://api.ng.termii.com/api/sms/send', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      to,
      from: TERMII_SENDER_ID,
      sms: message,
      type: 'plain',
      channel: 'generic',
      api_key: TERMII_API_KEY,
    }),
  });
  return { ok: response.ok };
}

// Body shape sent by RESQ's alertService.ts / reportService.ts:
// { incidentId, message, location, contacts: [{name, phone, email}], sentAt }
app.post('/resq-alert', async (req, res) => {
  const { message, contacts = [] } = req.body ?? {};
  if (!message || contacts.length === 0) {
    return res.status(400).json({ ok: false, error: 'message and contacts are required' });
  }

  const results = await Promise.all(
    contacts
      .filter((c) => c.phone)
      .map((c) => sendSms(c.phone, message).catch((error) => ({ ok: false, error: String(error) }))),
  );

  const allOk = results.every((r) => r.ok);
  return res.status(allOk ? 200 : 502).json({ ok: allOk, results });
});

app.post('/resq-alert/police-report', async (req, res) => {
  // TODO: wire this up to whatever channel your local authority actually
  // monitors — an email inbox, a case-management API, a dedicated SMS line.
  // Logging it is the safe default until that's decided.
  console.log('[resq-backend] police report received:', JSON.stringify(req.body));
  return res.status(200).json({ ok: true });
});

app.listen(PORT, () => console.log(`RESQ alert relay listening on :${PORT}`));
