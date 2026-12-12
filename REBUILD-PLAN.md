# RESQ — Android production rebuild plan

Living checklist. One phase at a time: inspect → change → build/test → verify → next.
Legitimate scope only: the user's own device or devices the owner explicitly authorizes.
Official Android APIs, Play Store compliant. No stealth, no permission bypass, no security-control defeat.

## Status legend
- [ ] not started  · [~] in progress  · [x] done & verified

## Phases
- [x] **1 — Audit** (see chat summary; this file is the result)
- [x] **2 — Native Android build** — DONE. `android/` generated; package id lowercased; JDK 21 (AS JBR) + Gradle 9.3.1; NDK 27.1.12297006 reinstalled; `expo-sharing` restored. Signed standalone `app-release.apk` (111 MB, debug-key signed for testing). Build: `$env:JAVA_HOME="C:\Program Files\Android\Android Studio\jbr"; .\android\gradlew.bat -p android assembleRelease`. Note: builds leave a daemon — don't kill mid-build (orphans deadlock the next build).
- [ ] **3 — SOS state machine** — formalize IDLE→ACTIVATING→ACTIVE→RESOLVING→RESOLVED in ResQProvider.
- [~] **4 — SMS** — DEVICE-FIRST done: `modules/resq-direct-sms` (Android SmsManager) sends SOS from the user's own SIM (their airtime, works offline); server relay is now fallback only. See [directSmsService.ts](src/services/directSmsService.ts) + [alertService.ts](src/services/alertService.ts). STILL PENDING: eBulkSMS sender `resq` approval/DND for OTP login + fallback (user's dashboard), or provider switch. Play: SEND_SMS needs a Permissions Declaration (fine for direct-APK/gov).
- [ ] **5 — Emergency message** — only user-configured info; Maps link; event id.
- [ ] **6 — Emergency contacts** — polished CRUD, validation, priority, per-contact opt-in.
- [ ] **7 — Notifications** — channels, foreground-service notification, accurate statuses.
- [ ] **8 — User-owned device tracking** — app dashboard over existing `device_state`; auth + explicit authorization only.
- [ ] **9 — Emergency location sharing** — explicit opt-in during active SOS; retry/queue; honest "unavailable".
- [~] **10 — Background reliability** — BUILT, needs device testing: `modules/resq-listener-service` microphone foreground service (+ wake lock) keeps the process and the Google wake-phrase listener alive in background/screen-off while armed; notification has SOS/Record buttons; boot receiver prompts re-arm; battery-optimization row in Safety setup. See [listenerService.ts](src/services/listenerService.ts). STILL PENDING: device testing across brands, recognizer restart beep, WorkManager retries.
- [ ] **11 — Recording** — explicit states; never auto-start on app open; clear indicators.
- [ ] **12 — Offline-first** — local event queue, retry policy, dedupe, sync timestamps.
- [ ] **13 — Device status** — battery/charging/network/last-seen (add expo-battery).
- [ ] **14 — Security** — token storage (SecureStore), authz checks, rate limit, audit logs.
- [~] **15-19 — UI/UX redesign** — DONE: new design system/tokens/type scale, Home, Contacts, Activity, Setup, tab bar, onboarding keeps new tokens. Permission & Safety center built ([PermissionCenter.tsx](src/components/PermissionCenter.tsx) + [permissionsService.ts](src/services/permissionsService.ts)) — live status + enable/fix for location/notifications/mic/SMS; SMS also requested in onboarding. Preview-login added for testing without OTP ([LoginSheet.tsx](src/components/LoginSheet.tsx) DEV_PREVIEW_LOGIN — remove before Play).
- [ ] **20 — Play Store readiness** — declarations, privacy policy, sensitive-permission review.
- [ ] **21 — Testing matrix** — on physical device (list in brief).
- [ ] **22 — Release APK** — signed release build, install, re-verify.

## Known hard limits (OS policy, not missing work)
- Cannot prevent power-off or force GPS/mobile-data on. Detect + warn + "last seen" instead.
- Direct device `SEND_SMS` not viable for Play Store → server relay is the compliant path.
- Background mic needs a foreground service + permanent notification.
