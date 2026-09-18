import { useCallback, useMemo, useRef, useState } from 'react';
import { requestRecordingPermissionsAsync, RecordingPresets, useAudioRecorder } from 'expo-audio';

import { persistRecording } from '@/services/recordingService';

export function useSilentRecorder() {
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const [isRecording, setIsRecording] = useState(false);
  const startedAtRef = useRef<number | null>(null);

  const start = useCallback(async (): Promise<boolean> => {
    const { granted } = await requestRecordingPermissionsAsync();
    if (!granted) return false;
    try {
      await recorder.prepareToRecordAsync();
      recorder.record();
      startedAtRef.current = Date.now();
      setIsRecording(true);
      return true;
    } catch (error) {
      console.warn('[recorder] failed to start', error);
      return false;
    }
  }, [recorder]);

  const stop = useCallback(async (incidentId: string): Promise<{ uri: string; durationMs: number } | null> => {
    if (!isRecording) return null;
    try {
      await recorder.stop();
      setIsRecording(false);
      const durationMs = startedAtRef.current ? Date.now() - startedAtRef.current : 0;
      startedAtRef.current = null;
      if (!recorder.uri) return null;
      const persistedUri = await persistRecording(recorder.uri, incidentId);
      return { uri: persistedUri, durationMs };
    } catch (error) {
      console.warn('[recorder] failed to stop', error);
      setIsRecording(false);
      return null;
    }
  }, [isRecording, recorder]);

  return useMemo(() => ({ isRecording, start, stop }), [isRecording, start, stop]);
}
