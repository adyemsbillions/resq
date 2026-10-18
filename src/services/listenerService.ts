import { requireOptionalNativeModule } from 'expo';
import { requestRecordingPermissionsAsync } from 'expo-audio';
import { AppRegistry, Platform } from 'react-native';

import { ensureLocationPermission } from '@/services/locationService';
import { ensureNotificationPermission } from '@/services/notificationService';

/**
 * Background listening: a microphone foreground service (modules/resq-listener-service)
 * that keeps the RESQ process alive while it's backgrounded or the screen is off,
 * so the JS wake-phrase listener keeps running. Its ongoing notification carries
 * the "Send SOS now" / "Start recording" buttons, delivered here via
 * addListenerActionListener. Android-only — elsewhere (and in Expo Go) the
 * native module is absent and the caller falls back to the plain
 * "RESQ is listening" notification, which only works while the app is open.
 */

export interface OfflineSpeechEvent {
  type: 'partial' | 'final' | 'start' | 'end' | 'error';
  text: string;
}

export type ListenerStartResult = 'ok' | 'no-microphone-permission' | 'background-start' | 'unsupported';

interface ListenerNativeModule {
  start(title: string, body: string, discreet: boolean): Promise<Exclude<ListenerStartResult, 'unsupported'>>;
  setDisguise(enabled: boolean): Promise<void>;
  stop(): Promise<void>;
  isRunning(): Promise<boolean>;
  isIgnoringBatteryOptimizations(): Promise<boolean>;
  openBatterySettings(): Promise<void>;
  startOfflineListening(grammar: string): Promise<void>;
  stopOfflineListening(): Promise<void>;
  setMotionTriggers(shake: boolean, crash: boolean): Promise<void>;
  dismissCrashAlert(): Promise<void>;
  isGuardServiceEnabled(): Promise<boolean>;
  openAccessibilitySettings(): Promise<void>;
  setGuardActive(active: boolean): Promise<void>;
  startRecording(): Promise<string>;
  stopRecording(): Promise<{ uri: string; durationMs: number } | null>;
  addListener(event: 'onAction', listener: (e: { action: string }) => void): { remove(): void };
  addListener(event: 'onSpeech', listener: (e: OfflineSpeechEvent) => void): { remove(): void };
}

const native =
  Platform.OS === 'android' ? requireOptionalNativeModule<ListenerNativeModule>('ResqListener') : null;

export const isBackgroundListeningSupported = native != null;

/** Volume-up press sequences from the service: 5 = record, 6+ = SOS. */
export const ACTION_VOLUME_RECORD = 'resq-volume-record';
export const ACTION_VOLUME_SOS = 'resq-volume-sos';
/** Accelerometer triggers from the service (see MotionTrigger.kt). */
export const ACTION_SHAKE_SOS = 'resq-shake-sos';
export const ACTION_CRASH_DETECTED = 'resq-crash-detected';
/** "I'm OK" tapped on the crash notification. */
export const ACTION_CRASH_OK = 'resq-crash-ok';

// React Native freezes JS timers once the app is off screen unless a headless
// task is running — and the wake-phrase listener restarts the recognizer with
// setTimeout after every pause in speech. The native module starts this task
// while armed and finishes it on disarm; the JS side just never resolves.
// Must be registered before the module can start it, hence at import time.
if (native) {
  AppRegistry.registerHeadlessTask('ResqKeepAlive', () => () => new Promise<void>(() => {}));
}

export async function startBackgroundListening(): Promise<ListenerStartResult> {
  if (!native) return 'unsupported';
  // Android refuses a microphone foreground service without RECORD_AUDIO, and
  // without notification permission the "armed" notification is hidden.
  const mic = await requestRecordingPermissionsAsync().catch(() => null);
  if (!mic?.granted) return 'no-microphone-permission';
  await ensureNotificationPermission().catch(() => false);
  // Location permission BEFORE starting: the service only registers for
  // background location if it's already granted, and without that an SOS
  // triggered with RESQ off screen can't get a fix.
  await ensureLocationPermission().catch(() => false);
  return native.start(notificationText.title, notificationText.body, discreet);
}

export async function stopBackgroundListening(): Promise<void> {
  await native?.stop().catch(() => {});
}

export async function isBackgroundListeningRunning(): Promise<boolean> {
  return (await native?.isRunning().catch(() => false)) ?? false;
}

/** 'unsupported' off Android. Battery optimization is what gets the service killed on many phones. */
export async function getBatteryOptimizationState(): Promise<'granted' | 'undetermined' | 'unsupported'> {
  if (!native) return 'unsupported';
  try {
    return (await native.isIgnoringBatteryOptimizations()) ? 'granted' : 'undetermined';
  } catch {
    return 'unsupported';
  }
}

export async function openBatteryOptimizationSettings(): Promise<void> {
  await native?.openBatterySettings().catch(() => {});
}

/**
 * Native silent recording (MediaRecorder inside the service's process). Works
 * with RESQ swiped away or the screen off, unlike expo-audio, whose recorder
 * needs a live activity to be created and pauses when the app is backgrounded.
 * Null when unsupported — the caller falls back to expo-audio.
 */
export const nativeRecorder = native
  ? {
      /** Resolves to the file:// uri being written; rejects if the mic can't open. */
      start: () => native.startRecording(),
      /** { uri, durationMs }, or null if no usable audio was captured. */
      stop: () => native.stopRecording(),
    }
  : null;

/**
 * Offline wake-phrase recognition (Vosk, inside the native module). Listens
 * continuously on the phone with no network — replacing Google's recognizer,
 * which streamed audio to Google non-stop and overheated the phone. Restricted
 * to `words` (plus "[unk]" for anything else). Null when unsupported.
 */
export const offlineRecognizer = native
  ? {
      start: (words: string[]) => native.startOfflineListening(JSON.stringify([...words, '[unk]'])),
      stop: () => native.stopOfflineListening(),
      addListener: (fn: (e: OfflineSpeechEvent) => void) => {
        const sub = native.addListener('onSpeech', fn);
        return () => sub.remove();
      },
    }
  : null;

/** Taps on the armed notification's buttons. Action ids match notificationService's ACTION_*. */
export function addListenerActionListener(onAction: (action: string) => void): () => void {
  if (!native) return () => {};
  const sub = native.addListener('onAction', (e) => onAction(e.action));
  return () => sub.remove();
}

/** Shake-to-SOS and crash detection (native, keeps working off screen). No-op where unsupported. */
export async function setMotionTriggers(shake: boolean, crash: boolean): Promise<void> {
  await native?.setMotionTriggers(shake, crash).catch(() => {});
}

// ─── Lockdown during SOS (optional accessibility guard) ──────────────────────

/** Whether the native guard exists on this build at all (Android only). */
export const isSosLockdownSupported = native != null;

/** True once the user has turned RESQ's guard on in Settings → Accessibility. */
export async function isLockdownServiceEnabled(): Promise<boolean> {
  return (await native?.isGuardServiceEnabled().catch(() => false)) ?? false;
}

/** Sends the user to the system Accessibility list to enable the guard. */
export async function openAccessibilitySettings(): Promise<void> {
  await native?.openAccessibilitySettings().catch(() => {});
}

/** Engine-only: active during an owner-triggered SOS when lockdown is on. */
export async function setLockdownActive(active: boolean): Promise<void> {
  await native?.setGuardActive(active).catch(() => {});
}

export async function dismissCrashAlert(): Promise<void> {
  await native?.dismissCrashAlert().catch(() => {});
}

// ─── Service notification text + disguise ────────────────────────────────────

// The permanent notification Android requires while RESQ runs in the
// background. Set by the UI in the person's language; in disguise mode it's a
// bland "Calculator" line with no SOS buttons.
let notificationText = { title: 'RESQ is armed', body: 'Listening for your phrase, even with the screen off.' };
let discreet = false;

export function setServiceNotificationText(title: string, body: string) {
  notificationText = { title, body };
}

/**
 * Disguise mode on/off: swaps the launcher icon + name to "Calculator" and
 * makes the service notification plain. If the service is already running,
 * its notification is replaced straight away.
 */
export async function setDisguise(enabled: boolean, discreetTitle: string, discreetBody: string): Promise<void> {
  if (!native) return;
  const changed = discreet !== enabled;
  discreet = enabled;
  if (enabled) notificationText = { title: discreetTitle, body: discreetBody };
  await native.setDisguise(enabled).catch((e) => console.warn('[disguise] launcher switch failed', e));
  if (changed && (await isBackgroundListeningRunning())) {
    await native.start(notificationText.title, notificationText.body, discreet).catch(() => {});
  }
}
