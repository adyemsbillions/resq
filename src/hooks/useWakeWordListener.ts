import { useCallback, useEffect, useRef, useState } from 'react';

import { bestMatch, recognitionHints, type Sensitivity, thresholdFor } from '@/services/phraseMatcher';
import { normalizePhrase } from '@/services/settingsService';

/** Ignore repeat triggers of the same phrase inside this window. */
const COOLDOWN_MS = 15000;
/** Wait this long before restarting the recognizer after it ends normally. */
const RESTART_DELAY_MS = 400;
/** Cap on the backoff applied after repeated hard failures. */
const MAX_BACKOFF_MS = 10000;
/**
 * If no recognition event of any kind arrives in this long while we believe
 * we're listening, assume the recognizer silently stalled and kick it. This
 * happens on Android more often than you'd hope.
 */
const WATCHDOG_MS = 20000;

interface Options {
  enabled: boolean;
  sosPhrase: string;
  recordPhrase: string;
  stopPhrase: string;
  /** How loosely a near-miss counts as the phrase. See phraseMatcher.ts. */
  sensitivity: Sensitivity;
  onSosPhrase: () => void;
  onRecordPhrase: () => void;
  onStopPhrase: () => void;
}

interface WakeWordState {
  isListening: boolean;
  error: string | null;
}

/**
 * expo-speech-recognition ships real native Android/iOS code, which Expo Go
 * never contains for third-party modules — so `require`-ing it there throws
 * immediately. We load it once, lazily, and pick which hook implementation
 * to export based on whether it worked. That choice is made a single time
 * at module-evaluation, not per render, so whichever implementation ends up
 * exported still satisfies the Rules of Hooks (it calls the same hooks in
 * the same order every render for the lifetime of the app) — this is what
 * lets the rest of RESQ run fine in Expo Go for day-to-day preview, with
 * only this one feature reporting itself as unavailable instead of taking
 * the whole app down.
 */
type SpeechRecognitionModule = typeof import('expo-speech-recognition');

let SpeechRecognition: SpeechRecognitionModule | null;
try {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  SpeechRecognition = require('expo-speech-recognition') as SpeechRecognitionModule;
} catch (error) {
  console.warn(
    '[wakeword] expo-speech-recognition has no native module here (Expo Go, most likely) — ' +
      'wake-phrase detection is disabled. Build a dev client (npx expo run:android, or an EAS ' +
      'development build) to use it.',
    error,
  );
  SpeechRecognition = null;
}

export const isWakeWordSupported = SpeechRecognition !== null;

/**
 * Errors the platform recognizers emit constantly during normal operation —
 * every pause in speech on Android produces one of these. Treating them as
 * fatal (showing a red banner, or worse, giving up) is wrong: the correct
 * response is to quietly start another recognition session.
 */
const BENIGN_ERRORS = new Set([
  'no-speech',
  'no_speech',
  'nomatch',
  'no-match',
  'speech-timeout',
  'speech_timeout',
  'aborted',
  'canceled',
  'cancelled',
  'recognizer-busy',
  'busy',
  'client',
]);

function isBenign(code: unknown): boolean {
  if (typeof code !== 'string') return false;
  return BENIGN_ERRORS.has(code.toLowerCase().replace(/\s+/g, '-'));
}

function useUnsupportedWakeWordListener({ enabled }: Options): WakeWordState {
  return {
    isListening: false,
    error: enabled
      ? 'Wake-phrase detection needs a dev client build — this preview is running under Expo Go.'
      : null,
  };
}

/**
 * Foreground wake-phrase listener built on the device's speech recognizer.
 *
 * Important honesty about what this can and can't do even with a dev
 * client: iOS and Android both suspend microphone access for background
 * apps, so this only listens while RESQ is open and on screen (screen can
 * be off if the OS allows background audio, but neither platform guarantees
 * that for a third-party app without a paid always-on wake-word engine like
 * Picovoice Porcupine). Treat this as the "app is open in your pocket / on
 * a table" trigger, and treat the manual SOS button and the notification
 * action buttons as the reliable trigger for every other situation.
 */
function useSupportedWakeWordListener({
  enabled,
  sosPhrase,
  recordPhrase,
  stopPhrase,
  sensitivity,
  onSosPhrase,
  onRecordPhrase,
  onStopPhrase,
}: Options): WakeWordState {
  const { ExpoSpeechRecognitionModule, useSpeechRecognitionEvent } = SpeechRecognition!;

  const [isListening, setIsListening] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // EVERYTHING the event handlers read lives in a ref, refreshed on every
  // render. The handlers registered by useSpeechRecognitionEvent capture
  // their closure once, so reading props directly meant comparing against
  // whatever the values were on first render — and since settings load
  // asynchronously, first render is always DEFAULT_SETTINGS. That alone
  // meant a custom phrase set in Settings was never the phrase being
  // listened for; the recognizer was still matching the factory defaults.
  //
  // Updated in an effect rather than assigned during render: writing to a
  // ref mid-render is an impure render, which React Compiler (enabled in
  // this app's experiments) is entitled to optimize around.
  const latest = useRef({
    enabled,
    sosPhrase,
    recordPhrase,
    stopPhrase,
    sensitivity,
    onSosPhrase,
    onRecordPhrase,
    onStopPhrase,
  });
  useEffect(() => {
    latest.current = {
      enabled,
      sosPhrase,
      recordPhrase,
      stopPhrase,
      sensitivity,
      onSosPhrase,
      onRecordPhrase,
      onStopPhrase,
    };
  });

  const lastTriggerRef = useRef<{ sos: number; record: number; stop: number }>({
    sos: 0,
    record: 0,
    stop: 0,
  });
  const failureCountRef = useRef(0);
  const restartTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const watchdogRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const lastEventAtRef = useRef(Date.now());
  // Set while we're deliberately shutting down, so the 'end' event doesn't
  // immediately restart the session we just asked to stop.
  const stoppingRef = useRef(false);

  const clearRestartTimer = useCallback(() => {
    if (restartTimerRef.current) {
      clearTimeout(restartTimerRef.current);
      restartTimerRef.current = null;
    }
  }, []);

  // start() needs to schedule a restart on failure, and the restart needs to
  // call start() — holding start in a ref breaks that cycle without relying
  // on declaration order or a self-referential dependency array.
  const startRef = useRef<() => void>(() => {});

  const scheduleRestart = useCallback(() => {
    if (!latest.current.enabled || stoppingRef.current) return;
    clearRestartTimer();
    // Back off on repeated hard failures so a permanently broken recognizer
    // can't spin in a tight restart loop burning battery.
    const delay =
      failureCountRef.current > 0
        ? Math.min(RESTART_DELAY_MS * 2 ** failureCountRef.current, MAX_BACKOFF_MS)
        : RESTART_DELAY_MS;
    restartTimerRef.current = setTimeout(() => {
      restartTimerRef.current = null;
      startRef.current();
    }, delay);
  }, [clearRestartTimer]);

  const start = useCallback(async () => {
    if (!latest.current.enabled || stoppingRef.current) return;
    clearRestartTimer();

    const permission = await ExpoSpeechRecognitionModule.requestPermissionsAsync();
    if (!permission.granted) {
      setError('Microphone / speech recognition permission was not granted.');
      return;
    }

    try {
      const { sosPhrase, recordPhrase, stopPhrase } = latest.current;
      ExpoSpeechRecognitionModule.start({
        lang: 'en-US',
        interimResults: true,
        continuous: true,
        requiresOnDeviceRecognition: false,
        addsPunctuation: false,
        // More alternatives means more chances for the phrase to turn up in
        // a lower-ranked guess, which the matcher checks as well.
        maxAlternatives: 5,
        // Bias the recognizer toward the words it should be listening for.
        // Telling it to expect "resq" makes it far likelier to write "resq"
        // rather than a common word that happens to sound alike. On Android
        // this is EXTRA_BIASING_STRINGS (Android 13+; ignored on older
        // versions, where the fuzzy matcher still covers the gap).
        contextualStrings: recognitionHints([sosPhrase, recordPhrase, stopPhrase]),
      });
      lastEventAtRef.current = Date.now();
      setError(null);
    } catch (e) {
      console.warn('[wakeword] start failed', e);
      failureCountRef.current += 1;
      // Don't surface the first couple of failures — the recognizer is
      // often just still tearing down the previous session.
      if (failureCountRef.current > 2) {
        setError('Could not start the speech recognizer on this device/build.');
      }
      scheduleRestart();
    }
  }, [ExpoSpeechRecognitionModule, clearRestartTimer, scheduleRestart]);

  startRef.current = start;

  const stop = useCallback(() => {
    stoppingRef.current = true;
    clearRestartTimer();
    try {
      ExpoSpeechRecognitionModule.stop();
    } catch {
      // no-op — already stopped
    }
    setIsListening(false);
  }, [ExpoSpeechRecognitionModule, clearRestartTimer]);

  useSpeechRecognitionEvent('start', () => {
    lastEventAtRef.current = Date.now();
    failureCountRef.current = 0;
    setIsListening(true);
    setError(null);
  });

  useSpeechRecognitionEvent('end', () => {
    lastEventAtRef.current = Date.now();
    setIsListening(false);
    // Both platforms end a session after a pause in speech. Restarting is
    // how we approximate "always on" — but only if we didn't ask to stop.
    if (latest.current.enabled && !stoppingRef.current) {
      scheduleRestart();
    }
  });

  useSpeechRecognitionEvent('error', (event) => {
    lastEventAtRef.current = Date.now();
    const code = (event as { error?: string }).error;
    const message = (event as { message?: string }).message;

    if (isBenign(code)) {
      // Totally normal — silence, a false start, or a session handover.
      // Clear any stale banner and let 'end' restart us.
      setError(null);
      return;
    }

    failureCountRef.current += 1;
    setError(message || code || 'Speech recognition error');
    scheduleRestart();
  });

  useSpeechRecognitionEvent('result', (event) => {
    lastEventAtRef.current = Date.now();

    const current = latest.current;

    // Check every alternative the recognizer offers, not just the first —
    // the phrase is often in a lower-ranked alternative, especially with
    // interim results and background noise.
    const rawResults = ((event as { results?: unknown }).results ?? []) as { transcript?: string }[];
    const transcripts = rawResults
      .map((r) => r?.transcript)
      .filter((t): t is string => typeof t === 'string' && t.length > 0)
      .map(normalizePhrase);

    if (transcripts.length === 0) return;

    const now = Date.now();
    const level = current.sensitivity;

    // Fuzzy, sound-alike matching — see phraseMatcher.ts. The recognizer
    // almost never writes out a made-up word like "resq"; it hears "rescue",
    // "risk" or "res q". The old exact-substring check caught 3 of 19 such
    // mishearings in testing; this catches 18 to 19 of them depending on the
    // sensitivity setting, with no false alarms on ordinary speech.
    const match = bestMatch(transcripts, [
      { key: 'sos', phrase: current.sosPhrase, threshold: thresholdFor(level, 'sos') },
      { key: 'stop', phrase: current.stopPhrase, threshold: thresholdFor(level, 'stop') },
      { key: 'record', phrase: current.recordPhrase, threshold: thresholdFor(level, 'record') },
    ]);
    if (!match) return;

    if (now - lastTriggerRef.current[match.key] <= COOLDOWN_MS) return;
    lastTriggerRef.current[match.key] = now;

    const run =
      match.key === 'sos' ? current.onSosPhrase : match.key === 'stop' ? current.onStopPhrase : current.onRecordPhrase;
    run();
  });

  useEffect(() => {
    if (enabled) {
      stoppingRef.current = false;
      failureCountRef.current = 0;
      start();

      // Watchdog: if the recognizer goes quiet without firing 'end' or
      // 'error' (a silent stall), restart it ourselves.
      watchdogRef.current = setInterval(() => {
        if (!latest.current.enabled || stoppingRef.current) return;
        if (Date.now() - lastEventAtRef.current > WATCHDOG_MS) {
          console.warn('[wakeword] recognizer looks stalled — restarting');
          lastEventAtRef.current = Date.now();
          try {
            ExpoSpeechRecognitionModule.stop();
          } catch {
            // ignore
          }
          scheduleRestart();
        }
      }, WATCHDOG_MS / 2);
    } else {
      stop();
    }

    return () => {
      stop();
      if (watchdogRef.current) {
        clearInterval(watchdogRef.current);
        watchdogRef.current = null;
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled]);

  return { isListening, error };
}

export const useWakeWordListener = isWakeWordSupported
  ? useSupportedWakeWordListener
  : useUnsupportedWakeWordListener;
