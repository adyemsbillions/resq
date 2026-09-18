# RESQ

A personal-safety app: say a wake phrase and RESQ silently sends your location to your emergency
contacts, say a second phrase and it silently records audio, and you can file a formal report to
police or another authority straight from an incident's history — all built on React Native + Expo.

## What's actually implemented

- **Emergency contacts** — add/remove contacts with a role (primary, contact, police), stored on-device.
- **Location capture** — GPS fix on trigger, with a last-known-location fallback if the fix times out.
- **SOS alert** — hold-to-send button on Home, a wake phrase, or a notification action button all
  trigger the same flow: capture location → build a message → send it.
- **Silent recording** — a second wake phrase (or a button) starts an audio recording, saved on-device
  and attachable to a police report.
- **History** — every incident, with its status, is logged locally and can be reopened to file a report.
- **Settings** — customize both wake phrases, the silent-delivery webhook, and the police report email.

## What "silent" really means here — read this before you ship it

Neither iOS nor Android lets a third-party app send an SMS with zero user interaction. That's an
OS-level anti-abuse restriction with no entitlement that lifts it, not a limitation of this codebase.
So RESQ implements silence the only way that's actually available:

1. **With a webhook configured** (Settings → "Silent delivery webhook"): the alert is POSTed over the
   network with no UI shown at all, and your own backend relays it via a real SMS API (Termii, Twilio,
   etc). This is genuinely silent end to end. See `/backend` for a minimal example server.
2. **Without a webhook**: RESQ opens the phone's message app pre-filled to every contact. The person
   has to tap send once — not silent, but it works immediately, with no server to run.

Wake-phrase detection itself only runs while RESQ is open on screen — mobile OSes suspend microphone
access for backgrounded apps, and always-on background wake-word detection needs a paid engine like
Picovoice Porcupine with its own native integration (not included here). For every other moment,
use the hold-to-send SOS button on Home, or the "Send SOS now" action on the persistent "RESQ is
listening" notification, which works even if the app isn't in the foreground.

## Getting it running

This app uses native modules (speech recognition, audio, contacts, location, notifications), so it
**will not run in Expo Go** — you need a custom dev client.

```bash
npm install
npx expo install expo-audio expo-location expo-contacts expo-sms expo-mail-composer expo-notifications expo-haptics expo-file-system   # confirms SDK-correct versions
npx expo prebuild
npx expo run:android   # or: npx expo run:ios
```

Grant the permissions RESQ's onboarding screen asks for on first launch — location, microphone,
speech recognition, and notifications are all required for the core features to work.

## Project layout

```
src/
  app/            expo-router screens (index=Home, explore=Contacts, history, settings)
  components/     UI building blocks (StatusRing, SectionCard, PrimaryButton, ...)
  context/        ResQProvider — the single place that wires wake-word + recorder + alerts together
  hooks/          useWakeWordListener, useSilentRecorder
  services/       storage-backed logic: contacts, incidents, location, alerts, reports, recordings
  types/          shared TypeScript types
backend/          example server for genuinely silent SMS delivery
```
