# RESQ — always-on / armed mode

This covers making RESQ keep working when the app isn't open, and what to do
about someone turning off GPS or the phone. Read it fully before shipping —
one part of the ask is not possible on a normal Android app, and pretending
otherwise would get RESQ removed from the Play Store.

## What this change adds

**Backend (PHP)**

- `migrations/004_armed_and_tamper.sql` — two new tables: `device_state` (one
  row per user: armed or not, last check-in time, last location, battery) and
  `tamper_events` (a log of location-off / went-silent events).
- `api/armed/heartbeat.php` — the app POSTs here while armed. Records that the
  phone is alive and where, and logs a tamper event if location was switched
  off while armed. **Auth required** (Bearer token, same as the SOS relay).
- `api/armed/sweep.php` — the "dead-man" check. Finds armed phones that have
  **stopped** checking in (app killed, battery dead, airplane mode, phone off)
  and pushes a warning **to the user's own phone**. Runs from a cron job.

**App (React Native)**

- `src/services/armedService.ts` — sends the heartbeat on a timer while armed,
  and warns the user locally the instant location services are turned off.
- `src/services/notificationService.ts` — added `presentLocalAlert()` for those
  local warnings.
- `src/context/ResQProvider.tsx` — starts/stops the heartbeat with the arm switch.
- `plugins/withResqBackground.js` + `app.json` — Android permissions for a
  microphone foreground service, boot restart, and wake lock.

> **The rule that does not change:** none of this ever texts your emergency
> contacts. A silent phone or a disabled GPS only ever warns *you*. Contacts
> are messaged only when the SOS phrase actually fires (`api/relay.php`). This
> is exactly what you asked for — nothing goes out to contacts until the phrase.

## Deploy — backend (5 minutes, no phpMyAdmin)

1. Upload the new/changed files under `backend/php/` to `sos.truszedproperties.com`,
   keeping the folder structure (so `api/armed/heartbeat.php` and
   `api/armed/sweep.php` land in an `api/armed/` folder).
2. Open `https://sos.truszedproperties.com/api/ping.php` once. That applies
   migration `004` automatically — you should see `migrations_applied` go up.
3. In cPanel → **Cron Jobs**, add a job **every 5 minutes**:
   ```
   curl -s "https://sos.truszedproperties.com/api/armed/sweep.php?key=YOUR_APP_SECRET"
   ```
   Replace `YOUR_APP_SECRET` with the `APP_SECRET` value from `config.php`.
   Without this cron, the "your phone went dark" warning never fires.

## Deploy — app

```bash
npx expo prebuild --clean     # regenerates android/ with the new manifest
npx expo run:android          # dev build on a real device (not Expo Go)
```

After this, arming RESQ starts the heartbeat, and turning off location while
armed pops a warning on your phone. Test both on a real device.

---

## The hard part: keeping the microphone listening in the background

Right now wake-phrase listening only runs while RESQ is on screen, because the
Google speech recognizer is tied to the app being in the foreground. To keep it
listening with the screen off or the app backgrounded, Android requires a
**microphone foreground service** — an app process kept alive with a permanent
notification. The permissions for it are already added by
`plugins/withResqBackground.js`; what's missing is the service that hosts the
listener.

Two honest truths before you pick a path:

1. **Google's free recognizer is not built for continuous background use.** Even
   inside a foreground service it works on some phones and gets throttled or
   silently stopped on others, and it restarts constantly (each restart can
   beep and drains battery). You picked Google, so the foreground-service route
   below is the best you'll get from it — but expect it to be inconsistent
   across devices.

2. **The reliable way is a dedicated wake-word engine — Picovoice Porcupine.**
   It's built for exactly this: always-on, on-device, low battery, its own
   Android foreground service included. It's the standard answer for "listen for
   a phrase in the background" and it's what I'd ship for a safety app people
   rely on. Trade-off: a free tier with an account key, and your wake phrase is
   trained in their console rather than typed in the app's Settings.

### Recommended: Picovoice Porcupine

1. Create a free Picovoice account, train your wake word (e.g. "help me resq"),
   download the `.ppn` model and note your AccessKey.
2. `npx expo install @picovoice/porcupine-react-native @picovoice/react-native-voice-processor`
   and add Porcupine's Expo config plugin to `app.json` (it contributes the
   foreground service element the manifest needs).
3. Start Porcupine's `BackgroundService` when RESQ arms and stop it when it
   disarms — wire it into the same `wakeListeningEnabled` effect that already
   drives the heartbeat in `ResQProvider.tsx`. On detection, call the existing
   `triggerSOS('voice')`.
4. Keep the current Google-based `useWakeWordListener` as the on-screen path if
   you like, or retire it once Porcupine is in.

This is the one piece I could not build and test from here — it needs a native
dev build on a physical device — so I've left the manifest and the arming
plumbing ready for it rather than shipping an untested native service.

## What Android will NOT let RESQ do (OS policy, not a missing feature)

- **Stop the phone from being turned off.** The power menu belongs to the OS.
  Only a factory-reset "device owner" enrollment can hide it, and Google Play
  bans that for consumer apps. The realistic mitigation is to guide the user,
  once, to their phone's own setting — on many Androids, Settings → Security →
  *Require PIN/pattern to power off* (name varies by brand). RESQ can link there
  but cannot enforce it.
- **Stop GPS from being turned off.** Same reason. RESQ can *detect* it and warn
  you (this change does), but cannot prevent it.

So "armed" in RESQ means: it keeps listening as hard as Android allows, it
notices tampering and warns you, and it tells your server it's alive so the
server can warn you if it goes dark — but it can't physically lock the phone
down. Only a factory-provisioned, self-managed device can do that, which is a
different product from a Play Store app.
