# RESQ backend (PHP, cPanel-hosted)

This is the real backend behind `sos.truszedproperties.com` — it does two jobs for the RESQ
mobile app:

1. **Phone-number login.** The app never asks for a password: you enter your phone number, we
   text you a 6-digit code via eBulkSMS, and entering it back signs you in (creating your account
   automatically the first time).
2. **Silent SOS delivery.** The "Silent delivery webhook" in the app's Settings points here. When
   an SOS fires, the app POSTs the alert to this backend, and this backend sends the SMS to your
   contacts via eBulkSMS — using your account's own SMS balance, not the phone's.

It's plain PHP + MySQL on purpose, since that's what cPanel/phpMyAdmin gives you — no Composer,
no framework, no build step. Every file here just runs as-is when uploaded.

## First-time setup

1. In cPanel → MySQL® Databases, confirm the database `truszed1_sos` and user `truszed1_adyems`
   already exist and that user has ALL PRIVILEGES on that database (you gave me both names, so
   this should already be true).
2. Copy `config.example.php` to `config.php` (this repo's copy of `config.php` already has your
   eBulkSMS API key filled in — just fill in the two `CHANGE_ME` values):
   - `DB_PASS` — the MySQL password for `truszed1_adyems`.
   - `EBULKSMS_USERNAME` — your eBulkSMS **login username** (not the "Adyems" display name shown
     in your dashboard).
3. Upload everything in this folder to the document root for `sos.truszedproperties.com` (cPanel
   → File Manager, or FTP). Keep the folder structure as-is.
4. Visit `https://sos.truszedproperties.com/api/ping.php` once in your browser. This is what
   creates every table — you should see `{"ok":true,"migrations_applied":1,...}`. If you see a
   database error instead, double check step 2.
5. In the RESQ app, sign in with your phone number once (Home screen will prompt for this
   automatically the next time you open the app). That sets Settings → "Silent delivery webhook"
   for you — you don't need to type the URL in by hand.

## Every time I hand you an updated zip

Just re-upload the changed files, overwriting the old ones (or extract the whole zip over the old
folder — `config.php` in the zip will overwrite your real one, so if I've changed it, re-apply
your `DB_PASS`/`EBULKSMS_USERNAME` afterward; I'll call this out whenever it happens). Then visit
`https://sos.truszedproperties.com/api/ping.php` once. If the update added a new file under
`migrations/`, that visit is what applies it — no phpMyAdmin needed.

## What's in here

| File | Purpose |
|---|---|
| `config.php` | Your real credentials. Git-ignored — never gets pushed to GitHub. |
| `config.example.php` | The committed template `config.php` is copied from. |
| `db.php` | Connects to MySQL and runs any pending `migrations/*.sql` file automatically. |
| `helpers.php` | JSON responses, phone-number normalization, OTP/token hashing, bearer-token auth. |
| `ebulksms.php` | Sends an SMS via eBulkSMS's JSON API (adapted from their PHP sample code). |
| `migrations/001_init.sql` | Creates `users`, `otp_codes`, `auth_tokens`, `sos_alerts`, `police_reports`, `sms_log`. |
| `api/auth/request-otp.php` | `POST { phone }` → sends the SMS code. |
| `api/auth/verify-otp.php` | `POST { phone, code }` → creates/logs in the user, returns a session token. |
| `api/relay.php` | `POST` (Bearer token required) → sends the SOS SMS, or logs a police report. |
| `api/ping.php` | Health check; also what triggers new migrations after an update. |

## Checking what happened, in phpMyAdmin

Every SMS attempt (OTP or SOS) is logged in `sms_log`, every SOS in `sos_alerts`, every police
report in `police_reports` — all visible directly in phpMyAdmin if something doesn't seem to have
gone out, without needing app logs.

## If SMS sending fails with a timeout

eBulkSMS's own docs note their API runs on port 8443 and some shared hosts block outgoing
connections on non-standard ports. If `sms_log.provider_response` shows a cURL/connection error
rather than an eBulkSMS error message, ask your host to open outgoing connections to
`api.ebulksms.com` on port 8443.

## Security notes

- The API key in `config.php` was pasted into a chat to get this built — that's fine for a private
  session, but if you're ever unsure whether it's been exposed, rotate it from your eBulkSMS
  dashboard and update `config.php`.
- `APP_SECRET` is already generated for you. Leave it as-is — changing it later invalidates every
  signed-in session and any in-flight OTP.
- `api/relay.php` requires a valid session token on purpose: without that, anyone who found the
  URL could spend your eBulkSMS balance sending arbitrary SMS.
