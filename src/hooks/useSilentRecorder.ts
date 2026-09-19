import { useCallback, useMemo, useRef, useState } from 'react';
import { requestRecordingPermissionsAsync, RecordingPresets, setAudioModeAsync, useAudioRecorder } from 'expo-audio';

import { persistRecording } from '@/services/recordingService';

export function useSilentRecorder() {
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const [isRecording, setIsRecording] = useState(false);
  const startedAtRef = useRef<number | null>(null);

  const start = useCallback(async (): Promise<boolean> => {
    const { granted } = await requestRecordingPermissionsAsync();
    if (!granted) return false;
    try {
      // Required by expo-audio — without explicitly enabling the recording
      // audio mode first, prepareToRecordAsync()/record() can silently no-op
      // (no thrown error, but no audio is actually captured), which is what
      // made both the manual button and the voice trigger look like they
      // "did nothing" even though the rest of the flow ran fine.
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      await recorder.prepareToRecordAsync();
      recorder.record();
      startedAtRef.current = Date.now();
      setIsRecording(true);
      return true;
    } catch (error) {
      console.warn('[recorder] failed to start', error);
      setIsRecording(false);
      return false;
    }
  }, [recorder]);

  const stop = useCallback(async (incidentId: string): Promise<{ uri: string; durationMs: number } | null> => {
    // Don't gate this on our own `isRecording` React state — it's set from
    // the closure captured when `stop` was last memoized, and if that ever
    // lags a render behind reality, this early-returned null and the Stop
    // button did visibly nothing. Just try to stop the real recorder
    // directly; if nothing was actually recording, expo-audio's own
    // rejection is caught below and we fall through cleanly.
    try {
      await recorder.stop();
    } catch (error) {
      console.warn('[recorder] stop() threw (nothing was recording?)', error);
    }
    setIsRecording(false);
    const durationMs = startedAtRef.current ? Date.now() - startedAtRef.current : 0;
    startedAtRef.current = null;
    if (!recorder.uri) return null;
    try {
      const persistedUri = await persistRecording(recorder.uri, incidentId);
      return { uri: persistedUri, durationMs };
    } catch (error) {
      console.warn('[recorder] failed to persist recording', error);
      return null;
    }
  }, [recorder]);

  return useMemo(() => ({ isRecording, start, stop }), [isRecording, start, stop]);
}
