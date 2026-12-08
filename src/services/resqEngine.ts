import {
  AudioModule,
  RecordingPresets,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  type AudioRecorder,
} from 'expo-audio';
// Not re-exported from the package root; it's what useAudioRecorder uses to
// turn the cross-platform preset into this platform's native options.
import { createRecordingOptions } from 'expo-audio/build/utils/options';
import * as Location from 'expo-location';
import { AppState } from 'react-native';

import { buildAlertMessage, sendSilentAlert } from '@/services/alertService';
import { startArmedHeartbeat } from '@/services/armedService';
import { alertRecipients, listContacts } from '@/services/contactsService';
import {
  pulseFailed,
  pulseRecordingSaved,
  pulseRecordingStarted,
  pulseSosDelivered,
  pulseSosTriggered,
} from '@/services/feedbackService';
import { createIncident, updateIncident } from '@/services/incidentService';
import {
  ACTION_CRASH_DETECTED,
  ACTION_CRASH_OK,
  ACTION_SHAKE_SOS,
  ACTION_VOLUME_RECORD,
  ACTION_VOLUME_SOS,
  addListenerActionListener,
  dismissCrashAlert,
  isBackgroundListeningRunning,
  isBackgroundListeningSupported,
  nativeRecorder,
  setMotionTriggers,
  setLockdownActive,
  setSettingsBlockActive,
  setStatusBarHidden,
  startBackgroundListening,
  stopBackgroundListening,
} from '@/services/listenerService';
import { captureLocation, locationMapsUrl } from '@/services/locationService';
import {
  ACTION_RECORD,
  ACTION_SOS,
  addNotificationActionListener,
  dismissListeningNotification,
  showListeningNotification,
} from '@/services/notificationService';
import { persistRecording } from '@/services/recordingService';
import { getSettings } from '@/services/settingsService';
import {
  configureWakeListener,
  getWakeListenerStatus,
  setWakeListenerHandlers,
  type WakeListenerConfig,
} from '@/services/wakeListener';
import { readJSON, writeJSON } from '@/lib/storage';
import { checkInSosSession, resolveSosSession, startSosSession } from '@/services/sosSessionApi';
import type { EmergencyContact, Incident, IncidentLocation } from '@/types';

/**
 * Everything that has to keep working when RESQ is not on screen: the wake
 * phrase, SOS sending, silent recording, the armed heartbeat and the
 * notification buttons.
 *
 * This lives at module level, outside React, on purpose. When the person
 * swipes RESQ away, Android destroys the activity and React Native unmounts
 * the whole component tree — while the process, the microphone foreground
 * service and the JS runtime keep running. Anything owned by a component
 * (the old hook-based listener, the recorder from useAudioRecorder, effect
 * cleanups that "disarmed" on unmount) died with the UI. ResQProvider is now
 * just a view onto this engine: it feeds in settings and subscribes to state.
 *
 * Settings and contacts are read fresh from storage at the moment of an SOS,
 * so a trigger from the background never acts on stale values.
 */

export type TriggerSource = Incident['triggeredBy'];

export interface EngineState {
  isRecording: boolean;
  isListening: boolean;
  listenerError: string | null;
  /** Bumped whenever incidents are written, so the UI knows to reload them. */
  incidentsVersion: number;
  /** An SOS is active and waiting for "I'm safe". False for a duress session, on purpose. */
  sosActive: boolean;
  /** Seconds left before a crash-detected SOS, or null when no countdown is running. */
  crashCountdown: number | null;
}

let state: EngineState = {
  isRecording: false,
  isListening: false,
  listenerError: null,
  incidentsVersion: 0,
  sosActive: false,
  crashCountdown: null,
};
const subscribers = new Set<() => void>();

function setState(patch: Partial<EngineState>) {
  state = { ...state, ...patch };
  subscribers.forEach((fn) => fn());
}

function incidentsChanged() {
  setState({ incidentsVersion: state.incidentsVersion + 1 });
}

/** For useSyncExternalStore. */
export function subscribeEngine(fn: () => void): () => void {
  subscribers.add(fn);
  return () => {
    subscribers.delete(fn);
  };
}

export function getEngineState(): EngineState {
  return state;
}

// ─── Recording ───────────────────────────────────────────────────────────────

// expo-audio fallback (non-Android): one recorder for the life of the
// process, since useAudioRecorder released its recorder on unmount.
let recorder: AudioRecorder | null = null;
let recordingStartedAt: number | null = null;
// `attached` = the recording belongs to an SOS incident (auto-record-on-SOS)
// rather than being its own standalone recording incident.
let activeRecording: { incidentId: string; attached: boolean } | null = null;
let recordToggleInFlight = false;

function getRecorder(): AudioRecorder {
  if (!recorder) {
    recorder = new AudioModule.AudioRecorder(createRecordingOptions(RecordingPresets.HIGH_QUALITY));
  }
  return recorder;
}

async function openMicrophone(): Promise<boolean> {
  try {
    if (nativeRecorder) {
      // Android: record inside the mic foreground service's process. No
      // permission prompt here — it can't be shown with RESQ off screen, and
      // the native recorder rejects on its own if RECORD_AUDIO is missing.
      await nativeRecorder.start();
    } else {
      const { granted } = await requestRecordingPermissionsAsync();
      if (!granted) return false;
      // Required by expo-audio — without explicitly enabling the recording
      // audio mode first, prepareToRecordAsync()/record() can silently no-op
      // (no thrown error, but no audio is actually captured).
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      const rec = getRecorder();
      await rec.prepareToRecordAsync();
      rec.record();
    }
    recordingStartedAt = Date.now();
    setState({ isRecording: true });
    // Two taps: the trigger was heard and the microphone is live. Often the
    // only confirmation available when the phone is out of sight.
    void pulseRecordingStarted();
    return true;
  } catch (error) {
    console.warn('[recorder] failed to start', error);
    setState({ isRecording: false });
    pulseFailed();
    return false;
  }
}

/** Stops whichever recorder is in use; returns the cache-file uri, if any. */
async function stopRecorder(): Promise<string | null> {
  if (nativeRecorder) {
    try {
      return (await nativeRecorder.stop())?.uri ?? null;
    } catch (error) {
      console.warn('[recorder] native stop failed', error);
      return null;
    }
  }
  const rec = getRecorder();
  // Which side of stop() the uri is populated on varies by platform, so take
  // whichever is non-null rather than throwing a good recording away.
  const uriBeforeStop = rec.uri;
  try {
    await rec.stop();
  } catch (error) {
    console.warn('[recorder] stop() threw (nothing was recording?)', error);
  }
  return rec.uri ?? uriBeforeStop;
}

async function closeMicrophone(incidentId: string): Promise<{ uri: string; durationMs: number } | null> {
  const cacheUri = await stopRecorder();
  setState({ isRecording: false });
  const durationMs = recordingStartedAt ? Date.now() - recordingStartedAt : 0;
  recordingStartedAt = null;

  if (!cacheUri) {
    console.warn('[recorder] stopped but no file uri was available before or after stop()');
    pulseFailed();
    return null;
  }

  try {
    const persistedUri = await persistRecording(cacheUri, incidentId);
    pulseRecordingSaved();
    return { uri: persistedUri, durationMs };
  } catch (error) {
    // Copying into durable storage failed, but the audio is still in the
    // cache directory — hand that back rather than discard evidence.
    console.warn('[recorder] could not move the recording into app storage', error);
    pulseRecordingSaved();
    return { uri: cacheUri, durationMs };
  }
}

async function startRecordingInternal(source: TriggerSource, existingIncidentId?: string): Promise<void> {
  if (activeRecording) return;
  const attached = !!existingIncidentId;
  const incidentId =
    existingIncidentId ??
    (
      await createIncident({
        kind: 'recording',
        triggeredBy: source,
        location: await captureLocation(),
        notifiedContactIds: [],
        status: 'pending',
      })
    ).id;
  activeRecording = { incidentId, attached };

  const started = await openMicrophone();
  if (!started) {
    if (!attached) {
      await updateIncident(incidentId, {
        status: 'failed',
        error:
          'The microphone could not be opened. Check that RESQ still has microphone permission, and that no other app is using it.',
      });
    }
    activeRecording = null;
  }
  incidentsChanged();
}

export function startSilentRecording(source: TriggerSource): Promise<void> {
  return startRecordingInternal(source);
}

export async function stopSilentRecording(): Promise<void> {
  const current = activeRecording;
  if (!current) return;
  const result = await closeMicrophone(current.incidentId);
  if (result) {
    // On an SOS incident only add the recording fields — overwriting `status`
    // would stomp the SOS's own delivery outcome with 'saved'.
    await updateIncident(
      current.incidentId,
      current.attached
        ? { recordingUri: result.uri, recordingDurationMs: result.durationMs }
        : { status: 'saved', recordingUri: result.uri, recordingDurationMs: result.durationMs },
    );
  } else if (!current.attached) {
    await updateIncident(current.incidentId, {
      status: 'failed',
      error: 'The recording stopped but no audio file was produced, so there was nothing to save.',
    });
  }
  activeRecording = null;
  incidentsChanged();
}

/** Start if idle, stop-and-save if already recording. */
export async function toggleSilentRecording(source: TriggerSource): Promise<void> {
  if (recordToggleInFlight) return;
  recordToggleInFlight = true;
  try {
    if (activeRecording) {
      await stopSilentRecording();
    } else {
      await startRecordingInternal(source);
    }
  } finally {
    recordToggleInFlight = false;
  }
}

// ─── SOS ─────────────────────────────────────────────────────────────────────

// Guards against one spoken phrase (several interim transcripts in a row)
// firing several overlapping SOS sends — contacts would get a burst of texts.
let sosInFlight = false;

export async function triggerSOS(source: TriggerSource, note?: string): Promise<void> {
  if (sosInFlight) {
    console.warn('[resq] SOS already in flight — ignoring duplicate trigger');
    return;
  }
  sosInFlight = true;

  // Fire immediately, before any network or GPS work — this is the
  // confirmation that the trigger registered.
  void pulseSosTriggered();

  // Engage lockdown the INSTANT the SOS fires — before the GPS fix and the
  // texts, which can take several seconds (longer on a weak background
  // network). Otherwise the power menu and quick settings stay reachable for
  // those seconds. A fresh trigger is never a duress session, so turning it on
  // now is always correct; the finally block reconciles it (off if no session
  // ends up being created).
  if (lockdownEnabled) void setLockdownActive(true);

  try {
    const [settings, contacts] = await Promise.all([getSettings(), listContacts()]);
    const recipients = alertRecipients(contacts);

    // Log the incident before anything that can block, so a crash or a dead
    // network still leaves a record of the attempt.
    const incident = await createIncident({
      kind: 'sos',
      triggeredBy: source,
      location: null,
      note,
      notifiedContactIds: recipients.map((c) => c.id),
      status: 'pending',
    });
    incidentsChanged();

    // Start recording and fetch the location CONCURRENTLY — a slow GPS fix
    // shouldn't cost the first seconds of audio.
    const recordingStarted =
      settings.autoRecordOnSos && !activeRecording
        ? startRecordingInternal(source, incident.id)
        : Promise.resolve();

    const location = await captureLocation();
    if (location) await updateIncident(incident.id, { location });

    const outcome = await sendSilentAlert({
      webhookUrl: settings.webhookUrl,
      recipients,
      message: buildAlertMessage(location, note),
      location,
      incidentId: incident.id,
      authToken: settings.authToken,
    });

    await updateIncident(incident.id, {
      status: outcome.status,
      channel: outcome.channel,
      error: outcome.error,
    });

    // Distinct second buzz once the outcome is known, so the person can tell
    // "sent" from "failed" without unlocking the phone.
    if (outcome.status === 'sent') {
      pulseSosDelivered();
    } else {
      pulseFailed();
    }

    // The SOS now stays active — location updates keep going to the contacts,
    // and the server watches for the phone going dark — until the person
    // confirms they're safe. Started even if this first send failed: the
    // updates are more chances to get through.
    if (recipients.length > 0) {
      await beginSosSession(incident.id, recipients, location, settings.authToken);
    }

    await recordingStarted;
    incidentsChanged();
  } finally {
    sosInFlight = false;
    // Reconcile: keep the guard on if an SOS session is now active, turn it
    // off if none was created (e.g. no recipients).
    updateGuard();
  }
}

// ─── Active SOS session ──────────────────────────────────────────────────────
//
// After an SOS fires it stays ACTIVE until the person enters their safety PIN.
// While active:
//  - every TICK_MS: check whether location services were just switched off —
//    if so, text the contacts at once (by SMS, which needs no data).
//  - every CHECKIN_MS: tell the server we're alive, with a fresh location.
//    If those check-ins stop, the server texts the contacts that the phone
//    went dark (backend/php/api/armed/sweep.php).
//  - every update interval: text the contacts the latest location.
//
// A DURESS PIN makes the app look like it cancelled, but the session keeps
// running silently and the contacts are told the cancel was forced.
//
// The session is persisted, so it survives the app being killed and reopened.

const TICK_MS = 60 * 1000;
const CHECKIN_MS = 2 * 60 * 1000;
// Location texts: frequent at first, when it matters most, then less often so
// a long emergency doesn't drain the person's airtime.
const EARLY_UPDATE_MS = 5 * 60 * 1000;
const LATE_UPDATE_MS = 15 * 60 * 1000;
const EARLY_PHASE_MS = 30 * 60 * 1000;
// A duress session nobody can see would otherwise run forever.
const DURESS_MAX_MS = 12 * 60 * 60 * 1000;

interface SosSession {
  incidentId: string;
  startedAt: number;
  lastCheckInAt: number;
  lastUpdateSmsAt: number;
  updatesSent: number;
  duress: boolean;
  lastLocation: IncidentLocation | null;
  locationServicesOn: boolean | null;
  /**
   * The alert went out without a fresh location (none at all, or an older
   * cached one). Keep trying every tick and text the contacts the moment a
   * fresh fix arrives, rather than waiting for the next scheduled update.
   */
  locationPending?: boolean;
}

/** A fix younger than this counts as "where they are now". */
const FRESH_LOCATION_MS = 2 * 60 * 1000;

function isFresh(location: IncidentLocation | null, now: number = Date.now()) {
  return !!location && now - location.capturedAt < FRESH_LOCATION_MS;
}

let sosSession: SosSession | null = null;
let sessionTimer: ReturnType<typeof setInterval> | null = null;
let tickInFlight = false;

// Opt-in "lockdown during SOS" — kept in sync by the provider from settings.
let lockdownEnabled = false;

export function configureLockdown(enabled: boolean) {
  lockdownEnabled = enabled;
  updateGuard();
}

/**
 * The guard resists the power menu / quick settings only during an SOS the
 * owner triggered — never during a DURESS session, so a forced "cancel" looks
 * completely normal and doesn't reveal the alert is still running.
 */
function updateGuard() {
  const active = lockdownEnabled && !!sosSession && !sosSession.duress;
  void setLockdownActive(active);
  // Device Owner only (no-op otherwise): also hide the status bar so the
  // pull-down shade can't be reached at all during the lockdown.
  void setStatusBarHidden(active);
}

function publishSession() {
  // A duress session must be invisible: the UI shows "no active SOS".
  setState({ sosActive: !!sosSession && !sosSession.duress });
  updateGuard();
}

async function saveSession() {
  await writeJSON('activeSos', sosSession);
}

/** Texts the current contacts — from the phone's own SIM first, server second. */
async function notifyContacts(message: string, incidentId: string, location: IncidentLocation | null) {
  const [settings, contacts] = await Promise.all([getSettings(), listContacts()]);
  const recipients = alertRecipients(contacts);
  if (recipients.length === 0) return;
  await sendSilentAlert({
    webhookUrl: settings.webhookUrl,
    recipients,
    message,
    location,
    incidentId,
    authToken: settings.authToken,
  });
}

function timeLabel(at: number = Date.now()) {
  return new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function locationLine(location: IncidentLocation | null) {
  return location
    ? `Location (${timeLabel(location.capturedAt)}): ${locationMapsUrl(location)}`
    : 'Location is not available right now.';
}

async function locationServicesOn(): Promise<boolean | null> {
  try {
    return await Location.hasServicesEnabledAsync();
  } catch {
    return null;
  }
}

async function beginSosSession(
  incidentId: string,
  recipients: EmergencyContact[],
  location: IncidentLocation | null,
  authToken: string | undefined,
) {
  const now = Date.now();
  sosSession = {
    incidentId,
    startedAt: now,
    lastCheckInAt: now,
    lastUpdateSmsAt: now, // the first alert just went out
    updatesSent: 0,
    duress: false,
    lastLocation: location,
    locationServicesOn: await locationServicesOn(),
    locationPending: !isFresh(location, now),
  };
  await saveSession();
  publishSession();
  startSessionTimer();
  // The process has to stay alive for the updates, armed or not.
  void ensureServiceForSession();
  await startSosSession(authToken, incidentId, recipients, location);
}

function startSessionTimer() {
  if (sessionTimer) return;
  sessionTimer = setInterval(() => void sessionTick(), TICK_MS);
}

function stopSessionTimer() {
  if (sessionTimer) clearInterval(sessionTimer);
  sessionTimer = null;
}

async function sessionTick() {
  const session = sosSession;
  if (!session || tickInFlight) return;
  tickInFlight = true;
  try {
    const now = Date.now();
    if (session.duress && now - session.startedAt > DURESS_MAX_MS) {
      await endSosSession();
      return;
    }

    const settings = await getSettings();
    const locOn = await locationServicesOn();

    // Location switched off mid-SOS — often the first thing someone does to a
    // phone they've taken. Tell the contacts now, while SMS still works.
    if (session.locationServicesOn === true && locOn === false) {
      await notifyContacts(
        [
          'RESQ ALERT: location was just switched OFF on this phone during an active SOS.',
          `Last known ${locationLine(session.lastLocation)}`,
          'Please try to reach them and contact the police.',
        ].join('\n'),
        session.incidentId,
        session.lastLocation,
      );
    }
    session.locationServicesOn = locOn;

    // The first alert had no fresh location — keep trying, and send it the
    // moment we have one. Counts as the next scheduled update.
    if (session.locationPending && locOn !== false) {
      const fix = await captureLocation();
      if (isFresh(fix, now)) {
        session.lastLocation = fix;
        session.locationPending = false;
        session.lastUpdateSmsAt = now;
        session.updatesSent += 1;
        await notifyContacts(
          [`RESQ SOS: location is now available (${timeLabel(now)}). The SOS is still active.`, locationLine(fix)].join(
            '\n',
          ),
          session.incidentId,
          fix,
        );
      }
    }

    const updateEvery = now - session.startedAt < EARLY_PHASE_MS ? EARLY_UPDATE_MS : LATE_UPDATE_MS;
    const checkInDue = now - session.lastCheckInAt >= CHECKIN_MS;
    const updateDue = now - session.lastUpdateSmsAt >= updateEvery;

    if (checkInDue || updateDue) {
      const fresh = locOn === false ? null : await captureLocation();
      if (fresh) session.lastLocation = fresh;

      if (checkInDue) {
        session.lastCheckInAt = now;
        await checkInSosSession(settings.authToken, session.incidentId, fresh, locOn);
      }
      if (updateDue) {
        session.lastUpdateSmsAt = now;
        session.updatesSent += 1;
        await notifyContacts(
          [
            `RESQ SOS update #${session.updatesSent} (${timeLabel(now)}): the SOS is still active.`,
            fresh ? locationLine(fresh) : `Latest ${locationLine(session.lastLocation)}`,
          ].join('\n'),
          session.incidentId,
          session.lastLocation,
        );
      }
    }

    // Only persist if this session is still the current one (it may have been
    // ended while we were awaiting).
    if (sosSession === session) await saveSession();
  } catch (error) {
    console.warn('[resq] SOS session tick failed', error);
  } finally {
    tickInFlight = false;
  }
}

async function endSosSession() {
  const session = sosSession;
  if (!session) return;
  sosSession = null;
  stopSessionTimer();
  await saveSession();
  publishSession();
  const settings = await getSettings();
  await resolveSosSession(settings.authToken, session.incidentId);
  if (!armed) void stopBackgroundListening();
}

async function ensureServiceForSession() {
  if (!isBackgroundListeningSupported || (await isBackgroundListeningRunning())) return;
  const result = await startBackgroundListening();
  if (result !== 'ok') console.warn('[resq] could not keep RESQ running for the SOS:', result);
}

export type SafeResult = 'safe' | 'wrong-pin';

/**
 * "I'm safe". Returns 'wrong-pin' for a wrong PIN; anything else looks like
 * success to whoever is holding the phone — including the duress PIN, which
 * secretly keeps the SOS going and warns the contacts.
 */
export async function confirmSafe(pin: string): Promise<SafeResult> {
  const session = sosSession;
  const settings = await getSettings();
  const entered = pin.trim();

  if (settings.duressPin && entered === settings.duressPin) {
    if (session && !session.duress) {
      session.duress = true;
      await saveSession();
      publishSession();
      await notifyContacts(
        [
          'RESQ WARNING: this person just CANCELLED their SOS using their secret DURESS code.',
          'That means they may be being forced to cancel. The SOS is still active.',
          `Latest ${locationLine(session.lastLocation)}`,
          'Keep trying to reach them and contact the police.',
        ].join('\n'),
        session.incidentId,
        session.lastLocation,
      );
    }
    return 'safe';
  }

  if (settings.safetyPin && entered !== settings.safetyPin) return 'wrong-pin';

  if (session) {
    await notifyContacts(
      `RESQ: this person has confirmed they are SAFE (${timeLabel()}). The SOS is over. Thank you.`,
      session.incidentId,
      null,
    );
    await updateIncident(session.incidentId, { resolvedAt: Date.now() });
    incidentsChanged();
    await endSosSession();
  }
  return 'safe';
}

// Resume a session that was active when the app was last killed.
void (async () => {
  const saved = await readJSON<SosSession | null>('activeSos', null);
  if (!saved || sosSession) return;
  sosSession = saved;
  publishSession();
  startSessionTimer();
  void sessionTick();
})();

// ─── Triggers: phrase + notification buttons ─────────────────────────────────

setWakeListenerHandlers({
  onPhrase: (key) => {
    if (key === 'sos') {
      void triggerSOS('voice');
    } else if (key === 'record') {
      // The record phrase only ever starts, the stop phrase only ever stops —
      // under stress you shouldn't need to remember which state you're in.
      if (!activeRecording) void startSilentRecording('voice');
    } else if (activeRecording) {
      void stopSilentRecording();
    }
  },
  onStatus: (s) => setState({ isListening: s.isListening, listenerError: s.error }),
});

function handleAction(action: string) {
  console.warn(`[resq] trigger action: ${action}`);
  if (action === ACTION_SOS) {
    void triggerSOS('notification');
  } else if (action === ACTION_RECORD) {
    // Same toggle semantics as before, so the button can also stop a
    // recording it started.
    void toggleSilentRecording('notification');
  } else if (action === ACTION_VOLUME_SOS) {
    void triggerSOS('volume');
  } else if (action === ACTION_VOLUME_RECORD) {
    // 5 presses again stops and saves the recording.
    void toggleSilentRecording('volume');
  } else if (action === ACTION_SHAKE_SOS) {
    void triggerSOS('shake');
  } else if (action === ACTION_CRASH_DETECTED) {
    startCrashCountdown();
  } else if (action === ACTION_CRASH_OK) {
    cancelCrashCountdown();
  }
}

// ─── Crash detection countdown ───────────────────────────────────────────────
//
// The service detected a violent impact followed by stillness. That's also
// what a dropped phone looks like, so we never SOS straight away: the service
// posts a loud "Are you OK?" notification, the app shows a full-screen
// countdown, and only if nobody answers in CRASH_COUNTDOWN_S does the SOS go.

const CRASH_COUNTDOWN_S = 30;
let crashTimer: ReturnType<typeof setInterval> | null = null;

function startCrashCountdown() {
  if (crashTimer || sosSession) return;
  let left = CRASH_COUNTDOWN_S;
  setState({ crashCountdown: left });
  void pulseSosTriggered();
  crashTimer = setInterval(() => {
    left -= 1;
    if (left > 0) {
      setState({ crashCountdown: left });
      if (left % 5 === 0) void pulseSosTriggered();
      return;
    }
    if (crashTimer) clearInterval(crashTimer);
    crashTimer = null;
    setState({ crashCountdown: null });
    void dismissCrashAlert();
    void triggerSOS('crash', 'A possible crash was detected and they did not respond.');
  }, 1000);
}

/** "I'm OK" — from the app's countdown screen or the notification. */
export function cancelCrashCountdown() {
  if (crashTimer) clearInterval(crashTimer);
  crashTimer = null;
  setState({ crashCountdown: null });
  void dismissCrashAlert();
}

/** Applies the shake / crash switches from Settings. */
export function configureMotionTriggers(shake: boolean, crash: boolean) {
  void setMotionTriggers(shake, crash);
  if (!crash) cancelCrashCountdown();
}

// Registered once for the life of the process, not per mount. Two sources,
// same action ids: the expo-notifications fallback notification, and the
// background service's own notification.
addNotificationActionListener(handleAction);
addListenerActionListener(handleAction);

// ─── Arming ──────────────────────────────────────────────────────────────────

let armed = false;
let armedToken: string | undefined;
let blockSettingsEnabled = false;
let stopHeartbeat: (() => void) | null = null;
let locationRefreshTimer: ReturnType<typeof setInterval> | null = null;
const LOCATION_REFRESH_MS = 5 * 60 * 1000;
let appStateSub: { remove(): void } | null = null;
let armGeneration = 0;

/**
 * While armed, run the microphone foreground service so the process keeps
 * running with the app backgrounded, swiped away or the screen off. Where it
 * isn't available (iOS, Expo Go) or Android refuses it, fall back to the plain
 * "RESQ is listening" notification — which only helps while the app is open.
 */
async function ensureBackgroundService(generation: number) {
  if (isBackgroundListeningSupported) {
    if (await isBackgroundListeningRunning()) return;
    if (generation !== armGeneration) return;
    const result = await startBackgroundListening();
    // Disarmed while the permission prompt was up — undo the start.
    if (generation !== armGeneration) {
      if (result === 'ok') void stopBackgroundListening();
      return;
    }
    if (result === 'ok') {
      void dismissListeningNotification();
      return;
    }
    console.warn('[resq] background listening not started:', result);
  }
  if (generation === armGeneration) void showListeningNotification();
}

/**
 * Arms or disarms. Idempotent — the UI calls this on every mount and settings
 * change, and an unmount never disarms (that was the swipe-away bug).
 */
export function setArmed(nextArmed: boolean, authToken: string | undefined) {
  // The heartbeat only needs restarting when sign-in changes while armed.
  if (nextArmed && armed && authToken !== armedToken) {
    stopHeartbeat?.();
    stopHeartbeat = authToken ? startArmedHeartbeat(authToken) : null;
    armedToken = authToken;
  }
  if (nextArmed === armed) return;

  armed = nextArmed;
  armedToken = authToken;
  // The Settings block follows the armed state — on when armed, off when not.
  updateSettingsBlock();
  armGeneration += 1;
  const generation = armGeneration;

  if (nextArmed) {
    // Android only allows starting the service while RESQ is on screen, so
    // also retry whenever the app comes back to the foreground (e.g. the
    // person stopped it from the system's running-apps panel).
    void ensureBackgroundService(generation);
    appStateSub = AppState.addEventListener('change', (next) => {
      if (next === 'active') void ensureBackgroundService(generation);
    });
    // Check in with the backend on a timer so it can notice if this phone
    // goes dark. This never messages emergency contacts.
    stopHeartbeat = authToken ? startArmedHeartbeat(authToken) : null;
    // Keep a recent fix on hand, signed in or not, so an SOS from somewhere
    // GPS can't reach still says where the person last was.
    void captureLocation();
    locationRefreshTimer = setInterval(() => void captureLocation(), LOCATION_REFRESH_MS);
  } else {
    appStateSub?.remove();
    appStateSub = null;
    stopHeartbeat?.(); // reports "disarmed" to the backend
    if (locationRefreshTimer) clearInterval(locationRefreshTimer);
    locationRefreshTimer = null;
    stopHeartbeat = null;
    // An active SOS keeps RESQ running even when disarmed.
    if (!sosSession) void stopBackgroundListening();
    void dismissListeningNotification();
  }
}

/** Applies the "block the Settings app while armed" switch from Settings. */
export function configureSettingsBlock(enabled: boolean) {
  blockSettingsEnabled = enabled;
  updateSettingsBlock();
}

/**
 * The Settings block only acts while RESQ is BOTH armed and the switch is on,
 * so it never traps the owner out of Settings when protection is off. Needs the
 * accessibility guard enabled too, or the native side quietly does nothing.
 */
function updateSettingsBlock() {
  void setSettingsBlockActive(blockSettingsEnabled && armed);
}

export function configureListener(cfg: WakeListenerConfig) {
  configureWakeListener(cfg);
  const s = getWakeListenerStatus();
  setState({ isListening: s.isListening, listenerError: s.error });
}
