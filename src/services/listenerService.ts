import { requireOptionalNativeModule } from 'expo';
import { requestRecordingPermissionsAsync } from 'expo-audio';
import { AppRegistry, Platform } from 'react-native';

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
  start(title: string, body: string): Promise<Exclude<ListenerStartResult, 'unsupported'>>;
  stop(): Promise<void>;
  isRunning(): Promise<boolean>;
  isIgnoringBatteryOptimizations(): Promise<boolean>;
  openBatterySettings(): Promise<void>;
  startOfflineListening(grammar: string): Promise<void>;
  stopOfflineListening(): Promise<void>;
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
  return native.start('RESQ is armed', 'Listening for your phrase, even with the screen off.');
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
