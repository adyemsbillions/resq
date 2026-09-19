# RESQ alert relay

**The backend actually deployed and used by the app is [`php/`](./php) — PHP + MySQL, running at
`sos.truszedproperties.com` on cPanel.** It also handles phone-number login. Start there.

Everything below this line (`send-alert.example.js`) is the earlier Node.js sketch this was built
from, kept only as a reference for the original "why a backend at all" reasoning — it's not what
Settings → "Silent delivery webhook" points to anymore.

---

This is a reference server, not something to run in production as-is. It exists to make one thing
possible: an SOS that sends without the person touching their phone.

## Why a backend is required for a truly silent alert

Both iOS and Android block third-party apps from sending SMS with no user interaction. That's a
deliberate anti-spam/anti-abuse restriction, not a bug — there's no permission or entitlement that
lifts it for a normal app. The only silent path is a network request (which *is* allowed to happen
with no UI), so RESQ posts the alert to a server, and the server sends the SMS via a real SMS API
using its own credentials.

## Setup

1. `npm install express`
2. Get an API key from an SMS provider — [Termii](https://termii.com) works well for Nigerian
   numbers; Twilio or Africa's Talking work anywhere.
3. `TERMII_API_KEY=... TERMII_SENDER_ID=RESQ node send-alert.example.js`
4. Deploy it somewhere with HTTPS (Render, Railway, Fly.io, a VPS behind a reverse proxy with TLS).
5. Put that HTTPS URL into RESQ → Settings → "Silent delivery webhook".

## Without this backend

RESQ still works — it opens the phone's message app pre-filled to every contact, and the person
taps send once. Not silent, but zero extra infrastructure. Wire this backend up whenever you're
ready for the real thing.

## Extending it

- `/resq-alert` — SOS + silent-recording alerts (already used by the app).
- `/resq-alert/police-report` — formal reports filed from the History tab. Currently just logs the
  payload; point it at whatever channel your local police/authority actually monitors.
