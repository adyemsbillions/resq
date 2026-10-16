import { requestRecordingPermissionsAsync } from 'expo-audio';

import { offlineRecognizer } from '@/services/listenerService';
import { bestMatch, recognitionHints, type Sensitivity, thresholdFor, words } from '@/services/phraseMatcher';
import { normalizePhrase } from '@/services/settingsService';

/**
 * Wake-phrase listener built on the device's speech recognizer.
 *
 * This is deliberately NOT a React hook. When the person swipes RESQ away,
 * Android destroys the activity and React Native unmounts the whole component
 * tree — a hook-based listener was torn down with it, even though the
 * process, the microphone foreground service and the JS runtime all kept
 * running (see services/listenerService.ts). Living at module level, this
 * keeps listening until it is explicitly disabled.
 *
 * Two engines:
 *  - Android: Vosk, offline, inside the native module (offlineRecognizer).
 *    Continuous, no network, no restarts. Google's recognizer streamed the mic
 *    to Google non-stop and restarted every few seconds, which overheated the
 *    test phone to 50 °C.
 *  - Elsewhere (iOS): the platform recognizer via expo-speech-recognition,
 *    restarted after every pause, with a watchdog.
 * Either way the manual SOS button, the notification buttons and the
 * volume-key trigger remain the guaranteed triggers.
 */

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

export type PhraseKey = 'sos' | 'record' | 'stop';

export interface WakeListenerConfig {
  enabled: boolean;
  sosPhrase: string;
  recordPhrase: string;
  stopPhrase: string;
  /** How loosely a near-miss counts as the phrase. See phraseMatcher.ts. */
  sensitivity: Sensitivity;
}

export interface WakeListenerStatus {
  isListening: boolean;
  error: string | null;
}

/**
 * expo-speech-recognition ships real native Android/iOS code, which Expo Go
 * never contains for third-party modules — so `require`-ing it there throws
 * immediately. Load it once, lazily, and report the feature as unavailable
 * instead of taking the whole app down.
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

export const isWakeWordSupported = offlineRecognizer !== null || SpeechRecognition !== null;

/**
 * Errors the platform recognizers emit constantly during normal operation —
 * every pause in speech on Android produces one of these. Treating them as
 * fatal is wrong: the correct response is to quietly start another session.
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

let config: WakeListenerConfig = {
  enabled: false,
  sosPhrase: '',
  recordPhrase: '',
  stopPhrase: '',
  sensitivity: 'balanced',
};
let onPhrase: (key: PhraseKey) => void = () => {};
let onStatus: (status: WakeListenerStatus) => void = () => {};

let status: WakeListenerStatus = { isListening: false, error: null };
const lastTrigger: Record<PhraseKey, number> = { sos: 0, record: 0, stop: 0 };
let failureCount = 0;
let restartTimer: ReturnType<typeof setTimeout> | null = null;
let watchdog: ReturnType<typeof setInterval> | null = null;
let lastEventAt = Date.now();
// Set while we're deliberately shutting down, so the 'end' event doesn't
// immediately restart the session we just asked to stop.
let stopping = true;
let subscribed = false;

function setStatus(patch: Partial<WakeListenerStatus>) {
  const next = { ...status, ...patch };
  if (next.isListening === status.isListening && next.error === status.error) return;
  status = next;
  onStatus(status);
}

function clearRestartTimer() {
  if (restartTimer) {
    clearTimeout(restartTimer);
    restartTimer = null;
  }
}

function scheduleRestart() {
  if (!config.enabled || stopping) return;
  clearRestartTimer();
  // Back off on repeated hard failures so a permanently broken recognizer
  // can't spin in a tight restart loop burning battery.
  const delay =
    failureCount > 0 ? Math.min(RESTART_DELAY_MS * 2 ** failureCount, MAX_BACKOFF_MS) : RESTART_DELAY_MS;
  restartTimer = setTimeout(() => {
    restartTimer = null;
    console.warn(`[wakeword] restarting recognizer (failures: ${failureCount})`);
    void start(false);
  }, delay);
}

/**
 * Only the first start (from the UI, on arming) asks for permission. Restarts
 * must not: the permission request goes through the activity, and with RESQ
 * swiped away or the screen locked it never resolves — which silently killed
 * the restart loop. The native start() checks RECORD_AUDIO itself and reports
 * 'not-allowed' through the normal error event if it's missing.
 */
async function start(requestPermission: boolean) {
  const SR = SpeechRecognition;
  if (!SR || !config.enabled || stopping) return;
  clearRestartTimer();

  if (requestPermission) {
    const permission = await SR.ExpoSpeechRecognitionModule.requestPermissionsAsync().catch(() => null);
    if (!permission?.granted) {
      setStatus({ error: 'Microphone / speech recognition permission was not granted.' });
      return;
    }
    if (!config.enabled || stopping) return;
  }

  try {
    SR.ExpoSpeechRecognitionModule.start({
      lang: 'en-US',
      interimResults: true,
      continuous: true,
      requiresOnDeviceRecognition: false,
      addsPunctuation: false,
      // More alternatives means more chances for the phrase to turn up in
      // a lower-ranked guess, which the matcher checks as well.
      maxAlternatives: 5,
      // Bias the recognizer toward the words it should be listening for, so
      // it writes "resq" rather than a common word that sounds alike. On
      // Android this is EXTRA_BIASING_STRINGS (13+; ignored on older versions,
      // where the fuzzy matcher still covers the gap).
      contextualStrings: recognitionHints([config.sosPhrase, config.recordPhrase, config.stopPhrase]),
      // A periodic mic-level event, used purely as a heartbeat: a continuous
      // session sitting in silence emits nothing else, and the watchdog was
      // killing healthy sessions as "stalled".
      volumeChangeEventOptions: { enabled: true, intervalMillis: 5000 },
    });
    lastEventAt = Date.now();
    setStatus({ error: null });
  } catch (e) {
    console.warn('[wakeword] start failed', e);
    failureCount += 1;
    // Don't surface the first couple of failures — the recognizer is often
    // just still tearing down the previous session.
    if (failureCount > 2) {
      setStatus({ error: 'Could not start the speech recognizer on this device/build.' });
    }
    scheduleRestart();
  }
}

function stop() {
  stopping = true;
  clearRestartTimer();
  if (watchdog) {
    clearInterval(watchdog);
    watchdog = null;
  }
  try {
    SpeechRecognition?.ExpoSpeechRecognitionModule.stop();
  } catch {
    // no-op — already stopped
  }
  setStatus({ isListening: false });
}

function handleResult(results: { transcript?: string }[]) {
  // Check every alternative the recognizer offers, not just the first — the
  // phrase is often in a lower-ranked alternative, especially with interim
  // results and background noise.
  const transcripts = results
    .map((r) => r?.transcript)
    .filter((t): t is string => typeof t === 'string' && t.length > 0)
    .map(normalizePhrase);
  if (transcripts.length === 0) return;

  const level = config.sensitivity;
  // Fuzzy, sound-alike matching — see phraseMatcher.ts. The recognizer almost
  // never writes out a made-up word like "resq"; it hears "rescue", "risk" or
  // "res q", which an exact-substring check misses.
  const match = bestMatch(transcripts, [
    { key: 'sos', phrase: config.sosPhrase, threshold: thresholdFor(level, 'sos') },
    { key: 'stop', phrase: config.stopPhrase, threshold: thresholdFor(level, 'stop') },
    { key: 'record', phrase: config.recordPhrase, threshold: thresholdFor(level, 'record') },
  ]);
  if (!match) return;

  const now = Date.now();
  if (now - lastTrigger[match.key] <= COOLDOWN_MS) return;
  lastTrigger[match.key] = now;
  onPhrase(match.key);
}

function subscribeOnce() {
  const SR = SpeechRecognition;
  if (!SR || subscribed) return;
  subscribed = true;
  const mod = SR.ExpoSpeechRecognitionModule;

  mod.addListener('start', () => {
    lastEventAt = Date.now();
    failureCount = 0;
    setStatus({ isListening: true, error: null });
  });

  mod.addListener('end', () => {
    lastEventAt = Date.now();
    setStatus({ isListening: false });
    // Both platforms end a session after a pause in speech. Restarting is how
    // we approximate "always on" — but only if we didn't ask to stop.
    scheduleRestart();
  });

  mod.addListener('error', (event) => {
    lastEventAt = Date.now();
    const { error: code, message } = event as { error?: string; message?: string };
    if (isBenign(code)) {
      // Totally normal — silence, a false start, or a session handover.
      // Clear any stale banner and let 'end' restart us.
      setStatus({ error: null });
      return;
    }
    failureCount += 1;
    setStatus({ error: message || code || 'Speech recognition error' });
    scheduleRestart();
  });

  mod.addListener('volumechange', () => {
    lastEventAt = Date.now();
  });

  mod.addListener('result', (event) => {
    lastEventAt = Date.now();
    handleResult(((event as { results?: unknown }).results ?? []) as { transcript?: string }[]);
  });
}

// ─── Offline engine (Android) ────────────────────────────────────────────────

/**
 * Vosk only knows dictionary words, so an invented word in a phrase has to be
 * given as the real word it's spoken as. "resq" is heard as "rescue" — which
 * the fuzzy matcher already treats as the same sound.
 */
const SPOKEN_AS: Record<string, string> = { resq: 'rescue', resqs: 'rescue' };

function grammarWords(cfg: WakeListenerConfig): string[] {
  const set = new Set<string>();
  for (const phrase of [cfg.sosPhrase, cfg.recordPhrase, cfg.stopPhrase]) {
    for (const w of words(phrase)) set.add(SPOKEN_AS[w] ?? w);
  }
  return [...set];
}

let offlineUnsubscribe: (() => void) | null = null;

function startOffline() {
  const engine = offlineRecognizer!;
  if (!offlineUnsubscribe) {
    offlineUnsubscribe = engine.addListener((e) => {
      switch (e.type) {
        case 'start':
          setStatus({ isListening: true, error: null });
          break;
        case 'end':
          setStatus({ isListening: false });
          break;
        case 'error':
          setStatus({ error: e.text });
          break;
        default:
          // "[unk]" marks speech outside the phrases' words. Keep it as a word
          // so the matcher never joins phrase words that weren't adjacent.
          handleResult([{ transcript: e.text.replace(/\[unk\]/g, ' unk ') }]);
      }
    });
  }
  void (async () => {
    // This runs when arming or editing phrases — always from the UI, so the
    // prompt can show. Without the permission the native mic open just fails.
    const mic = await requestRecordingPermissionsAsync().catch(() => null);
    if (!mic?.granted) {
      setStatus({ error: 'Microphone permission was not granted.' });
      return;
    }
    if (!config.enabled) return;
    // Also used to swap the grammar when a phrase changes while listening.
    await engine.start(grammarWords(config));
  })().catch((err) => {
    setStatus({ error: `Could not start offline listening: ${String(err)}` });
  });
}

/** Handlers survive UI unmounts — set them once, from the engine. */
export function setWakeListenerHandlers(handlers: {
  onPhrase: (key: PhraseKey) => void;
  onStatus: (status: WakeListenerStatus) => void;
}) {
  onPhrase = handlers.onPhrase;
  onStatus = handlers.onStatus;
}

export function getWakeListenerStatus(): WakeListenerStatus {
  if (!isWakeWordSupported && config.enabled) {
    return {
      isListening: false,
      error: 'Wake-phrase detection needs a dev client build — this preview is running under Expo Go.',
    };
  }
  return status;
}

/**
 * Applies new settings. Safe to call repeatedly with the same values (every
 * time the UI remounts): phrase/sensitivity changes take effect on the next
 * result, and only an enabled flip starts or stops the recognizer.
 */
export function configureWakeListener(next: WakeListenerConfig) {
  const prev = config;
  const wasEnabled = prev.enabled;
  config = next;

  if (offlineRecognizer) {
    const phrasesChanged =
      prev.sosPhrase !== next.sosPhrase ||
      prev.recordPhrase !== next.recordPhrase ||
      prev.stopPhrase !== next.stopPhrase;
    if (next.enabled && (!wasEnabled || phrasesChanged)) {
      startOffline();
    } else if (!next.enabled && wasEnabled) {
      void offlineRecognizer.stop().catch(() => {});
      setStatus({ isListening: false });
    }
    return;
  }

  if (!SpeechRecognition) return;

  if (next.enabled && !wasEnabled) {
    subscribeOnce();
    stopping = false;
    failureCount = 0;
    void start(true);

    // Watchdog: if the recognizer goes quiet without firing 'end' or 'error'
    // (a silent stall), restart it ourselves.
    watchdog = setInterval(() => {
      if (!config.enabled || stopping) return;
      if (Date.now() - lastEventAt > WATCHDOG_MS) {
        console.warn('[wakeword] recognizer looks stalled — restarting');
        lastEventAt = Date.now();
        try {
          SpeechRecognition?.ExpoSpeechRecognitionModule.stop();
        } catch {
          // ignore
        }
        scheduleRestart();
      }
    }, WATCHDOG_MS / 2);
  } else if (!next.enabled && wasEnabled) {
    stop();
  }
}
