import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ExpoSpeechRecognitionModule,
  useSpeechRecognitionEvent,
} from 'expo-speech-recognition';

import { normalizePhrase } from '@/services/settingsService';

const COOLDOWN_MS = 15000;

interface Options {
  enabled: boolean;
  sosPhrase: string;
  recordPhrase: string;
  onSosPhrase: () => void;
  onRecordPhrase: () => void;
}

/**
 * Foreground wake-phrase listener built on the device's speech recognizer.
 *
 * Important honesty about what this can and can't do: iOS and Android both
 * suspend microphone access for background apps, so this only listens while
 * RESQ is open and on screen (screen can be off if the OS allows background
 * audio, but neither platform guarantees that for a third-party app without
 * a paid always-on wake-word engine like Picovoice Porcupine). Treat this as
 * the "app is open in your pocket / on a table" trigger, and treat the
 * manual SOS button and the notification action buttons as the reliable
 * trigger for every other situation.
 */
export function useWakeWordListener({ enabled, sosPhrase, recordPhrase, onSosPhrase, onRecordPhrase }: Options) {
  const [isListening, setIsListening] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const lastTriggerRef = useRef<{ sos: number; record: number }>({ sos: 0, record: 0 });
  const enabledRef = useRef(enabled);
  enabledRef.current = enabled;

  const normalizedSos = normalizePhrase(sosPhrase);
  const normalizedRecord = normalizePhrase(recordPhrase);

  const start = useCallback(async () => {
    setError(null);
    const permission = await ExpoSpeechRecognitionModule.requestPermissionsAsync();
    if (!permission.granted) {
      setError('Microphone / speech recognition permission was not granted.');
      return;
    }
    try {
      ExpoSpeechRecognitionModule.start({
        lang: 'en-US',
        interimResults: true,
        continuous: true,
        requiresOnDeviceRecognition: false,
        addsPunctuation: false,
      });
    } catch (e) {
      setError('Could not start the speech recognizer on this device/build.');
      console.warn('[wakeword] start failed', e);
    }
  }, []);

  const stop = useCallback(() => {
    try {
      ExpoSpeechRecognitionModule.stop();
    } catch {
      // no-op — already stopped
    }
  }, []);

  useSpeechRecognitionEvent('start', () => setIsListening(true));

  useSpeechRecognitionEvent('end', () => {
    setIsListening(false);
    // Android/iOS both end a recognition session after a pause in speech —
    // restart immediately to approximate "always on" while the screen is on.
    if (enabledRef.current) {
      start();
    }
  });

  useSpeechRecognitionEvent('error', (event) => {
    setError(event.message ?? event.error ?? 'Speech recognition error');
  });

  useSpeechRecognitionEvent('result', (event) => {
    const transcript = event.results?.[0]?.transcript;
    if (!transcript) return;
    const normalized = normalizePhrase(transcript);
    const now = Date.now();

    if (normalizedSos && normalized.includes(normalizedSos) && now - lastTriggerRef.current.sos > COOLDOWN_MS) {
      lastTriggerRef.current.sos = now;
      onSosPhrase();
      return;
    }

    if (
      normalizedRecord &&
      normalized.includes(normalizedRecord) &&
      now - lastTriggerRef.current.record > COOLDOWN_MS
    ) {
      lastTriggerRef.current.record = now;
      onRecordPhrase();
    }
  });

  useEffect(() => {
    if (enabled) {
      start();
    } else {
      stop();
    }
    return () => stop();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled]);

  return { isListening, error };
}
